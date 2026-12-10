"""
Neverwinter Nights 2 Enhanced Edition lookup tables for Races, Subraces,
Classes, Appearances, Wings, Tails, and D&D 3.5 XP progression.
"""

from __future__ import annotations

# racialtypes.2da standard playable + common IDs
RACES = [
    {"id": 0, "name": "Dwarf", "default_appearance": 0},
    {"id": 1, "name": "Elf", "default_appearance": 1},
    {"id": 2, "name": "Gnome", "default_appearance": 2},
    {"id": 3, "name": "Halfling", "default_appearance": 3},
    {"id": 4, "name": "Half-Elf", "default_appearance": 4},
    {"id": 5, "name": "Half-Orc", "default_appearance": 5},
    {"id": 6, "name": "Human", "default_appearance": 6},
    {"id": 20, "name": "Outsider (Planetouched)", "default_appearance": 6},
    {"id": 29, "name": "Yuan-ti / Monstrous", "default_appearance": 6},
]

# racialsubtypes.2da standard NWN2 + MotB + SoZ subraces
SUBRACES = [
    {"id": 0, "name": "Shield Dwarf", "race": 0, "appearance": 0},
    {"id": 1, "name": "Gold Dwarf", "race": 0, "appearance": 0},
    {"id": 2, "name": "Gold Dwarf (Alt)", "race": 0, "appearance": 0},
    {"id": 3, "name": "Gray Dwarf (Duergar)", "race": 0, "appearance": 0},
    {"id": 4, "name": "Moon Elf", "race": 1, "appearance": 1},
    {"id": 5, "name": "Sun Elf", "race": 1, "appearance": 1},
    {"id": 6, "name": "Wood Elf", "race": 1, "appearance": 1},
    {"id": 7, "name": "Drow", "race": 1, "appearance": 1},
    {"id": 8, "name": "Wild Elf", "race": 1, "appearance": 1},
    {"id": 9, "name": "Rock Gnome", "race": 2, "appearance": 2},
    {"id": 10, "name": "Deep Gnome (Svirfneblin)", "race": 2, "appearance": 2},
    {"id": 11, "name": "Lightfoot Halfling", "race": 3, "appearance": 3},
    {"id": 12, "name": "Strongheart Halfling", "race": 3, "appearance": 3},
    {"id": 13, "name": "Ghostwise Halfling", "race": 3, "appearance": 3},
    {"id": 14, "name": "Half-Elf", "race": 4, "appearance": 4},
    {"id": 15, "name": "Half-Drow", "race": 4, "appearance": 4},
    {"id": 16, "name": "Half-Orc", "race": 5, "appearance": 5},
    {"id": 17, "name": "Human", "race": 6, "appearance": 6},
    {"id": 18, "name": "Aasimar", "race": 20, "appearance": 6},
    {"id": 19, "name": "Tiefling", "race": 20, "appearance": 6},
    {"id": 20, "name": "Air Genasi", "race": 20, "appearance": 6},
    {"id": 21, "name": "Earth Genasi", "race": 20, "appearance": 6},
    {"id": 22, "name": "Fire Genasi", "race": 20, "appearance": 6},
    {"id": 23, "name": "Water Genasi", "race": 20, "appearance": 6},
    {"id": 24, "name": "Yuan-ti Pureblood", "race": 29, "appearance": 6},
]

# appearance.2da common humanoid & popular DM appearances
APPEARANCES = [
    {"id": 0, "name": "Dwarf"},
    {"id": 1, "name": "Elf"},
    {"id": 2, "name": "Gnome"},
    {"id": 3, "name": "Halfling"},
    {"id": 4, "name": "Half-Elf"},
    {"id": 5, "name": "Half-Orc"},
    {"id": 6, "name": "Human"},
    {"id": 482, "name": "Aasimar"},
    {"id": 483, "name": "Tiefling"},
    {"id": 484, "name": "Drow"},
    {"id": 485, "name": "Gray Dwarf (Duergar)"},
    {"id": 486, "name": "Deep Gnome"},
    {"id": 510, "name": "Air Genasi"},
    {"id": 511, "name": "Earth Genasi"},
    {"id": 512, "name": "Fire Genasi"},
    {"id": 513, "name": "Water Genasi"},
    {"id": 515, "name": "Yuan-ti Pureblood"},
]

# classes.2da standard NWN2 base & prestige classes
CLASSES = {
    0: "Barbarian",
    1: "Bard",
    2: "Cleric",
    3: "Druid",
    4: "Fighter",
    5: "Monk",
    6: "Paladin",
    7: "Ranger",
    8: "Rogue",
    9: "Sorcerer",
    10: "Wizard",
    27: "Shadowdancer",
    28: "Harper Agent",
    29: "Arcane Archer",
    30: "Assassin",
    31: "Blackguard",
    32: "Divine Champion",
    33: "Weapon Master",
    34: "Pale Master",
    35: "Red Dragon Disciple",
    36: "Dwarven Defender",
    37: "Arcane Trickster",
    38: "Eldritch Knight",
    39: "Warlock",
    40: "Frenzied Berserker",
    41: "Neverwinter Nine",
    42: "Warpriest",
    43: "Arcane Scholar of Candlekeep",
    44: "Red Wizard of Thay",
    45: "Sacred Fist",
    46: "Stormlord",
    47: "Invisible Blade",
    48: "Duelist",
    49: "Favored Soul",
    50: "Spirit Shaman",
    51: "Swashbuckler",
    52: "Doomguide",
    53: "Hellfire Warlock",
    54: "Master of Many Forms",
}

WINGS = [
    {"id": 0, "name": "None"},
    {"id": 1, "name": "Demon"},
    {"id": 2, "name": "Angel"},
    {"id": 3, "name": "Bat"},
    {"id": 4, "name": "Dragon"},
    {"id": 5, "name": "Butterfly"},
    {"id": 6, "name": "Bird"},
]

TAILS = [
    {"id": 0, "name": "None"},
    {"id": 1, "name": "Lizard"},
    {"id": 2, "name": "Bone"},
    {"id": 3, "name": "Devil / Tiefling"},
]

GENDERS = [
    {"id": 0, "name": "Male"},
    {"id": 1, "name": "Female"},
]


def xp_for_level(level: int) -> int:
    """Standard NWN2 / D&D 3.5 XP threshold for a given character level (1..30)."""
    lvl = max(1, min(30, int(level)))
    return 500 * lvl * (lvl - 1)


def level_for_xp(xp: int) -> int:
    """Highest level reachable for a given XP amount (1..30)."""
    lvl = 1
    for candidate in range(1, 31):
        if xp >= xp_for_level(candidate):
            lvl = candidate
        else:
            break
    return lvl


XP_TABLE = [{"level": lvl, "xp": xp_for_level(lvl)} for lvl in range(1, 31)]

RACE_BY_ID = {r["id"]: r["name"] for r in RACES}
SUBRACE_BY_ID = {s["id"]: s["name"] for s in SUBRACES}

# Base playable classes in NWN2 EE with Level 1 rules for Clean Class Respec
# Verified against NWN2 EE Data/2da.zip -> 2da/feat.2da & 2da/packages.2da:
# 2=ArmProfHvy, 3=ArmProfLgt, 4=ArmProfMed, 32=Shield, 45=WeapProfMar, 46=WeapProfSim,
# 48=WeapProfDruid, 50=WeapProfRogue, 51=WeapProfWizard
BASE_CLASS_RULES = [
    {"id": 0, "name": "Barbarian", "pkg": 0, "hitDie": 12, "skillPts": 4, "bab1": 1, "saves": (2, 0, 0), "alignNote": "Requires Non-Lawful", "autoAlign": (15, 50), "feats": [3, 4, 32, 45, 46, 293]},
    {"id": 1, "name": "Bard", "pkg": 1, "hitDie": 6, "skillPts": 6, "bab1": 0, "saves": (0, 2, 2), "alignNote": "Requires Non-Lawful", "autoAlign": (15, 85), "feats": [3, 32, 46, 197, 257]},
    {"id": 2, "name": "Cleric", "pkg": 2, "hitDie": 8, "skillPts": 2, "bab1": 0, "saves": (2, 0, 2), "alignNote": "Any alignment", "autoAlign": None, "feats": [3, 4, 32, 46, 294]},
    {"id": 3, "name": "Druid", "pkg": 3, "hitDie": 8, "skillPts": 4, "bab1": 0, "saves": (2, 0, 2), "alignNote": "Requires Neutral component", "autoAlign": (50, 50), "feats": [3, 4, 32, 48, 199]},
    {"id": 4, "name": "Fighter", "pkg": 4, "hitDie": 10, "skillPts": 2, "bab1": 1, "saves": (2, 0, 0), "alignNote": "Any alignment", "autoAlign": None, "feats": [2, 3, 4, 32, 45, 46]},
    {"id": 5, "name": "Monk", "pkg": 5, "hitDie": 8, "skillPts": 4, "bab1": 0, "saves": (2, 2, 2), "alignNote": "Requires Lawful", "autoAlign": (85, 50), "feats": [21, 204]},
    {"id": 6, "name": "Paladin", "pkg": 6, "hitDie": 10, "skillPts": 2, "bab1": 1, "saves": (2, 0, 0), "alignNote": "Requires Lawful Good", "autoAlign": (85, 85), "feats": [2, 3, 4, 32, 45, 46, 299, 301]},
    {"id": 7, "name": "Ranger", "pkg": 7, "hitDie": 8, "skillPts": 6, "bab1": 1, "saves": (2, 2, 0), "alignNote": "Any alignment", "autoAlign": None, "feats": [3, 32, 45, 46]},
    {"id": 8, "name": "Rogue", "pkg": 8, "hitDie": 6, "skillPts": 8, "bab1": 0, "saves": (0, 2, 0), "alignNote": "Any alignment", "autoAlign": None, "feats": [3, 46, 50, 221]},
    {"id": 9, "name": "Sorcerer", "pkg": 9, "hitDie": 4, "skillPts": 2, "bab1": 0, "saves": (0, 0, 2), "alignNote": "Any alignment", "autoAlign": None, "feats": [46, 303]},
    {"id": 10, "name": "Wizard", "pkg": 10, "hitDie": 4, "skillPts": 2, "bab1": 0, "saves": (0, 0, 2), "alignNote": "Any alignment", "autoAlign": None, "feats": [51, 303, 945]},
    {"id": 39, "name": "Warlock", "pkg": 9, "hitDie": 6, "skillPts": 2, "bab1": 0, "saves": (0, 0, 2), "alignNote": "Requires Chaotic or Evil", "autoAlign": (15, 50), "feats": [3, 46]},
    {"id": 49, "name": "Favored Soul", "pkg": 2, "hitDie": 8, "skillPts": 2, "bab1": 0, "saves": (2, 2, 2), "alignNote": "Any alignment", "autoAlign": None, "feats": [3, 4, 32, 46]},
    {"id": 50, "name": "Spirit Shaman", "pkg": 3, "hitDie": 8, "skillPts": 4, "bab1": 0, "saves": (2, 0, 2), "alignNote": "Any alignment", "autoAlign": None, "feats": [3, 46]},
    {"id": 51, "name": "Swashbuckler", "pkg": 4, "hitDie": 10, "skillPts": 4, "bab1": 1, "saves": (2, 0, 0), "alignNote": "Any alignment", "autoAlign": None, "feats": [3, 42, 45, 46]},
]

BASE_CLASS_BY_ID = {c["id"]: c for c in BASE_CLASS_RULES}

