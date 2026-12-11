"""
NWN2 EE Item Crafter Engine — Forge custom .uti items with verified NWN2 EE
enchantments (PropertiesList), 3-channel RGB tints, ModelPart1/2/3 visuals,
custom icons, and direct injection into Vault .bic or Saved Game inventories.
"""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any, Dict, List, Optional

from gff import (
    GFF_BYTE,
    GFF_CEXOLOC_STRING,
    GFF_CEXOS_STRING,
    GFF_CRESREF,
    GFF_DWORD,
    GFF_INT,
    GFF_LIST,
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

# Curated starter base items (backed by real NWN2 EE .uti blueprints in templates.zip)
FORGE_BASE_ITEMS = [
    {"key": "longsword", "name": "Longsword", "baseItem": 1, "modelType": 2, "itemClass": "W_LSword", "template": "nw_wswls001", "defaultIcon": 831, "category": "Weapons"},
    {"key": "greatsword", "name": "Greatsword", "baseItem": 13, "modelType": 2, "itemClass": "W_GSword", "template": "nw_wswgs001", "defaultIcon": 747, "category": "Weapons"},
    {"key": "bastardsword", "name": "Bastard Sword", "baseItem": 3, "modelType": 2, "itemClass": "W_BSword", "template": "nw_wswbs001", "defaultIcon": 691, "category": "Weapons"},
    {"key": "katana", "name": "Katana", "baseItem": 41, "modelType": 2, "itemClass": "W_Kat", "template": "nw_wswka001", "defaultIcon": 785, "category": "Weapons"},
    {"key": "shortsword", "name": "Shortsword", "baseItem": 0, "modelType": 2, "itemClass": "W_SSword", "template": "nw_wswss001", "defaultIcon": 891, "category": "Weapons"},
    {"key": "rapier", "name": "Rapier", "baseItem": 51, "modelType": 2, "itemClass": "w_Rapr", "template": "nw_wswrp001", "defaultIcon": 861, "category": "Weapons"},
    {"key": "scimitar", "name": "Scimitar", "baseItem": 53, "modelType": 2, "itemClass": "w_scimt", "template": "nw_wswsc001", "defaultIcon": 871, "category": "Weapons"},
    {"key": "dagger", "name": "Dagger", "baseItem": 22, "modelType": 0, "itemClass": "w_dag", "template": "nw_wswdg001", "defaultIcon": 717, "category": "Weapons"},
    {"key": "battleaxe", "name": "Battleaxe", "baseItem": 2, "modelType": 2, "itemClass": "W_BAxe", "template": "nw_waxbt001", "defaultIcon": 697, "category": "Weapons"},
    {"key": "greataxe", "name": "Greataxe", "baseItem": 18, "modelType": 2, "itemClass": "W_GAxe", "template": "nw_waxgr001", "defaultIcon": 707, "category": "Weapons"},
    {"key": "warhammer", "name": "Warhammer", "baseItem": 5, "modelType": 2, "itemClass": "W_WHamr", "template": "nw_wblhw001", "defaultIcon": 925, "category": "Weapons"},
    {"key": "mace", "name": "Mace", "baseItem": 9, "modelType": 2, "itemClass": "W_mace", "template": "nw_wblml001", "defaultIcon": 837, "category": "Weapons"},
    {"key": "halberd", "name": "Halberd", "baseItem": 10, "modelType": 2, "itemClass": "W_Halbd", "template": "nw_wplhb001", "defaultIcon": 757, "category": "Weapons"},
    {"key": "longbow", "name": "Longbow", "baseItem": 8, "modelType": 0, "itemClass": "w_Lbow", "template": "nw_wbwln001", "defaultIcon": 815, "category": "Weapons"},
    {"key": "heavycrossbow", "name": "Heavy Crossbow", "baseItem": 6, "modelType": 0, "itemClass": "w_crsbH", "template": "nw_wbwxh001", "defaultIcon": 711, "category": "Weapons"},
    {"key": "towershield", "name": "Tower Shield", "baseItem": 57, "modelType": 0, "itemClass": "w_she_towr", "template": "nw_ashto001", "defaultIcon": 641, "category": "Armor & Shields"},
    {"key": "largeshield", "name": "Heavy Shield", "baseItem": 56, "modelType": 0, "itemClass": "w_she_large", "template": "nw_ashlw001", "defaultIcon": 629, "category": "Armor & Shields"},
    {"key": "smallshield", "name": "Light Shield", "baseItem": 14, "modelType": 0, "itemClass": "w_she_small", "template": "nw_ashsw001", "defaultIcon": 621, "category": "Armor & Shields"},
    {"key": "fullplate", "name": "Full Plate Armor", "baseItem": 16, "modelType": 3, "itemClass": "", "template": "nw_aarcl007", "defaultIcon": 599, "category": "Armor & Shields"},
    {"key": "studdedleather", "name": "Studded Leather", "baseItem": 16, "modelType": 3, "itemClass": "", "template": "nw_aarcl002", "defaultIcon": 569, "category": "Armor & Shields"},
    {"key": "helmet", "name": "Helmet", "baseItem": 17, "modelType": 3, "itemClass": "", "template": "nw_arhe001", "defaultIcon": 467, "category": "Helmets"},
    {"key": "ring", "name": "Ring", "baseItem": 52, "modelType": 0, "itemClass": "", "template": "nw_it_mring021", "defaultIcon": 511, "category": "Rings & Amulets"},
    {"key": "amulet", "name": "Amulet", "baseItem": 19, "modelType": 0, "itemClass": "", "template": "nw_it_mneck020", "defaultIcon": 379, "category": "Rings & Amulets"},
    {"key": "cloak", "name": "Cloak", "baseItem": 80, "modelType": 3, "itemClass": "", "template": "nw_it_mcloak001", "defaultIcon": 422, "category": "Cloaks & Belts"},
    {"key": "boots", "name": "Boots", "baseItem": 26, "modelType": 3, "itemClass": "", "template": "nw_it_mboots001", "defaultIcon": 408, "category": "Boots & Gloves"},
    {"key": "belt", "name": "Belt", "baseItem": 21, "modelType": 0, "itemClass": "", "template": "nw_it_mbelt001", "defaultIcon": 395, "category": "Cloaks & Belts"},
    {"key": "gloves", "name": "Gloves / Gauntlets", "baseItem": 36, "modelType": 3, "itemClass": "", "template": "nw_it_mglove001", "defaultIcon": 446, "category": "Boots & Gloves"},
]

FORGE_BASE_BY_KEY = {b["key"]: b for b in FORGE_BASE_ITEMS}
FORGE_BASE_BY_ID = {b["baseItem"]: b for b in FORGE_BASE_ITEMS}

# Verified NWN2 EE enchantment recipes (itempropdef.2da + iprp_*.2da)
ENCHANTMENT_DEFS = [
    {
        "id": "enhancement",
        "name": "Enhancement Bonus (+1 to +10)",
        "group": "Offense",
        "propName": 6,
        "costTable": 2,
        "subtypes": [{"id": 0, "name": "Standard"}],
        "values": [{"id": i, "name": f"+{i}"} for i in range(1, 11)],
    },
    {
        "id": "attack_bonus",
        "name": "Attack Bonus (+1 to +10)",
        "group": "Offense",
        "propName": 56,
        "costTable": 2,
        "subtypes": [{"id": 0, "name": "Standard"}],
        "values": [{"id": i, "name": f"+{i}"} for i in range(1, 11)],
    },
    {
        "id": "damage_bonus",
        "name": "Elemental / Bonus Damage",
        "group": "Offense",
        "propName": 16,
        "costTable": 4,
        "subtypes": [
            {"id": 10, "name": "Fire"},
            {"id": 7, "name": "Cold"},
            {"id": 9, "name": "Electrical"},
            {"id": 6, "name": "Acid"},
            {"id": 8, "name": "Divine"},
            {"id": 5, "name": "Magical"},
            {"id": 12, "name": "Positive Energy"},
            {"id": 11, "name": "Negative Energy"},
            {"id": 13, "name": "Sonic"},
        ],
        "values": [
            {"id": 6, "name": "1d4"},
            {"id": 7, "name": "1d6"},
            {"id": 8, "name": "1d8"},
            {"id": 9, "name": "1d10"},
            {"id": 12, "name": "2d4"},
            {"id": 10, "name": "2d6"},
            {"id": 11, "name": "2d8"},
        ],
    },
    {
        "id": "keen",
        "name": "Keen (Doubles Crit Range)",
        "group": "Offense",
        "propName": 43,
        "costTable": 0,
        "subtypes": [{"id": 0, "name": "Active"}],
        "values": [{"id": 0, "name": "Enabled"}],
    },
    {
        "id": "vampiric_regen",
        "name": "Vampiric Regeneration",
        "group": "Offense",
        "propName": 67,
        "costTable": 2,
        "subtypes": [{"id": 0, "name": "Life Steal"}],
        "values": [{"id": i, "name": f"+{i} HP/hit"} for i in range(1, 11)],
    },
    {
        "id": "massive_crits",
        "name": "Massive Criticals",
        "group": "Offense",
        "propName": 71,
        "costTable": 4,
        "subtypes": [{"id": 0, "name": "Bonus Crit Damage"}],
        "values": [
            {"id": 6, "name": "+1d4"},
            {"id": 7, "name": "+1d6"},
            {"id": 8, "name": "+1d8"},
            {"id": 9, "name": "+1d10"},
            {"id": 10, "name": "+2d6"},
            {"id": 11, "name": "+2d8"},
        ],
    },
    {
        "id": "mighty",
        "name": "Mighty (Bow STR Bonus)",
        "group": "Offense",
        "propName": 45,
        "costTable": 2,
        "subtypes": [{"id": 0, "name": "Standard"}],
        "values": [{"id": i, "name": f"+{i}"} for i in range(1, 11)],
    },
    {
        "id": "visual_vfx",
        "name": "Visual Weapon Glow (VFX)",
        "group": "Visuals",
        "propName": 83,
        "costTable": 0,
        "subtypes": [
            {"id": 3, "name": "Fire Glow"},
            {"id": 1, "name": "Cold / Frost Glow"},
            {"id": 2, "name": "Electrical Glow"},
            {"id": 0, "name": "Acid Glow"},
            {"id": 5, "name": "Holy Radiant Glow"},
            {"id": 6, "name": "Evil Dark Glow"},
            {"id": 4, "name": "Sonic Glow"},
        ],
        "values": [{"id": 0, "name": "Enabled"}],
    },
    {
        "id": "ac_bonus",
        "name": "Armor Class (AC) Bonus",
        "group": "Defense & Stats",
        "propName": 1,
        "costTable": 2,
        "subtypes": [{"id": 0, "name": "Standard AC"}],
        "values": [{"id": i, "name": f"+{i} AC"} for i in range(1, 11)],
    },
    {
        "id": "ability_bonus",
        "name": "Ability Score Bonus",
        "group": "Defense & Stats",
        "propName": 0,
        "costTable": 1,
        "subtypes": [
            {"id": 0, "name": "Strength (STR)"},
            {"id": 1, "name": "Dexterity (DEX)"},
            {"id": 2, "name": "Constitution (CON)"},
            {"id": 3, "name": "Intelligence (INT)"},
            {"id": 4, "name": "Wisdom (WIS)"},
            {"id": 5, "name": "Charisma (CHA)"},
        ],
        "values": [{"id": i, "name": f"+{i}"} for i in range(1, 13)],
    },
    {
        "id": "save_bonus",
        "name": "Saving Throw Bonus",
        "group": "Defense & Stats",
        "propName": 40,
        "costTable": 2,
        "subtypes": [
            {"id": 0, "name": "Universal (All Saves)"},
            {"id": 1, "name": "Fortitude"},
            {"id": 2, "name": "Reflex"},
            {"id": 3, "name": "Will"},
        ],
        "values": [{"id": i, "name": f"+{i}"} for i in range(1, 11)],
    },
    {
        "id": "regeneration",
        "name": "Regeneration (HP/round)",
        "group": "Defense & Stats",
        "propName": 51,
        "costTable": 2,
        "subtypes": [{"id": 0, "name": "Standard"}],
        "values": [{"id": i, "name": f"+{i} HP/round"} for i in range(1, 11)],
    },
    {
        "id": "spell_resistance",
        "name": "Spell Resistance (SR)",
        "group": "Defense & Stats",
        "propName": 39,
        "costTable": 11,
        "subtypes": [{"id": 0, "name": "Standard"}],
        "values": [{"id": i, "name": f"SR {10 + i * 2}"} for i in range(1, 12)],
    },
    {
        "id": "haste",
        "name": "Haste (Permanent)",
        "group": "Utility",
        "propName": 35,
        "costTable": 0,
        "subtypes": [{"id": 0, "name": "Active"}],
        "values": [{"id": 0, "name": "Enabled"}],
    },
    {
        "id": "freedom",
        "name": "Freedom of Movement",
        "group": "Utility",
        "propName": 32,
        "costTable": 0,
        "subtypes": [{"id": 0, "name": "Active"}],
        "values": [{"id": 0, "name": "Enabled"}],
    },
    {
        "id": "true_seeing",
        "name": "True Seeing",
        "group": "Utility",
        "propName": 61,
        "costTable": 0,
        "subtypes": [{"id": 0, "name": "Active"}],
        "values": [{"id": 0, "name": "Enabled"}],
    },
    {
        "id": "darkvision",
        "name": "Darkvision",
        "group": "Utility",
        "propName": 26,
        "costTable": 0,
        "subtypes": [{"id": 0, "name": "Active"}],
        "values": [{"id": 0, "name": "Enabled"}],
    },
]

ENCHANT_BY_ID = {e["id"]: e for e in ENCHANTMENT_DEFS}


def _hex_to_rgb(hex_str: str) -> tuple[int, int, int]:
    h = (hex_str or "#ffffff").strip().lstrip("#")
    if len(h) != 6:
        return (255, 255, 255)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _make_tint_struct(t1: str, t2: str, t3: str) -> GffStruct:
    def _rgba(hex_s: str) -> GffStruct:
        r, g, b = _hex_to_rgb(hex_s)
        return GffStruct(
            struct_id=0,
            fields={
                "r": GffField(GFF_BYTE, r),
                "g": GffField(GFF_BYTE, g),
                "b": GffField(GFF_BYTE, b),
                "a": GffField(GFF_BYTE, 255),
            },
        )

    tint = GffStruct(
        struct_id=0,
        fields={
            "1": GffField(GFF_STRUCT, _rgba(t1)),
            "2": GffField(GFF_STRUCT, _rgba(t2)),
            "3": GffField(GFF_STRUCT, _rgba(t3)),
        },
    )
    return GffStruct(struct_id=0, fields={"Tint": GffField(GFF_STRUCT, tint)})


def build_forged_item_struct(spec: Dict[str, Any]) -> GffStruct:
    """Construct a complete, valid NWN2 EE .uti GffStruct from a crafter spec."""
    base_key = str(spec.get("baseKey", "longsword"))
    clone_resref = str(spec.get("cloneResRef", "")).strip()
    base_info = FORGE_BASE_BY_KEY.get(base_key, FORGE_BASE_ITEMS[0])

    # Load real starter template from NWN2 EE templates.zip
    template_resref = clone_resref or base_info["template"]
    try:
        s = ITEM_CATALOG.load_template_struct(template_resref, stack_size=int(spec.get("stackSize", 1)))
    except Exception:
        s = ITEM_CATALOG.load_template_struct(base_info["template"], stack_size=int(spec.get("stackSize", 1)))

    s.struct_id = 0
    name = str(spec.get("name", "Forged Blade")).strip() or "Forged Item"
    desc = str(spec.get("description", "")).strip()
    tag = str(spec.get("tag", "")).strip() or "".join(ch for ch in name.lower() if ch.isalnum() or ch == "_")[:24] or "dm_forged_item"
    resref = tag[:16].lower()

    s.set_value("LocalizedName", GffLocString(strref=-1, substrings=[(0, name)]), GFF_CEXOLOC_STRING)
    s.set_value("DescIdentified", GffLocString(strref=-1, substrings=[(0, desc)]), GFF_CEXOLOC_STRING)
    s.set_value("Description", GffLocString(strref=-1, substrings=[(0, desc)]), GFF_CEXOLOC_STRING)
    s.set_value("Tag", tag, GFF_CEXOS_STRING)
    s.set_value("TemplateResRef", resref, GFF_CRESREF)
    s.set_value("Identified", 1, GFF_BYTE)
    s.set_value("Plot", 1 if spec.get("plot") else 0, GFF_BYTE)
    s.set_value("Dropable", 0 if spec.get("dropable") is False else 1, GFF_BYTE)
    s.set_value("Cost", max(0, min(0xFFFFFFFF, int(spec.get("cost", 5000)))), GFF_DWORD)
    s.set_value("StackSize", max(1, min(999, int(spec.get("stackSize", 1)))), GFF_WORD)

    if "icon" in spec and spec["icon"]:
        s.set_value("Icon", max(1, min(65535, int(spec["icon"]))), GFF_DWORD)

    # Modular weapon/shield visual parts
    if "modelPart1" in spec:
        s.set_value("ModelPart1", max(1, min(255, int(spec["modelPart1"]))), GFF_BYTE)
    if "modelPart2" in spec:
        s.set_value("ModelPart2", max(1, min(255, int(spec["modelPart2"]))), GFF_BYTE)
    if "modelPart3" in spec:
        s.set_value("ModelPart3", max(1, min(255, int(spec["modelPart3"]))), GFF_BYTE)

    # 3-channel RGB Tints
    tints = spec.get("tints")
    if isinstance(tints, dict):
        s.set_value(
            "Tintable",
            _make_tint_struct(
                tints.get("1", "#d4af37"),
                tints.get("2", "#8b9bb4"),
                tints.get("3", "#4a2e1b"),
            ),
            GFF_STRUCT,
        )

    # Enchantments -> PropertiesList
    enchants = spec.get("enchantments", [])
    if isinstance(enchants, list):
        props_out: List[GffStruct] = []
        for en in enchants:
            defn = ENCHANT_BY_ID.get(str(en.get("id", "")))
            if not defn:
                continue
            subtype_val = int(en.get("subtype", 0))
            cost_val = int(en.get("value", 0))
            ps = GffStruct(
                struct_id=0,
                fields={
                    "PropertyName": GffField(GFF_WORD, int(defn["propName"])),
                    "Subtype": GffField(GFF_WORD, subtype_val),
                    "CostTable": GffField(GFF_BYTE, int(defn["costTable"])),
                    "CostValue": GffField(GFF_WORD, cost_val),
                    "Param1": GffField(GFF_BYTE, 255),
                    "Param1Value": GffField(GFF_BYTE, 255),
                    "Param2": GffField(GFF_BYTE, 0),
                    "Param2Value": GffField(GFF_BYTE, 0),
                    "ChanceAppear": GffField(GFF_BYTE, 100),
                },
            )
            props_out.append(ps)
        s.set_value("PropertiesList", props_out, GFF_LIST)

    return s


def save_custom_uti(custom_dir: Path, spec: Dict[str, Any]) -> Dict[str, Any]:
    custom_dir.mkdir(parents=True, exist_ok=True)
    s = build_forged_item_struct(spec)
    gff = GffFile(file_type="UTI ", file_version="V3.2", root=s)
    stem = str(s.get("TemplateResRef", "forged_item")).lower()
    clean_stem = "".join(ch for ch in stem if ch.isalnum() or ch in ("_", "-"))[:24] or "forged_item"
    dest = custom_dir / f"{clean_stem}.uti"
    dest.write_bytes(serialize_gff(gff))
    info = ITEM_CATALOG.describe_item_struct(s, index=0)
    info["file"] = dest.name
    return info


def list_custom_utis(custom_dir: Path) -> List[Dict[str, Any]]:
    if not custom_dir.is_dir():
        return []
    out = []
    for p in sorted(custom_dir.glob("*.uti"), key=lambda x: x.stat().st_mtime, reverse=True):
        try:
            gff = parse_gff(p.read_bytes())
            info = ITEM_CATALOG.describe_item_struct(gff.root, index=0)
            info["file"] = p.name
            out.append(info)
        except Exception:
            continue
    return out
