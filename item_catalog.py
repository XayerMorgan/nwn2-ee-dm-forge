"""
NWN2 EE Item Catalog, dialog.tlk String Resolver, and Upscaled Icon Server.

Indexes all ~2,791 real NWN2 EE .uti blueprints from templates*.zip, resolves
localized names & descriptions via dialog.tlk, maps BaseItem categories via
baseitems.2da, and serves real upscaled NWN2 EE item icons as PNGs.
"""

from __future__ import annotations

import io
import json
import os
import struct
import sys
import zipfile
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from gff import GFF_BYTE, GFF_DWORD, GFF_WORD, GffLocString, GffStruct, parse_gff
from mdb_loader import ASSET_INDEX

try:
    from PIL import Image
except ImportError:
    Image = None  # type: ignore

if getattr(sys, "frozen", False):
    _cache_base = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "NWN2_EE_DM_Forge"
    _cache_base.mkdir(parents=True, exist_ok=True)
    CATALOG_CACHE_PATH = _cache_base / "item_catalog_cache.json"
else:
    CATALOG_CACHE_PATH = Path(__file__).resolve().parent / "item_catalog_cache.json"

# Human-friendly category groupings by baseitems.2da label keywords
def classify_base_item(label: str, base_id: int) -> str:
    low = (label or "").lower()
    if any(k in low for k in ("sword", "axe", "mace", "flail", "hammer", "dagger", "spear", "halberd", "scythe", "katana", "kukri", "rapier", "scimitar", "kama", "club", "staff", "bow", "crossbow", "sling", "dart", "shuriken", "throwing", "falchion", "morningstar", "sickle", "whip", "kama", "pike")):
        if "magicstaff" in low or "quarterstaff" in low:
            return "Wands & Staves" if "magic" in low else "Weapons"
        return "Weapons"
    if any(k in low for k in ("arrow", "bolt", "bullet")):
        return "Ammo"
    if any(k in low for k in ("armor", "shield")):
        return "Armor & Shields"
    if "helmet" in low:
        return "Helmets"
    if any(k in low for k in ("ring", "amulet")):
        return "Rings & Amulets"
    if any(k in low for k in ("boots", "gloves", "bracer")):
        return "Boots & Gloves"
    if any(k in low for k in ("cloak", "belt")):
        return "Cloaks & Belts"
    if any(k in low for k in ("potion", "scroll", "spellscroll")):
        return "Potions & Scrolls"
    if any(k in low for k in ("wand", "rod", "magicstaff")):
        return "Wands & Staves"
    if any(k in low for k in ("gem", "book", "bag", "key", "torch", "kit", "trap", "thieves")):
        return "Tools, Bags & Misc"
    return "Misc & Quest"


# Standard NWN2 itempropdef.2da readable names for common item properties
ITEM_PROP_NAMES = {
    0: "Ability Bonus",
    1: "AC Bonus",
    6: "Enhancement Bonus",
    7: "Enhancement Bonus vs Alignment",
    10: "Attack Bonus",
    12: "Bonus Feat",
    13: "Bonus Spell Slot",
    15: "Cast Spell",
    16: "Damage Bonus",
    20: "Damage Immunity",
    22: "Damage Reduction",
    23: "Damage Resistance",
    26: "Darkvision",
    28: "Extra Melee Damage",
    32: "Freedom of Movement",
    35: "Haste",
    36: "Holy Avenger",
    37: "Immunity",
    38: "Improved Evasion",
    39: "Spell Resistance",
    40: "Saving Throw Bonus",
    41: "Saving Throw vs Specific",
    43: "Keen",
    44: "Light",
    45: "Mighty",
    48: "On Hit Properties",
    51: "Regeneration",
    52: "Skill Bonus",
    53: "Spell Immunity",
    56: "Attack Bonus",
    61: "True Seeing",
    67: "Vampiric Regeneration",
    71: "Massive Criticals",
    73: "Weight Reduction",
}


class TlkReader:
    def __init__(self, tlk_path: Optional[Path]) -> None:
        self._data: Optional[bytes] = None
        self._count = 0
        self._str_off = 0
        if tlk_path and tlk_path.is_file():
            raw = tlk_path.read_bytes()
            if len(raw) >= 20 and raw[:4] == b"TLK ":
                _sig, _ver, _lang, cnt, str_off = struct.unpack_from("<4s4sIII", raw, 0)
                self._data = raw
                self._count = cnt
                self._str_off = str_off

    def get(self, strref: int) -> str:
        if self._data is None or strref < 0 or strref >= self._count:
            return ""
        _flags, _snd, _vol, _pit, off, slen, _lenf = struct.unpack_from(
            "<I16sIIIIf", self._data, 20 + strref * 40
        )
        if slen == 0:
            return ""
        return self._data[self._str_off + off : self._str_off + off + slen].decode("latin1", errors="replace")


class Nwn2ItemCatalog:
    def __init__(self) -> None:
        self._loaded = False
        self.tlk: Optional[TlkReader] = None
        self.base_items: Dict[int, Dict[str, Any]] = {}
        self.icon_names: Dict[int, str] = {}
        self.icon_files: Dict[str, Path] = {}
        self.items: List[Dict[str, Any]] = []
        self.items_by_resref: Dict[str, Dict[str, Any]] = {}
        self.soundsets: List[Dict[str, Any]] = []
        self._ssf_index: Dict[str, Tuple[Path, str]] = {}
        self._audio_index: Dict[str, Tuple[Path, str]] = {}
        self._audio_indexed = False

    def _game_root(self) -> Optional[Path]:
        if ASSET_INDEX.data_dir:
            return ASSET_INDEX.data_dir.parent
        return None

    def ensure_loaded(self) -> None:
        if self._loaded:
            return
        self._loaded = True
        root = self._game_root()
        if not root:
            return
        data_dir = root / "Data"

        # 1. Load dialog.tlk
        tlk_path = root / "dialog.tlk"
        if not tlk_path.is_file():
            tlk_path = root / "localization" / "english" / "dialog.tlk"
        self.tlk = TlkReader(tlk_path)

        # 2. Load baseitems.2da & nwn2_icons.2DA (base -> x1 -> x2)
        for zname, bi_entry, ic_entry in (
            ("2da.zip", "2da/baseitems.2da", "2da/nwn2_icons.2DA"),
            ("2da_x1.zip", "2DA_X1/baseitems.2da", "2DA_X1/nwn2_icons.2DA"),
            ("2da_x2.zip", "2da_x2/2DA_X2/baseitems.2da", "2da_x2/2DA_X2/nwn2_icons.2DA"),
        ):
            zp = data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                names = set(zf.namelist())
                if bi_entry in names:
                    for line in zf.read(bi_entry).decode("latin1", errors="replace").splitlines()[3:]:
                        parts = line.split()
                        if len(parts) >= 3 and parts[0].isdigit():
                            bid = int(parts[0])
                            strref = int(parts[1]) if parts[1].isdigit() else -1
                            lbl = parts[2]
                            disp = self.tlk.get(strref) if (self.tlk and strref >= 0) else lbl
                            self.base_items[bid] = {
                                "id": bid,
                                "label": lbl,
                                "name": disp or lbl,
                                "category": classify_base_item(lbl, bid),
                            }
                if ic_entry in names:
                    for line in zf.read(ic_entry).decode("latin1", errors="replace").splitlines()[3:]:
                        parts = line.split()
                        if len(parts) >= 2 and parts[0].isdigit() and parts[1] != "****":
                            self.icon_names[int(parts[0])] = parts[1].lower()

        # 3. Index loose upscaled & default item icons
        for icon_root in (root / "ui" / "default" / "images" / "icons", root / "ui" / "upscaled" / "icons"):
            if not icon_root.is_dir():
                continue
            for p in icon_root.rglob("*"):
                if p.is_file() and p.suffix.lower() in (".dds", ".tga", ".png"):
                    self.icon_files[p.stem.lower()] = p

        # 4. Load playable & companion voice sets from soundset.2da
        ss_map: Dict[int, Dict[str, Any]] = {}
        for zname, ss_entry in (
            ("2da.zip", "2da/soundset.2da"),
            ("2da_x1.zip", "2DA_X1/soundset.2da"),
            ("2da_x2.zip", "2da_x2/2DA_X2/soundset.2da"),
        ):
            zp = data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                if ss_entry not in zf.namelist():
                    continue
                for line in zf.read(ss_entry).decode("latin1", errors="replace").splitlines()[3:]:
                    parts = line.split()
                    if len(parts) >= 6 and parts[0].isdigit():
                        sid = int(parts[0])
                        lbl, resref, strref_s, gender, stype = parts[1], parts[2], parts[3], parts[4], parts[5]
                        if not resref.lower().startswith("vs_"):
                            continue
                        if stype not in ("0", "1"):
                            continue
                        name = self.tlk.get(int(strref_s)) if (self.tlk and strref_s.isdigit()) else lbl
                        ss_map[sid] = {
                            "id": sid,
                            "name": name or lbl,
                            "gender": "Female" if gender == "1" else "Male",
                            "group": "Companion" if stype == "1" else "Player",
                            "resref": resref,
                        }
        self.soundsets = sorted(ss_map.values(), key=lambda x: (0 if x["group"] == "Player" else 1, x["gender"], x["name"].lower()))

        # 5. Load or build item catalog from templates*.zip
        if CATALOG_CACHE_PATH.is_file():
            try:
                cached = json.loads(CATALOG_CACHE_PATH.read_text(encoding="utf-8"))
                if isinstance(cached, list) and len(cached) > 100:
                    self.items = cached
                    self.items_by_resref = {it["resref"].lower(): it for it in self.items}
                    return
            except Exception:
                pass

        self._build_catalog_from_zips(data_dir)

    def resolve_loc_string(self, val: Any, fallback: str = "") -> str:
        if isinstance(val, GffLocString):
            txt = val.get_text("")
            if txt:
                return txt
            if val.strref >= 0 and self.tlk:
                resolved = self.tlk.get(val.strref)
                if resolved:
                    return resolved
        elif isinstance(val, str) and val:
            return val
        return fallback

    def summarize_properties(self, props_list: Any) -> List[str]:
        if not isinstance(props_list, list):
            return []
        out = []
        for ps in props_list:
            if not isinstance(ps, GffStruct):
                continue
            pname_id = int(ps.get("PropertyName", -1))
            val = int(ps.get("CostValue", 0))
            label = ITEM_PROP_NAMES.get(pname_id, f"Property #{pname_id}")
            if val > 0 and pname_id in (0, 1, 6, 10, 16, 40, 52, 56):
                out.append(f"{label} (+{val})")
            else:
                out.append(label)
        return out

    def describe_item_struct(self, s: GffStruct, index: int = 0) -> Dict[str, Any]:
        self.ensure_loaded()
        base_id = int(s.get("BaseItem", 0))
        bi = self.base_items.get(base_id, {"name": f"Item Type {base_id}", "category": "Misc & Quest"})
        tag = str(s.get("Tag", "") or "")
        resref = str(s.get("TemplateResRef", "") or tag)
        name = self.resolve_loc_string(s.get("LocalizedName"), fallback=tag or resref or f"Item #{index}")
        desc = self.resolve_loc_string(s.get("DescIdentified"), fallback="")
        if not desc:
            desc = self.resolve_loc_string(s.get("Description"), fallback="")
        props = self.summarize_properties(s.get("PropertiesList"))

        # Granular subtype (splits generic "Armor" into Full Plate, Half Plate, Chainmail, etc.)
        subtype = bi["name"]
        if base_id == 16:  # Generic Armor in NWN2 baseitems.2da
            low_all = f"{name} {tag} {resref} {desc[:200]}".lower()
            if "full plate" in low_all or "fullplate" in low_all:
                subtype = "Full Plate"
            elif "half plate" in low_all or "halfplate" in low_all:
                subtype = "Half Plate"
            elif "banded" in low_all:
                subtype = "Banded Mail"
            elif "splint" in low_all:
                subtype = "Splint Mail"
            elif "breastplate" in low_all or "breast plate" in low_all:
                subtype = "Breastplate"
            elif "chain shirt" in low_all or "chainshirt" in low_all:
                subtype = "Chain Shirt"
            elif "chainmail" in low_all or "chain mail" in low_all:
                subtype = "Chainmail"
            elif "scale" in low_all:
                subtype = "Scale Mail"
            elif "hide" in low_all:
                subtype = "Hide Armor"
            elif "studded" in low_all:
                subtype = "Studded Leather"
            elif "leather" in low_all:
                subtype = "Leather Armor"
            elif "padded" in low_all:
                subtype = "Padded Armor"
            elif "robe" in low_all or "cloth" in low_all or "tunic" in low_all or "outfit" in low_all:
                subtype = "Robes & Clothing"
            else:
                subtype = "Armor (Other)"

        return {
            "index": index,
            "slotId": s.struct_id,
            "resref": resref,
            "tag": tag,
            "name": name,
            "description": desc,
            "baseItem": base_id,
            "baseItemName": subtype,
            "category": bi["category"],
            "icon": int(s.get("Icon", 0)),
            "cost": int(s.get("Cost", 0)),
            "stackSize": int(s.get("StackSize", 1)),
            "charges": int(s.get("Charges", 0)),
            "identified": int(s.get("Identified", 1)),
            "plot": int(s.get("Plot", 0)),
            "properties": props,
        }

    def _build_catalog_from_zips(self, data_dir: Path) -> None:
        by_resref: Dict[str, Dict[str, Any]] = {}
        for zname, source_tag in (
            ("templates.zip", "NWN2 Base"),
            ("templates_x1.zip", "Mask of the Betrayer"),
            ("templates_x2.zip", "Storm of Zehir"),
        ):
            zp = data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                for entry in zf.namelist():
                    if not entry.lower().endswith(".uti"):
                        continue
                    stem = Path(entry).stem.lower()
                    # Skip internal creature claws/bites/skins
                    if stem.startswith(("nw_it_cre", "it_crew", "nx1_cre", "nx2_bite", "nx2_claw")):
                        continue
                    try:
                        gff = parse_gff(zf.read(entry))
                        r = gff.root
                        info = self.describe_item_struct(r, index=0)
                        info["resref"] = stem
                        info["zipName"] = zname
                        info["zipEntry"] = entry
                        info["source"] = source_tag
                        # Skip nameless internal items
                        if not info["name"] or info["name"].startswith("Item #"):
                            continue
                        by_resref[stem] = info
                    except Exception:
                        continue

        self.items = sorted(by_resref.values(), key=lambda x: (x["category"], x["name"].lower()))
        self.items_by_resref = {it["resref"].lower(): it for it in self.items}
        try:
            CATALOG_CACHE_PATH.write_text(json.dumps(self.items), encoding="utf-8")
        except Exception:
            pass

    def search(
        self,
        query: str = "",
        category: str = "All",
        subtype: str = "All",
        magic_only: bool = False,
        sort_by: str = "name",
        limit: int = 80,
        offset: int = 0,
    ) -> Dict[str, Any]:
        self.ensure_loaded()
        # First filter by category so we can compute exact Subtype counts for the dropdown
        in_cat = self.items if (not category or category == "All") else [it for it in self.items if it["category"] == category]
        subtype_counts: Dict[str, int] = {}
        for it in in_cat:
            st = it["baseItemName"]
            subtype_counts[st] = subtype_counts.get(st, 0) + 1
        subtypes = [{"name": k, "count": subtype_counts[k]} for k in sorted(subtype_counts.keys())]

        filtered = in_cat
        if subtype and subtype != "All":
            filtered = [it for it in filtered if it["baseItemName"] == subtype]
        if magic_only:
            filtered = [it for it in filtered if len(it.get("properties") or []) > 0]

        terms = [t for t in query.strip().lower().split() if t]
        if terms:
            matched = []
            for it in filtered:
                haystack = " ".join(
                    [
                        it["name"],
                        it["baseItemName"],
                        it["category"],
                        it["resref"],
                        " ".join(it.get("properties") or []),
                        it["description"],
                    ]
                ).lower()
                if all(t in haystack for t in terms):
                    matched.append(it)
            filtered = matched

        if sort_by == "cost_desc":
            filtered = sorted(filtered, key=lambda x: (-x["cost"], x["name"].lower()))
        elif sort_by == "cost_asc":
            filtered = sorted(filtered, key=lambda x: (x["cost"], x["name"].lower()))
        elif sort_by == "magic":
            filtered = sorted(filtered, key=lambda x: (-len(x["properties"]), -x["cost"], x["name"].lower()))
        else:
            filtered = sorted(filtered, key=lambda x: x["name"].lower())

        cats = sorted({it["category"] for it in self.items})
        return {
            "total": len(filtered),
            "catalogTotal": len(self.items),
            "categories": ["All"] + cats,
            "subtypes": subtypes,
            "items": filtered[offset : offset + limit],
        }

    def load_template_struct(self, resref: str, stack_size: int = 1) -> GffStruct:
        self.ensure_loaded()
        meta = self.items_by_resref.get(resref.lower())
        if not meta:
            raise FileNotFoundError(f"Item blueprint not found: {resref}")
        root = self._game_root()
        if not root:
            raise FileNotFoundError("NWN2 EE game folder not found.")
        zp = root / "Data" / meta["zipName"]
        with zipfile.ZipFile(zp, "r") as zf:
            gff = parse_gff(zf.read(meta["zipEntry"]))
        s = gff.root
        s.struct_id = 0
        s.set_value("Identified", 1, GFF_BYTE)
        s.set_value("StackSize", max(1, min(999, int(stack_size))), GFF_WORD)
        return s

    def get_soundsets(self) -> List[Dict[str, Any]]:
        self.ensure_loaded()
        return self.soundsets

    def _ensure_audio_indexed(self) -> None:
        if self._audio_indexed:
            return
        self._audio_indexed = True
        root = self._game_root()
        if not root:
            return
        data_dir = root / "Data"

        for zname in ("soundsets.zip", "soundsets_x1.zip", "soundsets_x2.zip"):
            zp = data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                for entry in zf.namelist():
                    if entry.lower().endswith(".ssf"):
                        self._ssf_index[Path(entry).stem.lower()] = (zp, entry)

        audio_zips = [
            data_dir / "sounds.zip",
            data_dir / "sounds_x1.zip",
            data_dir / "sounds_x2.zip",
            root / "localization" / "english" / "data" / "vo.zip",
            root / "localization" / "english" / "data" / "vo_x1.zip",
            root / "localization" / "english" / "data" / "vo_x2.zip",
        ]
        for zp in audio_zips:
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                for entry in zf.namelist():
                    if entry.lower().endswith(".wav"):
                        self._audio_index[Path(entry).stem.lower()] = (zp, entry)

    def get_voice_preview_audio(self, soundset_id: int, clip_idx: int = 0) -> Optional[Tuple[bytes, str]]:
        """Extract a voice line from .ssf + sounds/vo zips and return (audio_bytes, content_type)."""
        self.ensure_loaded()
        self._ensure_audio_indexed()

        ss = next((v for v in self.soundsets if int(v["id"]) == int(soundset_id)), None)
        if not ss:
            return None
        resref = ss["resref"].lower()

        candidates: List[str] = []
        ssf_hit = self._ssf_index.get(resref)
        if ssf_hit:
            zp, entry = ssf_hit
            with zipfile.ZipFile(zp, "r") as zf:
                raw = zf.read(entry)
            if len(raw) >= 16 and raw[:4] == b"SSF ":
                _sig, _ver, cnt, off = struct.unpack_from("<4s4sII", raw, 0)
                # Prefer lively lines: Battlecry 1/2/3 (1,2,3), Attack (0), Taunt/Select
                for i in (1, 2, 3, 0, 12, 13, 14, 15, 4, 5, 6):
                    if i < cnt and off + (i + 1) * 4 <= len(raw):
                        eoff = struct.unpack_from("<I", raw, off + i * 4)[0]
                        if eoff + 32 <= len(raw):
                            clip_stem = raw[eoff : eoff + 32].split(b"\x00")[0].decode("latin1", errors="replace").strip().lower()
                            if clip_stem and clip_stem in self._audio_index and clip_stem not in candidates:
                                candidates.append(clip_stem)

        # Fallback: prefix match in audio index (e.g. vs_faldom_bat1)
        if not candidates:
            prefix = f"{resref}_"
            candidates = sorted([k for k in self._audio_index if k.startswith(prefix)])[:8]

        if not candidates:
            return None

        chosen = candidates[int(clip_idx) % len(candidates)]
        zp, entry = self._audio_index[chosen]
        with zipfile.ZipFile(zp, "r") as zf:
            raw_audio = zf.read(entry)

        # NWN2 .wav files with 'BMU V1.0' header are standard MP3 streams
        if raw_audio[:8] == b"BMU V1.0":
            return raw_audio[8:], "audio/mpeg"
        if raw_audio[:4] == b"RIFF":
            return raw_audio, "audio/wav"
        return raw_audio, "audio/mpeg"

    @lru_cache(maxsize=256)
    def get_icon_png(self, icon_id: int) -> Optional[bytes]:
        self.ensure_loaded()
        if Image is None:
            return None
        icon_stem = self.icon_names.get(int(icon_id), "")
        if not icon_stem:
            return None
        path = self.icon_files.get(icon_stem.lower())
        if not path or not path.is_file():
            return None
        try:
            im = Image.open(path).convert("RGBA")
            if im.width > 96 or im.height > 96:
                im = im.resize((96, 96), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, format="PNG")
            return buf.getvalue()
        except Exception:
            return None


ITEM_CATALOG = Nwn2ItemCatalog()
