"""
NWN2 EE 3D Model (.mdb) & Material (.dds) Extractor for NWN2 EE DM Forge.

Reads real in-game NWN2 Enhanced Edition .mdb meshes (Head, Eyes, Facial Hair,
Hair, and Body) and .dds diffuse + tint-mask textures directly from the game's
Data/*.zip archives, with live 3-channel RGB tint blending via Pillow.
"""

from __future__ import annotations

import io
import os
import re
import struct
import zipfile
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    from PIL import Image
except ImportError:
    Image = None  # type: ignore

CANDIDATE_DATA_DIRS = [
    Path(r"C:\Program Files (x86)\Steam\steamapps\common\NWN2 Enhanced Edition\Data"),
    Path(r"D:\SteamLibrary\steamapps\common\NWN2 Enhanced Edition\Data"),
    Path(r"C:\Program Files (x86)\Steam\steamapps\common\Neverwinter Nights 2 Enhanced Edition\Data"),
    Path(r"C:\GOG Games\Neverwinter Nights 2 Enhanced Edition\Data"),
]

# Map (subrace_id -> 2-letter code, fallback_race_code)
SUBRACE_PREFIX = {
    0: ("DD", "DD"),   # Shield Dwarf
    1: ("DG", "DD"),   # Gold Dwarf
    2: ("DG", "DD"),   # Gold Dwarf (Alt)
    3: ("DU", "DD"),   # Gray Dwarf (Duergar)
    4: ("EE", "EE"),   # Moon Elf
    5: ("ES", "EE"),   # Sun Elf
    6: ("EW", "EE"),   # Wood Elf
    7: ("ED", "EE"),   # Drow
    8: ("EW", "EE"),   # Wild Elf
    9: ("GG", "GG"),   # Rock Gnome
    10: ("GS", "GG"),  # Deep Gnome
    11: ("HA", "HA"),  # Lightfoot Halfling
    12: ("HA", "HA"),  # Strongheart Halfling
    13: ("HA", "HA"),  # Ghostwise Halfling
    14: ("EH", "HH"),  # Half-Elf
    15: ("ED", "EE"),  # Half-Drow
    16: ("OO", "OO"),  # Half-Orc
    17: ("HH", "HH"),  # Human
    18: ("AS", "HH"),  # Aasimar
    19: ("HT", "HH"),  # Tiefling
    20: ("HH", "HH"),  # Air Genasi
    21: ("HH", "HH"),  # Earth Genasi
    22: ("HH", "HH"),  # Fire Genasi
    23: ("HH", "HH"),  # Water Genasi
    24: ("HH", "HH"),  # Yuan-ti Pureblood
}

RACE_PREFIX = {
    0: "DD",
    1: "EE",
    2: "GG",
    3: "HA",
    4: "EH",
    5: "OO",
    6: "HH",
    20: "HH",
    29: "HH",
}

APPEARANCE_PREFIX = {
    0: "DD",
    1: "EE",
    2: "GG",
    3: "HA",
    4: "EH",
    5: "OO",
    6: "HH",
    482: "AS",
    483: "HT",
    484: "ED",
    485: "DU",
    486: "GS",
}


class Nwn2AssetIndex:
    def __init__(self) -> None:
        self.data_dir: Optional[Path] = self._find_data_dir()
        self.models: Dict[str, Tuple[Path, str]] = {}     # stem.lower() -> (zip_path, entry_name)
        self.materials: Dict[str, Tuple[Path, str]] = {}  # stem.lower() -> (zip_path, entry_name)
        self._indexed = False

    def _find_data_dir(self) -> Optional[Path]:
        env_dir = os.environ.get("NWN2_EE_DATA_DIR")
        if env_dir and Path(env_dir).is_dir():
            return Path(env_dir)

        # Dynamically scan all Steam library folders from libraryfolders.vdf
        vdf_candidates = [
            Path(r"C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf"),
            Path(r"C:\Program Files\Steam\steamapps\libraryfolders.vdf"),
        ]
        steam_libs: List[Path] = []
        for vdf in vdf_candidates:
            if vdf.is_file():
                try:
                    txt = vdf.read_text(encoding="utf-8", errors="replace")
                    for m in re.finditer(r'"path"\s+"([^"]+)"', txt):
                        lib = Path(m.group(1).replace("\\\\", "\\"))
                        if lib.is_dir():
                            steam_libs.append(lib)
                except Exception:
                    pass

        for lib in steam_libs:
            common = lib / "steamapps" / "common"
            for folder_name in ("NWN2 Enhanced Edition", "Neverwinter Nights 2 Enhanced Edition", "Neverwinter Nights 2"):
                d = common / folder_name / "Data"
                if d.is_dir():
                    return d

        for p in CANDIDATE_DATA_DIRS:
            if p.is_dir():
                return p
        return None

    def ensure_indexed(self) -> None:
        if self._indexed:
            return
        self._indexed = True
        if not self.data_dir:
            return

        # Base first, then x1, x2 so expansions override base if duplicates exist
        for zname in ("nwn2_models.zip", "nwn2_models_x1.zip", "nwn2_models_x2.zip"):
            zp = self.data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                for entry in zf.namelist():
                    if entry.lower().endswith(".mdb"):
                        stem = Path(entry).stem.lower()
                        self.models[stem] = (zp, entry)

        for zname in ("nwn2_materials.zip", "nwn2_materials_x1.zip", "nwn2_materials_x2.zip"):
            zp = self.data_dir / zname
            if not zp.is_file():
                continue
            with zipfile.ZipFile(zp, "r") as zf:
                for entry in zf.namelist():
                    if entry.lower().endswith(".dds"):
                        stem = Path(entry).stem.lower()
                        self.materials[stem] = (zp, entry)

    def read_mdb(self, stem: str) -> Optional[bytes]:
        self.ensure_indexed()
        hit = self.models.get(stem.lower())
        if not hit:
            return None
        zp, entry = hit
        with zipfile.ZipFile(zp, "r") as zf:
            return zf.read(entry)

    def read_dds(self, stem: str) -> Optional[bytes]:
        self.ensure_indexed()
        hit = self.materials.get(stem.lower())
        if not hit:
            return None
        zp, entry = hit
        with zipfile.ZipFile(zp, "r") as zf:
            return zf.read(entry)

    def candidate_prefixes(self, race: int, subrace: int, appearance: int, gender: int) -> List[str]:
        g = "f" if int(gender) == 1 else "m"
        codes: List[str] = []
        if int(appearance) in APPEARANCE_PREFIX:
            codes.append(APPEARANCE_PREFIX[int(appearance)])
        if int(subrace) in SUBRACE_PREFIX:
            primary, fallback = SUBRACE_PREFIX[int(subrace)]
            codes.append(primary)
            codes.append(fallback)
        if int(race) in RACE_PREFIX:
            codes.append(RACE_PREFIX[int(race)])
        codes.append("HH")  # Ultimate fallback
        seen = set()
        out = []
        for c in codes:
            p = f"p_{c.lower()}{g}"
            if p not in seen:
                seen.add(p)
                out.append(p)
        return out

    def find_part_stem(self, prefixes: List[str], suffix_fmt: str, part_id: int) -> Optional[str]:
        self.ensure_indexed()
        num = f"{int(part_id):02d}"
        for pref in prefixes:
            stem = f"{pref}_{suffix_fmt.format(num=num)}".lower()
            if stem in self.models:
                return stem
        return None

    def list_available_parts(self, race: int, subrace: int, appearance: int, gender: int) -> Dict[str, Any]:
        self.ensure_indexed()
        if not self.data_dir:
            return {"available": False, "heads": [], "hairs": [], "prefix": ""}

        prefixes = self.candidate_prefixes(race, subrace, appearance, gender)
        head_ids = set()
        hair_ids = set()

        # Check primary prefix first, then fallback if empty
        used_head_pref = prefixes[0]
        for pref in prefixes:
            pat_h = re.compile(rf"^{re.escape(pref)}_head(\d+)$")
            found = [int(m.group(1)) for k in self.models if (m := pat_h.match(k))]
            if found:
                head_ids.update(found)
                used_head_pref = pref
                break

        used_hair_pref = prefixes[0]
        for pref in prefixes:
            pat_hr = re.compile(rf"^{re.escape(pref)}_hair(\d+)$")
            found = [int(m.group(1)) for k in self.models if (m := pat_hr.match(k))]
            if found:
                hair_ids.update(found)
                used_hair_pref = pref
                break

        return {
            "available": True,
            "dataDir": str(self.data_dir),
            "headPrefix": used_head_pref,
            "hairPrefix": used_hair_pref,
            "heads": sorted(head_ids),
            "hairs": sorted(hair_ids),
        }


ASSET_INDEX = Nwn2AssetIndex()


def parse_mdb_meshes(raw: bytes, part_tag: str, fhair_id: int = 0) -> List[Dict[str, Any]]:
    """Parse SKIN and RIGD packets from a NWN2 .mdb file into Three.js-ready buffers."""
    if len(raw) < 12 or raw[:4] != b"NWN2":
        return []

    _sig, _maj, _minv, pcnt = struct.unpack_from("<4sHHI", raw, 0)
    meshes: List[Dict[str, Any]] = []

    for i in range(pcnt):
        ptype, poff = struct.unpack_from("<4sI", raw, 12 + i * 8)
        if ptype not in (b"SKIN", b"RIGD"):
            continue

        p = poff + 8
        name = raw[p : p + 32].split(b"\x00")[0].decode("latin1", errors="replace")
        low_name = name.lower()

        # Skip lower LOD duplicates
        if "_l01" in low_name or "_l02" in low_name or "_l03" in low_name:
            continue

        # Classify sub-part
        sub_part = part_tag
        if "eye" in low_name:
            sub_part = "eye"
        elif "fhair" in low_name or "beard" in low_name:
            sub_part = "fhair"
            if fhair_id <= 0:
                continue
            # If numbered fhair exists (e.g. fhair01, fhair02), match or show fhair01 as fallback
            m = re.search(r"fhair(\d+)", low_name)
            if m and int(m.group(1)) != fhair_id and int(m.group(1)) != 1:
                continue

        if ptype == b"SKIN":
            diff = raw[p + 64 : p + 96].split(b"\x00")[0].decode("latin1", errors="replace")
            tint = raw[p + 128 : p + 160].split(b"\x00")[0].decode("latin1", errors="replace")
            vc, fc = struct.unpack_from("<II", raw, p + 228)
            voff = p + 236
            vstride = 84
            uv_rel = 68  # 12 pos + 12 norm + 16 weights + 4 boneIdx + 12 tan + 12 binorm = 68
        else:  # RIGD
            diff = raw[p + 32 : p + 64].split(b"\x00")[0].decode("latin1", errors="replace")
            tint = raw[p + 96 : p + 128].split(b"\x00")[0].decode("latin1", errors="replace")
            vc, fc = struct.unpack_from("<II", raw, p + 196)
            voff = p + 204
            vstride = 60
            uv_rel = 48  # 12 pos + 12 norm + 12 tan + 12 binorm = 48

        if vc == 0 or fc == 0 or vc > 50000 or fc > 100000:
            continue

        foff = voff + vc * vstride
        if foff + fc * 6 > len(raw):
            continue

        positions: List[float] = []
        normals: List[float] = []
        uvs: List[float] = []

        for vi in range(vc):
            base = voff + vi * vstride
            x, y, z, nx, ny, nz = struct.unpack_from("<6f", raw, base)
            u, v = struct.unpack_from("<2f", raw, base + uv_rel)
            # Right-handed (det=+1) conversion: NWN2 (X-right, Y-fwd, Z-up) -> Three.js (-X, Z-up, Y-fwd)
            positions.extend((round(-x, 4), round(z, 4), round(y, 4)))
            normals.extend((round(-nx, 4), round(nz, 4), round(ny, 4)))
            # NWN2 .mdb uses negative V (0=top, -1=bottom); Three.js flipY=true expects 1=top, 0=bottom
            uvs.extend((round(u, 4), round(1.0 + v, 4)))

        indices = list(struct.unpack_from(f"<{fc * 3}H", raw, foff))

        meshes.append(
            {
                "name": name,
                "part": sub_part,
                "diffuse": diff,
                "tint": tint,
                "positions": positions,
                "normals": normals,
                "uvs": uvs,
                "indices": indices,
            }
        )

    return meshes


def get_character_3d_model(
    race: int,
    subrace: int,
    appearance: int,
    gender: int,
    head_id: int,
    hair_id: int,
    fhair_id: int,
    include_body: bool = True,
) -> Dict[str, Any]:
    ASSET_INDEX.ensure_indexed()
    if not ASSET_INDEX.data_dir:
        return {"available": False, "error": "NWN2 EE Data folder not found."}

    prefixes = ASSET_INDEX.candidate_prefixes(race, subrace, appearance, gender)
    all_meshes: List[Dict[str, Any]] = []
    loaded_files: List[str] = []

    # 1. Head (+ eyes + facial hair)
    head_stem = ASSET_INDEX.find_part_stem(prefixes, "head{num}", max(1, head_id))
    if not head_stem:
        head_stem = ASSET_INDEX.find_part_stem(prefixes, "head{num}", 1)
    if head_stem:
        raw = ASSET_INDEX.read_mdb(head_stem)
        if raw:
            all_meshes.extend(parse_mdb_meshes(raw, "head", fhair_id=fhair_id))
            loaded_files.append(f"{head_stem}.mdb")

    # 2. Hair
    if hair_id > 0:
        hair_stem = ASSET_INDEX.find_part_stem(prefixes, "hair{num}", hair_id)
        if hair_stem:
            raw = ASSET_INDEX.read_mdb(hair_stem)
            if raw:
                all_meshes.extend(parse_mdb_meshes(raw, "hair", fhair_id=0))
                loaded_files.append(f"{hair_stem}.mdb")

    # 3. Torso / Body (for natural bust/full-character framing)
    if include_body:
        body_stem = ASSET_INDEX.find_part_stem(prefixes, "cl_body{num}", 1)
        if not body_stem:
            body_stem = ASSET_INDEX.find_part_stem(prefixes, "nk_body{num}", 1)
        if body_stem:
            raw = ASSET_INDEX.read_mdb(body_stem)
            if raw:
                all_meshes.extend(parse_mdb_meshes(raw, "body", fhair_id=0))
                loaded_files.append(f"{body_stem}.mdb")

    return {
        "available": True,
        "loadedFiles": loaded_files,
        "meshes": all_meshes,
    }


def get_item_3d_model(
    item_class: str,
    model_type: int = 2,
    part1: int = 1,
    part2: int = 1,
    part3: int = 1,
) -> Dict[str, Any]:
    """Load real NWN2 EE 3D .mdb weapon/shield meshes (ModelPart1/2/3)."""
    ASSET_INDEX.ensure_indexed()
    if not ASSET_INDEX.data_dir or not item_class:
        return {"available": False, "meshes": [], "availA": [], "availB": [], "availC": []}

    ic = item_class.lower()
    avail_a = sorted({int(m.group(1)) for k in ASSET_INDEX.models if (m := re.match(rf"^{re.escape(ic)}(\d+)_a$", k))})
    avail_b = sorted({int(m.group(1)) for k in ASSET_INDEX.models if (m := re.match(rf"^{re.escape(ic)}(\d+)_b$", k))})
    avail_c = sorted({int(m.group(1)) for k in ASSET_INDEX.models if (m := re.match(rf"^{re.escape(ic)}(\d+)_c$", k))})
    avail_single = sorted({int(m.group(1)) for k in ASSET_INDEX.models if (m := re.match(rf"^{re.escape(ic)}(\d+)$", k))})

    stems: List[Tuple[str, str]] = []
    if int(model_type) == 2 and (avail_a or avail_b or avail_c):
        p1 = part1 if part1 in avail_a else (avail_a[0] if avail_a else 1)
        p2 = part2 if part2 in avail_b else (avail_b[0] if avail_b else 1)
        p3 = part3 if part3 in avail_c else (avail_c[0] if avail_c else 1)
        stems = [
            (f"{ic}{p1:02d}_a", "part1"),
            (f"{ic}{p2:02d}_b", "part2"),
            (f"{ic}{p3:02d}_c", "part3"),
        ]
    elif avail_single:
        p1 = part1 if part1 in avail_single else avail_single[0]
        stems = [(f"{ic}{p1:02d}", "part1")]

    all_meshes: List[Dict[str, Any]] = []
    loaded_files: List[str] = []
    for stem, tag in stems:
        raw = ASSET_INDEX.read_mdb(stem)
        if raw:
            all_meshes.extend(parse_mdb_meshes(raw, tag, fhair_id=0))
            loaded_files.append(f"{stem}.mdb")

    return {
        "available": len(all_meshes) > 0,
        "loadedFiles": loaded_files,
        "meshes": all_meshes,
        "availA": avail_a or avail_single,
        "availB": avail_b,
        "availC": avail_c,
    }


def get_creature_3d_model(
    appearance_id: int,
    model_stem: str = "",
    race: int = 6,
    subrace: int = 17,
    gender: int = 0,
    head_id: int = 1,
    hair_id: int = 1,
) -> Dict[str, Any]:
    """Load real NWN2 EE 3D .mdb meshes for either a playable humanoid OR a monster creature."""
    ASSET_INDEX.ensure_indexed()
    if not ASSET_INDEX.data_dir:
        return {"available": False, "meshes": [], "loadedFiles": []}

    # Playable humanoid appearances use our full Head + Eyes + Hair + Body loader
    if int(appearance_id) in APPEARANCE_PREFIX:
        return get_character_3d_model(
            race=race,
            subrace=subrace,
            appearance=appearance_id,
            gender=gender,
            head_id=head_id,
            hair_id=hair_id,
            fhair_id=0,
            include_body=True,
        )

    # Monster / NPC creatures: search for matching c_<model>* body & head .mdb files
    stem = (model_stem or "").strip().lower()
    if not stem:
        return {"available": False, "meshes": [], "loadedFiles": []}

    # Strip trailing digits/underscores to match c_<creature>_* parts
    base = stem.rstrip("_")
    candidates = [
        k for k in ASSET_INDEX.models
        if (k == base or k.startswith(base + "_") or k.startswith(base + "0"))
        and not any(bad in k for bad in ("_l01", "_l02", "_l03", "skel", "wing", "tail", "dead"))
    ]
    # Prefer body + head meshes (cap to 4 parts so dragons/golems stay snappy)
    body_hits = sorted([k for k in candidates if "body" in k or k == base])[:2]
    head_hits = sorted([k for k in candidates if "head" in k])[:1]
    chosen = body_hits + head_hits
    if not chosen:
        chosen = sorted(candidates)[:3]

    all_meshes: List[Dict[str, Any]] = []
    loaded_files: List[str] = []
    for k in chosen:
        raw = ASSET_INDEX.read_mdb(k)
        if raw:
            part_tag = "head" if "head" in k else "body"
            all_meshes.extend(parse_mdb_meshes(raw, part_tag, fhair_id=0))
            loaded_files.append(f"{k}.mdb")

    return {
        "available": len(all_meshes) > 0,
        "loadedFiles": loaded_files,
        "meshes": all_meshes,
    }


def _parse_hex(h: str) -> Tuple[float, float, float]:
    s = h.strip().lstrip("#")
    if len(s) != 6:
        return (1.0, 1.0, 1.0)
    return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)


@lru_cache(maxsize=96)
def render_tinted_texture_png(
    diffuse_stem: str,
    tint_stem: str = "",
    t1: str = "",
    t2: str = "",
    t3: str = "",
) -> Optional[bytes]:
    """Decode NWN2 .dds diffuse texture and apply optional 3-channel RGB _T.dds tint mask."""
    if Image is None or not diffuse_stem:
        return None
    raw_diff = ASSET_INDEX.read_dds(diffuse_stem)
    if not raw_diff:
        return None

    im = Image.open(io.BytesIO(raw_diff)).convert("RGBA")
    # Cap at 512x512 for crisp faces & hair while keeping tint blending snappy
    if im.width > 512 or im.height > 512:
        im = im.resize((512, 512), Image.Resampling.BILINEAR)

    if tint_stem and (t1 or t2 or t3):
        raw_tint = ASSET_INDEX.read_dds(tint_stem)
        if raw_tint:
            tim = Image.open(io.BytesIO(raw_tint)).convert("RGB")
            if tim.size != im.size:
                tim = tim.resize(im.size, Image.Resampling.BILINEAR)

            c1 = _parse_hex(t1) if t1 else (1.0, 1.0, 1.0)
            c2 = _parse_hex(t2) if t2 else (1.0, 1.0, 1.0)
            c3 = _parse_hex(t3) if t3 else (1.0, 1.0, 1.0)

            d_px = im.load()
            t_px = tim.load()
            w, h = im.size
            for y in range(h):
                for x in range(w):
                    dr, dg, db, da = d_px[x, y]
                    mr, mg, mb = t_px[x, y]
                    w1 = mr / 255.0
                    w2 = mg / 255.0
                    w3 = mb / 255.0
                    w0 = max(0.0, 1.0 - (w1 + w2 + w3))
                    tr = w0 + w1 * c1[0] + w2 * c2[0] + w3 * c3[0]
                    tg = w0 + w1 * c1[1] + w2 * c2[1] + w3 * c3[1]
                    tb = w0 + w1 * c1[2] + w2 * c2[2] + w3 * c3[2]
                    d_px[x, y] = (
                        min(255, int(dr * tr * 1.15)),
                        min(255, int(dg * tg * 1.15)),
                        min(255, int(db * tb * 1.15)),
                        da,
                    )

    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()
