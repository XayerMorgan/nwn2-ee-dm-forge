"""
NWN2 EE Creature Creator & NPC Tuner (.utc Forge) — Module 3.

Indexes all ~493 NWN2 EE .utc creature blueprints (Base, MotB, SoZ), reads and
writes .utc files inside user modules (e.g., modules/Fighting Arena/) and the
personal custom_creatures/ library, with automatic backups before overwrites.
"""

from __future__ import annotations

import datetime
import json
import os
import shutil
import sys
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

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
    GFF_STRUCT,
    GFF_WORD,
    GffField,
    GffFile,
    GffLocString,
    GffStruct,
    parse_gff,
    serialize_gff,
)
from item_catalog import ITEM_CATALOG
from mdb_loader import ASSET_INDEX
from nwn2_data import CLASSES, RACE_BY_ID

if getattr(sys, "frozen", False):
    _cache_base = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "NWN2_EE_DM_Forge"
    _cache_base.mkdir(parents=True, exist_ok=True)
    CREATURE_CACHE_PATH = _cache_base / "creature_catalog_cache.json"
else:
    CREATURE_CACHE_PATH = Path(__file__).resolve().parent / "creature_catalog_cache.json"

FACTIONS = [
    {"id": 1, "name": "Hostile (Attacks Players)"},
    {"id": 2, "name": "Commoner (Neutral / Friendly)"},
    {"id": 3, "name": "Merchant (Neutral / Shopkeeper)"},
    {"id": 4, "name": "Defender (Allied Guard)"},
]

ENCOUNTER_PRESETS = [
    {"id": "minion", "name": "Minion (CR 1)", "cr": 1.0, "level": 1, "hp": 18, "natAc": 1, "bab": 1, "stats": (12, 12, 12, 8, 10, 8), "scale": 0.95},
    {"id": "veteran", "name": "Veteran (CR 5)", "cr": 5.0, "level": 5, "hp": 65, "natAc": 4, "bab": 5, "stats": (16, 14, 15, 10, 12, 10), "scale": 1.0},
    {"id": "champion", "name": "Champion (CR 10)", "cr": 10.0, "level": 10, "hp": 160, "natAc": 7, "bab": 10, "stats": (20, 16, 18, 12, 14, 12), "scale": 1.08},
    {"id": "boss", "name": "Arena Boss (CR 15)", "cr": 15.0, "level": 15, "hp": 320, "natAc": 11, "bab": 15, "stats": (24, 18, 22, 14, 16, 16), "scale": 1.2},
    {"id": "epic_boss", "name": "Epic Raid Boss (CR 20)", "cr": 20.0, "level": 20, "hp": 620, "natAc": 16, "bab": 20, "stats": (30, 20, 26, 16, 18, 20), "scale": 1.35},
]


def _loc_text(r: GffStruct, field_name: str) -> str:
    return ITEM_CATALOG.resolve_loc_string(r.get(field_name), fallback="")


def _set_loc(r: GffStruct, field_name: str, text: str) -> None:
    r.set_value(field_name, GffLocString(strref=-1, substrings=[(0, text)]), GFF_CEXOLOC_STRING)


class Nwn2CreatureCatalog:
    def __init__(self) -> None:
        self._loaded = False
        self.creatures: List[Dict[str, Any]] = []
        self.by_resref: Dict[str, Dict[str, Any]] = {}
        self.appearance_models: Dict[int, str] = {}  # appearance_id -> RACE/model stem

    def _game_root(self) -> Optional[Path]:
        return ASSET_INDEX.data_dir.parent if ASSET_INDEX.data_dir else None

    def ensure_loaded(self) -> None:
        if self._loaded:
            return
        self._loaded = True
        ITEM_CATALOG.ensure_loaded()
        root = self._game_root()
        if not root:
            return
        data_dir = root / "Data"

        # Load appearance.2da RACE/model names for 3D creature previewing
        for zname, entry in (
            ("2da.zip", "2da/appearance.2da"),
            ("2da_x1.zip", "2DA_X1/appearance.2da"),
            ("2da_x2.zip", "2da_x2/2DA_X2/appearance.2da"),
        ):
            zp = data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                if entry not in zf.namelist():
                    continue
                lines = zf.read(entry).decode("latin1", errors="replace").splitlines()
                if len(lines) < 4:
                    continue
                hdr = lines[2].split()
                body_col = (hdr.index("NWN2_Model_Body") + 1) if "NWN2_Model_Body" in hdr else 9
                head_col = (hdr.index("NWN2_Model_Head") + 1) if "NWN2_Model_Head" in hdr else 11
                for line in lines[3:]:
                    parts = line.split()
                    if len(parts) > body_col and parts[0].isdigit():
                        aid = int(parts[0])
                        model = parts[body_col]
                        if (not model or model == "****") and len(parts) > head_col:
                            model = parts[head_col]
                        if model and model != "****":
                            self.appearance_models[aid] = model.lower()

        if CREATURE_CACHE_PATH.is_file():
            try:
                cached = json.loads(CREATURE_CACHE_PATH.read_text(encoding="utf-8"))
                if isinstance(cached, list) and len(cached) > 50:
                    self.creatures = cached
                    self.by_resref = {c["resref"].lower(): c for c in self.creatures}
                    return
            except Exception:
                pass

        self._build_catalog_from_zips(data_dir)

    def _build_catalog_from_zips(self, data_dir: Path) -> None:
        by_resref: Dict[str, Dict[str, Any]] = {}
        for zname, src_tag in (
            ("templates.zip", "NWN2 Base"),
            ("templates_x1.zip", "Mask of the Betrayer"),
            ("templates_x2.zip", "Storm of Zehir"),
        ):
            zp = data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                for entry in zf.namelist():
                    if not entry.lower().endswith(".utc"):
                        continue
                    stem = Path(entry).stem.lower()
                    try:
                        gff = parse_gff(zf.read(entry))
                        r = gff.root
                        first = _loc_text(r, "FirstName")
                        last = _loc_text(r, "LastName")
                        name = f"{first} {last}".strip() or stem
                        cr = round(float(r.get("ChallengeRating", 0.0)), 1)
                        race_id = int(r.get("Race", 6))
                        app_id = int(r.get("Appearance_Type", 6))
                        max_hp = int(r.get("MaxHitPoints", r.get("HitPoints", 10)))
                        by_resref[stem] = {
                            "resref": stem,
                            "name": name,
                            "cr": cr,
                            "race": race_id,
                            "raceName": RACE_BY_ID.get(race_id, f"Race {race_id}"),
                            "appearance": app_id,
                            "maxHp": max_hp,
                            "faction": int(r.get("FactionID", 1)),
                            "zipName": zname,
                            "zipEntry": entry,
                            "source": src_tag,
                        }
                    except Exception:
                        continue

        self.creatures = sorted(by_resref.values(), key=lambda x: (x["cr"], x["name"].lower()))
        self.by_resref = {c["resref"].lower(): c for c in self.creatures}
        try:
            CREATURE_CACHE_PATH.write_text(json.dumps(self.creatures), encoding="utf-8")
        except Exception:
            pass

    def search(self, query: str = "", sort_by: str = "cr_asc", limit: int = 80) -> Dict[str, Any]:
        self.ensure_loaded()
        terms = [t for t in query.strip().lower().split() if t]
        filtered = self.creatures
        if terms:
            filtered = [
                c for c in filtered
                if all(t in f"{c['name']} {c['resref']} {c['raceName']} {c['source']}".lower() for t in terms)
            ]
        if sort_by == "cr_desc":
            filtered = sorted(filtered, key=lambda x: (-x["cr"], x["name"].lower()))
        elif sort_by == "name":
            filtered = sorted(filtered, key=lambda x: x["name"].lower())
        else:
            filtered = sorted(filtered, key=lambda x: (x["cr"], x["name"].lower()))
        return {"total": len(filtered), "catalogTotal": len(self.creatures), "creatures": filtered[:limit]}

    def load_template_gff(self, resref: str) -> GffFile:
        self.ensure_loaded()
        meta = self.by_resref.get(resref.lower())
        if not meta:
            raise FileNotFoundError(f"Creature blueprint not found: {resref}")
        root = self._game_root()
        if not root:
            raise FileNotFoundError("NWN2 EE game folder not found.")
        zp = root / "Data" / meta["zipName"]
        with zipfile.ZipFile(zp, "r") as zf:
            return parse_gff(zf.read(meta["zipEntry"]))

    def get_appearance_model_stem(self, appearance_id: int) -> str:
        self.ensure_loaded()
        return self.appearance_models.get(int(appearance_id), "")


CREATURE_CATALOG = Nwn2CreatureCatalog()


def utc_to_dict(r: GffStruct, *, source_type: str, source_name: str, file_name: str) -> Dict[str, Any]:
    ITEM_CATALOG.ensure_loaded()
    first = _loc_text(r, "FirstName")
    last = _loc_text(r, "LastName")
    class_list = r.get("ClassList", []) or []
    cls_id = int(class_list[0].get("Class", 4)) if class_list else 4
    cls_lvl = int(class_list[0].get("ClassLevel", 1)) if class_list else 1

    ms = r.get("ModelScale")
    scale = 1.0
    if isinstance(ms, GffStruct):
        scale = round(float(ms.get("x", 1.0)), 2)

    return {
        "sourceType": source_type,  # "template", "module", "custom"
        "sourceName": source_name,
        "file": file_name,
        "firstName": first or Path(file_name).stem,
        "lastName": last,
        "tag": str(r.get("Tag", "") or Path(file_name).stem),
        "resref": str(r.get("TemplateResRef", "") or Path(file_name).stem)[:16],
        "description": _loc_text(r, "Description"),
        "conversation": str(r.get("Conversation", "") or ""),
        "faction": int(r.get("FactionID", 1)),
        "cr": round(float(r.get("ChallengeRating", 1.0)), 1),
        "race": int(r.get("Race", 6)),
        "subrace": int(r.get("Subrace", 17)),
        "gender": int(r.get("Gender", 0)),
        "appearance": int(r.get("Appearance_Type", 6)),
        "head": int(r.get("Appearance_Head", 1)),
        "hair": int(r.get("Appearance_Hair", 1)),
        "wings": int(r.get("Wings", 0)),
        "tail": int(r.get("Tail", 0)),
        "scale": scale,
        "soundSetFile": int(r.get("SoundSetFile", 216)),
        "classId": cls_id,
        "className": CLASSES.get(cls_id, f"Class {cls_id}"),
        "classLevel": cls_lvl,
        "gold": int(r.get("Gold", 0)),
        "maxHp": int(r.get("MaxHitPoints", r.get("HitPoints", 20))),
        "naturalAc": int(r.get("NaturalAC", 0)),
        "bab": int(r.get("BaseAttackBonus", 1)),
        "saves": {
            "fort": int(r.get("FortSaveThrow", 0)),
            "ref": int(r.get("RefSaveThrow", 0)),
            "will": int(r.get("WillSaveThrow", 0)),
        },
        "attributes": {
            "Str": int(r.get("Str", 12)),
            "Dex": int(r.get("Dex", 12)),
            "Con": int(r.get("Con", 12)),
            "Int": int(r.get("Int", 10)),
            "Wis": int(r.get("Wis", 10)),
            "Cha": int(r.get("Cha", 10)),
        },
        "alignment": {
            "goodEvil": int(r.get("GoodEvil", 15)),
            "lawfulChaotic": int(r.get("LawfulChaotic", 50)),
        },
        "flags": {
            "plot": bool(r.get("Plot", 0)),
            "immortal": bool(r.get("IsImmortal", 0)),
            "lootable": bool(r.get("Lootable", 1)),
            "disarmable": bool(r.get("Disarmable", 1)),
        },
        "scripts": {
            "heartbeat": str(r.get("ScriptHeartbeat", "nw_c2_default1") or ""),
            "notice": str(r.get("ScriptOnNotice", "nw_c2_default2") or ""),
            "attacked": str(r.get("ScriptAttacked", "nw_c2_default5") or ""),
            "damaged": str(r.get("ScriptDamaged", "nw_c2_default6") or ""),
            "death": str(r.get("ScriptDeath", "nw_c2_default7") or ""),
            "dialogue": str(r.get("ScriptDialogue", "nw_c2_default4") or ""),
            "spawn": str(r.get("ScriptSpawn", "nw_c2_default9") or ""),
        },
    }


def apply_utc_edits(r: GffStruct, payload: Dict[str, Any]) -> None:
    first = str(payload.get("firstName", "")).strip() or "Custom Creature"
    last = str(payload.get("lastName", "")).strip()
    raw_resref = str(payload.get("resref", "")).strip().lower()
    clean_resref = "".join(ch for ch in raw_resref if ch.isalnum() or ch == "_")[:16] or "dm_creature"
    tag = str(payload.get("tag", "")).strip() or clean_resref

    _set_loc(r, "FirstName", first)
    _set_loc(r, "LastName", last)
    _set_loc(r, "Description", str(payload.get("description", "")))
    r.set_value("Tag", tag, GFF_CEXOS_STRING)
    r.set_value("TemplateResRef", clean_resref, GFF_CRESREF)
    r.set_value("Conversation", str(payload.get("conversation", ""))[:32], GFF_CRESREF)
    r.set_value("FactionID", max(0, min(65535, int(payload.get("faction", 1)))), GFF_WORD)
    r.set_value("ChallengeRating", max(0.0, min(100.0, float(payload.get("cr", 1.0)))), GFF_FLOAT)

    r.set_value("Race", max(0, min(255, int(payload.get("race", 6)))), GFF_BYTE)
    r.set_value("Subrace", max(0, min(255, int(payload.get("subrace", 17)))), GFF_BYTE)
    r.set_value("Gender", max(0, min(1, int(payload.get("gender", 0)))), GFF_BYTE)
    r.set_value("Appearance_Type", max(0, min(65535, int(payload.get("appearance", 6)))), GFF_WORD)
    r.set_value("Appearance_Head", max(0, min(255, int(payload.get("head", 1)))), GFF_BYTE)
    r.set_value("Appearance_Hair", max(0, min(255, int(payload.get("hair", 1)))), GFF_BYTE)
    r.set_value("Wings", max(0, min(255, int(payload.get("wings", 0)))), GFF_BYTE)
    r.set_value("Tail", max(0, min(255, int(payload.get("tail", 0)))), GFF_BYTE)
    r.set_value("SoundSetFile", max(0, min(65535, int(payload.get("soundSetFile", 216)))), GFF_WORD)

    sc = max(0.25, min(3.5, float(payload.get("scale", 1.0))))
    ms = r.get("ModelScale")
    if isinstance(ms, GffStruct):
        ms.set_value("x", sc, GFF_FLOAT)
        ms.set_value("y", sc, GFF_FLOAT)
        ms.set_value("z", sc, GFF_FLOAT)
    else:
        r.set_value(
            "ModelScale",
            GffStruct(
                struct_id=0,
                fields={"x": GffField(GFF_FLOAT, sc), "y": GffField(GFF_FLOAT, sc), "z": GffField(GFF_FLOAT, sc)},
            ),
            GFF_STRUCT,
        )

    mhp = max(1, min(32767, int(payload.get("maxHp", 20))))
    r.set_value("HitPoints", mhp, GFF_SHORT)
    r.set_value("MaxHitPoints", mhp, GFF_SHORT)
    r.set_value("CurrentHitPoints", mhp, GFF_SHORT)
    r.set_value("NaturalAC", max(0, min(255, int(payload.get("naturalAc", 0)))), GFF_BYTE)
    r.set_value("BaseAttackBonus", max(0, min(255, int(payload.get("bab", 1)))), GFF_BYTE)
    r.set_value("Gold", max(0, min(0xFFFFFFFF, int(payload.get("gold", 0)))), GFF_DWORD)

    attrs = payload.get("attributes") or {}
    for stat in ("Str", "Dex", "Con", "Int", "Wis", "Cha"):
        if stat in attrs:
            r.set_value(stat, max(1, min(255, int(attrs[stat]))), GFF_BYTE)

    saves = payload.get("saves") or {}
    r.set_value("FortSaveThrow", max(-128, min(127, int(saves.get("fort", 0)))), GFF_CHAR)
    r.set_value("RefSaveThrow", max(-128, min(127, int(saves.get("ref", 0)))), GFF_CHAR)
    r.set_value("WillSaveThrow", max(-128, min(127, int(saves.get("will", 0)))), GFF_CHAR)

    align = payload.get("alignment") or {}
    r.set_value("GoodEvil", max(0, min(100, int(align.get("goodEvil", 15)))), GFF_BYTE)
    r.set_value("LawfulChaotic", max(0, min(100, int(align.get("lawfulChaotic", 50)))), GFF_BYTE)

    cls_id = int(payload.get("classId", 4))
    cls_lvl = max(1, min(40, int(payload.get("classLevel", 1))))
    cl = r.get("ClassList")
    if isinstance(cl, list) and cl:
        cl[0].set_value("Class", cls_id, GFF_INT)
        cl[0].set_value("ClassLevel", cls_lvl, GFF_SHORT)
    else:
        r.set_value(
            "ClassList",
            [GffStruct(struct_id=2, fields={"Class": GffField(GFF_INT, cls_id), "ClassLevel": GffField(GFF_SHORT, cls_lvl)})],
            GFF_LIST,
        )

    flags = payload.get("flags") or {}
    r.set_value("Plot", 1 if flags.get("plot") else 0, GFF_BYTE)
    r.set_value("IsImmortal", 1 if flags.get("immortal") else 0, GFF_BYTE)
    r.set_value("Lootable", 1 if flags.get("lootable", True) else 0, GFF_BYTE)
    r.set_value("Disarmable", 1 if flags.get("disarmable", True) else 0, GFF_BYTE)
    if "perceptionRange" in payload and payload["perceptionRange"] is not None:
        r.set_value("PerceptionRange", max(0, min(11, int(payload["perceptionRange"]))), GFF_BYTE)

    scripts = payload.get("scripts") or {}
    for key, gff_key in (
        ("heartbeat", "ScriptHeartbeat"),
        ("notice", "ScriptOnNotice"),
        ("attacked", "ScriptAttacked"),
        ("damaged", "ScriptDamaged"),
        ("death", "ScriptDeath"),
        ("dialogue", "ScriptDialogue"),
        ("spawn", "ScriptSpawn"),
    ):
        if key in scripts:
            r.set_value(gff_key, str(scripts[key])[:32], GFF_CRESREF)


def list_module_folders(nwn2_root: Path) -> List[str]:
    mod_dir = nwn2_root / "modules"
    if not mod_dir.is_dir():
        return []
    return sorted([p.name for p in mod_dir.iterdir() if p.is_dir()])


def list_utcs_in_dir(directory: Path, source_type: str, source_name: str) -> List[Dict[str, Any]]:
    if not directory.is_dir():
        return []
    out = []
    for p in sorted(directory.glob("*.utc"), key=lambda x: x.stat().st_mtime, reverse=True):
        try:
            gff = parse_gff(p.read_bytes())
            r = gff.root
            first = _loc_text(r, "FirstName")
            last = _loc_text(r, "LastName")
            out.append(
                {
                    "sourceType": source_type,
                    "sourceName": source_name,
                    "file": p.name,
                    "resref": p.stem.lower(),
                    "name": f"{first} {last}".strip() or p.stem,
                    "cr": round(float(r.get("ChallengeRating", 0.0)), 1),
                    "maxHp": int(r.get("MaxHitPoints", r.get("HitPoints", 10))),
                    "appearance": int(r.get("Appearance_Type", 6)),
                    "faction": int(r.get("FactionID", 1)),
                }
            )
        except Exception:
            continue
    return out


def save_utc_file(
    target_dir: Path,
    backup_dir: Path,
    base_gff: GffFile,
    payload: Dict[str, Any],
) -> Tuple[Path, Optional[str]]:
    target_dir.mkdir(parents=True, exist_ok=True)
    apply_utc_edits(base_gff.root, payload)
    base_gff.file_type = "UTC "
    base_gff.file_version = "V3.2"

    resref = str(base_gff.root.get("TemplateResRef", "dm_creature")).lower()
    clean = "".join(ch for ch in resref if ch.isalnum() or ch == "_")[:16] or "dm_creature"
    dest = target_dir / f"{clean}.utc"

    backup_name = None
    if dest.is_file():
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_name = f"utc__{target_dir.name}__{clean}__{ts}.utc"
        shutil.copy2(dest, backup_dir / backup_name)

    tmp = dest.with_suffix(".utc.tmp")
    tmp.write_bytes(serialize_gff(base_gff))
    os.replace(tmp, dest)
    return dest, backup_name
