"""
NWN2 EE DM Forge — Dramatis Personae & Narrative Builder (World-Building Bible Prototype — v4.3.0)
Covers the 7 foundational fantasy world-building pillars (SFWA / World Anvil taxonomy):
  1. World Genesis & Deep History (Eras, Creation Myths, Cataclysms)
  2. Geopolitics, Realms & Dynasties (Kingdoms, Monarchs, Noble Houses, Borders, Treaties)
  3. Peoples, Cultures & Languages (Ethnic Groups, Traditions, Naming/Toponymy, Conlangs)
  4. Religions, Pantheons & Orders (Deities, Dogma, Monastic Orders, Heresies, Relics)
  5. Factions, Guilds & Secret Societies (Watches, Guilds, Cults, Rivalries)
  6. Dramatis Personae (Major NPCs, Bloodlines, Motivations, Secrets, Voice)
  7. Geography, Climate & Economy (Climatology, Terrain, Natural Resources, Trade, Currency)

Includes multi-layer World Map Overlays (Climate, Political, Ethnic, Religious, Trade)
and 1-click Google Drive Desktop Folder Sync + Markdown World Bible export!
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from procedural_studio import DEFAULT_LM_ENDPOINTS, _extract_json_block, call_lm_studio_chat

WORLD_PILLAR_META: List[Dict[str, str]] = [
    {
        "key": "history",
        "title": "World Genesis & Deep History",
        "icon": "📜",
        "desc": "Creation myths, cosmic laws, magic rules, historical eras/ages, and world-shaping cataclysms.",
    },
    {
        "key": "geopolitics",
        "title": "Geopolitics, Realms & Dynasties",
        "icon": "👑",
        "desc": "Kingdoms, empires, city-states, ruling kings/queens, noble houses, succession crises, and treaties.",
    },
    {
        "key": "peoples",
        "title": "Peoples, Cultures & Languages",
        "icon": "🧬",
        "desc": "Ethnic groups, ancestries, social customs, architectural styles, spoken languages, and place-name roots.",
    },
    {
        "key": "religions",
        "title": "Religions, Pantheons & Orders",
        "icon": "🛐",
        "desc": "Deities, domains, clergy power, monastic orders, underground heresies, rituals, and sacred relics.",
    },
    {
        "key": "factions",
        "title": "Factions, Guilds & Secret Societies",
        "icon": "⚔️",
        "desc": "Merchant houses, arcane circles, watch orders, mercenary companies, cults, and active rivalries.",
    },
    {
        "key": "dramatisPersonae",
        "title": "Dramatis Personae & Bloodlines",
        "icon": "🎭",
        "desc": "Major kings, arch-villains, mentors, family trees, hidden loyalties, secrets, and speaking styles.",
    },
    {
        "key": "geography",
        "title": "Geography, Climate & Economy",
        "icon": "⛰️",
        "desc": "Climate belts, mountain barriers, seas, natural resources, trade corridors, and regional currencies.",
    },
]

OVERLAY_LAYERS: List[Dict[str, str]] = [
    {"key": "climate", "label": "🌦 Climatological & Biomes", "color": "#38bdf8"},
    {"key": "political", "label": "👑 Political Borders & Realms", "color": "#f59e0b"},
    {"key": "ethnic", "label": "🧬 Peoples & Ethnic Regions", "color": "#34d399"},
    {"key": "religion", "label": "🛐 Religious Domains", "color": "#c084fc"},
    {"key": "trade", "label": "⛵ Trade Routes & Resources", "color": "#fb7185"},
]


def default_world_bible(world_name: str = "The Obsidian Citadels") -> Dict[str, Any]:
    return {
        "schemaVersion": "4.3.0",
        "worldName": world_name,
        "worldSeed": "An archipelago of volcanic basalt citadels divided by a howling maelstrom, where ancient dwarven foundries, maritime merchant leagues, and rival noble dynasties vie for control of the trade tides.",
        "mapImageData": "",
        "overlays": {
            "climate": [],
            "political": [],
            "ethnic": [],
            "religion": [],
            "trade": [],
        },
        "pillars": {
            "history": [
                {"name": "The First Sundering", "subtitle": "Age of Ash (Year 0)", "summary": "The central sea collapsed into the Maelstrom, splitting the Basalt Wall from the Eastern Foundries."}
            ],
            "geopolitics": [
                {"name": "The Basalt Foundry Compact", "subtitle": "Ruler: High Forgemaster Torin", "summary": "A wealthy industrial confederation of citadel-states guarding the eastern ironworks and sea lanes."}
            ],
            "peoples": [
                {"name": "Cragborn Islanders", "subtitle": "Language: High Crag-Tongue", "summary": "Hardy maritime smiths and navigators known for basalt masonry and tide-charting tattoos."}
            ],
            "religions": [
                {"name": "Order of the Plumb-Line & Hammer", "subtitle": "Domain: Law, Craft & Oaths", "summary": "Monastic engineers who sanctify contracts, lighthouses, and fortress foundations."}
            ],
            "factions": [
                {"name": "The Salt-Ledger Guild", "subtitle": "Merchant Syndicate", "summary": "Controls harbor tariffs across Brorn-Gar, Kekdum, and Thurelk-Holm."}
            ],
            "dramatisPersonae": [
                {"name": "High Forgemaster Torin", "subtitle": "Ruler of Huzg-Citadel", "summary": "Aging dwarven monarch struggling to unite his rival heirs before a maritime war erupts."}
            ],
            "geography": [
                {"name": "The Crag Bay & Central Maelstrom", "subtitle": "Temperate Maritime / Sub-Arctic North", "summary": "Treacherous cold-water straits rich in obsidian glass, deep-iron ore, and storm-amber."}
            ],
        },
    }


def generate_world_pillar_with_ai(
    world_name: str,
    world_seed: str,
    pillar_key: str,
    ai_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    meta = next((m for m in WORLD_PILLAR_META if m["key"] == pillar_key), WORLD_PILLAR_META[0])
    prompt = (
        f"You are a master Fantasy Worldbuilder designing a deep campaign bible for '{world_name}'.\n"
        f"World Seed / Premise: {world_seed}\n\n"
        f"Generate 4 rich, original, interconnected entries for the pillar: {meta['title']} ({meta['desc']}).\n"
        "Avoid generic clichés (no 'Grand Archon', no 'Shadow Syndicate'). Give grounded names, dynasties, cultures, and conflicts.\n"
        "Return ONLY valid JSON: {\"entries\": [{\"name\": \"...\", \"subtitle\": \"Role / Era / Language / Domain\", \"summary\": \"2-3 vivid sentences\"}]}"
    )
    if ai_cfg.get("useAi", True):
        raw, err = call_lm_studio_chat(
            base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
            model=str(ai_cfg.get("model", "")),
            system_prompt="You are an expert fantasy worldbuilder. Return ONLY strict JSON.",
            user_prompt=prompt,
            temperature=0.88,
            max_tokens=1400,
            api_key=str(ai_cfg.get("apiKey", "lm-studio")),
            action_label=f"World Lore: {meta['title']}",
            creative_diversity=True,
        )
        parsed = _extract_json_block(raw) if (raw and not err) else None
        if isinstance(parsed, dict) and isinstance(parsed.get("entries"), list) and parsed["entries"]:
            clean = [
                {
                    "name": str(e.get("name", "Untitled")).strip()[:80],
                    "subtitle": str(e.get("subtitle", "")).strip()[:100],
                    "summary": str(e.get("summary", "")).strip()[:600],
                }
                for e in parsed["entries"][:8]
                if isinstance(e, dict) and e.get("name")
            ]
            if clean:
                return {"ok": True, "source": "ai", "pillar": pillar_key, "entries": clean}

    # Clean offline seeded fallback
    return {
        "ok": True,
        "source": "offline",
        "pillar": pillar_key,
        "entries": [
            {
                "name": f"{world_name} — {meta['title']} Entry I",
                "subtitle": "Offline Seeded Draft",
                "summary": f"Grounded in '{world_seed[:120]}'. Connect LM Studio or a commercial API in Settings to auto-expand this pillar with rich lore.",
            },
            {
                "name": f"{world_name} — {meta['title']} Entry II",
                "subtitle": "Rival Thread / Hook",
                "summary": "A secondary faction, bloodline, or regional tension creating immediate hooks for players exploring this part of the world.",
            },
        ],
    }


def export_world_bible_markdown(bible: Dict[str, Any]) -> str:
    wname = str(bible.get("worldName") or "Untitled World")
    seed = str(bible.get("worldSeed") or "")
    lines = [
        f"# {wname} — World-Building Bible & Dramatis Personae",
        "",
        f"> **World Genesis Seed:** {seed}",
        "",
        "---",
        "",
    ]
    overlays = bible.get("overlays") or {}
    lines.append("## 🗺️ World Map Overlays (Climate, Politics, Peoples, Religion & Trade)")
    any_ov = False
    for lay in OVERLAY_LAYERS:
        items = overlays.get(lay["key"]) or []
        if items:
            any_ov = True
            lines.append(f"### {lay['label']}")
            for it in items:
                lines.append(f"- **{it.get('label', 'Region')}** *(Pos: {it.get('xPct', 0):.0f}%, {it.get('yPct', 0):.0f}%)* — {it.get('notes', '')}")
            lines.append("")
    if not any_ov:
        lines.append("*No map overlays painted yet.*")
        lines.append("")

    pillars = bible.get("pillars") or {}
    for meta in WORLD_PILLAR_META:
        lines.append(f"## {meta['icon']} {meta['title']}")
        lines.append(f"*{meta['desc']}*")
        lines.append("")
        entries = pillars.get(meta["key"]) or []
        if not entries:
            lines.append("- *(No entries yet)*")
        else:
            for e in entries:
                sub = f" — *{e.get('subtitle')}*" if e.get("subtitle") else ""
                lines.append(f"### {e.get('name', 'Untitled')}{sub}")
                lines.append(str(e.get("summary", "")))
                lines.append("")
    return "\n".join(lines)


def detect_google_drive_folder() -> str:
    """Auto-detect local Google Drive Desktop sync folder if present."""
    candidates = [
        Path("G:/My Drive"),
        Path("H:/My Drive"),
        Path("I:/My Drive"),
        Path.home() / "Google Drive" / "My Drive",
        Path.home() / "Google Drive",
        Path.home() / "My Drive",
    ]
    for c in candidates:
        if c.exists() and c.is_dir():
            return str(c)
    return ""


def sync_world_bible_to_google_drive(bible: Dict[str, Any], target_dir: str) -> Dict[str, Any]:
    """Export both formatted Markdown World Bible and .worldbible.json into a Google Drive sync folder."""
    base = Path(target_dir)
    if not target_dir or not base.exists():
        raise FileNotFoundError("Google Drive folder not found. Click Browse to choose your Google Drive sync folder.")
    out_dir = base / "NWN2_EE_DM_Forge_Worlds"
    out_dir.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^A-Za-z0-9_\- ]+", "", str(bible.get("worldName") or "World_Bible")).strip().replace(" ", "_") or "World_Bible"
    md_path = out_dir / f"{safe_name}_World_Bible.md"
    json_path = out_dir / f"{safe_name}.worldbible.json"
    md_path.write_text(export_world_bible_markdown(bible), encoding="utf-8")
    json_path.write_text(json.dumps(bible, indent=2), encoding="utf-8")
    return {
        "ok": True,
        "folder": str(out_dir),
        "markdownFile": str(md_path),
        "jsonFile": str(json_path),
    }
