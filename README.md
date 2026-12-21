# NWN2 EE DM Forge 5.8.0

DM Forge is a Windows toolkit for **Neverwinter Nights 2: Enhanced Edition**. Build a dungeon from a seed, run the adventure from a private DM screen, or export the module for the NWN2 Toolset. The character, save, item and creature editors share the same game folders.

[Run a session](#run-a-session) · [Build a dungeon](#build-a-dungeon) · [Export to NWN2](#export-to-nwn2) · [Run from source](#run-from-source) · [Editor guides](#editor-guides)

![Player view of The Broken Stair with three discovered rooms and the current reading](docs/screenshots/player_scene.png)

## Get started on Windows

If you have a packaged build, run `dist\NWN2_EE_DM_Forge_Setup_5.8.0.exe` and open **NWN2 EE DM Forge** from the Start menu. A Git checkout contains source code. Follow [Run from source](#run-from-source) to launch it or create an installer.

1. Open **Settings** and select **Auto-Detect Folders**.
2. Check **NWN2 Documents Folder** for your `localvault`, `saves` and `modules` folders. Check **NWN2:EE Game Install / Data Folder** for the game resources.
3. Choose **Save & Apply Paths**. On the home screen, choose **Run a one-shot** to open *The Broken Stair*.

The one-shot runs offline. It starts a level 8 adventure for four characters with eight chambers and 20 foes. You can run it at the table without exporting a module. AI writing and external sync are optional. Check your provider settings before sending private campaign material.

## Run a session

Open **Chart** for the full map. The gold marker tracks the party. The dotted ring shows the room the DM is inspecting. To move the party, follow an exit from its current room or choose **Move party here** in a preview.

![DM chart with the party in room four and a private preview of room five](docs/screenshots/dm_session.png)

| At the table | What to do |
| --- | --- |
| Scout ahead | Select a room or a lead. The player display stays with the party. |
| Share a scene | Review **Edit reading**, then open **Player view** before sharing the window. |
| Revisit a room | Open **Explored map** in player view. Players see visited rooms numbered in discovery order. |
| Find a secret route | Visit both ends and investigate at least one. The connection then appears on the player map. |
| Hide the table | Press **Esc** in player view or select **Cover screen**. Stop screen sharing before choosing **Return to DM**. |
| Resume another day | Use **Save project**. Later choose **Project → Open Project (.dmforge.json)** and **Resume session**. Keep this file private. |
| Print or copy prep | Click **📜 Session Sheet** in Dungeon Forge or Live DM Tabletop to open a room-by-room DM Runbook, copy Markdown, export **🎲 VTT Statblocks** for Discord/Foundry, or download a **📦 Packet `.zip`** (project + map PNG + sheets + statblocks). |
| Scale for your party | Click **⚖ Rebalance** in Dungeon Forge to rescale all chamber CRs and enemy counts for any party size (1–6), level (1–30), and difficulty tier with full `Ctrl+Z` undo. Press `?` anywhere for keyboard shortcuts or `Ctrl+S` to quick-save. |

### Decisions and endings

**Move quietly** resolves a room without raising the alarm. **Investigate** reveals a clue and alerts the watch. Two clues open a negotiation option, or one in a dungeon with fewer than five rooms. A third investigation puts the watch on ambush alert.

In a preset adventure with at least five rooms, investigate both blue diamonds to unlock the full ending. In *The Broken Stair*, a cut rope and a fourth lamp tell different parts of the expedition’s story. Choose **Read ending** in player view when the group is ready. To revise a decision after the finale, choose **Reopen finale** first.

## Build a dungeon

Choose **Open studio** for **Quick build**. Pick a layout, set party level and size, choose 3 to 20 chambers, and select **Generate map**. Leave the seed blank for a fresh roll. Reuse the seed with the same settings and version to reproduce a generated layout. Save the project to preserve edits and decisions.

| Layout | Adventure | How the map works |
| --- | --- | --- |
| Mausoleum | The Bells of Hollowmere | An installed burial complex |
| Crypt | Crypt of the Sunless King | An installed labyrinth |
| Stronghold | The Cinder Covenant | An installed cult enclave |
| Fortress | Dwarven Hold of Greywatch | An installed great hall |
| Linked areas | The Broken Stair | A separate NWN2 area per chamber with editable connections |

- **Party size** supports one to six adventurers. **Auto count** scales the enemy budget with the number of combat rooms and the encounter style. Type a value in **Foes** to set a fixed total from 4 to 40. Party size still affects individual challenge ratings.
- **Escalating** increases pressure toward the boss. **Swarms** favors numbers. **Boss rush** favors champions. Three- and four-room plans have only one combat room before the finale.
- For **Linked areas**, choose **Split wings** with six or more chambers for parallel paths, separate leaders and balanced hazards. Either path reaches the vault. **Junctions**, **Catacomb loop** and **Gauntlet** offer other routes.

## Export to NWN2

**Save project** writes an editable `.dmforge.json` with private notes. **Export options** writes NWN2 module files. Keep both if you plan to revisit the adventure.

1. Check the map, cast, opponents and room contents. Use a distinct module title to avoid replacing a previous export.
2. Review the manifest and choose **Export playable NWN2:EE module**. Find the exported directory under `modules` in the configured NWN2 documents folder.
3. Open it in the Toolset. Check entrance placement, walkable paths, transitions, conversations and encounter spacing before playing.

The four single-area layouts reuse installed geometry. Markers identify encounter zones. Their story order cannot establish a walkable route. The single-area generator keeps hostiles outside a 22 m entrance buffer, but sight lines and combat behavior still require testing. The exported module includes encounters, dialogue and a quest journal. The watch, clue ledger and alternate endings are DM rulings in the session screen.

[Dungeon generation and export details](docs/Dungeon-Forge-Audit.md) · [Import an image](docs/image-import-guide.md)

## Run from source

Use Windows, Python 3.10 or newer, and the installed game resources for NWN2 exports. From the repository root in PowerShell, run

```powershell
python -m pip install pillow pywebview
python desktop_app.py
```

For browser mode, run `python server.py` and open [the local interface](http://127.0.0.1:8765) or [the field guide](http://127.0.0.1:8765/help.html). The desktop launcher can select a different free port.

### Test and package

Node.js runs the JavaScript tests without npm packages. The Python export checks use temporary module folders and skip when the game archives are unavailable.

```powershell
python -m unittest discover -s tests -v
node tests/map.test.cjs
node tests/session.test.cjs
node tests/expedition.test.cjs
python -m pip install pyinstaller
python build_exe.py
```

The build reads `APP_VERSION` from `server.py`. It prefers NSIS, with an x64 .NET Framework compiler fallback when NSIS is unavailable or cannot start on a supported host. Without an installer compiler, check `dist` for the portable executable. Keep builds, local catalogs, custom content and backups out of Git.

## Editor guides

Close the game or disconnect the player before editing active characters or saves. Keep a separate copy of important files. The editor stores its local backups in `backups/`.

| Workspace | Guides and tools |
| --- | --- |
| Character Forge | [Local vault](docs/local-vault.md), [DM vault](docs/dm-vault.md), [server vault](docs/server-vault.md), [saved games](docs/saved-games.md) |
| Forge & Bestiary | [Item Crafter](docs/item-crafter.md) and [Creature Tuner](docs/creature-tuner.md) |
| World Atlas & Lore | Import a world map, connect module regions, save `.campaign.json` files and develop the cast and dialogue. |
| Live DM Tabletop | Use the floating palette, game launchers and [DM tools reference](docs/nwn2-ee-dm-tools-spec.md). |

Open **?** in DM Forge for the offline field guide. [MIT license](LICENSE)
