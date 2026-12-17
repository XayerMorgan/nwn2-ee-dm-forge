# NWN2 EE DM Forge (`v5.2.0`)

A 100% local, dark-fantasy **Dungeon Master Character, Save, 3D Model, Armory, Seeded Dungeon Forge, World Atlas & Live DM Tabletop Studio** for **Neverwinter Nights 2: Enhanced Edition** on Windows.

![NWN2 EE DM Forge v5.2.0 Home Command Deck](docs/screenshots/home_command_deck.png)

![NWN2 EE DM Forge v5.2.0 Dungeon Map Studio](docs/screenshots/dungeon_map_studio.png)

> Start with the [Dungeon Forge guide and audit](docs/Dungeon-Forge-Audit.md) or open the built-in **[Mode Help & Field Guide](static/help.html)** inside the app. The standalone desktop build is `dist/NWN2_DM_Forge_5.2.exe`.

---

## What's Inside (`v5.2.0`)

### 1. Forge & Bestiary
- **Character Forge (4 Modes):**
  - **Local Vault** (`localvault/*.bic`) — [Guide](docs/local-vault.md)
  - **DM Vault** (`dmvault/*.bic`) — [Guide](docs/dm-vault.md)
  - **Server Vault** (`servervault/*.bic`) — [Guide](docs/server-vault.md)
  - **Saved Games** (`saves/*/resgff.zip`) — Edit both your **Player Character** (`player.bic` + `playerlist.ifo` sync) and **Story Companions** (`*.ros`) — [Guide](docs/saved-games.md)
  - Safe XP-based Level 1–30 slider, **Full Class Respec** (15 base classes), Ability Score medallions, 3×3 Alignment Compass, **Live 3D `.mdb`/`.dds` Model Preview** with RGB tint blending, **93 Voice Sets** with live audio audition, Pop-Out **Visual Race & Appearance Compendium**, and **2,650+ Item Armory Browser**.
- **Item Crafter Studio (`.uti` Forge):**
  - Hero rarity-framed **Forged Item Card** (`Common` → `Artifact`), mix-and-match **Blade / Hilt / Pommel** 3D `.mdb` parts, compact RGB tint swatches, **17 verified enchantment types**, reusable `custom_items/` library, and 1-click **Send to Active Hero's Backpack** — [Guide](docs/item-crafter.md).
- **Creature Creator & NPC Tuner (`.utc` Forge):**
  - Search & clone **493 NWN2 EE Bestiary blueprints** (Base, MotB, SoZ), scale from Minion CR 1 → Epic Raid Boss CR 20, tune Faction / `.dlg` / Voice / Scale / AI Scripts, and export `.utc` directly into `modules/<module>/` — [Guide](docs/creature-tuner.md).

### 2. World & Adventure Studio
- **Seeded Dungeon Forge & Redesigned Map Studio (`v5.2.0`):**
  - **1-Click Quick Roll & 4-Stage Guided Flow:** `01 Story & Seed` → `02 Cast & Scale` (Shape Presets, Provenance Badges, 3-Way Faction Reputation, Live Preview) → `03 Illuminated 2D Map Studio` → `04 Export Module`.
  - **Refined Grimoire & Arcane Cartographer Layouts:** Switch seamlessly between 2-column and 3-column studio layouts featuring a live **Threat-Curve CR Sparkline**, **Seed Codex** thumbnail filmstrip (`Ctrl+←/→` to step & pin favorite seeds), **50-step Undo/Redo** (`Ctrl+Z` / `Ctrl+Shift+Z`), keyboard chamber navigation (Arrow keys / `Enter` / `Delete`), and **Room Container Editor** with drag-and-drop NPC placement & per-room hostile dispersion.
  - **True 1:1 Contiguous NWN2:EE Maps:** Exports self-contained playable modules (zero dependency on external template shells) with a strict **22m+ safe-spawn ring**, closed interior doors, calibrated hostile counts, paired chamber archetypes, custom `repute.FAC`, rarity-coded `.UTI` relics, and sanitized `.DLG` trees — plus **Image-to-Room-Graph Import** ([Guide](docs/image-import-guide.md)).
- **World & Campaign Atlas:**
  - Illustrated World Map Overlay (works seamlessly with maps exported from *Aethelgard Cartography Studio*), click-and-drag module zones, drag-to-move pins, bidirectional cross-module portals, `.campaign.json` persistence, and 20-Module Campaign Stitcher.
- **Dramatis Personae & Narrative Builder:**
  - Multi-layer world map overlays (Climate, Political, Ethnic, Religious, Trade), 7-Pillar World Bible, George Polti's 36 Dramatic Situations, 5 Mythic Structures, 14 DSM-5-TR NPC Psychology Profiles, Dialogue Chain Builder, NWN2 `.nss` Script Builder, and 1-click Google Drive Sync.

### 3. Live DM Tabletop
- **Multi-Monitor Floating Palette & Stream Deck Action Tiles:** 1-click launchers for Official DM Client (`-dmc`), Player Client, and Toolset with G.O.A.T. (`version.dll`) detection.
- **Silent Win32 Clipboard Commands:** Click any DM tile (`dm_giveXP`, `dm_givegold`, `dm_givelevel`, `dm_heal`, `dm_god`, VFX, 8-language Fantasy Scrambler, or AI Improv) with zero terminal flash or camera spin.
- **Hero Wealth, Item Flags & GFF `VarTable` Editor:** Audit equipped/carried wealth, toggle `Identified`/`Plot`/`Stolen`/`Cursed`/`Droppable` flags, and edit NWScript Local Variables, backed by the embedded [NWN2:EE DM Tools Reference Specification](docs/nwn2-ee-dm-tools-spec.md).

### 4. Local-First AI, Voice & Offline Audio
- **100% Offline Core + Multi-Provider AI:** Works completely offline in deterministic mode, or connects to local/LAN **LM Studio** (auto-detected) as well as **Google Gemini**, **Anthropic Claude**, **OpenAI**, and **Azure/OpenRouter** endpoints in Settings.
- **Offline Audio & Voice Dictation:** Windows Push-to-Talk microphone dictation plus unified top-bar controls for **Voice** (Professor Charlie DM cues), **Music**, **SFX**, Volume/Mute, and **?** Help.
- **Safety-First Automatic Backups:** Every save, respec, inventory edit, or module delete creates a timestamped backup in `backups/` with 1-click Restore.

---

## Quick Start (Windows Installer — Recommended)

1. Download **`NWN2_EE_DM_Forge_Setup_5.2.0.exe`** (or the portable `NWN2_EE_DM_Forge.exe`) from the **[Releases](../../releases)** page.
2. Run the Windows Setup Wizard (installs cleanly per-user with Start Menu & Desktop shortcuts and an Uninstaller — no admin prompt required).
3. DM Forge automatically detects your `Documents\Neverwinter Nights 2` (including OneDrive) and Steam / GOG `NWN2 Enhanced Edition\Data` directories — or pick custom folders in **Settings**.

---

## Running from Python Source

Requires Python 3.10+ and Pillow (`pip install pillow`):

```bash
python server.py
```

Open **http://127.0.0.1:8765** in your browser (or double-click `run_forge.bat`).

- Native desktop window (`pip install pywebview`): `python desktop_app.py`
- Run automated tests: `python -m unittest discover -s tests -v`
- Rebuild standalone `.exe` (`pip install pyinstaller pywebview pillow`): `python build_exe.py`

---

## Mode & Studio Guides

- [Dungeon Forge Guide & Audit](docs/Dungeon-Forge-Audit.md)
- [Local Vault Guide](docs/local-vault.md) · [DM Vault Guide](docs/dm-vault.md) · [Server Vault Guide](docs/server-vault.md) · [Saved Games Guide](docs/saved-games.md)
- [Item Crafter Studio Guide](docs/item-crafter.md) · [Creature Creator & NPC Tuner Guide](docs/creature-tuner.md)
- [Procedural Studio & Image Import Guide](docs/image-import-guide.md) · [NWN2:EE DM Tools Reference Specification](docs/nwn2-ee-dm-tools-spec.md)

## License & Privacy
- **MIT License** — see [LICENSE](LICENSE).
- **100% local execution** — no telemetry, no unsolicited cloud uploads; backups are stored locally in `backups/`.
