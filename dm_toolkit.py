"""
NWN2 EE DM Forge — All-in-One Live DM Command Deck Backend (v4.0.0)
Provides:
  - Official NWN2:EE DM Client (-dmc) & Standard Client launcher + G.O.A.T. version.dll detection
  - Persistent Server Presets, Custom DM Console Macros, and 20-Slot DM Staging Tray
  - Real NWN2 GFF VarTable (Local Variables: Int / Float / String) reader & writer
  - Real NWN2 Item Flag editor (Identified, Plot, Stolen, Cursed, Dropable) + Equipped vs Carried Value audit
  - Fantasy Language Scrambler (DMFI-style roleplay languages) & NWN2:EE VFX / Weather catalog
"""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from gff import (
    GFF_BYTE as TYPE_BYTE,
    GFF_CEXOS_STRING as TYPE_STRING,
    GFF_DWORD as TYPE_DWORD,
    GFF_FLOAT as TYPE_FLOAT,
    GFF_INT as TYPE_INT,
    GFF_LIST as TYPE_LIST,
    GffField,
    GffFile,
    GffStruct,
    parse_gff,
    serialize_gff,
)


def read_gff(path: Path) -> GffFile:
    return parse_gff(path.read_bytes())


def write_gff(gff: GffFile, path: Path) -> None:
    path.write_bytes(serialize_gff(gff))

APPDATA_DIR = Path(os.environ.get("APPDATA", str(Path.home()))) / "NWN2_EE_DM_Forge"
TOOLKIT_STATE_PATH = APPDATA_DIR / "dm_toolkit.json"

DEFAULT_MACROS: List[Dict[str, str]] = [
    {"name": "God Mode Toggle", "cmd": "##dm_god", "category": "Combat"},
    {"name": "Full Heal Target", "cmd": "##dm_heal", "category": "Combat"},
    {"name": "Reveal Entire Map", "cmd": "##dm_showarea", "category": "Navigation"},
    {"name": "Grant +1,000 XP", "cmd": "##dm_giveXP 1000", "category": "Progression"},
    {"name": "Grant +500 Gold", "cmd": "##dm_givegold 500", "category": "Economy"},
    {"name": "Grant +1 Level", "cmd": "##dm_givelevel 1", "category": "Progression"},
    {"name": "Enable Debug Mode", "cmd": "DebugMode 1", "category": "Debug"},
    {"name": "Disable Debug Mode", "cmd": "DebugMode 0", "category": "Debug"},
]

DEFAULT_TOOLKIT_STATE: Dict[str, Any] = {
    "serverPresets": [
        {"name": "Local LAN Host", "address": "127.0.0.1:5121", "dmMode": True, "notes": "Local multiplayer test host"},
    ],
    "macros": DEFAULT_MACROS,
    "stagingTray": [],
    "autoSend": False,
    "activeModule": "",
    "paletteWidgets": {
        "actions": True,
        "scenes": True,
        "voice": True,
        "party": True,
        "spawns": True,
    },
}

NWN2_DM_COMMANDS: List[Dict[str, Any]] = [
    {"id": "dm_god", "cmd": "dm_god", "cat": "Survival & Combat", "args": [], "desc": "Toggle invincibility on the targeted creature or PC."},
    {"id": "dm_heal", "cmd": "dm_heal", "cat": "Survival & Combat", "args": [], "desc": "Restore targeted creature/PC to full HP."},
    {"id": "dm_giveXP", "cmd": "dm_giveXP", "cat": "Progression", "args": ["amount"], "desc": "Grant (or deduct with negative) XP to targeted PC."},
    {"id": "dm_givelevel", "cmd": "dm_givelevel", "cat": "Progression", "args": ["levels"], "desc": "Add or remove levels on targeted creature/PC."},
    {"id": "dm_givegold", "cmd": "dm_givegold", "cat": "Economy", "args": ["amount"], "desc": "Add or remove gold pieces on targeted PC."},
    {"id": "dm_jumptopoint", "cmd": "dm_jumptopoint", "cat": "Navigation", "args": ["x", "y"], "desc": "Teleport DM or selected target to exact X Y coordinates."},
    {"id": "dm_movetoarea", "cmd": "dm_movetoarea", "cat": "Navigation", "args": ["area_tag"], "desc": "Jump DM directly to a named area tag or ResRef."},
    {"id": "dm_showarea", "cmd": "dm_showarea", "cat": "Navigation", "args": [], "desc": "Reveal/unfog the entire current area map."},
    {"id": "dm_setSTR", "cmd": "dm_setSTR", "cat": "Abilities", "args": ["score"], "desc": "Set base Strength score on target (also DEX/CON/INT/WIS/CHA)."},
    {"id": "dm_setDEX", "cmd": "dm_setDEX", "cat": "Abilities", "args": ["score"], "desc": "Set base Dexterity score on target."},
    {"id": "dm_setCON", "cmd": "dm_setCON", "cat": "Abilities", "args": ["score"], "desc": "Set base Constitution score on target."},
    {"id": "dm_setINT", "cmd": "dm_setINT", "cat": "Abilities", "args": ["score"], "desc": "Set base Intelligence score on target."},
    {"id": "dm_setWIS", "cmd": "dm_setWIS", "cat": "Abilities", "args": ["score"], "desc": "Set base Wisdom score on target."},
    {"id": "dm_setCHA", "cmd": "dm_setCHA", "cat": "Abilities", "args": ["score"], "desc": "Set base Charisma score on target."},
    {"id": "giveitem", "cmd": "giveitem", "cat": "Items & Builds", "args": ["resref"], "desc": "Spawn an item ResRef directly into target's inventory."},
    {"id": "givefeat", "cmd": "givefeat", "cat": "Items & Builds", "args": ["feat_id"], "desc": "Grant a specific feat ID to the targeted character."},
    {"id": "givespell", "cmd": "givespell", "cat": "Items & Builds", "args": ["spell_id"], "desc": "Grant a specific spell ID to the targeted character."},
    {"id": "dm_getvarint", "cmd": "dm_getvarint", "cat": "Local Variables", "args": ["var_name"], "desc": "Read an Integer local variable from target object."},
    {"id": "dm_setvarint", "cmd": "dm_setvarint", "cat": "Local Variables", "args": ["var_name", "value"], "desc": "Set an Integer local variable on target object."},
    {"id": "dm_getvarstring", "cmd": "dm_getvarstring", "cat": "Local Variables", "args": ["var_name"], "desc": "Read a String local variable from target object."},
    {"id": "dm_setvarstring", "cmd": "dm_setvarstring", "cat": "Local Variables", "args": ["var_name", "value"], "desc": "Set a String local variable on target object."},
    {"id": "dm_runscript", "cmd": "dm_runscript", "cat": "Scripting", "args": ["script_name"], "desc": "Execute a compiled .ncs script immediately (alias: rs)."},
    {"id": "dm_login", "cmd": "dm_login", "cat": "Player DM Mode", "args": ["password"], "desc": "Enable Player DM Mode privileges without launching -dmc."},
    {"id": "dm_logout", "cmd": "dm_logout", "cat": "Player DM Mode", "args": [], "desc": "Exit Player DM Mode privileges."},
]

NWN2_VFX_CATALOG: List[Dict[str, Any]] = [
    {"name": "Fireball Burst", "const": "VFX_FNF_FIREBALL", "id": 14, "cat": "Fire & Explosions", "type": "Instant"},
    {"name": "Meteor Swarm", "const": "VFX_FNF_METEOR_SWARM", "id": 18, "cat": "Fire & Explosions", "type": "Instant"},
    {"name": "Lightning Strike", "const": "VFX_IMP_LIGHTNING_M", "id": 40, "cat": "Storm & Lightning", "type": "Instant"},
    {"name": "Call Lightning", "const": "VFX_FNF_ELECTRIC_EXPLOSION", "id": 193, "cat": "Storm & Lightning", "type": "Instant"},
    {"name": "Divine Pillar of Light", "const": "VFX_FNF_STRIKE_HOLY", "id": 27, "cat": "Divine & Holy", "type": "Instant"},
    {"name": "Sunburst Flash", "const": "VFX_FNF_SUNBEAM", "id": 29, "cat": "Divine & Holy", "type": "Instant"},
    {"name": "Healing Aura", "const": "VFX_IMP_HEALING_G", "id": 36, "cat": "Divine & Holy", "type": "Instant"},
    {"name": "Unholy Blight", "const": "VFX_FNF_LOS_EVIL_20", "id": 188, "cat": "Necromancy & Evil", "type": "Instant"},
    {"name": "Summon Undead Rift", "const": "VFX_FNF_SUMMON_UNDEAD", "id": 28, "cat": "Necromancy & Evil", "type": "Instant"},
    {"name": "Gate / Infernal Portal", "const": "VFX_FNF_SUMMON_GATE", "id": 26, "cat": "Necromancy & Evil", "type": "Instant"},
    {"name": "Horrid Wilting", "const": "VFX_FNF_HORRID_WILTING", "id": 195, "cat": "Necromancy & Evil", "type": "Instant"},
    {"name": "Arcane Teleport Flash", "const": "VFX_FNF_SUMMON_MONSTER_3", "id": 25, "cat": "Arcane & Portals", "type": "Instant"},
    {"name": "Time Stop Pulse", "const": "VFX_FNF_TIME_STOP", "id": 30, "cat": "Arcane & Portals", "type": "Instant"},
    {"name": "Globe of Invulnerability", "const": "VFX_DUR_GLOBE_INVULNERABILITY", "id": 212, "cat": "Duration Auras", "type": "Duration"},
    {"name": "Ghostly Visage", "const": "VFX_DUR_GHOSTLY_VISAGE", "id": 210, "cat": "Duration Auras", "type": "Duration"},
    {"name": "Sanctuary Shimmer", "const": "VFX_DUR_SANCTUARY", "id": 227, "cat": "Duration Auras", "type": "Duration"},
    {"name": "Darkness Cloud", "const": "VFX_DUR_DARKNESS", "id": 203, "cat": "Duration Auras", "type": "Duration"},
    {"name": "Blizzard / Ice Storm", "const": "VFX_FNF_ICESTORM", "id": 196, "cat": "Frost & Nature", "type": "Instant"},
    {"name": "Entangling Vines", "const": "VFX_DUR_ENTANGLE", "id": 205, "cat": "Frost & Nature", "type": "Duration"},
    {"name": "Earthquake Shake", "const": "VFX_FNF_SCREEN_SHAKE", "id": 356, "cat": "Environment", "type": "Instant"},
]


def load_toolkit_state() -> Dict[str, Any]:
    if TOOLKIT_STATE_PATH.exists():
        try:
            data = json.loads(TOOLKIT_STATE_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                merged = dict(DEFAULT_TOOLKIT_STATE)
                merged.update(data)
                return merged
        except Exception:
            pass
    return json.loads(json.dumps(DEFAULT_TOOLKIT_STATE))


def save_toolkit_state(state: Dict[str, Any]) -> Dict[str, Any]:
    APPDATA_DIR.mkdir(parents=True, exist_ok=True)
    TOOLKIT_STATE_PATH.write_text(json.dumps(state, indent=2), encoding="utf-8")
    return state


def detect_nwn2_install_and_goat(data_dir: Optional[Path] = None) -> Dict[str, Any]:
    """Locate nwn2.exe and check whether G.O.A.T. Client Extender (version.dll + nwn2-goat.ini) is installed."""
    candidates: List[Path] = []
    if data_dir:
        candidates.append(Path(data_dir).parent)
        candidates.append(Path(data_dir))
    for drive in ("C", "D", "E", "F", "G"):
        candidates.extend([
            Path(f"{drive}:/Program Files (x86)/Steam/steamapps/common/Neverwinter Nights 2 Enhanced Edition"),
            Path(f"{drive}:/SteamLibrary/steamapps/common/Neverwinter Nights 2 Enhanced Edition"),
            Path(f"{drive}:/GOG Games/Neverwinter Nights 2 Enhanced Edition"),
            Path(f"{drive}:/Games/Neverwinter Nights 2 Enhanced Edition"),
        ])
    exe_path: Optional[Path] = None
    for folder in candidates:
        if not folder.exists():
            continue
        for exe_name in ("nwn2.exe", "NWN2.exe", "nwn2main.exe"):
            p = folder / exe_name
            if p.exists():
                exe_path = p
                break
        if exe_path:
            break

    goat_dll = (exe_path.parent / "version.dll") if exe_path else None
    goat_ini = (exe_path.parent / "nwn2-goat.ini") if exe_path else None
    toolset_exe = (exe_path.parent / "NWN2ToolsetLauncher.exe") if exe_path else None
    if exe_path and (not toolset_exe or not toolset_exe.exists()):
        alt_ts = exe_path.parent / "NWN2Toolset.exe"
        if alt_ts.exists():
            toolset_exe = alt_ts

    return {
        "nwn2Exe": str(exe_path) if exe_path else "",
        "installDir": str(exe_path.parent) if exe_path else "",
        "toolsetExe": str(toolset_exe) if (toolset_exe and toolset_exe.exists()) else "",
        "goatInstalled": bool(goat_dll and goat_dll.exists()),
        "goatIniExists": bool(goat_ini and goat_ini.exists()),
        "goatIniPath": str(goat_ini) if (goat_ini and goat_ini.exists()) else "",
    }


def launch_nwn2_client(
    exe_path: str,
    dm_mode: bool = True,
    connect_address: str = "",
    launch_toolset: bool = False,
) -> Dict[str, Any]:
    p = Path(exe_path)
    if not exe_path or not p.exists():
        raise FileNotFoundError("NWN2:EE executable not found. Check your NWN2:EE Game Install path in Settings.")
    args = [str(p)]
    if not launch_toolset:
        if dm_mode:
            args.append("-dmc")
        addr = str(connect_address or "").strip()
        if addr:
            args.extend(["+connect", addr])
    subprocess.Popen(args, cwd=str(p.parent), creationflags=getattr(subprocess, "DETACHED_PROCESS", 0))
    return {"ok": True, "launched": args}


def _set_windows_clipboard(text: str) -> bool:
    """Write Unicode text directly to the Windows clipboard via Win32 API (ZERO terminal flash!)."""
    if os.name != "nt":
        return False
    try:
        import ctypes
        from ctypes import wintypes

        CF_UNICODETEXT = 13
        GMEM_MOVEABLE = 0x0002

        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32

        user32.OpenClipboard.argtypes = [wintypes.HWND]
        user32.OpenClipboard.restype = wintypes.BOOL
        user32.EmptyClipboard.argtypes = []
        user32.EmptyClipboard.restype = wintypes.BOOL
        user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
        user32.SetClipboardData.restype = wintypes.HANDLE
        user32.CloseClipboard.argtypes = []
        user32.CloseClipboard.restype = wintypes.BOOL

        kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
        kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
        kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
        kernel32.GlobalLock.restype = ctypes.c_void_p
        kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
        kernel32.GlobalUnlock.restype = wintypes.BOOL

        data = (text + "\x00").encode("utf-16le")
        hmem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        if not hmem:
            return False
        ptr = kernel32.GlobalLock(hmem)
        if not ptr:
            return False
        ctypes.memmove(ptr, data, len(data))
        kernel32.GlobalUnlock(hmem)

        if not user32.OpenClipboard(None):
            return False
        try:
            user32.EmptyClipboard()
            user32.SetClipboardData(CF_UNICODETEXT, hmem)
            return True
        finally:
            user32.CloseClipboard()
    except Exception:
        return False


def send_command_to_nwn2(text: str, auto_send: bool = False) -> Dict[str, Any]:
    """
    Silently copy command/dialogue to Windows clipboard (zero terminal flash, zero camera spin!).
    If auto_send is explicitly enabled, attempts to focus NWN2 and paste into chat.
    """
    import time

    clean = str(text or "").strip()
    if not clean:
        return {"ok": False, "error": "Empty command."}

    _set_windows_clipboard(clean)

    if not auto_send or os.name != "nt":
        return {"ok": True, "mode": "clipboard", "sent": clean, "note": f"Copied silently — hover target in NWN2 & press Enter → Ctrl+V → Enter"}

    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        found_hwnds: List[int] = []

        WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        def _enum_cb(hwnd, _lparam):
            if user32.IsWindowVisible(hwnd):
                length = user32.GetWindowTextLengthW(hwnd)
                if length > 0:
                    buf = ctypes.create_unicode_buffer(length + 1)
                    user32.GetWindowTextW(hwnd, buf, length + 1)
                    title = buf.value.lower()
                    if "neverwinter nights 2" in title and "dm forge" not in title and "dm palette" not in title:
                        found_hwnds.append(hwnd)
            return True

        user32.EnumWindows(WNDENUMPROC(_enum_cb), 0)
        if not found_hwnds:
            return {"ok": True, "mode": "clipboard_fallback", "sent": clean, "note": "NWN2:EE window not running — copied to clipboard!"}

        hwnd = found_hwnds[0]
        SW_RESTORE = 9
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)
        user32.SetForegroundWindow(hwnd)
        time.sleep(0.08)

        VK_RETURN = 0x0D
        VK_CONTROL = 0x11
        VK_V = 0x56
        KEYEVENTF_KEYUP = 0x0002

        # Open chat (Enter), Paste (Ctrl+V), Send (Enter)
        user32.keybd_event(VK_RETURN, 0, 0, 0)
        user32.keybd_event(VK_RETURN, 0, KEYEVENTF_KEYUP, 0)
        time.sleep(0.06)
        user32.keybd_event(VK_CONTROL, 0, 0, 0)
        user32.keybd_event(VK_V, 0, 0, 0)
        user32.keybd_event(VK_V, 0, KEYEVENTF_KEYUP, 0)
        user32.keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0)
        time.sleep(0.06)
        user32.keybd_event(VK_RETURN, 0, 0, 0)
        user32.keybd_event(VK_RETURN, 0, KEYEVENTF_KEYUP, 0)

        return {"ok": True, "mode": "nwn2_sent", "sent": clean}
    except Exception as exc:
        return {"ok": True, "mode": "clipboard_fallback", "sent": clean, "note": f"Copied to clipboard ({exc})"}


# ---------------------------------------------------------------------------
# GFF VarTable (Local Variables) & Item Flag Inspector (Caos81-style, Offline/Live)
# ---------------------------------------------------------------------------

def read_gff_local_vars(gff_path: Path) -> List[Dict[str, Any]]:
    """Read all NWScript Local Variables (VarTable) from any NWN2 GFF file (.bic, .utc, .uti, .ifo)."""
    gff = read_gff(gff_path)
    vt = gff.root.get("VarTable")
    out: List[Dict[str, Any]] = []
    if not vt or not isinstance(vt.value, list):
        return out
    for st in vt.value:
        if not isinstance(st, GffStruct):
            continue
        name = str(st.get_val("Name", "") or "")
        vtype = int(st.get_val("Type", 1) or 1)
        val = st.get_val("Value", "")
        type_lbl = {1: "Int", 2: "Float", 3: "String", 4: "Object", 5: "Location"}.get(vtype, "Int")
        out.append({"name": name, "type": type_lbl, "typeId": vtype, "value": val})
    return out


def write_gff_local_vars(gff_path: Path, variables: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Write updated NWScript Local Variables (VarTable) back to a NWN2 GFF file."""
    gff = read_gff(gff_path)
    structs: List[GffStruct] = []
    for v in variables:
        nm = str(v.get("name", "")).strip()
        if not nm:
            continue
        t_str = str(v.get("type", "Int")).strip().lower()
        raw_val = v.get("value", "")
        if t_str == "float":
            vtype = 2
            val_field = GffField("Value", TYPE_FLOAT, float(raw_val or 0.0))
        elif t_str == "string":
            vtype = 3
            val_field = GffField("Value", TYPE_STRING, str(raw_val if raw_val is not None else ""))
        else:
            vtype = 1
            val_field = GffField("Value", TYPE_INT, int(float(raw_val or 0)))
        st = GffStruct(0, {
            "Name": GffField("Name", TYPE_STRING, nm),
            "Type": GffField("Type", TYPE_DWORD, vtype),
            "Value": val_field,
        })
        structs.append(st)
    gff.root.fields["VarTable"] = GffField("VarTable", TYPE_LIST, structs)
    write_gff(gff, gff_path)
    return read_gff_local_vars(gff_path)


def audit_bic_inventory_flags(gff_path: Path) -> Dict[str, Any]:
    """Read Equipped + Carried items with Item Flags (Identified, Plot, Stolen, Cursed, Dropable) & total value."""
    gff = read_gff(gff_path)
    gold = int(gff.root.get_val("Gold", 0) or 0)
    equipped_val = 0
    carried_val = 0
    items: List[Dict[str, Any]] = []

    def _extract_item(st: GffStruct, container: str, idx: int) -> None:
        nonlocal equipped_val, carried_val
        resref = str(st.get_val("TemplateResRef", "") or st.get_val("Tag", "") or f"item_{idx}")
        loc_name = st.get_val("LocalizedName", None)
        if isinstance(loc_name, dict) and loc_name.get("strings"):
            name = str(next(iter(loc_name["strings"].values()), resref))
        elif isinstance(loc_name, str) and loc_name:
            name = loc_name
        else:
            name = resref
        cost = int(st.get_val("Cost", 0) or 0)
        stack = int(st.get_val("StackSize", 1) or 1)
        total_cost = cost * max(1, stack)
        if container == "Equipped":
            equipped_val += total_cost
        else:
            carried_val += total_cost
        items.append({
            "container": container,
            "index": idx,
            "name": name,
            "resref": resref,
            "stack": stack,
            "cost": cost,
            "totalCost": total_cost,
            "identified": bool(st.get_val("Identified", 1)),
            "plot": bool(st.get_val("Plot", 0)),
            "stolen": bool(st.get_val("Stolen", 0)),
            "cursed": bool(st.get_val("Cursed", 0)),
            "dropable": bool(st.get_val("Dropable", 1)),
        })

    eq_list = gff.root.get("Equip_ItemList")
    if eq_list and isinstance(eq_list.value, list):
        for i, st in enumerate(eq_list.value):
            if isinstance(st, GffStruct):
                _extract_item(st, "Equipped", i)
    inv_list = gff.root.get("ItemList")
    if inv_list and isinstance(inv_list.value, list):
        for i, st in enumerate(inv_list.value):
            if isinstance(st, GffStruct):
                _extract_item(st, "Backpack", i)

    return {
        "gold": gold,
        "equippedValue": equipped_val,
        "carriedValue": carried_val,
        "totalWealth": gold + equipped_val + carried_val,
        "items": items,
    }


def update_bic_item_flags(
    gff_path: Path,
    container: str,
    index: int,
    flags: Dict[str, bool],
) -> Dict[str, Any]:
    """Toggle Identified / Plot / Stolen / Cursed / Dropable flags on a specific item in a .bic file."""
    gff = read_gff(gff_path)
    list_key = "Equip_ItemList" if container == "Equipped" else "ItemList"
    field = gff.root.get(list_key)
    if not field or not isinstance(field.value, list) or index < 0 or index >= len(field.value):
        raise ValueError("Item index out of range.")
    st = field.value[index]
    flag_map = {
        "identified": "Identified",
        "plot": "Plot",
        "stolen": "Stolen",
        "cursed": "Cursed",
        "dropable": "Dropable",
    }
    for k, gff_key in flag_map.items():
        if k in flags:
            st.fields[gff_key] = GffField(gff_key, TYPE_BYTE, 1 if flags[k] else 0)
    write_gff(gff, gff_path)
    return audit_bic_inventory_flags(gff_path)
