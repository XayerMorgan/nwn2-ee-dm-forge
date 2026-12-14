"""
NWN2:EE Real Interior Area Shell Extractor for Procedural Module Studio.

Extracts clean, sanitized, 100% playable indoor NWN2:EE area shells (.ARE, .GIT, .GIC,
.TRN, .trx) directly from the user's locally installed NWN2:EE Modules/*.mod ERF archives:
- Tavern         -> {1001}sunkenflag  (1000_neverwinter_a1.mod)
- Armory/Watch   -> {1005}city watch  (1000_neverwinter_a1.mod)
- Library/Mage   -> {1007}sand        (1000_neverwinter_a1.mod)
- Shrine/Temple  -> {1018}church      (1000_neverwinter_a1.mod)
- House/Rest     -> {1004}par's house (1000_neverwinter_a1.mod)
- Throne/Keep    -> {1023}castlenever (1700_merchant_quarter.mod)
- Vault/Warehouse-> {1011}warehouse   (1900_slums.mod)
- Crypt/Dungeon  -> 1212_crypt        (1200_highcliff.mod)

All campaign scripts, triggers, encounters, creatures, and conversations are stripped
so zero campaign quests or spoilers leak into the generated procedural module, while all
authentic indoor walls, ceilings, floors, furniture, lights, and baked walkmeshes remain.
"""

from __future__ import annotations

import copy
import math
import struct
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from gff import (
    GFF_BYTE,
    GFF_CEXOLOC_STRING,
    GFF_CEXOS_STRING,
    GFF_CRESREF,
    GFF_INT,
    GFF_LIST,
    GffLocString,
    GffStruct,
    parse_gff,
)
from mdb_loader import ASSET_INDEX

# ERF Resource Type IDs for NWN2:EE areas
RES_ARE = 2012
RES_GIT = 2023
RES_GIC = 2046
RES_TRN = 3002
RES_TRX = 3035

# Archetype -> pool of verified NWN2:EE interior shells (mod_filename, area_resref, interior_label)
INTERIOR_SHELL_POOLS: Dict[str, List[Tuple[str, str, str]]] = {
    "tavern": [
        ("1000_neverwinter_a1.mod", "{1001}sunkenflag", "Timber Tavern Interior"),
    ],
    "armory": [
        ("1000_neverwinter_a1.mod", "{1005}city watch", "City Watch Armory & Barracks"),
        ("2100_crossroad_keep_a2.mod", "2111_ck_base", "Fortress Dungeon & Armory"),
        ("1200_highcliff.mod", "1215_bandit_hq", "Fortified Garrison Hold"),
    ],
    "prison": [
        ("2100_crossroad_keep_a2.mod", "2111_ck_base", "Fortress Dungeon Cells"),
        ("1000_neverwinter_a1.mod", "{1005}city watch", "Watch House & Cells"),
        ("1200_highcliff.mod", "1215_bandit_hq", "Bandit Holding Pens"),
    ],
    "library": [
        ("2100_crossroad_keep_a2.mod", "3101_mage_tower", "Mage Tower Archives"),
        ("1000_neverwinter_a1.mod", "{1007}sand", "Arcane Library & Study"),
        ("2000_neverwinter.mod", "2071aldanonbasement", "Hidden Arcane Vault"),
    ],
    "wizard_lab": [
        ("2100_crossroad_keep_a2.mod", "3101_mage_tower", "Wizard's Tower Sanctum"),
        ("2000_neverwinter.mod", "2071aldanonbasement", "Arcane Catacomb Lab"),
        ("1000_neverwinter_a1.mod", "{1007}sand", "Alchemical Study"),
    ],
    "shrine": [
        ("2000_neverwinter.mod", "2027lathander", "Grand Temple Nave"),
        ("2100_crossroad_keep_a2.mod", "3105_monastery", "Monastic Chapterhouse"),
        ("1000_neverwinter_a1.mod", "{1018}church", "Sacred Temple Interior"),
        ("2000_neverwinter.mod", "2060brycetomb", "Ancient Mausoleum Shrine"),
    ],
    "rest_sanctuary": [
        ("2100_crossroad_keep_a2.mod", "3105_monastery", "Monastic Sanctuary"),
        ("1000_neverwinter_a1.mod", "{1004}par's house", "Safe House Interior"),
        ("1200_highcliff.mod", "1203_willow_1", "Sheltered Keep Hall"),
    ],
    "house": [
        ("1000_neverwinter_a1.mod", "{1004}par's house", "Town House Interior"),
    ],
    "throne_room": [
        ("2100_crossroad_keep_a2.mod", "2110_ck_inter", "Fortress Great Hall"),
        ("1700_merchant_quarter.mod", "{1023}castlenever", "Keep & Throne Hall"),
    ],
    "boss_chamber": [
        ("2100_crossroad_keep_a2.mod", "2110_ck_inter", "Fortress Great Hall & Boss Sanctum"),
        ("1700_merchant_quarter.mod", "{1023}castlenever", "Grand Hall & Boss Chamber"),
        ("2000_neverwinter.mod", "2027lathander", "Profaned Grand Nave"),
        ("2100_crossroad_keep_a2.mod", "3101_mage_tower", "Arcane Spire Boss Sanctum"),
        ("1300_old_owl_well.mod", "1319_eyegougerl2", "Deep Cavern Boss Lair"),
    ],
    "treasure_vault": [
        ("2000_neverwinter.mod", "2038collector1", "Collector's Vault"),
        ("2000_neverwinter.mod", "2060brycetomb", "Sealed Mausoleum Vault"),
        ("1900_slums.mod", "{1011}warehouse", "Vaulted Warehouse"),
        ("2000_neverwinter.mod", "2071aldanonbasement", "Hidden Reliquary Cellar"),
    ],
    "combat_arena": [
        ("1300_old_owl_well.mod", "1319_eyegougerl2", "Deep Cavern Stronghold"),
        ("1600_githyanki_caves.mod", "1623_complex_in", "Underground Cult Complex"),
        ("1200_highcliff.mod", "1207_liz1_int", "Ancient Subterranean Ruins"),
        ("1200_highcliff.mod", "1215_bandit_hq", "Fortified Stronghold"),
        ("1200_highcliff.mod", "1203_willow_1", "Ruined Keep Hall"),
        ("1200_highcliff.mod", "1210_scrypt1", "Sunken Crypt Arena"),
    ],
    "trap_corridor": [
        ("1200_highcliff.mod", "1210_scrypt1", "Sunken Crypt Passage"),
        ("2000_neverwinter.mod", "2071aldanonbasement", "Trapped Cellar Corridor"),
        ("2100_crossroad_keep_a2.mod", "2111_ck_base", "Dungeon Basement Corridor"),
        ("1600_githyanki_caves.mod", "1623_complex_in", "Cult Labyrinth Passage"),
        ("1200_highcliff.mod", "1212_crypt", "Stone Crypt Corridor"),
    ],
    "entrance": [
        ("1200_highcliff.mod", "1212_crypt", "Dungeon Entrance Crypt"),
        ("1200_highcliff.mod", "1210_scrypt1", "Sunken Entry Hall"),
        ("2100_crossroad_keep_a2.mod", "2111_ck_base", "Underkeep Entryway"),
        ("2100_crossroad_keep_a2.mod", "3105_monastery", "Outer Chapterhouse"),
        ("1200_highcliff.mod", "1215_bandit_hq", "Outer Stronghold Gate"),
    ],
}

# Backwards-compatible single-entry alias
INTERIOR_SHELL_MAP: Dict[str, Tuple[str, str, str]] = {
    k: v[0] for k, v in INTERIOR_SHELL_POOLS.items()
}

# Massive multi-room contiguous NWN2:EE dungeon complexes (multi-wing, 6-19 doors, 65m-144m) for Single-Map Mode!
CONTIGUOUS_MEGA_DUNGEONS: List[Tuple[str, str, str]] = [
    ("2000_neverwinter.mod", "2060brycetomb", "Grand Mausoleum & Catacomb Complex (110m×100m)"),
    ("1200_highcliff.mod", "1212_crypt", "Ancient Stone Crypt Labyrinth (102m×104m)"),
    ("1600_githyanki_caves.mod", "1623_complex_in", "Subterranean Cult Stronghold (87m×112m)"),
    ("2100_crossroad_keep_a2.mod", "2110_ck_inter", "Fortress Great Hall & Wings (65m×47m)"),
]


def _extract_are_floorplan(are_root: GffStruct, entry_spot: Tuple[float, float], clean_doors: List[GffStruct], ares: str, label: str) -> Dict[str, Any]:
    """Extract the exact 1:1 NWN2:EE tile floorplan from .ARE TileList so Stage 03 renders
    the TRUE in-game Area Map (same rooms, corridors, wings, doors, and spawn point!)."""
    w = int(are_root.get("Width", 16) or 16)
    h = int(are_root.get("Height", 16) or 16)
    tiles = are_root.get("TileList") or []
    floor_tiles: List[List[int]] = []
    for t in tiles:
        if not isinstance(t, GffStruct):
            continue
        app = int(t.get("Appearance", 39) or 39)
        if app == 39:
            continue  # 39 = solid black void tile in NWN2 interior tilesets
        pos = t.get("Position")
        if isinstance(pos, GffStruct):
            c = int(round((float(pos.get("x", 4.5)) - 4.5) / 9.0))
            r = int(round((float(pos.get("y", 4.5)) - 4.5) / 9.0))
            if 0 <= c < w and 0 <= r < h:
                floor_tiles.append([c, r])
    door_pts: List[List[float]] = []
    for d in clean_doors:
        dx = round(float(d.get("X", 0.0)), 1)
        dy = round(float(d.get("Y", 0.0)), 1)
        door_pts.append([dx, dy])
    return {
        "shellResRef": ares,
        "shellLabel": label,
        "width": w,
        "height": h,
        "tileSize": 9.0,
        "floorTiles": floor_tiles,
        "entrySpot": [round(entry_spot[0], 1), round(entry_spot[1], 1)],
        "doors": door_pts,
        "safeRadiusMeters": 22.0,
    }


def extract_contiguous_dungeon_shell(seed_variant: int = 0) -> Optional[Dict[str, Any]]:
    """
    Extract ONE massive multi-room contiguous NWN2:EE interior dungeon complex
    rotated by `seed_variant` so the entire adventure plays seamlessly on ONE map
    with zero loading screens between rooms!
    """
    mods_dir = _nwn2_modules_dir()
    if not mods_dir:
        return None
    pool = list(CONTIGUOUS_MEGA_DUNGEONS)
    rot = abs(int(seed_variant)) % len(pool)
    pool = pool[rot:] + pool[:rot]

    chosen = None
    for cand in pool:
        if (mods_dir / cand[0]).is_file():
            chosen = cand
            break
    if chosen is None:
        return None

    mfn, ares, label = chosen
    raw_files = _read_erf_area_files(mods_dir / mfn, ares)
    if not raw_files:
        return None

    # Reuse extract_interior_shell's sanitization by temporarily calling a shared helper
    are = parse_gff(raw_files[RES_ARE])
    git = parse_gff(raw_files[RES_GIT])
    for sf in _AREA_SCRIPT_FIELDS:
        if sf in are.root.fields:
            are.root.set_value(sf, "", GFF_CRESREF)

    orig_wps = git.root.get("WaypointList") or []
    orig_crs = git.root.get("Creature List") or []
    orig_doors = git.root.get("Door List") or []
    orig_plcs = git.root.get("Placeable List") or []

    wp_coords = [(float(w.get("XPosition", 0.0)), float(w.get("YPosition", 0.0))) for w in orig_wps if isinstance(w, GffStruct)]
    cr_coords = [(float(c.get("XPosition", 0.0)), float(c.get("YPosition", 0.0))) for c in orig_crs if isinstance(c, GffStruct)]

    # Sanitize placeables & doors (strip campaign scripts, keep physical geometry)
    clean_plcs: List[GffStruct] = []
    for p in orig_plcs:
        if not isinstance(p, GffStruct):
            continue
        p_copy = copy.deepcopy(p)
        for sf in _OBJ_SCRIPT_FIELDS:
            if sf in p_copy.fields:
                p_copy.set_value(sf, "", GFF_CRESREF)
        if "TrapFlag" in p_copy.fields:
            p_copy.set_value("TrapFlag", 0, GFF_BYTE)
        clean_plcs.append(p_copy)

    # Build set of walkable floor tile coords (Appearance != 39) to detect void-facing perimeter doors!
    floor_tile_set = set()
    for t in (are.root.get("TileList") or []):
        if isinstance(t, GffStruct) and int(t.get("Appearance", 39) or 39) != 39:
            p = t.get("Position")
            if isinstance(p, GffStruct):
                floor_tile_set.add((
                    int(round((float(p.get("x", 4.5)) - 4.5) / 9.0)),
                    int(round((float(p.get("y", 4.5)) - 4.5) / 9.0)),
                ))

    clean_doors: List[GffStruct] = []
    perimeter_doors: List[GffStruct] = []
    sealed_perimeter_count = 0
    for d in orig_doors:
        if not isinstance(d, GffStruct):
            continue
        was_transition = bool(str(d.get("LinkedTo", "") or "").strip())
        dx, dy = float(d.get("X", 0.0)), float(d.get("Y", 0.0))
        tc, tr = int(dx // 9.0), int(dy // 9.0)
        fx, fy = dx % 9.0, dy % 9.0
        on_void_edge = (
            (fx < 1.2 and (tc - 1, tr) not in floor_tile_set)
            or (fx > 7.8 and (tc + 1, tr) not in floor_tile_set)
            or (fy < 1.2 and (tc, tr - 1) not in floor_tile_set)
            or (fy > 7.8 and (tc, tr + 1) not in floor_tile_set)
        )
        d_copy = copy.deepcopy(d)
        for sf in _OBJ_SCRIPT_FIELDS:
            if sf in d_copy.fields:
                d_copy.set_value(sf, "", GFF_CRESREF)
        d_copy.set_value("LinkedTo", "", GFF_CEXOS_STRING)
        d_copy.set_value("LinkedToFlags", 0, GFF_BYTE)
        d_copy.set_value("OpenState", 0, GFF_BYTE)  # Closed by default to block enemy sightlines on spawn!
        if "TrapFlag" in d_copy.fields:
            d_copy.set_value("TrapFlag", 0, GFF_BYTE)
        if was_transition or on_void_edge:
            # SEAL perimeter / void-facing exit doors so players can NEVER open a door into pitch-black void!
            d_copy.set_value("Locked", 1, GFF_BYTE)
            d_copy.set_value("KeyRequired", 1, GFF_BYTE)
            d_copy.set_value("Lockable", 0, GFF_BYTE)
            d_copy.set_value("Plot", 1, GFF_BYTE)
            d_copy.set_value("LocName", GffLocString(strref=-1, substrings=[(0, "Sealed Stone Passage")]), GFF_CEXOLOC_STRING)
            d_copy.set_value("Description", GffLocString(strref=-1, substrings=[(0, "Heavy iron bars and collapsed masonry seal this outer passage.")]), GFF_CEXOLOC_STRING)
            sealed_perimeter_count += 1
            perimeter_doors.append(d_copy)
        else:
            # Real internal room-to-room door inside the contiguous complex: unlocked & ready to explore!
            d_copy.set_value("Locked", 0, GFF_BYTE)
            d_copy.set_value("KeyRequired", 0, GFF_BYTE)
            d_copy.set_value("Plot", 0, GFF_BYTE)
        clean_doors.append(d_copy)

    git.root.set_value("Creature List", [], GFF_LIST)
    git.root.set_value("Encounter List", [], GFF_LIST)
    git.root.set_value("TriggerList", [], GFF_LIST)
    git.root.set_value("StoreList", [], GFF_LIST)
    git.root.set_value("WaypointList", [], GFF_LIST)
    git.root.set_value("Placeable List", clean_plcs, GFF_LIST)
    git.root.set_value("Door List", clean_doors, GFF_LIST)

    all_walkable = wp_coords + cr_coords
    # ALWAYS anchor player spawn at the TRUE outer dungeon entrance (never an internal middle-of-map door!)
    anchor_door = None
    if perimeter_doors:
        # Prefer a door tagged with entrance/ext/from, else the perimeter door with the highest Y or lowest Y (true outer gate)
        pref = [d for d in perimeter_doors if any(k in str(d.get("Tag", "")).lower() for k in ("entrance", "ext", "from", "int01", "to_"))]
        anchor_door = pref[0] if pref else perimeter_doors[0]
    elif clean_doors:
        anchor_door = clean_doors[0]

    if anchor_door is not None and all_walkable:
        d0x, d0y = float(anchor_door.get("X", 0.0)), float(anchor_door.get("Y", 0.0))
        # Pick the walkable spot right inside the outer entrance (prefer 2m-12m inside so party has room)
        near_front = sorted(
            all_walkable,
            key=lambda pt: (0 if 2.0 <= math.hypot(pt[0] - d0x, pt[1] - d0y) <= 12.0 else 1, math.hypot(pt[0] - d0x, pt[1] - d0y)),
        )
        entry_spot = (round(near_front[0][0], 2), round(near_front[0][1], 2))
    elif all_walkable:
        entry_spot = (round(all_walkable[0][0], 2), round(all_walkable[0][1], 2))
    else:
        entry_spot = (20.0, 20.0)

    # Sort all distinct walkable spots by distance from entry_spot (0m -> 110m+)
    distinct_spots: List[Tuple[float, float]] = []
    for pt in sorted(all_walkable, key=lambda p: math.hypot(p[0] - entry_spot[0], p[1] - entry_spot[1])):
        rx, ry = round(pt[0], 2), round(pt[1], 2)
        if all(math.hypot(rx - fx, ry - fy) >= 2.2 for fx, fy in distinct_spots):
            distinct_spots.append((rx, ry))
    if not distinct_spots:
        distinct_spots = [entry_spot]

    floorplan = _extract_are_floorplan(are.root, entry_spot, clean_doors, ares, label)
    return {
        "shellLabel": label,
        "shellResRef": ares,
        "are": are,
        "git": git,
        "gicBytes": raw_files.get(RES_GIC, b""),
        "trnBytes": raw_files.get(RES_TRN, b""),
        "trxBytes": raw_files.get(RES_TRX, b""),
        "doors": clean_doors,
        "entrySpot": entry_spot,
        "floorSpots": distinct_spots,
        "allWalkable": distinct_spots,
        "floorplan": floorplan,
    }


# Verified NWN2:EE City / Settlement Exterior Shells (real streets, buildings, plazas & walkmeshes!)
CITY_EXTERIOR_SHELLS: List[Tuple[str, str, str]] = [
    ("1000_neverwinter_a1.mod", "{1000}the dockso", "Neverwinter Docks City District (24×16)"),
    ("1100_west_harbor.mod", "1100_west_harbor", "West Harbor Settlement & Village (16×12)"),
    ("1200_highcliff.mod", "1209_fort_locke", "Fort Locke Garrison & Outpost (20×16)"),
    ("1200_highcliff.mod", "1218_hc_castle_e", "Highcliff Keep & Town Courtyard (16×16)"),
]

# Verified NWN2:EE Outdoor Wilderness Shells (real roads, forests, camps, ruins & frontier!)
OUTDOOR_WILDERNESS_SHELLS: List[Tuple[str, str, str]] = [
    ("1200_highcliff.mod", "1214_bandit_camp", "Woodland Bandit Camp & Trails (16×20)"),
    ("1200_highcliff.mod", "1223_glade", "Ancient Forest Glade & Streams (16×16)"),
    ("1200_highcliff.mod", "1213_toll_road", "Highroad Forest Ambush Pass (8×12)"),
    ("1200_highcliff.mod", "1211_graveyard", "Haunted Crypt Graveyard (12×8)"),
    ("1300_old_owl_well.mod", "1302_oldowlwell", "Old Owl Well Frontier Ruins (12×12)"),
    ("1100_west_harbor.mod", "1120_harbor_ruin", "Sunken Swamp Ruins & Causeway (16×16)"),
]


def extract_exterior_world_shell(kind: str = "outdoor", seed_variant: int = 0) -> Optional[Dict[str, Any]]:
    """Extract a sanitized, 100% playable real NWN2:EE City or Outdoor Wilderness area shell
    with verified terrain height sampling, sealed outer gates, and 1:1 world floorplan."""
    mods_dir = _nwn2_modules_dir()
    if not mods_dir:
        return None
    pool = list(CITY_EXTERIOR_SHELLS if str(kind).lower() == "city" else OUTDOOR_WILDERNESS_SHELLS)
    rot = abs(int(seed_variant)) % len(pool)
    pool = pool[rot:] + pool[:rot]

    chosen = next((c for c in pool if (mods_dir / c[0]).is_file()), None)
    if not chosen:
        return None
    mfn, ares, label = chosen
    raw_files = _read_erf_area_files(mods_dir / mfn, ares)
    if not raw_files:
        return None

    are = parse_gff(raw_files[RES_ARE])
    git = parse_gff(raw_files[RES_GIT])
    for sf in _AREA_SCRIPT_FIELDS:
        if sf in are.root.fields:
            are.root.set_value(sf, "", GFF_CRESREF)

    orig_wps = git.root.get("WaypointList") or []
    orig_crs = git.root.get("Creature List") or []
    orig_doors = git.root.get("Door List") or []
    orig_plcs = git.root.get("Placeable List") or []

    wp_coords = [(float(w.get("XPosition", 0.0)), float(w.get("YPosition", 0.0))) for w in orig_wps if isinstance(w, GffStruct)]
    cr_coords = [(float(c.get("XPosition", 0.0)), float(c.get("YPosition", 0.0))) for c in orig_crs if isinstance(c, GffStruct)]

    clean_plcs: List[GffStruct] = []
    for p in orig_plcs:
        if not isinstance(p, GffStruct):
            continue
        p_copy = copy.deepcopy(p)
        for sf in _OBJ_SCRIPT_FIELDS:
            if sf in p_copy.fields:
                p_copy.set_value(sf, "", GFF_CRESREF)
        if "TrapFlag" in p_copy.fields:
            p_copy.set_value("TrapFlag", 0, GFF_BYTE)
        clean_plcs.append(p_copy)

    clean_doors: List[GffStruct] = []
    for d in orig_doors:
        if not isinstance(d, GffStruct):
            continue
        d_copy = copy.deepcopy(d)
        for sf in _OBJ_SCRIPT_FIELDS:
            if sf in d_copy.fields:
                d_copy.set_value(sf, "", GFF_CRESREF)
        d_copy.set_value("LinkedTo", "", GFF_CEXOS_STRING)
        d_copy.set_value("LinkedToFlags", 0, GFF_BYTE)
        d_copy.set_value("OpenState", 0, GFF_BYTE)
        d_copy.set_value("Locked", 1, GFF_BYTE)
        d_copy.set_value("KeyRequired", 1, GFF_BYTE)
        d_copy.set_value("Plot", 1, GFF_BYTE)
        clean_doors.append(d_copy)

    git.root.set_value("Creature List", [], GFF_LIST)
    git.root.set_value("Encounter List", [], GFF_LIST)
    git.root.set_value("TriggerList", [], GFF_LIST)
    git.root.set_value("StoreList", [], GFF_LIST)
    git.root.set_value("WaypointList", [], GFF_LIST)
    git.root.set_value("Placeable List", clean_plcs, GFF_LIST)
    git.root.set_value("Door List", clean_doors, GFF_LIST)

    all_walkable = wp_coords + cr_coords
    if all_walkable:
        # Start near the edge of the exterior map (lowest Y or X) for natural road/gate entry!
        edge_sorted = sorted(all_walkable, key=lambda pt: pt[1] + pt[0] * 0.25)
        entry_spot = (round(edge_sorted[0][0], 2), round(edge_sorted[0][1], 2))
    else:
        entry_spot = (40.0, 40.0)

    distinct_spots: List[Tuple[float, float]] = []
    for pt in sorted(all_walkable, key=lambda p: math.hypot(p[0] - entry_spot[0], p[1] - entry_spot[1])):
        rx, ry = round(pt[0], 2), round(pt[1], 2)
        if all(math.hypot(rx - fx, ry - fy) >= 3.0 for fx, fy in distinct_spots):
            distinct_spots.append((rx, ry))
    if not distinct_spots:
        distinct_spots = [entry_spot]

    w = int(are.root.get("Width", 16) or 16)
    h = int(are.root.get("Height", 16) or 16)
    # Obsidian NWN2 exterior areas have an 8-tile (80.0m) non-walkable scenic perimeter border!
    # Playable terrain spans [80.0 .. 80.0 + w*10.0] in X and [80.0 .. 80.0 + h*10.0] in Y.
    origin_x = 80.0
    origin_y = 80.0
    floor_tiles = [[c, r] for r in range(h) for c in range(w)]
    structures = [
        [round(float(p.get("X", 0.0)), 1), round(float(p.get("Y", 0.0)), 1)]
        for p in clean_plcs[:140]
        if float(p.get("X", 0.0)) >= origin_x - 2.0 and float(p.get("Y", 0.0)) >= origin_y - 2.0
    ]
    floorplan = {
        "shellResRef": ares,
        "shellLabel": label,
        "biome": str(kind).lower(),
        "width": w,
        "height": h,
        "tileSize": 10.0,
        "originX": origin_x,
        "originY": origin_y,
        "floorTiles": floor_tiles,
        "trailPoints": [[round(px, 1), round(py, 1)] for px, py in distinct_spots[:90]],
        "structures": structures,
        "entrySpot": [round(entry_spot[0], 1), round(entry_spot[1], 1)],
        "doors": [[round(float(d.get("X", 0.0)), 1), round(float(d.get("Y", 0.0)), 1)] for d in clean_doors[:32]],
        "safeRadiusMeters": 22.0,
    }
    return {
        "shellLabel": label,
        "shellResRef": ares,
        "biome": str(kind).lower(),
        "are": are,
        "git": git,
        "gicBytes": raw_files.get(RES_GIC, b""),
        "trnBytes": raw_files.get(RES_TRN, b""),
        "trxBytes": raw_files.get(RES_TRX, b""),
        "doors": clean_doors,
        "entrySpot": entry_spot,
        "floorSpots": distinct_spots,
        "allWalkable": distinct_spots,
        "floorplan": floorplan,
    }


def get_world_shell_blueprint(kind: str = "dungeon", seed_variant: int = 0) -> Optional[Dict[str, Any]]:
    """Unified 1:1 floorplan blueprint fetcher for Dungeon, City, OR Outdoor Wilderness!"""
    k = str(kind or "dungeon").lower()
    if k in ("city", "outdoor", "wilderness"):
        sh = extract_exterior_world_shell("city" if k == "city" else "outdoor", seed_variant=seed_variant)
    else:
        sh = extract_contiguous_dungeon_shell(seed_variant=seed_variant)
    if not sh:
        return None
    fp = dict(sh["floorplan"])
    fp["walkableSpots"] = [[round(p[0], 1), round(p[1], 1)] for p in sh["floorSpots"]]
    return fp


def get_contiguous_dungeon_blueprint(seed_variant: int = 0) -> Optional[Dict[str, Any]]:
    """Lightweight metadata + exact 1:1 floorplan + walkable spots for Stage 03 planning."""
    sh = extract_contiguous_dungeon_shell(seed_variant=seed_variant)
    if not sh:
        return None
    fp = dict(sh["floorplan"])
    fp["walkableSpots"] = [[round(p[0], 1), round(p[1], 1)] for p in sh["floorSpots"]]
    return fp

# Script fields stripped from campaign ARE / Placeables / Doors so no campaign scripts fire
_AREA_SCRIPT_FIELDS = ("OnEnter", "OnExit", "OnHeartbeat", "OnUserDefined")
_OBJ_SCRIPT_FIELDS = (
    "OnClick", "OnClosed", "OnDamaged", "OnDeath", "OnDialog", "OnDisarm",
    "OnFailToOpen", "OnHeartbeat", "OnInvDisturbed", "OnLock", "OnMeleeAttacked",
    "OnOpen", "OnSpellCastAt", "OnTrapTriggered", "OnUnlock", "OnUsed",
    "OnUserDefined", "Conversation",
)


def _nwn2_modules_dir() -> Optional[Path]:
    if ASSET_INDEX.data_dir:
        cand = ASSET_INDEX.data_dir.parent / "Modules"
        if cand.is_dir():
            return cand
    fallback = Path(r"C:\Program Files (x86)\Steam\steamapps\common\NWN2 Enhanced Edition\Modules")
    return fallback if fallback.is_dir() else None


def _read_erf_area_files(mod_path: Path, area_resref: str) -> Optional[Dict[int, bytes]]:
    """Read ARE, GIT, GIC, TRN, TRX bytes for `area_resref` from an NWN2 MOD V1.1 ERF file."""
    target = area_resref.lower()
    want = {RES_ARE, RES_GIT, RES_GIC, RES_TRN, RES_TRX}
    found: Dict[int, bytes] = {}
    with mod_path.open("rb") as f:
        hdr = f.read(40)
        if len(hdr) < 32:
            return None
        ft, fv, _lc, _ls, entry_cnt, _ol, off_key, off_res = struct.unpack("<4s4sIIIIII", hdr[:32])
        key_size = 40 if fv == b"V1.1" else 24
        name_len = 32 if fv == b"V1.1" else 16
        f.seek(off_key)
        keys = [struct.unpack(f"<{name_len}sIH2x", f.read(key_size)) for _ in range(entry_cnt)]
        f.seek(off_res)
        ress = [struct.unpack("<II", f.read(8)) for _ in range(entry_cnt)]
        for (nb, _rid, rt), (roff, rsz) in zip(keys, ress):
            if rt not in want:
                continue
            rn = nb.split(b"\x00", 1)[0].decode("ascii", "ignore").lower()
            if rn == target:
                f.seek(roff)
                found[rt] = f.read(rsz)
    if RES_ARE in found and RES_GIT in found and RES_TRN in found:
        return found
    return None


def extract_interior_shell(
    archetype: str,
    seed_variant: int = 0,
    exclude_resrefs: Optional[set] = None,
) -> Optional[Dict[str, Any]]:
    """
    Extract and sanitize a real NWN2:EE interior area shell matching `archetype`.
    Uses `seed_variant` + `exclude_resrefs` so every room gets a varied, non-repetitive
    real NWN2:EE interior layout across runs and chambers!
    """
    mods_dir = _nwn2_modules_dir()
    if not mods_dir:
        return None

    pool = list(INTERIOR_SHELL_POOLS.get(archetype.lower(), INTERIOR_SHELL_POOLS["combat_arena"]))
    excl = exclude_resrefs or set()
    # Rotate pool deterministically by seed_variant so every fresh seed picks a new architecture!
    if len(pool) > 1:
        rot = abs(int(seed_variant)) % len(pool)
        pool = pool[rot:] + pool[:rot]

    # Prefer a shell not yet used in this dungeon
    chosen = None
    for cand in pool:
        if cand[1].lower() not in excl and (mods_dir / cand[0]).is_file():
            chosen = cand
            break
    if chosen is None:
        for cand in pool:
            if (mods_dir / cand[0]).is_file():
                chosen = cand
                break
    if chosen is None:
        return None

    mfn, ares, label = chosen
    mod_path = mods_dir / mfn
    raw_files = _read_erf_area_files(mod_path, ares)
    if not raw_files:
        return None

    are = parse_gff(raw_files[RES_ARE])
    git = parse_gff(raw_files[RES_GIT])

    # Strip campaign scripts from ARE
    for sf in _AREA_SCRIPT_FIELDS:
        if sf in are.root.fields:
            are.root.set_value(sf, "", GFF_CRESREF)

    # Gather verified walkable floor coordinates BEFORE clearing campaign waypoints & creatures
    orig_wps = git.root.get("WaypointList") or []
    orig_crs = git.root.get("Creature List") or []
    orig_doors = git.root.get("Door List") or []

    wp_coords: List[Tuple[float, float]] = [
        (float(w.get("XPosition", 0.0)), float(w.get("YPosition", 0.0)))
        for w in orig_wps
        if isinstance(w, GffStruct)
    ]
    cr_coords: List[Tuple[float, float]] = [
        (float(c.get("XPosition", 0.0)), float(c.get("YPosition", 0.0)))
        for c in orig_crs
        if isinstance(c, GffStruct)
    ]

    # Sort doors so the real campaign exit/front door(s) (originally LinkedTo != "") come FIRST!
    linked_doors = [d for d in orig_doors if isinstance(d, GffStruct) and str(d.get("LinkedTo", "")).strip()]
    other_doors = [d for d in orig_doors if isinstance(d, GffStruct) and not str(d.get("LinkedTo", "")).strip()]
    ordered_doors = linked_doors + other_doors
    perimeter_door_count = len(linked_doors)

    # Sanitize every door so zero campaign scripts, locks, or old links remain
    for d_idx, d in enumerate(ordered_doors):
        for sf in _OBJ_SCRIPT_FIELDS:
            if sf in d.fields:
                d.set_value(sf, "", GFF_CRESREF)
        d.set_value("LinkedTo", "", GFF_CEXOS_STRING)
        d.set_value("LinkedToFlags", 0, GFF_BYTE)
        d.set_value("OpenState", 0, GFF_BYTE)
        d.set_value("TrapFlag", 0, GFF_BYTE)
        if d_idx < perimeter_door_count:
            # Seal perimeter exit doors by default; exporter unlocks & wires them when connected to a real room!
            d.set_value("Locked", 1, GFF_BYTE)
            d.set_value("KeyRequired", 1, GFF_BYTE)
            d.set_value("Lockable", 0, GFF_BYTE)
            d.set_value("Plot", 1, GFF_BYTE)
            d.set_value("LocName", GffLocString(strref=-1, substrings=[(0, "Sealed Stone Passage")]), GFF_CEXOLOC_STRING)
        else:
            d.set_value("Locked", 0, GFF_BYTE)
            d.set_value("KeyRequired", 0, GFF_BYTE)
            d.set_value("Lockable", 0, GFF_BYTE)

    # Sanitize static indoor furniture/decor placeables (keep visuals, strip campaign scripts!)
    sanitized_plcs: List[GffStruct] = []
    for p in (git.root.get("Placeable List") or []):
        if not isinstance(p, GffStruct):
            continue
        for sf in _OBJ_SCRIPT_FIELDS:
            if sf in p.fields:
                p.set_value(sf, "", GFF_CRESREF)
        p.set_value("TrapFlag", 0, GFF_BYTE)
        p.set_value("Plot", 1, GFF_BYTE)
        sanitized_plcs.append(p)
    git.root.set_value("Placeable List", sanitized_plcs, GFF_LIST)

    # Clear all campaign creatures, triggers, encounters, stores
    for clear_key in ("Creature List", "Encounter List", "TriggerList", "StoreList", "WaypointList"):
        if clear_key in git.root.fields:
            git.root.set_value(clear_key, [], GFF_LIST)

    # Determine verified walkable entry spot right inside the primary front door
    all_walkable = wp_coords + cr_coords
    if ordered_doors and all_walkable:
        d0x, d0y = float(ordered_doors[0].get("X", 0.0)), float(ordered_doors[0].get("Y", 0.0))
        # Pick the walkable waypoint closest to the front door (between 1.5m and 12m away if possible)
        near_front = sorted(
            all_walkable,
            key=lambda pt: (0 if 1.5 <= math.hypot(pt[0] - d0x, pt[1] - d0y) <= 12.0 else 1, math.hypot(pt[0] - d0x, pt[1] - d0y)),
        )
        entry_spot = (round(near_front[0][0], 2), round(near_front[0][1], 2))
    elif all_walkable:
        entry_spot = (round(all_walkable[0][0], 2), round(all_walkable[0][1], 2))
    else:
        entry_spot = (20.0, 20.0)

    # Collect distinct interior floor spots (prefer creature spots first, at least 3.5m from entry_spot)
    floor_spots: List[Tuple[float, float]] = []
    for pt in cr_coords + wp_coords:
        rx, ry = round(pt[0], 2), round(pt[1], 2)
        if math.hypot(rx - entry_spot[0], ry - entry_spot[1]) < 3.0:
            continue
        if all(math.hypot(rx - fx, ry - fy) >= 2.5 for fx, fy in floor_spots):
            floor_spots.append((rx, ry))
    if not floor_spots:
        floor_spots.append((round(entry_spot[0] + 2.5, 2), round(entry_spot[1] + 2.5, 2)))

    return {
        "shellLabel": label,
        "shellResRef": ares,
        "are": are,
        "git": git,
        "gicBytes": raw_files.get(RES_GIC, b""),
        "trnBytes": raw_files.get(RES_TRN, b""),
        "trxBytes": raw_files.get(RES_TRX, b""),
        "doors": ordered_doors,
        "entrySpot": entry_spot,
        "floorSpots": floor_spots,
        "allWalkable": all_walkable,
    }


def build_trn_height_sampler(trn_bytes: bytes, fallback_z: float = 0.0):
    """
    Parse NWN2 .TRN TRRN megatile vertices (625 verts/tile at offset 408, stride 44)
    and return a fast nearest-vertex `sample_z(x, y)` height sampler for flush placement.
    """
    grid: Dict[Tuple[int, int], float] = {}
    try:
        pkt_cnt = struct.unpack_from("<I", trn_bytes, 8)[0]
        for i in range(pkt_cnt):
            pt, off = struct.unpack_from("<4sI", trn_bytes, 12 + i * 8)
            if pt == b"TRRN":
                nv = struct.unpack_from("<I", trn_bytes, off + 400)[0]
                if nv == 625:
                    base = off + 408
                    for vi in range(0, 625, 2):
                        vx, vy, vz = struct.unpack_from("<3f", trn_bytes, base + vi * 44)
                        key = (int(round(vx / 2.0)), int(round(vy / 2.0)))
                        grid[key] = vz
    except Exception:
        pass

    def sample_z(x: float, y: float) -> float:
        if not grid:
            return fallback_z
        gx, gy = int(round(x / 2.0)), int(round(y / 2.0))
        if (gx, gy) in grid:
            return round(grid[(gx, gy)], 3)
        for rad in (1, 2, 3, 5):
            for dx in range(-rad, rad + 1):
                for dy in range(-rad, rad + 1):
                    v = grid.get((gx + dx, gy + dy))
                    if v is not None:
                        return round(v, 3)
        return fallback_z

    return sample_z


STORE_TEMPLATE_MAP: Dict[str, Tuple[str, str]] = {
    "sundries": ("templates/g_it_st_sundmed.UTM", "Tavern & General Goods"),
    "alchemy": ("templates/g_it_st_alchmed.UTM", "Potions & Elixirs"),
    "weapons": ("templates/g_it_st_weapmed.UTM", "Weaponsmith"),
    "armor": ("templates/g_it_st_armmed.UTM", "Armorer"),
    "magic": ("templates/g_it_st_magicmed.UTM", "Arcane Goods"),
    "scrolls": ("templates/g_it_st_scrlmed.UTM", "Scrolls & Tomes"),
}


def load_utm_store_struct(store_type: str, tag: str, store_name: str, x: float, y: float, z: float = 0.0) -> Optional[GffStruct]:
    """Clone a real pre-stocked NWN2:EE .UTM store blueprint from Data/templates.zip for a Vendor NPC."""
    import zipfile
    from gff import GFF_FLOAT
    if not ASSET_INDEX.data_dir:
        return None
    zp = ASSET_INDEX.data_dir / "templates.zip"
    if not zp.is_file():
        return None
    entry, _lbl = STORE_TEMPLATE_MAP.get(store_type.lower(), STORE_TEMPLATE_MAP["sundries"])
    try:
        with zipfile.ZipFile(zp, "r") as zf:
            if entry not in zf.namelist():
                return None
            st = parse_gff(zf.read(entry)).root
        st.struct_id = 11  # StoreList struct_id in NWN2 .GIT
        st.set_value("Tag", tag[:32], GFF_CEXOS_STRING)
        st.set_value("LocName", GffLocString(strref=-1, substrings=[(0, store_name[:48])]), GFF_CEXOLOC_STRING)
        st.set_value("XPosition", float(x), GFF_FLOAT)
        st.set_value("YPosition", float(y), GFF_FLOAT)
        st.set_value("ZPosition", float(z), GFF_FLOAT)
        st.set_value("XOrientation", 0.0, GFF_FLOAT)
        st.set_value("YOrientation", 1.0, GFF_FLOAT)
        return st
    except Exception:
        return None


def extract_flat_exterior_shell() -> Optional[Dict[str, Any]]:
    """
    Extract a temperate Sword Coast, obstacle-free, level exterior terrain shell
    (1200_highcliff.mod :: 1202_willow_ext centered at (110, 190) — 0 baked placeables in
    the 64x64 town square, temperate grass & trees, no palm trees!) with an exact TRRN
    ground-height sampler so every building, porch, and door sits 100% flush with the terrain.
    """
    mods_dir = _nwn2_modules_dir()
    if not mods_dir:
        return None
    for mfn, ares, cx, cy, base_z in (
        ("1200_highcliff.mod", "1202_willow_ext", 110.0, 190.0, -1.8),
        ("g_x2.mod", "g56_random_road_01", 120.0, 120.0, -0.7),
    ):
        mp = mods_dir / mfn
        if not mp.is_file():
            continue
        raw_files = _read_erf_area_files(mp, ares)
        if not raw_files:
            continue
        are = parse_gff(raw_files[RES_ARE])
        git = parse_gff(raw_files[RES_GIT])
        for sf in _AREA_SCRIPT_FIELDS:
            if sf in are.root.fields:
                are.root.set_value(sf, "", GFF_CRESREF)
        # Clear campaign objects; keep only outer horizon trees (> 46m from town square center)
        for clear_key in ("Creature List", "Encounter List", "TriggerList", "StoreList", "WaypointList", "Placeable List", "Door List"):
            if clear_key in git.root.fields:
                git.root.set_value(clear_key, [], GFF_LIST)
        if "TreeList" in git.root.fields:
            outer_trees = [
                t for t in (git.root.get("TreeList") or [])
                if isinstance(t, GffStruct)
                and math.hypot(float(t.get("X", 0.0)) - cx, float(t.get("Y", 0.0)) - cy) > 46.0
            ]
            git.root.set_value("TreeList", outer_trees, GFF_LIST)
        trn_bytes = raw_files.get(RES_TRN, b"")
        return {
            "shellLabel": f"Temperate Level Square ({ares})",
            "are": are,
            "git": git,
            "gicBytes": raw_files.get(RES_GIC, b""),
            "trnBytes": trn_bytes,
            "trxBytes": raw_files.get(RES_TRX, b""),
            "cx": cx,
            "cy": cy,
            "baseZ": base_z,
            "sampleZ": build_trn_height_sampler(trn_bytes, fallback_z=base_z),
        }
    return None


def rich_transition_copy(
    is_entering_interior: bool,
    target_name: str,
    target_archetype: str,
    edge_type: str,
) -> Tuple[str, str]:
    """Generate evocative, color-rich door labels & examine descriptions for NWN2:EE transitions."""
    arch = target_archetype.lower()
    if edge_type == "secret":
        return (
            f"Hidden Passage - {target_name}",
            f"Scuffed stonework and a faint draft betray a concealed threshold leading toward {target_name}.",
        )
    if edge_type == "stairs":
        return (
            f"Stone Stairway - {target_name}",
            f"Worn steps descend into shadowed air, carrying distant echoes from {target_name}.",
        )
    if not is_entering_interior:
        return (
            f"Step Outside - {target_name}",
            f"Open air and street clamor drift past the threshold. Stepping through returns you to {target_name}.",
        )
    flavors = {
        "tavern": (
            f"Enter Tavern - {target_name}",
            f"Warm hearthlight, spilled ale, and low tavern chatter spill through the heavy oak door of {target_name}.",
        ),
        "armory": (
            f"Enter Armory - {target_name}",
            f"The scent of oiled steel and forge-smoke lingers around the iron-banded entrance to {target_name}.",
        ),
        "library": (
            f"Enter Arcane Study - {target_name}",
            f"Faint candlewax, aged parchment, and a hum of arcane wards greet you at the door to {target_name}.",
        ),
        "wizard_lab": (
            f"Enter Sanctum - {target_name}",
            f"Crackling reagents and arcane runes frame the heavy threshold of {target_name}.",
        ),
        "shrine": (
            f"Enter Temple - {target_name}",
            f"Incense and quiet solemnity drift from within the hallowed doors of {target_name}.",
        ),
        "rest_sanctuary": (
            f"Enter House - {target_name}",
            f"A weathered timber door opens into the sheltered interior of {target_name}.",
        ),
        "throne_room": (
            f"Enter Great Hall - {target_name}",
            f"Tall banners and iron-studded double doors guard the grand hall of {target_name}.",
        ),
        "treasure_vault": (
            f"Enter Warehouse - {target_name}",
            f"Heavy cargo doors and scarred timber frames mark the entrance to {target_name}.",
        ),
    }
    return flavors.get(
        arch,
        (
            f"Enter - {target_name}",
            f"A sturdy doorway leads directly inside {target_name}.",
        ),
    )
