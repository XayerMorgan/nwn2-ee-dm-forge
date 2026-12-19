# Dungeon Forge 5.4

## Build for the party

Set **Party size** from one to six. **Auto count** starts on in Quick build. It reserves one foe for the finale and sizes the other fights for the group, with more bodies for swarms and fewer for boss rush. Edit **Foes** to lock a count between 4 and 40. The story wizard keeps manual control by default. The generator lowers individual challenge ratings in crowded rooms. These are estimates. Gear, classes, spell selection, sight lines and walkmesh still affect combat.

## Run a session

Start **Run a one-shot** for an eight-room expedition. For another setting, pick a floor in **Quick build**. Choose **Run session** on the map. The five presets each have a witness, a named adversary and a different ending. The linked wings put a leader at each exit and split the opposition within one creature. Single-area maps use the original floor, so the session lists scenes in story order.

Choose **Move quietly** or **Investigate** once per room. Investigating raises the watch alert and reveals a clue. Two clues unlock an alternate finale. Short adventures with fewer than five rooms require one. Three investigations invite an ambush. Undo a decision to correct it. Reopen a resolved finale before changing earlier decisions.

On **Chart**, a gold marker shows party position and the dotted ring marks your private preview. Choosing a connected room from the current scene travels there. A sidebar or chart selection only scouts ahead. Use **Move party here** to commit a jump. On installed floors, chart tiles trace the original area and close markers may use short leader lines. Check walkability in the Toolset.

In preset adventures with five or more rooms, investigate both blue diamonds to earn the full ending. The clue ledger lists prior discoveries. **Player view** only shows visited locations and their readings. Secret connections appear once the party has visited both rooms and searched either end. Select a marker to reread a scene. After resolving the finale choose **Read ending** to share the outcome. **Cover screen** and Escape hide the player view behind an intermission screen. Stop sharing before returning to the DM.

**Edit reading** changes the text shared in **Player view**. Stop screen sharing before you return to the DM controls. **Save project** stores room notes, decisions and the current room in the project file. Keep it private. Use **Open Project** and **Resume session** to return. Session rulings happen at the table. They do not alter NWN2 scripts or a running game.

## First dungeon

1. Run `dist/NWN2_EE_DM_Forge_Setup_5.4.0.exe` and open DM Forge from the Start menu. **Quick roll** builds a level 8, eight-chamber plan with 20 foes without calling a language model for generation. It does not export a module.
2. For more control, choose **Open studio**. Select one of the four installed floor plans or **Linked areas**. Enter party level, chamber count, enemy budget and an optional seed. Select **Generate map**. A blank seed gives a new result.
3. Use **Map** to inspect the area, **Route** to review the story and **Room editor** to edit encounters. The side panel shows threat by room. Use the arrow keys on the map to select a different chamber. Enter opens its editor. Save custom work from the project menu before rolling another dungeon.
4. Choose **Export options** and give the module a distinct title. A repeat title targets the same folder. The exporter copies an existing folder to a dated directory under the running Forge's `backups/modules` before writing. The exported module is a directory in your configured NWN2 modules folder.
5. Open the directory in the Toolset and check arrivals, doors, encounters, collision and walkability. Configure trap notes and any area-trigger dialogue there. Verify a new character can reach the boss and return. Test with a party before a live session.

## What changed

| Finding in the original code | Change in 5.2 |
| --- | --- |
| Seed 123 with three rooms and a target of 40 returned nine foes. Twenty rooms and a target of four returned 29. | Reserve the final boss and wing leaders, then divide the remaining slots among encounter groups. Large groups split into squads. The entrance and the pre-boss vault stay free of assigned hostiles. |
| The second mini-boss could occupy the vault, even on an eight-room plan. | Both wing leaders are allocated only to combat chambers. The vault is reserved when there are at least four rooms. |
| The same offline seed could produce a different villain and dialogue. Party levels above 20 were shown as 20 on reload. | The seeded name generator ignores the session's recent-name list. Explicit villains take priority. The selected party level is retained up to 30. |
| Branching wings were a single chain. The hub could have 18 exits. A secret could be required for progression. | Linked routes use split wings, successive junctions, an optional loop or a gauntlet. Generated junctions have at most four links. Short plans have fewer opportunities for branches. Export rejects missing endpoints and disconnected linked plans. |
| Seamless previews could show imaginary corridors across void tiles, and export used a different enemy placement rule. | The map shows the installed floor. Route is the narrative view. Zones use connected tile depth and spacing between known actor and waypoint positions. Hostiles respect a 22 m entrance buffer and use nearby locations when space permits. |
| A single-area export reported one area per chamber. Linked exports could truncate large squads and stack actors. | Area totals come from the module record. Both paths accept squads of 1 to 10. The exporter checks available positions and rejects impossible placement. |
| Pointer movement could stamp multiple chambers. Route clicks were calculated in a different coordinate system from the drawing. | Stamps require clicks. Rendering, selection and dragging share the same transform. The map fits occupied tiles. |
| Building the old executable could terminate another running Forge session. | The build uses a separate executable name and leaves other sessions alone. |

## Limits and verification

The four seamless layouts reuse NWN2 areas from the installed game. The generator varies encounters, story, loot and positions. It cannot cut new passages into a baked area. Choose linked areas for generated room-to-room connections. The floor tile graph approximates depth, not the collision mesh. Dense rooms may need offsets from the original actor positions. A free spawn radius does not establish line of sight, aggro behavior or encounter balance.

The tests cover the offline wizard. Existing AI tools, other game editors and hand-edited legacy modules have not had a full regression pass. Session rendering and player privacy were checked in a WebView2 component test. Full installation, Toolset loading and play inside NWN2 remain unverified.

From the source directory, run `python -m unittest discover -s tests -v`, `node tests/map.test.cjs`, `node tests/session.test.cjs` and `node tests/expedition.test.cjs`. The Python suite exercises 864 parameter combinations plus 225 wing balance cases and 324 party-size combinations, repeatability, invalid plans, four seamless exports and three linked exports. It writes only to temporary module folders and local catalog caches. Checks read the resulting IFO and GIT records. Export tests require an installed copy of NWN2 EE.

To build on Windows with Python, Pillow, pywebview, PyInstaller and either NSIS or the x64 .NET Framework compiler installed, run `python build_exe.py`.
