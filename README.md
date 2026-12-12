# NWN2 EE DM Forge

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
- **Module 4 — AI Procedural Module Studio (LM Studio + 2D Map Maker + `.dlg` Compiler):**
  - Connects to any OpenAI-compatible **LM Studio** server (defaults to LAN `192.168.4.152:1234/v1` + `Localhost` preset, with Deterministic Seeded fallback) to generate **Dungeons**, **Cities**, and **Single Rooms**.
  - Interactive **2D Map Maker & Creation Palette** (`Select/Drag`, `+ Add Room`, `Connect Corridor`, `Secret Door`, `Delete Room`, `⊞ Auto-Tidy`, `🔒 Lock Rooms`, and **🖼 Image-to-Room-Graph Import** with copy-ready Nano Banana prompts — [Guide](docs/image-import-guide.md)).
  - Materializes real NWN2:EE modules (`modules/<ModuleName>/`) complete with `.IFO`, `.ARE`, `.GIT` (`Placeable List` + loot chests, `Creature List`, `WaypointList`, `LightList`), forged `.UTC`/`.UTI`, AI-generated **`.DLG` binary conversation trees**, `proc_spawn.nss`, and `ai_profiles.json`.
- **Safety-First Automatic Backups:**
  - Every save, respec, inventory edit, or delete automatically writes a timestamped backup to `backups/` with one-click **Restore** inside the app.

---

## Quick Start (Windows `.exe` — Recommended)

1. Download **`NWN2_EE_DM_Forge.exe`** from the **[Releases](../../releases)** page.
2. Put it in any folder (e.g. `Desktop` or `Documents\NWN2 DM Forge\`) and double-click **`NWN2_EE_DM_Forge.exe`**.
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
