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

# George Polti's 36 Dramatic Situations (Complete Classic Catalog)
POLTI_36_SITUATIONS: List[Dict[str, Any]] = [
    {"id": 1, "name": "Supplication", "elements": "Persecutor, Suppliant, Power in Authority"},
    {"id": 2, "name": "Deliverance", "elements": "Unfortunate, Threatener, Rescuer"},
    {"id": 3, "name": "Crime Pursued by Vengeance", "elements": "Criminal, Avenger"},
    {"id": 4, "name": "Vengeance Taken for Kin upon Kin", "elements": "Guilty Kinsman, Avenging Kinsman, Remembrance of Victim"},
    {"id": 5, "name": "Pursuit", "elements": "Punishment, Fugitive"},
    {"id": 6, "name": "Disaster", "elements": "Vanquished Power, Victorious Enemy or Messenger"},
    {"id": 7, "name": "Falling Prey to Cruelty or Misfortune", "elements": "Unfortunate, Master or Misfortune"},
    {"id": 8, "name": "Revolt", "elements": "Tyrant, Conspirator"},
    {"id": 9, "name": "Daring Enterprise", "elements": "Bold Leader, Object, Adversary"},
    {"id": 10, "name": "Abduction", "elements": "Abductor, Abducted, Guardian"},
    {"id": 11, "name": "The Enigma", "elements": "Interrogator, Seeker, Problem"},
    {"id": 12, "name": "Obtaining", "elements": "Solicitor, Adversary (or Arbitrator & Opposing Parties)"},
    {"id": 13, "name": "Enmity of Kin", "elements": "Malevolent Kinsman, Hated or Reciprocally Hating Kinsman"},
    {"id": 14, "name": "Rivalry of Kin", "elements": "Preferred Kinsman, Rejected Kinsman, Object of Rivalry"},
    {"id": 15, "name": "Murderous Adultery", "elements": "Two Adulterers, Betrayed Spouse"},
    {"id": 16, "name": "Madness", "elements": "Madman, Victim"},
    {"id": 17, "name": "Fatal Imprudence", "elements": "Imprudent Person, Victim or Object Lost"},
    {"id": 18, "name": "Involuntary Crimes of Love", "elements": "Lover, Beloved, Revealer"},
    {"id": 19, "name": "Slaying of a Kin Unrecognized", "elements": "Slayer, Unrecognized Victim"},
    {"id": 20, "name": "Self-Sacrifice for an Ideal", "elements": "Hero, Ideal, Creditor or Person/Thing Sacrificed"},
    {"id": 21, "name": "Self-Sacrifice for Kin", "elements": "Hero, Kinsman, Creditor or Person/Thing Sacrificed"},
    {"id": 22, "name": "All Sacrificed for a Passion", "elements": "Lover, Object of Fatal Passion, Person/Thing Sacrificed"},
    {"id": 23, "name": "Necessity of Sacrificing Loved Ones", "elements": "Hero, Beloved Victim, Necessity for Sacrifice"},
    {"id": 24, "name": "Rivalry of Superior and Inferior", "elements": "Superior Rival, Inferior Rival, Object"},
    {"id": 25, "name": "Adultery", "elements": "Deceived Spouse, Two Adulterers"},
    {"id": 26, "name": "Crimes of Love", "elements": "Lover, Beloved (Forbidden Bond)"},
    {"id": 27, "name": "Discovery of the Dishonor of a Loved One", "elements": "Discoverer, Guilty One"},
    {"id": 28, "name": "Obstacles to Love", "elements": "Two Lovers, Obstacle (Family, Law, Faction)"},
    {"id": 29, "name": "An Enemy Loved", "elements": "Beloved Enemy, Lover, Hater"},
    {"id": 30, "name": "Ambition", "elements": "Ambitious Person, Thing Coveted, Adversary"},
    {"id": 31, "name": "Conflict with a God", "elements": "Mortal, Immortal / Divine Power"},
    {"id": 32, "name": "Mistaken Jealousy", "elements": "Jealous One, Object, Supposed Accomplice, Author of Mistake"},
    {"id": 33, "name": "Erroneous Judgment", "elements": "Mistaken One, Victim of Mistake, Cause, Guilty One"},
    {"id": 34, "name": "Remorse", "elements": "Culprit, Victim or Sin, Interrogator"},
    {"id": 35, "name": "Recovery of a Lost One", "elements": "Seeker, One Found"},
    {"id": 36, "name": "Loss of Loved Ones", "elements": "Kinsman Slain, Kinsman Spectator, Executioner"},
]

# Foundational Mythological & Narrative Structures
MYTHIC_STRUCTURES: List[Dict[str, Any]] = [
    {
        "id": "heros_journey",
        "name": "Hero's Journey (Monomyth — Joseph Campbell)",
        "beats": [
            "1. Ordinary World", "2. Call to Adventure", "3. Refusal of the Call", "4. Meeting the Mentor",
            "5. Crossing the First Threshold", "6. Tests, Allies & Enemies", "7. Approach to the Inmost Cave",
            "8. The Ordeal (Death & Rebirth)", "9. Reward (Seizing the Sword)", "10. The Road Back",
            "11. Resurrection", "12. Return with the Elixir",
        ],
    },
    {
        "id": "katabasis",
        "name": "Katabasis — Down Into the Cave & Back Out (Underworld Descent)",
        "beats": [
            "1. The Upper-World Crisis", "2. Finding the Gate / Ferryman", "3. Descent Through Thresholds",
            "4. Confronting the Shadow / Lord of the Deep", "5. Paying the Price / Claiming Forbidden Knowledge",
            "6. The Ascent & Looking Back Test", "7. Emergent Transformation in the Living World",
        ],
    },
    {
        "id": "story_circle",
        "name": "8-Step Story Circle (Dan Harmon)",
        "beats": [
            "1. Zone of Comfort (You)", "2. Desire / Need", "3. Unfamiliar Situation (Go)",
            "4. Adaptation & Trials (Search)", "5. Getting What They Wanted (Find)",
            "6. Paying a Heavy Price (Take)", "7. Return to Familiar Situation", "8. Having Changed",
        ],
    },
    {
        "id": "five_act_tragedy",
        "name": "Five-Act Dramatic / Political Tragedy (Freytag / Shakespeare)",
        "beats": [
            "Act I: Exposition & Political Balance", "Act II: Rising Action & Conspiracy",
            "Act III: Climax & Fatal Turning Point", "Act IV: Falling Action & Unraveling Alliances",
            "Act V: Catastrophe, Reckoning & New Order",
        ],
    },
    {
        "id": "kishotenketsu",
        "name": "Kishotenketsu (4-Act Twist Without Binary Conflict)",
        "beats": [
            "1. Ki (Introduction of Setting & Cast)", "2. Sho (Development of Daily Tension)",
            "3. Ten (Unexpected Perspective Twist)", "4. Ketsu (Reconciliation & New Meaning)",
        ],
    },
]

# DSM-5-TR Inspired Fictional Character Psychology Profiles (Note: DSM-5-TR is the current clinical edition; no DSM-6 exists yet)
PSYCHOLOGY_PROFILES: List[Dict[str, str]] = [
    {"id": "none", "name": "Balanced / Pragmatic", "group": "Baseline", "rpCue": "Measured, rational, weighs risks against survival and duty."},
    {"id": "narcissistic", "name": "Narcissistic Grandiosity (Cluster B)", "group": "Personality", "rpCue": "Craves admiration, views allies as instruments, reacts with cold fury to slights."},
    {"id": "paranoid", "name": "Paranoid Hypervigilance (Cluster A)", "group": "Personality", "rpCue": "Suspects betrayal behind every gift; tests loyalty with traps and half-truths."},
    {"id": "ocd_rigidity", "name": "Obsessive-Compulsive Rigidity (OCPD)", "group": "Personality", "rpCue": "Fixated on order, ledgers, oaths, and exact wording; paralyzed when rules break."},
    {"id": "machiavellian", "name": "Antisocial / Machiavellian Detachment", "group": "Personality", "rpCue": "Charming, remorseless, treats morality as leverage and people as assets."},
    {"id": "ptsd_shock", "name": "Trauma & Battle-Shock (PTSD)", "group": "Trauma", "rpCue": "Startled by triggers from past siege/loss; alternates between numbness and fierce protectiveness."},
    {"id": "dissociative", "name": "Dissociative Memory Fracture", "group": "Dissociative", "rpCue": "Gaps in personal history; speaks as though watching themselves from outside."},
    {"id": "delusional_destiny", "name": "Delusions of Divine Destiny", "group": "Thought", "rpCue": "Unshakably convinced they alone were chosen to avert apocalypse, justifying any cruelty."},
    {"id": "melancholia", "name": "Persistent Melancholia / Grief", "group": "Mood", "rpCue": "Haunted by a lost kingdom or loved one; fatalistic, poetic, slow to hope."},
    {"id": "manic_zeal", "name": "Bipolar / Manic Inventive Zeal", "group": "Mood", "rpCue": "Rapid-fire grand schemes, sleepless brilliance, followed by sudden brooding crashes."},
    {"id": "hoarding", "name": "Compulsive Relic Hoarding", "group": "Obsessive", "rpCue": "Cannot part with artifacts, keys, or memories; guards vaults obsessively."},
    {"id": "dependent", "name": "Dependent Devotion / Cult Loyalty", "group": "Personality", "rpCue": "Terrified of abandonment; obeys a stronger patron even against self-interest."},
    {"id": "avoidant", "name": "Avoidant / Exiled Shame", "group": "Personality", "rpCue": "Hides behind masks, intermediaries, or locked towers out of fear of judgment."},
    {"id": "borderline_volatility", "name": "Volatile Idealization & Devaluation", "group": "Personality", "rpCue": "Swings rapidly from fierce adoration of the party to bitter wrath if disappointed."},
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
                {"name": "High Forgemaster Torin", "subtitle": "Ruler of Huzg-Citadel", "psychology": "ocd_rigidity", "summary": "Aging dwarven monarch struggling to unite his rival heirs before a maritime war erupts."}
            ],
            "geography": [
                {"name": "The Crag Bay & Central Maelstrom", "subtitle": "Temperate Maritime / Sub-Arctic North", "summary": "Treacherous cold-water straits rich in obsidian glass, deep-iron ore, and storm-amber."}
            ],
        },
        "plotArcs": [],
        "dialogueChains": [],
        "scripts": [],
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


def generate_narrative_plot_arc(
    world_name: str,
    world_seed: str,
    polti_id: int,
    structure_id: str,
    realm_context: str,
    ai_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """Generate a full mythic + Polti 36 plot arc grounded in the world's political geography."""
    polti = next((p for p in POLTI_36_SITUATIONS if p["id"] == int(polti_id)), POLTI_36_SITUATIONS[0])
    struct = next((s for s in MYTHIC_STRUCTURES if s["id"] == structure_id), MYTHIC_STRUCTURES[0])
    beats_list = struct["beats"]

    prompt = (
        f"You are a Master Narrative Designer building a campaign plot arc for '{world_name}'.\n"
        f"World Premise: {world_seed}\n"
        f"Political Geography / Realm Focus: {realm_context or 'The contested borderlands and capital'}\n"
        f"George Polti Dramatic Situation #{polti['id']}: {polti['name']} (Key Elements: {polti['elements']})\n"
        f"Mythic Structure: {struct['name']}\n"
        f"Required Beats: {json.dumps(beats_list)}\n\n"
        "Return ONLY valid JSON: {\"title\": \"3-6 word Epic Campaign Arc Title\", "
        "\"premise\": \"2-3 sentence geopolitical synopsis\", "
        "\"beats\": [{\"stage\": \"exact beat name\", \"location\": \"specific place in the world\", \"summary\": \"2 vivid sentences of what happens and the player choice\"}]}"
    )
    if ai_cfg.get("useAi", True):
        raw, err = call_lm_studio_chat(
            base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
            model=str(ai_cfg.get("model", "")),
            system_prompt="You are a master mythologist and tabletop RPG plot architect. Return ONLY strict JSON.",
            user_prompt=prompt,
            temperature=0.88,
            max_tokens=1800,
            api_key=str(ai_cfg.get("apiKey", "lm-studio")),
            action_label=f"Plot Arc: Polti #{polti['id']} ({polti['name']})",
            creative_diversity=True,
        )
        parsed = _extract_json_block(raw) if (raw and not err) else None
        if isinstance(parsed, dict) and isinstance(parsed.get("beats"), list) and parsed["beats"]:
            return {
                "ok": True,
                "source": "ai",
                "arc": {
                    "title": str(parsed.get("title") or f"{polti['name']} of {world_name}"),
                    "polti": f"#{polti['id']} {polti['name']}",
                    "structure": struct["name"],
                    "realm": realm_context,
                    "premise": str(parsed.get("premise") or ""),
                    "beats": parsed["beats"][:14],
                },
            }

    return {
        "ok": True,
        "source": "offline",
        "arc": {
            "title": f"{polti['name']} in {realm_context or world_name}",
            "polti": f"#{polti['id']} {polti['name']}",
            "structure": struct["name"],
            "realm": realm_context or world_name,
            "premise": f"A {polti['name'].lower()} crisis ({polti['elements']}) erupts across {realm_context or world_name}, forcing the heroes to descend into danger and reshape the political balance.",
            "beats": [
                {"stage": b, "location": realm_context or world_name, "summary": f"Plot beat for {b} driven by {polti['name']} ({polti['elements']})."}
                for b in beats_list
            ],
        },
    }


def generate_dialogue_chain(
    npc_name: str,
    psychology_id: str,
    faction_context: str,
    topic: str,
    ai_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """Generate a branching NWN2-ready dialogue chain colored by the NPC's DSM-5-TR psychological profile."""
    psych = next((p for p in PSYCHOLOGY_PROFILES if p["id"] == psychology_id), PSYCHOLOGY_PROFILES[0])
    prompt = (
        f"Write a branching Neverwinter Nights 2 dialogue tree for NPC '{npc_name}'.\n"
        f"Psychological Profile: {psych['name']} — {psych['rpCue']}\n"
        f"Faction / Political Context: {faction_context or 'Local power broker'}\n"
        f"Conversation Topic / Situation: {topic or 'The party seeks information or an alliance'}\n\n"
        "Return ONLY valid JSON: {\"npcName\": \"...\", \"psychology\": \"...\", \"nodes\": ["
        "{\"id\": \"node_1\", \"npcLine\": \"...\", \"choices\": ["
        "{\"player\": \"Diplomatic / Empathetic reply\", \"nextNpc\": \"NPC response reflecting their psychology\", \"tag\": \"Persuade\"},"
        "{\"player\": \"Blunt / Intimidating reply\", \"nextNpc\": \"NPC response\", \"tag\": \"Intimidate\"},"
        "{\"player\": \"Probe their secret / wound\", \"nextNpc\": \"NPC guarded reaction\", \"tag\": \"Insight\"}"
        "]}]}"
    )
    if ai_cfg.get("useAi", True):
        raw, err = call_lm_studio_chat(
            base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
            model=str(ai_cfg.get("model", "")),
            system_prompt="You write deeply psychological, authentic RPG dialogue trees. Return ONLY strict JSON.",
            user_prompt=prompt,
            temperature=0.85,
            max_tokens=1400,
            api_key=str(ai_cfg.get("apiKey", "lm-studio")),
            action_label=f"Dialogue Chain: {npc_name}",
            creative_diversity=True,
        )
        parsed = _extract_json_block(raw) if (raw and not err) else None
        if isinstance(parsed, dict) and isinstance(parsed.get("nodes"), list) and parsed["nodes"]:
            return {"ok": True, "source": "ai", "chain": {"npcName": npc_name, "psychology": psych["name"], "topic": topic, "nodes": parsed["nodes"][:6]}}

    return {
        "ok": True,
        "source": "offline",
        "chain": {
            "npcName": npc_name,
            "psychology": psych["name"],
            "topic": topic,
            "nodes": [
                {
                    "id": "node_1",
                    "npcLine": f"You dare approach me regarding {topic or 'these affairs'}? Speak carefully — I know how {faction_context or 'this realm'} treats the careless.",
                    "choices": [
                        {"player": "We come in good faith to hear your side.", "nextNpc": "Good faith is rare currency here. Prove it, and I may open the ledger.", "tag": "Persuade"},
                        {"player": "Drop the facade and tell us what you're hiding.", "nextNpc": "Careful! Press me further and you'll find my guards less patient than I am.", "tag": "Intimidate"},
                        {"player": "I can see this weighs heavily on you. What really happened?", "nextNpc": "...You notice too much. Very well — listen closely.", "tag": "Insight"},
                    ],
                }
            ],
        },
    }


def generate_nwscript_from_spec(
    trigger_type: str,
    action_type: str,
    target_tag: str,
    journal_tag: str,
    notes: str,
) -> Dict[str, Any]:
    """Generate clean, ready-to-compile NWN2:EE NWScript (.nss) tied to narrative plot beats."""
    safe_tag = re.sub(r"[^A-Za-z0-9_]", "_", target_tag or "boss_npc")[:32]
    safe_jrl = re.sub(r"[^A-Za-z0-9_]", "_", journal_tag or "main_quest")[:32]
    comment = f"// NWN2:EE Narrative Script — Trigger: {trigger_type} | Action: {action_type}\n// Notes: {notes or 'Auto-generated by NWN2 EE DM Forge'}\n"

    action_body = {
        "journal_advance": f'    AddJournalQuestEntry("{safe_jrl}", 20, oPC, TRUE, TRUE);\n    SendMessageToPC(oPC, "Your journal has been updated.");',
        "spawn_ambush": f'    location lLoc = GetLocation(oPC);\n    object oFoe = CreateObject(OBJECT_TYPE_CREATURE, "{safe_tag}", lLoc, TRUE);\n    AssignCommand(oFoe, ActionAttack(oPC));',
        "faction_shift": f'    object oTarget = GetObjectByTag("{safe_tag}");\n    if (GetIsObjectValid(oTarget)) AdjustReputation(oPC, oTarget, -50);',
        "vfx_storm": '    ApplyEffectAtLocation(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_FNF_ELECTRIC_EXPLOSION), GetLocation(oPC));\n    SetWeather(GetArea(oPC), WEATHER_RAIN);',
        "unlock_portal": f'    object oDoor = GetObjectByTag("{safe_tag}");\n    if (GetIsObjectValid(oDoor)) {{ SetLocked(oDoor, FALSE); AssignCommand(oDoor, ActionOpenDoor(oDoor)); }}',
    }.get(action_type, f'    SendMessageToPC(oPC, "Narrative event triggered: {safe_tag}");')

    pc_getter = {
        "OnEnter": "    object oPC = GetEnteringObject();\n    if (!GetIsPC(oPC)) return;",
        "OnDeath": "    object oPC = GetLastKiller();\n    if (!GetIsPC(oPC)) oPC = GetFirstPC();",
        "OnConversation": "    object oPC = GetPCSpeaker();\n    if (!GetIsObjectValid(oPC)) return;",
        "OnUse": "    object oPC = GetLastUsedBy();\n    if (!GetIsPC(oPC)) return;",
    }.get(trigger_type, "    object oPC = GetFirstPC();")

    code = f"{comment}\nvoid main()\n{{\n{pc_getter}\n    if (GetLocalInt(OBJECT_SELF, \"NW_FIRED_{safe_tag}\")) return;\n    SetLocalInt(OBJECT_SELF, \"NW_FIRED_{safe_tag}\", 1);\n{action_body}\n}}\n"
    return {"ok": True, "filename": f"scr_{safe_tag.lower()}.nss", "code": code}
