"""
NWN2 EE DM Forge — Local Backend Server (100% Local Execution).

Supports:
- Vault .bic files (localvault, dmvault, servervault): read, edit, backup, restore, delete (with safety archive).
- Saved Games (saves/<folder>/resgff.zip): read & edit Player Character (updates BOTH player.bic and
  playerlist.ifo Mod_PlayerList[0]) and Story Companions (*.ros), with full resgff.zip backups & restore.
"""

from __future__ import annotations

import datetime
import json
import mimetypes
import os
import shutil
import sys
import urllib.parse
import zipfile
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from voice_dictation import VOICE_MANAGER, list_microphones
from gff import (
    GFF_BYTE,
    GFF_CEXOLOC_STRING,
    GFF_CEXOS_STRING,
    GFF_CHAR,
    GFF_CRESREF,
    GFF_DWORD,
    GFF_FLOAT,
    GFF_INT,
    GFF_LIST,
    GFF_SHORT,
    GFF_WORD,
    GffField,
    GffLocString,
    GffStruct,
    parse_gff,
    serialize_gff,
)
from nwn2_data import (
    APPEARANCES,
    BASE_CLASS_BY_ID,
    BASE_CLASS_RULES,
    CLASSES,
    GENDERS,
    RACE_BY_ID,
    RACES,
    SUBRACE_BY_ID,
    SUBRACES,
    TAILS,
    WINGS,
    XP_TABLE,
    level_for_xp,
)
from mdb_loader import ASSET_INDEX, get_character_3d_model, get_creature_3d_model, get_item_3d_model, render_tinted_texture_png
from campaign_packet import build_campaign_packet_zip
from item_catalog import ITEM_CATALOG
from item_crafter import ENCHANTMENT_DEFS, FORGE_BASE_ITEMS, build_forged_item_struct, list_custom_utis, save_custom_uti
from creature_tuner import (
    CREATURE_CATALOG,
    ENCOUNTER_PRESETS,
    FACTIONS,
    list_module_folders,
    list_utcs_in_dir,
    save_utc_file,
    utc_to_dict,
)
from procedural_studio import (
    DEFAULT_LM_ENDPOINTS,
    DEFAULT_SYSTEM_PROMPT,
    ROOM_ARCHETYPES,
    _extract_json_block,
    call_lm_studio_chat,
    clear_ai_transactions,
    delete_nwn2_module,
    duplicate_nwn2_module,
    export_procedural_nwn2_module,
    extract_story_factions_and_npcs,
    generate_plan_with_lm_studio,
    generate_cast_dialogues,
    generate_progressive_dungeon_plan,
    generate_story_from_seed,
    get_ai_transactions,
    list_nwn2_modules,
    load_module_procedural_plan,
    populate_room_cast_with_lm_studio,
    test_lm_studio,
)
from world_stitcher import scan_world_map_with_vision, stitch_nwn2_campaign
from world_lore import (
    MYTHIC_STRUCTURES,
    OVERLAY_LAYERS,
    POLTI_36_SITUATIONS,
    PSYCHOLOGY_PROFILES,
    WORLD_PILLAR_META,
    default_world_bible,
    detect_google_drive_folder,
    export_world_bible_markdown,
    generate_dialogue_chain,
    generate_narrative_plot_arc,
    generate_nwscript_from_spec,
    generate_world_pillar_with_ai,
    sync_world_bible_to_google_drive,
)
from dm_toolkit import (
    NWN2_DM_COMMANDS,
    NWN2_VFX_CATALOG,
    audit_bic_inventory_flags,
    detect_nwn2_install_and_goat,
    launch_nwn2_client,
    load_toolkit_state,
    read_gff_local_vars,
    save_toolkit_state,
    send_command_to_nwn2,
    update_bic_item_flags,
    write_gff_local_vars,
)
from procedural_tools import (
    BEHAVIORS,
    PLACEABLE_CATALOG,
    PLAYER_ALLEGIANCE_PRESETS,
    SPAWN_RULES,
    build_default_dialogue_tree,
    import_image_to_room_graph,
)

def _detect_static_dir() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS) / "static"
    return Path(__file__).resolve().parent / "static"


def _detect_runtime_dir() -> Path:
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        try:
            test = exe_dir / ".forge_write_test"
            test.write_text("ok", encoding="utf-8")
            test.unlink(missing_ok=True)
            return exe_dir
        except Exception:
            fallback = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "NWN2_EE_DM_Forge"
            fallback.mkdir(parents=True, exist_ok=True)
            return fallback
    return Path(__file__).resolve().parent


def _user_settings_path() -> Path:
    appdata = os.environ.get("APPDATA") or str(Path.home())
    d = Path(appdata) / "NWN2_EE_DM_Forge"
    d.mkdir(parents=True, exist_ok=True)
    return d / "settings.json"


def _load_user_settings() -> Dict[str, Any]:
    p = _user_settings_path()
    if p.is_file():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {}


def _save_user_settings(data: Dict[str, Any]) -> None:
    p = _user_settings_path()
    p.write_text(json.dumps(data, indent=2), encoding="utf-8")


def _detect_nwn2_root(ignore_saved: bool = False) -> Path:
    if not ignore_saved:
        saved = _load_user_settings().get("nwn2Root")
        if saved and Path(saved).is_dir():
            return Path(saved).resolve()

    env_root = os.environ.get("NWN2_ROOT")
    if env_root and Path(env_root).is_dir():
        return Path(env_root).resolve()

    # Check relative to source script (if inside Documents\Neverwinter Nights 2\tools\dm-character-editor)
    rel_root = Path(__file__).resolve().parent.parent.parent
    if (rel_root / "localvault").is_dir() or (rel_root / "saves").is_dir():
        return rel_root

    candidates: List[Path] = []
    # Check Windows Personal/Documents shell folder via winreg
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders") as k:
            docs_dir, _ = winreg.QueryValueEx(k, "Personal")
            if docs_dir:
                candidates.append(Path(docs_dir) / "Neverwinter Nights 2")
    except Exception:
        pass

    home = Path.home()
    candidates.extend([
        home / "Documents" / "Neverwinter Nights 2",
        home / "OneDrive" / "Documents" / "Neverwinter Nights 2",
    ])
    # Also scan OneDrive corporate/personal variants (e.g. OneDrive - Personal, OneDrive - Company)
    try:
        for child in home.iterdir():
            if child.is_dir() and child.name.lower().startswith("onedrive"):
                candidates.append(child / "Documents" / "Neverwinter Nights 2")
    except Exception:
        pass

    # Prefer a candidate that already has localvault, saves, or modules
    for c in candidates:
        if c.is_dir() and any((c / sub).is_dir() for sub in ("localvault", "saves", "modules")):
            return c.resolve()
    for c in candidates:
        if c.is_dir():
            return c.resolve()
    return candidates[0] if candidates else rel_root


def _detect_nwn2_data_dir(ignore_saved: bool = False) -> Optional[Path]:
    if not ignore_saved:
        saved = _load_user_settings().get("nwn2DataDir")
        if saved:
            sp = Path(saved)
            if (sp / "Data").is_dir():
                return (sp / "Data").resolve()
            if sp.is_dir():
                return sp.resolve()

    env_d = os.environ.get("NWN2_EE_DATA_DIR")
    if env_d and Path(env_d).is_dir():
        return Path(env_d).resolve()

    cands: List[Path] = [
        Path(r"C:\Program Files (x86)\Steam\steamapps\common\NWN2 Enhanced Edition\Data"),
        Path(r"C:\Program Files (x86)\GOG Galaxy\Games\Neverwinter Nights 2 Enhanced Edition\Data"),
        Path(r"C:\GOG Games\Neverwinter Nights 2 Enhanced Edition\Data"),
    ]
    # Scan all Windows drives (C..Z) for SteamLibrary / Games installs
    for drv in "CDEFGHIJKLMNOPQRSTUVWXYZ":
        root = Path(f"{drv}:\\")
        if not root.exists():
            continue
        cands.extend([
            root / "SteamLibrary" / "steamapps" / "common" / "NWN2 Enhanced Edition" / "Data",
            root / "Steam" / "steamapps" / "common" / "NWN2 Enhanced Edition" / "Data",
            root / "Games" / "Steam" / "steamapps" / "common" / "NWN2 Enhanced Edition" / "Data",
            root / "Games" / "NWN2 Enhanced Edition" / "Data",
            root / "Program Files (x86)" / "Steam" / "steamapps" / "common" / "NWN2 Enhanced Edition" / "Data",
        ])
    for c in cands:
        if c.is_dir():
            return c.resolve()
    return ASSET_INDEX.data_dir


def _apply_nwn2_paths(root_str: str = "", data_str: str = "") -> Dict[str, Any]:
    global NWN2_ROOT, SAVES_DIR
    cfg = _load_user_settings()
    if root_str:
        rp = Path(root_str.strip()).expanduser()
        if not rp.is_dir():
            raise ValueError(f"Documents folder does not exist: {rp}")
        NWN2_ROOT = rp.resolve()
        SAVES_DIR = NWN2_ROOT / "saves"
        (NWN2_ROOT / "modules").mkdir(parents=True, exist_ok=True)
        cfg["nwn2Root"] = str(NWN2_ROOT)
    if data_str:
        dp = Path(data_str.strip()).expanduser()
        if (dp / "Data").is_dir():
            dp = (dp / "Data").resolve()
        if not dp.is_dir():
            raise ValueError(f"NWN2:EE Game/Data folder does not exist: {dp}")
        ASSET_INDEX.data_dir = dp.resolve()
        cfg["nwn2DataDir"] = str(ASSET_INDEX.data_dir)
    _save_user_settings(cfg)
    return _get_paths_status()


def _get_paths_status() -> Dict[str, Any]:
    data_dir = ASSET_INDEX.data_dir
    mods_dir = (data_dir.parent / "Modules") if data_dir else None
    user_mods = NWN2_ROOT / "modules"
    mod_count = len(list_nwn2_modules(NWN2_ROOT)) if user_mods.is_dir() else 0
    return {
        "nwn2Root": str(NWN2_ROOT),
        "nwn2RootExists": NWN2_ROOT.is_dir(),
        "nwn2DataDir": str(data_dir) if data_dir else "",
        "nwn2DataDirExists": bool(data_dir and data_dir.is_dir()),
        "gameModulesExists": bool(mods_dir and mods_dir.is_dir()),
        "userModulesDir": str(user_mods),
        "userModuleCount": mod_count,
    }


def _browse_windows_folder(title: str = "Select Folder", initial_dir: str = "") -> str:
    import subprocess
    safe_title = title.replace("'", "''")
    safe_init = initial_dir.replace("'", "''")
    ps = (
        "Add-Type -AssemblyName System.Windows.Forms; "
        "$f = New-Object System.Windows.Forms.FolderBrowserDialog; "
        f"$f.Description = '{safe_title}'; "
        "$f.UseDescriptionForTitle = $true; "
        + (f"if (Test-Path '{safe_init}') {{ $f.SelectedPath = '{safe_init}' }}; " if safe_init else "")
        + "if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }"
    )
    res = subprocess.run(
        ["powershell", "-NoProfile", "-STA", "-Command", ps],
        capture_output=True,
        text=True,
        timeout=120,
    )
    return (res.stdout or "").strip()


def _browse_windows_file(mode: str = "open", title: str = "Select DM Forge Project", initial_dir: str = "", default_name: str = "") -> str:
    import subprocess
    safe_title = title.replace("'", "''")
    safe_init = initial_dir.replace("'", "''")
    safe_name = default_name.replace("'", "''")
    cls = "SaveFileDialog" if mode == "save" else "OpenFileDialog"
    filt = "DM Forge Project (*.dmforge.json;*.campaign.json)|*.dmforge.json;*.campaign.json|JSON Files (*.json)|*.json" if mode == "save" else "DM Forge Projects & Campaigns (*.dmforge.json;*.campaign.json;procedural_plan.json;campaign_manifest.json)|*.dmforge.json;*.campaign.json;procedural_plan.json;campaign_manifest.json|All JSON (*.json)|*.json"
    ps = (
        "Add-Type -AssemblyName System.Windows.Forms; "
        f"$f = New-Object System.Windows.Forms.{cls}; "
        f"$f.Title = '{safe_title}'; "
        f"$f.Filter = '{filt}'; "
        + (f"if (Test-Path '{safe_init}') {{ $f.InitialDirectory = '{safe_init}' }}; " if safe_init else "")
        + (f"$f.FileName = '{safe_name}'; " if (mode == "save" and safe_name) else "")
        + "if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.FileName }"
    )
    res = subprocess.run(
        ["powershell", "-NoProfile", "-STA", "-Command", ps],
        capture_output=True,
        text=True,
        timeout=120,
    )
    return (res.stdout or "").strip()


TOOL_DIR = _detect_runtime_dir()
APP_VERSION = "5.8.0"
NWN2_ROOT = _detect_nwn2_root()
_detected_data = _detect_nwn2_data_dir()
if _detected_data and _detected_data.is_dir():
    ASSET_INDEX.data_dir = _detected_data
STATIC_DIR = _detect_static_dir()
BACKUP_DIR = TOOL_DIR / "backups"
CUSTOM_ITEMS_DIR = TOOL_DIR / "custom_items"
CUSTOM_CREATURES_DIR = TOOL_DIR / "custom_creatures"
SAVES_DIR = NWN2_ROOT / "saves"
ALLOWED_VAULTS = ("localvault", "dmvault", "servervault")

BACKUP_DIR.mkdir(parents=True, exist_ok=True)
CUSTOM_ITEMS_DIR.mkdir(parents=True, exist_ok=True)
CUSTOM_CREATURES_DIR.mkdir(parents=True, exist_ok=True)


def safe_vault_file(vault: str, filename: str) -> Path:
    if vault not in ALLOWED_VAULTS:
        raise ValueError(f"Invalid vault: {vault}")
    if not filename or "/" in filename or "\\" in filename or ".." in filename:
        raise ValueError(f"Invalid filename: {filename}")
    if not filename.lower().endswith(".bic"):
        raise ValueError("Only .bic character files are supported.")
    path = (NWN2_ROOT / vault / filename).resolve()
    vault_dir = (NWN2_ROOT / vault).resolve()
    if path.parent != vault_dir:
        raise ValueError("Path traversal detected.")
    if not path.is_file():
        raise FileNotFoundError(f"Character file not found: {vault}/{filename}")
    return path


def safe_save_dir(save_folder: str) -> Path:
    if not save_folder or "/" in save_folder or "\\" in save_folder or ".." in save_folder:
        raise ValueError(f"Invalid save folder: {save_folder}")
    path = (SAVES_DIR / save_folder).resolve()
    if path.parent != SAVES_DIR.resolve() or not path.is_dir():
        raise FileNotFoundError(f"Save folder not found: {save_folder}")
    if not (path / "resgff.zip").is_file():
        raise FileNotFoundError(f"resgff.zip not found in save: {save_folder}")
    return path


def safe_save_entry(entry: str) -> str:
    if not entry or "/" in entry or "\\" in entry or ".." in entry:
        raise ValueError(f"Invalid save entry: {entry}")
    low = entry.lower()
    if not (low == "player.bic" or low.endswith(".ros")):
        raise ValueError("Only player.bic and companion .ros entries are supported.")
    return entry


def prettify_ros_name(filename: str) -> str:
    stem = Path(filename).stem
    if stem.lower().startswith("npc_"):
        stem = stem[4:]
    return " ".join(part.capitalize() for part in stem.split("_") if part) or filename


def rgb_to_hex(r: int, g: int, b: int) -> str:
    return f"#{max(0, min(255, int(r))):02x}{max(0, min(255, int(g))):02x}{max(0, min(255, int(b))):02x}"


def hex_to_rgb(hex_str: str) -> Tuple[int, int, int]:
    h = hex_str.strip().lstrip("#")
    if len(h) != 6:
        raise ValueError(f"Invalid hex color: {hex_str}")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def read_tint_triplet(root: GffStruct, field_name: str) -> Dict[str, str]:
    defaults = {"1": "#cfa784", "2": "#bedee8", "3": "#573b17"}
    outer = root.get(field_name)
    if not isinstance(outer, GffStruct):
        return defaults
    tintable = outer.get("Tintable")
    if not isinstance(tintable, GffStruct):
        tintable = outer
    tint = tintable.get("Tint")
    if not isinstance(tint, GffStruct):
        return defaults
    out = {}
    for ch in ("1", "2", "3"):
        c = tint.get(ch)
        if isinstance(c, GffStruct):
            out[ch] = rgb_to_hex(c.get("r", 255), c.get("g", 255), c.get("b", 255))
        else:
            out[ch] = defaults[ch]
    return out


def write_tint_triplet(root: GffStruct, field_name: str, colors: Dict[str, str]) -> None:
    outer = root.get(field_name)
    if not isinstance(outer, GffStruct):
        return
    tintable = outer.get("Tintable")
    if not isinstance(tintable, GffStruct):
        tintable = outer
    tint = tintable.get("Tint")
    if not isinstance(tint, GffStruct):
        return
    for ch in ("1", "2", "3"):
        if ch in colors:
            c = tint.get(ch)
            if isinstance(c, GffStruct):
                r, g, b = hex_to_rgb(colors[ch])
                c.set_value("r", r, GFF_BYTE)
                c.set_value("g", g, GFF_BYTE)
                c.set_value("b", b, GFF_BYTE)


def get_loc_text(root: GffStruct, field_name: str) -> str:
    val = root.get(field_name)
    if isinstance(val, GffLocString):
        return val.get_text("")
    return str(val or "")


def set_loc_text(root: GffStruct, field_name: str, text: str) -> None:
    val = root.get(field_name)
    if isinstance(val, GffLocString):
        val.set_text(text)
    else:
        root.set_value(field_name, GffLocString(strref=-1, substrings=[(0, text)]), GFF_CEXOLOC_STRING)


def struct_to_summary(
    r: GffStruct,
    *,
    source_type: str,
    vault: str,
    file_name: str,
    save_folder: Optional[str] = None,
    size_bytes: int = 0,
    modified_at: str = "",
) -> Dict[str, Any]:
    first = get_loc_text(r, "FirstName")
    last = get_loc_text(r, "LastName")
    full_name = (f"{first} {last}").strip()
    if not full_name:
        full_name = prettify_ros_name(file_name) if file_name.lower().endswith(".ros") else Path(file_name).stem

    class_list = r.get("ClassList", []) or []
    classes_out = []
    total_level = 0
    for cs in class_list:
        cid = int(cs.get("Class", 0))
        clvl = int(cs.get("ClassLevel", 0))
        total_level += clvl
        classes_out.append({"id": cid, "name": CLASSES.get(cid, f"Class {cid}"), "level": clvl})

    race_id = int(r.get("Race", 6))
    subrace_id = int(r.get("Subrace", 17))
    xp = int(r.get("Experience", 0))
    return {
        "sourceType": source_type,
        "vault": vault,
        "saveFolder": save_folder,
        "file": file_name,
        "isPlayer": file_name.lower() == "player.bic",
        "name": full_name,
        "firstName": first,
        "lastName": last,
        "race": race_id,
        "raceName": RACE_BY_ID.get(race_id, f"Race {race_id}"),
        "subrace": subrace_id,
        "subraceName": SUBRACE_BY_ID.get(subrace_id, f"Subrace {subrace_id}"),
        "classes": classes_out,
        "totalLevel": total_level,
        "xpLevel": level_for_xp(xp),
        "gold": int(r.get("Gold", 0)),
        "experience": xp,
        "sizeBytes": size_bytes,
        "modifiedAt": modified_at,
    }


def struct_to_full(
    r: GffStruct,
    *,
    source_type: str,
    vault: str,
    file_name: str,
    full_path: str,
    save_folder: Optional[str] = None,
    size_bytes: int = 0,
    modified_at: str = "",
) -> Dict[str, Any]:
    class_list = r.get("ClassList", []) or []
    classes_out = []
    total_level = 0
    for idx, cs in enumerate(class_list):
        cid = int(cs.get("Class", 0))
        clvl = int(cs.get("ClassLevel", 0))
        total_level += clvl
        classes_out.append(
            {"index": idx, "id": cid, "name": CLASSES.get(cid, f"Class {cid}"), "level": clvl}
        )

    ms = r.get("ModelScale")
    scale = {"x": 1.0, "y": 1.0, "z": 1.0}
    if isinstance(ms, GffStruct):
        scale = {
            "x": round(float(ms.get("x", 1.0)), 3),
            "y": round(float(ms.get("y", 1.0)), 3),
            "z": round(float(ms.get("z", 1.0)), 3),
        }

    first = get_loc_text(r, "FirstName")
    last = get_loc_text(r, "LastName")
    display_fallback = prettify_ros_name(file_name) if file_name.lower().endswith(".ros") else Path(file_name).stem

    xp = int(r.get("Experience", 0))
    return {
        "sourceType": source_type,
        "vault": vault,
        "saveFolder": save_folder,
        "file": file_name,
        "fullPath": full_path,
        "displayFallback": display_fallback,
        "firstName": first,
        "lastName": last,
        "description": get_loc_text(r, "Description"),
        "deity": str(r.get("Deity", "") or ""),
        "age": int(r.get("Age", 25)),
        "gender": int(r.get("Gender", 0)),
        "soundSetFile": int(r.get("SoundSetFile", 216)),
        "portrait": str(r.get("Portrait", "") or ""),
        "gold": int(r.get("Gold", 0)),
        "experience": xp,
        "totalLevel": total_level,
        "xpLevel": level_for_xp(xp),
        "classes": classes_out,
        "lvlStatCount": len(r.get("LvlStatList", []) or []),
        "attributes": {
            "Str": int(r.get("Str", 10)),
            "Dex": int(r.get("Dex", 10)),
            "Con": int(r.get("Con", 10)),
            "Int": int(r.get("Int", 10)),
            "Wis": int(r.get("Wis", 10)),
            "Cha": int(r.get("Cha", 10)),
        },
        "combat": {
            "hitPoints": int(r.get("HitPoints", 10)),
            "maxHitPoints": int(r.get("MaxHitPoints", 10)),
            "currentHitPoints": int(r.get("CurrentHitPoints", 10)),
            "skillPoints": int(r.get("SkillPoints", 0)),
            "baseAttackBonus": int(r.get("BaseAttackBonus", 0)),
        },
        "alignment": {
            "goodEvil": int(r.get("GoodEvil", 50)),
            "lawfulChaotic": int(r.get("LawfulChaotic", 50)),
        },
        "race": int(r.get("Race", 6)),
        "subrace": int(r.get("Subrace", 17)),
        "appearance": {
            "type": int(r.get("Appearance_Type", 6)),
            "head": int(r.get("Appearance_Head", 1)),
            "hair": int(r.get("Appearance_Hair", 1)),
            "fhair": int(r.get("Appearance_FHair", 0)),
            "wings": int(r.get("Wings", 0)),
            "tail": int(r.get("Tail", 0)),
            "neverDrawHelmet": int(r.get("NeverDrawHelmet", 0)),
            "modelScale": scale,
        },
        "tints": {
            "head": read_tint_triplet(r, "Tint_Head"),
            "hair": read_tint_triplet(r, "Tint_Hair"),
        },
        "inventory": {
            "equipped": [
                ITEM_CATALOG.describe_item_struct(s, idx)
                for idx, s in enumerate(r.get("Equip_ItemList", []) or [])
                if isinstance(s, GffStruct)
            ],
            "backpack": [
                ITEM_CATALOG.describe_item_struct(s, idx)
                for idx, s in enumerate(r.get("ItemList", []) or [])
                if isinstance(s, GffStruct)
            ],
        },
        "sizeBytes": size_bytes,
        "modifiedAt": modified_at,
    }


def apply_edits_to_struct(r: GffStruct, payload: Dict[str, Any]) -> None:
    if "firstName" in payload:
        # Don't overwrite TLK strref-only companions with empty string unless user typed one
        fn = str(payload["firstName"])
        existing_fn = get_loc_text(r, "FirstName")
        if fn or existing_fn:
            set_loc_text(r, "FirstName", fn)
    if "lastName" in payload:
        ln = str(payload["lastName"])
        existing_ln = get_loc_text(r, "LastName")
        if ln or existing_ln:
            set_loc_text(r, "LastName", ln)
    if "description" in payload:
        set_loc_text(r, "Description", str(payload["description"]))
    if "deity" in payload:
        r.set_value("Deity", str(payload["deity"]), GFF_CEXOS_STRING)
    if "age" in payload:
        r.set_value("Age", max(1, min(9999, int(payload["age"]))), GFF_INT)
    if "gender" in payload:
        r.set_value("Gender", max(0, min(1, int(payload["gender"]))), GFF_BYTE)
    if "soundSetFile" in payload:
        r.set_value("SoundSetFile", max(0, min(65535, int(payload["soundSetFile"]))), GFF_WORD)
    if "portrait" in payload:
        r.set_value("Portrait", str(payload["portrait"])[:32], GFF_CRESREF)

    if "gold" in payload:
        r.set_value("Gold", max(0, min(0xFFFFFFFF, int(payload["gold"]))), GFF_DWORD)
    if "experience" in payload:
        r.set_value("Experience", max(0, min(0xFFFFFFFF, int(payload["experience"]))), GFF_DWORD)

    attrs = payload.get("attributes")
    if isinstance(attrs, dict):
        for stat in ("Str", "Dex", "Con", "Int", "Wis", "Cha"):
            if stat in attrs:
                r.set_value(stat, max(1, min(255, int(attrs[stat]))), GFF_BYTE)

    combat = payload.get("combat")
    if isinstance(combat, dict):
        if "hitPoints" in combat:
            r.set_value("HitPoints", max(1, min(32767, int(combat["hitPoints"]))), GFF_SHORT)
        if "maxHitPoints" in combat:
            mhp = max(1, min(32767, int(combat["maxHitPoints"])))
            r.set_value("MaxHitPoints", mhp, GFF_SHORT)
            if "PregameCurrent" in r.fields:
                r.set_value("PregameCurrent", mhp, GFF_SHORT)
        if "currentHitPoints" in combat:
            r.set_value("CurrentHitPoints", max(1, min(32767, int(combat["currentHitPoints"]))), GFF_SHORT)
        if "skillPoints" in combat:
            r.set_value("SkillPoints", max(0, min(65535, int(combat["skillPoints"]))), GFF_WORD)
        if "baseAttackBonus" in combat:
            r.set_value("BaseAttackBonus", max(0, min(255, int(combat["baseAttackBonus"]))), GFF_BYTE)

    align = payload.get("alignment")
    if isinstance(align, dict):
        if "goodEvil" in align:
            r.set_value("GoodEvil", max(0, min(100, int(align["goodEvil"]))), GFF_BYTE)
        if "lawfulChaotic" in align:
            r.set_value("LawfulChaotic", max(0, min(100, int(align["lawfulChaotic"]))), GFF_BYTE)

    if "race" in payload:
        r.set_value("Race", max(0, min(255, int(payload["race"]))), GFF_BYTE)
    if "subrace" in payload:
        r.set_value("Subrace", max(0, min(255, int(payload["subrace"]))), GFF_BYTE)

    app = payload.get("appearance")
    if isinstance(app, dict):
        if "type" in app:
            r.set_value("Appearance_Type", max(0, min(65535, int(app["type"]))), GFF_WORD)
        if "head" in app:
            r.set_value("Appearance_Head", max(0, min(255, int(app["head"]))), GFF_BYTE)
        if "hair" in app:
            r.set_value("Appearance_Hair", max(0, min(255, int(app["hair"]))), GFF_BYTE)
        if "fhair" in app:
            r.set_value("Appearance_FHair", max(0, min(255, int(app["fhair"]))), GFF_BYTE)
        if "wings" in app:
            r.set_value("Wings", max(0, min(255, int(app["wings"]))), GFF_BYTE)
        if "tail" in app:
            r.set_value("Tail", max(0, min(255, int(app["tail"]))), GFF_BYTE)
        if "neverDrawHelmet" in app:
            r.set_value("NeverDrawHelmet", 1 if app["neverDrawHelmet"] else 0, GFF_INT)
        ms_in = app.get("modelScale")
        if isinstance(ms_in, dict):
            ms = r.get("ModelScale")
            if isinstance(ms, GffStruct):
                for axis in ("x", "y", "z"):
                    if axis in ms_in:
                        ms.set_value(axis, max(0.25, min(3.0, float(ms_in[axis]))), GFF_FLOAT)

    tints = payload.get("tints")
    if isinstance(tints, dict):
        if isinstance(tints.get("head"), dict):
            write_tint_triplet(r, "Tint_Head", tints["head"])
        if isinstance(tints.get("hair"), dict):
            write_tint_triplet(r, "Tint_Hair", tints["hair"])

    classes_in = payload.get("classes")
    if isinstance(classes_in, list):
        class_list = r.get("ClassList", []) or []
        for item in classes_in:
            idx = int(item.get("index", -1))
            if 0 <= idx < len(class_list) and "level" in item:
                new_lvl = max(1, min(30, int(item["level"])))
                class_list[idx].set_value("ClassLevel", new_lvl, GFF_SHORT)


def respec_struct_to_level1(r: GffStruct, new_class_id: int, auto_align: bool = True, keep_xp: bool = True) -> None:
    """
    Cleanly respecs a character GFF struct to Level 1 of `new_class_id`,
    preserving XP (by default), Gold, Race/Subrace, Appearance, Tints, and Gear
    so NWN2's in-game Level Up button rebuilds all levels cleanly.
    """
    rule = BASE_CLASS_BY_ID.get(int(new_class_id))
    if not rule:
        raise ValueError(f"Unsupported base class ID for respec: {new_class_id}")

    if not keep_xp:
        r.set_value("Experience", 0, GFF_DWORD)

    # Optionally adjust alignment so class prerequisites (e.g. Paladin = Lawful Good) are satisfied
    if auto_align and rule["autoAlign"] is not None:
        lc, ge = rule["autoAlign"]
        r.set_value("LawfulChaotic", lc, GFF_BYTE)
        r.set_value("GoodEvil", ge, GFF_BYTE)

    # Compute Level 1 HP, Saves, Skill Points
    con_score = int(r.get("Con", 10))
    int_score = int(r.get("Int", 10))
    con_mod = (con_score - 10) // 2
    int_mod = (int_score - 10) // 2
    race_id = int(r.get("Race", 6))

    hit_die = int(rule["hitDie"])
    max_hp = max(1, hit_die + con_mod)
    r.set_value("HitPoints", hit_die, GFF_SHORT)
    r.set_value("MaxHitPoints", max_hp, GFF_SHORT)
    r.set_value("CurrentHitPoints", max_hp, GFF_SHORT)
    if "PregameCurrent" in r.fields:
        r.set_value("PregameCurrent", max_hp, GFF_SHORT)

    r.set_value("BaseAttackBonus", int(rule["bab1"]), GFF_BYTE)
    fort, ref, will = rule["saves"]
    r.set_value("FortSaveThrow", fort, GFF_CHAR)
    r.set_value("RefSaveThrow", ref, GFF_CHAR)
    r.set_value("WillSaveThrow", will, GFF_CHAR)

    # Reset SkillList ranks to 0 and grant Level 1 skill points pool
    existing_skills = r.get("SkillList", []) or []
    skill_count = len(existing_skills) if existing_skills else 30
    zero_skills = [GffStruct(struct_id=0, fields={"Rank": GffField(GFF_BYTE, 0)}) for _ in range(skill_count)]
    r.set_value("SkillList", zero_skills, GFF_LIST)

    base_sp = max(1, int(rule["skillPts"]) + int_mod) * 4 + (4 if race_id == 6 else 0)
    r.set_value("SkillPoints", base_sp, GFF_WORD)

    # Reset ClassList to a single Level 1 entry for the new class
    class_struct = GffStruct(
        struct_id=2,
        fields={
            "Class": GffField(GFF_INT, int(new_class_id)),
            "ClassLevel": GffField(GFF_SHORT, 1),
        },
    )
    r.set_value("ClassList", [class_struct], GFF_LIST)

    # CRITICAL: Reset MClassLevUpIn to 0 (prevent out-of-bounds crash on Level Up after multiclass respec!)
    r.set_value("MClassLevUpIn", 0, GFF_BYTE)
    if "StartingPackage" in r.fields:
        r.set_value("StartingPackage", int(rule.get("pkg", 0)), GFF_BYTE)

    # Reset FeatList to Level 1 core proficiencies/class feats
    feat_structs = [GffStruct(struct_id=1, fields={"Feat": GffField(GFF_WORD, fid)}) for fid in rule["feats"]]
    r.set_value("FeatList", feat_structs, GFF_LIST)

    # Reset LvlStatList to a single clean Level 1 entry
    lvl_skills = [GffStruct(struct_id=0, fields={"Rank": GffField(GFF_BYTE, 0)}) for _ in range(skill_count)]
    lvl_feats = [GffStruct(struct_id=0, fields={"Feat": GffField(GFF_WORD, fid)}) for fid in rule["feats"]]
    lvl1_struct = GffStruct(
        struct_id=0,
        fields={
            "LvlStatHitDie": GffField(GFF_BYTE, hit_die),
            "LvlStatClass": GffField(GFF_BYTE, int(new_class_id)),
            "EpicLevel": GffField(GFF_BYTE, 0),
            "SkillPoints": GffField(GFF_WORD, 0),
            "SkillList": GffField(GFF_LIST, lvl_skills),
            "FeatList": GffField(GFF_LIST, lvl_feats),
        },
    )
    r.set_value("LvlStatList", [lvl1_struct], GFF_LIST)


# --- Vault Helpers ---

def extract_vault_summary(vault: str, path: Path) -> Dict[str, Any]:
    gff = parse_gff(path.read_bytes())
    st = path.stat()
    return struct_to_summary(
        gff.root,
        source_type="vault",
        vault=vault,
        file_name=path.name,
        size_bytes=st.st_size,
        modified_at=datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
    )


def extract_vault_full(vault: str, path: Path) -> Dict[str, Any]:
    gff = parse_gff(path.read_bytes())
    st = path.stat()
    return struct_to_full(
        gff.root,
        source_type="vault",
        vault=vault,
        file_name=path.name,
        full_path=str(path),
        size_bytes=st.st_size,
        modified_at=datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
    )


def create_vault_backup(vault: str, path: Path, prefix: str = "") -> str:
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    tag = f"{prefix}__" if prefix else ""
    backup_name = f"{tag}{vault}__{path.stem}__{ts}.bic"
    shutil.copy2(path, BACKUP_DIR / backup_name)
    return backup_name


def list_vault_backups(vault: str, filename: str) -> List[Dict[str, Any]]:
    stem = Path(filename).stem
    prefix = f"{vault}__{stem}__"
    results = []
    for p in sorted(BACKUP_DIR.glob(f"{prefix}*.bic"), reverse=True):
        st = p.stat()
        results.append(
            {
                "backupFile": p.name,
                "sizeBytes": st.st_size,
                "createdAt": datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
            }
        )
    return results


def apply_vault_edits(vault: str, path: Path, payload: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    backup_name = create_vault_backup(vault, path)
    gff = parse_gff(path.read_bytes())
    apply_edits_to_struct(gff.root, payload)
    out_bytes = serialize_gff(gff)
    tmp_path = path.with_suffix(".bic.tmp")
    tmp_path.write_bytes(out_bytes)
    os.replace(tmp_path, path)
    return backup_name, extract_vault_full(vault, path)


# --- Saved Game Helpers ---

def _sanitize_save_key(save_folder: str) -> str:
    return "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in save_folder)


def create_save_backup(save_folder: str, resgff_path: Path) -> str:
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    key = _sanitize_save_key(save_folder)
    backup_name = f"save__{key}__{ts}__resgff.zip"
    shutil.copy2(resgff_path, BACKUP_DIR / backup_name)
    return backup_name


def list_save_backups(save_folder: str) -> List[Dict[str, Any]]:
    key = _sanitize_save_key(save_folder)
    prefix = f"save__{key}__"
    results = []
    for p in sorted(BACKUP_DIR.glob(f"{prefix}*resgff.zip"), reverse=True):
        st = p.stat()
        results.append(
            {
                "backupFile": p.name,
                "sizeBytes": st.st_size,
                "createdAt": datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
            }
        )
    return results


def list_saves() -> List[Dict[str, Any]]:
    if not SAVES_DIR.is_dir():
        return []
    saves = []
    dirs = sorted(
        [p for p in SAVES_DIR.iterdir() if p.is_dir() and (p / "resgff.zip").is_file()],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for sv in dirs:
        sname = (sv / "savename.txt").read_text(errors="replace").strip() if (sv / "savename.txt").exists() else sv.name
        mod = (sv / "currentmodule.txt").read_text(errors="replace").strip() if (sv / "currentmodule.txt").exists() else ""
        st = (sv / "resgff.zip").stat()
        saves.append(
            {
                "saveFolder": sv.name,
                "saveName": sname or sv.name,
                "module": mod,
                "modifiedAt": datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
            }
        )
    return saves


def list_save_characters(save_folder: str) -> List[Dict[str, Any]]:
    sv = safe_save_dir(save_folder)
    rz = sv / "resgff.zip"
    st = rz.stat()
    mod_time = datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M")
    chars: List[Dict[str, Any]] = []

    with zipfile.ZipFile(rz, "r") as zf:
        names = zf.namelist()
        # Player first, then companions sorted alphabetically
        ordered = []
        if "player.bic" in names:
            ordered.append("player.bic")
        ordered.extend(sorted([n for n in names if n.lower().endswith(".ros")]))

        for entry in ordered:
            try:
                raw = zf.read(entry)
                gff = parse_gff(raw)
                chars.append(
                    struct_to_summary(
                        gff.root,
                        source_type="save",
                        vault="saves",
                        file_name=entry,
                        save_folder=save_folder,
                        size_bytes=len(raw),
                        modified_at=mod_time,
                    )
                )
            except Exception as exc:
                chars.append(
                    {
                        "sourceType": "save",
                        "vault": "saves",
                        "saveFolder": save_folder,
                        "file": entry,
                        "name": prettify_ros_name(entry),
                        "error": str(exc),
                    }
                )
    return chars


def extract_save_character_full(save_folder: str, entry: str) -> Dict[str, Any]:
    sv = safe_save_dir(save_folder)
    entry = safe_save_entry(entry)
    rz = sv / "resgff.zip"
    st = rz.stat()
    mod_time = datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S")
    with zipfile.ZipFile(rz, "r") as zf:
        if entry not in zf.namelist():
            raise FileNotFoundError(f"Entry {entry} not found in {save_folder}/resgff.zip")
        raw = zf.read(entry)
    gff = parse_gff(raw)
    return struct_to_full(
        gff.root,
        source_type="save",
        vault="saves",
        file_name=entry,
        full_path=f"{rz} :: {entry}",
        save_folder=save_folder,
        size_bytes=len(raw),
        modified_at=mod_time,
    )


def apply_save_edits(save_folder: str, entry: str, payload: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    sv = safe_save_dir(save_folder)
    entry = safe_save_entry(entry)
    rz = sv / "resgff.zip"
    backup_name = create_save_backup(save_folder, rz)

    replacements: Dict[str, bytes] = {}
    with zipfile.ZipFile(rz, "r") as zf:
        names = zf.namelist()
        if entry not in names:
            raise FileNotFoundError(f"Entry {entry} not found in {save_folder}/resgff.zip")

        # Edit primary entry (player.bic or <companion>.ros)
        gff = parse_gff(zf.read(entry))
        apply_edits_to_struct(gff.root, payload)
        replacements[entry] = serialize_gff(gff)

        # If editing player.bic, ALSO sync playerlist.ifo Mod_PlayerList[0] so NWN2 loads the edits in-game!
        if entry.lower() == "player.bic" and "playerlist.ifo" in names:
            ifo = parse_gff(zf.read("playerlist.ifo"))
            plist = ifo.root.get("Mod_PlayerList")
            if isinstance(plist, list) and len(plist) > 0 and isinstance(plist[0], GffStruct):
                apply_edits_to_struct(plist[0], payload)
                replacements["playerlist.ifo"] = serialize_gff(ifo)

        # Rewrite zip atomically preserving all other entries & compression
        tmp_zip = rz.with_suffix(".zip.tmp")
        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as out_zf:
            for info in zf.infolist():
                if info.filename in replacements:
                    out_zf.writestr(info.filename, replacements[info.filename], compress_type=info.compress_type)
                else:
                    out_zf.writestr(info, zf.read(info.filename))

    os.replace(tmp_zip, rz)
    return backup_name, extract_save_character_full(save_folder, entry)


class ForgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        sys.stdout.write(f"[DM Forge] {self.address_string()} - {format % args}\n")
        sys.stdout.flush()

    def send_json(self, data: Any, status: int = 200) -> None:
        body = json.dumps(data, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, message: str, status: int = 400) -> None:
        self.send_json({"error": message}, status=status)

    def read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        route = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        try:
            if route == "/api/lookups":
                self.send_json(
                    {
                        "races": RACES,
                        "subraces": SUBRACES,
                        "appearances": APPEARANCES,
                        "classes": [{"id": k, "name": v} for k, v in sorted(CLASSES.items())],
                        "baseClasses": BASE_CLASS_RULES,
                        "wings": WINGS,
                        "tails": TAILS,
                        "genders": GENDERS,
                        "soundsets": ITEM_CATALOG.get_soundsets(),
                        "xpTable": XP_TABLE,
                        "appVersion": APP_VERSION,
                        "nwn2Root": str(NWN2_ROOT),
                    }
                )
                return

            if route == "/api/voice/devices":
                self.send_json({"ok": True, "devices": list_microphones()})
                return

            if route == "/api/voice/poll":
                self.send_json(VOICE_MANAGER.poll())
                return

            if route == "/api/vaults":
                vaults_data = []
                for v in ALLOWED_VAULTS:
                    vdir = NWN2_ROOT / v
                    chars = []
                    if vdir.is_dir():
                        for p in sorted(vdir.glob("*.bic"), key=lambda x: x.stat().st_mtime, reverse=True):
                            try:
                                chars.append(extract_vault_summary(v, p))
                            except Exception as exc:
                                chars.append(
                                    {
                                        "sourceType": "vault",
                                        "vault": v,
                                        "file": p.name,
                                        "name": p.stem,
                                        "error": str(exc),
                                    }
                                )
                    vaults_data.append({"vault": v, "path": str(vdir), "characters": chars})
                self.send_json({"vaults": vaults_data})
                return

            if route == "/api/saves":
                self.send_json({"saves": list_saves()})
                return

            if route == "/api/save/characters":
                save_folder = qs.get("saveFolder", [""])[0]
                self.send_json({"saveFolder": save_folder, "characters": list_save_characters(save_folder)})
                return

            if route == "/api/3d/parts":
                race = int(qs.get("race", ["6"])[0])
                subrace = int(qs.get("subrace", ["17"])[0])
                appearance = int(qs.get("appearance", ["6"])[0])
                gender = int(qs.get("gender", ["0"])[0])
                self.send_json(ASSET_INDEX.list_available_parts(race, subrace, appearance, gender))
                return

            if route == "/api/3d/model":
                race = int(qs.get("race", ["6"])[0])
                subrace = int(qs.get("subrace", ["17"])[0])
                appearance = int(qs.get("appearance", ["6"])[0])
                gender = int(qs.get("gender", ["0"])[0])
                head_id = int(qs.get("head", ["1"])[0])
                hair_id = int(qs.get("hair", ["1"])[0])
                fhair_id = int(qs.get("fhair", ["0"])[0])
                include_body = qs.get("body", ["1"])[0] != "0"
                self.send_json(
                    get_character_3d_model(
                        race, subrace, appearance, gender, head_id, hair_id, fhair_id, include_body
                    )
                )
                return

            if route == "/api/3d/texture":
                diff = qs.get("diff", [""])[0]
                tint = qs.get("tint", [""])[0]
                t1 = qs.get("t1", [""])[0]
                t2 = qs.get("t2", [""])[0]
                t3 = qs.get("t3", [""])[0]
                png = render_tinted_texture_png(diff, tint, t1, t2, t3)
                if not png:
                    self.send_response(HTTPStatus.NOT_FOUND)
                    self.end_headers()
                    return
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "image/png")
                self.send_header("Content-Length", str(len(png)))
                self.send_header("Cache-Control", "max-age=300")
                self.end_headers()
                self.wfile.write(png)
                return

            if route == "/api/items/catalog":
                q = qs.get("q", [""])[0]
                cat = qs.get("category", ["All"])[0]
                subtype = qs.get("subtype", ["All"])[0]
                magic_only = qs.get("magicOnly", ["0"])[0] == "1"
                sort_by = qs.get("sort", ["name"])[0]
                limit = min(150, max(10, int(qs.get("limit", ["60"])[0])))
                offset = max(0, int(qs.get("offset", ["0"])[0]))
                self.send_json(
                    ITEM_CATALOG.search(
                        query=q,
                        category=cat,
                        subtype=subtype,
                        magic_only=magic_only,
                        sort_by=sort_by,
                        limit=limit,
                        offset=offset,
                    )
                )
                return

            if route == "/api/items/icon":
                icon_id = int(qs.get("id", ["0"])[0])
                png = ITEM_CATALOG.get_icon_png(icon_id)
                if not png:
                    self.send_response(HTTPStatus.NOT_FOUND)
                    self.end_headers()
                    return
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "image/png")
                self.send_header("Content-Length", str(len(png)))
                self.send_header("Cache-Control", "max-age=3600")
                self.end_headers()
                self.wfile.write(png)
                return

            if route == "/api/voice/preview":
                sid = int(qs.get("id", ["216"])[0])
                clip = int(qs.get("clip", ["0"])[0])
                res = ITEM_CATALOG.get_voice_preview_audio(sid, clip)
                if not res:
                    self.send_error_json("No audio sample found for this voice set.", status=404)
                    return
                audio_bytes, ctype = res
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(audio_bytes)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(audio_bytes)
                return

            if route == "/api/crafter/meta":
                self.send_json(
                    {
                        "baseItems": FORGE_BASE_ITEMS,
                        "enchantments": ENCHANTMENT_DEFS,
                        "customItems": list_custom_utis(CUSTOM_ITEMS_DIR),
                    }
                )
                return

            if route == "/api/3d/item":
                ic = qs.get("itemClass", [""])[0]
                mt = int(qs.get("modelType", ["2"])[0])
                p1 = int(qs.get("p1", ["1"])[0])
                p2 = int(qs.get("p2", ["1"])[0])
                p3 = int(qs.get("p3", ["1"])[0])
                self.send_json(get_item_3d_model(ic, mt, p1, p2, p3))
                return

            if route == "/api/3d/creature":
                app_id = int(qs.get("appearance", ["6"])[0])
                race = int(qs.get("race", ["6"])[0])
                subrace = int(qs.get("subrace", ["17"])[0])
                gender = int(qs.get("gender", ["0"])[0])
                head = int(qs.get("head", ["1"])[0])
                hair = int(qs.get("hair", ["1"])[0])
                model_stem = CREATURE_CATALOG.get_appearance_model_stem(app_id)
                self.send_json(get_creature_3d_model(app_id, model_stem, race, subrace, gender, head, hair))
                return

            if route == "/api/procedural/floors":
                from nwn2_interior_shells import CONTIGUOUS_MEGA_DUNGEONS, get_world_shell_blueprint
                floors = []
                for idx, (_, area, _) in enumerate(CONTIGUOUS_MEGA_DUNGEONS):
                    fp = get_world_shell_blueprint("dungeon", idx)
                    floors.append({k: fp[k] for k in ("floorTiles", "entrySpot", "tileSize")}
                                  if fp and fp["shellResRef"] == area else None)
                self.send_json({"floors": floors})
                return

            if route == "/api/procedural/meta":
                self.send_json(
                    {
                        "endpoints": DEFAULT_LM_ENDPOINTS,
                        "defaultSystemPrompt": DEFAULT_SYSTEM_PROMPT,
                        "archetypes": ROOM_ARCHETYPES,
                        "placeables": PLACEABLE_CATALOG,
                        "spawnRules": SPAWN_RULES,
                        "behaviors": BEHAVIORS,
                        "factions": [
                            {"id": 1, "name": "Hostile (Enemy — Attacks Player)"},
                            {"id": 2, "name": "Commoner (Universal Harmless Neutral)"},
                            {"id": 3, "name": "Merchant (Friendly Vendor)"},
                            {"id": 4, "name": "Defender (Allied Watch / Guards)"},
                            {"id": 5, "name": "Module Good / Allied Faction"},
                            {"id": 6, "name": "Module Neutral Guild"},
                            {"id": 7, "name": "Module Evil / Antagonist Faction"},
                        ],
                        "allegiancePresets": PLAYER_ALLEGIANCE_PRESETS,
                    }
                )
                return

            if route == "/api/procedural/test-lm":
                url = qs.get("url", [DEFAULT_LM_ENDPOINTS[0]["url"]])[0]
                api_key = qs.get("apiKey", ["lm-studio"])[0]
                self.send_json(test_lm_studio(url, api_key=api_key))
                return

            if route == "/api/procedural/logs":
                self.send_json({"logs": get_ai_transactions()})
                return

            if route == "/api/settings/paths":
                self.send_json(_get_paths_status())
                return

            if route == "/api/dm/status":
                install = detect_nwn2_install_and_goat(ASSET_INDEX.data_dir)
                state = load_toolkit_state()
                # Collect all .bic files across localvault / dmvault / servervault for quick inspection
                bics: List[Dict[str, str]] = []
                for vdir_name in ("localvault", "dmvault", "servervault"):
                    vdir = NWN2_ROOT / vdir_name
                    if vdir.exists():
                        for bp in sorted(vdir.rglob("*.bic")):
                            rel = str(bp.relative_to(NWN2_ROOT)).replace("\\", "/")
                            bics.append({"vault": vdir_name, "name": bp.stem, "relPath": rel})
                self.send_json({
                    "ok": True,
                    "install": install,
                    "state": state,
                    "commands": NWN2_DM_COMMANDS,
                    "vfxCatalog": NWN2_VFX_CATALOG,
                    "vaultBics": bics[:120],
                })
                return

            if route == "/api/dm/spec":
                spec_path = STATIC_DIR.parent / "docs" / "nwn2-ee-dm-tools-spec.md"
                txt = spec_path.read_text(encoding="utf-8") if spec_path.exists() else "# NWN2:EE DM Tools Specification\n\nSpecification file not found."
                self.send_json({"ok": True, "markdown": txt})
                return

            if route == "/api/world/lore/meta":
                self.send_json({
                    "ok": True,
                    "pillars": WORLD_PILLAR_META,
                    "overlayLayers": OVERLAY_LAYERS,
                    "polti36": POLTI_36_SITUATIONS,
                    "mythicStructures": MYTHIC_STRUCTURES,
                    "psychologyProfiles": PSYCHOLOGY_PROFILES,
                    "defaultBible": default_world_bible(),
                    "googleDriveFolder": detect_google_drive_folder(),
                })
                return

            if route == "/api/dm/inspect-bic":
                rel = qs.get("relPath", [""])[0].strip()
                if not rel:
                    self.send_json({"error": "Missing relPath"}, 400)
                    return
                target_path = (NWN2_ROOT / rel).resolve()
                if not str(target_path).lower().startswith(str(NWN2_ROOT.resolve()).lower()) or not target_path.exists():
                    self.send_json({"error": f"Vault file not found: {rel}"}, 404)
                    return
                self.send_json({
                    "ok": True,
                    "relPath": rel,
                    "localVars": read_gff_local_vars(target_path),
                    "inventory": audit_bic_inventory_flags(target_path),
                })
                return

            if route == "/api/procedural/modules":
                self.send_json({"modules": list_nwn2_modules(NWN2_ROOT)})
                return

            if route == "/api/procedural/modules/plan":
                folder = qs.get("folder", [""])[0]
                self.send_json({"ok": True, "plan": load_module_procedural_plan(NWN2_ROOT, folder)})
                return

            if route == "/api/creatures/meta":
                mods = list_module_folders(NWN2_ROOT)
                self.send_json(
                    {
                        "factions": [
                            {"id": 1, "name": "Hostile (Enemy — Attacks Player)"},
                            {"id": 2, "name": "Commoner (Universal Harmless Neutral)"},
                            {"id": 3, "name": "Merchant (Friendly Vendor)"},
                            {"id": 4, "name": "Defender (Allied Watch / Guards)"},
                            {"id": 5, "name": "Module Good / Allied Faction"},
                            {"id": 6, "name": "Module Neutral Guild"},
                            {"id": 7, "name": "Module Evil / Antagonist Faction"},
                        ],
                        "allegiancePresets": PLAYER_ALLEGIANCE_PRESETS,
                        "presets": ENCOUNTER_PRESETS,
                        "modules": mods,
                        "customCreatures": list_utcs_in_dir(CUSTOM_CREATURES_DIR, "custom", "custom_creatures"),
                    }
                )
                return

            if route == "/api/creatures/catalog":
                q = qs.get("q", [""])[0]
                sort_by = qs.get("sort", ["cr_asc"])[0]
                self.send_json(CREATURE_CATALOG.search(query=q, sort_by=sort_by, limit=80))
                return

            if route == "/api/creatures/module":
                mod = qs.get("module", [""])[0]
                if not mod or "/" in mod or "\\" in mod or ".." in mod:
                    raise ValueError("Invalid module name.")
                mod_dir = (NWN2_ROOT / "modules" / mod).resolve()
                self.send_json({"module": mod, "creatures": list_utcs_in_dir(mod_dir, "module", mod)})
                return

            if route == "/api/creatures/load":
                stype = qs.get("sourceType", ["template"])[0]
                sname = qs.get("sourceName", [""])[0]
                fname = qs.get("file", [""])[0]
                if stype == "template":
                    gff = CREATURE_CATALOG.load_template_gff(fname)
                    self.send_json({"creature": utc_to_dict(gff.root, source_type="template", source_name="bestiary", file_name=f"{fname}.utc")})
                elif stype == "module":
                    if not sname or "/" in sname or "\\" in sname or ".." in sname or "/" in fname or "\\" in fname or ".." in fname:
                        raise ValueError("Invalid module or filename.")
                    p = (NWN2_ROOT / "modules" / sname / fname).resolve()
                    gff = parse_gff(p.read_bytes())
                    self.send_json({"creature": utc_to_dict(gff.root, source_type="module", source_name=sname, file_name=p.name)})
                elif stype == "custom":
                    if "/" in fname or "\\" in fname or ".." in fname:
                        raise ValueError("Invalid filename.")
                    p = (CUSTOM_CREATURES_DIR / fname).resolve()
                    gff = parse_gff(p.read_bytes())
                    self.send_json({"creature": utc_to_dict(gff.root, source_type="custom", source_name="custom_creatures", file_name=p.name)})
                else:
                    raise ValueError(f"Unknown creature sourceType: {stype}")
                return

            if route == "/api/character":
                source_type = qs.get("sourceType", ["vault"])[0]
                if source_type == "save":
                    save_folder = qs.get("saveFolder", [""])[0]
                    entry = qs.get("file", [""])[0]
                    self.send_json(
                        {
                            "character": extract_save_character_full(save_folder, entry),
                            "backups": list_save_backups(save_folder),
                        }
                    )
                else:
                    vault = qs.get("vault", [""])[0]
                    filename = qs.get("file", [""])[0]
                    path = safe_vault_file(vault, filename)
                    self.send_json(
                        {
                            "character": extract_vault_full(vault, path),
                            "backups": list_vault_backups(vault, filename),
                        }
                    )
                return

            # Static files
            rel = "index.html" if route in ("", "/") else route.lstrip("/")
            file_path = (STATIC_DIR / rel).resolve()
            if not file_path.is_relative_to(STATIC_DIR.resolve()) or not file_path.is_file():
                self.send_response(HTTPStatus.NOT_FOUND)
                self.end_headers()
                self.wfile.write(b"Not found")
                return

            ctype, _ = mimetypes.guess_type(str(file_path))
            data = file_path.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
        except FileNotFoundError as exc:
            self.send_error_json(str(exc), status=404)
        except ValueError as exc:
            self.send_error_json(str(exc), status=400)
        except Exception as exc:
            self.send_error_json(f"Server error: {exc}", status=500)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        route = parsed.path

        try:
            body = self.read_json_body()

            if route == "/api/character/save":
                source_type = str(body.get("sourceType", "vault"))
                edits = body.get("edits", {})
                if source_type == "save":
                    save_folder = str(body.get("saveFolder", ""))
                    entry = str(body.get("file", ""))
                    backup_name, updated = apply_save_edits(save_folder, entry, edits)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": updated,
                            "backups": list_save_backups(save_folder),
                        }
                    )
                else:
                    vault = str(body.get("vault", ""))
                    filename = str(body.get("file", ""))
                    path = safe_vault_file(vault, filename)
                    backup_name, updated = apply_vault_edits(vault, path, edits)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": updated,
                            "backups": list_vault_backups(vault, filename),
                        }
                    )
                return

            if route == "/api/procedural/generate":
                params = body.get("params", {})
                ai_cfg = body.get("aiConfig", {})
                locked_rooms = body.get("lockedRooms", [])
                feedback = str(body.get("feedback", ""))
                plan = generate_plan_with_lm_studio(params, ai_cfg, locked_rooms=locked_rooms, feedback=feedback)
                self.send_json({"ok": True, "plan": plan})
                return

            if route == "/api/procedural/import-image":
                img_b64 = str(body.get("imageData", ""))
                theme = str(body.get("theme", "Imported Sketch Dungeon"))
                diff = int(body.get("difficulty", 5))
                faction = str(body.get("faction", "Shadow Raiders"))
                plan = import_image_to_room_graph(img_b64, theme=theme, difficulty=diff, faction=faction)
                self.send_json({"ok": True, "plan": plan})
                return

            if route == "/api/procedural/logs/clear":
                clear_ai_transactions()
                self.send_json({"ok": True, "logs": []})
                return

            if route == "/api/procedural/generate-dialogue":
                npc_name = str(body.get("npcName", "Dungeon Guide"))
                room_name = str(body.get("roomName", "Entrance Hall"))
                theme = str(body.get("theme", "Forgotten Ruins"))
                faction = str(body.get("faction", "Ironfang Raiders"))
                hooks = str(body.get("storyHooks", ""))
                personality = str(body.get("personality", "Cautious local"))
                ai_cfg = body.get("aiConfig", {})

                fallback = build_default_dialogue_tree(npc_name, room_name, theme, faction, hooks)
                if not ai_cfg.get("useAi", True):
                    self.send_json({"ok": True, "source": "deterministic", "dialogue": fallback})
                    return

                prompt = (
                    f"Write a Neverwinter Nights 2 NPC dialogue tree for {npc_name} located in {room_name} ({theme}).\n"
                    f"Personality: {personality}. Local faction: {faction}. Story hook: {hooks}\n"
                    "Return ONLY JSON: {\"greeting\": string, \"branches\": [{\"player\": string, \"npc\": string, \"end\": bool}]} with 4 branches (last branch Farewell with end:true)."
                )
                txt, err = call_lm_studio_chat(
                    base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
                    model=str(ai_cfg.get("model", "")),
                    system_prompt=DEFAULT_SYSTEM_PROMPT,
                    user_prompt=prompt,
                    temperature=float(ai_cfg.get("temperature", 0.7)),
                    max_tokens=1200,
                    api_key=str(ai_cfg.get("apiKey", "lm-studio")),
                    action_label=f"AI Dialogue ({npc_name})",
                )
                parsed = _extract_json_block(txt or "") if not err else None
                if parsed and parsed.get("greeting") and isinstance(parsed.get("branches"), list):
                    self.send_json({"ok": True, "source": "lm_studio", "dialogue": parsed})
                else:
                    self.send_json({"ok": True, "source": "fallback", "dialogue": fallback, "note": err or "Fallback template used"})
                return

            if route == "/api/settings/paths":
                res = _apply_nwn2_paths(str(body.get("nwn2Root", "")), str(body.get("nwn2DataDir", "")))
                self.send_json({"ok": True, **res})
                return

            if route == "/api/settings/autodetect":
                found_root = _detect_nwn2_root(ignore_saved=True)
                found_data = _detect_nwn2_data_dir(ignore_saved=True)
                self.send_json({
                    "ok": True,
                    "nwn2Root": str(found_root) if found_root else "",
                    "nwn2RootExists": bool(found_root and found_root.is_dir()),
                    "nwn2DataDir": str(found_data) if found_data else "",
                    "nwn2DataDirExists": bool(found_data and found_data.is_dir()),
                })
                return

            if route == "/api/settings/browse-folder":
                title = str(body.get("title", "Select NWN2 Folder"))
                initial = str(body.get("initialDir", ""))
                chosen = _browse_windows_folder(title, initial)
                self.send_json({"ok": True, "path": chosen})
                return

            if route == "/api/procedural/project/save":
                plan = body.get("plan", {})
                mods_dir = NWN2_ROOT / "modules"
                mods_dir.mkdir(parents=True, exist_ok=True)
                raw_nm = str(plan.get("moduleFolder") or plan.get("moduleName") or "Forged_Dungeon").strip()
                slug = "".join(ch if ch.isalnum() or ch in (" ", "_", "-") else "_" for ch in raw_nm).strip()[:48] or "Forged_Dungeon"
                chosen = _browse_windows_file(
                    mode="save",
                    title="Save DM Forge Project (in NWN2 modules/)",
                    initial_dir=str(mods_dir),
                    default_name=f"{slug}.dmforge.json",
                )
                if not chosen:
                    self.send_json({"ok": False, "cancelled": True})
                    return
                dest = Path(chosen)
                dest.write_text(json.dumps(plan, indent=2), encoding="utf-8")
                self.send_json({"ok": True, "path": str(dest), "filename": dest.name})
                return

            if route == "/api/procedural/project/open":
                mods_dir = NWN2_ROOT / "modules"
                mods_dir.mkdir(parents=True, exist_ok=True)
                chosen = _browse_windows_file(
                    mode="open",
                    title="Open DM Forge Project (from NWN2 modules/)",
                    initial_dir=str(mods_dir),
                )
                if not chosen:
                    self.send_json({"ok": False, "cancelled": True})
                    return
                src = Path(chosen)
                loaded = json.loads(src.read_text(encoding="utf-8"))
                self.send_json({"ok": True, "path": str(src), "filename": src.name, "plan": loaded})
                return

            if route == "/api/world/campaign/save":
                camp = body.get("campaign", {})
                mods_dir = NWN2_ROOT / "modules"
                mods_dir.mkdir(parents=True, exist_ok=True)
                raw_nm = str(camp.get("campaignName") or "Forged_Campaign").strip()
                slug = "".join(ch if ch.isalnum() or ch in (" ", "_", "-") else "_" for ch in raw_nm).strip()[:48] or "Forged_Campaign"
                chosen = _browse_windows_file(
                    mode="save",
                    title="Save World Campaign Project (.campaign.json in NWN2 modules/)",
                    initial_dir=str(mods_dir),
                    default_name=f"{slug}.campaign.json",
                )
                if not chosen:
                    self.send_json({"ok": False, "cancelled": True})
                    return
                dest = Path(chosen)
                dest.write_text(json.dumps(camp, indent=2), encoding="utf-8")
                self.send_json({"ok": True, "path": str(dest), "filename": dest.name})
                return

            if route == "/api/world/campaign/open":
                mods_dir = NWN2_ROOT / "modules"
                mods_dir.mkdir(parents=True, exist_ok=True)
                chosen = _browse_windows_file(
                    mode="open",
                    title="Open World Campaign Project (.campaign.json / campaign_manifest.json)",
                    initial_dir=str(mods_dir),
                )
                if not chosen:
                    self.send_json({"ok": False, "cancelled": True})
                    return
                src = Path(chosen)
                loaded = json.loads(src.read_text(encoding="utf-8"))
                self.send_json({"ok": True, "path": str(src), "filename": src.name, "campaign": loaded})
                return

            if route == "/api/world/scan-map":
                res = scan_world_map_with_vision(
                    image_data_url=str(body.get("imageData", "")),
                    ai_cfg=body.get("aiConfig", {}),
                )
                self.send_json(res)
                return

            if route == "/api/world/stitch":
                res = stitch_nwn2_campaign(
                    nwn2_root=NWN2_ROOT,
                    campaign_name=str(body.get("campaignName", "Forged World Campaign")),
                    module_folders=body.get("modules", []),
                    portals=body.get("portals", []),
                    start_module=str(body.get("startModule", "")),
                )
                self.send_json(res)
                return

            if route == "/api/world/lore/generate":
                res = generate_world_pillar_with_ai(
                    world_name=str(body.get("worldName", "The Obsidian Citadels")),
                    world_seed=str(body.get("worldSeed", "")),
                    pillar_key=str(body.get("pillar", "history")),
                    ai_cfg=body.get("aiConfig", {}),
                )
                self.send_json(res)
                return

            if route == "/api/world/lore/plot":
                res = generate_narrative_plot_arc(
                    world_name=str(body.get("worldName", "The Obsidian Citadels")),
                    world_seed=str(body.get("worldSeed", "")),
                    polti_id=int(body.get("poltiId", 1)),
                    structure_id=str(body.get("structureId", "heros_journey")),
                    realm_context=str(body.get("realmContext", "")),
                    ai_cfg=body.get("aiConfig", {}),
                )
                self.send_json(res)
                return

            if route == "/api/world/lore/dialogue-chain":
                res = generate_dialogue_chain(
                    npc_name=str(body.get("npcName", "High Forgemaster Torin")),
                    psychology_id=str(body.get("psychologyId", "none")),
                    faction_context=str(body.get("factionContext", "")),
                    topic=str(body.get("topic", "")),
                    ai_cfg=body.get("aiConfig", {}),
                )
                self.send_json(res)
                return

            if route == "/api/world/lore/script":
                res = generate_nwscript_from_spec(
                    trigger_type=str(body.get("trigger", "OnEnter")),
                    action_type=str(body.get("action", "journal_advance")),
                    target_tag=str(body.get("targetTag", "boss_npc")),
                    journal_tag=str(body.get("journalTag", "main_quest")),
                    notes=str(body.get("notes", "")),
                )
                self.send_json(res)
                return

            if route == "/api/world/lore/save":
                mods_dir = NWN2_ROOT / "modules"
                mods_dir.mkdir(parents=True, exist_ok=True)
                bible = body.get("bible", {})
                safe_nm = re.sub(r"[^A-Za-z0-9_\- ]+", "", str(bible.get("worldName") or "World_Bible")).strip() or "World_Bible"
                chosen = _browse_windows_file(
                    mode="save",
                    title="Save World Bible (.worldbible.json)",
                    initial_dir=str(mods_dir),
                    default_name=f"{safe_nm}.worldbible.json",
                )
                if not chosen:
                    self.send_json({"ok": False, "cancelled": True})
                    return
                dest = Path(chosen)
                dest.write_text(json.dumps(bible, indent=2), encoding="utf-8")
                md_dest = dest.with_suffix(".md")
                md_dest.write_text(export_world_bible_markdown(bible), encoding="utf-8")
                self.send_json({"ok": True, "path": str(dest), "markdownPath": str(md_dest)})
                return

            if route == "/api/world/lore/open":
                mods_dir = NWN2_ROOT / "modules"
                mods_dir.mkdir(parents=True, exist_ok=True)
                chosen = _browse_windows_file(
                    mode="open",
                    title="Open World Bible (.worldbible.json)",
                    initial_dir=str(mods_dir),
                )
                if not chosen:
                    self.send_json({"ok": False, "cancelled": True})
                    return
                loaded = json.loads(Path(chosen).read_text(encoding="utf-8"))
                self.send_json({"ok": True, "path": chosen, "bible": loaded})
                return

            if route == "/api/world/lore/gdrive-sync":
                target_dir = str(body.get("googleDriveFolder", "")).strip() or detect_google_drive_folder()
                if body.get("browse") or not target_dir:
                    picked = _browse_windows_folder(
                        title="Select Your Google Drive Sync Folder (e.g. G:\\My Drive)",
                        initial_dir=target_dir or str(Path.home()),
                    )
                    if not picked:
                        self.send_json({"ok": False, "cancelled": True})
                        return
                    target_dir = picked
                res = sync_world_bible_to_google_drive(body.get("bible", {}), target_dir)
                res["googleDriveFolder"] = target_dir
                self.send_json(res)
                return

            if route == "/api/dm/launch":
                install = detect_nwn2_install_and_goat(ASSET_INDEX.data_dir)
                is_ts = bool(body.get("toolset", False))
                exe = str(body.get("exePath") or (install["toolsetExe"] if is_ts else install["nwn2Exe"])).strip()
                res = launch_nwn2_client(
                    exe_path=exe,
                    dm_mode=bool(body.get("dmMode", True)),
                    connect_address=str(body.get("connectAddress", "")),
                    launch_toolset=is_ts,
                )
                self.send_json(res)
                return

            if route == "/api/dm/state":
                cur = load_toolkit_state()
                for k in ("serverPresets", "macros", "stagingTray"):
                    if k in body and isinstance(body[k], list):
                        cur[k] = body[k]
                if "autoSend" in body:
                    cur["autoSend"] = bool(body["autoSend"])
                if "activeModule" in body:
                    cur["activeModule"] = str(body["activeModule"] or "")
                if "paletteWidgets" in body and isinstance(body["paletteWidgets"], dict):
                    cur["paletteWidgets"] = body["paletteWidgets"]
                saved = save_toolkit_state(cur)
                self.send_json({"ok": True, "state": saved})
                return

            if route == "/api/dm/send":
                res = send_command_to_nwn2(
                    text=str(body.get("text", "")),
                    auto_send=bool(body.get("autoSend", True)),
                )
                self.send_json(res)
                return

            if route == "/api/dm/improv":
                npc_name = str(body.get("npcName", "Mysterious Guide")).strip()
                scene = str(body.get("scene", "a dark dungeon chamber")).strip()
                prompt_hint = str(body.get("hint", "Respond dramatically to the approaching heroes.")).strip()
                ai_cfg = body.get("aiConfig", {})
                if ai_cfg.get("useAi", True):
                    from procedural_studio import call_lm_studio_chat, DEFAULT_LM_ENDPOINTS
                    reply, err = call_lm_studio_chat(
                        base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
                        model=str(ai_cfg.get("model", "")),
                        system_prompt="You are an in-character Neverwinter Nights 2 NPC speaking in live tabletop play. Reply in 1-2 crisp, atmospheric spoken sentences ONLY (no quotes, no stage directions).",
                        user_prompt=f"Character: {npc_name}\nCurrent Scene: {scene}\nSituation/Prompt: {prompt_hint}",
                        temperature=0.9,
                        max_tokens=160,
                        api_key=str(ai_cfg.get("apiKey", "lm-studio")),
                        action_label=f"Live Improv ({npc_name})",
                        creative_diversity=True,
                    )
                    if reply and not err:
                        self.send_json({"ok": True, "line": reply.strip().strip('"')})
                        return
                self.send_json({"ok": True, "line": f"Hold your weapons, travelers — {scene} holds darker secrets than you know."})
                return

            if route == "/api/dm/gff/vars":
                rel = str(body.get("relPath", "")).strip()
                target_path = (NWN2_ROOT / rel).resolve()
                if not rel or not str(target_path).lower().startswith(str(NWN2_ROOT.resolve()).lower()) or not target_path.exists():
                    self.send_json({"error": f"Vault file not found: {rel}"}, 404)
                    return
                backup_file(target_path, "dm_vars")
                updated = write_gff_local_vars(target_path, body.get("variables", []))
                self.send_json({"ok": True, "localVars": updated})
                return

            if route == "/api/dm/item-flags":
                rel = str(body.get("relPath", "")).strip()
                target_path = (NWN2_ROOT / rel).resolve()
                if not rel or not str(target_path).lower().startswith(str(NWN2_ROOT.resolve()).lower()) or not target_path.exists():
                    self.send_json({"error": f"Vault file not found: {rel}"}, 404)
                    return
                backup_file(target_path, "dm_flags")
                inv = update_bic_item_flags(
                    target_path,
                    container=str(body.get("container", "Backpack")),
                    index=int(body.get("index", 0)),
                    flags=body.get("flags", {}),
                )
                self.send_json({"ok": True, "inventory": inv})
                return

            if route == "/api/procedural/export":
                plan = body.get("plan", {})
                result = export_procedural_nwn2_module(NWN2_ROOT, BACKUP_DIR, plan)
                self.send_json(result)
                return

            if route == "/api/procedural/campaign-packet":
                plan = body.get("plan", {})
                filename, zip_bytes = build_campaign_packet_zip(
                    plan,
                    session_md=str(body.get("sessionMd", "")),
                    session_html=str(body.get("sessionHtml", "")),
                    vtt_statblocks=str(body.get("vttStatblocks", "")),
                    map_png_data_url=str(body.get("mapPngDataUrl", "")),
                    app_version=APP_VERSION,
                )
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                self.send_header("Content-Length", str(len(zip_bytes)))
                self.end_headers()
                self.wfile.write(zip_bytes)
                return

            if route == "/api/procedural/modules/duplicate":
                source = str(body.get("folder", "")).strip()
                new_title = str(body.get("newTitle", "")).strip()
                self.send_json(duplicate_nwn2_module(NWN2_ROOT, source, new_title))
                return

            if route == "/api/procedural/modules/delete":
                folder = str(body.get("folder", "")).strip()
                self.send_json(delete_nwn2_module(NWN2_ROOT, BACKUP_DIR, folder))
                return

            if route == "/api/procedural/populate-room":
                room = body.get("room", {})
                prompt = str(body.get("prompt", "")).strip() or "Add a walking waitress and a tavern vendor."
                theme = str(body.get("theme", ""))
                ai_cfg = body.get("aiConfig", {})
                self.send_json(populate_room_cast_with_lm_studio(room, prompt, theme, ai_cfg))
                return

            if route == "/api/procedural/extract-story":
                story_text = str(body.get("story", ""))
                ai_cfg = body.get("aiConfig", {})
                self.send_json(extract_story_factions_and_npcs(story_text, ai_cfg=ai_cfg))
                return

            if route == "/api/procedural/quick-dungeon":
                params = body.get("params", {})
                ai_cfg = body.get("aiConfig", {})
                plan = generate_progressive_dungeon_plan(params, ai_cfg=ai_cfg)
                self.send_json({"ok": True, "plan": plan})
                return

            if route == "/api/procedural/write-story":
                seed_sentence = str(body.get("seed", ""))
                theme = str(body.get("theme", ""))
                ai_cfg = body.get("aiConfig", {})
                self.send_json(generate_story_from_seed(seed_sentence, theme, ai_cfg))
                return

            if route == "/api/procedural/generate-cast-dialogues":
                self.send_json(
                    generate_cast_dialogues(
                        story_text=str(body.get("story", "")),
                        cast=body.get("cast", []),
                        villain_name=str(body.get("villainName", "")),
                        good_faction=str(body.get("goodFactionName", "Neverwinter Guard")),
                        evil_faction=str(body.get("evilFactionName", "Cult of the Dragon")),
                        ai_cfg=body.get("aiConfig", {}),
                    )
                )
                return

            if route == "/api/voice/start":
                dev_id = body.get("deviceId", -1)
                self.send_json(VOICE_MANAGER.start(device_id=dev_id))
                return

            if route == "/api/voice/stop":
                self.send_json(VOICE_MANAGER.stop())
                return

            if route == "/api/creatures/save":
                target_type = str(body.get("targetType", "module"))  # "module" or "custom"
                target_module = str(body.get("targetModule", "")).strip()
                source_type = str(body.get("sourceType", "template"))
                source_name = str(body.get("sourceName", ""))
                source_file = str(body.get("sourceFile", "c_goblin"))
                payload = body.get("creature", {})

                # Load base GFF to preserve all untouched NWN2 engine fields
                if source_type == "module" and source_name and source_file:
                    base_p = (NWN2_ROOT / "modules" / source_name / source_file).resolve()
                    base_gff = parse_gff(base_p.read_bytes())
                elif source_type == "custom" and source_file:
                    base_p = (CUSTOM_CREATURES_DIR / source_file).resolve()
                    base_gff = parse_gff(base_p.read_bytes())
                else:
                    stem = Path(source_file).stem.lower()
                    try:
                        base_gff = CREATURE_CATALOG.load_template_gff(stem)
                    except Exception:
                        base_gff = CREATURE_CATALOG.load_template_gff("c_goblin")

                if target_type == "module":
                    if not target_module or "/" in target_module or "\\" in target_module or ".." in target_module:
                        raise ValueError("Please select a valid target module folder.")
                    target_dir = (NWN2_ROOT / "modules" / target_module).resolve()
                else:
                    target_dir = CUSTOM_CREATURES_DIR

                dest, bak = save_utc_file(target_dir, BACKUP_DIR, base_gff, payload)
                saved_dict = utc_to_dict(
                    base_gff.root,
                    source_type=target_type,
                    source_name=target_module if target_type == "module" else "custom_creatures",
                    file_name=dest.name,
                )
                self.send_json(
                    {
                        "ok": True,
                        "savedFile": dest.name,
                        "savedPath": str(dest),
                        "backupFile": bak,
                        "creature": saved_dict,
                        "customCreatures": list_utcs_in_dir(CUSTOM_CREATURES_DIR, "custom", "custom_creatures"),
                    }
                )
                return

            if route == "/api/crafter/save-library":
                spec = body.get("spec", {})
                saved = save_custom_uti(CUSTOM_ITEMS_DIR, spec)
                self.send_json({"ok": True, "item": saved, "customItems": list_custom_utis(CUSTOM_ITEMS_DIR)})
                return

            if route == "/api/crafter/inject":
                source_type = str(body.get("sourceType", "vault"))
                spec = body.get("spec", {})
                new_item_proto = build_forged_item_struct(spec)

                def inject_item(r: GffStruct) -> None:
                    import copy as _copy
                    item_list = r.get("ItemList")
                    if not isinstance(item_list, list):
                        item_list = []
                        r.set_value("ItemList", item_list, GFF_LIST)
                    cloned = _copy.deepcopy(new_item_proto)
                    max_repo = max((int(it.get("Repos_Index", -1)) for it in item_list if isinstance(it, GffStruct)), default=-1)
                    cloned.set_value("Repos_Index", max_repo + 1, GFF_DWORD)
                    item_list.append(cloned)

                if source_type == "save":
                    save_folder = str(body.get("saveFolder", ""))
                    entry = safe_save_entry(str(body.get("file", "")))
                    sv = safe_save_dir(save_folder)
                    rz = sv / "resgff.zip"
                    backup_name = create_save_backup(save_folder, rz)
                    replacements: Dict[str, bytes] = {}
                    with zipfile.ZipFile(rz, "r") as zf:
                        names = zf.namelist()
                        if entry not in names:
                            raise FileNotFoundError(f"Entry {entry} not found in {save_folder}/resgff.zip")
                        gff = parse_gff(zf.read(entry))
                        inject_item(gff.root)
                        replacements[entry] = serialize_gff(gff)

                        if entry.lower() == "player.bic" and "playerlist.ifo" in names:
                            ifo = parse_gff(zf.read("playerlist.ifo"))
                            plist = ifo.root.get("Mod_PlayerList")
                            if isinstance(plist, list) and len(plist) > 0 and isinstance(plist[0], GffStruct):
                                inject_item(plist[0])
                                replacements["playerlist.ifo"] = serialize_gff(ifo)

                        tmp_zip = rz.with_suffix(".zip.tmp")
                        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as out_zf:
                            for info in zf.infolist():
                                if info.filename in replacements:
                                    out_zf.writestr(info.filename, replacements[info.filename], compress_type=info.compress_type)
                                else:
                                    out_zf.writestr(info, zf.read(info.filename))
                    os.replace(tmp_zip, rz)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": extract_save_character_full(save_folder, entry),
                            "backups": list_save_backups(save_folder),
                        }
                    )
                else:
                    vault = str(body.get("vault", ""))
                    filename = str(body.get("file", ""))
                    path = safe_vault_file(vault, filename)
                    backup_name = create_vault_backup(vault, path)
                    gff = parse_gff(path.read_bytes())
                    inject_item(gff.root)
                    tmp_path = path.with_suffix(".bic.tmp")
                    tmp_path.write_bytes(serialize_gff(gff))
                    os.replace(tmp_path, path)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": extract_vault_full(vault, path),
                            "backups": list_vault_backups(vault, filename),
                        }
                    )
                return

            if route == "/api/inventory/modify":
                source_type = str(body.get("sourceType", "vault"))
                action = str(body.get("action", ""))  # "add", "remove", "stack"
                resref = str(body.get("resref", ""))
                stack_size = max(1, min(999, int(body.get("stackSize", 1))))
                item_index = int(body.get("index", -1))

                def mutate_inventory(r: GffStruct) -> None:
                    item_list = r.get("ItemList")
                    if not isinstance(item_list, list):
                        item_list = []
                        r.set_value("ItemList", item_list, GFF_LIST)
                    if action == "add":
                        new_item = ITEM_CATALOG.load_template_struct(resref, stack_size=stack_size)
                        max_repo = max((int(it.get("Repos_Index", -1)) for it in item_list if isinstance(it, GffStruct)), default=-1)
                        new_item.set_value("Repos_Index", max_repo + 1, GFF_DWORD)
                        item_list.append(new_item)
                    elif action == "remove":
                        if 0 <= item_index < len(item_list):
                            item_list.pop(item_index)
                    elif action == "remove_equipped":
                        equip_list = r.get("Equip_ItemList")
                        if isinstance(equip_list, list) and 0 <= item_index < len(equip_list):
                            equip_list.pop(item_index)
                    elif action == "stack":
                        if 0 <= item_index < len(item_list):
                            item_list[item_index].set_value("StackSize", stack_size, GFF_WORD)
                    else:
                        raise ValueError(f"Unknown inventory action: {action}")

                if source_type == "save":
                    save_folder = str(body.get("saveFolder", ""))
                    entry = safe_save_entry(str(body.get("file", "")))
                    sv = safe_save_dir(save_folder)
                    rz = sv / "resgff.zip"
                    backup_name = create_save_backup(save_folder, rz)
                    replacements: Dict[str, bytes] = {}
                    with zipfile.ZipFile(rz, "r") as zf:
                        names = zf.namelist()
                        if entry not in names:
                            raise FileNotFoundError(f"Entry {entry} not found in {save_folder}/resgff.zip")
                        gff = parse_gff(zf.read(entry))
                        mutate_inventory(gff.root)
                        replacements[entry] = serialize_gff(gff)

                        if entry.lower() == "player.bic" and "playerlist.ifo" in names:
                            ifo = parse_gff(zf.read("playerlist.ifo"))
                            plist = ifo.root.get("Mod_PlayerList")
                            if isinstance(plist, list) and len(plist) > 0 and isinstance(plist[0], GffStruct):
                                mutate_inventory(plist[0])
                                replacements["playerlist.ifo"] = serialize_gff(ifo)

                        tmp_zip = rz.with_suffix(".zip.tmp")
                        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as out_zf:
                            for info in zf.infolist():
                                if info.filename in replacements:
                                    out_zf.writestr(info.filename, replacements[info.filename], compress_type=info.compress_type)
                                else:
                                    out_zf.writestr(info, zf.read(info.filename))
                    os.replace(tmp_zip, rz)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": extract_save_character_full(save_folder, entry),
                            "backups": list_save_backups(save_folder),
                        }
                    )
                else:
                    vault = str(body.get("vault", ""))
                    filename = str(body.get("file", ""))
                    path = safe_vault_file(vault, filename)
                    backup_name = create_vault_backup(vault, path)
                    gff = parse_gff(path.read_bytes())
                    mutate_inventory(gff.root)
                    tmp_path = path.with_suffix(".bic.tmp")
                    tmp_path.write_bytes(serialize_gff(gff))
                    os.replace(tmp_path, path)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": extract_vault_full(vault, path),
                            "backups": list_vault_backups(vault, filename),
                        }
                    )
                return

            if route == "/api/character/respec":
                source_type = str(body.get("sourceType", "vault"))
                new_class_id = int(body.get("newClassId", 6))
                auto_align = bool(body.get("autoAlign", True))
                keep_xp = bool(body.get("keepXp", True))

                if source_type == "save":
                    save_folder = str(body.get("saveFolder", ""))
                    entry = safe_save_entry(str(body.get("file", "")))
                    sv = safe_save_dir(save_folder)
                    rz = sv / "resgff.zip"
                    backup_name = create_save_backup(save_folder, rz)
                    replacements: Dict[str, bytes] = {}
                    with zipfile.ZipFile(rz, "r") as zf:
                        names = zf.namelist()
                        if entry not in names:
                            raise FileNotFoundError(f"Entry {entry} not found in {save_folder}/resgff.zip")
                        gff = parse_gff(zf.read(entry))
                        respec_struct_to_level1(gff.root, new_class_id, auto_align=auto_align, keep_xp=keep_xp)
                        replacements[entry] = serialize_gff(gff)

                        if entry.lower() == "player.bic" and "playerlist.ifo" in names:
                            ifo = parse_gff(zf.read("playerlist.ifo"))
                            plist = ifo.root.get("Mod_PlayerList")
                            if isinstance(plist, list) and len(plist) > 0 and isinstance(plist[0], GffStruct):
                                respec_struct_to_level1(plist[0], new_class_id, auto_align=auto_align, keep_xp=keep_xp)
                                replacements["playerlist.ifo"] = serialize_gff(ifo)

                        tmp_zip = rz.with_suffix(".zip.tmp")
                        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as out_zf:
                            for info in zf.infolist():
                                if info.filename in replacements:
                                    out_zf.writestr(info.filename, replacements[info.filename], compress_type=info.compress_type)
                                else:
                                    out_zf.writestr(info, zf.read(info.filename))
                    os.replace(tmp_zip, rz)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": extract_save_character_full(save_folder, entry),
                            "backups": list_save_backups(save_folder),
                        }
                    )
                else:
                    vault = str(body.get("vault", ""))
                    filename = str(body.get("file", ""))
                    path = safe_vault_file(vault, filename)
                    backup_name = create_vault_backup(vault, path)
                    gff = parse_gff(path.read_bytes())
                    respec_struct_to_level1(gff.root, new_class_id, auto_align=auto_align, keep_xp=keep_xp)
                    tmp_path = path.with_suffix(".bic.tmp")
                    tmp_path.write_bytes(serialize_gff(gff))
                    os.replace(tmp_path, path)
                    self.send_json(
                        {
                            "ok": True,
                            "backupFile": backup_name,
                            "character": extract_vault_full(vault, path),
                            "backups": list_vault_backups(vault, filename),
                        }
                    )
                return

            if route == "/api/character/delete":
                vault = str(body.get("vault", ""))
                filename = str(body.get("file", ""))
                path = safe_vault_file(vault, filename)
                archive_name = create_vault_backup(vault, path, prefix="deleted")
                path.unlink()
                self.send_json({"ok": True, "archivedAs": archive_name, "deleted": filename})
                return

            if route == "/api/character/duplicate":
                source_type = str(body.get("sourceType", "vault"))
                new_first = str(body.get("newFirstName", "")).strip()
                new_last = str(body.get("newLastName", "")).strip()
                flip_gender = bool(body.get("flipGender", False))
                target_vault = str(body.get("targetVault", "localvault"))
                if target_vault not in ALLOWED_VAULTS:
                    raise ValueError(f"Invalid target vault: {target_vault}")

                if source_type == "save":
                    save_folder = str(body.get("saveFolder", ""))
                    entry = safe_save_entry(str(body.get("file", "")))
                    sv = safe_save_dir(save_folder)
                    with zipfile.ZipFile(sv / "resgff.zip", "r") as zf:
                        raw = zf.read(entry)
                    gff = parse_gff(raw)
                    # Convert ROS to BIC header if cloning a companion into localvault
                    if gff.file_type.strip().upper() != "BIC":
                        gff.file_type = "BIC "
                    base_stem = Path(entry).stem
                else:
                    vault = str(body.get("vault", ""))
                    filename = str(body.get("file", ""))
                    src_path = safe_vault_file(vault, filename)
                    gff = parse_gff(src_path.read_bytes())
                    base_stem = src_path.stem

                r = gff.root
                if new_first:
                    set_loc_text(r, "FirstName", new_first)
                if new_last or new_first:
                    set_loc_text(r, "LastName", new_last)

                if flip_gender:
                    cur_g = int(r.get("Gender", 0))
                    r.set_value("Gender", 1 if cur_g == 0 else 0, GFF_BYTE)
                    # Clear facial hair when flipping to Female
                    if cur_g == 0 and "Appearance_FHair" in r.fields:
                        r.set_value("Appearance_FHair", 0, GFF_BYTE)

                # Build clean unique target filename
                raw_stem = (f"{new_first}{new_last}" if new_first else f"{base_stem}_copy").lower()
                clean_stem = "".join(ch for ch in raw_stem if ch.isalnum() or ch in ("_", "-"))[:28] or "character_copy"
                vault_dir = (NWN2_ROOT / target_vault).resolve()
                vault_dir.mkdir(parents=True, exist_ok=True)
                dest = vault_dir / f"{clean_stem}.bic"
                counter = 2
                while dest.exists():
                    dest = vault_dir / f"{clean_stem}_{counter}.bic"
                    counter += 1

                dest.write_bytes(serialize_gff(gff))
                self.send_json(
                    {
                        "ok": True,
                        "vault": target_vault,
                        "file": dest.name,
                        "character": extract_vault_full(target_vault, dest),
                    }
                )
                return

            if route == "/api/backups/restore":
                source_type = str(body.get("sourceType", "vault"))
                backup_file = str(body.get("backupFile", ""))
                if "/" in backup_file or "\\" in backup_file or ".." in backup_file:
                    raise ValueError("Invalid backup filename.")
                src = (BACKUP_DIR / backup_file).resolve()
                if src.parent != BACKUP_DIR.resolve() or not src.is_file():
                    raise FileNotFoundError("Backup file not found.")

                if source_type == "save":
                    save_folder = str(body.get("saveFolder", ""))
                    entry = str(body.get("file", ""))
                    sv = safe_save_dir(save_folder)
                    rz = sv / "resgff.zip"
                    safety_bak = create_save_backup(save_folder, rz)
                    shutil.copy2(src, rz)
                    self.send_json(
                        {
                            "ok": True,
                            "safetyBackup": safety_bak,
                            "character": extract_save_character_full(save_folder, entry),
                            "backups": list_save_backups(save_folder),
                        }
                    )
                else:
                    vault = str(body.get("vault", ""))
                    filename = str(body.get("file", ""))
                    path = safe_vault_file(vault, filename)
                    safety_bak = create_vault_backup(vault, path)
                    shutil.copy2(src, path)
                    self.send_json(
                        {
                            "ok": True,
                            "safetyBackup": safety_bak,
                            "character": extract_vault_full(vault, path),
                            "backups": list_vault_backups(vault, filename),
                        }
                    )
                return

            self.send_error_json("Unknown endpoint", status=404)
        except FileNotFoundError as exc:
            self.send_error_json(str(exc), status=404)
        except ValueError as exc:
            self.send_error_json(str(exc), status=400)
        except Exception as exc:
            self.send_error_json(f"Server error: {exc}", status=500)


def main() -> None:
    port = int(os.environ.get("DM_FORGE_PORT", "8765"))
    host = "127.0.0.1"
    server = ThreadingHTTPServer((host, port), ForgeHandler)
    print(f"NWN2 EE DM Forge running at http://{host}:{port}", flush=True)
    print(f"NWN2 Root: {NWN2_ROOT}", flush=True)
    print(f"Backups:   {BACKUP_DIR}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down NWN2 EE DM Forge...")
        server.server_close()


if __name__ == "__main__":
    main()
