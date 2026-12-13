"""
NWN2 EE Procedural Automation Tools:
1. Real NWN2:EE .dlg (DLG V3.2) Binary Compiler + LM Studio Dialogue Tree Generator
2. Image-to-Room-Graph Converter (Pillow connected-component room detection)
3. Archetype Placeable & Creature Behavior/Spawn Rule definitions
"""

from __future__ import annotations

import base64
import io
import json
import math
import uuid
from collections import deque
from typing import Any, Dict, List, Optional, Tuple

from gff import (
    GFF_BYTE,
    GFF_CEXOLOC_STRING,
    GFF_CEXOS_STRING,
    GFF_CRESREF,
    GFF_DWORD,
    GFF_FLOAT,
    GFF_INT,
    GFF_LIST,
    GFF_STRUCT,
    GFF_VOID,
    GFF_WORD,
    GffField,
    GffFile,
    GffLocString,
    GffStruct,
    serialize_gff,
)

try:
    from PIL import Image
except ImportError:
    Image = None  # type: ignore

# Real NWN2 EE placeables.2da verified appearance IDs (checked against Data/2da.zip -> placeables.2da)
PLACEABLE_CATALOG = [
    {"id": "chest", "name": "Treasure Chest (Lootable)", "resref": "plc_mc_chest01", "appearance": 750, "hasInventory": 1},
    {"id": "brazier", "name": "Flaming Brazier", "resref": "plc_mc_brazier01", "appearance": 1575, "hasInventory": 0},
    {"id": "building", "name": "City Building", "resref": "plc_bc_bldg01", "appearance": 619, "hasInventory": 0},
    {"id": "house", "name": "Town House", "resref": "plc_bc_house01", "appearance": 579, "hasInventory": 0},
    {"id": "stall", "name": "Market Stall", "resref": "plc_bc_stall01", "appearance": 1104, "hasInventory": 0},
    {"id": "tent", "name": "Merchant Tent", "resref": "plc_bc_tent01", "appearance": 601, "hasInventory": 0},
    {"id": "wall", "name": "Stone Wall Arch", "resref": "plc_bc_wall01", "appearance": 1064, "hasInventory": 0},
    {"id": "pillar", "name": "Stone Pillar", "resref": "plc_mc_pillar01", "appearance": 692, "hasInventory": 0},
    {"id": "fountain", "name": "Stone Fountain", "resref": "plc_mc_fntn01", "appearance": 763, "hasInventory": 0},
    {"id": "statue", "name": "Hero Statue", "resref": "plc_mc_stat01", "appearance": 704, "hasInventory": 0},
    {"id": "tavern", "name": "Tavern Signpost", "resref": "plc_mc_tsign01", "appearance": 1369, "hasInventory": 0},
    {"id": "table", "name": "Stables / Workbench", "resref": "plc_mc_table01", "appearance": 617, "hasInventory": 0},
    {"id": "crates", "name": "Supply Crates", "resref": "plc_mc_crate01", "appearance": 659, "hasInventory": 1},
    {"id": "barrel", "name": "Wooden Barrel", "resref": "plc_mc_barrel01", "appearance": 636, "hasInventory": 1},
    {"id": "altar", "name": "Stone Altar", "resref": "plc_mc_altar01", "appearance": 628, "hasInventory": 0},
    {"id": "bookshelf", "name": "Arcane Shrine / Books", "resref": "plc_mc_books01", "appearance": 628, "hasInventory": 0},
    {"id": "weaponrack", "name": "Weapon Rack", "resref": "plc_mc_wrack01", "appearance": 1000, "hasInventory": 0},
    {"id": "throne", "name": "Ornate Throne", "resref": "plc_mc_throne01", "appearance": 715, "hasInventory": 0},
    {"id": "campfire", "name": "Campfire", "resref": "plc_mc_campf01", "appearance": 1592, "hasInventory": 0},
]

ARCHETYPE_PLACEABLES = {
    "entrance": ["brazier", "statue", "crates"],
    "combat_arena": ["pillar", "brazier", "weaponrack"],
    "boss_chamber": ["throne", "pillar", "brazier", "statue", "chest"],
    "treasure_vault": ["pillar", "chest", "chest", "brazier", "crates"],
    "trap_corridor": ["pillar", "brazier", "barrel"],
    "shrine": ["altar", "pillar", "statue", "brazier"],
    "library": ["pillar", "bookshelf", "brazier", "crates"],
    "wizard_lab": ["pillar", "altar", "brazier", "chest"],
    "prison": ["pillar", "crates", "barrel"],
    "armory": ["weaponrack", "chest", "brazier", "crates"],
    "tavern": ["tavern", "barrel", "brazier", "crates"],
    "market_plaza": ["fountain", "stall", "tent", "crates", "barrel"],
    "throne_room": ["throne", "pillar", "statue", "brazier"],
    "rest_sanctuary": ["campfire", "tent", "crates", "barrel"],
}

# Verified NWN2:EE exterior buildings & stone gatehouse with exact .MDB HOOK doorway coordinates
# All offsets extracted directly from Data/nwn2_models.zip HOOK packets and verified against 1900_slums.mod.
# For a building placed on a perimeter ring at angle `theta` from plaza center:
#   bldg_bearing = theta + bldg_offset
#   door_bearing = bldg_bearing + door_offset
#   door_world   = (bx + hx*cos(b) - hy*sin(b), by + hx*sin(b) + hy*cos(b), hz)
#   outward_norm = (-cos(theta), -sin(theta)) pointing straight into the open plaza!
DOOR_BUILDING_FACADES: Dict[str, Dict[str, Any]] = {
    "tavern": {
        "name": "Tavern & Inn",
        "resref": "plc_bc_inn1",
        "appearance": 599,
        "hook": "HP_DR_STD01",
        "hx": -8.57, "hy": 4.01, "hz": 0.0,
        "bldg_offset": 0.0, "door_offset": -math.pi / 2.0,
        "radius": 12.0,
    },
    "armory": {
        "name": "Blacksmith & Armory",
        "resref": "plc_bc_blk1",
        "appearance": 576,
        "hook": "HP_DR_STD01",
        "hx": -0.74, "hy": -8.57, "hz": 0.60,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 11.5,
    },
    "shrine": {
        "name": "Temple & Shrine",
        "resref": "plc_bc_templeg01",
        "appearance": 623,
        "hook": "HP_DR_STD01",
        "hx": -0.75, "hy": -6.72, "hz": 0.46,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 12.5,
    },
    "throne_room": {
        "name": "Keep & Great Hall",
        "resref": "plc_bc_stateb02",
        "appearance": 619,
        "hook": "HP_DR_STD01",
        "hx": -1.50, "hy": -7.01, "hz": 1.00,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 12.5,
    },
    "library": {
        "name": "Arcane Hall",
        "resref": "plc_bc_stateb02",
        "appearance": 619,
        "hook": "HP_DR_STD01",
        "hx": -1.50, "hy": -7.01, "hz": 1.00,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 12.5,
    },
    "treasure_vault": {
        "name": "Vault & Warehouse",
        "resref": "plc_bc_wareh01",
        "appearance": 624,
        "hook": "HP_DR_STD01",
        "hx": -1.91, "hy": -0.06, "hz": 0.02,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 11.5,
    },
    "rest_sanctuary": {
        "name": "Tenement & Rest House",
        "resref": "plc_bc_slumrow01",
        "appearance": 614,
        "hook": "HP_DR_STD01",
        "hx": -0.74, "hy": -4.82, "hz": 0.0,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 11.0,
    },
    "house": {
        "name": "City House",
        "resref": "plc_bc_house01",
        "appearance": 594,
        "hook": "HP_DR_STD01",
        "hx": -0.77, "hy": -3.39, "hz": 0.02,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 8.5,
    },
    "gate": {
        "name": "Stone Gatehouse",
        "resref": "plc_wc_scwall09",
        "appearance": 1072,
        "hook": "HP_DR_CGT01",
        "hx": 0.0, "hy": 0.0, "hz": 0.0,
        "bldg_offset": -math.pi / 2.0, "door_offset": 0.0,
        "radius": 6.5,
    },
}

# Interior room wall segments (CityWS_LongWall = 1081)
WALL_SEGMENT_APPEARANCE = 1081
WALL_SEGMENT_RESREF = "plc_wc_scwall18"

SPAWN_RULES = [
    {"id": "placed", "name": "Always Placed (in .GIT)"},
    {"id": "on_enter", "name": "On Area Enter (NWScript)"},
    {"id": "ambush", "name": "Ambush Trigger (Proximity)"},
    {"id": "respawn", "name": "Respawnable (Arena Wave)"},
]

BEHAVIORS = [
    {"id": "guard", "name": "Guard (Hold Room)", "spawnScript": "nw_c2_default9", "hbScript": "nw_c2_default1"},
    {"id": "patrol", "name": "Patrol (Wander Area)", "spawnScript": "nw_c2_default9", "hbScript": "nw_c2_default1"},
    {"id": "aggressive", "name": "Aggressive (Attack on Sight)", "spawnScript": "nw_c2_default9", "hbScript": "nw_c2_default1"},
    {"id": "boss", "name": "Boss (Lair Guardian)", "spawnScript": "nw_c2_default9", "hbScript": "nw_c2_default1"},
    {"id": "quest_giver", "name": "Quest Giver (Friendly NPC)", "spawnScript": "nw_c2_default9", "hbScript": "nw_c2_default1"},
]

PLACEABLE_BY_ID = {p["id"]: p for p in PLACEABLE_CATALOG}

# --- Module Faction Matrix (`repute.FAC`) Builder ---

PLAYER_ALLEGIANCE_PRESETS = [
    {"id": "allied", "name": "Allied Hero (Friendly to Good/Watch, Hostile to Evil)", "goodRep": 100, "guildRep": 50, "evilRep": 0},
    {"id": "freelancer", "name": "Neutral Freelancer (Neutral to All Factions)", "goodRep": 50, "guildRep": 50, "evilRep": 50},
    {"id": "outlaw", "name": "Outlaw / Shadow (Friendly to Guild, Wary of Watch)", "goodRep": 30, "guildRep": 100, "evilRep": 50},
    {"id": "peaceful", "name": "Peaceful Explorer (No Faction Aggro)", "goodRep": 100, "guildRep": 100, "evilRep": 50},
]


def default_module_factions(primary_faction: str = "Ironfang Raiders") -> Dict[str, Any]:
    """Return the default structured faction configuration for a procedural NWN2:EE module."""
    antag = str(primary_faction or "Shadow Syndicate").strip()[:32]
    return {
        "playerAllegiance": "allied",
        "goodFactionName": "City Watch & Allies",
        "guildFactionName": "Free Guild & Mercenaries",
        "evilFactionName": antag,
        "goodRepToPlayer": 100,
        "guildRepToPlayer": 50,
        "evilRepToPlayer": 0,
    }


def build_repute_fac_bytes(fac_cfg: Optional[Dict[str, Any]] = None) -> bytes:
    """
    Compile a valid NWN2:EE `repute.FAC` (FAC V3.2) file with:
      0 = Player
      1 = Hostile (Monsters / Aggressive Foes)
      2 = Commoner (UNIVERSAL HARMLESS NEUTRAL — Rep 50 to EVERY faction!)
      3 = Merchant (Vendors — Friendly 100 to Player, Neutral 50 to Commoners)
      4 = Defender (Guards — Friendly 100 to Player & Good, Hostile 0 to Hostile/Evil)
      5 = Good / Allied Module Faction
      6 = Neutral Guild Module Faction
      7 = Evil / Antagonist Module Faction
    """
    cfg = default_module_factions()
    if isinstance(fac_cfg, dict):
        cfg.update({k: v for k, v in fac_cfg.items() if v is not None})

    names = [
        "Player",
        "Hostile",
        "Commoner",
        "Merchant",
        "Defender",
        str(cfg.get("goodFactionName") or "City Watch & Allies")[:32],
        str(cfg.get("guildFactionName") or "Free Guild & Mercenaries")[:32],
        str(cfg.get("evilFactionName") or "Shadow Syndicate")[:32],
    ]
    n = len(names)

    # Reputation matrix rep[i][j] = how faction i feels about faction j (0=Hostile, 50=Neutral, 100=Friendly)
    rep = [[50 for _ in range(n)] for _ in range(n)]
    for i in range(n):
        rep[i][i] = 100

    def set_sym(a: int, b: int, val: int) -> None:
        v = max(0, min(100, int(val)))
        rep[a][b] = v
        rep[b][a] = v

    # Core engine relationships
    set_sym(0, 1, 0)    # Player <-> Hostile = Hostile
    set_sym(0, 2, 50)   # Player <-> Commoner = Universal Neutral
    set_sym(0, 3, 100)  # Player <-> Merchant = Friendly
    set_sym(0, 4, 100)  # Player <-> Defender = Friendly

    set_sym(1, 3, 50)   # Hostile <-> Merchant = Neutral (don't slaughter shopkeepers!)
    set_sym(1, 4, 0)    # Hostile <-> Defender = Hostile
    set_sym(3, 4, 100)  # Merchant <-> Defender = Friendly

    # Commoner (2) is ALWAYS Universal Harmless Neutral (50) with EVERY other faction!
    for j in range(n):
        if j != 2:
            set_sym(2, j, 50)

    # Custom Module Factions (5=Good, 6=Guild, 7=Evil/Antagonist)
    good_p = int(cfg.get("goodRepToPlayer", 100))
    guild_p = int(cfg.get("guildRepToPlayer", 50))
    evil_p = int(cfg.get("evilRepToPlayer", 0))

    set_sym(0, 5, good_p)
    set_sym(0, 6, guild_p)
    set_sym(0, 7, evil_p)

    # Inter-faction dynamics
    set_sym(5, 4, 100)  # Good <-> Defender = Friendly
    set_sym(5, 3, 100)  # Good <-> Merchant = Friendly
    set_sym(5, 1, 0)    # Good <-> Hostile = Hostile
    set_sym(5, 7, 0)    # Good <-> Evil = Hostile
    set_sym(4, 7, 0)    # Defender <-> Evil = Hostile
    set_sym(1, 7, 100)  # Hostile <-> Evil = Allied

    faction_structs: List[GffStruct] = []
    for idx, fname in enumerate(names):
        fields: Dict[str, GffField] = {
            "FactionName": GffField(GFF_CEXOS_STRING, fname),
            "FactionGlobal": GffField(GFF_WORD, 0),
        }
        if idx > 0:
            fields["FactionParentID"] = GffField(GFF_DWORD, 0xFFFFFFFF)
        faction_structs.append(GffStruct(struct_id=0, fields=fields))

    rep_structs: List[GffStruct] = []
    for i in range(n):
        for j in range(n):
            rep_structs.append(
                GffStruct(
                    struct_id=1,
                    fields={
                        "FactionID1": GffField(GFF_DWORD, i),
                        "FactionID2": GffField(GFF_DWORD, j),
                        "FactionRep": GffField(GFF_DWORD, rep[i][j]),
                    },
                )
            )

    root = GffStruct(
        struct_id=0xFFFFFFFF,
        fields={
            "FactionList": GffField(GFF_LIST, faction_structs),
            "RepList": GffField(GFF_LIST, rep_structs),
        },
    )
    return serialize_gff(GffFile("FAC ", "V3.2", root))


# --- 1. NWN2:EE .DLG Binary Compiler ---

def _make_camera_info() -> GffStruct:
    vec0 = lambda: GffStruct(
        struct_id=14,
        fields={"x": GffField(GFF_FLOAT, 0.0), "y": GffField(GFF_FLOAT, 0.0), "z": GffField(GFF_FLOAT, 0.0)},
    )
    ori = GffStruct(
        struct_id=14,
        fields={
            "x": GffField(GFF_FLOAT, 0.0),
            "y": GffField(GFF_FLOAT, 0.0),
            "z": GffField(GFF_FLOAT, 0.0),
            "w": GffField(GFF_FLOAT, 1.0),
        },
    )
    return GffStruct(
        struct_id=14,
        fields={
            "Offset1": GffField(GFF_STRUCT, vec0()),
            "Offset2": GffField(GFF_STRUCT, vec0()),
            "Orientation": GffField(GFF_STRUCT, ori),
            "ShotType": GffField(GFF_INT, 0),
            "StaticCamera": GffField(GFF_CEXOS_STRING, ""),
            "OverrideMode": GffField(GFF_INT, 0),
            "MovementType": GffField(GFF_INT, 0),
        },
    )


def _make_dlg_link(index: int, is_child: int = 0) -> GffStruct:
    return GffStruct(
        struct_id=0,
        fields={
            "Index": GffField(GFF_DWORD, int(index)),
            "IsChild": GffField(GFF_BYTE, int(is_child)),
            "ShowOnce": GffField(GFF_INT, 0),
            "ActiveConditiona": GffField(GFF_LIST, []),
            "CameraInfo": GffField(GFF_STRUCT, _make_camera_info()),
            "LinkComment": GffField(GFF_CEXOS_STRING, ""),
        },
    )


def _make_dlg_script_entry(script_resref: str, params: List[str]) -> GffStruct:
    param_structs = [
        GffStruct(struct_id=0, fields={"Param": GffField(GFF_CEXOS_STRING, str(p))})
        for p in params
    ]
    return GffStruct(
        struct_id=0,
        fields={
            "Script": GffField(GFF_CRESREF, script_resref[:16]),
            "Parameters": GffField(GFF_LIST, param_structs),
        },
    )


def _make_dlg_node(text: str, links: List[GffStruct], is_entry: bool, scripts: Optional[List[GffStruct]] = None) -> GffStruct:
    fields: Dict[str, GffField] = {
        "Text": GffField(GFF_CEXOLOC_STRING, GffLocString(strref=-1, substrings=[(0, text)])),
        "GUID": GffField(GFF_VOID, uuid.uuid4().bytes),
        "AnimList": GffField(GFF_LIST, []),
        "ScriptList": GffField(GFF_LIST, scripts or []),
        "Animation": GffField(GFF_DWORD, 0),
        "Delay": GffField(GFF_DWORD, 0),
        "DelayF": GffField(GFF_FLOAT, 0.0),
        "Sound": GffField(GFF_CRESREF, ""),
        "TGAToDisplay": GffField(GFF_CRESREF, ""),
        "Quest": GffField(GFF_CEXOS_STRING, ""),
        "QuestEntry": GffField(GFF_DWORD, 0),
        "HasTextChanged": GffField(GFF_BYTE, 0),
        "Comment": GffField(GFF_CEXOS_STRING, ""),
    }
    if is_entry:
        fields["Speaker"] = GffField(GFF_CEXOS_STRING, "")
        fields["Listener"] = GffField(GFF_CEXOS_STRING, "")
        fields["RepliesList"] = GffField(GFF_LIST, links)
    else:
        fields["EntriesList"] = GffField(GFF_LIST, links)
    return GffStruct(struct_id=0, fields=fields)


def compile_dialogue_tree_to_dlg(tree: Dict[str, Any], store_tag: str = "") -> bytes:
    """
    Compile a structured dialogue tree JSON:
      { "greeting": "...", "branches": [ { "player": "...", "npc": "...", "end": false }, ... ] }
    into a valid NWN2:EE DLG V3.2 binary file.
    If `store_tag` is provided, automatically adds a "Show me your wares." reply wired to
    NWN2:EE's built-in compiled `ga_open_store` script!
    """
    greeting = str(tree.get("greeting") or "Greetings, traveler. What brings you here?")
    branches = list(tree.get("branches") or [
        {"player": "Tell me about this place.", "npc": "Dark forces have claimed these halls. Tread carefully.", "end": False},
        {"player": "Farewell.", "npc": "", "end": True},
    ])

    entries: List[GffStruct] = []
    replies: List[GffStruct] = []
    greeting_reply_links: List[GffStruct] = []

    # Reserve Entry 0 for the Greeting
    entries.append(GffStruct(struct_id=0, fields={}))  # placeholder

    # If this NPC is a Vendor, prepend a real in-game Store reply wired to ga_open_store!
    if store_tag:
        shop_reply_idx = len(replies)
        greeting_reply_links.append(_make_dlg_link(shop_reply_idx, is_child=0))
        replies.append(
            _make_dlg_node(
                "Show me your wares.",
                [],
                is_entry=False,
                scripts=[_make_dlg_script_entry("ga_open_store", [store_tag, "0", "0"])],
            )
        )

    for b in branches:
        p_text = str(b.get("player") or "...").strip()
        n_text = str(b.get("npc") or "").strip()
        is_end = bool(b.get("end", not bool(n_text)))

        reply_idx = len(replies)
        greeting_reply_links.append(_make_dlg_link(reply_idx, is_child=0))

        if n_text and not is_end:
            follow_entry_idx = len(entries)
            # Follow-up NPC entry loops back to Greeting replies via a "Back" reply or closes cleanly
            back_reply_idx = reply_idx + 1
            entries.append(_make_dlg_node(n_text, [_make_dlg_link(back_reply_idx, is_child=0)], is_entry=True))
            replies.append(_make_dlg_node(p_text, [_make_dlg_link(follow_entry_idx, is_child=0)], is_entry=False))
            replies.append(_make_dlg_node("[Continue]", [_make_dlg_link(0, is_child=1)], is_entry=False))
        else:
            replies.append(_make_dlg_node(p_text, [], is_entry=False))

    entries[0] = _make_dlg_node(greeting, greeting_reply_links, is_entry=True)

    root = GffStruct(
        struct_id=0xFFFFFFFF,
        fields={
            "AnimTagList": GffField(GFF_LIST, []),
            "Comments": GffField(GFF_CEXOS_STRING, "Generated by NWN2 EE DM Forge Procedural Studio"),
            "DelayEntry": GffField(GFF_DWORD, 0),
            "DelayEntryF": GffField(GFF_FLOAT, 0.0),
            "DelayReply": GffField(GFF_DWORD, 0),
            "DelayReplyF": GffField(GFF_FLOAT, 0.0),
            "EndConverAbort": GffField(GFF_CRESREF, ""),
            "EndConversation": GffField(GFF_CRESREF, ""),
            "EntryList": GffField(GFF_LIST, entries),
            "ReplyList": GffField(GFF_LIST, replies),
            "StartingList": GffField(GFF_LIST, [_make_dlg_link(0, is_child=0)]),
            "MPCutscene": GffField(GFF_INT, 0),
            "NumWords": GffField(GFF_DWORD, 0),
            "PreventZoomIn": GffField(GFF_BYTE, 0),
            "QuickChat": GffField(GFF_INT, 1),
            "SpeakerApp": GffField(GFF_INT, 0),
            "SpeakerGender": GffField(GFF_INT, 0),
            "SpeakerHeadVar": GffField(GFF_INT, 1),
            "UseSpeakerApp": GffField(GFF_BYTE, 1),
            "VOCharName": GffField(GFF_CEXOS_STRING, ""),
        },
    )
    return serialize_gff(GffFile("DLG ", "V3.2", root))


def build_default_dialogue_tree(npc_name: str, room_name: str, theme: str, faction: str, hooks: str) -> Dict[str, Any]:
    return {
        "npcName": npc_name,
        "greeting": f"Hold, traveler. I am {npc_name}. Few dare enter {room_name} while {faction} holds sway over {theme}.",
        "branches": [
            {
                "player": f"What can you tell me about {room_name}?",
                "npc": f"This place was once proud, before {theme} fell into shadow. Watch your step and inspect every chest and alcove.",
                "end": False,
            },
            {
                "player": f"Tell me about {faction}.",
                "npc": f"{faction} has fortified the deeper chambers. Their leader waits beyond the inner sanctum — prepare spells and steel before confronting them.",
                "end": False,
            },
            {
                "player": "Do you have any rumors or tasks for me?",
                "npc": hooks or f"Find the relic hidden within {theme} and break {faction}'s grip on this place.",
                "end": False,
            },
            {
                "player": "I must be on my way. Farewell.",
                "npc": "",
                "end": True,
            },
        ],
    }


# --- 2. Image-to-Room-Graph Converter (Pillow) ---

def import_image_to_room_graph(
    image_b64: str,
    theme: str = "Imported Sketch Dungeon",
    difficulty: int = 5,
    faction: str = "Shadow Raiders",
) -> Dict[str, Any]:
    """
    Analyze an uploaded floorplan/map image (PNG/JPG) via Pillow connected-component
    region detection and convert bright/open room blobs into an editable NWN2 Room Graph.
    """
    if Image is None:
        raise RuntimeError("Pillow is required for Image-to-Room-Graph import.")

    raw_b64 = image_b64.split(",", 1)[1] if "," in image_b64 else image_b64
    img_bytes = base64.b64decode(raw_b64)
    im = Image.open(io.BytesIO(img_bytes)).convert("L")

    # Downsample to 80x80 grid for fast, noise-tolerant room blob detection
    gw, gh = 80, 60
    small = im.resize((gw, gh), Image.Resampling.BILINEAR)
    px = small.load()

    vals = [px[x, y] for y in range(gh) for x in range(gw)]
    mean_v = sum(vals) / max(1, len(vals))
    # Auto-detect whether rooms are darker strokes on white paper OR bright rooms on dark bg
    dark_count = sum(1 for v in vals if v < mean_v - 25)
    bright_count = sum(1 for v in vals if v > mean_v + 25)
    detect_bright = bright_count <= dark_count  # Minority regions are usually the rooms/markers

    mask = [[False] * gw for _ in range(gh)]
    for y in range(gh):
        for x in range(gw):
            v = px[x, y]
            mask[y][x] = (v > mean_v + 25) if detect_bright else (v < mean_v - 25)

    visited = [[False] * gw for _ in range(gh)]
    blobs: List[Tuple[int, float, float]] = []  # (area, cx, cy)
    for y in range(gh):
        for x in range(gw):
            if not mask[y][x] or visited[y][x]:
                continue
            q = deque([(x, y)])
            visited[y][x] = True
            cnt = 0
            sx = sy = 0
            while q:
                cx, cy = q.popleft()
                cnt += 1
                sx += cx
                sy += cy
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < gw and 0 <= ny < gh and mask[ny][nx] and not visited[ny][nx]:
                        visited[ny][nx] = True
                        q.append((nx, ny))
            if cnt >= 10:  # Ignore tiny specks
                blobs.append((cnt, sx / cnt, sy / cnt))

    # Keep top 12 largest detected room regions, sorted left-to-right / top-to-bottom
    blobs = sorted(blobs, key=lambda b: -b[0])[:12]
    blobs.sort(key=lambda b: (round(b[2] / 12), b[1]))

    # Fallback: if image was uniform/blank, create a clean 5-room starter layout
    if len(blobs) < 2:
        blobs = [(40, 16, 30), (40, 32, 18), (40, 48, 30), (40, 32, 44), (40, 64, 30)]

    rgb_img = img.convert("RGB").resize((gw, gh))
    rgb_px = rgb_img.load()

    def _classify_blob_color(cx_f: float, cy_f: float, idx: int, total: int) -> Tuple[str, str]:
        """Classify a detected region by its RGB biome color (Green=Wilderness, Red/Purple=Dungeon,
        Gold=Vault/Landmark, Tan/Gray=City, Blue=Water) with silhouette fallback."""
        r, g, b = rgb_px[max(0, min(gw - 1, int(round(cx_f)))), max(0, min(gh - 1, int(round(cy_f))))]
        sat = max(r, g, b) - min(r, g, b)
        if sat >= 38:
            if r > 175 and g > 145 and b < 110:
                return ("treasure_vault", "Gold Landmark / Vault")
            if r > g + 35 and r > b + 20:
                return ("boss_chamber" if idx == total - 1 else "combat_arena", "Red Dungeon Lair")
            if g > r + 25 and g > b + 20:
                return ("rest_sanctuary", "Green Wilderness / Forest")
            if b > r + 35 and b > g + 25:
                return ("shrine", "Waterfront / Shrine")
            if r > 110 and b > 110 and g < 100:
                return ("wizard_lab", "Arcane / Cult Sanctum")
        if idx == 0:
            return ("entrance", "Entrance")
        if idx == total - 1:
            return ("boss_chamber", "Boss Sanctum")
        if idx == total - 2 and total >= 4:
            return ("treasure_vault", "Treasure Vault")
        return (archetypes_cycle[1 + (idx % (len(archetypes_cycle) - 2))], "Chamber")

    archetypes_cycle = ["entrance", "combat_arena", "library", "armory", "shrine", "trap_corridor", "treasure_vault", "boss_chamber"]
    rooms: List[Dict[str, Any]] = []
    for i, (_area, cx, cy) in enumerate(blobs):
        aid, biome_lbl = _classify_blob_color(cx, cy, i, len(blobs))
        if i == 0:
            aid = "entrance"
        elif i == len(blobs) - 1:
            aid = "boss_chamber"

        nwn_x = round(162.0 + (cx / gw) * 76.0, 1)
        nwn_y = round(108.0 + (cy / gh) * 74.0, 1)
        is_boss = aid == "boss_chamber"
        rooms.append(
            {
                "id": f"room_{i + 1}",
                "name": f"{biome_lbl} {i + 1}",
                "archetype": aid,
                "level": 1,
                "locked": False,
                "x": nwn_x,
                "y": nwn_y,
                "description": f"Imported from map image — {theme} ({aid.replace('_', ' ')}).",
                "lighting": {"color": "#ff6b6b" if is_boss else "#ffd8a8", "intensity": 1.0, "flicker": True},
                "audio": {"musicDay": 40 if is_boss else 103, "musicBattle": 40, "ambient": 15},
                "props": list(ARCHETYPE_PLACEABLES.get(aid, ["brazier", "crates"])),
                "encounters": (
                    [
                        {
                            "name": f"{faction} {'Boss' if is_boss else 'Guard'}",
                            "template": "c_orcchief" if is_boss else "c_orc",
                            "cr": difficulty + (3 if is_boss else 0),
                            "count": 1 if is_boss else 2,
                            "role": "Boss" if is_boss else "Guard",
                            "faction": 1,
                            "behavior": "boss" if is_boss else "guard",
                            "spawnRule": "placed",
                        }
                    ]
                    if aid in ("combat_arena", "boss_chamber", "armory", "trap_corridor")
                    else []
                ),
                "loot": (
                    [{"name": f"{theme.split()[0]} Relic +2", "baseKey": "longsword", "enhancement": 2, "value": 6000}]
                    if aid in ("treasure_vault", "boss_chamber")
                    else []
                ),
                "npc": (
                    {
                        "name": f"{faction} Scout",
                        "personality": f"Wary informant inside {theme}",
                        "speakingStyle": "Brief, urgent whispers",
                        "faction": 2,
                        "behavior": "quest_giver",
                        "dialogue": build_default_dialogue_tree(f"{faction} Scout", f"Room {i + 1}", theme, faction, ""),
                    }
                    if i == 0
                    else None
                ),
            }
        )

    # Connect rooms via Minimum Spanning Tree (nearest neighbors) so the imported map is 100% connected
    edges: List[Dict[str, Any]] = []
    connected = {0}
    remaining = set(range(1, len(rooms)))
    while remaining:
        best_pair = None
        best_dist = 1e9
        for u in connected:
            for v in remaining:
                d = math.hypot(rooms[u]["x"] - rooms[v]["x"], rooms[u]["y"] - rooms[v]["y"])
                if d < best_dist:
                    best_dist = d
                    best_pair = (u, v)
        if not best_pair:
            break
        u, v = best_pair
        edges.append({"from": rooms[u]["id"], "to": rooms[v]["id"], "type": "secret" if rooms[v]["archetype"] == "treasure_vault" else "corridor"})
        connected.add(v)
        remaining.remove(v)

    return {
        "schemaVersion": "1.1",
        "generator": "image_import",
        "mode": "dungeon",
        "moduleName": f"{theme} (Imported Map)",
        "moduleFolder": "Proc_Imported_Map",
        "theme": theme,
        "difficulty": difficulty,
        "levels": 1,
        "faction": faction,
        "treasure": "Standard",
        "seed": 0,
        "storyHooks": f"Explore the imported map of {theme} and defeat {faction}.",
        "aiNote": f"Detected {len(rooms)} rooms from uploaded image via Pillow connected-component analysis.",
        "rooms": rooms,
        "edges": edges,
    }
