# NWN2 EE DM Forge 5.2

Start with the [Dungeon Forge guide and audit](docs/Dungeon-Forge-Audit.md). The local desktop build is `dist/NWN2_DM_Forge_5.2.exe`.


A 100% local, dark-fantasy **Dungeon Master Character, Save, 3D Model & Armory Tool** for **Neverwinter Nights 2: Enhanced Edition** on Windows.

![NWN2 EE DM Forge Crest](static/assets/crest.jpg)

## Features

- **4 Modes Supported Out of the Box:**
  - **Local Vault** (`localvault/*.bic`) — [Guide](docs/local-vault.md)
  - **DM Vault** (`dmvault/*.bic`) — [Guide](docs/dm-vault.md)
  - **Server Vault** (`servervault/*.bic`) — [Guide](docs/server-vault.md)
  - **Saved Games** (`saves/*/resgff.zip`) — Edit both your **Player Character** (`player.bic` + automatic `playerlist.ifo` sync) and **Story Companions** (`khelgar.ros`, `neeshka.ros`, `elanee.ros`, etc.) — [Guide](docs/saved-games.md)
- **Level, XP, Gold & Full Class Respec:**
  - Safe XP-based Level 1–30 slider (lights up NWN2's in-game **Level Up** button cleanly).
  - **Full Class Respec** to any of the 15 base NWN2 EE classes (preserves XP, Gold, Gear, Race & Appearance; auto-adjusts alignment for Paladin/Monk/etc.; resets `MClassLevUpIn = 0` & `StartingPackage`).
- **Attributes & Alignment:**
  - Tactile Ability Score medallions (`STR/DEX/CON/INT/WIS/CHA`) with live D&D 3.5 modifiers, plus a clickable 3×3 Alignment Compass.
- **Live 3D In-Game Model Preview (`.mdb` + `.dds`):**
  - Reads your actual NWN2 EE installation's `.mdb` meshes (Head, Eyes, Facial Hair, Hair, Body) and `.dds` textures with live 3-channel RGB skin/eye/hair tint blending, 360° orbit rotation, and instant `◀ / ▶` head/hair/beard steppers.
- **Pop-Out Visual Race & Appearance Compendium:**
  - Illustrated reference plates for Races & Subraces (with D&D 3.5 stat modifiers & ECL), Hairstyles, Head Models, Facial Hair, Raw Appearance IDs, Wings/Tails, and Forgotten Realms Tint Presets — with one-click **Apply to Hero**.
- **93 Playable & Companion Voice Sets with Live 🔊 Audio Preview:**
  - Audition real NWN2 EE voice lines directly from your game's `.ssf` and sound/VO archives before saving.
- **Inventory & Armory Visual Data Browser (2,650+ Real NWN2 EE Items):**
  - Inspect Equipped Gear and Backpack items with real upscaled NWN2 EE icons, delete items with confirmation (`✕`), adjust stack sizes, and search/filter all Base + MotB + SoZ items by Category, granular Subtype (*Longsword*, *Full Plate*, *Tower Shield*, etc.), *Magic Only*, and one-click **↺ Reset** — with full `dialog.tlk` lore descriptions and one-click **+ Add to Backpack**.
- **Module 2 — Item Crafter Studio (`.uti` Forge + Live 3D Weapon/Shield Preview):**
  - Forge custom weapons, shields, armor, rings, and amulets from 27 NWN2 EE base types with mix-and-match **Blade / Hilt / Pommel** 3D `.mdb` parts, 3-channel RGB tints, **17 verified enchantment types** (Enhancement `+1..+10`, Elemental Damage, Visual Weapon Glows, Keen, Haste, Ability/AC/Save Bonuses, True Seeing, Spell Resistance, etc.), a reusable **My Forged Items** library (`custom_items/`), and one-click **⚔ Send to Active Hero's Backpack** — [Guide](docs/item-crafter.md).
- **Module 3 — Creature Creator & NPC Tuner (`.utc` Forge + Live 3D Creature Preview):**
  - Search & clone any of **493 NWN2 EE Bestiary blueprints** (Base, MotB, SoZ) or edit existing module NPCs with one-click **Encounter / Boss Scaling** (Minion CR 1 → Epic Raid Boss CR 20), Faction, Conversation `.dlg`, Voice Preview, Model Scale, AI Scripts, and direct `.utc` export into `modules/<module>/` with ready-to-use NWScript spawn code — [Guide](docs/creature-tuner.md).
- **Module 4 — Fantasy LCARS Procedural Dungeon Forge (`v2.11.0`, LM Studio + 1:1 NWN2 Area Map + Room Container Editor + `.dlg` Compiler):**
  - **4-Stage LCARS Sequence:** `01 Story Genesis` (AI Story Writer, Offline Story, Paste/Import `.txt`/`.md`, or 100% offline Windows Push-to-Talk `🎙`) → `02 Parse Factions, Dramatis Personae & Scale` (auto-extracted factions, editable cast roster with mass & per-NPC `🎲` dialogue generation, 3–20 rooms, 5–40 hostile enemies, top-header Generate button right beneath live Telemetry) → `03 1:1 NWN2 Area Map & Room Container Editor` → `04 Deploy & Module Manager`.
  - **Contiguous Single-Map Mega-Dungeons & True 1:1 Floorplans:** Exports seamless multi-wing NWN2:EE dungeon complexes (`2060brycetomb`, `1212_crypt`, `1623_complex_in`, `2110_ck_inter` — zero loading screens) and renders the **exact `.ARE` TileList floorplan, walls, interior doors, emerald `22m SAFE SPAWN` ring, and clickable numbered chamber markers** 1:1 in Stage 03.
  - **Zero Entrance Crowding & Smart Combat Pacing:** Enforces a strict **22m+ party safe-spawn buffer**, closed interior doors (`OpenState = 0`), and Short enemy perception (`PerceptionRange = 8`) so squads hold their own chambers instead of rushing the entrance stairs.
  - **Dedicated Room Container Editor (`🔍 Room Editor`) & Accurate Gender Inference:** Jump straight to any chamber (`◂ Prev | Room X of N ▾ | Next ▸`), **drag-and-drop NPCs** anywhere on the interactive room floorplan, tune per-room hostile dispersion (`Spread`, `Back Wall`, `Flanks`, `Patrol Ring`), edit squads/loot/furniture/traps, and auto-detect **Female/Male** models & voices from titles (`Lady`, `Queen`, `Priestess`, `Lord`, `Sir`, etc.) using clean `c_human` templates.
  - **Spatial Grid Mode & Image Import:** Also supports Multi-Area Instanced / City Spatial Quadrant Painting (`Select/Inspect` default, clickable Spatial QC error pills + 1-click `✨ Auto-Fix Collisions`) and **🖼 Image-to-Room-Graph Import** with copy-ready Nano Banana prompts — [Guide](docs/image-import-guide.md).
  - **Smart LM Studio Backend & Clean NWN2 Text:** Auto-connects on startup to LAN (`192.168.4.152:1234/v1`) or Localhost LM Studio, auto-picks the best loaded model, logs live `tok/s` & diagnostics, and sanitizes Unicode curly apostrophes/quotes/dashes in `gff.py` so in-game `.DLG` dialogue never renders `?`.
- **Module 5 — World & Campaign Atlas (`v3.4.0`):**
  - Dedicated top-level Strategic World Builder with full-viewport illustrated World Map Overlay, Vision-LLM map label scanning, click-and-drag translucent module regions, drag-to-move pins, bidirectional cross-module portal wiring, `.campaign.json` persistence, and 20-Module Campaign Stitcher with auto-linking round-trip to Procedural Studio.
- **Module 5B — Dramatis Personae & Narrative Builder (`v4.3.0` Prototype):**
  - Located under **World & Adventure Studio** alongside Procedural Area Forge and World & Campaign Atlas.
  - **Multi-Layer World Map Overlays:** Import your world map and paint/toggle translucent **Climatological & Biomes**, **Political Borders & Realms**, **Peoples & Ethnic Regions**, **Religious Domains**, and **Trade Routes**.
  - **7-Pillar World-Building Bible (SFWA / World Anvil Taxonomy):** History & Eras, Geopolitics & Dynasties, Peoples & Languages, Religions & Orders, Factions & Guilds, Dramatis Personae & Bloodlines, and Geography/Climate/Economy — with 1-click **AI Generate Pillar** from a World Genesis Seed and **☁️ 1-Click Google Drive Sync** (`.md` + `.worldbible.json`).
- **Multi-Provider AI Support (`v4.3.0`):**
  - Local-first **LM Studio** (LAN/Localhost) remains the default, plus 1-click presets and native adapters for **Google Gemini API**, **Anthropic Claude API**, **OpenAI API**, and **Azure OpenAI / OpenRouter / Custom** endpoints.
- **Module 6 — All-in-One Live DM Command Deck (`v4.0.0`):**
  - **1-Click Launcher & G.O.A.T. Detector:** Launch Official DM Client (`-dmc`), Player Client, or Electron Toolset directly with saved Direct-Connect server presets and live G.O.A.T. (`version.dll`) detection.
  - **Interactive `dm_*` Console Builder & Custom Macro Hotbar:** All 24 core NWN2 DM commands with `##` chat prefix toggle, live argument inputs, and persistent 1-click macro bar.
  - **Caos81-Style Item Flags & GFF Local Variables (`VarTable`) Editor:** Audit Gold / Equipped / Carried wealth, toggle `Identified`, `Plot`, `Stolen`, `Cursed`, and `Droppable` flags, and create/edit/delete NWScript Local Variables (`Int`/`Float`/`String`) on any `.bic` character with automatic backups.
  - **DMFI-Style Roleplay Suite & Embedded Specification:** Fantasy Language Scrambler (8 Forgotten Realms languages) + Voice-Throw formatter, searchable NWN2:EE VFX NWScript palette, persistent 20-Slot DM Staging Tray, and the built-in [NWN2:EE DM Tools Reference Specification](docs/nwn2-ee-dm-tools-spec.md).
- **Command Deck UI, Offline Audio & Voiceover:**
  - **LCARS × Dark-Fantasy Main Command Deck** with painted obsidian-and-gold medallions, context-aware Character Vault sidebar, dedicated **AI & Audio Settings** page (with Windows Microphone selector), and a unified top-bar segmented dock with independent ON/OFF toggles for **`🔊 Voice`** (bundled offline **Professor Charlie** DM voice cues), **`🎵 Music`** (ambient citadel loop), **`🔔 SFX`**, Master Volume/Mute, and **`?` Help**.
- **Safety-First Automatic Backups:**
  - Every save, respec, inventory edit, or delete automatically writes a timestamped backup to `backups/` with one-click **Restore** inside the app.

---

## Quick Start (Windows `.exe` — Recommended)

1. Download **`NWN2_DM_Forge_5.2.exe`** from the **[Releases](../../releases)** page.
2. Put it in any folder (e.g. `Desktop` or `Documents\NWN2 DM Forge\`) and double-click **`NWN2_DM_Forge_5.2.exe`**.
3. It automatically detects:
   - Your `Documents\Neverwinter Nights 2` (including OneDrive Documents)
   - Your Steam / GOG `NWN2 Enhanced Edition\Data` folder (across all Steam drives)

> **Optional Custom Paths:** If your folders are in a non-standard location, set environment variables `NWN2_ROOT` (path to `Neverwinter Nights 2` Documents folder) and/or `NWN2_EE_DATA_DIR` (path to `NWN2 Enhanced Edition\Data`).

---

## Running from Python Source

Requires Python 3.10+ and Pillow (`pip install pillow`):

```bash
python server.py
```

Then open **http://127.0.0.1:8765** in your browser (or double-click `run_forge.bat`).

To run as a native desktop window (requires `pip install pywebview`):

```bash
python desktop_app.py
```

To rebuild the standalone Windows `.exe` (requires `pip install pyinstaller pywebview pillow`):

```bash
python build_exe.py
```

---

## Mode & Studio Guides

- [Local Vault Guide](docs/local-vault.md)
- [DM Vault Guide](docs/dm-vault.md)
- [Server Vault Guide](docs/server-vault.md)
- [Saved Games Guide](docs/saved-games.md)
- [Item Crafter Studio Guide](docs/item-crafter.md)
- [Creature Creator & NPC Tuner Guide](docs/creature-tuner.md)
- [Procedural Studio & Image Import Guide (with Nano Banana Prompts)](docs/image-import-guide.md)

## License
MIT License — see [LICENSE](LICENSE).

## Privacy & Safety
- **100% local execution** — no telemetry, no cloud uploads, no external API calls.
- Backups are stored locally in `backups/` before every file write.
