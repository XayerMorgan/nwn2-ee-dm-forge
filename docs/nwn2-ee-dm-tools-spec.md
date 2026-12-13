# Comprehensive Reference Specification: Dungeon Master (DM) Tools for Neverwinter Nights 2: Enhanced Edition (NWN2:EE)

> [!NOTE]
> **Platform Context:** *Neverwinter Nights 2: Enhanced Edition* (NWN2:EE), released in July 2025 by Aspyr, modernizes Obsidian Entertainment's 2006 D&D 3.5 RPG (Base Game + *Mask of the Betrayer* [MotB], *Storm of Zehir* [SoZ], and *Mysteries of Westgate* [MoW]) onto a **64-bit (`x64`) engine**. This architectural shift is critical for DMs and Persistent World (PW) administrators: **module-level NWScript/XML UI packages** (such as DMFI and Caos81's GUI extension) remain broadly portable, whereas **32-bit binary hooks** (such as Skywing's original Client Extension) do not inject into the x64 EE executable and are superseded by native x64 proxies like **G.O.A.T. Client Extender for EE** and modern external suites like **NWN2 EE DM Forge**.

---

## Architecture Overview: Official vs. Community DM Ecosystem

```mermaid
flowchart LR
    subgraph Official["Official Built-In (Aspyr / Obsidian)"]
        DMC["Official DM Client (-dmc)"]
        PDM["Player DM Mode (dm_login)"]
        TS["Electron Toolset (Offline)"]
    end

    subgraph InGameCommunity["Community In-Game Extensions"]
        DMFI["DMFI Tools (NWScript + XML UI)"]
        CAOS["Caos81 Inventory & Local Vars GUI"]
        GOAT["G.O.A.T. Client Extender (EE x64 version.dll)"]
        SKY["Skywing Client Extension (Legacy 32-bit)"]
    end

    subgraph ExternalSuite["External Local-First Desktop & AI"]
        FORGE["NWN2 EE DM Forge (v3.4.0)"]
    end

    DMC --> DMFI
    DMC --> CAOS
    DMC --> GOAT
    FORGE -->|"Exports .bic / .uti / .utc / .mod / Campaigns"| TS
    FORGE -->|"Direct Local/DM/Server Vault & modules/"| DMC
```

---

## 1. Official NWN2:EE Dungeon Master Client *(Official — Built-In)*

**Classification:** Official, built-in real-time multiplayer Dungeon Master interface.  
**Sources:** NWN2 Fandom Wiki (`DM_client`), NWN Fandom Wiki (`Dungeon_Master_client`).

### 1.1 Launch, Access & Authentication
- **Launch Methods:**
  - Select **DM Client** from the NWN2:EE launcher, **or** launch `nwn2.exe` directly with the **`-dmc`** command-line flag.
- **Session Scope:** **Multiplayer only** (LAN, Direct Connect, or Persistent World servers). Cannot be used directly in single-player campaign mode without hosting the module via multiplayer or using single-player `DebugMode 1`.
- **Authentication:** Requires the server's **DM Password** (configured in `nwnplayer.ini` / server startup settings) to join as a full DM.

### 1.2 Avatar & Presence
- **DM Avatar:** Upon login, the DM inhabits a special ethereal DM Avatar that is:
  - **Invincible** and **untargetable** by default.
  - **Selectively Visible / Invisible:** DMs can remain unseen by players while staging encounters, or toggle visibility to appear in-world.
  - **Enhanced Movement Speed:** Moves significantly faster than standard PCs to traverse large exterior and interior areas rapidly.
  - **DM Faction Visibility:** Sees hidden/stealthed creatures, traps, triggers, and faction alignments cleanly.
- **Free-Roaming Camera:** Independent camera mode allowing DMs to detach from the avatar and fly through areas, inspect rooms ahead of the party, and stage encounters without triggering player-bound proximity scripts.

### 1.3 Object Creation & Spawning (Creator / Chooser)
- **DM Creator Window:** Hierarchical blueprint browser exposing all standard and custom (module / HAK) blueprints:
  - **Creatures**, **Items**, **Placeables**, **Encounters**, **Doors**, **Stores/Merchants**, **Triggers**, **Waypoints**, and **Visual/Ambient Props**.
- **Workflow Features:**
  - **Drag-to-Hotbar:** Any frequently spawned blueprint or DM command can be dragged directly onto the DM quickbar for instant deployment.
  - **Spawn Into Containers:** Items can be spawned directly inside chests, placeables, or character inventories rather than only on the ground.
  - **Toolset Notes Visibility:** Displays `{braced}` builder/toolset notes attached to blueprints to distinguish visually identical variants (e.g., `Goblin {CR 4 Archer}`). *(Note: Some NWN2:EE patches hid braced notes in certain UI lists; G.O.A.T. Client Extender restores them consistently inside the DM Creator).*
- **DM Chooser Window:** Lists active areas, online Player Characters, and creatures/objects in the current area for rapid selection, jumping, and inspection.

### 1.4 Creature Control & Possession
- **Two Possession Modes:**
  1. **Possess with Full DM Powers:** Retains DM invincibility, speed, and DM command access while speaking and acting through the NPC.
  2. **Possess (Standard Creature Mode):** Takes direct control of the NPC's normal stats, spells, feats, and vulnerabilities so players can fight a DM-piloted boss fairly.
- **Multi-Select & Command:** Select multiple creatures (box-select or shift-click) to issue coordinated movement, attack, patrol, or faction-change orders—a major upgrade over NWN1's single-target workflow.
- **Context Menus & Quickbar:** Right-click radial/context menus provide instant access to Heal, Kill, Limbo, Freeze/AI Toggle, Possess, Take/Give, and Faction overrides.

### 1.5 Player Management
- **Connected Party Bar:** Live UI bar listing connected Player Characters with quick-target selection, health status, and party grouping.
- **Character Rewards & Adjustments:**
  - Award or deduct **XP**, **Gold**, and **Levels** (negative values supported to de-level or deduct).
  - **Alignment Adjustment UI:** Shift Good/Evil and Law/Chaos axes dynamically based on roleplay decisions.
- **Teleportation & Party Jumps:** Jump individual players to the DM, jump the DM to any player, or **jump an entire party** simultaneously across areas (an NWN2 enhancement over NWN1).

### 1.6 Console Commands (`dm_*` & Debug Commands)
In multiplayer DM mode, commands are entered via the console (`~` tilde key) or directly in chat prefixed with **`##`** (e.g., `##dm_givegold 5000`). In single-player testing, **`DebugMode 1`** (case-sensitive) must be enabled first (disable with `DebugMode 0`).

| Category | Command | Syntax / Behavior |
|---|---|---|
| **Auth / Mode** | `dm_login` / `dm_logout` | `dm_login <password>` — toggles Player DM Mode privileges without launching `-dmc`. |
| **Survival / Combat** | `dm_god` | Toggles invincibility on the targeted creature/PC. |
| **Survival / Combat** | `dm_heal` | Restores targeted creature/PC to full HP and clears standard negative states. |
| **Progression** | `dm_giveXP` / `givexp` | `dm_giveXP <amount>` — grants (or subtracts with negative value) XP to target. |
| **Progression** | `dm_givelevel` | `dm_givelevel <count>` — adds/removes levels on target. |
| **Economy** | `dm_givegold` | `dm_givegold <amount>` — adds/removes gold pieces on target. |
| **Navigation** | `dm_jumptopoint` | `dm_jumptopoint <x> <y> [area_resref]` — teleports target/DM to exact coordinates. |
| **Navigation** | `dm_movetoarea` | `dm_movetoarea <area_tag_or_resref>` — moves DM directly to a named area. |
| **Navigation** | `dm_showarea` | Reveals/unfogs the entire area map shroud. |
| **Abilities** | `dm_setSTR` / `DEX` / `CON` / `INT` / `WIS` / `CHA` | `dm_setSTR <value>` — sets base ability score on targeted creature. |
| **Items & Builds** | `giveitem` / `givefeat` / `givespell` | Grants specific item ResRef, feat ID, or spell directly to target. |
| **Variables** | `dm_getvarint` / `dm_setvarint` *(+ `float`/`string`)* | Reads or writes local NWScript variables on targeted objects for live quest debugging. |
| **Scripting** | `dm_runscript` / `rs` | `dm_runscript <script_name>` — executes a compiled `.ncs` script immediately. |
| **Factions & Info** | `dm_mylittlepony` / faction & inspect tools | Adjusts reputations/hostility or dumps target object state for debugging. |

### 1.7 Player DM Mode (`dm_login`) — Built-In Lightweight Alternative
- **How It Works:** A player logged in through the normal game client types `##dm_login <DM_password>` (and `##dm_logout` to exit).
- **Granted Privileges:** Invincibility, ability to cast any spell, automatic max skill checks, and access to core `dm_*` console commands.
- **Limitations vs. Full DM Client (`-dmc`):**
  - **No DM Creator / Chooser GUI** or DM Party Bar.
  - **No DM Avatar speed boost**, no ethereal invisibility, and **no DM faction visibility** (stealthed entities and DM-only indicators remain hidden).
  - **No full DM feat bar** or multi-select creature staging.
  - **Best Used For:** Quick emergency unstuck/healing fixes or solo module testing, *not* running full live sessions.

### 1.8 Enhancements vs. NWN1 & Stock Limitations
- **Key Upgrades over NWN1:** Free-roaming camera, whole-party jumps, improved multi-select creature control, and XML-extensible GUI architecture (which enables DMFI and Caos81's tools).
- **Stock Limitations:** No built-in VFX-by-name browser, no voice-throw/language UI, limited PC/NPC inventory inspection & item-flag editing, no local variable GUI, no cross-area remote map teleportation without zoning first, and sluggish Creator loading on massive HAK/PW modules.

---

## 2. DMFI Tools for NWN2 (Dungeon Master Friendly Initiative) *(Community — Module/Server Package)*

**Classification:** Industry-standard in-game NWScript + XML GUI toolkit for live DMing and roleplay immersion.  
**Authors:** Demetrious, Carlo, and the DMFI Design Team.  
**Sources:** Neverwinter Vault (`dmfi-developer-package`, `dm-101-nwn2`, `dmfi-base-mod-nwn2-builders`), NWN Fandom Wiki (`Dungeon_Master_Friendly_Initiative`).

### 2.1 Architecture & Compatibility
- **100% XML UI-Driven:** Unlike NWN1's chat-listener wands, DMFI for NWN2 eliminates continuous chat-hook overhead by using native NWN2 XML GUI screens (`SCREEN_DMFI_*`), dramatically improving server performance.
- **Expansion Support:** Full support for Base Game and *Mask of the Betrayer* (MotB) content/VFX/creatures (and compatible with SoZ/MoW/NWN2:EE modules since it is pure NWScript + XML GUI).
- **Client Extension Compatibility:** Fully compatible with both Skywing's legacy Client Extension and modern NWN2:EE (`G.O.A.T.`).

### 2.2 Core DMFI Toolset Breakdown

#### A. Target Tool (Two-Pane Command Hub)
- Split into a **Server Options** pane (global module/server actions) and an **Object Options** pane (actions on the currently targeted PC, NPC, or placeable).
- Central hub for status toggles, alignment/faction adjustments, quick-buffs/debuffs, rest/heal overrides, and targeted script triggers.

#### B. Manager Tool (20-Slot Live Staging Vault)
- Lets DMs **store and retrieve up to 20 customized items or creatures** during a live session.
- Ideal for preparing custom-named quest items, recurring villains, or pre-buffed encounter squads and dropping them into the scene on demand without searching the Creator tree.

#### C. Battle Tool (Live Combat Tuning)
- Adjusts **Spell Resistance (SR)** and related combat modifiers dynamically mid-encounter so DMs can scale difficulty up or down on the fly to match party power without breaking immersion.

#### D. Placeable & Environment Controls
- **Placeable Controls:** Toggle **Plot** (invulnerable) flags, destroy individual placeables cleanly, or execute a **Radius Clear** to sweep away temporary props/corpses/spawns after an event.
- **VFX Tool:** Apply NWN2 visual effects **by name** directly to a **target object** or a **ground location** (persistent or instant), enabling dramatic spell rituals, fires, magical wards, and environmental storytelling without scripting.
- **Weather Control:** Dynamically shift area weather (clear, rain, snow, storm) to match narrative pacing.

#### E. Navigation, Party Movement & Diagnostics
- **Party & Player Jumps:** One-click **Jump Party to DM** or **Jump Player to Party Leader**.
- **Teleport Portals:** Spawn temporary, clickable **in-world teleport portals** between locations so players can travel organically without jarring DM-forced jumps.
- **FOLLOW Buttons:** Lock camera/avatar tracking onto a specific PC to observe split parties effortlessly.
- **`GetOutOfMyWay` Utility:** Forces pathfinding clearance—moving blocking NPCs, stuck characters, or obstructing entities out of doorways and narrow corridors.
- **Report Location Screen:** Live diagnostic readout displaying exact area coordinates (`X, Y, Z`), player **CDKeys**, current/max **HP**, and module debug telemetry.

#### F. Communication, Voice Throws & Languages
- **Text Entry UI:** Unified roleplay console supporting:
  - **Voice Throws:** Speak directly *through* any targeted NPC or placeable without needing to possess it.
  - **Emotes & Descriptions:** Send formatted environmental narration or custom emotes.
  - **Message Popups:** Broadcast modal popup alerts to **all connected players** or a **targeted party**.
- **Language System:**
  - Live **Language Switching** (Elven, Dwarven, Abyssal, Infernal, Thieves' Cant, etc.) with automatic scrambling for listeners who lack the language.
  - **Racial Language Comprehension While Possessing NPCs:** When a DM possesses an NPC, DMFI automatically grants comprehension of that creature's racial languages.
- **Context Menu Expansions:** Extends right-click menus with DMFI shortcuts.

### 2.3 Supporting DMFI Ecosystem & Installation
- **DM 101: So You Want To Be A DM (`dm-101-nwn2`):** Hall-of-Fame interactive self-teach training module included with DMFI packages; walks new DMs through every stock DM Client control and DMFI panel hands-on.
- **DMFI Base Mod (`dmfi-base-mod-nwn2-builders`):** Pre-wired starter module for builders who want DMFI integrated out of the box.
- **DMFI Developer Package (`dmfi-developer-package`):** ERF/HAK/script package for integrating DMFI into existing custom modules or Persistent Worlds (requires wiring module `OnModuleLoad`, `OnClientEnter`, and `OnActivateItem`/GUI hooks in the Toolset).

---

## 3. NWN2 Client Extension (Skywing) *(Community — Legacy 32-bit Benchmark)*

**Classification:** Legendary client-side DLL/plugin extender for original 32-bit NWN2 (`1.23`).  
**Author:** Skywing.  
**Sources:** Neverwinter Vault (`nwn2-client-extension`), A Land Far Away Wiki (`Client_Extension`).

> [!WARNING]
> **NWN2:EE Compatibility Note:** Skywing's original NWN2 Client Extension hooks 32-bit memory addresses in classic NWN2 (`1.23`). It is **not binary-compatible with Aspyr's 64-bit NWN2:EE executable**. Its feature set serves as the historical gold standard and direct inspiration for **G.O.A.T. Client Extender for EE** (Section 4).

### 3.1 Navigation, Scrying & Remote Map Control
- **Enhanced DM Area Map:** Displays substantially richer tactical metadata than the stock map.
- **DM Scry Window:** Dedicated monitoring panel to track, target, and keep tabs on players and creatures across the server.
- **DM Area Teleport Chooser:** Dropdown of previously visited areas rendered directly on the map:
  - Left-clicking a coordinate with selected entities **teleports single or multiple targets directly into another area without the DM having to zone there first**.
- **Remote Area Creature Visibility:** With optional server-side script support (e.g., `gui_scliext_dm_pollarea`), DMs can view live creature/PC positions on maps of areas they are *not* currently occupying.

### 3.2 Creature Control, Possession & Export
- **Streamlined Controls:**
  - **`CTRL + Right-Click`:** Instant creature possession.
  - **Middle-Click:** Rapid object/creature repositioning.
  - Enhanced multi-select responsiveness.
- **Possessed Ability Commands:**
  - **`/talent`** and **`/feat`** text commands allow DMs to trigger special abilities and feats on possessed creatures cleanly.
- **Local Vault Export (`/export`):**
  - **`/export`** saves the currently selected PC or NPC directly to the DM's local vault as a `.bic` file.

### 3.3 Standalone Client, Chat & Stability
- **Standalone / Headless DM Client:** Lightweight text/console DM client capable of connecting and administering servers without rendering full 3D graphics.
- **Chat & Macro Enhancements:** Custom hotbar macros, command history (up/down recall), improved `/r` reply targeting, and expanded text input buffers.
- **Networking & Fixes:** `+connect` direct-connect desktop shortcuts, post-GameSpy server browser replacement, and numerous core client crash fixes. Fully compatible with DMFI.

---

## 4. G.O.A.T. Client Extender for NWN2:EE *(Community — Modern x64 EE Extension)*

**Classification:** Modern 64-bit client-side extension (`Game Optimization & Addon Tweaks`) built specifically for **NWN2:EE**.  
**Distribution:** Primarily hosted on **Nexus Mods** (*Neverwinter Nights 2 EE - G.O.A.T. (Client Extender For EE)*) and referenced in Steam/BGTSCC communities *(note: not hosted on Neverwinter Vault despite legacy links)*.  
**Sources:** Nexus Mods, Steam Discussions, BGTSCC PW community documentation.

### 4.1 Installation & Architecture
- **Drop-In `version.dll` Proxy:** Installed by placing `version.dll` and `nwn2-goat.ini` directly into the main NWN2:EE installation directory alongside `nwn2.exe`.
- **Zero Patching Required:** Hooks automatically on launch; every tweak is toggled cleanly via `nwn2-goat.ini`.

### 4.2 DM, Builder & Multiplayer Features
- **DM Creator Speedup & `{Braced}` Notes Restoration:** Accelerates DM Creator loading on content-heavy servers and restores `{braced}` toolset/builder notes inside the DM Creator and object chooser while keeping them hidden from standard player UIs.
- **UI Scale & Window Position Persistence:** Fixes the engine bug where changing UI scale or fonts resets all custom-positioned DM windows (Chooser, Creator, DMFI panels, Chat) back to default coordinates.
- **Multi-Client Support:** Enables running multiple simultaneous NWN2:EE instances on one PC—invaluable for DMs testing multiplayer modules or running a Player + DM client side by side.
- **Direct-Connect & Networking QoL:** Streamlines direct IP connections and server joins, drawing direct inspiration from Skywing's original Client Extension.
- **Engine Stability & Performance:** Patches memory leaks, improves rendering stability, and boosts frame rates in heavily populated Persistent World areas.

---

## 5. DM Client Extension – PC/PNC Inventory & Local Variables Manager *(Community — GUI Extension)*

**Classification:** Specialized in-game DM XML GUI + NWScript add-on.  
**Author:** Caos81.  
**Sources:** Neverwinter Vault (`dm-client-extension-pcpnc-inventory-local-variables-manager`).

### 5.1 PC & PNC (NPC) Inventory Management
- **Full Live Inventory Control:** View and manipulate both **Equipped Slots** and **Backpack** contents for any Player Character or Non-Player Character (`give`, `take`, `equip`, `unequip`).
- **Optional Drag-and-Drop Give:** Supports dragging items directly to transfer them cleanly.
- **Economy & Encumbrance Telemetry:**
  - Displays **Total Inventory Value** split cleanly between **Equipped Value** vs. **Carried Value**.
  - Displays **Individual Item Value**, **Current Gold**, and **Encumbrance Status** at a glance—essential for Persistent World loot audits and wealth-by-level balancing.
- **Live Item Flag Editor:** Toggle core NWN2 item flags on the fly without deleting or recreating the item:
  - `Identified`
  - `Plot` (indestructible / quest-locked)
  - `Stolen`
  - `Droppable`
  - `Cursed` (undroppable by PC)

### 5.2 Local Variables Manager
- **GUI Variable Inspector:** View, **create**, **edit**, and **delete** local variables (`Int`, `Float`, `String`, `Object`) attached to any targeted PC, NPC, item, placeable, or area.
- **Practical Value:** Eliminates error-prone manual `dm_setvar*` console typing when unsticking broken quest states, debugging custom PW scripts, or inspecting hidden module flags live.

### 5.3 Installation & Compatibility
- Requires server/module script integration plus client-side XML UI files (typically distributed via server HAK/override). Because it relies on standard NWN2 NWScript + XML GUI rather than 32-bit binary hooks, it remains portable to NWN2:EE modules.

---

## 6. NWN2 EE DM Forge *(Community — External Local-First Desktop & AI Studio, v3.4.0)*

**Classification:** Open-source (MIT License) standalone Windows desktop application (`.exe` or local Python/HTML) built **exclusively for NWN2:EE** for offline preparation, vault/save editing, 3D asset crafting, AI-assisted procedural module generation, and multi-module campaign stitching.  
**Source:** [github.com/XayerMorgan/nwn2-ee-dm-forge](https://github.com/XayerMorgan/nwn2-ee-dm-forge) (verified directly against `v3.4.0` codebase).

### 6.1 Architecture, Safety & Installation
- **100% Local & Privacy-First:** Zero telemetry, zero cloud dependencies, zero commercial API lock-in. Runs as a single portable Windows executable (`NWN2_EE_DM_Forge.exe`) or from Python source (`server.py` / `desktop_app.py`).
- **Auto-Detection & Folder Picker:** Automatically scans multi-drive Steam/GOG installations and OneDrive/Documents `Neverwinter Nights 2` folders, with manual folder pickers persisted in `%APPDATA%\NWN2_EE_DM_Forge\settings.json`.
- **Automatic Backups:** Every character, save, or module mutation writes a timestamped backup to `backups/` with 1-click **Restore**.
- **Audio & Accessibility:** LCARS × Dark-Fantasy Command Deck UI, optional bundled offline **Professor Charlie** DM voiceover cues, ambient citadel music, SFX dock with independent toggles and master mute, and 100% offline Windows Push-to-Talk microphone dictation.

### 6.2 Module 1: Character Forge (Vaults & Saved Games)
- **4 Vault Modes:** `Local Vault` (`localvault/*.bic`), `DM Vault` (`dmvault/*.bic`), `Server Vault` (`servervault/*.bic`), and **Full Saved Games** (`saves/*/resgff.zip` — edits both `player.bic` with automatic `playerlist.ifo` sync *and* story companions such as `khelgar.ros`, `neeshka.ros`, `elanee.ros`).
- **Progression & Full Class Respec:** Safe XP-based **Level 1–30** slider (triggers clean in-game Level Up), Gold editor, and **Full Class Respec** across all **15 base NWN2:EE classes** (preserves gear, race, appearance, and XP; auto-adjusts alignment for restricted classes like Paladin/Monk).
- **Attributes & Alignment:** Live D&D 3.5 ability modifiers (`STR/DEX/CON/INT/WIS/CHA`) and interactive 3×3 Alignment Compass.
- **Live 3D In-Game Model Preview:** Parses real NWN2:EE `.mdb` meshes (Head, Eyes, Facial Hair, Hair, Body) and `.dds` textures with live 3-channel RGB skin/eye/hair tint blending, 360° orbit, and instant `◀ / ▶` head/hair/beard steppers, plus a pop-out **Visual Race & Appearance Compendium**.
- **93 Voice Sets with Live Audio Preview:** Audition real `.ssf` / VO audio lines directly from the NWN2:EE installation.
- **Inventory & Armory Browser:** Browse **2,650+ real NWN2:EE items** (Base + MotB + SoZ) with upscaled game icons, category/subtype/magic filters, full `dialog.tlk` lore, stack editing, and 1-click **+ Add to Backpack**.

### 6.3 Module 2: Item Crafter Studio (`.uti` Forge)
- Forge custom weapons, shields, armor, rings, and amulets from **27 base types** with mix-and-match **Blade / Hilt / Pommel** 3D `.mdb` parts, 3-channel RGB tints, and **17 verified enchantment types** (Enhancement `+1..+10`, elemental damage, visual weapon glows, Keen, Haste, AC/Ability/Save bonuses, True Seeing, Spell Resistance).
- Reusable local library (`custom_items/`) with 1-click **Send to Active Hero's Backpack**.

### 6.4 Module 3: Creature Creator & NPC Tuner (`.utc` Forge)
- Search and clone any of **493 NWN2:EE bestiary blueprints** (Base, MotB, SoZ) or edit existing module NPCs with live 3D preview.
- One-click **Encounter / Boss Scaling** (Minion CR 1 → Epic Raid Boss CR 20), Faction assignment, Conversation `.dlg` binding, Voice preview, Model Scale, AI scripts, direct `.utc` export into `modules/<module>/`, and ready-to-paste NWScript spawn snippets.

### 6.5 Module 4: Procedural Studio (Tactical Area Forge — AI + Offline)
- **Dual-Engine Design:** Works with any **OpenAI-compatible local/LAN LM Studio server** (auto-connects on startup, auto-selects best loaded model, live `tok/s` telemetry & error console) **or** 100% **Offline Deterministic Seeded Mode** (no AI required).
- **3 First-Class World Builders:** **🏰 Contiguous Mega-Dungeons** (`2060brycetomb`, `1212_crypt`, `1623_complex_in`, `2110_ck_inter`), **🏘 Cities / Settlements**, and **🌲 Outdoor Wildernesses** using verified NWN2:EE area shells.
- **4-Stage LCARS Pipeline:** `01 Story & Seed` → `02 Parse Factions, Cast & Scale` → `03 1:1 NWN2 Area Map & Room Container Editor` → `04 Export & Module Library`.
- **Gameplay Quality Controls:**
  - **True 1:1 `.ARE` `TileList` floorplan** rendered in Stage 03 with clickable chambers, Room Container Editor (`🔍 Room Editor`) with drag-to-place NPCs, inline squad sizing & Dungeon Faction Critter Roster, and selective treasure chests.
  - **Pebble-in-the-Pond 3-Act Progression:** `22m+` party safe-spawn buffer, closed sightline doors (`OpenState = 0`), Short enemy perception (`PerceptionRange = 8`), anti-clump dispersion (`<= 4` hostiles per `12m` radius, `>= 3.2m` spacing), Wing Mini-Bosses (`★`), Deepest Boss Sanctum (`👑`), sealed void-facing perimeter doors, and compiled 3-Act `module.JRL`.
  - **AI Creativity & Anti-Cliché Engine (`v3.3.0`):** Session anti-repetition memory, wildcard Tone/Archetype/Twist injection, and LM Studio diversity sampling (`top_p`, `presence_penalty`, `frequency_penalty`, random `seed`).
  - **Self-Contained Export & Round-Trip Editing:** Synthesizes `module.IFO`, `module.JRL`, `repute.FAC`, `.ARE/.GIT/.GIC/.TRN/.trx`, `.UTI`, `.UTC`, `.UTM`, and `.DLG` with full Unicode-to-Latin1 sanitization. Supports saving/opening `.dmforge.json` projects in `modules/` and **reconstructing any existing NWN2 module** back into the 2D editor. Also includes **Image-to-Room-Graph Import**.

### 6.6 Module 5: World & Campaign Atlas (Strategic World Builder — `v3.4.0`)
- Dedicated top-level macro world-building workspace separated from tactical area building.
- **Interactive World Map Overlay:** Upload illustrated fantasy world maps, auto-scan map labels via local Vision-LLM, **click-and-drag translucent module regions** (`✏️ Draw / Pin Zone`), **drag pins/regions** (`✋ Drag Pins`), wire **bidirectional cross-module travel portals** (`🔗 Connect Portals`), and save/edit `.campaign.json` over time.
- **20-Module Campaign Stitcher:** Merges up to 20 exported NWN2 modules into one unified playable campaign with automatic round-trip linking (`⚡ Forge` / `📂 Edit` → Procedural Studio → auto-link on export).

---

## 7. Supporting NWN2:EE DM & Builder Ecosystem

| Tool / Resource | Role in the DM Workflow |
|---|---|
| **Official NWN2 Electron Toolset** | Authoritative offline editor for custom terrain sculpting, interior tile placement, NWScript compilation, conversation graphs, and HAK/module packaging. |
| **DM 101 (`dm-101-nwn2`)** | Interactive training module for learning the stock DM Client and DMFI suite hands-on. |
| **DMFI Base Mod** | Pre-configured starter module for builders who want DMFI wired in from day one. |
| **GFF / Save Editors & CLI Utilities** | Low-level binary inspection tools (`GFFEditor`, `nwn2packer`, Python GFF scripts) for surgical edits to `.bic`, `.ifo`, `.git`, `.are`, and `.dlg` files. |

---

## 8. NWN2:EE Compatibility & Feature Matrix

| Tool | Type | NWN2:EE (`x64`) Status | Server / Module Install Needed? | Core Strength |
|---|---|---|---|---|
| **Official DM Client (`-dmc`)** | Official Built-In | **Native** | No (DM password only) | Live avatar, Creator/Chooser, possession, party jumps, console |
| **Player DM Mode (`dm_login`)** | Official Built-In | **Native** | No (DM password only) | Lightweight emergency console privileges without `-dmc` |
| **G.O.A.T. Client Extender** | Community (`version.dll`) | **Native EE x64** | Client-side only | Creator speedup, `{braced}` notes, UI persistence, multi-client, stability |
| **DMFI Tools for NWN2** | Community (NWScript/XML) | **Compatible** | Yes (Module/PW) | 100% UI-driven live DMing: VFX, voice throws, languages, portals, Manager/Battle tools |
| **Caos81 Inventory & Local Vars** | Community (NWScript/XML) | **Compatible** | Yes (Module/PW + UI) | Live PC/NPC inventory audit, item flag toggling, GUI local variable editor |
| **NWN2 EE DM Forge (`v3.4.0`)** | Community (External `.exe`) | **Native EE x64** | No (local files/vaults) | 3D character/save/item/creature forge, AI/offline procedural areas, World Atlas campaign stitcher |
| **Skywing Client Extension** | Community (32-bit DLL) | **Classic 1.23 Only** | Client-side (+ optional script) | Historical gold standard (Scry, remote Area Teleport Chooser, headless DM); not x64-compatible |

---

## 9. Prioritized Recommendations & Turnkey DM Stacks

### Prioritized List for a Modern NWN2:EE DM
1. **Official DM Client (`-dmc`)** — Mandatory baseline for every live multiplayer session.
2. **G.O.A.T. Client Extender for EE** — Essential client-side upgrade for every NWN2:EE DM (stability, UI persistence, Creator notes/speedup, multi-client testing).
3. **DMFI Tools for NWN2** — Highest-impact in-game live roleplay & encounter toolkit (VFX, voice throws, languages, portals, 20-slot Manager).
4. **NWN2 EE DM Forge** — Best-in-class offline prep, character/save/item/creature forging, rapid procedural dungeon/city/wilderness creation, and multi-module World Atlas stitching.
5. **Caos81 PC/PNC Inventory & Local Variables Manager** — Crucial for Persistent World admins who frequently audit PC wealth/item flags and debug live quest variables.
6. **Official NWN2 Electron Toolset** — Required when hand-sculpting custom exterior terrain, writing complex NWScript systems, or packaging custom HAKs.

### Recommended Tool Combinations

#### Stack A: Friend-Group Co-op / Tabletop Campaign DM *(Fastest Prep → Play)*
- **Prep:** **NWN2 EE DM Forge** (build/respec PCs, craft custom loot, procedurally generate dungeons/cities/wildernesses, and stitch them via the **World & Campaign Atlas**).
- **Live Session:** **Official DM Client (`-dmc`) + G.O.A.T. Client Extender** (+ **DMFI** if you run heavy voice-throw/VFX roleplay).

#### Stack B: Persistent World (PW) Live DM & Admin *(Maximum Live Control)*
- **Client-Side:** **Official DM Client (`-dmc`) + G.O.A.T. Client Extender for EE**.
- **Server/Module-Side:** **DMFI Developer Package + Caos81 PC/PNC Inventory & Local Variables Manager**.
- **Offline Maintenance:** **Electron Toolset + NWN2 EE DM Forge** (for Server Vault `.bic` audits and rapid `.utc`/`.uti` prototyping).

#### Stack C: New DM Learning Path
- Launch **DM 101 for NWN2** in multiplayer via **`-dmc`** with **G.O.A.T. Client Extender** installed to master stock DM controls and DMFI panels in a safe sandbox before running live player sessions.

---

## 10. Source Citations
- **Official DM Client & Console Commands:**
  - NWN Fandom Wiki — [Dungeon Master client](https://nwn.fandom.com/wiki/Dungeon_Master_client)
  - NWN2 Fandom Wiki — [DM client](https://nwn2.fandom.com/wiki/DM_client)
- **DMFI Tools, DM 101 & Base Mod:**
  - Neverwinter Vault — [DMFI Developer Package](https://neverwintervault.org/project/nwn2/script/dmfi-developer-package)
  - Neverwinter Vault — [DM 101 for NWN2](https://neverwintervault.org/project/nwn2/module/dm-101-nwn2)
  - Neverwinter Vault — [DMFI Base Mod for NWN2 Builders](https://neverwintervault.org/project/nwn2/module/dmfi-base-mod-nwn2-builders)
  - NWN Fandom Wiki — [Dungeon Master Friendly Initiative](https://nwn.fandom.com/wiki/Dungeon_Master_Friendly_Initiative)
- **Skywing's NWN2 Client Extension (Classic 32-bit):**
  - Neverwinter Vault — [NWN2 Client Extension](https://neverwintervault.org/project/nwn2/other/nwn2-client-extension)
  - A Land Far Away (ALFA) Wiki — [Client Extension](https://www.alandfaraway.info/wiki/Client_Extension)
- **G.O.A.T. Client Extender for NWN2:EE (x64):**
  - Nexus Mods / Community Releases — *Neverwinter Nights 2 EE - G.O.A.T. (Client Extender For EE)* (referenced alongside Neverwinter Vault/Steam/BGTSCC EE resources)
- **DM Client Extension – PC/PNC Inventory & Local Variables Manager (Caos81):**
  - Neverwinter Vault — [DM Client Extension - PC/PNC Inventory & Local Variables Manager](https://www.neverwintervault.org/project/nwn2/other/gui/dm-client-extension-pcpnc-inventory-local-variables-manager)
- **NWN2 EE DM Forge (`v3.4.0`):**
  - GitHub Repository — [XayerMorgan/nwn2-ee-dm-forge](https://github.com/XayerMorgan/nwn2-ee-dm-forge) (cross-verified directly against local repository `README.md`, `server.py`, and `v3.4.0` release)
