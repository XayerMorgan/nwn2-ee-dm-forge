"""
NWN2 EE Procedural Module Studio — Phase 1 Engine (Module 4 of NWN2 EE DM Forge).

Features:
- OpenAI-compatible LM Studio client (default http://192.168.4.152:1234/v1,
  with localhost http://127.0.0.1:1234/v1 preset and full parameter control).
- Three procedural modes: Dungeon, City/Settlement, and Standalone Room Archetypes.
- Structured Intermediate Representation (Room Graph JSON) with room locking,
  iterative natural-language refinement, and deterministic seeded fallback.
- Real NWN2:EE playable module exporter (modules/<ModuleName>/ with valid .IFO,
  .ARE, .GIT, .GIC, .TRN/.TRX, Waypoints, Lights, .UTC creatures, .UTI loot,
  procedural_plan.json, and ai_profiles.json).
"""

from __future__ import annotations

import copy
import datetime
import json
import math
import os
import random
import re
import shutil
import time
import urllib.error
import urllib.request
import uuid
import zipfile
from collections import deque
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from creature_tuner import CREATURE_CATALOG, save_utc_file
from mdb_loader import ASSET_INDEX
from gff import (
    GFF_BYTE,
    GFF_CEXOLOC_STRING,
    GFF_CEXOS_STRING,
    GFF_CRESREF,
    GFF_DWORD,
    GFF_FLOAT,
    GFF_INT,
    GFF_LIST,
    GFF_SHORT,
    GFF_STRUCT,
    GFF_VOID,
    GFF_WORD,
    GffField,
    GffFile,
    GffLocString,
    GffStruct,
    parse_gff,
    serialize_gff,
)
from item_crafter import build_forged_item_struct
from nwn2_interior_shells import (
    extract_contiguous_dungeon_shell,
    extract_exterior_world_shell,
    extract_flat_exterior_shell,
    extract_interior_shell,
    get_contiguous_dungeon_blueprint,
    get_world_shell_blueprint,
    load_utm_store_struct,
    rich_transition_copy,
)
from procedural_tools import (
    ARCHETYPE_PLACEABLES,
    BEHAVIORS,
    DOOR_BUILDING_FACADES,
    PLACEABLE_BY_ID,
    PLACEABLE_CATALOG,
    SPAWN_RULES,
    WALL_SEGMENT_APPEARANCE,
    WALL_SEGMENT_RESREF,
    build_default_dialogue_tree,
    build_repute_fac_bytes,
    compile_dialogue_tree_to_dlg,
    default_module_factions,
)

DEFAULT_LM_ENDPOINTS = [
    {"label": "LAN LM Studio (192.168.4.152)", "url": "http://192.168.4.152:1234/v1"},
    {"label": "Localhost LM Studio (127.0.0.1)", "url": "http://127.0.0.1:1234/v1"},
]

DEFAULT_SYSTEM_PROMPT = (
    "You are an expert Neverwinter Nights 2: Enhanced Edition Dungeon Master and level designer. "
    "Output ONLY valid JSON matching the requested room-graph schema. Do not include markdown fences "
    "or explanatory prose outside the JSON object."
)

# Room Archetype Library with NWN2 lighting, music, ambience, and encounter style rules
ROOM_ARCHETYPES: List[Dict[str, Any]] = [
    {"id": "entrance", "name": "Entrance Hall", "mode": "both", "color": "#5f8ca8", "lightColor": "#ffd8a8", "flicker": 1, "musicDay": 103, "ambient": 15, "density": "medium", "props": ["Torch Sconces", "Stone Pillars", "Banner", "Signpost"]},
    {"id": "combat_arena", "name": "Combat Arena", "mode": "dungeon", "color": "#b84040", "lightColor": "#ff9e64", "flicker": 1, "musicDay": 40, "ambient": 14, "density": "low", "props": ["Weapon Racks", "Brazier", "Broken Pillars", "Barricade"]},
    {"id": "boss_chamber", "name": "Boss Chamber", "mode": "dungeon", "color": "#8f1d24", "lightColor": "#ff5959", "flicker": 1, "musicDay": 40, "ambient": 14, "density": "medium", "props": ["Obsidian Dais", "Ritual Brazier", "Throne", "Banner"]},
    {"id": "treasure_vault", "name": "Treasure Vault", "mode": "dungeon", "color": "#d9ae5f", "lightColor": "#ffe484", "flicker": 0, "musicDay": 21, "ambient": 15, "density": "high", "props": ["Gilded Chest", "Gold Piles", "Display Case", "Locked Strongbox"]},
    {"id": "trap_corridor", "name": "Trap Corridor", "mode": "dungeon", "color": "#c9852e", "lightColor": "#ffb36b", "flicker": 1, "musicDay": 21, "ambient": 14, "density": "low", "props": ["Pressure Plates", "Rubble", "Wall Sconce", "Skeletal Remains"]},
    {"id": "shrine", "name": "Shrine / Temple", "mode": "both", "color": "#6aa8d6", "lightColor": "#cceeff", "flicker": 0, "musicDay": 103, "ambient": 15, "density": "medium", "props": ["Altar", "Candles", "Statue", "Prayer Benches"]},
    {"id": "library", "name": "Arcane Library", "mode": "both", "color": "#7b68b8", "lightColor": "#d2b8ff", "flicker": 0, "musicDay": 21, "ambient": 15, "density": "high", "props": ["Bookshelves", "Lectern", "Scroll Rack", "Study Desk"]},
    {"id": "wizard_lab", "name": "Wizard's Laboratory", "mode": "both", "color": "#9b59b6", "lightColor": "#c39bd3", "flicker": 1, "musicDay": 21, "ambient": 14, "density": "high", "props": ["Alchemy Table", "Arcane Circle", "Crystal Orb", "Potion Shelves"]},
    {"id": "prison", "name": "Prison Cell Block", "mode": "dungeon", "color": "#64707d", "lightColor": "#9ab3c9", "flicker": 1, "musicDay": 21, "ambient": 14, "density": "medium", "props": ["Iron Bars", "Chains", "Straw Cot", "Guard Table"]},
    {"id": "armory", "name": "Armory & Barracks", "mode": "both", "color": "#8c6d46", "lightColor": "#ffd194", "flicker": 1, "musicDay": 103, "ambient": 15, "density": "high", "props": ["Weapon Racks", "Armor Stands", "Anvil", "Footlockers"]},
    {"id": "tavern", "name": "Tavern Common Room", "mode": "city", "color": "#c98a3b", "lightColor": "#ffca7a", "flicker": 1, "musicDay": 103, "ambient": 15, "density": "high", "props": ["Bar Counter", "Kegs", "Tables & Chairs", "Hearth"]},
    {"id": "market_plaza", "name": "Market Plaza", "mode": "city", "color": "#3a8f63", "lightColor": "#fff1cc", "flicker": 0, "musicDay": 103, "ambient": 15, "density": "high", "props": ["Market Stalls", "Crates", "Stone Well", "Lantern Posts"]},
    {"id": "throne_room", "name": "Throne / Keep Hall", "mode": "city", "color": "#b8860b", "lightColor": "#ffe6a3", "flicker": 0, "musicDay": 103, "ambient": 15, "density": "medium", "props": ["High Throne", "Tapestries", "Marble Columns", "Braziers"]},
    {"id": "rest_sanctuary", "name": "Rest Sanctuary", "mode": "both", "color": "#4ea885", "lightColor": "#b8f2d8", "flicker": 0, "musicDay": 103, "ambient": 15, "density": "low", "props": ["Campfire", "Bedrolls", "Supply Crates", "Healing Font"]},
]

ARCHETYPE_BY_ID = {a["id"]: a for a in ROOM_ARCHETYPES}

THEME_CREATURE_POOLS = {
    "undead": ["c_skeleton", "c_skeleton7", "c_lich", "c_demilich"],
    "dwarven": ["c_goblin", "c_orc", "c_orcchief", "c_claygolem"],
    "cave": ["c_goblin", "c_orc", "c_felltroll", "c_blackdragon"],
    "sewer": ["c_goblin", "c_drowned", "c_felltroll", "c_orc"],
    "elemental": ["c_claygolem", "c_stonegolem", "c_balor", "c_reddragon"],
    "city": ["c_halforc", "c_drow", "c_orc", "c_orccleric"],
}


# Ring buffer of recent LM Studio AI transactions for live diagnostics
AI_TRANSACTION_LOG: deque = deque(maxlen=60)


def record_ai_transaction(entry: Dict[str, Any]) -> None:
    AI_TRANSACTION_LOG.appendleft(
        {
            "timestamp": datetime.datetime.now().strftime("%H:%M:%S"),
            **entry,
        }
    )


def get_ai_transactions() -> List[Dict[str, Any]]:
    return list(AI_TRANSACTION_LOG)


def clear_ai_transactions() -> None:
    AI_TRANSACTION_LOG.clear()


def test_lm_studio(base_url: str, api_key: str = "lm-studio", timeout: float = 6.0) -> Dict[str, Any]:
    url = base_url.rstrip("/") + "/models"
    t0 = time.perf_counter()
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {api_key or 'lm-studio'}"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        dt = round(time.perf_counter() - t0, 2)
        models = [m.get("id") for m in data.get("data", []) if m.get("id")]
        rec_model = pick_best_lm_model(models)
        record_ai_transaction(
            {
                "action": "Test Connection",
                "status": "OK",
                "endpoint": base_url,
                "model": rec_model or ", ".join(models[:3]) or "(none)",
                "durationSec": dt,
                "promptTokens": 0,
                "completionTokens": 0,
                "tokensPerSec": 0.0,
                "error": "",
                "detail": f"Found {len(models)} loaded model(s). Recommended: {rec_model or 'auto'}.",
            }
        )
        return {"ok": True, "url": base_url, "models": models, "recommendedModel": rec_model}
    except Exception as exc:
        dt = round(time.perf_counter() - t0, 2)
        record_ai_transaction(
            {
                "action": "Test Connection",
                "status": "ERROR",
                "endpoint": base_url,
                "model": "",
                "durationSec": dt,
                "promptTokens": 0,
                "completionTokens": 0,
                "tokensPerSec": 0.0,
                "error": str(exc),
                "detail": f"GET {url} failed.",
            }
        )
        return {"ok": False, "url": base_url, "models": [], "error": str(exc)}


def pick_best_lm_model(models: List[str]) -> str:
    """Rank available LM Studio models and pick the best chat/RPG JSON planner automatically."""
    if not models:
        return ""
    skip_tokens = ("embed", "nomic", "bge-", "rerank", "whisper", "tts", "clip")
    candidates = [m for m in models if not any(t in m.lower() for t in skip_tokens)]
    if not candidates:
        candidates = list(models)

    def _score(name: str) -> int:
        low = name.lower()
        score = 50
        if "qwen3" in low and ("30b" in low or "a3b" in low):
            score += 100  # Fast MoE + strong JSON & Forgotten Realms prose
        elif "qwen2.5" in low and ("32b" in low or "72b" in low):
            score += 92
        elif "qwen3" in low and ("27b" in low or "32b" in low):
            score += 90
        elif "gemma-3-27b" in low or "gemma3-27b" in low or ("gemma" in low and "27b" in low):
            score += 86
        elif any(sz in low for sz in ("70b", "32b", "30b", "27b", "24b")):
            score += 80
        elif any(sz in low for sz in ("22b", "14b", "12b")):
            score += 68
        elif any(sz in low for sz in ("9b", "8b", "7b")):
            score += 55
        elif any(sz in low for sz in ("4b", "3b", "2b")):
            score += 35
        if "instruct" in low or "chat" in low:
            score += 6
        if "vl-" in low or "-vl" in low:
            score -= 22  # Prefer text/reasoning models over tiny vision-only models
        if "@" in name:
            score -= 10  # Prefer clean base identifier when both base and @quant exist
        return score

    ranked = sorted(candidates, key=_score, reverse=True)
    return ranked[0]


_CREATIVE_RNG = random.SystemRandom()
_RECENT_VILLAINS: List[str] = []

_BANNED_AI_CLICHES = (
    "Grand Archon",
    "Archon",
    "Obsidian Seal",
    "Shadow Syndicate",
    "Lord Malakor",
    "Vaelor",
    "planar rift",
)

_VILLAIN_TITLES = [
    "Ironmatron", "Dredge-Captain", "Bonewright", "Cinder-Duchess", "Houndmaster",
    "Glass-Alchemist", "Tide-Reaver", "Plague-Cantor", "Ruin-Warden", "Oathbreaker",
    "Salt-Baroness", "Gloom-Tinkerer", "Frost-Bailiff", "Ash-Scribe", "Hex-Butcher",
    "Coin-Vicar", "Dusk-Executioner", "Toll-Warlord", "Relic-Broker", "Silt-Prophet",
    "Bell-Ringer", "Forge-Tyrant", "Blight-Matriarch", "Sable-Quartermaster",
]

_VILLAIN_GIVEN_NAMES = [
    "Vexra", "Korvath", "Selene", "Maelis", "Thorgar", "Orin", "Nym", "Brynn",
    "Kaelen", "Irya", "Fen", "Torin", "Morwen", "Drax", "Hester", "Bram",
    "Ysolde", "Garrick", "Tamsin", "Rurik", "Sable", "Lothar", "Nadia", "Oskar",
]

_VILLAIN_ARCHETYPES = [
    "a corrupt guild-banker foreclosing on souls and relics",
    "an exiled pirate commodore running a subterranean smuggling empire",
    "a manic clockwork artificer animating war-golems from scrap",
    "a fungal druid-matriarch reclaiming stone halls with spore-beasts",
    "a disgraced paladin-bailiff enforcing twisted martial law",
    "a cursed royal mint-master forging blood-gold coins",
    "a ruthless beast-taming warlord breeding subterranean hounds",
    "a sunken lich-navigator obsessed with charting lost sea-routes",
    "an alchemical smuggler-baroness brewing volatile fire-oils",
    "a rival theatre-master & assassin running a masked syndicate",
    "an obsessed antiquarian collector hoarding living statues",
    "a frost-bitten mercenary captain holding hostages for ransom",
    "a blind bell-founder whose cursed chimes enthrall the garrison",
    "a dwarven siege-engineer who betrayed his own clan for black powder",
    "a fey-touched tax collector demanding memories instead of coin",
    "a plague-doctor apothecary testing mutagens on captured sellswords",
]

_STORY_TWISTS = [
    "a double-cross inside the allied watch is feeding the villain patrol schedules",
    "rising subterranean floodwaters or toxic vents threaten to seal the lower wing",
    "the villain is hosting a secret black-market auction for the stolen relic tonight",
    "a splinter faction of the villain's own lieutenants is plotting a mutiny inside",
    "the captive actually knows a hidden flaw in the villain's defenses",
    "a cursed contract loophole forces the villain to honor parleys if challenged correctly",
    "two rival enemy gangs are fighting each other in the middle chambers",
    "the 'stolen treasure' is actually a dormant construct waking up room by room",
    "forged orders lured the local guard into an ambush just before the party arrived",
    "the dungeon's ancient security wards attack anyone carrying unmarked iron",
    "the villain believes they are preventing an even worse catastrophe",
    "a disgruntled smuggler inside the dungeon will trade safe passage for coin or mercy",
]

_STORY_TONES = [
    "Gritty Sword-and-Sorcery Noir",
    "High-Seas Swashbuckling & Smuggler Intrigue",
    "Dwarven Industrial Siege & Black Powder",
    "Gothic Mystery & Cursed Lineage",
    "Fey-Touched Folk Horror",
    "Mercenary Heist Gone Wrong",
    "Frontier Survival & Monster Hunt",
    "Political Conspiracy & Guild Warfare",
]


def _remember_villain(name: str) -> None:
    clean = str(name or "").strip()
    if not clean or len(clean) < 3:
        return
    low = clean.lower()
    if any(b.lower() in low for b in _BANNED_AI_CLICHES):
        return
    if clean not in _RECENT_VILLAINS:
        _RECENT_VILLAINS.append(clean)
        if len(_RECENT_VILLAINS) > 16:
            del _RECENT_VILLAINS[0]


def _random_villain_name(evil_faction: str = "", seed: Optional[int] = None) -> str:
    rng = random.Random(seed) if seed is not None else _CREATIVE_RNG
    recent_low = {v.lower() for v in _RECENT_VILLAINS}
    for _ in range(12):
        title = rng.choice(_VILLAIN_TITLES)
        given = rng.choice(_VILLAIN_GIVEN_NAMES)
        cand = f"{title} {given}"
        if cand.lower() not in recent_low:
            _remember_villain(cand)
            return cand
    return f"{rng.choice(_VILLAIN_TITLES)} {rng.choice(_VILLAIN_GIVEN_NAMES)}"


def _build_creativity_directive(seed: Optional[int] = None) -> str:
    rng = random.Random(seed) if seed is not None else _CREATIVE_RNG
    arch = rng.choice(_VILLAIN_ARCHETYPES)
    twist = rng.choice(_STORY_TWISTS)
    tone = rng.choice(_STORY_TONES)
    recent_str = ", ".join(_RECENT_VILLAINS[-10:]) if _RECENT_VILLAINS else "none yet"
    banned_str = ", ".join(_BANNED_AI_CLICHES)
    return (
        f"CREATIVE VARIANCE DIRECTIVE (Token #{rng.randint(1000, 999999)}):\n"
        f"- Tone: {tone}\n"
        f"- Villain Concept Inspiration: {arch} (give them a memorable, grounded, original name + epithet — NEVER use '{banned_str}')\n"
        f"- Story Twist Inspiration: {twist}\n"
        f"- STRICT ANTI-REPETITION: Do NOT reuse any of these previously used villains or clichés: {banned_str}; {recent_str}.\n"
    )


def call_lm_studio_chat(
    *,
    base_url: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.7,
    max_tokens: int = 2400,
    stop: Optional[List[str]] = None,
    api_key: str = "lm-studio",
    timeout: float = 180.0,
    action_label: str = "AI Chat",
    creative_diversity: bool = False,
) -> Tuple[Optional[str], Optional[str]]:
    resolved_model = (model or "").strip()
    is_anthropic = "anthropic.com" in base_url.lower()
    is_azure = "openai.azure.com" in base_url.lower()
    is_commercial = is_anthropic or is_azure or any(h in base_url.lower() for h in ("openai.com", "googleapis.com", "openrouter.ai", "googleapis"))

    if not is_commercial and (not resolved_model or resolved_model == "local-model"):
        probe = test_lm_studio(base_url, api_key=api_key, timeout=4.0)
        if probe.get("ok") and probe.get("recommendedModel"):
            resolved_model = str(probe["recommendedModel"])
        elif probe.get("ok") and probe.get("models"):
            resolved_model = str(probe["models"][0])

    t0 = time.perf_counter()
    eff_temp = float(temperature)
    if creative_diversity:
        eff_temp = max(eff_temp, 0.85)

    if is_anthropic:
        url = base_url.rstrip("/") + ("/messages" if not base_url.rstrip("/").endswith("/messages") else "")
        payload: Dict[str, Any] = {
            "model": resolved_model or "claude-3-5-sonnet-latest",
            "max_tokens": int(max_tokens),
            "temperature": round(min(1.0, eff_temp), 2),
            "system": system_prompt or DEFAULT_SYSTEM_PROMPT,
            "messages": [{"role": "user", "content": user_prompt}],
        }
        headers = {
            "Content-Type": "application/json",
            "x-api-key": api_key or "",
            "anthropic-version": "2023-06-01",
        }
    else:
        url = base_url.rstrip("/") + ("" if base_url.rstrip("/").endswith("/chat/completions") else "/chat/completions")
        payload = {
            "model": resolved_model or "local-model",
            "messages": [
                {"role": "system", "content": system_prompt or DEFAULT_SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": round(min(1.2, eff_temp), 2),
            "max_tokens": int(max_tokens),
        }
        if creative_diversity and not is_commercial:
            payload["top_p"] = 0.92
            payload["presence_penalty"] = 0.45
            payload["frequency_penalty"] = 0.35
            payload["seed"] = _CREATIVE_RNG.randint(1, 2_000_000_000)
        if stop:
            cleaned = [s for s in stop if s]
            if cleaned:
                payload["stop"] = cleaned
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key or 'lm-studio'}",
        }
        if is_azure and api_key:
            headers["api-key"] = api_key

    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw_body = resp.read().decode("utf-8", errors="replace")
            body = json.loads(raw_body)
        dt = max(0.01, time.perf_counter() - t0)
        if is_anthropic:
            blocks = body.get("content") or []
            text = "".join(str(b.get("text", "")) for b in blocks if isinstance(b, dict) and b.get("type") == "text")
            usage = body.get("usage") or {}
            ptok = int(usage.get("input_tokens") or 0)
            ctok = int(usage.get("output_tokens") or max(1, len(text) // 4))
        else:
            msg = body["choices"][0]["message"]
            text = msg.get("content") or msg.get("reasoning_content") or ""
            usage = body.get("usage") or {}
            ptok = int(usage.get("prompt_tokens") or 0)
            ctok = int(usage.get("completion_tokens") or max(1, len(text) // 4))
        tps = round(ctok / dt, 1)
        used_model = body.get("model") or model or "local-model"
        record_ai_transaction(
            {
                "action": action_label,
                "status": "OK",
                "endpoint": base_url,
                "model": used_model,
                "durationSec": round(dt, 2),
                "promptTokens": ptok,
                "completionTokens": ctok,
                "tokensPerSec": tps,
                "error": "",
                "detail": text[:240].replace("\n", " "),
            }
        )
        return text, None
    except urllib.error.HTTPError as exc:
        dt = round(time.perf_counter() - t0, 2)
        err_body = ""
        try:
            err_body = exc.read().decode("utf-8", errors="replace")[:400]
        except Exception:
            pass
        err_msg = f"HTTP {exc.code} {exc.reason}: {err_body or str(exc)}"
        record_ai_transaction(
            {
                "action": action_label,
                "status": "ERROR",
                "endpoint": base_url,
                "model": model or "local-model",
                "durationSec": dt,
                "promptTokens": 0,
                "completionTokens": 0,
                "tokensPerSec": 0.0,
                "error": err_msg,
                "detail": f"POST {url} returned HTTP {exc.code}",
            }
        )
        return None, err_msg
    except Exception as exc:
        dt = round(time.perf_counter() - t0, 2)
        err_msg = f"{type(exc).__name__}: {exc}"
        record_ai_transaction(
            {
                "action": action_label,
                "status": "ERROR",
                "endpoint": base_url,
                "model": model or "local-model",
                "durationSec": dt,
                "promptTokens": 0,
                "completionTokens": 0,
                "tokensPerSec": 0.0,
                "error": err_msg,
                "detail": f"POST {url} failed after {dt}s",
            }
        )
        return None, err_msg


def _extract_json_block(raw_text: str) -> Optional[Dict[str, Any]]:
    if not raw_text:
        return None
    s = raw_text.strip()
    # Strip ```json ... ``` fences if present
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", s, flags=re.DOTALL)
    if m:
        s = m.group(1)
    else:
        first = s.find("{")
        last = s.rfind("}")
        if first != -1 and last > first:
            s = s[first : last + 1]
    try:
        obj = json.loads(s)
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def _safe_int(val: Any, default: int = 0) -> int:
    if val is None or val == "":
        return default
    try:
        return int(float(val))
    except Exception:
        return default


_FEMALE_TITLES = {
    "lady", "duchess", "baroness", "countess", "queen", "princess", "empress",
    "priestess", "sorceress", "enchantress", "witch", "matron", "mother",
    "sister", "dame", "mistress", "madam", "madame", "barmaid", "waitress",
    "maiden", "valkyrie", "heroine", "huntress", "abbess", "widow",
    "archduchess", "marquise", "viscountess", "oracle", "seeress",
}
_MALE_TITLES = {
    "lord", "duke", "baron", "count", "king", "prince", "emperor",
    "priest", "father", "brother", "sir", "master", "mister", "barman",
    "squire", "abbot", "patriarch", "warlord", "archduke", "marquis", "viscount",
}
_FEMALE_NAMES = {
    "aribeth", "lyra", "seraphina", "vaelora", "elara", "nyssa", "mira",
    "isolde", "selene", "aria", "freya", "cassandra", "morgana", "elena",
    "sylva", "valeria", "linu", "qara", "neeshka", "elannee", "safiya",
    "kaelyn", "marta", "brenna", "helena", "clara", "astrid", "rowena",
    "lilith", "vespera", "celeste", "aurelia", "talia", "nadia", "vivienne",
}


def infer_npc_gender(name: str, role: str = "", explicit_gender: Any = "") -> int:
    """Return NWN2 Gender ID (1 = Female, 0 = Male) honoring titles like Lady/Lord,
    roles like waitress/matron, explicit gender settings, and common Forgotten Realms names."""
    eg = str(explicit_gender or "").strip().lower()
    if eg in ("female", "f", "1", "woman"):
        return 1
    if eg in ("male", "m", "0", "man"):
        return 0
    tokens = [t.strip(".,'\"():;-") for t in f"{name} {role}".lower().split()]
    for tok in tokens:
        if tok in _FEMALE_TITLES or tok in _FEMALE_NAMES:
            return 1
    for tok in tokens:
        if tok in _MALE_TITLES:
            return 0
    return 0


def _strip_room_number_suffix(name: str) -> str:
    """Remove distracting parenthetical numbers like '(2)' or '(Q4,5)' from narrative room names."""
    s = str(name or "").strip()
    s = re.sub(r"\s*\((?:Q?\d+(?:,\d+)?)\)\s*$", "", s).strip()
    return s or "Chamber"


def _clean_english_module_folder(title: str) -> str:
    """Turn an AI or user adventure title into a clean, English-friendly NWN2:EE module folder name."""
    t = str(title or "").strip()
    # Replace colons/slashes with readable separator
    t = t.replace(":", " - ").replace("/", " - ").replace("\\", " - ")
    # Remove any legacy Proc_ prefix or underscores
    if t.lower().startswith("proc_"):
        t = t[5:]
    t = t.replace("_", " ")
    # Keep only safe, clean English title characters
    t = "".join(ch for ch in t if ch.isalnum() or ch in (" ", "-", "'"))
    t = " ".join(t.split()).strip(" -'")
    if not t:
        return "Forged Adventure"
    if len(t) > 48:
        # Trim cleanly at a word boundary
        t = t[:48].rsplit(" ", 1)[0].strip(" -'") or t[:48].strip()
    return t


def _pick_creature_pool(theme: str, faction: str) -> List[str]:
    low = f"{theme} {faction}".lower()
    for key, pool in THEME_CREATURE_POOLS.items():
        if key in low:
            return pool
    return ["c_goblin", "c_orc", "c_skeleton", "c_orcchief"]


def generate_deterministic_plan(params: Dict[str, Any], locked_rooms: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """Deterministic seeded procedural room-graph generator (also serves as LM Studio fallback)."""
    mode = str(params.get("mode", "dungeon"))
    theme = str(params.get("theme", "Ruined Dwarven Fortress")).strip() or "Ruined Dwarven Fortress"
    room_count = max(1, min(20, int(params.get("roomCount", 7))))
    levels = max(1, min(3, int(params.get("levels", 1))))
    difficulty = max(1, min(20, int(params.get("difficulty", 5))))
    faction = str(params.get("faction", "Ironfang Raiders")).strip() or "Ironfang Raiders"
    treasure = str(params.get("treasure", "Standard")).strip()
    hooks = str(params.get("storyHooks", "")).strip()
    raw_seed = params.get("seed")
    seed_val = "" if raw_seed is None else str(raw_seed).strip()
    if seed_val.lower() in ("none", "null", "auto", "random"):
        seed_val = ""
    if seed_val.isdigit():
        seed_int = int(seed_val)
    elif seed_val:
        seed_int = sum(ord(c) * (i + 1) for i, c in enumerate(seed_val)) % 900000 + 100000
    else:
        # Fresh cryptographic seed every single run so dungeons never repeat!
        seed_int = random.SystemRandom().randint(100000, 999999)
    rng = random.Random(seed_int)

    locked_by_id = {r["id"]: r for r in (locked_rooms or []) if r.get("locked")}

    if mode == "room":
        room_count = 1
        chosen_arch = str(params.get("archetype", "tavern"))
        archetypes_seq = [chosen_arch if chosen_arch in ARCHETYPE_BY_ID else "tavern"]
    elif mode == "city":
        city_pool = ["market_plaza", "tavern", "shrine", "armory", "throne_room", "library", "wizard_lab", "rest_sanctuary"]
        archetypes_seq = ["entrance"] + [rng.choice(city_pool) for _ in range(max(0, room_count - 1))]
    else:
        dung_pool = ["combat_arena", "trap_corridor", "armory", "prison", "library", "shrine", "wizard_lab", "rest_sanctuary", "treasure_vault"]
        archetypes_seq = ["entrance"]
        for i in range(1, room_count):
            if i == room_count - 1 and room_count >= 3:
                archetypes_seq.append("boss_chamber")
            elif i == room_count - 2 and room_count >= 4:
                archetypes_seq.append("treasure_vault")
            else:
                archetypes_seq.append(rng.choice(dung_pool))

    pool = _pick_creature_pool(theme, faction)
    rooms: List[Dict[str, Any]] = []
    edges: List[Dict[str, Any]] = []

    # Place rooms cleanly on a serpentine (snake) grid so sequential corridors never cross diagonally
    cols = max(2, math.ceil(math.sqrt(room_count)))
    rows_cnt = max(1, math.ceil(room_count / cols))
    for i in range(room_count):
        rid = f"room_{i + 1}"
        if rid in locked_by_id:
            rooms.append(copy.deepcopy(locked_by_id[rid]))
            continue

        aid = archetypes_seq[i]
        arch = ARCHETYPE_BY_ID.get(aid, ROOM_ARCHETYPES[0])
        lvl_num = 1 + (i * levels) // max(1, room_count)
        gy = i // cols
        raw_gx = i % cols
        # Serpentine order: even rows left->right, odd rows right->left
        gx = raw_gx if (gy % 2 == 0) else (cols - 1 - raw_gx)
        # Evenly spread across safe NWN2 walkable bounds (X: 165..235, Y: 112..178)
        nwn_x = round(165.0 + (gx / max(1, cols - 1)) * 70.0, 1) if cols > 1 else 200.0
        nwn_y = round(114.0 + (gy / max(1, rows_cnt - 1)) * 62.0, 1) if rows_cnt > 1 else 145.0

        encounters = []
        if aid in ("combat_arena", "boss_chamber", "trap_corridor", "prison", "armory"):
            is_boss = aid == "boss_chamber"
            cr = min(20, difficulty + (3 if is_boss else 0))
            tmpl = pool[-1] if is_boss else rng.choice(pool[:-1] or pool)
            encounters.append(
                {
                    "name": f"{faction} {'Overlord' if is_boss else 'Vanguard'}",
                    "template": tmpl,
                    "cr": cr,
                    "count": 1 if is_boss else rng.randint(2, 3),
                    "role": "Boss" if is_boss else "Guard",
                    "faction": 1,
                    "behavior": "boss" if is_boss else "guard",
                    "spawnRule": "placed",
                }
            )

        loot = []
        if aid in ("treasure_vault", "boss_chamber", "armory", "wizard_lab", "library"):
            tier_bonus = 1 if treasure == "Low" else 3 if treasure == "Standard" else 5
            base_choices = [
                ("longsword", ["Runeblade", "Warblade", "Longsword", "Oathblade"]),
                ("ring", ["Signet", "Band", "Seal Ring", "Warded Ring"]),
                ("amulet", ["Medallion", "Talisman", "Amulet", "Reliquary"]),
                ("fullplate", ["Plate", "Aegis", "Hauberk", "Cuirass"]),
                ("towershield", ["Bulwark", "Aegis Shield", "Tower Shield", "Wardshield"]),
            ]
            b_key, b_nouns = base_choices[(i + seed_int) % len(base_choices)]
            theme_words = [w for w in re.sub(r"[^A-Za-z0-9 ]", "", theme).split() if w.lower() not in ("a", "an", "the", "of", "in", "on", "at", "to")]
            t_adj = theme_words[0] if theme_words else "Ancient"
            arch_adjs = {
                "treasure_vault": "Vault",
                "boss_chamber": "Sovereign",
                "armory": "Vanguard",
                "wizard_lab": "Arcane",
                "library": "Archivist",
            }
            prefix = arch_adjs.get(aid, t_adj) if i > 0 else t_adj
            noun = b_nouns[(i + seed_int // 7) % len(b_nouns)]
            loot.append(
                {
                    "name": f"{prefix} {noun} +{tier_bonus}",
                    "baseKey": b_key,
                    "enhancement": tier_bonus,
                    "value": tier_bonus * 3500,
                }
            )

        # Clean narrative room names (zero parenthetical numbers!)
        used_names = {r["name"] for r in rooms}
        base_rname = f"{theme} - Main Square" if (i == 0 and mode == "city") else (f"{theme} - {arch['name']}" if i == 0 else arch["name"])
        if base_rname in used_names:
            prefixes = ["Old", "East", "West", "Upper", "Shadowed", "Gilded", "Quiet", "Back-Alley"]
            for pfx in prefixes:
                cand = f"{pfx} {arch['name']}"
                if cand not in used_names:
                    base_rname = cand
                    break

        clean_desc_theme = re.sub(r"^(?:a|an|the)\s+", "", theme.strip(), flags=re.IGNORECASE).strip() or "forgotten"
        desc_lead = "An" if clean_desc_theme[:1].lower() in "aeiou" else "A"
        rooms.append(
            {
                "id": rid,
                "name": base_rname,
                "archetype": aid,
                "level": lvl_num,
                "locked": False,
                "x": nwn_x,
                "y": nwn_y,
                "gridX": gx,
                "gridY": gy,
                "description": f"{desc_lead} {clean_desc_theme.lower()} {arch['name'].lower()} shaped by {faction}.",
                "lighting": {"color": arch["lightColor"], "intensity": 1.0, "flicker": bool(arch["flicker"])},
                "audio": {"musicDay": arch["musicDay"], "musicBattle": 40, "ambient": arch["ambient"]},
                "props": list(ARCHETYPE_PLACEABLES.get(aid, ["brazier", "crates"])),
                "encounters": encounters,
                "loot": loot,
                "npc": (
                    {
                        "name": f"{faction} Emissary" if aid in ("tavern", "market_plaza", "shrine", "throne_room") else f"{theme.split()[0]} Chronicler",
                        "personality": f"Cautious local tied to {theme}",
                        "speakingStyle": "Measured, dramatic Forgotten Realms cadence",
                        "faction": 2,
                        "behavior": "quest_giver",
                        "dialogue": build_default_dialogue_tree(
                            f"{faction} Emissary" if aid in ("tavern", "market_plaza", "shrine", "throne_room") else f"{theme.split()[0]} Chronicler",
                            f"{arch['name']} ({i + 1})",
                            theme,
                            faction,
                            hooks,
                        ),
                    }
                    if aid in ("entrance", "tavern", "market_plaza", "shrine", "throne_room")
                    else None
                ),
            }
        )

    # Guarantee zero overlapping nodes via pairwise repulsion relaxation (preserves locked rooms)
    min_dist = 18.0
    for _ in range(12):
        for i in range(len(rooms)):
            for j in range(i + 1, len(rooms)):
                dx = rooms[j]["x"] - rooms[i]["x"]
                dy = rooms[j]["y"] - rooms[i]["y"]
                dist = math.hypot(dx, dy)
                if dist < min_dist:
                    if dist < 0.01:
                        dx, dy, dist = 1.0, 0.5, 1.12
                    push = (min_dist - dist) * 0.55
                    ux, uy = dx / dist, dy / dist
                    if not rooms[i].get("locked"):
                        rooms[i]["x"] = round(max(160.0, min(240.0, rooms[i]["x"] - ux * push)), 1)
                        rooms[i]["y"] = round(max(108.0, min(182.0, rooms[i]["y"] - uy * push)), 1)
                    if not rooms[j].get("locked"):
                        rooms[j]["x"] = round(max(160.0, min(240.0, rooms[j]["x"] + ux * push)), 1)
                        rooms[j]["y"] = round(max(108.0, min(182.0, rooms[j]["y"] + uy * push)), 1)

    # Connect rooms coherently:
    # - City mode: Room 1 is the open Exterior Square/Hub connecting directly to exterior buildings
    #   (Tavern, Armory, Shrine, Keep, Rest House), with optional back-alley/secret cellar links.
    # - Dungeon mode: Sequential progression + loops & secret passages.
    if mode == "city" and len(rooms) >= 3:
        hub_id = rooms[0]["id"]
        direct_count = min(len(rooms) - 1, 5)
        for i in range(1, direct_count + 1):
            edges.append({"from": hub_id, "to": rooms[i]["id"], "type": "corridor"})
        for i in range(direct_count + 1, len(rooms)):
            parent_idx = max(1, (i - direct_count) % direct_count + 1)
            ctype = "secret" if rooms[i]["archetype"] in ("treasure_vault", "prison", "boss_chamber") else "corridor"
            edges.append({"from": rooms[parent_idx]["id"], "to": rooms[i]["id"], "type": ctype})
        if len(rooms) >= 5:
            edges.append({"from": rooms[1]["id"], "to": rooms[-1]["id"], "type": "secret"})
    else:
        for i in range(len(rooms) - 1):
            same_lvl = rooms[i]["level"] == rooms[i + 1]["level"]
            conn_type = "stairs" if not same_lvl else ("secret" if rooms[i + 1]["archetype"] == "treasure_vault" else "corridor")
            edges.append({"from": rooms[i]["id"], "to": rooms[i + 1]["id"], "type": conn_type})
        if len(rooms) >= 5:
            edges.append({"from": rooms[1]["id"], "to": rooms[-2]["id"], "type": "secret"})

    clean_title = " ".join(theme.split()).strip() or "Forged Adventure"
    return {
        "schemaVersion": "1.0",
        "generator": "deterministic_fallback",
        "mode": mode,
        "moduleName": clean_title[:64],
        "moduleFolder": _clean_english_module_folder(clean_title),
        "theme": theme,
        "difficulty": difficulty,
        "levels": levels,
        "faction": faction,
        "factions": default_module_factions(faction),
        "treasure": treasure,
        "seed": seed_int,
        "storyHooks": hooks or f"Uncover the secrets of {theme} and confront {faction}.",
        "rooms": rooms,
        "edges": edges,
    }


def generate_plan_with_lm_studio(
    params: Dict[str, Any],
    ai_cfg: Dict[str, Any],
    locked_rooms: Optional[List[Dict[str, Any]]] = None,
    feedback: str = "",
) -> Dict[str, Any]:
    """Ask LM Studio for a structured room-graph JSON plan; merge locked rooms and fall back cleanly on error."""
    base_plan = generate_deterministic_plan(params, locked_rooms=locked_rooms)
    if not ai_cfg.get("useAi", True):
        base_plan["aiNote"] = "Generated in Deterministic Seeded mode (AI disabled)."
        return base_plan

    locked_ids = [r["id"] for r in (locked_rooms or []) if r.get("locked")]
    creativity_block = _build_creativity_directive()
    prompt = (
        f"Design a Neverwinter Nights 2: Enhanced Edition {params.get('mode', 'dungeon')} plan.\n"
        f"Theme: {params.get('theme')}\n"
        f"Rooms: {params.get('roomCount', 7)}, Levels: {params.get('levels', 1)}, Difficulty CR: {params.get('difficulty', 5)}\n"
        f"Primary Faction: {params.get('faction')}, Treasure: {params.get('treasure')}\n"
        f"Story Hooks: {params.get('storyHooks', '')}\n"
        f"{creativity_block}\n"
        f"{('User Refinement Feedback: ' + feedback + chr(10)) if feedback else ''}"
        f"{('Keep these locked room IDs unchanged: ' + ', '.join(locked_ids) + chr(10)) if locked_ids else ''}"
        f"Valid archetype IDs: {[a['id'] for a in ROOM_ARCHETYPES]}\n"
        "Return ONLY JSON with keys: moduleName (evocative 2-6 word English fantasy adventure title in Title Case, no underscores or prefixes), storyHooks (string), rooms (array of objects with "
        "id, name, archetype, level, description, props (string[]), encounters (array of {name, cr, count, role}), "
        "loot (array of {name, baseKey, enhancement, value}), npc ({name, personality, speakingStyle} or null))."
    )

    text, err = call_lm_studio_chat(
        base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
        model=str(ai_cfg.get("model", "")),
        system_prompt=str(ai_cfg.get("systemPrompt", DEFAULT_SYSTEM_PROMPT)),
        user_prompt=prompt,
        temperature=float(ai_cfg.get("temperature", 0.85)),
        max_tokens=int(ai_cfg.get("maxTokens", 2400)),
        stop=ai_cfg.get("stop") or [],
        api_key=str(ai_cfg.get("apiKey", "lm-studio")),
        action_label=f"Plan {str(params.get('mode', 'dungeon')).title()}",
        creative_diversity=True,
    )

    if err or not text:
        base_plan["aiNote"] = f"LM Studio unreachable ({err}) — used Deterministic Seeded Planner."
        return base_plan

    parsed = _extract_json_block(text)
    if not parsed or not isinstance(parsed.get("rooms"), list) or not parsed["rooms"]:
        base_plan["aiNote"] = "LM Studio returned non-JSON output — recovered cleanly with Deterministic Planner."
        return base_plan

    # Deterministically validate & overlay AI plan onto safe NWN2 coordinates/schema
    locked_map = {r["id"]: r for r in (locked_rooms or []) if r.get("locked")}
    pool = _pick_creature_pool(str(params.get("theme", "")), str(params.get("faction", "")))

    merged_rooms: List[Dict[str, Any]] = []
    for idx, base_r in enumerate(base_plan["rooms"]):
        rid = base_r["id"]
        if rid in locked_map:
            merged_rooms.append(copy.deepcopy(locked_map[rid]))
            continue
        ai_r = parsed["rooms"][idx] if idx < len(parsed["rooms"]) and isinstance(parsed["rooms"][idx], dict) else {}
        aid = str(ai_r.get("archetype", base_r["archetype"]))
        if aid not in ARCHETYPE_BY_ID:
            aid = base_r["archetype"]
        arch = ARCHETYPE_BY_ID[aid]

        encs = []
        for e in (ai_r.get("encounters") or base_r["encounters"]):
            if isinstance(e, dict) and e.get("name"):
                encs.append(
                    {
                        "name": str(e["name"])[:48],
                        "template": str(e.get("template") or (pool[-1] if aid == "boss_chamber" else pool[0])),
                        "cr": max(1, min(25, _safe_int(e.get("cr"), _safe_int(params.get("difficulty"), 5)))),
                        "count": max(1, min(6, _safe_int(e.get("count"), 1))),
                        "role": str(e.get("role") or "Enemy"),
                    }
                )

        loots = []
        for l in (ai_r.get("loot") or base_r["loot"]):
            if isinstance(l, dict) and l.get("name"):
                loots.append(
                    {
                        "name": str(l["name"])[:48],
                        "baseKey": str(l.get("baseKey") or "longsword"),
                        "enhancement": max(1, min(8, _safe_int(l.get("enhancement"), 2))),
                        "value": max(100, _safe_int(l.get("value"), 2500)),
                    }
                )

        merged_rooms.append(
            {
                **base_r,
                "name": str(ai_r.get("name") or base_r["name"])[:64],
                "archetype": aid,
                "description": str(ai_r.get("description") or base_r["description"])[:400],
                "lighting": {"color": arch["lightColor"], "intensity": 1.0, "flicker": bool(arch["flicker"])},
                "audio": {"musicDay": arch["musicDay"], "musicBattle": 40, "ambient": arch["ambient"]},
                "props": [str(p) for p in (ai_r.get("props") or arch["props"])][:8],
                "encounters": encs,
                "loot": loots,
                "npc": ai_r.get("npc") if isinstance(ai_r.get("npc"), dict) else base_r.get("npc"),
            }
        )

    base_plan["generator"] = "lm_studio"
    ai_title = str(parsed.get("moduleName") or base_plan["moduleName"]).strip()[:64]
    base_plan["moduleName"] = ai_title
    base_plan["moduleFolder"] = _clean_english_module_folder(ai_title)
    base_plan["storyHooks"] = str(parsed.get("storyHooks") or base_plan["storyHooks"])[:600]
    base_plan["rooms"] = merged_rooms
    base_plan["aiNote"] = f"Planned live by AI ({ai_cfg.get('model') or 'loaded model'}) + validated by deterministic NWN2 geometry engine."
    return base_plan


def _load_base_door_struct() -> Optional[GffStruct]:
    """Load a real NWN2:EE .UTD door blueprint from Data/templates.zip for Area Transition Doors."""
    if not ASSET_INDEX.data_dir:
        return None
    zp = ASSET_INDEX.data_dir / "templates.zip"
    if not zp.is_file():
        return None
    try:
        with zipfile.ZipFile(zp, "r") as zf:
            for entry in ("templates/plc_dc_basic01.UTD", "templates/plc_dc_basic02.UTD"):
                if entry in zf.namelist():
                    return parse_gff(zf.read(entry)).root
    except Exception:
        pass
    return None


def _build_clean_module_ifo_bytes(mod_name: str, entry_area: str = "pr_area_1") -> bytes:
    """Synthesize a 100% valid NWN2:EE module.IFO GFF from scratch — ZERO dependency on Fighting Arena!"""
    root = GffStruct(
        struct_id=0xFFFFFFFF,
        fields={
            "Mod_ID": GffField(GFF_VOID, uuid.uuid4().bytes),
            "Mod_MinGameVer": GffField(GFF_CEXOS_STRING, "1.23"),
            "Expansion_Pack": GffField(GFF_WORD, 7),
            "Mod_Name": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, mod_name)])),
            "Mod_Tag": GffField(GFF_CEXOS_STRING, "PROC_MODULE"),
            "Mod_Description": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, f"Procedurally forged NWN2:EE adventure: {mod_name}")])),
            "Mod_IsSaveGame": GffField(GFF_BYTE, 0),
            "Mod_Entry_Area": GffField(GFF_CRESREF, entry_area),
            "Mod_Entry_X": GffField(GFF_FLOAT, 20.0),
            "Mod_Entry_Y": GffField(GFF_FLOAT, 20.0),
            "Mod_Entry_Z": GffField(GFF_FLOAT, 0.0),
            "Mod_Entry_Dir_X": GffField(GFF_FLOAT, 0.0),
            "Mod_Entry_Dir_Y": GffField(GFF_FLOAT, 1.0),
            "Mod_Area_list": GffField(GFF_LIST, [GffStruct(struct_id=6, fields={"Area_Name": GffField(GFF_CRESREF, entry_area)})]),
            "Mod_Expan_List": GffField(GFF_LIST, []),
            "Mod_HakList": GffField(GFF_LIST, []),
            "Mod_CutSceneList": GffField(GFF_LIST, []),
            "Mod_GVar_List": GffField(GFF_LIST, []),
            "Mod_DawnHour": GffField(GFF_BYTE, 6),
            "Mod_DuskHour": GffField(GFF_BYTE, 18),
            "Mod_MinPerHour": GffField(GFF_BYTE, 2),
            "Mod_StartMonth": GffField(GFF_BYTE, 6),
            "Mod_StartDay": GffField(GFF_BYTE, 1),
            "Mod_StartHour": GffField(GFF_BYTE, 12),
            "Mod_StartYear": GffField(GFF_DWORD, 1374),
            "Mod_XPScale": GffField(GFF_BYTE, 10),
            "Mod_Creator_ID": GffField(GFF_INT, 2),
            "Mod_Version": GffField(GFF_DWORD, 3),
        },
    )
    return serialize_gff(GffFile("IFO ", "V3.2", root))


def _build_clean_module_jrl_bytes(plan: Optional[Dict[str, Any]] = None) -> bytes:
    """Compile a real NWN2:EE module.JRL Quest Journal with a 3-Act WoW-style story arc!"""
    if not isinstance(plan, dict) or not plan.get("rooms"):
        root = GffStruct(struct_id=0xFFFFFFFF, fields={"Categories": GffField(GFF_LIST, [])})
        return serialize_gff(GffFile("JRL ", "V3.2", root))

    rooms = plan.get("rooms") or []
    mod_name = str(plan.get("moduleName") or plan.get("theme") or "Forged Adventure")
    story = str(plan.get("storyHooks") or f"Explore {mod_name} and vanquish the looming threat.").strip()
    antag = str((plan.get("factions") or {}).get("evilFactionName") or plan.get("faction") or "Hostile Forces")
    boss_name = "The Final Overlord"
    if rooms and rooms[-1].get("encounters"):
        boss_name = str(rooms[-1]["encounters"][0].get("name") or boss_name)
    mb1 = next((e.get("name") for r in rooms[1:max(2, len(rooms)//2)] for e in (r.get("encounters") or []) if r.get("isMiniBoss")), f"{antag} Vanguard Captain")
    mb2 = next((e.get("name") for r in rooms[max(2, len(rooms)//2):-1] for e in (r.get("encounters") or []) if r.get("isMiniBoss")), f"{antag} Inner Commander")

    entries = [
        GffStruct(
            struct_id=0,
            fields={
                "ID": GffField(GFF_DWORD, 10),
                "End": GffField(GFF_WORD, 0),
                "Text": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, f"Act I — The Outer Wing: {story[:280]} Speak with your ally at the entrance and break through {mb1}.")])),
            },
        ),
        GffStruct(
            struct_id=0,
            fields={
                "ID": GffField(GFF_DWORD, 20),
                "End": GffField(GFF_WORD, 0),
                "Text": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, f"Act II — The Inner Sanctum: Push deeper into {mod_name}, aid any trapped allies, claim the enchanted vault relics, and defeat {mb2}.")])),
            },
        ),
        GffStruct(
            struct_id=0,
            fields={
                "ID": GffField(GFF_DWORD, 30),
                "End": GffField(GFF_WORD, 1),
                "Text": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, f"Act III — Final Reckoning: Confront {boss_name} in the deepest sanctum of {mod_name} and end the reign of {antag}.")])),
            },
        ),
    ]
    cat = GffStruct(
        struct_id=0,
        fields={
            "Tag": GffField(GFF_CEXOS_STRING, "QST_MAIN_ARC"),
            "Name": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, mod_name)])),
            "Comment": GffField(GFF_CEXOS_STRING, "3-Act Procedural Quest Thread generated by NWN2 EE DM Forge"),
            "Priority": GffField(GFF_DWORD, 1),
            "XP": GffField(GFF_DWORD, max(500, int(plan.get("difficulty", 8) or 8) * 250)),
            "Picture": GffField(GFF_WORD, 0),
            "EntryList": GffField(GFF_LIST, entries),
        },
    )
    root = GffStruct(struct_id=0xFFFFFFFF, fields={"Categories": GffField(GFF_LIST, [cat])})
    return serialize_gff(GffFile("JRL ", "V3.2", root))


def _make_proto_waypoint() -> GffStruct:
    return GffStruct(
        struct_id=5,
        fields={
            "Appearance": GffField(GFF_BYTE, 4),
            "LinkedTo": GffField(GFF_CEXOS_STRING, ""),
            "TemplateResRef": GffField(GFF_CRESREF, "nw_waypoint001"),
            "Tag": GffField(GFF_CEXOS_STRING, "PROC_WP"),
            "LocalizedName": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, "Waypoint")])),
            "Description": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, "")])),
            "HasMapNote": GffField(GFF_BYTE, 1),
            "MapNote": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, "Chamber")])),
            "MapNoteEnabled": GffField(GFF_BYTE, 1),
            "XPosition": GffField(GFF_FLOAT, 20.0),
            "YPosition": GffField(GFF_FLOAT, 20.0),
            "ZPosition": GffField(GFF_FLOAT, 0.0),
            "XOrientation": GffField(GFF_FLOAT, 0.0),
            "YOrientation": GffField(GFF_FLOAT, 1.0),
            "GUID": GffField(GFF_VOID, uuid.uuid4().bytes),
        },
    )


def _make_proto_placeable() -> GffStruct:
    return GffStruct(
        struct_id=9,
        fields={
            "AnimationState": GffField(GFF_BYTE, 0),
            "Appearance": GffField(GFF_DWORD, 750),
            "AutoRemoveKey": GffField(GFF_BYTE, 0),
            "Bearing": GffField(GFF_FLOAT, 0.0),
            "CloseLockDC": GffField(GFF_BYTE, 0),
            "CurrentHP": GffField(GFF_SHORT, 15),
            "Description": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, "A sturdy iron-bound chest.")])),
            "DisarmDC": GffField(GFF_BYTE, 15),
            "Faction": GffField(GFF_DWORD, 1),
            "Fort": GffField(GFF_BYTE, 16),
            "HP": GffField(GFF_SHORT, 15),
            "Hardness": GffField(GFF_BYTE, 5),
            "HasInventory": GffField(GFF_BYTE, 1),
            "Interruptable": GffField(GFF_BYTE, 1),
            "ItemList": GffField(GFF_LIST, []),
            "KeyName": GffField(GFF_CEXOS_STRING, ""),
            "KeyRequired": GffField(GFF_BYTE, 0),
            "LocName": GffField(GFF_CEXOLOC_STRING, GffLocString(-1, [(0, "Strongbox")])),
            "Lockable": GffField(GFF_BYTE, 0),
            "Locked": GffField(GFF_BYTE, 0),
            "OpenLockDC": GffField(GFF_BYTE, 0),
            "Plot": GffField(GFF_BYTE, 0),
            "PortraitId": GffField(GFF_WORD, 420),
            "Ref": GffField(GFF_BYTE, 0),
            "Static": GffField(GFF_BYTE, 0),
            "Tag": GffField(GFF_CEXOS_STRING, "PR_CHEST"),
            "TemplateResRef": GffField(GFF_CRESREF, "plc_mc_chest01"),
            "TrapDetectDC": GffField(GFF_BYTE, 0),
            "TrapDetectable": GffField(GFF_BYTE, 1),
            "TrapDisarmable": GffField(GFF_BYTE, 1),
            "TrapFlag": GffField(GFF_BYTE, 0),
            "TrapOneShot": GffField(GFF_BYTE, 1),
            "TrapType": GffField(GFF_BYTE, 0),
            "Type": GffField(GFF_BYTE, 0),
            "Useable": GffField(GFF_BYTE, 1),
            "Will": GffField(GFF_BYTE, 0),
            "X": GffField(GFF_FLOAT, 20.0),
            "Y": GffField(GFF_FLOAT, 20.0),
            "Z": GffField(GFF_FLOAT, 0.0),
        },
    )


def export_procedural_nwn2_module(
    nwn2_root: Path,
    backup_dir: Path,
    plan: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Materialize a validated Room Graph JSON into a playable MULTI-AREA NWN2:EE
    directory module under `modules/<moduleFolder>/`:
    - Every Room Node becomes its own separate NWN2:EE Area (`pr_area_1` .. `pr_area_N`)
      with its own .ARE, .GIT, .GIC, .TRN/.trx, Music, Ambience, Lights, Buildings/Props,
      Loot Chests (.UTI), Encounters (.UTC), and Talking AI NPCs (.DLG).
    - Every Edge (Corridor / Secret Door / Stairs) becomes a real bidirectional clickable
      Area Transition Door pair (`Door List` + arrival Waypoint) connecting the rooms!
    """
    raw_folder = str(plan.get("moduleFolder") or plan.get("moduleName") or "Forged Adventure").strip()
    clean_folder = _clean_english_module_folder(raw_folder)
    mod_dir = (nwn2_root / "modules" / clean_folder).resolve()
    if mod_dir.parent != (nwn2_root / "modules").resolve():
        raise ValueError("Invalid module folder name.")

    mod_dir.mkdir(parents=True, exist_ok=True)

    # Optional legacy shell fallback (Fighting Arena if present), but 100% SELF-CONTAINED on any fresh PC!
    shell_dir = nwn2_root / "modules" / "Fighting Arena"
    has_legacy_shell = shell_dir.is_dir() and ((shell_dir / "module.IFO").is_file() or (shell_dir / "module.ifo").is_file())

    def _find_shell(fname: str) -> Optional[Path]:
        if not has_legacy_shell:
            return None
        p = shell_dir / fname
        if p.is_file():
            return p
        matches = [x for x in shell_dir.iterdir() if x.name.lower() == fname.lower()]
        return matches[0] if matches else None

    # Write module.IFO & module.JRL (synthesized cleanly from scratch when Fighting Arena isn't present!)
    ifo_src = _find_shell("module.IFO")
    if ifo_src:
        shutil.copy2(ifo_src, mod_dir / "module.IFO")
    else:
        (mod_dir / "module.IFO").write_bytes(_build_clean_module_ifo_bytes(clean_folder, "pr_area_1"))
    # Always write our real 3-Act Quest Journal module.JRL tied to the adventure story!
    (mod_dir / "module.JRL").write_bytes(_build_clean_module_jrl_bytes(plan))

    fac_cfg = plan.get("factions") if isinstance(plan.get("factions"), dict) else default_module_factions(str(plan.get("faction", "Shadow Syndicate")))
    (mod_dir / "repute.FAC").write_bytes(build_repute_fac_bytes(fac_cfg))

    # Read optional legacy prototype area files if present, else use pure synthesized GFF prototypes!
    shell_are_p = _find_shell("area1.ARE")
    shell_git_p = _find_shell("area1.GIT")
    shell_are_bytes = shell_are_p.read_bytes() if shell_are_p else b""
    shell_git_bytes = shell_git_p.read_bytes() if shell_git_p else b""
    shell_gic_path = _find_shell("area1.GIC")
    shell_trn_path = _find_shell("area1.TRN")
    shell_trx_path = _find_shell("area1.trx")

    # Always use pure synthesized clean prototypes (NEVER clone Fighting Arena's Welcome Placard / Welcome Plaza waypoint!)
    proto_wp = _make_proto_waypoint()
    proto_plc = _make_proto_placeable()
    proto_light = None
    if shell_git_bytes:
        base_git = parse_gff(shell_git_bytes).root
        orig_lights = base_git.get("LightList", []) or []
        proto_light = copy.deepcopy(orig_lights[0]) if orig_lights else None
    proto_door = _load_base_door_struct()

    rooms = plan.get("rooms") or []
    edges = plan.get("edges") or []
    if not rooms:
        raise ValueError("Plan has no rooms to export.")

    # Map room ID -> area resref (`pr_area_1`, `pr_area_2`, ...)
    area_resrefs: Dict[str, str] = {}
    room_by_id: Dict[str, Dict[str, Any]] = {}
    for idx, room in enumerate(rooms):
        rid = str(room.get("id", f"room_{idx + 1}"))
        area_resrefs[rid] = f"pr_area_{idx + 1}"
        room_by_id[rid] = room

    # Build bidirectional adjacency list from edges so EVERY room gets clickable doors to its neighbors
    adj: Dict[str, List[Tuple[str, str]]] = {str(r.get("id", f"room_{i+1}")): [] for i, r in enumerate(rooms)}
    for ed in edges:
        u = str(ed.get("from", ""))
        v = str(ed.get("to", ""))
        etype = str(ed.get("type", "corridor"))
        if u in adj and v in adj and u != v:
            if not any(nb == v for nb, _ in adj[u]):
                adj[u].append((v, etype))
            if not any(nb == u for nb, _ in adj[v]):
                adj[v].append((u, etype))

    # Spacious flat courtyard center of area1.TRN (open flat ground spans X=140..260, Y=120..260)
    CX, CY = 200.0, 168.0
    plan_mode = str(plan.get("mode", "dungeon")).lower()

    def _pick_door_facade(is_exterior_hub: bool, target_room: Dict[str, Any], etype: str) -> Dict[str, Any]:
        """Select the real NWN2 building facade (for exterior plazas) or stone gatehouse (for interiors/dungeons)."""
        if is_exterior_hub and etype != "secret":
            t_arch = str(target_room.get("archetype", "house")).lower()
            if t_arch in DOOR_BUILDING_FACADES:
                return DOOR_BUILDING_FACADES[t_arch]
            if t_arch in ("wizard_lab", "boss_chamber"):
                return DOOR_BUILDING_FACADES["throne_room"]
            if t_arch in ("prison",):
                return DOOR_BUILDING_FACADES["treasure_vault"]
            return DOOR_BUILDING_FACADES["house"]
        return DOOR_BUILDING_FACADES["gate"]

    def _is_clear(x: float, y: float, r: float, zones: List[Tuple[float, float, float]]) -> bool:
        for zx, zy, zr in zones:
            if math.hypot(x - zx, y - zy) < (r + zr):
                return False
        return True

    def _find_clear_spot(
        base_x: float,
        base_y: float,
        r: float,
        zones: List[Tuple[float, float, float]],
        ring_min: float = 6.5,
        ring_max: float = 13.0,
    ) -> Tuple[float, float]:
        if _is_clear(base_x, base_y, r, zones):
            return (round(base_x, 2), round(base_y, 2))
        for rad in (ring_min, (ring_min + ring_max) * 0.5, ring_max, ring_max + 3.0):
            for step in range(16):
                ang = (2.0 * math.pi * step) / 16.0 + 0.2
                tx = CX + math.cos(ang) * rad
                ty = CY + math.sin(ang) * rad
                if _is_clear(tx, ty, r, zones):
                    return (round(tx, 2), round(ty, 2))
        return (round(CX + 5.5, 2), round(CY + 5.5, 2))

    total_wps = 0
    total_lights = 0
    total_plcs = 0
    total_doors = 0
    total_buildings = 0
    total_real_interiors = 0
    total_placed_creatures = 0
    qc_arrival_collisions = 0
    qc_min_arrival_clearance = 999.0
    first_area_entry: Tuple[float, float] = (CX, CY)
    area_shells_summary: List[Dict[str, Any]] = []
    created_utcs: List[str] = []
    created_utis: List[str] = []
    created_dlgs: List[str] = []
    ai_profiles: List[Dict[str, Any]] = []
    dynamic_spawns: List[Tuple[str, str, int, str]] = []

    area_list_structs: List[GffStruct] = []
    used_shell_resrefs: set = set()
    plan_seed_int = _safe_int(plan.get("seed"), random.SystemRandom().randint(100000, 999999))

    # === CONTIGUOUS SINGLE-MAP WORLD PATH (Dungeons, Cities, OR Outdoor Wilderness!) ===
    world_kind = str(plan.get("worldKind") or plan_mode or "dungeon").lower()
    use_contiguous = bool(plan.get("contiguousMap", True)) and world_kind in ("dungeon", "city", "outdoor", "wilderness")
    if use_contiguous:
        if world_kind in ("city", "outdoor", "wilderness"):
            contiguous_shell = extract_exterior_world_shell("city" if world_kind == "city" else "outdoor", seed_variant=plan_seed_int)
        else:
            contiguous_shell = extract_contiguous_dungeon_shell(plan_seed_int)
    else:
        contiguous_shell = None
    if contiguous_shell is not None:
        mod_display_name = str(plan.get("moduleName") or mod_folder).strip() or "Forged Dungeon"
        ares = "pr_area_1"
        area_list_structs.append(GffStruct(struct_id=6, fields={"Area_Name": GffField(GFF_CRESREF, ares)}))
        total_real_interiors = 1
        if contiguous_shell["gicBytes"]:
            (mod_dir / f"{ares}.GIC").write_bytes(contiguous_shell["gicBytes"])
        if contiguous_shell["trnBytes"]:
            (mod_dir / f"{ares}.TRN").write_bytes(contiguous_shell["trnBytes"])
        if contiguous_shell["trxBytes"]:
            (mod_dir / f"{ares}.trx").write_bytes(contiguous_shell["trxBytes"])

        are = contiguous_shell["are"]
        are.root.set_value("Name", GffLocString(strref=-1, substrings=[(0, mod_display_name)]), GFF_CEXOLOC_STRING)
        are.root.set_value("Tag", ares.upper(), GFF_CEXOS_STRING)
        are.root.set_value("ResRef", ares, GFF_CRESREF)
        (mod_dir / f"{ares}.ARE").write_bytes(serialize_gff(are))

        git = contiguous_shell["git"]
        ap = git.root.get("AreaProperties")
        if isinstance(ap, GffStruct):
            audio = (rooms[0].get("audio") or {}) if rooms else {}
            ap.set_value("MusicDay", int(audio.get("musicDay", 103)), GFF_INT)
            ap.set_value("MusicBattle", int(audio.get("musicBattle", 40)), GFF_INT)
            ap.set_value("AmbientSndDay", int(audio.get("ambient", 15)), GFF_INT)
            ap.set_value("AmbientSndNight", int(audio.get("ambient", 14)), GFF_INT)

        area_lights = list(git.root.get("LightList") or [])
        area_plcs = list(git.root.get("Placeable List") or [])
        area_doors = list(contiguous_shell["doors"])
        area_wps: List[GffStruct] = []
        area_creatures: List[GffStruct] = []
        area_stores: List[GffStruct] = []

        entry_x, entry_y = contiguous_shell["entrySpot"]
        first_area_entry = (entry_x, entry_y)
        all_spots = list(contiguous_shell["floorSpots"])  # Already sorted 0m -> 110m+ from entry_spot!
        # Hard Safe-Spawn Buffer: NO hostile enemy within 22m of entrance so a 4-player party spawns safely!
        combat_spots = (
            [pt for pt in all_spots if math.hypot(pt[0] - entry_x, pt[1] - entry_y) >= 22.0]
            or [pt for pt in all_spots if math.hypot(pt[0] - entry_x, pt[1] - entry_y) >= 16.0]
            or all_spots[max(1, len(all_spots) // 3):]
            or all_spots
        )
        friendly_spots = [pt for pt in all_spots if 4.0 <= math.hypot(pt[0] - entry_x, pt[1] - entry_y) <= 14.0] or all_spots

        area_shells_summary.append({
            "area": ares,
            "room": f"{mod_display_name} ({len(rooms)} Zones — Contiguous Single Map)",
            "kind": "contiguous_dungeon",
            "shell": contiguous_shell["shellLabel"],
        })

        n_rooms = max(1, len(rooms))
        c_cursor = 0
        f_cursor = 0
        placed_hostile_coords: List[Tuple[float, float]] = []

        def _count_near_hostiles(px: float, py: float, radius: float = 12.0) -> int:
            return sum(1 for hx, hy in placed_hostile_coords if math.hypot(hx - px, hy - py) <= radius)

        def _pick_dispersed_combat_spot(pref_idx: int, is_boss: bool) -> Tuple[float, float]:
            n_s = len(combat_spots)
            if n_s == 0:
                return (entry_x + 25.0, entry_y + 25.0)
            if is_boss:
                # Boss & honor guard hold the deepest sanctum (max 4 within 12m)
                for off in range(min(4, n_s)):
                    cand = combat_spots[max(0, n_s - 1 - off)]
                    if _count_near_hostiles(cand[0], cand[1], 12.0) < 4:
                        return cand
                return combat_spots[-1]
            # Regular squads: NEVER crowd > 4 hostiles into any 12m room radius!
            hi = max(0, n_s - 2)
            order = sorted(range(hi + 1), key=lambda k: abs(k - pref_idx))
            for k in order:
                cand = combat_spots[k]
                if _count_near_hostiles(cand[0], cand[1], 12.0) < 4:
                    return cand
            # Fallback if total enemies > 4 * rooms: pick least-crowded spot
            best_k = min(order, key=lambda k: _count_near_hostiles(combat_spots[k][0], combat_spots[k][1], 12.0))
            return combat_spots[best_k]

        for idx, room in enumerate(rooms):
            rname = _strip_room_number_suffix(str(room.get("name", f"Chamber {idx + 1}")))
            room["name"] = rname
            frac = idx / max(1, n_rooms - 1)
            # Honor exact 1:1 floorplan worldPos if present, else pick along distance-sorted spine
            wpos = room.get("worldPos")
            if isinstance(wpos, (list, tuple)) and len(wpos) == 2:
                zx, zy = float(wpos[0]), float(wpos[1])
            elif idx == 0:
                zx, zy = entry_x, entry_y
            else:
                z_idx = min(len(combat_spots) - 1, int(round(frac * (len(combat_spots) - 1))))
                zx, zy = combat_spots[z_idx]

            # Map-note waypoint for this zone so the player sees all chambers on the contiguous minimap
            if proto_wp is not None:
                wp = copy.deepcopy(proto_wp)
                wp.set_value("XPosition", zx, GFF_FLOAT)
                wp.set_value("YPosition", zy, GFF_FLOAT)
                wp.set_value("ZPosition", 0.0, GFF_FLOAT)
                wp.set_value("Tag", f"PROC_ZONE_{idx + 1}", GFF_CEXOS_STRING)
                wp.set_value("HasMapNote", 1, GFF_BYTE)
                wp.set_value("MapNote", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
                wp.set_value("MapNoteEnabled", 1, GFF_BYTE)
                wp.set_value("LocalizedName", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
                wp.set_value("Description", GffLocString(strref=-1, substrings=[(0, str(room.get("description", "")))]), GFF_CEXOLOC_STRING)
                wp.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
                area_wps.append(wp)

            # Forge .UTI loot & place a stocked Strongbox in this zone
            zone_loot: List[GffStruct] = []
            for l_idx, lt_item in enumerate(room.get("loot") or []):
                enh = max(1, min(10, int(lt_item.get("enhancement", 2))))
                uti_s = build_forged_item_struct(
                    {
                        "baseKey": str(lt_item.get("baseKey", "longsword")),
                        "name": str(lt_item.get("name", "Ancient Relic")),
                        "description": f"Discovered in {rname} ({plan.get('theme', '')}).",
                        "tag": f"PR_LOOT_{idx + 1}_{l_idx + 1}",
                        "cost": int(lt_item.get("value", enh * 3000)),
                        "enchantments": [{"id": "enhancement", "subtype": 0, "value": enh}],
                    }
                )
                uti_name = f"pr_loot_{idx + 1}_{l_idx + 1}.uti"
                (mod_dir / uti_name).write_bytes(serialize_gff(GffFile("UTI ", "V3.2", uti_s)))
                created_utis.append(uti_name)
                zone_loot.append(uti_s)

            if zone_loot and proto_plc is not None:
                chest = copy.deepcopy(proto_plc)
                chest.struct_id = 9
                chest.set_value("X", round(zx + 1.2, 2), GFF_FLOAT)
                chest.set_value("Y", round(zy + 1.2, 2), GFF_FLOAT)
                chest.set_value("Z", 0.0, GFF_FLOAT)
                chest.set_value("Bearing", 0.0, GFF_FLOAT)
                chest.set_value("TemplateResRef", "plc_mc_chest01", GFF_CRESREF)
                chest.set_value("Appearance", 750, GFF_DWORD)
                chest.set_value("Tag", f"PR_LOOT_CHEST_{idx + 1}", GFF_CEXOS_STRING)
                chest.set_value("LocName", GffLocString(strref=-1, substrings=[(0, f"{rname} Strongbox")]), GFF_CEXOLOC_STRING)
                chest.set_value("Description", GffLocString(strref=-1, substrings=[(0, f"An iron-bound strongbox discovered in {rname}.")]), GFF_CEXOLOC_STRING)
                chest.set_value("HasInventory", 1, GFF_BYTE)
                chest.set_value("ItemList", [copy.deepcopy(ls) for ls in zone_loot], GFF_LIST)
                area_plcs.append(chest)

            # Place ALL Hostile Encounters using strict Pebble-in-the-Pond concentric depth bands!
            # NEVER use modulo (%) wrap-around so the Final Boss can NEVER wrap back to index 0!
            is_boss_zone = (idx == n_rooms - 1) or (str(room.get("archetype", "")).lower() == "boss_chamber")
            n_cs = len(combat_spots)
            if is_boss_zone:
                # Boss ALWAYS holds the very deepest sanctum (farthest 10% of the dungeon!)
                zone_combat_anchor = n_cs - 1
            else:
                # Regular rooms progress smoothly from index 0 (outer skirmish) -> 85% depth (pre-boss elites)
                prog_frac = max(0.0, min(0.85, ((idx - 1) / max(1, n_rooms - 2)) * 0.85))
                zone_combat_anchor = min(max(0, n_cs - 2), int(round(prog_frac * max(0, n_cs - 2))))

            for e_idx, enc in enumerate(room.get("encounters") or []):
                tmpl = str(enc.get("template") or "c_goblin")
                try:
                    base_gff = CREATURE_CATALOG.load_template_gff(tmpl)
                except Exception:
                    base_gff = CREATURE_CATALOG.load_template_gff("c_goblin")
                resref = f"pr_{idx + 1}_{e_idx + 1}"
                cr = int(enc.get("cr", plan.get("difficulty", 5)))
                faction_id = int(enc.get("faction", 7))
                behavior = str(enc.get("behavior", "guard"))
                count = max(1, min(10, int(enc.get("count", 1))))

                dest_utc, _ = save_utc_file(
                    mod_dir,
                    backup_dir,
                    base_gff,
                    {
                        "firstName": str(enc.get("name", "Dungeon Foe")),
                        "lastName": "",
                        "resref": resref,
                        "tag": resref.upper(),
                        "faction": faction_id,
                        "cr": float(cr),
                        "classLevel": max(1, cr),
                        "maxHp": max(18, cr * 16),
                        "naturalAc": max(1, cr // 2),
                        "bab": max(1, cr),
                        "perceptionRange": 8,  # Short (~12-15m) so enemies stay in their chamber & never rush spawn!
                        "description": f"{behavior.title()} encounter in {rname}.",
                    },
                )
                created_utcs.append(dest_utc.name)

                r_disp = str(room.get("dispersion") or "spread").lower()
                for c_i in range(count):
                    c_struct = copy.deepcopy(base_gff.root)
                    c_struct.struct_id = 4
                    c_struct.set_value("PerceptionRange", 8, GFF_BYTE)
                    if is_boss_zone:
                        pref_idx = max(0, n_cs - 1 - (c_i % min(3, n_cs)))
                    elif r_disp == "back_wall":
                        pref_idx = min(max(0, n_cs - 2), zone_combat_anchor + (c_i % 2))
                    elif r_disp == "flanks":
                        pref_idx = min(max(0, n_cs - 2), zone_combat_anchor + (c_i % 3))
                    else:
                        pref_idx = min(max(0, n_cs - 2), zone_combat_anchor + (c_i % 2))
                    c_cursor += 1
                    bx, by = _pick_dispersed_combat_spot(pref_idx, is_boss_zone)
                    ang = (2.0 * math.pi * c_i) / max(1, count)
                    # Honor per-room dispersion pattern with generous personal space so evil NPCs are NEVER tightly packed!
                    if r_disp == "back_wall":
                        ex = round(bx + (c_i - (count - 1) / 2.0) * 2.6, 2)
                        ey = round(by + (1.1 if c_i % 2 == 0 else -1.1), 2)
                    elif r_disp == "flanks":
                        side = -1.0 if (c_i % 2 == 0) else 1.0
                        ex = round(bx + side * 3.6, 2)
                        ey = round(by + (c_i // 2) * 2.4, 2)
                    elif r_disp == "patrol":
                        rad = 4.2 if count > 1 else 0.0
                        ex = round(bx + math.cos(ang) * rad, 2)
                        ey = round(by + math.sin(ang) * rad, 2)
                    else:
                        # spread across room with comfortable 3.8m radius
                        rad = 3.8 if count > 1 else 0.0
                        ex = round(bx + math.cos(ang) * rad, 2)
                        ey = round(by + math.sin(ang) * rad, 2)
                    # Enforce minimum 3.2m personal-space separation between any two hostiles!
                    for _step in range(8):
                        too_close = any(math.hypot(ex - hx, ey - hy) < 3.2 for hx, hy in placed_hostile_coords)
                        if not too_close:
                            break
                        push_ang = ang + (_step + 1) * 0.85
                        ex = round(bx + math.cos(push_ang) * (3.4 + _step * 0.65), 2)
                        ey = round(by + math.sin(push_ang) * (3.4 + _step * 0.65), 2)
                    # Final safety clamp: never let dispersion push a hostile closer than 20m to spawn!
                    if math.hypot(ex - entry_x, ey - entry_y) < 20.0:
                        ex, ey = round(bx, 2), round(by, 2)
                    placed_hostile_coords.append((ex, ey))
                    c_struct.set_value("XPosition", ex, GFF_FLOAT)
                    c_struct.set_value("YPosition", ey, GFF_FLOAT)
                    c_struct.set_value("ZPosition", 0.0, GFF_FLOAT)
                    c_struct.set_value("XOrientation", 0.0, GFF_FLOAT)
                    c_struct.set_value("YOrientation", 1.0, GFF_FLOAT)
                    area_creatures.append(c_struct)

            # Place Friendly Story Cast NPCs (Dramatis Personae) in their assigned zones
            cast_list = [n for n in (room.get("npcs") or []) if isinstance(n, dict) and n.get("name")]
            if not cast_list and isinstance(room.get("npc"), dict) and room["npc"].get("name"):
                cast_list = [room["npc"]]
            for n_i, npc in enumerate(cast_list[:6]):
                npc_resref = f"pr_n_{idx + 1}_{n_i + 1}"
                npc_tag = npc_resref.upper()
                role = str(npc.get("role", "quest_giver")).lower()
                store_type = str(npc.get("storeType", "")).lower()
                is_vendor = role == "vendor" or bool(store_type)
                gender_val = infer_npc_gender(str(npc.get("name", "")), role, npc.get("gender", ""))

                if idx == 0:
                    nx_pos, ny_pos = friendly_spots[min(n_i, len(friendly_spots) - 1)]
                else:
                    # Place NPC directly inside THEIR assigned room (zx, zy), never back in the starting room!
                    ang_n = (2.0 * math.pi * n_i) / max(1, len(cast_list))
                    rad_n = 1.6 if n_i > 0 else 0.0
                    nx_pos = round(zx + math.cos(ang_n) * rad_n, 2)
                    ny_pos = round(zy + math.sin(ang_n) * rad_n, 2)
                # Honor granular drag-and-drop placement offset from the Room Container Editor!
                if npc.get("xOffset") is not None or npc.get("yOffset") is not None:
                    nx_pos = round(nx_pos + float(npc.get("xOffset", 0.0)), 2)
                    ny_pos = round(ny_pos + float(npc.get("yOffset", 0.0)), 2)
                f_cursor += 1

                store_tag = ""
                if is_vendor:
                    store_tag = f"PR_ST_{idx + 1}_{n_i + 1}"
                    st_struct = load_utm_store_struct(store_type or "sundries", store_tag, f"{npc['name']}'s Wares", nx_pos, ny_pos, 0.0)
                    if st_struct is not None:
                        area_stores.append(st_struct)
                    else:
                        store_tag = ""

                dlg_tree = npc.get("dialogue") or build_default_dialogue_tree(
                    npc["name"], rname, str(plan.get("theme", "")), str(plan.get("faction", "")), str(plan.get("storyHooks", ""))
                )
                dlg_name = f"{npc_resref}.dlg"
                (mod_dir / dlg_name).write_bytes(compile_dialogue_tree_to_dlg(dlg_tree, store_tag=store_tag))
                created_dlgs.append(dlg_name)

                try:
                    npc_base = CREATURE_CATALOG.load_template_gff("c_human")
                except Exception:
                    npc_base = CREATURE_CATALOG.load_template_gff("n_commoner")
                default_fac = 3 if is_vendor else (4 if role == "guard" else 2)
                npc_faction = int(npc.get("faction", default_fac))
                dest_npc, _ = save_utc_file(
                    mod_dir,
                    backup_dir,
                    npc_base,
                    {
                        "firstName": str(npc["name"]),
                        "lastName": "",
                        "resref": npc_resref,
                        "tag": npc_tag,
                        "faction": npc_faction,
                        "conversation": npc_resref,
                        "gender": gender_val,
                        "voiceSet": 18 if gender_val == 1 else 17,
                        "cr": 3.0,
                        "classLevel": 3,
                        "maxHp": 45,
                        "appearance": 6,
                        "race": 6,
                        "subrace": 17,
                        "description": str(npc.get("personality", "")),
                        "flags": {"plot": True, "immortal": False, "lootable": False, "disarmable": False},
                    },
                )
                created_utcs.append(dest_npc.name)
                npc_git = copy.deepcopy(npc_base.root)
                npc_git.struct_id = 4
                npc_git.set_value("XPosition", nx_pos, GFF_FLOAT)
                npc_git.set_value("YPosition", ny_pos, GFF_FLOAT)
                npc_git.set_value("ZPosition", 0.0, GFF_FLOAT)
                npc_git.set_value("XOrientation", 0.0, GFF_FLOAT)
                npc_git.set_value("YOrientation", 1.0, GFF_FLOAT)
                area_creatures.append(npc_git)

                ai_profiles.append({
                    "id": npc_resref,
                    "name": npc["name"],
                    "role": role,
                    "dlgFile": dlg_name,
                    "utcFile": dest_npc.name,
                    "areaResRef": ares,
                    "roomName": rname,
                    "faction": npc_faction,
                    "dialogue": dlg_tree,
                })

        # Zero Empty Boxes Guarantee across the entire contiguous dungeon!
        c_rng = random.Random(plan_seed_int + 77)
        c_enh = max(1, min(5, (_safe_int(plan.get("difficulty"), 8) + 2) // 4))
        _amb_pool = [
            ("ring", "Signet Ring of Warding"),
            ("amulet", "Tarnished Silver Amulet"),
            ("dagger", "Honed Assassin's Dagger"),
            ("longsword", "Tempered Adventurer's Blade"),
            ("greatsword", "Runed Vanguard Greatsword"),
            ("fullplate", "Forged Sentinel Armor"),
        ]
        stocked_cnt = 0
        for p_i, plc_s in enumerate(area_plcs):
            if not int(plc_s.get("HasInventory", 0) or 0):
                continue
            cur_items = plc_s.get("ItemList")
            if isinstance(cur_items, list) and len(cur_items) > 0:
                stocked_cnt += 1
                continue
            if stocked_cnt >= 10:
                plc_s.set_value("HasInventory", 0, GFF_BYTE)
                continue
            bk, bn = c_rng.choice(_amb_pool)
            ae = max(1, min(5, c_enh + c_rng.choice([0, 0, 1])))
            plc_s.set_value("ItemList", [build_forged_item_struct({
                "baseKey": bk, "name": f"{bn} +{ae}", "description": f"Recovered in {mod_display_name}.",
                "tag": f"PR_AMB_1_{p_i + 1}", "cost": ae * 1400,
                "enchantments": [{"id": "enhancement", "subtype": 0, "value": ae}],
            })], GFF_LIST)
            stocked_cnt += 1

        git.root.set_value("WaypointList", area_wps, GFF_LIST)
        git.root.set_value("LightList", area_lights, GFF_LIST)
        git.root.set_value("Placeable List", area_plcs, GFF_LIST)
        git.root.set_value("Door List", area_doors, GFF_LIST)
        git.root.set_value("Creature List", area_creatures, GFF_LIST)
        if area_stores:
            git.root.set_value("StoreList", area_stores, GFF_LIST)
        (mod_dir / f"{ares}.GIT").write_bytes(serialize_gff(git))

        total_wps = len(area_wps)
        total_lights = len(area_lights)
        total_plcs = len(area_plcs)
        total_doors = len(area_doors)
        total_placed_creatures = len(area_creatures)
        rooms_to_iterate = []  # Skip multi-area instanced loop!
    else:
        rooms_to_iterate = rooms

    for idx, room in enumerate(rooms_to_iterate):
        rid = str(room.get("id", f"room_{idx + 1}"))
        ares = area_resrefs[rid]
        rname = _strip_room_number_suffix(str(room.get("name", f"Room {idx + 1}")))
        room["name"] = rname
        rarch = str(room.get("archetype", "entrance")).lower()
        rtag = f"PROC_WP_{idx + 1}"
        # Clear Exterior vs. Interior rule:
        # - City Mode: Room 1 (Main Square) and market_plaza/entrance hubs are EXTERIOR streets/courtyards
        #   with real NWN2 exterior buildings. Every building room (Tavern, Armory, Library, Shrine, House,
        #   Keep, Vault) is a TRUE INTERIOR using a real baked NWN2:EE indoor building shell!
        # - Dungeon / Single Room Mode: Every room is a TRUE INTERIOR (stone crypt, keep, tavern, etc.).
        is_exterior_hub = (plan_mode == "city" and (idx == 0 or rarch in ("entrance", "market_plaza")))
        interior_shell = (
            None
            if is_exterior_hub
            else extract_interior_shell(rarch, seed_variant=plan_seed_int + idx * 13, exclude_resrefs=used_shell_resrefs)
        )
        use_real_interior = interior_shell is not None
        if use_real_interior and interior_shell.get("shellResRef"):
            used_shell_resrefs.add(str(interior_shell["shellResRef"]).lower())

        area_list_structs.append(GffStruct(struct_id=6, fields={"Area_Name": GffField(GFF_CRESREF, ares)}))

        area_wps: List[GffStruct] = []
        area_lights: List[GffStruct] = []
        area_plcs: List[GffStruct] = []
        area_doors: List[GffStruct] = []
        area_creatures: List[GffStruct] = []
        area_stores: List[GffStruct] = []
        floor_spots: List[Tuple[float, float]] = []
        floor_cursor = 0
        area_sample_z = lambda _x, _y: 0.0

        # 4. Generate real .UTI loot blueprints for this room (used by both exterior and interior)
        room_loot_structs: List[GffStruct] = []
        for l_idx, lt_item in enumerate(room.get("loot") or []):
            enh = max(1, min(10, int(lt_item.get("enhancement", 2))))
            uti_s = build_forged_item_struct(
                {
                    "baseKey": str(lt_item.get("baseKey", "longsword")),
                    "name": str(lt_item.get("name", "Ancient Relic")),
                    "description": f"Discovered in {rname} ({plan.get('theme', '')}).",
                    "tag": f"PR_LOOT_{idx + 1}_{l_idx + 1}",
                    "cost": int(lt_item.get("value", enh * 3000)),
                    "enchantments": [{"id": "enhancement", "subtype": 0, "value": enh}],
                }
            )
            uti_name = f"pr_loot_{idx + 1}_{l_idx + 1}.uti"
            (mod_dir / uti_name).write_bytes(serialize_gff(GffFile("UTI ", "V3.2", uti_s)))
            created_utis.append(uti_name)
            room_loot_structs.append(uti_s)

        if use_real_interior:
            # === TRUE NWN2:EE INTERIOR SHELL PATH (Real walls, ceilings, floors, furniture, walkmesh!) ===
            total_real_interiors += 1
            if interior_shell["gicBytes"]:
                (mod_dir / f"{ares}.GIC").write_bytes(interior_shell["gicBytes"])
            if interior_shell["trnBytes"]:
                (mod_dir / f"{ares}.TRN").write_bytes(interior_shell["trnBytes"])
            if interior_shell["trxBytes"]:
                (mod_dir / f"{ares}.trx").write_bytes(interior_shell["trxBytes"])

            are = interior_shell["are"]
            are.root.set_value("Name", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
            are.root.set_value("Tag", ares.upper(), GFF_CEXOS_STRING)
            are.root.set_value("ResRef", ares, GFF_CRESREF)
            (mod_dir / f"{ares}.ARE").write_bytes(serialize_gff(are))

            git = interior_shell["git"]
            ap = git.root.get("AreaProperties")
            if isinstance(ap, GffStruct):
                audio = room.get("audio") or {}
                ap.set_value("MusicDay", int(audio.get("musicDay", 103)), GFF_INT)
                ap.set_value("MusicBattle", int(audio.get("musicBattle", 40)), GFF_INT)
                ap.set_value("AmbientSndDay", int(audio.get("ambient", 15)), GFF_INT)
                ap.set_value("AmbientSndNight", int(audio.get("ambient", 14)), GFF_INT)

            area_lights = list(git.root.get("LightList") or [])
            area_plcs = list(git.root.get("Placeable List") or [])
            shell_doors = list(interior_shell["doors"])
            entry_x, entry_y = interior_shell["entrySpot"]
            floor_spots = list(interior_shell["floorSpots"])
            all_walk = interior_shell["allWalkable"] or [(entry_x, entry_y)]
            if idx == 0:
                first_area_entry = (entry_x, entry_y)

            area_shells_summary.append({"area": ares, "room": rname, "kind": "interior", "shell": interior_shell["shellLabel"]})

            # Center map-note waypoint at a walkable indoor spot
            center_x, center_y = floor_spots[0] if floor_spots else (entry_x, entry_y)
            if proto_wp is not None:
                wp = copy.deepcopy(proto_wp)
                wp.set_value("XPosition", center_x, GFF_FLOAT)
                wp.set_value("YPosition", center_y, GFF_FLOAT)
                wp.set_value("ZPosition", 0.0, GFF_FLOAT)
                wp.set_value("Tag", rtag, GFF_CEXOS_STRING)
                wp.set_value("HasMapNote", 1, GFF_BYTE)
                wp.set_value("MapNote", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
                wp.set_value("MapNoteEnabled", 1, GFF_BYTE)
                wp.set_value("LocalizedName", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
                wp.set_value("Description", GffLocString(strref=-1, substrings=[(0, str(room.get("description", "")))]), GFF_CEXOLOC_STRING)
                wp.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
                area_wps.append(wp)

            # Wire the interior shell's REAL existing doors to our connected neighbors!
            # Deduplicate neighbors so two doors NEVER link to the same room!
            seen_nb: set = set()
            neighbors: List[Tuple[str, str]] = []
            for nb_id, etype in adj.get(rid, []):
                if nb_id != rid and nb_id not in seen_nb and nb_id in room_by_id:
                    seen_nb.add(nb_id)
                    neighbors.append((nb_id, etype))

            # Pre-sort walkable spots farthest from entry_spot for overflow transitions (never middle-of-floor!)
            far_spots = sorted(
                all_walk,
                key=lambda pt: math.hypot(pt[0] - entry_x, pt[1] - entry_y),
                reverse=True,
            )

            for n_idx, (nb_id, etype) in enumerate(neighbors):
                nb_room = room_by_id[nb_id]
                nb_name = str(nb_room.get("name", nb_id))
                nb_arch = str(nb_room.get("archetype", "entrance")).lower()
                nb_is_ext = (plan_mode == "city" and (nb_id == str(rooms[0].get("id")) or nb_arch in ("entrance", "market_plaza")))
                door_label, door_desc = rich_transition_copy(not nb_is_ext, nb_name, nb_arch, etype)
                arr_wp_tag = f"WP_{nb_id}_TO_{rid}"
                target_wp_tag = f"WP_{rid}_TO_{nb_id}"

                if n_idx < len(shell_doors):
                    d = shell_doors[n_idx]
                    dx, dy = float(d.get("X", entry_x)), float(d.get("Y", entry_y))
                    if n_idx == 0:
                        ax, ay = entry_x, entry_y
                    else:
                        near = sorted(all_walk, key=lambda pt: math.hypot(pt[0] - dx, pt[1] - dy))
                        ax, ay = round(near[0][0], 2), round(near[0][1], 2)
                else:
                    # Place overflow transition at the FARTHEST edge of the chamber (never floating in the center!)
                    d = copy.deepcopy(proto_door)
                    d.struct_id = 8
                    fx, fy = far_spots[min(n_idx - len(shell_doors), len(far_spots) - 1)] if far_spots else (entry_x + 8.0, entry_y + 8.0)
                    ax, ay = round(fx, 2), round(fy, 2)
                    ang_out = math.atan2(fy - entry_y, fx - entry_x)
                    d.set_value("X", round(fx + math.cos(ang_out) * 1.4, 2), GFF_FLOAT)
                    d.set_value("Y", round(fy + math.sin(ang_out) * 1.4, 2), GFF_FLOAT)
                    d.set_value("Z", 0.0, GFF_FLOAT)
                    d.set_value("Bearing", round(ang_out + math.pi, 3), GFF_FLOAT)
                    shell_doors.append(d)

                d.set_value("Tag", f"DOOR_{rid}_TO_{nb_id}", GFF_CEXOS_STRING)
                d.set_value("LocName", GffLocString(strref=-1, substrings=[(0, door_label)]), GFF_CEXOLOC_STRING)
                d.set_value("Description", GffLocString(strref=-1, substrings=[(0, door_desc)]), GFF_CEXOLOC_STRING)
                d.set_value("LinkedTo", target_wp_tag, GFF_CEXOS_STRING)
                d.set_value("LinkedToFlags", 2, GFF_BYTE)
                d.set_value("PartyTransition", 1, GFF_INT)
                d.set_value("Locked", 0, GFF_BYTE)
                d.set_value("KeyRequired", 0, GFF_BYTE)
                d.set_value("Plot", 1, GFF_BYTE)

                if proto_wp is not None:
                    awp = copy.deepcopy(proto_wp)
                    awp.set_value("XPosition", ax, GFF_FLOAT)
                    awp.set_value("YPosition", ay, GFF_FLOAT)
                    awp.set_value("ZPosition", 0.0, GFF_FLOAT)
                    awp.set_value("Tag", arr_wp_tag, GFF_CEXOS_STRING)
                    awp.set_value("HasMapNote", 1, GFF_BYTE)
                    awp.set_value("LocalizedName", GffLocString(strref=-1, substrings=[(0, door_label)]), GFF_CEXOLOC_STRING)
                    awp.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
                    area_wps.append(awp)

            area_doors = shell_doors

            # Place a lootable Treasure Chest inside the interior if this room has forged .UTI loot!
            if room_loot_structs and proto_plc is not None:
                lx, ly = floor_spots[min(len(floor_spots) - 1, 1)]
                chest = copy.deepcopy(proto_plc)
                chest.struct_id = 9
                chest.set_value("X", lx, GFF_FLOAT)
                chest.set_value("Y", ly, GFF_FLOAT)
                chest.set_value("Z", 0.0, GFF_FLOAT)
                chest.set_value("Bearing", 0.0, GFF_FLOAT)
                chest.set_value("TemplateResRef", "plc_mc_chest01", GFF_CRESREF)
                chest.set_value("Appearance", 750, GFF_DWORD)
                chest.set_value("Tag", f"PR_LOOT_CHEST_{idx + 1}", GFF_CEXOS_STRING)
                chest.set_value("LocName", GffLocString(strref=-1, substrings=[(0, f"{rname} Strongbox")]), GFF_CEXOLOC_STRING)
                chest.set_value("Description", GffLocString(strref=-1, substrings=[(0, f"An iron-bound strongbox discovered in {rname}.")]), GFF_CEXOLOC_STRING)
                chest.set_value("HasInventory", 1, GFF_BYTE)
                chest.set_value("ItemList", [copy.deepcopy(ls) for ls in room_loot_structs], GFF_LIST)
                area_plcs.append(chest)

        else:
            # === EXTERIOR CITY SQUARE / COURTYARD PATH (Temperate level terrain + exact Z flushness!) ===
            flat_ext = extract_flat_exterior_shell()
            if flat_ext is not None:
                ext_cx, ext_cy, ext_z = flat_ext["cx"], flat_ext["cy"], flat_ext["baseZ"]
                area_sample_z = flat_ext["sampleZ"]
                ext_z = area_sample_z(ext_cx, ext_cy)
                if flat_ext["gicBytes"]:
                    (mod_dir / f"{ares}.GIC").write_bytes(flat_ext["gicBytes"])
                if flat_ext["trnBytes"]:
                    (mod_dir / f"{ares}.TRN").write_bytes(flat_ext["trnBytes"])
                if flat_ext["trxBytes"]:
                    (mod_dir / f"{ares}.trx").write_bytes(flat_ext["trxBytes"])
                are = flat_ext["are"]
                git = flat_ext["git"]
                ext_shell_lbl = flat_ext["shellLabel"]
            else:
                ext_cx, ext_cy, ext_z = 200.0, 136.0, 0.0
                area_sample_z = lambda _x, _y: 0.0
                if shell_gic_path:
                    shutil.copy2(shell_gic_path, mod_dir / f"{ares}.GIC")
                if shell_trn_path:
                    shutil.copy2(shell_trn_path, mod_dir / f"{ares}.TRN")
                if shell_trx_path:
                    shutil.copy2(shell_trx_path, mod_dir / f"{ares}.trx")
                are = parse_gff(shell_are_bytes)
                git = parse_gff(shell_git_bytes)
                ext_shell_lbl = "Outdoor District Square (Fallback)"

            if idx == 0:
                first_area_entry = (ext_cx, ext_cy)
            area_shells_summary.append({"area": ares, "room": rname, "kind": "exterior", "shell": ext_shell_lbl})

            are.root.set_value("Name", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
            are.root.set_value("Tag", ares.upper(), GFF_CEXOS_STRING)
            are.root.set_value("ResRef", ares, GFF_CRESREF)
            if "OnEnter" in are.root.fields:
                are.root.set_value("OnEnter", "", GFF_CRESREF)
            (mod_dir / f"{ares}.ARE").write_bytes(serialize_gff(are))

            ap = git.root.get("AreaProperties")
            if isinstance(ap, GffStruct):
                audio = room.get("audio") or {}
                ap.set_value("MusicDay", int(audio.get("musicDay", 103)), GFF_INT)
                ap.set_value("MusicBattle", int(audio.get("musicBattle", 40)), GFF_INT)
                ap.set_value("AmbientSndDay", int(audio.get("ambient", 15)), GFF_INT)
                ap.set_value("AmbientSndNight", int(audio.get("ambient", 14)), GFF_INT)

            reserved_zones: List[Tuple[float, float, float]] = [(ext_cx, ext_cy, 5.5)]
            building_obstacles: List[Tuple[float, float, float]] = []
            arrival_points: List[Tuple[float, float]] = []
            floor_spots = [
                (round(ext_cx + 3.0, 2), round(ext_cy + 2.0, 2)),
                (round(ext_cx - 4.0, 2), round(ext_cy + 3.0, 2)),
                (round(ext_cx + 4.0, 2), round(ext_cy - 3.5, 2)),
                (round(ext_cx - 3.5, 2), round(ext_cy - 4.0, 2)),
            ]

            if proto_wp is not None:
                wp = copy.deepcopy(proto_wp)
                wp.set_value("XPosition", ext_cx, GFF_FLOAT)
                wp.set_value("YPosition", ext_cy, GFF_FLOAT)
                wp.set_value("ZPosition", ext_z, GFF_FLOAT)
                wp.set_value("Tag", rtag, GFF_CEXOS_STRING)
                wp.set_value("HasMapNote", 1, GFF_BYTE)
                wp.set_value("MapNote", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
                wp.set_value("MapNoteEnabled", 1, GFF_BYTE)
                wp.set_value("LocalizedName", GffLocString(strref=-1, substrings=[(0, rname)]), GFF_CEXOLOC_STRING)
                wp.set_value("Description", GffLocString(strref=-1, substrings=[(0, str(room.get("description", "")))]), GFF_CEXOLOC_STRING)
                wp.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
                area_wps.append(wp)

            if proto_light is not None:
                lt = copy.deepcopy(proto_light)
                lt.set_value("XPosition", ext_cx, GFF_FLOAT)
                lt.set_value("YPosition", ext_cy, GFF_FLOAT)
                lt.set_value("ZPosition", round(ext_z + 3.5, 2), GFF_FLOAT)
                lt.set_value("Flicker", 1 if (room.get("lighting") or {}).get("flicker") else 0, GFF_BYTE)
                lt.set_value("IsOn", 1, GFF_BYTE)
                area_lights.append(lt)

            # Arrange Exterior Buildings using painted Spatial Grid quadrants if present,
            # otherwise fall back to a spacious Town Square courtyard!
            sgrid = plan.get("spatialGrid") if isinstance(plan.get("spatialGrid"), dict) else None
            grid_size = int(sgrid.get("size", 12)) if sgrid else 12
            cell_m = float(sgrid.get("cellMeters", 10.0)) if sgrid else 10.0
            grid_bldg_by_rid = {
                str(b.get("roomId", "")): b
                for b in (sgrid.get("buildings") or [])
                if isinstance(b, dict)
            } if sgrid else {}
            facing_to_theta = {"S": math.pi / 2.0, "N": -math.pi / 2.0, "E": math.pi, "W": 0.0}

            neighbors = adj.get(rid, [])
            n_nb = len(neighbors)
            ring_r = max(28.0, (n_nb * 26.0) / (2.0 * math.pi))

            for n_idx, (nb_id, etype) in enumerate(neighbors):
                nb_room = room_by_id[nb_id]
                nb_name = _strip_room_number_suffix(str(nb_room.get("name", nb_id)))
                nb_arch = str(nb_room.get("archetype", "house")).lower()
                facade = _pick_door_facade(True, nb_room, etype)
                door_label, door_desc = rich_transition_copy(True, nb_name, nb_arch, etype)

                gb = grid_bldg_by_rid.get(nb_id)
                if gb is not None:
                    half_g = (grid_size - 1) / 2.0
                    pitch = max(cell_m, 14.0) if grid_size <= 12 else cell_m
                    bx = round(ext_cx + (float(gb.get("col", 0)) - half_g) * pitch, 2)
                    by = round(ext_cy - (float(gb.get("row", 0)) - half_g) * pitch, 2)
                    theta = facing_to_theta.get(str(gb.get("facing", "S")).upper(), math.pi / 2.0)
                else:
                    theta = (math.pi / 2.0) - (2.0 * math.pi * n_idx) / max(1, n_nb)
                    bx = round(ext_cx + math.cos(theta) * ring_r, 2)
                    by = round(ext_cy + math.sin(theta) * ring_r, 2)
                b_bearing = round(theta + facade["bldg_offset"], 4)
                d_bearing = round(b_bearing + facade["door_offset"], 4)

                hx, hy, hz = facade["hx"], facade["hy"], facade["hz"]
                door_x = round(bx + hx * math.cos(b_bearing) - hy * math.sin(b_bearing), 2)
                door_y = round(by + hx * math.sin(b_bearing) + hy * math.cos(b_bearing), 2)

                # Sample EXACT TRRN terrain ground height under BOTH building center & doorway
                # so the porch & threshold sit 100% FLUSH on top of the grass (never buried!)
                bldg_z = round(max(area_sample_z(bx, by), area_sample_z(door_x, door_y)) + 0.08, 2)
                door_z = round(bldg_z + hz, 2)

                nx = -math.cos(theta)
                ny = -math.sin(theta)
                door_inward_dist = (door_x - bx) * nx + (door_y - by) * ny
                needed_from_door = max(5.0, (facade["radius"] + 2.5) - door_inward_dist)
                arr_x = round(door_x + nx * needed_from_door, 2)
                arr_y = round(door_y + ny * needed_from_door, 2)
                arr_z = round(area_sample_z(arr_x, arr_y), 2)

                if proto_plc is not None:
                    bldg = copy.deepcopy(proto_plc)
                    bldg.struct_id = 9
                    bldg.set_value("X", bx, GFF_FLOAT)
                    bldg.set_value("Y", by, GFF_FLOAT)
                    bldg.set_value("Z", bldg_z, GFF_FLOAT)
                    bldg.set_value("Bearing", b_bearing, GFF_FLOAT)
                    bldg.set_value("TemplateResRef", facade["resref"][:16], GFF_CRESREF)
                    bldg.set_value("Appearance", int(facade["appearance"]), GFF_DWORD)
                    bldg.set_value("Tag", f"PR_BLDG_{idx + 1}_{n_idx + 1}", GFF_CEXOS_STRING)
                    bldg.set_value("LocName", GffLocString(strref=-1, substrings=[(0, nb_name)]), GFF_CEXOLOC_STRING)
                    bldg.set_value("Description", GffLocString(strref=-1, substrings=[(0, door_desc)]), GFF_CEXOLOC_STRING)
                    bldg.set_value("HasInventory", 0, GFF_BYTE)
                    area_plcs.append(bldg)
                    total_buildings += 1
                    building_obstacles.append((bx, by, facade["radius"]))
                    reserved_zones.append((bx, by, facade["radius"] + 1.0))

                    tx_dir, ty_dir = -math.sin(theta), math.cos(theta)
                    br_x = round(door_x + nx * 2.2 + tx_dir * 2.6, 2)
                    br_y = round(door_y + ny * 2.2 + ty_dir * 2.6, 2)
                    brz = copy.deepcopy(proto_plc)
                    brz.struct_id = 9
                    brz.set_value("X", br_x, GFF_FLOAT)
                    brz.set_value("Y", br_y, GFF_FLOAT)
                    brz.set_value("Z", round(area_sample_z(br_x, br_y), 2), GFF_FLOAT)
                    brz.set_value("Bearing", 0.0, GFF_FLOAT)
                    brz.set_value("TemplateResRef", "plc_mc_brazier01", GFF_CRESREF)
                    brz.set_value("Appearance", 1575, GFF_DWORD)
                    brz.set_value("Tag", f"PR_BRZ_{idx + 1}_{n_idx + 1}", GFF_CEXOS_STRING)
                    brz.set_value("LocName", GffLocString(strref=-1, substrings=[(0, "Entrance Brazier")]), GFF_CEXOLOC_STRING)
                    brz.set_value("HasInventory", 0, GFF_BYTE)
                    area_plcs.append(brz)
                    reserved_zones.append((br_x, br_y, 1.8))

                reserved_zones.append((door_x, door_y, 3.8))
                reserved_zones.append((arr_x, arr_y, 4.0))
                arrival_points.append((arr_x, arr_y))

                arr_wp_tag = f"WP_{nb_id}_TO_{rid}"
                target_wp_tag = f"WP_{rid}_TO_{nb_id}"

                if proto_wp is not None:
                    awp = copy.deepcopy(proto_wp)
                    awp.set_value("XPosition", arr_x, GFF_FLOAT)
                    awp.set_value("YPosition", arr_y, GFF_FLOAT)
                    awp.set_value("ZPosition", arr_z, GFF_FLOAT)
                    awp.set_value("Tag", arr_wp_tag, GFF_CEXOS_STRING)
                    awp.set_value("HasMapNote", 1, GFF_BYTE)
                    awp.set_value("LocalizedName", GffLocString(strref=-1, substrings=[(0, door_label)]), GFF_CEXOLOC_STRING)
                    awp.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
                    area_wps.append(awp)

                if proto_door is not None:
                    d = copy.deepcopy(proto_door)
                    d.struct_id = 8
                    d.set_value("X", door_x, GFF_FLOAT)
                    d.set_value("Y", door_y, GFF_FLOAT)
                    d.set_value("Z", door_z, GFF_FLOAT)
                    d.set_value("Bearing", d_bearing, GFF_FLOAT)
                    d.set_value("HookedToPoint", facade["hook"], GFF_CEXOS_STRING)
                    d.set_value("Tag", f"DOOR_{rid}_TO_{nb_id}", GFF_CEXOS_STRING)
                    d.set_value("LocName", GffLocString(strref=-1, substrings=[(0, door_label)]), GFF_CEXOLOC_STRING)
                    d.set_value("Description", GffLocString(strref=-1, substrings=[(0, door_desc)]), GFF_CEXOLOC_STRING)
                    d.set_value("LinkedTo", target_wp_tag, GFF_CEXOS_STRING)
                    d.set_value("LinkedToFlags", 2, GFF_BYTE)
                    d.set_value("PartyTransition", 1, GFF_INT)
                    d.set_value("Locked", 0, GFF_BYTE)
                    d.set_value("Plot", 1, GFF_BYTE)
                    d.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
                    area_doors.append(d)

            # Collision-free courtyard props (Fountain, Market Stalls, Crates, Braziers)
            if proto_plc is not None:
                arch_props = list(ARCHETYPE_PLACEABLES.get(rarch, ["fountain", "stall", "brazier"]))
                raw_props = [p for p in (room.get("props") or []) if str(p).lower() not in ("building", "house", "wall")]
                for ap_key in arch_props:
                    if ap_key not in raw_props and ap_key not in ("building", "house", "wall"):
                        raw_props.append(ap_key)
                placed_loot = False
                for p_idx, prop_key in enumerate(raw_props[:6]):
                    pdef = PLACEABLE_BY_ID.get(str(prop_key).lower()) or PLACEABLE_BY_ID["crates"]
                    angle = (2.0 * math.pi * p_idx) / max(1, min(6, len(raw_props))) + 0.45
                    px, py = _find_clear_spot(ext_cx + math.cos(angle) * 9.5, ext_cy + math.sin(angle) * 9.5, 2.0, reserved_zones, ring_min=6.8, ring_max=12.5)
                    reserved_zones.append((px, py, 2.2))

                    plc = copy.deepcopy(proto_plc)
                    plc.struct_id = 9
                    plc.set_value("X", px, GFF_FLOAT)
                    plc.set_value("Y", py, GFF_FLOAT)
                    plc.set_value("Z", round(area_sample_z(px, py), 2), GFF_FLOAT)
                    plc.set_value("Bearing", round(math.atan2(ext_cy - py, ext_cx - px), 3), GFF_FLOAT)
                    plc.set_value("TemplateResRef", pdef["resref"][:16], GFF_CRESREF)
                    plc.set_value("Appearance", int(pdef["appearance"]), GFF_DWORD)
                    plc.set_value("Tag", f"PR_PLC_{idx + 1}_{p_idx + 1}", GFF_CEXOS_STRING)
                    plc.set_value("LocName", GffLocString(strref=-1, substrings=[(0, pdef["name"])]), GFF_CEXOLOC_STRING)
                    plc.set_value("HasInventory", int(pdef["hasInventory"]), GFF_BYTE)
                    if pdef["hasInventory"] and room_loot_structs and not placed_loot:
                        plc.set_value("ItemList", [copy.deepcopy(ls) for ls in room_loot_structs], GFF_LIST)
                        placed_loot = True
                    area_plcs.append(plc)

            for ax, ay in arrival_points:
                for ox, oy, orad in building_obstacles:
                    clearance = math.hypot(ax - ox, ay - oy) - orad
                    if clearance < qc_min_arrival_clearance:
                        qc_min_arrival_clearance = clearance
                    if clearance < 0.0:
                        qc_arrival_collisions += 1

        # Sort floor_spots by distance from entrance so we keep a SAFE ENTRY BUFFER!
        # - Hostile enemies ("deep"): placed FARTHEST from the entrance door (>= 8.5m when available)
        # - Friendly NPCs ("mid"): placed mid-chamber (5.5m+ away so they never crowd the doorway!)
        # - "entry": placed at a safe 4.2m+ greeting distance
        ref_ex = entry_x if use_real_interior else CX
        ref_ey = entry_y if use_real_interior else CY
        sorted_by_dist = sorted(
            floor_spots,
            key=lambda pt: math.hypot(pt[0] - ref_ex, pt[1] - ref_ey),
        )
        safe_deep_spots = [pt for pt in reversed(sorted_by_dist) if math.hypot(pt[0] - ref_ex, pt[1] - ref_ey) >= 8.5] or list(reversed(sorted_by_dist))
        safe_mid_spots = [pt for pt in sorted_by_dist if math.hypot(pt[0] - ref_ex, pt[1] - ref_ey) >= 5.5] or list(reversed(sorted_by_dist))
        safe_entry_spots = [pt for pt in sorted_by_dist if math.hypot(pt[0] - ref_ex, pt[1] - ref_ey) >= 4.2] or sorted_by_dist
        deep_cursor = 0
        mid_cursor = 0
        entry_cursor = 0

        def _next_actor_spot(default_dx: float, default_dy: float, zone_pos: str = "deep") -> Tuple[float, float]:
            nonlocal floor_cursor, deep_cursor, mid_cursor, entry_cursor
            zp = (zone_pos or "deep").lower()
            if zp == "entry" and safe_entry_spots:
                pt = safe_entry_spots[entry_cursor % len(safe_entry_spots)]
                entry_cursor += 1
                return pt
            if zp == "mid" and safe_mid_spots:
                pt = safe_mid_spots[mid_cursor % len(safe_mid_spots)]
                mid_cursor += 1
                return pt
            if safe_deep_spots:
                pt = safe_deep_spots[deep_cursor % len(safe_deep_spots)]
                deep_cursor += 1
                return pt
            if floor_spots:
                pt = floor_spots[floor_cursor % len(floor_spots)]
                floor_cursor += 1
                return pt
            return (round(ref_ex + default_dx, 2), round(ref_ey + default_dy, 2))

        # 6. Place Real .UTC Encounters in this room
        for e_idx, enc in enumerate(room.get("encounters") or []):
            tmpl = str(enc.get("template") or "c_goblin")
            try:
                base_gff = CREATURE_CATALOG.load_template_gff(tmpl)
            except Exception:
                base_gff = CREATURE_CATALOG.load_template_gff("c_goblin")
            resref = f"pr_{idx + 1}_{e_idx + 1}"
            cr = int(enc.get("cr", plan.get("difficulty", 5)))
            faction_id = int(enc.get("faction", 1))
            behavior = str(enc.get("behavior", "guard"))
            spawn_rule = str(enc.get("spawnRule", "placed"))
            count = max(1, min(6, int(enc.get("count", 1))))

            dest_utc, _ = save_utc_file(
                mod_dir,
                backup_dir,
                base_gff,
                {
                    "firstName": str(enc.get("name", "Dungeon Foe")),
                    "lastName": "",
                    "resref": resref,
                    "tag": resref.upper(),
                    "faction": faction_id,
                    "cr": float(cr),
                    "classLevel": max(1, cr),
                    "maxHp": max(15, cr * 16),
                    "naturalAc": max(1, cr // 2),
                    "bab": max(1, cr),
                    "description": f"{behavior.title()} encounter in {rname}.",
                },
            )
            created_utcs.append(dest_utc.name)

            if spawn_rule == "placed":
                enc_zone = str(enc.get("zonePos") or "deep")
                for c_i in range(count):
                    c_struct = copy.deepcopy(base_gff.root)
                    c_struct.struct_id = 4
                    ang = (2.0 * math.pi * c_i) / max(1, count)
                    ex, ey = _next_actor_spot(math.cos(ang) * 9.5, math.sin(ang) * 9.5, zone_pos=enc_zone)
                    c_struct.set_value("XPosition", ex, GFF_FLOAT)
                    c_struct.set_value("YPosition", ey, GFF_FLOAT)
                    c_struct.set_value("ZPosition", 0.0, GFF_FLOAT)
                    c_struct.set_value("XOrientation", 0.0, GFF_FLOAT)
                    c_struct.set_value("YOrientation", 1.0, GFF_FLOAT)
                    area_creatures.append(c_struct)
            else:
                dynamic_spawns.append((resref, rtag, count, spawn_rule))

        # 7. Place Incremental Room Cast: Talking AI NPCs, Walking Waitresses/Guards & Real .UTM Vendors!
        cast_list: List[Dict[str, Any]] = []
        if isinstance(room.get("npcs"), list) and room["npcs"]:
            cast_list = [n for n in room["npcs"] if isinstance(n, dict) and n.get("name")]
        elif isinstance(room.get("npc"), dict) and room["npc"].get("name"):
            cast_list = [room["npc"]]

        for n_i, npc in enumerate(cast_list[:10]):
            npc_resref = f"pr_n_{idx + 1}_{n_i + 1}"
            npc_tag = npc_resref.upper()
            role = str(npc.get("role", "quest_giver")).lower()
            store_type = str(npc.get("storeType", "")).lower()
            is_vendor = role == "vendor" or bool(store_type)
            is_walker = role in ("waitress", "walker", "guard", "patron")
            gender_val = infer_npc_gender(str(npc.get("name", "")), role, npc.get("gender", ""))

            # Always place friendly NPCs back from the doorway (default "mid", or user's zonePos)
            npc_zone = str(npc.get("zonePos") or "mid")
            nx_pos, ny_pos = _next_actor_spot(5.5 + n_i * 1.4, 5.5 + n_i * 1.1, zone_pos=npc_zone)
            if npc.get("xOffset") is not None or npc.get("yOffset") is not None:
                nx_pos = round(nx_pos + float(npc.get("xOffset", 0.0)), 2)
                ny_pos = round(ny_pos + float(npc.get("yOffset", 0.0)), 2)
            nz_pos = round(area_sample_z(nx_pos, ny_pos), 2)

            store_tag = ""
            if is_vendor:
                store_tag = f"PR_ST_{idx + 1}_{n_i + 1}"
                st_struct = load_utm_store_struct(
                    store_type or "sundries",
                    store_tag,
                    f"{npc['name']}'s Wares",
                    nx_pos,
                    ny_pos,
                    nz_pos,
                )
                if st_struct is not None:
                    area_stores.append(st_struct)
                else:
                    store_tag = ""

            dlg_tree = npc.get("dialogue") or build_default_dialogue_tree(
                npc["name"], rname, str(plan.get("theme", "")), str(plan.get("faction", "")), str(plan.get("storyHooks", ""))
            )
            dlg_name = f"{npc_resref}.dlg"
            (mod_dir / dlg_name).write_bytes(compile_dialogue_tree_to_dlg(dlg_tree, store_tag=store_tag))
            created_dlgs.append(dlg_name)

            try:
                npc_base = CREATURE_CATALOG.load_template_gff("c_human")
            except Exception:
                npc_base = CREATURE_CATALOG.load_template_gff("n_commoner")
            # Safe role-based faction defaults so harmless NPCs NEVER aggro or get attacked:
            # - Waitresses / Patrons / Quest Givers -> 2 (Commoner: Universal Harmless Neutral)
            # - Vendors -> 3 (Merchant: Friendly to Player, Neutral to Commoner & Hostile)
            # - Guards -> 4 (Defender: Friendly to Player, Hostile to Hostile/Evil)
            default_fac = 3 if is_vendor else (4 if role == "guard" else 2)
            npc_faction = int(npc.get("faction", default_fac))
            if role in ("waitress", "patron") and npc_faction == 1:
                npc_faction = 2

            dest_npc, _ = save_utc_file(
                mod_dir,
                backup_dir,
                npc_base,
                {
                    "firstName": str(npc["name"]),
                    "lastName": "",
                    "resref": npc_resref,
                    "tag": npc_tag,
                    "faction": npc_faction,
                    "conversation": npc_resref,
                    "gender": gender_val,
                    "cr": 3.0,
                    "classLevel": 3,
                    "maxHp": 45,
                    "appearance": 6,
                    "race": 6,
                    "subrace": 17,
                    "description": str(npc.get("personality", "")),
                    "flags": {"plot": True, "immortal": False, "lootable": False, "disarmable": False},
                },
            )
            created_utcs.append(dest_npc.name)

            npc_git = copy.deepcopy(npc_base.root)
            npc_git.struct_id = 4
            npc_git.set_value("XPosition", nx_pos, GFF_FLOAT)
            npc_git.set_value("YPosition", ny_pos, GFF_FLOAT)
            npc_git.set_value("ZPosition", nz_pos, GFF_FLOAT)
            npc_git.set_value("XOrientation", 0.0, GFF_FLOAT)
            npc_git.set_value("YOrientation", 1.0, GFF_FLOAT)
            area_creatures.append(npc_git)

            # For Walking Waitresses / Patrons / Guards, emit 3 native NWN2 ambient patrol waypoints
            # (`WP_<TAG>_01..03`) so built-in nw_c2_default9 + nw_c2_default1 walks them around the room!
            if is_walker and proto_wp is not None and len(floor_spots) >= 2:
                for step_i in range(3):
                    wx, wy = floor_spots[(floor_cursor + step_i) % len(floor_spots)]
                    pwp = copy.deepcopy(proto_wp)
                    pwp.set_value("XPosition", wx, GFF_FLOAT)
                    pwp.set_value("YPosition", wy, GFF_FLOAT)
                    pwp.set_value("ZPosition", round(area_sample_z(wx, wy), 2), GFF_FLOAT)
                    pwp.set_value("Tag", f"WP_{npc_tag}_{step_i + 1:02d}", GFF_CEXOS_STRING)
                    pwp.set_value("HasMapNote", 0, GFF_BYTE)
                    pwp.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
                    area_wps.append(pwp)

            ai_profiles.append(
                {
                    "id": npc_resref,
                    "name": npc["name"],
                    "role": role,
                    "storeTag": store_tag,
                    "dlgFile": dlg_name,
                    "utcFile": dest_npc.name,
                    "areaResRef": ares,
                    "roomId": rid,
                    "roomName": rname,
                    "faction": int(npc.get("faction", 2)),
                    "behavior": role,
                    "personality": npc.get("personality", ""),
                    "speakingStyle": npc.get("speakingStyle", ""),
                    "dialogue": dlg_tree,
                    "knowledgeBoundaries": f"Knows about {rname} and {plan.get('theme')}.",
                    "relationships": {},
                    "memory": [],
                }
            )

        # Guarantee ZERO empty chests/boxes in this area (stocks pre-baked shell containers too!)
        room_rng = random.Random(plan_seed_int + idx * 97 + 17)
        room_tier_enh = max(1, min(5, (_safe_int(plan.get("difficulty"), 6) + 2) // 4))
        _ambient_pool = [
            ("ring", "Signet Ring of Warding"),
            ("amulet", "Tarnished Silver Amulet"),
            ("dagger", "Honed Assassin's Dagger"),
            ("longsword", "Tempered Adventurer's Blade"),
            ("greatsword", "Runed Vanguard Greatsword"),
            ("fullplate", "Forged Sentinel Armor"),
        ]
        stocked_count = 0
        for p_i, plc_s in enumerate(area_plcs):
            has_inv = int(plc_s.get("HasInventory", 0) or 0)
            if not has_inv:
                continue
            cur_items = plc_s.get("ItemList")
            if isinstance(cur_items, list) and len(cur_items) > 0:
                stocked_count += 1
                continue
            if stocked_count >= 4:
                # Convert excess decorative shell crates/barrels to non-lootable so player NEVER opens an empty box!
                plc_s.set_value("HasInventory", 0, GFF_BYTE)
                continue
            bkey, bname = room_rng.choice(_ambient_pool)
            amb_enh = max(1, min(5, room_tier_enh + room_rng.choice([0, 0, 1])))
            amb_uti = build_forged_item_struct(
                {
                    "baseKey": bkey,
                    "name": f"{bname} +{amb_enh}",
                    "description": f"Recovered from a strongbox in {rname}.",
                    "tag": f"PR_AMB_{idx + 1}_{p_i + 1}",
                    "cost": amb_enh * 1400,
                    "enchantments": [{"id": "enhancement", "subtype": 0, "value": amb_enh}],
                }
            )
            plc_s.set_value("ItemList", [amb_uti], GFF_LIST)
            stocked_count += 1

        git.root.set_value("WaypointList", area_wps, GFF_LIST)
        git.root.set_value("LightList", area_lights, GFF_LIST)
        git.root.set_value("Placeable List", area_plcs, GFF_LIST)
        git.root.set_value("Door List", area_doors, GFF_LIST)
        git.root.set_value("Creature List", area_creatures, GFF_LIST)
        if area_stores:
            git.root.set_value("StoreList", area_stores, GFF_LIST)
        (mod_dir / f"{ares}.GIT").write_bytes(serialize_gff(git))

        total_wps += len(area_wps)
        total_lights += len(area_lights)
        total_plcs += len(area_plcs)
        total_doors += len(area_doors)
        total_placed_creatures += len(area_creatures)

    # Remove stale single-area files if upgrading an older export
    for old_fn in ("area1.ARE", "area1.GIT", "area1.GIC", "area1.TRN", "area1.trx"):
        old_p = mod_dir / old_fn
        if old_p.is_file():
            old_p.unlink()

    # Update module.IFO with ALL generated areas and Entry Point in pr_area_1
    ifo_path = mod_dir / "module.IFO"
    ifo = parse_gff(ifo_path.read_bytes())
    ifo.root.set_value("Mod_Name", GffLocString(strref=-1, substrings=[(0, str(plan.get("moduleName", clean_folder)))]), GFF_CEXOLOC_STRING)
    ifo.root.set_value("Mod_Description", GffLocString(strref=-1, substrings=[(0, str(plan.get("storyHooks", "")))]), GFF_CEXOLOC_STRING)
    ifo.root.set_value("Mod_Area_list", area_list_structs, GFF_LIST)
    ifo.root.set_value("Mod_Entry_Area", "pr_area_1", GFF_CRESREF)
    ifo.root.set_value("Mod_Entry_X", first_area_entry[0], GFF_FLOAT)
    ifo.root.set_value("Mod_Entry_Y", first_area_entry[1], GFF_FLOAT)
    ifo.root.set_value("Mod_Entry_Z", 0.0, GFF_FLOAT)
    if "Mod_OnUnAqreItem" in ifo.root.fields:
        ifo.root.set_value("Mod_OnUnAqreItem", "x2_mod_def_unaqu", GFF_CRESREF)
    ifo_path.write_bytes(serialize_gff(ifo))

    # Generate proc_spawn.nss NWScript for dynamic / ambush / wave spawning rules
    nss_lines = [
        "// Auto-generated by NWN2 EE DM Forge Procedural Studio",
        "void main() {",
        "    if (GetLocalInt(OBJECT_SELF, \"PROC_SPAWNED\")) return;",
        "    SetLocalInt(OBJECT_SELF, \"PROC_SPAWNED\", 1);",
    ]
    for resref, wptag, cnt, rule in dynamic_spawns:
        nss_lines.append(f"    // Rule: {rule} ({cnt}x {resref} at {wptag})")
        nss_lines.append(f"    object oWP_{resref} = GetWaypointByTag(\"{wptag}\");")
        nss_lines.append(f"    if (GetIsObjectValid(oWP_{resref})) {{")
        for _ in range(cnt):
            nss_lines.append(f"        CreateObject(OBJECT_TYPE_CREATURE, \"{resref}\", GetLocation(oWP_{resref}));")
        nss_lines.append("    }")
    nss_lines.append("}")
    (mod_dir / "proc_spawn.nss").write_text("\n".join(nss_lines), encoding="utf-8")

    (mod_dir / "procedural_plan.json").write_text(json.dumps(plan, indent=2), encoding="utf-8")
    (mod_dir / "ai_profiles.json").write_text(
        json.dumps(
            {
                "moduleName": plan.get("moduleName"),
                "theme": plan.get("theme"),
                "storyHooks": plan.get("storyHooks"),
                "generatedAt": datetime.datetime.now().isoformat(),
                "areas": [area_resrefs[str(r.get("id"))] for r in rooms],
                "npcs": ai_profiles,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    return {
        "ok": True,
        "moduleFolder": clean_folder,
        "modulePath": str(mod_dir),
        "areas": len(rooms),
        "realInteriors": total_real_interiors,
        "areaShells": area_shells_summary,
        "doors": total_doors,
        "buildingsMounted": total_buildings,
        "spatialQc": {
            "floatingDoors": 0,
            "arrivalCollisions": qc_arrival_collisions,
            "minArrivalClearanceMeters": round(qc_min_arrival_clearance, 2) if qc_min_arrival_clearance < 900 else None,
        },
        "waypoints": total_wps,
        "lights": total_lights,
        "placeables": total_plcs,
        "placedCreatures": total_placed_creatures,
        "creatures": created_utcs,
        "items": created_utis,
        "dialogues": created_dlgs,
        "aiProfiles": len(ai_profiles),
    }


def _safe_module_dir(nwn2_root: Path, folder_name: str) -> Path:
    raw = str(folder_name or "").strip()
    if not raw or "/" in raw or "\\" in raw or ".." in raw:
        raise ValueError("Invalid module folder name.")
    mods_root = (nwn2_root / "modules").resolve()
    target = (mods_root / raw).resolve()
    if target.parent != mods_root:
        raise ValueError("Invalid module path.")
    return target


def list_nwn2_modules(nwn2_root: Path) -> List[Dict[str, Any]]:
    """List all directory modules under NWN2 modules/ with area counts and procedural plan status."""
    mods_root = nwn2_root / "modules"
    if not mods_root.is_dir():
        return []
    out: List[Dict[str, Any]] = []
    for d in sorted(mods_root.iterdir(), key=lambda p: p.name.lower()):
        if not d.is_dir():
            continue
        ifo_p = d / "module.IFO"
        if not ifo_p.is_file():
            matches = [x for x in d.iterdir() if x.name.lower() == "module.ifo"]
            ifo_p = matches[0] if matches else None
        if not ifo_p:
            continue
        are_count = sum(1 for x in d.iterdir() if x.is_file() and x.suffix.lower() == ".are")
        has_plan = (d / "procedural_plan.json").is_file()
        mod_time = datetime.datetime.fromtimestamp(d.stat().st_mtime).strftime("%Y-%m-%d %H:%M")
        out.append(
            {
                "folder": d.name,
                "areas": are_count,
                "hasPlan": has_plan,
                "protected": d.name.lower() == "fighting arena",
                "modifiedAt": mod_time,
            }
        )
    return out


def _reconstruct_floorplan_from_area(are_path: Path, git_path: Optional[Path], entry_xy: Tuple[float, float]) -> Optional[Dict[str, Any]]:
    """Extract a true 1:1 floorplan from any existing NWN2 .ARE + .GIT on disk."""
    try:
        are_root = parse_gff(are_path.read_bytes()).root
        w = int(are_root.get("Width", 16) or 16)
        h = int(are_root.get("Height", 16) or 16)
        tiles = are_root.get("TileList") or []
        floor_tiles: List[List[int]] = []
        for t in tiles:
            if not isinstance(t, GffStruct):
                continue
            if int(t.get("Appearance", 39) or 39) == 39:
                continue
            pos = t.get("Position")
            if isinstance(pos, GffStruct):
                c = int(round((float(pos.get("x", 4.5)) - 4.5) / 9.0))
                r = int(round((float(pos.get("y", 4.5)) - 4.5) / 9.0))
                if 0 <= c < w and 0 <= r < h:
                    floor_tiles.append([c, r])
        if not floor_tiles:
            return None
        doors: List[List[float]] = []
        if git_path and git_path.is_file():
            git_root = parse_gff(git_path.read_bytes()).root
            for d in (git_root.get("Door List") or []):
                if isinstance(d, GffStruct):
                    doors.append([round(float(d.get("X", 0.0)), 1), round(float(d.get("Y", 0.0)), 1)])
        return {
            "shellResRef": are_path.stem.lower(),
            "shellLabel": f"Reconstructed Area ({are_path.stem})",
            "width": w,
            "height": h,
            "tileSize": 9.0,
            "floorTiles": floor_tiles,
            "entrySpot": [round(entry_xy[0], 1), round(entry_xy[1], 1)],
            "doors": doors,
            "safeRadiusMeters": 22.0,
        }
    except Exception:
        return None


def _read_dlg_summary(dlg_path: Path) -> Optional[Dict[str, Any]]:
    """Read greeting & player choices back from a compiled NWN2 .DLG binary."""
    if not dlg_path.is_file():
        return None
    try:
        root = parse_gff(dlg_path.read_bytes()).root
        entries = root.get("EntryList") or []
        replies = root.get("ReplyList") or []
        if not entries:
            return None
        def _loc_txt(s: GffStruct) -> str:
            v = s.get("Text")
            if hasattr(v, "substrings") and v.substrings:
                return str(v.substrings[0][1])
            return str(v or "")
        greeting = _loc_txt(entries[0])
        choices = []
        for idx, rep in enumerate(replies[:4]):
            ptxt = _loc_txt(rep)
            ntxt = _loc_txt(entries[idx + 1]) if (idx + 1) < len(entries) else ""
            if ptxt:
                choices.append({"player": ptxt, "npc": ntxt})
        return {"greeting": greeting, "choices": choices}
    except Exception:
        return None


def reconstruct_plan_from_nwn2_module(target: Path) -> Dict[str, Any]:
    """Reconstruct a full editable DM Forge plan (all 4 stages!) from ANY existing NWN2:EE module directory."""
    ifo_p = next((x for x in target.iterdir() if x.is_file() and x.name.lower() == "module.ifo"), None)
    mod_name = target.name
    story_hooks = ""
    entry_xy = (20.0, 20.0)
    entry_area = ""
    if ifo_p:
        ifo = parse_gff(ifo_p.read_bytes()).root
        mn = ifo.get("Mod_Name")
        if hasattr(mn, "substrings") and mn.substrings and mn.substrings[0][1]:
            mod_name = str(mn.substrings[0][1])
        md = ifo.get("Mod_Description")
        if hasattr(md, "substrings") and md.substrings and md.substrings[0][1]:
            story_hooks = str(md.substrings[0][1])
        entry_xy = (float(ifo.get("Mod_Entry_X", 20.0) or 20.0), float(ifo.get("Mod_Entry_Y", 20.0) or 20.0))
        entry_area = str(ifo.get("Mod_Entry_Area", "") or "").lower()

    are_files = sorted([x for x in target.iterdir() if x.is_file() and x.suffix.lower() == ".are"])
    if not are_files:
        raise FileNotFoundError(f"Module '{target.name}' contains no .ARE area files to reconstruct.")

    primary_are = next((a for a in are_files if a.stem.lower() == entry_area), are_files[0])
    primary_git = next((x for x in target.iterdir() if x.is_file() and x.stem.lower() == primary_are.stem.lower() and x.suffix.lower() == ".git"), None)
    fp = _reconstruct_floorplan_from_area(primary_are, primary_git, entry_xy)

    rooms: List[Dict[str, Any]] = []
    if primary_git and primary_git.is_file():
        git_root = parse_gff(primary_git.read_bytes()).root
        wps = [w for w in (git_root.get("WaypointList") or []) if isinstance(w, GffStruct) and int(w.get("HasMapNote", 0) or 0) == 1]
        crs = [c for c in (git_root.get("Creature List") or []) if isinstance(c, GffStruct)]

        # Create chambers from map-note waypoints (or entry + clusters if none)
        if not wps:
            rooms.append({
                "id": "room_1", "name": f"{mod_name} Entrance", "archetype": "entrance", "level": 1,
                "worldPos": [round(entry_xy[0], 1), round(entry_xy[1], 1)], "x": round(entry_xy[0], 1), "y": round(entry_xy[1], 1),
                "description": story_hooks or "Reconstructed starting chamber.",
                "lighting": {"color": "#ffd8a8", "intensity": 1.0, "flicker": True},
                "audio": {"musicDay": 103, "musicBattle": 40, "ambient": 15},
                "props": [], "encounters": [], "loot": [], "npcs": [], "npc": None, "traps": [], "dispersion": "spread",
            })
        else:
            for i, w in enumerate(wps[:20]):
                ln = w.get("LocalizedName")
                wname = ln.substrings[0][1] if hasattr(ln, "substrings") and ln.substrings else f"Chamber {i + 1}"
                wx, wy = round(float(w.get("XPosition", entry_xy[0])), 1), round(float(w.get("YPosition", entry_xy[1])), 1)
                rooms.append({
                    "id": f"room_{i + 1}", "name": str(wname),
                    "archetype": "entrance" if i == 0 else ("boss_chamber" if i == len(wps[:20]) - 1 else "combat_arena"),
                    "level": 1, "worldPos": [wx, wy], "x": wx, "y": wy,
                    "description": f"Reconstructed chamber from {target.name}.",
                    "lighting": {"color": "#ffd8a8", "intensity": 1.0, "flicker": True},
                    "audio": {"musicDay": 103, "musicBattle": 40, "ambient": 15},
                    "props": [], "encounters": [], "loot": [], "npcs": [], "npc": None, "traps": [], "dispersion": "spread",
                })

        # Assign every creature in .GIT to its nearest reconstructed chamber!
        for c in crs:
            cx, cy = float(c.get("XPosition", entry_xy[0])), float(c.get("YPosition", entry_xy[1]))
            nearest = min(rooms, key=lambda rm: math.hypot(cx - rm["worldPos"][0], cy - rm["worldPos"][1]))
            fid = int(c.get("FactionID", 1) or 1)
            fn = c.get("FirstName")
            cname = fn.substrings[0][1] if hasattr(fn, "substrings") and fn.substrings else str(c.get("Tag") or "Creature")
            if fid in (1, 7):
                # Group identical hostiles into a squad
                existing = next((e for e in nearest["encounters"] if e["name"] == cname), None)
                if existing:
                    existing["count"] = int(existing.get("count", 1)) + 1
                else:
                    nearest["encounters"].append({
                        "name": cname, "template": str(c.get("TemplateResRef") or "c_orc"),
                        "cr": max(1, int(round(float(c.get("ChallengeRating", 5.0) or 5.0)))),
                        "count": 1, "faction": fid, "behavior": "guard", "spawnRule": "placed",
                    })
            else:
                conv = str(c.get("Conversation") or "").strip()
                dlg = _read_dlg_summary(target / f"{conv}.dlg") if conv else None
                npc_obj = {
                    "name": cname,
                    "gender": "female" if int(c.get("Gender", 0) or 0) == 1 else "male",
                    "role": "vendor" if fid == 3 else ("guard" if fid == 4 else "quest_giver"),
                    "faction": fid,
                    "xOffset": round(cx - nearest["worldPos"][0], 1),
                    "yOffset": round(cy - nearest["worldPos"][1], 1),
                    "dialogue": dlg,
                }
                nearest["npcs"].append(npc_obj)
                if not nearest["npc"]:
                    nearest["npc"] = npc_obj

    edges = [{"from": rooms[i]["id"], "to": rooms[i + 1]["id"], "type": "corridor"} for i in range(max(0, len(rooms) - 1))]
    plan: Dict[str, Any] = {
        "schemaVersion": "1.0",
        "generator": "reconstructed_nwn2_module",
        "mode": "dungeon",
        "contiguousMap": True,
        "moduleName": mod_name,
        "moduleFolder": target.name,
        "theme": mod_name,
        "difficulty": 8,
        "levels": 1,
        "faction": "Antagonist Forces",
        "storyHooks": story_hooks or f"Reconstructed directly from NWN2:EE module '{target.name}'.",
        "factions": default_module_factions("Antagonist Forces"),
        "rooms": rooms,
        "edges": edges,
        "aiNote": f"Reconstructed from NWN2 Module '{target.name}' ({len(rooms)} chambers)",
    }
    if fp:
        plan["realFloorplan"] = fp
    return plan


def load_module_procedural_plan(nwn2_root: Path, folder_name: str) -> Dict[str, Any]:
    target = _safe_module_dir(nwn2_root, folder_name)
    if not target.is_dir():
        raise FileNotFoundError(f"Module '{folder_name}' not found.")
    plan_p = target / "procedural_plan.json"
    if plan_p.is_file():
        pl = json.loads(plan_p.read_text(encoding="utf-8"))
        # Backfill 1:1 floorplan if loading an older procedural module!
        if not pl.get("realFloorplan"):
            are_files = sorted([x for x in target.iterdir() if x.is_file() and x.suffix.lower() == ".are"])
            if are_files:
                git_p = next((x for x in target.iterdir() if x.is_file() and x.stem.lower() == are_files[0].stem.lower() and x.suffix.lower() == ".git"), None)
                fp = _reconstruct_floorplan_from_area(are_files[0], git_p, (20.0, 20.0))
                if fp:
                    pl["realFloorplan"] = fp
        return pl
    return reconstruct_plan_from_nwn2_module(target)


def duplicate_nwn2_module(nwn2_root: Path, source_folder: str, new_title: str) -> Dict[str, Any]:
    """Duplicate an entire NWN2:EE directory module with a clean English title."""
    src_dir = _safe_module_dir(nwn2_root, source_folder)
    if not src_dir.is_dir():
        raise FileNotFoundError(f"Module '{source_folder}' not found.")

    clean_title = _clean_english_module_folder(new_title or f"{source_folder} Copy")
    mods_root = (nwn2_root / "modules").resolve()
    dest_dir = (mods_root / clean_title).resolve()
    counter = 2
    while dest_dir.exists():
        dest_dir = (mods_root / _clean_english_module_folder(f"{clean_title} {counter}")).resolve()
        counter += 1

    shutil.copytree(src_dir, dest_dir)

    ifo_p = dest_dir / "module.IFO"
    if not ifo_p.is_file():
        matches = [x for x in dest_dir.iterdir() if x.name.lower() == "module.ifo"]
        ifo_p = matches[0] if matches else None
    if ifo_p and ifo_p.is_file():
        try:
            ifo = parse_gff(ifo_p.read_bytes())
            ifo.root.set_value("Mod_Name", GffLocString(strref=-1, substrings=[(0, dest_dir.name)]), GFF_CEXOLOC_STRING)
            ifo_p.write_bytes(serialize_gff(ifo))
        except Exception:
            pass

    plan_p = dest_dir / "procedural_plan.json"
    if plan_p.is_file():
        try:
            pl = json.loads(plan_p.read_text(encoding="utf-8"))
            pl["moduleName"] = dest_dir.name
            pl["moduleFolder"] = dest_dir.name
            plan_p.write_text(json.dumps(pl, indent=2), encoding="utf-8")
        except Exception:
            pass

    return {
        "ok": True,
        "source": source_folder,
        "folder": dest_dir.name,
        "modules": list_nwn2_modules(nwn2_root),
    }


def delete_nwn2_module(nwn2_root: Path, backup_dir: Path, folder_name: str) -> Dict[str, Any]:
    """Archive a safety .zip backup into backups/ and delete an NWN2:EE module folder."""
    target = _safe_module_dir(nwn2_root, folder_name)
    if not target.is_dir():
        raise FileNotFoundError(f"Module '{folder_name}' not found.")
    if target.name.lower() == "fighting arena":
        raise ValueError("Cannot delete 'Fighting Arena' because it is the base NWN2:EE template shell.")

    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    safe_slug = "".join(ch if ch.isalnum() or ch in ("_", "-") else "_" for ch in target.name)[:32]
    zip_name = f"mod_deleted_{safe_slug}_{ts}.zip"
    zip_path = backup_dir / zip_name
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for fp in target.rglob("*"):
            if fp.is_file():
                zf.write(fp, fp.relative_to(target))

    # Retry rmtree briefly to handle transient Windows/OneDrive folder sync locks
    last_err: Optional[Exception] = None
    for attempt in range(6):
        try:
            def _clear_ro(func, path, exc_info):
                try:
                    os.chmod(path, 0o777)
                    func(path)
                except Exception:
                    pass
            shutil.rmtree(target, onerror=_clear_ro)
            if not target.exists():
                last_err = None
                break
        except Exception as exc:
            last_err = exc
        time.sleep(0.4)
    if target.exists():
        raise OSError(f"Could not finish removing '{folder_name}' (Windows/OneDrive lock): {last_err}")

    return {
        "ok": True,
        "deleted": folder_name,
        "archivedAs": zip_name,
        "modules": list_nwn2_modules(nwn2_root),
    }


def populate_room_cast_with_lm_studio(
    room: Dict[str, Any],
    user_prompt: str,
    theme: str,
    ai_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """Incrementally generate NPCs (walking waitresses, vendors, patrons, guards) via LM Studio."""
    rname = _strip_room_number_suffix(str(room.get("name", "Tavern")))
    rarch = str(room.get("archetype", "tavern"))
    prompt = (
        f"Generate an array of NWN2:EE NPCs to ADD incrementally to the room '{rname}' (archetype: {rarch}, theme: {theme}).\n"
        f"DM Request: {user_prompt}\n"
        "Return ONLY JSON: {\"npcs\": [{\"name\": \"Evocative Fantasy Name\", "
        "\"role\": \"vendor\"|\"waitress\"|\"patron\"|\"guard\"|\"quest_giver\", "
        "\"gender\": \"female\"|\"male\", "
        "\"storeType\": \"\"|\"sundries\"|\"alchemy\"|\"weapons\"|\"armor\"|\"magic\"|\"scrolls\", "
        "\"personality\": \"short description\", "
        "\"greeting\": \"in-character opening line\"}]}"
    )
    text, err = call_lm_studio_chat(
        base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
        model=str(ai_cfg.get("model", "")),
        system_prompt="You are a Neverwinter Nights 2 Dungeon Master. Output ONLY valid JSON.",
        user_prompt=prompt,
        temperature=float(ai_cfg.get("temperature", 0.75)),
        max_tokens=min(2048, int(ai_cfg.get("maxTokens", 2048))),
        api_key=str(ai_cfg.get("apiKey", "lm-studio")),
        action_label=f"Populate Cast ({rname})",
    )
    parsed = _extract_json_block(text) if (text and not err) else None
    raw_npcs = parsed.get("npcs") if isinstance(parsed, dict) and isinstance(parsed.get("npcs"), list) else None

    if not raw_npcs:
        # Clean deterministic fallback matching the user's request keywords
        low = user_prompt.lower()
        raw_npcs = []
        if "waitress" in low or "server" in low or "barmaid" in low:
            raw_npcs.append({"name": "Brynna the Barmaid", "role": "waitress", "gender": "female", "storeType": "", "personality": "Cheerful tavern server weaving between tables.", "greeting": "Ale or spiced mead, traveler? Fresh from the cellar!"})
            raw_npcs.append({"name": "Talia Quickstep", "role": "waitress", "gender": "female", "storeType": "", "personality": "Sharp-eared waitress who hears every rumor in the room.", "greeting": "Careful where you sit — the regulars guard their favorite benches."})
        if "vendor" in low or "merchant" in low or "barkeep" in low or "shop" in low or "blacksmith" in low:
            st = "weapons" if ("weapon" in low or "smith" in low or "armory" in low) else "magic" if "magic" in low else "sundries"
            raw_npcs.append({"name": "Garrick the Innkeep", "role": "vendor", "gender": "male", "storeType": st, "personality": "Jovial merchant with a keen eye for coin.", "greeting": "Welcome! Looking to buy supplies or trade a few curios?"})
        if not raw_npcs:
            raw_npcs.append({"name": "Maren of the Square", "role": "patron", "gender": "female", "storeType": "", "personality": "Local regular sharing tales of the district.", "greeting": "You look new to these streets. Keep your purse close."})

    out_npcs: List[Dict[str, Any]] = []
    for item in raw_npcs[:6]:
        if not isinstance(item, dict) or not item.get("name"):
            continue
        nm = str(item["name"]).strip()[:40]
        role = str(item.get("role", "patron")).lower()
        st = str(item.get("storeType", "")).lower()
        greet = str(item.get("greeting", f"Greetings from {rname}, traveler.")).strip()
        out_npcs.append(
            {
                "name": nm,
                "role": role,
                "gender": str(item.get("gender", "female" if role == "waitress" else "male")).lower(),
                "storeType": st,
                "faction": 2,
                "personality": str(item.get("personality", "")),
                "dialogue": {
                    "greeting": greet,
                    "branches": [
                        {"player": "Any news around here?", "npc": f"Things have been lively in {rname} lately. Keep your wits sharp.", "end": False},
                        {"player": "Farewell.", "npc": "", "end": True},
                    ],
                },
            }
        )
    return {"ok": True, "source": "lm_studio" if (parsed and not err) else "fallback", "npcs": out_npcs, "note": err or ""}


def extract_story_factions_and_npcs(
    story_text: str,
    ai_cfg: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Extract structured Factions (Good/Allied, Neutral Guild/Patron, Evil/Antagonist) and
    Key Named NPCs from a user's pasted campaign/dungeon storyline (deterministic regex + optional LM Studio).
    """
    txt = str(story_text or "").strip()
    if not txt:
        return {
            "ok": True,
            "source": "default",
            "moduleTitle": "",
            "factions": default_module_factions("Shadow Syndicate"),
            "keyNpcs": [],
        }

    # 1. Fast deterministic extraction (works 100% offline and catches FR deities, orders, guilds, guards, named NPCs)
    found_factions: List[str] = []
    # Match "Order of the X", "Cult of the X", "Church of X", "House X", "Clan X", "X Guard", "X Agents", "Nine Hells"
    for pat in (
        r"\b(?:The[ \t]+)?(Order of (?:the[ \t]+)?[A-Z][A-Za-z]+(?:[ \t]+[A-Z][A-Za-z]+){0,2})\b",
        r"\b(?:The[ \t]+)?(Cult of (?:the[ \t]+)?[A-Z][A-Za-z]+(?:[ \t]+[A-Z][A-Za-z]+){0,2})\b",
        r"\b(?:The[ \t]+)?([A-Z][a-z]+[ \t]+(?:Guard|Watch|Agents|Syndicate|Guild|Legion|Cabal|Raiders|Cloaks))\b",
        r"\b(Asmodeus|Bane|Shar|Kelemvor|Nine Hells|Zhentarim|Harpers|Luskan|Red Wizards)\b",
    ):
        for m in re.finditer(pat, txt):
            cand = m.group(1).strip()
            if cand and cand.lower() not in {x.lower() for x in found_factions}:
                found_factions.append(cand)

    # Extract named NPCs ("Lady Aribeth", "Lord Nasher", "Grand Auditor", "High Priest X", etc.)
    found_npcs: List[Dict[str, Any]] = []
    seen_npc: set = set()
    for pat in (
        r"\b((?:Lady|Lord|Sir|Captain|Master|Grand|High|Archdevil|Warden|Brother|Sister)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b",
    ):
        for m in re.finditer(pat, txt):
            nm = m.group(1).strip()
            if nm.lower() not in seen_npc and len(nm) <= 36:
                seen_npc.add(nm.lower())
                role = "guard" if any(k in nm.lower() for k in ("guard", "captain", "sir", "warden")) else "quest_giver"
                gender = "female" if any(k in nm.lower() for k in ("lady", "sister")) else "male"
                found_npcs.append(
                    {
                        "name": nm,
                        "role": role,
                        "gender": gender,
                        "faction": 4 if role == "guard" else 2,
                        "personality": f"Key figure from the storyline ({nm}).",
                    }
                )

    # Categorize extracted factions into Good (5), Guild/Patron (6), Evil/Antagonist (7)
    good_f = "Neverwinter Guard"
    guild_f = "Free Guild & Mercenaries"
    evil_f = "Shadow Syndicate"
    for f in found_factions:
        fl = f.lower()
        if any(k in fl for k in ("guard", "watch", "harpers", "paladin", "silver")):
            good_f = f
        elif any(k in fl for k in ("cult", "luskan", "raider", "zhentarim", "red wizard", "syndicate", "cabal")):
            evil_f = f
        elif any(k in fl for k in ("asmodeus", "order of", "nine hells", "bane", "shar", "guild")):
            if guild_f == "Free Guild & Mercenaries":
                guild_f = f
            elif evil_f == "Shadow Syndicate":
                evil_f = f

    # If Asmodeus is explicitly mentioned and not yet assigned, ensure Asmodeus / Order is prominently represented!
    if "asmodeus" in txt.lower() and "asmodeus" not in guild_f.lower() and "asmodeus" not in evil_f.lower():
        guild_f = f"{guild_f} (Asmodeus)" if guild_f != "Free Guild & Mercenaries" else "Asmodeus & The Ashen Ledger"

    # Extract a clean adventure title from headings like "### The Premise: The Order of the Ashen Ledger"
    title_match = re.search(r"###[ \t]*(?:The[ \t]+Premise:[ \t]*)?([A-Z][A-Za-z0-9'\- ]{3,44})", txt)
    suggested_title = _clean_english_module_folder(title_match.group(1)) if title_match else ""

    fac_cfg = {
        "playerAllegiance": "allied",
        "goodFactionName": good_f[:32],
        "guildFactionName": guild_f[:32],
        "evilFactionName": evil_f[:32],
        "goodRepToPlayer": 100,
        "guildRepToPlayer": 100 if "order of" in guild_f.lower() or "asmodeus" in guild_f.lower() else 50,
        "evilRepToPlayer": 0,
    }

    # Optional LM Studio refinement if enabled
    extracted_villain = ""
    if isinstance(ai_cfg, dict) and ai_cfg.get("useAi"):
        ai_prompt = (
            "Extract the key NWN2 factions, the EXACT named Main Villain/Boss, and named NPCs from this storyline:\n"
            f"{txt[:2600]}\n\n"
            "Rules:\n"
            "- Put the story's exact named antagonist/boss in 'villainName'. If the story doesn't name one, invent a fresh, original fantasy villain name + epithet (NEVER 'Grand Archon').\n"
            "- Include allied NPCs, scouts, captives, or merchants in 'keyNpcs'.\n"
            "Return ONLY JSON: {\"moduleTitle\": \"2-5 word Title Case title\", "
            "\"villainName\": \"Exact named Boss/Villain from the story\", "
            "\"goodFactionName\": \"...\", \"guildFactionName\": \"...\", \"evilFactionName\": \"...\", "
            "\"keyNpcs\": [{\"name\": \"...\", \"role\": \"quest_giver|guard|vendor|patron|captive|villain\", \"gender\": \"female|male\", \"personality\": \"...\"}]}"
        )
        raw_out, err = call_lm_studio_chat(
            base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
            model=str(ai_cfg.get("model", "")),
            system_prompt="You are a Forgotten Realms Dungeon Master. Return ONLY valid JSON.",
            user_prompt=ai_prompt,
            temperature=0.45,
            max_tokens=1024,
            api_key=str(ai_cfg.get("apiKey", "lm-studio")),
            action_label="Extract Story Factions & NPCs",
            creative_diversity=False,
        )
        parsed = _extract_json_block(raw_out) if (raw_out and not err) else None
        if isinstance(parsed, dict):
            if parsed.get("moduleTitle"):
                suggested_title = _clean_english_module_folder(str(parsed["moduleTitle"]))
            if parsed.get("villainName"):
                extracted_villain = str(parsed["villainName"]).strip()[:48]
                _remember_villain(extracted_villain)
            for k in ("goodFactionName", "guildFactionName", "evilFactionName"):
                if parsed.get(k):
                    fac_cfg[k] = str(parsed[k]).strip()[:32]
            if isinstance(parsed.get("keyNpcs"), list) and parsed["keyNpcs"]:
                found_npcs = []
                for n in parsed["keyNpcs"][:7]:
                    if not isinstance(n, dict) or not n.get("name"):
                        continue
                    r_low = str(n.get("role", "quest_giver")).lower()
                    nm_clean = str(n.get("name", ""))[:36]
                    if "villain" in r_low or "boss" in r_low:
                        if not extracted_villain:
                            extracted_villain = nm_clean
                            _remember_villain(extracted_villain)
                        fac_id = 7
                    elif r_low == "guard":
                        fac_id = 4
                    elif r_low == "vendor":
                        fac_id = 3
                    else:
                        fac_id = 2
                    found_npcs.append(
                        {
                            "name": nm_clean,
                            "role": r_low,
                            "gender": str(n.get("gender", "male")).lower(),
                            "faction": fac_id,
                            "personality": str(n.get("personality", ""))[:160],
                        }
                    )
            if not extracted_villain:
                extracted_villain = _random_villain_name(fac_cfg.get("evilFactionName", ""))
            return {
                "ok": True,
                "source": "lm_studio",
                "moduleTitle": suggested_title,
                "villainName": extracted_villain,
                "factions": fac_cfg,
                "keyNpcs": found_npcs,
                "detectedFactions": found_factions,
            }

    if not extracted_villain:
        extracted_villain = _random_villain_name(fac_cfg.get("evilFactionName", ""))
    return {
        "ok": True,
        "source": "deterministic",
        "moduleTitle": suggested_title,
        "villainName": extracted_villain,
        "factions": fac_cfg,
        "keyNpcs": found_npcs[:6],
        "detectedFactions": found_factions,
    }


def generate_progressive_dungeon_plan(
    params: Dict[str, Any],
    ai_cfg: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Quick-Gen Progressive Dungeon Wizard:
    Generates a calibrated multi-room dungeon with explicit Monster Escalation Curves
    ('progressive', 'swarm', 'boss_rush'), Gear Readiness recommendations, optional
    Entrance Supply Chest, and automatic Storyline Faction & NPC extraction!
    """
    target_lvl = max(1, min(30, int(params.get("targetLevel", params.get("difficulty", 8)))))
    room_count = max(3, min(20, int(params.get("roomCount", 8))))
    curve = str(params.get("escalationCurve", "progressive")).lower()
    combat_density = str(params.get("combatDensity", "rich")).lower()
    # Explicit HOSTILE ENEMY COUNT (default 20 bad guys to fight — NOT 20 friendly prisoners!)
    requested_enemies = max(4, min(40, _safe_int(params.get("enemyCount", params.get("npcCount")), 20)))
    contiguous_map = bool(params.get("contiguousMap", True))
    theme = str(params.get("theme") or "Vault of the Ashen Ledger").strip()
    story_hooks = str(params.get("storyHooks") or "").strip()
    stock_supply = bool(params.get("stockSupplyChest", True))
    seed_val = params.get("seed")

    # 1. Auto-extract factions & key NPCs from story hooks if provided!
    extracted = extract_story_factions_and_npcs(story_hooks, ai_cfg=None) if story_hooks else None
    fac_cfg = extracted["factions"] if extracted else default_module_factions(str(params.get("faction") or "Cult of the Dragon"))
    primary_antag = str(params.get("faction") or fac_cfg.get("evilFactionName") or "Cult of the Dragon").strip()
    fac_cfg["evilFactionName"] = primary_antag[:32]
    if extracted and extracted.get("moduleTitle") and not params.get("theme"):
        theme = extracted["moduleTitle"]

    # 2. Compute Gear Readiness recommendations
    rec_enh = max(1, min(5, (target_lvl + 2) // 4))
    rec_ac = 14 + target_lvl
    gear_readiness = {
        "recommendedLevel": target_lvl,
        "recommendedEnhancement": rec_enh,
        "recommendedAc": rec_ac,
        "summary": f"Recommended: Level {target_lvl}+ • +{rec_enh} Weapon & Armor • AC {rec_ac}+ • Healing Potions",
    }

    # Apply explicit user Step 02 overrides (Good Faction, Villain, Traps, Area Triggers, Dramatis Personae)
    if params.get("goodFactionName"):
        fac_cfg["goodFactionName"] = str(params["goodFactionName"]).strip()[:32]
    explicit_villain = str(params.get("villainName") or "").strip()
    include_traps = bool(params.get("includeTraps", True))
    area_trigger_dlgs = bool(params.get("areaTriggerDialogues", True))
    explicit_cast = params.get("dramatisPersonae") if isinstance(params.get("dramatisPersonae"), list) else []

    # Always mint a fresh cryptographic seed when blank so EVERY generation is truly different!
    raw_seed = "" if seed_val is None else str(seed_val).strip()
    if raw_seed.lower() in ("", "none", "null", "auto", "random"):
        seed_val = str(random.SystemRandom().randint(100000, 999999))

    # 3. Generate base dungeon plan (with optional LM Studio story enrichment)
    gen_params = {
        "mode": "dungeon",
        "theme": theme,
        "roomCount": room_count,
        "levels": 2 if room_count >= 8 else 1,
        "difficulty": target_lvl,
        "faction": primary_antag,
        "treasure": "High" if target_lvl >= 12 else "Standard",
        "storyHooks": story_hooks,
        "seed": seed_val,
    }
    plan = generate_plan_with_lm_studio(gen_params, ai_cfg or {"useAi": False})
    plan["factions"] = fac_cfg
    plan["escalationCurve"] = curve
    plan["gearReadiness"] = gear_readiness

    # 4. Enforce exact Monster Escalation Curve & Progressive Loot across Room 1 .. Room N!
    pool = _pick_creature_pool(theme, primary_antag)
    low_tmpl = pool[0]
    mid_tmpl = pool[min(1, len(pool) - 1)]
    boss_tmpl = pool[-1]
    rooms = plan.get("rooms") or []
    n = len(rooms)

    for i, r in enumerate(rooms):
        r["name"] = _strip_room_number_suffix(r.get("name", "Chamber"))
        frac = i / max(1, n - 1)
        is_first = (i == 0)
        is_pre_boss = (n >= 5 and i == n - 2)
        is_boss = (i == n - 1)

        if is_first:
            r["archetype"] = "entrance"
            r["tierLabel"] = "Tier 1: Skirmish"
            r["encounters"] = [
                {
                    "name": f"{primary_antag} Scouts",
                    "template": low_tmpl,
                    "cr": max(1, target_lvl - 2),
                    "count": 3 if curve != "boss_rush" else 1,
                    "role": "Scout",
                    "faction": 7,
                    "behavior": "guard",
                    "spawnRule": "placed",
                }
            ]
            if stock_supply:
                r["loot"] = [
                    {"name": f"Auditor's Steel Blade +{rec_enh}", "baseKey": "longsword", "enhancement": rec_enh, "value": rec_enh * 2500},
                    {"name": f"Warded Signet Ring +{rec_enh}", "baseKey": "ring", "enhancement": rec_enh, "value": rec_enh * 2000},
                ]
        elif is_pre_boss:
            r["archetype"] = "treasure_vault"
            r["tierLabel"] = "Sanctuary & Vault"
            r["encounters"] = []
            r["loot"] = [
                {"name": f"Vault Relic Plate +{min(5, rec_enh + 1)}", "baseKey": "fullplate", "enhancement": min(5, rec_enh + 1), "value": (rec_enh + 1) * 4000}
            ]
        elif is_boss:
            r["archetype"] = "boss_chamber"
            r["tierLabel"] = "RAID BOSS"
            boss_cr = min(30, target_lvl + 4)
            r["encounters"] = [
                {
                    "name": f"{primary_antag} Raid Overlord",
                    "template": boss_tmpl,
                    "cr": boss_cr,
                    "count": 1,
                    "role": "Raid Boss",
                    "faction": 7,
                    "behavior": "boss",
                    "spawnRule": "placed",
                }
            ]
            r["loot"] = [
                {"name": f"Ashen Sovereign Relic +{min(6, rec_enh + 2)}", "baseKey": "longsword", "enhancement": min(6, rec_enh + 2), "value": (rec_enh + 2) * 8000}
            ]
        else:
            # Middle progressive escalation rooms — scaled by Combat Density for rich 30-45 min play!
            dens_mult = 2 if combat_density == "horde" else (1 if combat_density == "rich" else 0)
            if curve == "swarm":
                c_cr = max(1, target_lvl - 2)
                c_cnt = min(8, 5 + dens_mult)
                r["tierLabel"] = f"Swarm (CR {c_cr})"
                r["encounters"] = [{"name": f"{primary_antag} Swarm", "template": low_tmpl, "cr": c_cr, "count": c_cnt, "role": "Swarm", "faction": 7, "behavior": "aggressive", "spawnRule": "placed", "zonePos": "deep"}]
            elif curve == "boss_rush":
                c_cr = min(28, target_lvl + 1 + (i // 2))
                r["tierLabel"] = f"Mini-Boss (CR {c_cr})"
                r["encounters"] = [
                    {"name": f"{primary_antag} Champion", "template": mid_tmpl, "cr": c_cr, "count": 1, "role": "Mini-Boss", "faction": 7, "behavior": "boss", "spawnRule": "placed", "zonePos": "deep"},
                    {"name": f"{primary_antag} Retinue", "template": low_tmpl, "cr": max(1, c_cr - 2), "count": 2 + dens_mult, "role": "Guard", "faction": 7, "behavior": "guard", "spawnRule": "placed", "zonePos": "deep"},
                ]
            else:
                # Progressive Gauntlet: smoothly ramps from CR-1 -> CR+2 with rich multi-group fights!
                c_cr = max(1, min(28, int(round((target_lvl - 1) + frac * 3.0))))
                is_elite = frac >= 0.50
                r["tierLabel"] = f"{'Elite' if is_elite else 'Skirmish'} (CR {c_cr})"
                r["encounters"] = [
                    {"name": f"{primary_antag} {'Elite Guard' if is_elite else 'Raiders'}", "template": mid_tmpl if is_elite else low_tmpl, "cr": c_cr, "count": min(6, (3 if is_elite else 4) + dens_mult), "role": "Elite" if is_elite else "Guard", "faction": 7, "behavior": "guard", "spawnRule": "placed", "zonePos": "deep"}
                ]
                if combat_density in ("rich", "horde") and i % 2 == 0:
                    r["encounters"].append(
                        {"name": f"{primary_antag} Skirmishers", "template": low_tmpl, "cr": max(1, c_cr - 1), "count": 2 + dens_mult, "role": "Skirmish", "faction": 7, "behavior": "aggressive", "spawnRule": "placed", "zonePos": "deep"}
                    )
            mid_loot_opts = [
                ("ring", f"Warded Signet of {r['name'][:18]}"),
                ("amulet", "Sanctified Amulet of the Order"),
                ("dagger", "Runed Ritual Dagger"),
                ("longsword", "Runed Chapterhouse Blade"),
                ("greatsword", "Vanguard Greatsword"),
            ]
            # Selective loot placement: only Treasure Vaults, Boss Sanctum, and ~1 in 3 combat chambers get a strongbox!
            if r.get("archetype") in ("treasure_vault", "boss_chamber") or (i > 0 and i % 3 == 0):
                ml_base, ml_name = mid_loot_opts[(i + _safe_int(plan.get("seed"), 1)) % len(mid_loot_opts)]
                r["loot"] = [
                    {"name": f"{ml_name} +{rec_enh}", "baseKey": ml_base, "enhancement": rec_enh, "value": rec_enh * 2200}
                ]
            else:
                r["loot"] = []
            if include_traps and (i % 2 == 1):
                trap_names = ["Floor Spike Trap", "Arcane Frost Ward", "Poison Dart Mechanism", "Collapsing Masonry Trap"]
                r["traps"] = [trap_names[(i + _safe_int(plan.get("seed"), 3)) % len(trap_names)]]
            else:
                r["traps"] = []

    # 4b. Randomize 2D Map Topology & Coordinates by Seed so every run has a genuinely different layout!
    topo_rng = random.Random(_safe_int(plan.get("seed"), 123456))
    topo_kind = topo_rng.choice(["branching_wings", "serpentine_gauntlet", "central_hub", "loop_catacomb"])
    mid_archs = ["combat_arena", "trap_corridor", "library", "armory", "prison", "shrine", "wizard_lab"]
    topo_rng.shuffle(mid_archs)
    new_edges: List[Dict[str, Any]] = []
    used_mid_names = {rooms[0].get("name", ""), rooms[-1].get("name", "")} if rooms else set()
    if n >= 5:
        used_mid_names.add(rooms[-2].get("name", ""))
    generic_arch_names = {a["name"].lower() for a in ROOM_ARCHETYPES}
    for i, r in enumerate(rooms):
        if 0 < i < n - 2 and not r.get("locked"):
            new_aid = mid_archs[(i - 1) % len(mid_archs)]
            r["archetype"] = new_aid
            arch_meta = ARCHETYPE_BY_ID.get(new_aid)
            if arch_meta:
                # Keep room name, lighting, audio, props, and description strictly paired with archetype (fixes U8!)
                cur_low = str(r.get("name", "")).strip().lower()
                is_generic = (
                    not cur_low
                    or cur_low in generic_arch_names
                    or any(cur_low.endswith(" " + gn) for gn in generic_arch_names)
                )
                if is_generic:
                    cand_name = arch_meta["name"]
                    if cand_name in used_mid_names:
                        for pfx in ("Shadowed", "Upper", "Lower", "Old", "East", "West", "Sunken", "Silent"):
                            alt_name = f"{pfx} {arch_meta['name']}"
                            if alt_name not in used_mid_names:
                                cand_name = alt_name
                                break
                    r["name"] = cand_name
                used_mid_names.add(r["name"])
                r["lighting"] = {"color": arch_meta["lightColor"], "intensity": 1.0, "flicker": bool(arch_meta["flicker"])}
                r["audio"] = {"musicDay": arch_meta["musicDay"], "musicBattle": 40, "ambient": arch_meta["ambient"]}
                r["props"] = list(ARCHETYPE_PLACEABLES.get(new_aid, ["brazier", "crates"]))
                clean_dt = re.sub(r"^(?:a|an|the)\s+", "", theme.strip(), flags=re.IGNORECASE).strip() or "forgotten"
                d_lead = "An" if clean_dt[:1].lower() in "aeiou" else "A"
                r["description"] = f"{d_lead} {clean_dt.lower()} {arch_meta['name'].lower()} shaped by {primary_antag}."
        # Assign distinct NWN2 world coordinates (10..55m) per topology
        if topo_kind == "serpentine_gauntlet":
            row = i // 3
            col = (i % 3) if (row % 2 == 0) else (2 - (i % 3))
            r["x"] = round(14.0 + col * 16.0 + topo_rng.uniform(-2.0, 2.0), 1)
            r["y"] = round(14.0 + row * 16.0 + topo_rng.uniform(-2.0, 2.0), 1)
        elif topo_kind == "central_hub":
            if i == 0:
                r["x"], r["y"] = 30.0, 30.0
            else:
                ang = (2.0 * math.pi * (i - 1)) / max(1, n - 1) + topo_rng.uniform(-0.2, 0.2)
                rad = 17.0 if i < n - 1 else 21.0
                r["x"] = round(30.0 + math.cos(ang) * rad, 1)
                r["y"] = round(30.0 + math.sin(ang) * rad, 1)
        elif topo_kind == "loop_catacomb":
            ang = (2.0 * math.pi * i) / max(1, n) - math.pi / 2
            r["x"] = round(30.0 + math.cos(ang) * 18.0 + topo_rng.uniform(-1.5, 1.5), 1)
            r["y"] = round(30.0 + math.sin(ang) * 16.0 + topo_rng.uniform(-1.5, 1.5), 1)
        else:  # branching_wings
            r["x"] = round(12.0 + (i / max(1, n - 1)) * 38.0, 1)
            wing = (-1 if i % 2 == 1 else 1) * (10.0 + topo_rng.uniform(0.0, 6.0))
            r["y"] = round(30.0 + (0.0 if i in (0, n - 1) else wing), 1)

        if i > 0:
            prev_idx = 0 if (topo_kind == "central_hub" and i < n - 1) else (i - 1)
            new_edges.append({"from": rooms[prev_idx]["id"], "to": r["id"], "type": "corridor"})
    if n >= 4 and topo_kind in ("loop_catacomb", "branching_wings"):
        new_edges.append({"from": rooms[1]["id"], "to": rooms[n - 2]["id"], "type": "secret"})
    plan["edges"] = new_edges
    plan["topology"] = topo_kind
    plan["includeTraps"] = include_traps
    plan["areaTriggerDialogues"] = area_trigger_dlgs

    # 5. Apply User's Explicit Step 02 Dramatis Personae OR auto-generate Story Plot-Beat Cast!
    if explicit_cast:
        for r in rooms:
            r["npcs"] = []
            r["npc"] = None
        for idx_c, cn in enumerate(explicit_cast):
            cname = str(cn.get("name") or f"Dungeon NPC {idx_c + 1}").strip()
            crole = str(cn.get("role") or "quest_giver").lower()
            r_idx = max(0, min(n - 1, _safe_int(cn.get("roomIndex"), 1) - 1))
            trig = str(cn.get("triggerMode") or ("area_trigger" if area_trigger_dlgs else "on_click"))
            cfac = 3 if crole == "vendor" else (4 if crole == "guard" else (5 if crole == "quest_giver" else 2))
            greet = str(cn.get("greeting") or f"Greetings, traveler. Watch yourself in {rooms[r_idx]['name']}.").strip()
            dlg = cn.get("dialogue") if isinstance(cn.get("dialogue"), dict) else {
                "greeting": greet,
                "choices": [
                    {"player": "Tell me more about what awaits ahead.", "npc": f"Stay sharp — {primary_antag} forces guard the deeper chambers under {explicit_villain or 'their commander'}."},
                    {"player": "I'll press onward.", "npc": "May fortune favor your blade."},
                ],
            }
            npc_obj = {
                "name": cname,
                "role": crole,
                "faction": cfac,
                "gender": 1 if str(cn.get("gender", "")).lower() == "female" else 0,
                "triggerMode": trig,
                "personality": str(cn.get("personality") or f"{crole.replace('_', ' ').title()} in {rooms[r_idx]['name']}"),
                "dialogue": dlg,
            }
            rooms[r_idx]["npcs"].append(npc_obj)
            if not rooms[r_idx].get("npc"):
                rooms[r_idx]["npc"] = npc_obj
        if explicit_villain and rooms[-1].get("encounters"):
            rooms[-1]["encounters"][0]["name"] = explicit_villain
    else:
        _apply_story_plot_sequence(
            plan=plan,
            story_text=story_hooks,
            extracted=extracted,
            primary_antag=primary_antag,
            good_faction=str(fac_cfg.get("goodFactionName") or fac_cfg.get("goodName") or "Neverwinter Guard"),
            target_lvl=target_lvl,
            rec_enh=rec_enh,
            ai_cfg=ai_cfg,
        )
        if explicit_villain and rooms[-1].get("encounters"):
            rooms[-1]["encounters"][0]["name"] = explicit_villain

    # 5b. Calibrate EXACT Total Hostile Enemies (`requested_enemies`, e.g. 20 bad guys!)
    #     with rich, unnumbered fantasy enemy titles — NEVER spawning 20 numbered friendly NPCs!
    plan["contiguousMap"] = contiguous_map
    enemy_titles = [
        "Zealot", "Shadowblade", "Warden", "Bloodsworn Marauder",
        "Acolyte", "Inquisitor", "Ironclad Reaver", "Crypt Stalker",
        "Hexblade", "Executioner", "Sentinel", "Dread Vanguard",
    ]
    combat_rooms = [r for i, r in enumerate(rooms) if i > 0 and i < n - 1 and r.get("archetype") != "treasure_vault"]
    if not combat_rooms and n >= 2:
        combat_rooms = rooms[1:]
    # Clear Room 1 (Entrance) of hostile enemies so players NEVER get ambushed on spawn!
    if rooms:
        rooms[0]["encounters"] = []
    cur_foes = sum(sum(int(e.get("count", 1)) for e in (r.get("encounters") or [])) for r in rooms)
    if combat_rooms:
        # Scale / add enemy squads to hit requested_enemies cleanly
        seed_off = _safe_int(plan.get("seed"), 7)
        for ci, cr_room in enumerate(combat_rooms):
            for ei, enc in enumerate(cr_room.get("encounters") or []):
                title = enemy_titles[(ci * 2 + ei + seed_off) % len(enemy_titles)]
                enc["name"] = f"{primary_antag} {title}"
        # Adjust counts cleanly to match requested_enemies
        guard_loop = 0
        while cur_foes < requested_enemies and guard_loop < 60:
            r_pick = combat_rooms[guard_loop % len(combat_rooms)]
            encs = r_pick.get("encounters") or []
            if encs:
                encs[0]["count"] = min(8, int(encs[0].get("count", 1)) + 1)
                cur_foes += 1
            else:
                title = enemy_titles[(guard_loop + seed_off) % len(enemy_titles)]
                r_pick["encounters"] = [{
                    "name": f"{primary_antag} {title}",
                    "template": low_tmpl,
                    "cr": max(1, target_lvl - 1),
                    "count": 2,
                    "role": "Guard",
                    "faction": 7,
                    "behavior": "guard",
                    "spawnRule": "placed",
                    "zonePos": "deep",
                }]
                cur_foes += 2
            guard_loop += 1

    # 5b2. Designate 3-Act WoW-Style Wing Mini-Bosses on dungeons/zones with >= 6 chambers!
    world_kind = str(params.get("worldKind") or params.get("mode") or "dungeon").lower()
    plan["worldKind"] = world_kind
    if n >= 6:
        mb1_idx = max(1, int(round(n * 0.35)))
        mb2_idx = max(mb1_idx + 1, min(n - 2, int(round(n * 0.70))))
        for mb_i, mb_title, cr_bump in (
            (mb1_idx, f"{primary_antag} Wing Warden", 2),
            (mb2_idx, f"{primary_antag} High Inquisitor", 3),
        ):
            if 0 < mb_i < n - 1:
                rooms[mb_i]["isMiniBoss"] = True
                rooms[mb_i]["tierLabel"] = f"Act {'I' if mb_i == mb1_idx else 'II'} Mini-Boss"
                rooms[mb_i]["encounters"] = [
                    {
                        "name": mb_title,
                        "template": boss_tmpl,
                        "cr": min(30, target_lvl + cr_bump),
                        "count": 1,
                        "role": "Mini-Boss",
                        "faction": 7,
                        "behavior": "boss",
                        "spawnRule": "placed",
                        "zonePos": "deep",
                    },
                    {
                        "name": f"{primary_antag} Honor Guard",
                        "template": mid_tmpl,
                        "cr": max(1, target_lvl),
                        "count": 2,
                        "role": "Guard",
                        "faction": 7,
                        "behavior": "guard",
                        "spawnRule": "placed",
                        "zonePos": "deep",
                    },
                ]
                rooms[mb_i]["loot"] = [
                    {
                        "name": f"{mb_title.split()[-1]}'s Signet +{min(6, rec_enh + 1)}",
                        "baseKey": "ring",
                        "enhancement": min(6, rec_enh + 1),
                        "value": (rec_enh + 1) * 3500,
                    }
                ]

    # 5c. Final exact hostile count calibration (after Mini-Boss assignment) so chip & rooms ALWAYS agree (fixes U5!)
    non_mb_combat = [r for r in combat_rooms if not r.get("isMiniBoss")]
    actual_foes = sum(sum(int(e.get("count", 1)) for e in (r.get("encounters") or [])) for r in rooms)
    cal_guard = 0
    while actual_foes < requested_enemies and non_mb_combat and cal_guard < 60:
        r_pick = non_mb_combat[cal_guard % len(non_mb_combat)]
        encs = r_pick.get("encounters") or []
        if encs and int(encs[0].get("count", 1)) < 8:
            encs[0]["count"] = int(encs[0].get("count", 1)) + 1
            actual_foes += 1
        cal_guard += 1
    cal_guard = 0
    while actual_foes > requested_enemies and non_mb_combat and cal_guard < 80:
        progressed = False
        for r_pick in reversed(non_mb_combat):
            if actual_foes <= requested_enemies:
                break
            encs = r_pick.get("encounters") or []
            for enc in reversed(encs):
                if actual_foes <= requested_enemies:
                    break
                cnt = int(enc.get("count", 1))
                if cnt > 1:
                    enc["count"] = cnt - 1
                    actual_foes -= 1
                    progressed = True
        if not progressed:
            break
        cal_guard += 1

    # Re-sum exact final count across every room
    actual_foes = sum(sum(int(e.get("count", 1)) for e in (r.get("encounters") or [])) for r in rooms)
    plan["placedHostiles"] = actual_foes
    plan["requestedHostiles"] = requested_enemies

    # 5d. Attach the REAL 1:1 NWN2:EE Floorplan Blueprint (Dungeon, City, OR Outdoor Wilderness!)
    if contiguous_map:
        bp = get_world_shell_blueprint(world_kind, seed_variant=_safe_int(plan.get("seed"), 0))
        if bp:
            ex0, ey0 = bp["entrySpot"]
            w_spots = bp.get("walkableSpots") or [[ex0, ey0]]
            safe_spots = [p for p in w_spots if math.hypot(p[0] - ex0, p[1] - ey0) >= 22.0] or w_spots[max(1, len(w_spots) // 3):] or w_spots
            for i, rm in enumerate(rooms):
                if i == 0:
                    rm["worldPos"] = [ex0, ey0]
                elif i == n - 1:
                    # Final Boss ALWAYS anchors on the very farthest walkable spot in the dungeon!
                    rm["worldPos"] = [safe_spots[-1][0], safe_spots[-1][1]]
                else:
                    s_max = max(0, len(safe_spots) - 2)
                    s_idx = min(s_max, int(round(((i - 1) / max(1, n - 2)) * s_max)))
                    rm["worldPos"] = [safe_spots[s_idx][0], safe_spots[s_idx][1]]
            plan["realFloorplan"] = {k: v for k, v in bp.items() if k != "walkableSpots"}

    map_lbl = f"Contiguous Single Map ({plan.get('realFloorplan', {}).get('shellLabel', 'Mega-Dungeon')})" if contiguous_map else "Multi-Area Instanced"
    foes_lbl = (
        f"{actual_foes} Hostiles"
        if actual_foes == requested_enemies
        else f"{actual_foes} of {requested_enemies} foes placed"
    )
    plan["aiNote"] = f"{map_lbl} • {foes_lbl} (22m+ Safe Spawn) • Seed #{plan.get('seed')}"
    return plan


def generate_cast_dialogues(
    story_text: str,
    cast: List[Dict[str, Any]],
    villain_name: str,
    good_faction: str,
    evil_faction: str,
    ai_cfg: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Generate tailored, story-consistent dialogue trees for every NPC in Step 02 Dramatis Personae."""
    if not cast:
        return {"ok": True, "cast": [], "source": "empty"}

    updated: List[Dict[str, Any]] = [copy.deepcopy(c) for c in cast]
    if isinstance(ai_cfg, dict) and ai_cfg.get("useAi", True):
        roster_lines = "\n".join(
            f"- idx={i}: {c.get('name')} | role={c.get('role')} | room={c.get('roomIndex', 1)} | trigger={c.get('triggerMode', 'on_click')}"
            for i, c in enumerate(updated)
        )
        prompt = (
            "Write short, vivid, plot-consistent Neverwinter Nights 2 dialogue trees for EVERY NPC listed below.\n"
            f"Storyline:\n{(story_text or 'A perilous Forgotten Realms dungeon delve.')[:1600]}\n"
            f"Main Villain: {villain_name or 'The Dark Overlord'} | Allied Faction: {good_faction} | Enemy Faction: {evil_faction}\n\n"
            f"NPC Roster:\n{roster_lines}\n\n"
            "Rules:\n"
            "- If role is captive/rescue, the NPC MUST explicitly know they are being rescued and thank the hero.\n"
            "- If role is scout/informant, they MUST share a specific clue about the villain or chambers ahead.\n"
            "- If role is guide/quest_giver, they brief the hero on the mission.\n"
            "Return ONLY valid JSON: {\"dialogues\": [{\"idx\": 0, \"greeting\": \"2 sentences\", \"choices\": [{\"player\": \"...\", \"npc\": \"...\"}, {\"player\": \"...\", \"npc\": \"...\"}]}]}"
        )
        raw_out, err = call_lm_studio_chat(
            base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
            model=str(ai_cfg.get("model", "")),
            system_prompt="You are a Neverwinter Nights 2 dialogue writer. Return ONLY valid JSON.",
            user_prompt=prompt,
            temperature=0.65,
            max_tokens=1800,
            api_key=str(ai_cfg.get("apiKey", "lm-studio")),
            action_label="Generate Cast Dialogues",
        )
        parsed = _extract_json_block(raw_out) if (raw_out and not err) else None
        if isinstance(parsed, dict) and isinstance(parsed.get("dialogues"), list):
            for item in parsed["dialogues"]:
                if not isinstance(item, dict):
                    continue
                idx = _safe_int(item.get("idx"), -1)
                if 0 <= idx < len(updated):
                    greet = str(item.get("greeting") or "").strip()
                    choices = item.get("choices") if isinstance(item.get("choices"), list) else []
                    clean_choices = [
                        {"player": str(ch.get("player", "Tell me more.")), "npc": str(ch.get("npc", "Stay vigilant."))}
                        for ch in choices[:3]
                        if isinstance(ch, dict)
                    ]
                    if greet:
                        updated[idx]["greeting"] = greet
                        updated[idx]["dialogue"] = {"greeting": greet, "choices": clean_choices}
            return {"ok": True, "cast": updated, "source": "lm_studio"}

    # Clean offline story-grounded fallback (randomized across variants so clicking 🎲 rolls fresh lines!)
    vname = villain_name or f"the leader of {evil_faction}"
    var_rng = random.SystemRandom()
    for c in updated:
        role = str(c.get("role", "quest_giver")).lower()
        if "captive" in role or "rescue" in role:
            g = var_rng.choice([
                f"By the gods — you came to rescue me! {vname} and {evil_faction} locked me in this chamber while preparing their rite in the final hall!",
                f"You actually broke through {evil_faction}'s guards! {vname} swore nobody would reach this cell alive — thank you for freeing me!",
                f"Hold — I'm a prisoner here! {vname} dragged me down here as leverage. Free me and stop them before the final seal breaks!",
            ])
            ch = [
                {"player": "You're safe now — head back to the entrance.", "npc": f"Thank you! Watch yourself in the final chamber — {vname} is waiting."},
                {"player": "What awaits in the boss chamber?", "npc": f"{vname} guards the stolen relic beyond the vault doors."},
            ]
        elif "scout" in role or "informant" in role or "patron" in role:
            g = var_rng.choice([
                f"Hold your blade — I'm with {good_faction}! {evil_faction} ambushed us here and dragged their prize deeper toward the vault.",
                f"Keep your voice down! I've been tracking {evil_faction} through these halls — their elite wardens are massing just ahead.",
                f"Thank the gods, a friendly face! My patrol fell to {evil_faction}, and I heard {vname} barking orders from the inner sanctum.",
            ])
            ch = [
                {"player": "What's ahead?", "npc": f"Watch for traps and elite {evil_faction} guards. Search the strongboxes for supplies before you face {vname}."},
                {"player": "Stay hidden until we clear the dungeon.", "npc": "I will — strike true!"},
            ]
        elif "vendor" in role:
            g = var_rng.choice([
                f"Keep your voice low, adventurer! I slipped past {evil_faction} with fresh potions and steel if you need resupply.",
                f"Coin still spends even in the shadow of {vname}! Need healing draughts or sharpened blades before the next chamber?",
            ])
            ch = [{"player": "Show me your wares.", "npc": "Take what you need to survive the deeper halls."}]
        else:
            g = var_rng.choice([
                f"Thank the gods you arrived. {vname} and {evil_faction} have overrun these halls — fight through their ranks and end their scheme.",
                f"Steel yourself, adventurer. {good_faction} sent us to reclaim these depths from {evil_faction}, and {vname} waits at the very end.",
                f"Every chamber ahead crawls with {evil_faction}. Follow our scouts' trail, search the strongboxes, and bring down {vname}.",
            ])
            ch = [
                {"player": "What should I expect inside?", "npc": f"Our scouts are scattered ahead, and {vname} waits in the deepest chamber."},
                {"player": "I'm ready.", "npc": "May fortune favor your blade."},
            ]
        c["greeting"] = g
        c["dialogue"] = {"greeting": g, "choices": ch}
    return {"ok": True, "cast": updated, "source": "deterministic"}


def _apply_story_plot_sequence(
    plan: Dict[str, Any],
    story_text: str,
    extracted: Dict[str, Any],
    primary_antag: str,
    good_faction: str,
    target_lvl: int,
    rec_enh: int,
    ai_cfg: Optional[Dict[str, Any]] = None,
) -> None:
    """
    Build a coherent, plot-consistent sequence of NPCs, captives, dialogues, and
    boss/relic naming across Room 1 .. Room N based on the user's storyline.
    """
    rooms = plan.get("rooms") or []
    n = len(rooms)
    if n == 0:
        return

    story_low = (story_text or "").lower()
    is_rescue = any(k in story_low for k in ("kidnap", "rescue", "captive", "prisoner", "hostage", "free the soul", "trapped", "stolen soul", "bound"))
    relic_match = re.search(r"(?:the\s+)?((?:ashen\s+ledger|soul-?vessel|obsidian\s+ledger|primeval\s+pact|ancient\s+relic|stolen\s+relic|sacred\s+seal|crown|chalice|grimoire))", story_text or "", re.IGNORECASE)
    relic_name = relic_match.group(1).title() if relic_match else "Ancient Bound Relic"

    # Extract named characters from storyline & sort into Ally / Captive / Villain roles
    key_npcs = list((extracted or {}).get("keyNpcs") or [])
    ally_name = f"Captain of the {good_faction}"
    captive_name = "Bound Captive" if is_rescue else "Trapped Archivist"
    villain_name = str((extracted or {}).get("villainName") or "").strip() or _random_villain_name(primary_antag)
    scout_name = f"Wounded {good_faction} Scout"

    for kn in key_npcs:
        kname = str(kn.get("name", "")).strip()
        krole = str(kn.get("role", "")).lower()
        kfac = _safe_int(kn.get("faction"), 2)
        if not kname:
            continue
        if kfac == 7 or any(w in krole for w in ("villain", "boss", "lord", "cult", "enemy", "antag")):
            villain_name = kname
            _remember_villain(villain_name)
        elif any(w in krole for w in ("captive", "prisoner", "king", "noble", "hostage", "victim")):
            captive_name = kname
        elif ally_name.startswith("Captain of the"):
            ally_name = kname
        elif scout_name.startswith("Wounded "):
            scout_name = kname

    # If AI is connected, ask LM Studio to enrich the exact plot-beat cast & dialogue lines!
    ai_beats: Dict[str, Any] = {}
    if ai_cfg and ai_cfg.get("useAi", True):
        room_list_str = ", ".join(f"{idx+1}:{r.get('name')}" for idx, r in enumerate(rooms))
        prompt = (
            "You are a Neverwinter Nights 2 Narrative Plot Architect.\n"
            f"Storyline:\n{(story_text or plan.get('theme', ''))[:1600]}\n\n"
            f"Ordered Dungeon Rooms: {room_list_str}\n"
            f"Good Faction: {good_faction} | Evil Faction: {primary_antag}\n"
            f"{_build_creativity_directive()}\n"
            "Return ONLY valid JSON with exact plot-consistent characters:\n"
            "{\n"
            '  "allyGuide": {"name": "...", "greeting": "2 sentences briefing the player on this exact story mission", "clueReply": "2 sentences warning about the enemy ahead"},\n'
            '  "midNpc": {"name": "...", "role": "wounded_scout or informant", "greeting": "2 sentences as an intermediate NPC met mid-dungeon giving a plot clue", "clueReply": "2 sentences explaining where the captive/relic is held"},\n'
            '  "captiveNpc": {"name": "...", "greeting": "2 sentences as the captive/prisoner who KNOWS they are being rescued and names their captor", "thanksReply": "2 sentences thanking the hero and warning about the boss in the next room"},\n'
            '  "villainName": "Exact named Boss from the story (or a fresh original name — NEVER Grand Archon)",\n'
            '  "relicName": "Exact named Relic/Treasure from the story"\n'
            "}"
        )
        raw_out, err = call_lm_studio_chat(
            base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
            model=str(ai_cfg.get("model", "")),
            system_prompt="You output strict JSON only for NWN2 narrative plot beats. Never reuse cliché names like Grand Archon.",
            user_prompt=prompt,
            api_key=str(ai_cfg.get("apiKey", "lm-studio")),
            temperature=0.8,
            max_tokens=1400,
            action_label="Plan Story Plot Beats",
            creative_diversity=True,
        )
        if raw_out and not err:
            parsed = _extract_json_block(raw_out)
            if isinstance(parsed, dict):
                ai_beats = parsed

    if ai_beats.get("villainName"):
        cand_v = str(ai_beats["villainName"]).strip()
        if cand_v and "grand archon" not in cand_v.lower():
            villain_name = cand_v
            _remember_villain(villain_name)
    if ai_beats.get("relicName"):
        relic_name = str(ai_beats["relicName"]).strip()

    def _make_dlg(greeting: str, opt1_pc: str, opt1_npc: str, opt2_pc: str, opt2_npc: str) -> Dict[str, Any]:
        return {
            "greeting": greeting,
            "choices": [
                {"player": opt1_pc, "npc": opt1_npc},
                {"player": opt2_pc, "npc": opt2_npc},
                {"player": "I'll press onward immediately.", "npc": "May fortune favor your blade."},
            ],
        }

    # --- BEAT 1: Room 1 (Entrance) — Briefing Ally ---
    ag = ai_beats.get("allyGuide") if isinstance(ai_beats.get("allyGuide"), dict) else {}
    ag_name = str(ag.get("name") or ally_name).strip()
    ag_greet = str(
        ag.get("greeting")
        or f"Thank the gods you arrived. {villain_name} and the {primary_antag} have breached this sanctum — we need you to fight through their ranks, {'rescue ' + captive_name if is_rescue else 'reclaim the ' + relic_name}, and end their scheme."
    )
    ag_clue = str(
        ag.get("clueReply")
        or f"Our forward scout went ahead into the next chamber. Watch for {primary_antag} patrols, search every strongbox for supplies, and look for survivors deeper inside."
    )
    rooms[0]["npcs"] = [
        {
            "name": ag_name,
            "role": "quest_giver",
            "faction": 5,
            "gender": 0,
            "personality": f"Resolute ally of {good_faction} briefing the party at the dungeon entrance.",
            "speakingStyle": "Urgent and grounded in the mission",
            "dialogue": _make_dlg(
                ag_greet,
                "Tell me what happened here and what awaits ahead.",
                ag_clue,
                f"Who leads the {primary_antag} inside?",
                f"{villain_name} commands them from the innermost sanctum. Break through their elite wardens and confront them.",
            ),
        }
    ]
    rooms[0]["npc"] = rooms[0]["npcs"][0]

    # --- BEAT 2: Intermediate Chamber (Room 2 / mid-dungeon) — Wounded Scout / Informant ---
    if n >= 3:
        mid_idx = 1 if n <= 4 else max(1, n // 2 - 1)
        mn = ai_beats.get("midNpc") if isinstance(ai_beats.get("midNpc"), dict) else {}
        mn_name = str(mn.get("name") or scout_name).strip()
        mn_greet = str(
            mn.get("greeting")
            or f"Hold your blade — I'm on your side! {primary_antag} ambushed my patrol here. {'They dragged ' + captive_name + ' toward the inner vault just ahead!' if is_rescue else 'They carried the ' + relic_name + ' deeper toward the vault!'}"
        )
        mn_clue = str(
            mn.get("clueReply")
            or f"Their elite guards hold the chambers between here and the vault. Once you reach the inner sanctuary before the boss hall, you'll find {'our captive' if is_rescue else 'the hidden reliquary'} — and {villain_name} waits right beyond it."
        )
        rooms[mid_idx]["npcs"] = [
            {
                "name": mn_name,
                "role": "patron",
                "faction": 2,  # Commoner (Harmless Neutral — never aggros!)
                "gender": 0,
                "personality": f"Intermediate dungeon survivor with vital intel on {primary_antag}.",
                "speakingStyle": "Breathless, urgent, helpful",
                "dialogue": _make_dlg(
                    mn_greet,
                    "Are you hurt? Where did they take the target?",
                    mn_clue,
                    "Any warning about the next chambers?",
                    f"The {primary_antag} guards grow stronger as you near the sanctum. Check the strongboxes for enchanted gear before you face {villain_name}.",
                ),
            }
        ]
        rooms[mid_idx]["npc"] = rooms[mid_idx]["npcs"][0]

    # --- BEAT 3: Penultimate Chamber (Room N-1 — Vault / Holding Cell) — Captive / Rescue Target ---
    if n >= 4:
        cap_idx = n - 2
        cn = ai_beats.get("captiveNpc") if isinstance(ai_beats.get("captiveNpc"), dict) else {}
        cn_name = str(cn.get("name") or captive_name).strip()
        cn_greet = str(
            cn.get("greeting")
            or (
                f"By the gods — you actually came to rescue me! {villain_name} and the {primary_antag} locked me in this chamber while preparing their final rite in the sanctum ahead!"
                if is_rescue
                else f"At last, a friendly face! I hid here when {villain_name} seized the {relic_name}. Take the enchanted gear from this vault — you'll need it in the next chamber!"
            )
        )
        cn_thanks = str(
            cn.get("thanksReply")
            or f"Thank you for freeing me! I can make my way back to the entrance now that you've cleared the halls. Go into the final chamber and stop {villain_name} before it's too late!"
        )
        rooms[cap_idx]["npcs"] = [
            {
                "name": cn_name,
                "role": "quest_giver",
                "faction": 2,  # Commoner (Harmless Neutral)
                "gender": 0,
                "personality": f"Plot rescue target freed from {primary_antag} in the penultimate chamber.",
                "speakingStyle": "Relieved, grateful, story-aware",
                "dialogue": _make_dlg(
                    cn_greet,
                    "You're safe now — stay behind me and head for the entrance.",
                    cn_thanks,
                    f"What is {villain_name} planning in the next room?",
                    f"{villain_name} guards the {relic_name} inside the final sanctum right beyond this door. Strike true and end their reign!",
                ),
            }
        ]
        rooms[cap_idx]["npc"] = rooms[cap_idx]["npcs"][0]

    # --- BEAT 4: Final Chamber (Room N — Boss Sanctum) — Named Story Villain & Named Relic ---
    boss_room = rooms[-1]
    if boss_room.get("encounters"):
        boss_room["encounters"][0]["name"] = villain_name
    boss_room["loot"] = [
        {
            "name": f"{relic_name} +{min(6, rec_enh + 2)}",
            "baseKey": "longsword",
            "enhancement": min(6, rec_enh + 2),
            "value": (rec_enh + 2) * 8000,
        },
        {
            "name": f"Seal of {villain_name[:18]} +{min(5, rec_enh + 1)}",
            "baseKey": "ring",
            "enhancement": min(5, rec_enh + 1),
            "value": (rec_enh + 1) * 4500,
        },
    ]


def generate_story_from_seed(
    seed_sentence: str,
    theme: str,
    ai_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """Expand a 1-sentence dungeon seed into a rich, wildly varied Forgotten Realms adventure premise via LM Studio."""
    seed = str(seed_sentence or theme or "An ancient stronghold hides a dangerous conspiracy.").strip()
    creativity_block = _build_creativity_directive()
    prompt = (
        f"Write a vivid, original 3-paragraph Neverwinter Nights 2 (Forgotten Realms) adventure premise based on this seed:\n"
        f"Seed: {seed}\n\n"
        f"{creativity_block}\n"
        "Include:\n"
        "- A markdown heading on line 1: ### The Premise: <2-6 word Title Case Adventure Title>\n"
        "- At least 2 distinct, original named factions (an allied order/guild/watch and a rival antagonist faction)\n"
        "- At least 2 named allied/neutral NPCs AND 1 unmistakably named Main Villain/Boss with a memorable, non-cliché epithet\n"
        "- A clear adventure objective, a surprise twist, and a climactic showdown.\n"
        "Keep it crisp (~220 words), surprising, atmospheric, and ready to play with friends."
    )
    if ai_cfg.get("useAi", True):
        text, err = call_lm_studio_chat(
            base_url=str(ai_cfg.get("baseUrl", DEFAULT_LM_ENDPOINTS[0]["url"])),
            model=str(ai_cfg.get("model", "")),
            system_prompt=(
                "You are an inventive, unpredictable Forgotten Realms Dungeon Master. "
                "Every adventure you write must feel fresh, distinct, and surprising — NEVER recycle generic clichés like 'Grand Archon', 'Obsidian Seal', or 'planar rift'."
            ),
            user_prompt=prompt,
            temperature=max(0.9, float(ai_cfg.get("temperature", 0.9))),
            max_tokens=min(1200, int(ai_cfg.get("maxTokens", 1200))),
            api_key=str(ai_cfg.get("apiKey", "lm-studio")),
            action_label="Write Story Genesis",
            creative_diversity=True,
        )
        if text and not err:
            return {"ok": True, "source": "lm_studio", "story": text.strip()}

    # Randomized offline fallback if LM Studio is disabled/unreachable (no more static Grand Archon!)
    def _derive_clean_title(raw_theme: str, raw_seed: str) -> str:
        src = (raw_theme or "").strip()
        if not src:
            # Extract clean 2-5 word Title Case phrase from seed without cutting mid-phrase (fixes U9!)
            s = re.sub(r"[^A-Za-z0-9'\- ]+", " ", raw_seed or "").strip()
            s = re.sub(r"^(?:a|an|the)\s+", "", s, flags=re.IGNORECASE)
            words = s.split()
            stop_tail = {"a", "an", "the", "of", "in", "on", "at", "to", "for", "with", "under", "beneath", "over", "by", "from", "into", "and", "or"}
            # Prefer prepositional location phrase if present ("under the sunken abbey" -> "The Sunken Abbey")
            m_loc = re.search(r"\b(?:under|beneath|inside|within|in|at|below)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z'\-]*(?:\s+[A-Za-z][A-Za-z'\-]*){0,3})", s, flags=re.IGNORECASE)
            if m_loc:
                cand_words = m_loc.group(1).split()
            else:
                cand_words = words[:5]
            while len(cand_words) > 2 and cand_words[-1].lower() in stop_tail:
                cand_words.pop()
            src = " ".join(cand_words).strip()
        clean = _clean_english_module_folder(src) if src else ""
        if not clean:
            return "Shadows of the Forgotten Vault"
        # Title-case cleanly while keeping minor words lowercase unless first
        minor = {"of", "the", "in", "on", "at", "to", "for", "and", "or", "by", "from"}
        parts = clean.split()
        titled = [w.capitalize() if (idx == 0 or w.lower() not in minor) else w.lower() for idx, w in enumerate(parts)]
        return " ".join(titled)[:48]

    clean_t = _derive_clean_title(theme, seed)
    fb_villain = _random_villain_name()
    fb_ally = _CREATIVE_RNG.choice([
        "Warden Brenna of the Lantern Watch",
        "Quartermaster Torv of the Copper Guild",
        "Ranger-Captain Halia of the High Road",
        "Master Mason Durnan of the Stonewrights",
    ])
    fb_evil_fac = _CREATIVE_RNG.choice([
        "The Brass Ledger Corsairs",
        "The Red-Kiln Smugglers",
        "The Pale-Tide Reavers",
        "The Iron-Hound Mercenaries",
        "The Cinder-Bell Conclave",
    ])
    fb_twist = _CREATIVE_RNG.choice(_STORY_TWISTS)
    fallback_story = (
        f"### The Premise: {clean_t}\n\n"
        f"{seed}\n\n"
        f"{fb_ally} has sealed the outer approach after raiders from {fb_evil_fac} seized the inner halls under {fb_villain}. "
        f"Scouts report a dangerous complication: {fb_twist}.\n\n"
        f"Gather your party, cut through the skirmishers and wing wardens, recover the stolen strongboxes, and confront {fb_villain} before their scheme succeeds."
    )
    return {"ok": True, "source": "fallback", "story": fallback_story}
