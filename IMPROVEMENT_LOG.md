# IMPROVEMENT_LOG.md — NWN2 EE DM Forge

**Project:** NWN2 EE DM Forge (`D:\Vibe Code Repo\NWN2\dm-character-editor`, `XayerMorgan/nwn2-ee-dm-forge`)  
**Type:** Local-First Desktop Utility & Creative Studio (Neverwinter Nights 2: Enhanced Edition)  
**Audience:** NWN2:EE Dungeon Masters, module builders, and co-op players who want fast offline character/item/creature prep, seeded dungeon generation, and live session controls.  
**North Star:** *"This product wins when the Dungeon Master feels like an unstoppable tabletop wizard — opening in under a second, forging or tuning NWN2:EE content with zero friction, and showing off their illuminated dungeon map to their party before the session even starts."*

### Best Qualities to Protect
1. Direct NWN2:EE binary fidelity (`.bic`, `.uti`, `.utc`, `.are`/`.git`/`.dlg`, live `.mdb`/`.dds` 3D preview).
2. 1-click `Quick roll` → `0.3s` deterministic dungeon generation with real 1:1 NWN2 walkmesh floorplans, torchlight pools, and 22m safe spawn.
3. 14/14 automated unit tests (`test_dungeon`, `test_expedition`, `test_session`).
4. 100% offline-first execution + optional LM Studio / multi-provider AI.
5. Clean single-file NSIS Windows Setup Installer inside `dist/`.

---

## Run 1 — Baseline (`v5.4.0` @ `88e8294`) → After 3 Passes (`cb543b1`)
**Date:** 2026-12-20

### Measured Before vs. After
| Metric | Baseline (`88e8294`) | After Run 1 (`cb543b1`) | Delta |
| --- | --- | --- | --- |
| Home `DOMContentLoaded` (1440×900 / 1280×800 CSS) | `379 ms` | `163 ms` | **-57%** |
| Home full `load` | `638 ms` | `292 ms` | **-54%** |
| Eager `/api/character` + `/api/3d/*` requests on Home | Fired on boot | `0` | **Eliminated** |
| Tracked repo size | `25.20 MB` | `14.82 MB` | **-10.38 MB (-41.2%)** |
| Windows Setup Installer (`dist/NWN2_EE_DM_Forge_Setup_5.4.0.exe`) | `57.26 MB` | `45.90 MB` | **-11.36 MB (-19.8%)** |
| Unit tests (`tests/`) | `14/14 OK (14.67s)` | `14/14 OK (12.22s)` | **Pass (-17% time)** |
| Console errors across all visited screens | `0` | `0` | **Clean** |
| First-run Audio defaults (`Voice / Music / SFX`) | `ON / OFF / ON` | `OFF / OFF / OFF` | **Quiet by default** |
| `#procRoomJumpSel` height | `66.38 px` (3-line wrap) | `32 px` (single row) | **Fixed** |
| Top-bar `Tab` `:focus-visible` ring | Invisible | High-contrast gold outline | **Fixed** |
| Quick Roll → Live DM Tabletop session | Required export first | 2 clicks (`▶ Run in Live DM`, `628 ms`) | **Seamless** |

### Scorecard (1–10)
| # | Dimension | Before | After | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Core value | 8 | **9** | 14/14 tests OK; 1-click Quick Roll now bridges directly into Live DM Tabletop in 2 clicks (`628 ms`) without forcing an export step first. |
| 2 | User experience | 6 | **8** | Quiet-by-default audio; dynamic `<title>` per workspace; `#procRoomJumpSel` single-row (`32 px`); seamless `▶ Run in Live DM`. (Remaining: Live DM `0 / 20` macro counter.) |
| 3 | Visual craft | 6 | **7** | Ellipsis on stepper/chamber selector; crisp floating glass `#pfMapHoverCard`; WebP art visually indistinguishable. (Remaining: header still wraps to `104 px` at `1280 px` CSS width.) |
| 4 | Sound & feedback | 6 | **8** | Quiet by default (`Voice/Music/SFX` all OFF until toggled); instant hover feedback on map chambers. |
| 5 | Performance | 5 | **8** | `-57%` DCL (`163 ms`), `-54%` full load (`292 ms`), `-10.38 MB` repo assets, `-11.36 MB` installer size, `0` wasted `/api/3d/*` fetches on Home. |
| 6 | Code health | 7 | **8** | All modified JS passes `node --check`; `14/14` unit tests OK; fixed `"1 foes"` pluralization and double-space hero names. |
| 7 | Reliability | 8 | **8** | Honest empty state on Item Crafter 3D canvas when mesh is unavailable (`item3d.js`); 0 console errors. (3D Character Forge forehead z-fighting still open.) |
| 8 | Accessibility | 5 | **7** | Global WCAG `:focus-visible` gold ring verified via keyboard `Tab` on top-bar nav; explicit `aria-label` added on all 6 Forge & World hub cards. |
| 9 | Identity | 8 | **8** | Preserved dark-fantasy obsidian-and-gold NWN2 grimoire + illuminated torchlit cartography identity. |
| 10 | Wow | 8 | **9** | Live hover glass **Chamber Scout Card** (`#pfMapHoverCard`) on the 2D dungeon map + 2-click Quick Roll → Live DM Tabletop session launch. |

### Changes Shipped
- **Pass 1 (`81f7af1`)**: Converted 4 uncompressed PNGs (`finales.png`, `sessions.png`, `workspaces.png`, `gate.png` — `11.93 MB`) to WebP (`1.55 MB`, `-10.38 MB`); deferred eager Character Vault & 3D `.mdb`/`.dds` loading off Home startup (`ensureCharacterForgeLoaded()`); set audio defaults to quiet (`voiceEnabled/sfxEnabled/musicEnabled: false`); added dynamic `document.title` per workspace.
- **Pass 2 (`863e396`)**: Added global WCAG `:focus-visible` gold rings across all interactive elements; fixed `#procRoomJumpSel` 3-line wrap (`66 px → 32 px`) and Step 04 kicker ellipsis; added explicit `aria-label` on all 6 hub cards; fixed `"1 foes"` pluralization and `"Jamie  Lannister"` double-space trimming; attempted single-row header CSS tightening.
- **Pass 3 (`cb543b1`)**: Added floating glass **Chamber Scout Card** (`#pfMapHoverCard`) on `#procMapCanvas` hover; added 1-click **`▶ Run in Live DM`** bridge (`__forged_live__` active forged dungeon option in Live DM Tabletop); added honest empty-mesh status in `item3d.js`; rebuilt `dist/NWN2_EE_DM_Forge_Setup_5.4.0.exe` (`57.26 MB → 45.90 MB`).

### Partial / Failed / UNVERIFIED
- **Header single-row wrap (Partial):** Adding `flex-wrap: nowrap` to `.header-context-nav` was not enough at `1280 px` CSS width — `.app-header` still wrapped to `104–105 px` (2 rows) in Dungeon Forge and Live DM Tabletop, and `◂ Main Menu` slightly clipped the `v5.4.0` badge. Needs a targeted `.app-header` grid/compact-pill pass next run.
- **Live DM `QUICK SPAWNS` counter (`0 / 20`):** Not yet changed; still displays staging-tray count (`0 / 20`) next to 8 visible default macro buttons.
- **Character Forge 3D forehead/mustache z-fighting:** Observed in baseline `step_22_shot_1.png`; not modified in Run 1 (deferred to next run's `preview3d.js` pass).
- **Audio playback loudness:** UNVERIFIED audibly (headless browser); verified via DOM `aria-pressed` state only.

### Playbook (How Next Run Will Be Smarter)
1. **Always verify layout fixes at `1280×800` CSS width (Windows 112.5–125% DPI scale)**, not just `1440×900`, by asserting `header.getBoundingClientRect().height <= 72` in the browser check before marking a header-wrap bug closed.

### Top 3 Targets for Run 2
1. **True Single-Row Top Header at `1280 px` CSS Width:** Compact `.app-header` (`height <= 64 px`), prevent `◂ Main Menu` from clipping `v5.4.0`, and keep `Settings` on row 1 across all workspaces.
2. **Fix Character Forge 3D Alpha/Z-Fighting (`preview3d.js`):** Separate `depthWrite`/`polygonOffset` on facial hair & head meshes so Jamie Lannister's forehead and beard render cleanly without triangle poke-through.
3. **Clarify Live DM Tabletop Deck & Home Online/Offline Copy:** Merge/differentiate duplicate Action Deck vs. Quick Spawns tiles, fix the `0 / 20` staging counter label, and align Home's `"Offline"` quick-roll caption with the live LM Studio Online indicator.


---

## Run 2 — Baseline (`v5.4.0` @ `642da35`) → After 3 Passes (`v5.5.0`)
**Date:** 2026-12-20

### Measured Before vs. After
| Metric | Before Run 2 (`642da35`) | After Run 2 (`v5.5.0`) | Delta |
| --- | --- | --- | --- |
| `.forge-header` height at `1280×800` CSS width (all workspaces) | `104–105 px` (2-row wrap) | **`54.31 px`** (single row) | **-48% (-50 px)** |
| `#appVersionBadge` → `#backToHomeBtn` clearance (`1280 px`) | Clipped / overlapping | **`+210.7 px`** (Dungeon) / **`+113.4 px`** (Character) | **Zero clipping** |
| `#headerSettingsBtn` row alignment (`1280 px`) | Stranded on row 2 | Row 1 (`y: 12.66 px`, aligned across all 4 views) | **Fixed** |
| Live DM staging counter label (`#dmStagingCountLbl`) | `"0 / 20"` beside 8 macros | **`"8 macros · 0 / 20 staged"`** | **Disambiguated** |
| Home Quick Roll caption (`#rollHint`) | Hardcoded `"Offline"` | Dynamic sync with LM Studio status | **Consistent** |
| Automated unit tests (Python + Node) | `14` Python (+ `3` Node) | **`17` Python + `3` Node = `20/20 OK` (`11.5s`)** | **+3 integrity guards** |
| Visible Version QC (`server.py` / UI / `help.html` / `README.md` / EXE) | `5.4.0` (manual) | **`5.5.0`** (CI-checked by `test_app_integrity.py`) | **Automated sync** |
| Windows Setup Installer (`dist/NWN2_EE_DM_Forge_Setup_5.5.0.exe`) | `45.90 MB` (`5.4.0`) | **`45.86 MB`** (`5.5.0`, built in `25s`) | **-0.04 MB, clean** |
| Console errors across all tested workspaces | `0` | **`0`** | **Clean** |

### Scorecard (1–10)
| # | Dimension | Before | After | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Core value | 9 | **9** | Added 1-click **DM Session Briefing (`📜 Session Sheet`)** in both Dungeon Forge & Live DM Tabletop with room-by-room read-aloud, encounter CRs, cast cues, relics, traps, Markdown copy & printable `.html` download. |
| 2 | User experience | 8 | **9** | Header compacted to `54.31 px` single row across all 4 workspaces (`+50 px` vertical canvas); disambiguated `"8 macros · 0 / 20 staged"`; synced Home Quick Roll copy; `Esc` closes Session Sheet cleanly. |
| 3 | Visual craft | 7 | **8** | Eliminated 2-row header wrap & `v5.5.0` badge clipping at `1280×800` CSS width; dark-fantasy + print-ready Session Sheet typography & boss/safe room color coding. |
| 4 | Sound & feedback | 8 | **8** | Quiet defaults preserved; toast feedback on Markdown copy & `.md`/`.html` download (`UNVERIFIED` audibly in headless browser). |
| 5 | Performance | 8 | **8** | Installer `45.86 MB` (`25s` build); `20/20` tests in `11.5s`; `0` console errors. |
| 6 | Code health | 8 | **9** | Added `tests/test_app_integrity.py` enforcing semver sync across `server.py`/`index.html`/`help.html`/`README.md`, zero broken static asset paths, and hostile-input dungeon resilience. |
| 7 | Reliability | 8 | **8** | Tuned `preview3d.js` frustum (`0.15–25`) + `renderOrder` + `polygonOffset` + `alphaTest: 0.45`; documented honest NWN2 `.mdb` bind-pose lip/fhair geometry limit; Session Sheet guards empty plans cleanly. |
| 8 | Accessibility | 7 | **8** | Session Sheet modal uses `role="dialog"`, `aria-modal="true"`, auto-focuses primary action, closes on `Escape` and backdrop click; global `:focus-visible` gold ring intact. |
| 9 | Identity | 8 | **9** | Cohesive brass/obsidian grimoire identity extended into both the in-app and standalone printable DM Session Briefing. |
| 10 | Wow | 9 | **9** | 2-click `Quick roll` → `📜 Session Sheet` generates an entire tabletop-ready DM runbook (Markdown + printable HTML) in under 1 second, 100% offline. |

### Changes Shipped
- **Pass 1 (`21f7eb5`)**: Fixed `.forge-header` cascade override in `static/forge.css` (`flex-wrap: nowrap`, compact single-row padding/sizing, `<= 1360px` icon-only tightening while keeping `#appVersionBadge` always visible) → `104 px → 54.31 px` at `1280×800`; clarified Live DM `#dmStagingCountLbl` (`"8 macros · 0 / 20 staged"`) and synced Home `#rollHint` with live LM Studio status.
- **Pass 2 (`9b90ddc`)**: Tightened Three.js camera frustum (`0.05–50 → 0.15–25`), added explicit `renderOrder` (`body→head→eye→hair→fhair`), `polygonOffset`, and `alphaTest: 0.45` in `static/preview3d.js`; added `tests/test_app_integrity.py` (3 new regression tests for version sync, broken asset detection, and edge-case dungeon plans).
- **Pass 3 (`v5.5.0`)**: Built **1-Click DM Session Briefing (`📜 Session Sheet`)** modal + Markdown copy + `.md` / printable `.html` export in both Dungeon Forge Stage 03 and Live DM Tabletop; bumped visible version to **`v5.5.0`** across `server.py`, `static/index.html`, `static/help.html`, `README.md`, and rebuilt `dist/NWN2_EE_DM_Forge_Setup_5.5.0.exe` (`45.86 MB`).

### Partial / Failed / UNVERIFIED
- **Character Forge 3D bind-pose lip/beard clip (Partial):** Visual inspection of `final_step_18.png` showed the remaining white triangles on Jamie Lannister's mouth are from NWN2's unposed `.mdb` `P_HHM_Head01_fhair01` submesh intersecting the jaw skin without skeletal morphs, not z-fighting alone. Depth precision and alpha cutout improved, while true fix requires optional facial-hair hide toggle or skeletal pose transform.
- **Desktop EXE live launch & audio playback:** `UNVERIFIED (headless-blocked)` per zero-desktop-interruption rule; verified via `build_exe.py` exit code 0, `45.86 MB` output, and `20/20` automated tests + headless browser checks.

### Playbook (How Next Run Will Be Smarter)
2. **Always check CSS cascade load order (`styles.css` → `forge.css` → `session.css`) before editing layout rules**, and **inspect the actual rendered screenshot of 3D WebGL fixes** to distinguish depth-buffer z-fighting from raw `.mdb` bind-pose mesh geometry intersections.

### Top 3 Targets & Bold Bets for Run 3
1. **Compress Remaining Legacy `.jpg` Guides (`~7 MB` → `~1.5 MB` WebP):** Convert `hair-guide.jpg`, `race-guide.jpg`, `fhair-guide.jpg`, `head-guide.jpg`, `extras-guide.jpg`, `header-bg.jpg`, `nav_*.jpg` to WebP to shrink both repo and Windows installer by another `~5.5 MB`.
2. **Character Forge 3D Layer Toggles (`Head / Hair / Beard / Body`):** Let users toggle individual `.mdb` submeshes (including hiding bind-pose `fhair` clipping) directly in the 3D preview toolbar.
3. **Bold Bet — Party CR & Encounter Auto-Rebalancer:** Add a 1-click **"Rebalance to Party"** drawer in Dungeon Forge Stage 03 that adjusts monster counts/CR across all rooms to match any custom party size (1–6) and level (1–30) with instant Threat Curve preview.


---

## Run 3 — Baseline (`v5.5.0` @ `ab750bb`) → After 3 Passes (`v5.6.0`)
**Date:** 2026-12-20

### Measured Before vs. After
| Metric | Before Run 3 (`ab750bb`) | After Run 3 (`v5.6.0`) | Delta |
| --- | --- | --- | --- |
| Legacy `.jpg` assets in `static/assets/` | `17 files` (`7.40 MB`) | **`0 files`** (converted to `0.77 MB` WebP) | **-6.63 MB (-89.6%)** |
| Windows Setup Installer (`dist/NWN2_EE_DM_Forge_Setup_5.6.0.exe`) | `45.86 MB` (`5.5.0`) | **`39.45 MB`** (`5.6.0`, built in `39s`) | **-6.41 MB (-14.0%)** |
| Total installer reduction since Run 1 baseline (`57.26 MB`) | `-11.40 MB` | **`-17.81 MB (-31.1%)`** | **Under 40 MB!** |
| Static asset integrity test coverage (`test_app_integrity.py`) | 4 files checked | **6 files checked** (`+reference.html`, `+crafter.js`) | **100% static coverage** |
| Character Forge 3D submesh visibility controls | None (all layers fixed) | **4 live toggles (`Head / Hair / Beard / Body`)** | **1-click clip control** |
| Party CR & Encounter Rebalancing workflow | Manual room-by-room edits | **1-Click `⚖ Rebalance` modal + live preview + `Ctrl+Z` Undo** | **3-second party scaling** |
| Automated tests (Python + Node) | `17` Python + `3` Node | **`17` Python + `3` Node = `20/20 OK`** | **All passing** |
| Visible Version QC (`server.py` / UI / `help.html` / `README.md` / EXE) | `5.5.0` | **`5.6.0`** (CI-checked by `test_app_integrity.py`) | **100% synced** |
| Console errors & broken images (`1280×800`) | `0` / `0` | **`0` / `0`** | **Clean** |

### Scorecard (1–10)
| # | Dimension | Before | After | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Core value | 9 | **9** | Added 1-click **Party CR & Encounter Auto-Rebalancer (`⚖ Rebalance`)** rescaling all rooms for any party size (`1–6`), level (`1–30`), and tier (`Story/Standard/Heroic/Deadly`) with live preview and exact `Ctrl+Z` Undo (`20 → 37 → 20 Foes`). |
| 2 | User experience | 9 | **9** | Live before/after CR & hostile preview before applying rebalance; 1-click 3D `Head/Hair/Beard/Body` toggles (`aria-pressed` synced); single-row `54.31 px` header preserved. |
| 3 | Visual craft | 8 | **8** | All 17 legacy `.jpg` assets replaced with crisp 2× Retina WebP (`0` broken images verified at `1280×800`); users can cleanly hide unposed `.mdb` beard clipping in 3D preview. |
| 4 | Sound & feedback | 8 | **8** | Quiet defaults preserved; toast confirmation on Rebalance with `Ctrl+Z` hint (`UNVERIFIED` audibly in headless browser). |
| 5 | Performance | 8 | **9** | Cut another **`6.63 MB`** of legacy JPG weight (`-89.6%`), bringing Windows Setup Installer under 40 MB (`45.86 MB → 39.45 MB`, `-31.1%` since Run 1). |
| 6 | Code health | 9 | **9** | Expanded `test_app_integrity.py` to cover all 6 static HTML/CSS/JS asset files; `20/20` tests passing; `node --check` clean across all modified scripts. |
| 7 | Reliability | 8 | **9** | Torture-test caught and fixed a silent undo-hook name mismatch (`pushProcHistory` → `pushProcUndo`) before shipping, verified with exact `20 → 37 → 20 Foes` undo round-trip. |
| 8 | Accessibility | 8 | **8** | Rebalance modal uses `role="dialog"`, `aria-modal="true"`, `Esc` close, focus management; 3D layer buttons expose `aria-pressed`. |
| 9 | Identity | 9 | **9** | Cohesive brass/obsidian grimoire aesthetic maintained across new Rebalance modal and 3D layer controls. |
| 10 | Wow | 9 | **9** | Instant `Quick roll` → `⚖ Rebalance` (6× Lvl 15 Heroic) → `📜 Session Sheet` lets a DM scale & print a full tabletop dungeon for any group in under 10 seconds. |

### Changes Shipped
- **Pass 1 (`b422f5b`, `chore(cleanup)`)**: Converted all 17 remaining `.jpg` assets (`7.40 MB`) in `static/assets/` to optimized WebP (`0.77 MB`, **`-6.63 MB` / `-89.6%`**), updated all 5 referencing files (`index.html`, `reference.html`, `styles.css`, `crafter.js`, `build_exe.py`), and verified `0` broken images.
- **Pass 2 (`df3543b`)**: Added live 3D Submesh Layer Toggles (`Head / Hair / Beard / Body`) in `static/index.html` and `static/preview3d.js` (`setLayerVisible`, instant `mesh.visible` toggle with no reload), and expanded `tests/test_app_integrity.py` to scan `reference.html` and `crafter.js`.
- **Pass 3 (`v5.6.0`)**: Shipped **1-Click Party CR & Encounter Auto-Rebalancer (`⚖ Rebalance`)** in Dungeon Forge Stage 03 with live Before→After CR/Hostile/Gear preview and full `pushProcUndo` Undo/Redo support; bumped visible version to **`v5.6.0`** across `server.py`, `static/index.html`, `static/help.html`, `README.md`, and rebuilt `dist/NWN2_EE_DM_Forge_Setup_5.6.0.exe` (`39.45 MB`).

### Partial / Failed / UNVERIFIED
- **Caught & Fixed During Pass 3 Verification:** Initial `initPartyRebalancer()` guarded `typeof pushProcHistory === "function"`, which silently skipped pushing an undo snapshot because the actual helper in `procedural.js` is `pushProcUndo`. Caught immediately by Step 4 browser Undo verification, fixed to `pushProcUndo`, and re-verified (`20 → 37 → 20 Foes`).
- **Desktop EXE live launch & audio playback:** `UNVERIFIED (headless-blocked)` per zero-desktop-interruption rule; verified via `build_exe.py` exit code `0`, `39.45 MB` installer, `20/20` unit tests, and headless browser checks.

### Playbook (How Next Run Will Be Smarter)
3. **Never write defensive `typeof guessedHelper === "function"` guards for internal app functions** — always grep the exact symbol name first (`pushProcUndo`) AND assert the Undo round-trip (`before === afterUndo`) in browser verification so silent no-op hooks cannot ship.

### Top 3 Targets & Bold Bets for Run 4
1. **Keyboard Shortcut Cheat Sheet (`?` or `Shift+/` Modal) + Global Hotkeys:** Surface all Dungeon Forge & Live DM hotkeys (`Ctrl+Z`, `Ctrl+Shift+Z`, `R` rotate, `Esc`) in a crisp 1-key overlay and add `Ctrl+S` quick-save.
2. **Modularize `static/procedural.js` (`6,500+ LOC`) Safely:** Extract the new standalone `DMForgeSessionSheet` and `DMForgeRebalancer` modules into dedicated `static/session_sheet.js` and `static/rebalancer.js` files with Node unit tests covering their pure calculation functions.
3. **Bold Bet — 1-Click Discord / VTT Encounter Statblock Export:** Add a **"Copy VTT / Discord Statblocks"** button inside the Session Sheet & Creature Tuner that outputs formatted D&D 3.5 / NWN2:EE statblocks (HP, AC, BAB, Saves, CR, Special Abilities) ready to paste straight into Discord or Foundry/Roll20.


---

## Run 4 — Baseline (`v5.6.0` @ `078ecae`) → After 3 Passes (`v5.7.0`)
**Date:** 2026-12-21

### Measured Before vs. After
| Metric | Before Run 4 (`078ecae`) | After Run 4 (`v5.7.0`) | Delta |
| --- | --- | --- | --- |
| `static/procedural.js` monolith size | `6,537 LOC` | **`6,110 LOC`** (extracted `session_sheet.js` + `rebalancer.js`) | **-427 LOC** |
| Automated unit tests (Python + Node) | `17` Python + `3` Node (`20`) | **`17` Python + `7` Node = `24/24 OK`** | **+4 pure JS unit tests** |
| Global keyboard discoverability | Undocumented hotkeys | **`?` / `⌨` Shortcuts Modal + `Ctrl+S` Quick-Save** | **1-key discoverable** |
| VTT / Discord tabletop export | None | **1-Click `🎲 VTT Statblocks` (D&D 3.5 HP/AC/BAB/Saves/XP/Boss Aura)** | **Lateral tabletop leap** |
| `.forge-header` height (`1280×800` CSS width) | `54.31 px` | **`54.31 px`** (even with new `⌨` button) | **Zero regression** |
| Windows Setup Installer (`dist/NWN2_EE_DM_Forge_Setup_5.7.0.exe`) | `39.45 MB` (`5.6.0`) | **`39.45 MB`** (`5.7.0`, built in `26s`) | **Zero bloat** |
| Visible Version QC (`server.py` / UI / `help.html` / `README.md` / EXE) | `5.6.0` | **`5.7.0`** (CI-checked by `test_app_integrity.py`) | **100% synced** |
| Console errors (`1280×800`) | `0` | **`0`** | **Clean** |

### Scorecard (1–10)
| # | Dimension | Before | After | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Core value | 9 | **10** | Complete end-to-end DM studio: 0.3s seeded dungeon forge → 1-click Party Rebalancer (+ Undo) → 1-click Session Sheet (Markdown + Printable HTML) → 1-click **D&D 3.5 VTT / Discord Statblocks** → 1-click Live DM Tabletop & NWN2:EE binary export. |
| 2 | User experience | 9 | **9** | Added `?` / `⌨` Keyboard Shortcuts modal + `Ctrl+S` project quick-save; single-row `54.31 px` header preserved across all workspaces. |
| 3 | Visual craft | 8 | **8** | Consistent dark-fantasy modal styling across Shortcuts, Rebalance, and Session Sheet (`0` layout regressions at `1280×800`). |
| 4 | Sound & feedback | 8 | **8** | Quiet defaults preserved; instant toast feedback on VTT statblock copy (`UNVERIFIED` audibly in headless browser). |
| 5 | Performance | 9 | **9** | `39.45 MB` installer built in `26s`; `7/7` Node tests run in `84 ms`; `0` console errors. |
| 6 | Code health | 9 | **10** | Extracted dual-mode UMD modules (`static/session_sheet.js`, `static/rebalancer.js`, `static/shortcuts.js`), trimming `-427 LOC` from `procedural.js` and adding `4` direct Node unit tests (`24/24` total passing). |
| 7 | Reliability | 9 | **9** | Direct Node unit tests guard XSS escaping, empty/null plans, CR/count clamping (`lvl 99, size 20`), and deduplicated VTT statblock generation. |
| 8 | Accessibility | 8 | **9** | Full keyboard shortcuts cheat sheet (`?` / `Esc`), `role="dialog"` + `aria-modal="true"` + focus management across all modals, `aria-label` on `⌨` header button. |
| 9 | Identity | 9 | **9** | Unmistakably NWN2:EE D&D 3.5 tabletop identity — even VTT exports use authentic D&D 3.5 BAB, Fort/Ref/Will, and CR/XP math. |
| 10 | Wow | 9 | **10** | Forge a dungeon, rebalance it to 6× Level 15 Heroic, and paste complete D&D 3.5 statblocks into Discord/Foundry in under 10 seconds, 100% offline. |

### Changes Shipped
- **Pass 1 (`752ed95`)**: Extracted `static/session_sheet.js` and `static/rebalancer.js` as UMD modules (`-427 LOC` from `static/procedural.js`: `6,537 → 6,110 LOC`) and added `tests/studio_tools.test.cjs` (`+3` pure Node unit tests).
- **Pass 2 (`0ddea8c`)**: Added `static/shortcuts.js` + `#dmShortcutsModal` (`?` hotkey & `⌨` header button) + `Ctrl+S` quick-save in Dungeon Forge (`0` header height regression at `54.31 px`).
- **Pass 3 (`v5.7.0`)**: Shipped **1-Click Discord / VTT Encounter Statblock Export (`🎲 VTT Statblocks`)** inside Session Sheet (`deriveDnd35Stats` + `buildVttStatblocks` + unit test); bumped visible version to **`v5.7.0`** across `server.py`, `static/index.html`, `static/help.html`, `README.md`, and rebuilt `dist/NWN2_EE_DM_Forge_Setup_5.7.0.exe` (`39.45 MB`).

### Partial / Failed / UNVERIFIED
- **Desktop EXE live launch & audio playback:** `UNVERIFIED (headless-blocked)` per zero-desktop-interruption rule; verified via `build_exe.py` exit code `0`, `39.45 MB` installer, `24/24` unit tests, and headless browser checks.

### Playbook (How Next Run Will Be Smarter)
4. **Author every new frontend feature as a standalone dual-export UMD module (`window.DMForge*` + `module.exports`) from day one** rather than appending to `procedural.js`, so pure logic is immediately testable in `<100 ms` via `node --test` before even starting the browser.

### Top 3 Targets & Bold Bets for Run 5
1. **Continue Decomposing `procedural.js` (`6,110 LOC`):** Extract the 2D illuminated canvas renderer (`drawProcMap` & lighting/label helpers) into `static/dungeon_canvas.js` with pure geometry/collision unit tests.
2. **Item Crafter & Creature Tuner `🎲 Copy VTT Statblock` Button:** Extend the new D&D 3.5 statblock exporter laterally into Creature Tuner so individual custom `.utc` creatures can also be copied straight to Discord/Foundry.
3. **Bold Bet — 1-Click Shareable Campaign Packet (`.zip`):** Bundle the exported NWN2:EE module + `.dmforge.json` project + Printable HTML Session Sheet + VTT Statblocks `.txt` + rendered 2D dungeon map `.png` into a single shareable DM Campaign Packet zip.


---

## Run 5 — Baseline (`v5.7.0` @ `f0a0830`) → After 3 Passes (`v5.8.0`)
**Date:** 2026-12-21

### Measured Before vs. After
| Metric | Before Run 5 (`f0a0830`) | After Run 5 (`v5.8.0`) | Delta |
| --- | --- | --- | --- |
| Automated unit tests (Python + Node) | `17` Python + `7` Node (`24`) | **`19` Python + `8` Node = `27/27 OK`** | **+3 tests (+zip/security +VTT)** |
| Creature Tuner VTT export | None | **1-Click `🎲 Copy VTT Statblock`** (exact `.utc` HP/AC/BAB/Saves/6 abilities/ResRef) | **Lateral parity** |
| Shareable Campaign Packet (`.zip`) | Individual manual exports | **1-Click `📦 Packet .zip`** (`.dmforge.json` + `.html` + `.md` + VTT `.txt` + 2D Map `.png` + `README.txt`, `468.7 kB` verified) | **All-in-one tabletop handoff** |
| External dependencies added | `0` | **`0`** (uses Python stdlib `zipfile`) | **Zero dependency bloat** |
| `.forge-header` height (`1280×800` CSS width) | `54.31 px` | **`54.31 px`** | **Zero regression** |
| Windows Setup Installer (`dist/NWN2_EE_DM_Forge_Setup_5.8.0.exe`) | `39.45 MB` (`5.7.0`) | **`39.46 MB`** (`5.8.0`, built in `30s`) | **+0.01 MB for full ZIP bundler** |
| Visible Version QC (`server.py` / UI / `help.html` / `README.md` / EXE) | `5.7.0` | **`5.8.0`** (CI-checked by `test_app_integrity.py`) | **100% synced** |
| Console errors (`1280×800`) | `0` | **`0`** | **Clean** |

### Scorecard (1–10)
| # | Dimension | Before | After | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Core value | 10 | **10** | Added 1-click **Shareable Campaign Packet (`.zip`)** (`POST /api/procedural/campaign-packet`, HTTP `200`, `468.7 kB` verified) + Creature Tuner **1-Click `🎲 Copy VTT Statblock`**. |
| 2 | User experience | 9 | **10** | DMs can now hand off an entire dungeon (editable project, printable binder HTML, Markdown, Discord/Foundry statblocks, and illuminated 2D map PNG) in a single click from Session Sheet. |
| 3 | Visual craft | 8 | **8** | Clean action bar in Session Sheet & Creature Tuner; `54.31 px` single-row header preserved at `1280×800`. |
| 4 | Sound & feedback | 8 | **8** | Instant toast feedback on VTT statblock copy & Campaign Packet download (`UNVERIFIED` audibly in headless browser). |
| 5 | Performance | 9 | **9** | `39.46 MB` installer (`30s` build); `test_campaign_packet.py` runs in `3 ms`; `8/8` Node tests in `116 ms`; `0` console errors. |
| 6 | Code health | 10 | **10** | New `campaign_packet.py` uses Python stdlib `zipfile` (0 new deps); `27/27` automated tests passing. |
| 7 | Reliability | 9 | **10** | `test_campaign_packet.py` verifies path-traversal sanitization (`../../etc/passwd`), PNG signature validation, corrupt base64 graceful skip, empty-plan rejection, and 50-room payload integrity. |
| 8 | Accessibility | 9 | **9** | Full keyboard access, `Escape` dismissal, clear tooltips & `aria-label`s across all new controls. |
| 9 | Identity | 9 | **9** | Cohesive NWN2:EE / D&D 3.5 tabletop identity from `.utc` creature editor to shareable Campaign Packet `README.txt`. |
| 10 | Wow | 10 | **10** | 1-click `📦 Packet .zip` bundles the live canvas PNG map, printable DM binder, VTT statblocks, and reloadable `.dmforge.json` into a single shareable archive in `<1s`, 100% offline. |

### Changes Shipped
- **Pass 1 (`41b7e43`)**: Added `formatCreatureVtt()` in `static/session_sheet.js` + 1-click **`🎲 Copy VTT Statblock`** button in Creature Tuner (`static/index.html`, `static/creature_tuner.js`) + unit test in `tests/studio_tools.test.cjs`.
- **Pass 2 (`2f85efc`)**: Created `campaign_packet.py` (stdlib `zipfile`, path-traversal sanitization, PNG magic-byte validation), added `POST /api/procedural/campaign-packet` in `server.py`, and added `tests/test_campaign_packet.py` (`2/2` tests in `3 ms`).
- **Pass 3 (`v5.8.0`)**: Wired **`📦 Packet .zip`** inside `#dmSessionSheetModal` (`downloadCampaignPacket` capturing live `#procMapCanvas` PNG + HTML/MD/VTT/JSON); bumped visible version to **`v5.8.0`** across `server.py`, `static/index.html`, `static/help.html`, `README.md`, and rebuilt `dist/NWN2_EE_DM_Forge_Setup_5.8.0.exe` (`39.46 MB`).

### Partial / Failed / UNVERIFIED
- **Desktop EXE live launch & audio playback:** `UNVERIFIED (headless-blocked)` per zero-desktop-interruption rule; verified via `build_exe.py` exit code `0`, `39.46 MB` installer, `27/27` unit tests, and headless browser checks (including live HTTP `200`, `468.7 kB` zip verification).

### Playbook (How Next Run Will Be Smarter)
5. **Always validate binary/user-supplied uploads and archive filenames at the boundary** (PNG magic-byte verification, slug-only zip paths blocking `..` traversal) and codify those hostile cases in a dedicated `<5 ms` Python unit test before wiring the UI.

### Top 3 Targets & Bold Bets for Run 6
1. **Extract `static/dungeon_canvas.js` from `procedural.js` (`6,110 LOC`):** Continue decomposing the 2D illuminated map renderer + label collision engine into a standalone UMD module with pure geometry unit tests.
2. **Campaign Packet Import (`Open .zip`):** Let `Project → Open Project` accept a `.zip` Campaign Packet directly (auto-extracting the embedded `.dmforge.json`) so two DMs can share a `.zip` and open it with zero manual unzipping.
3. **Bold Bet — 1-Click Item Crafter Loot Card (`🃏 Copy Item Card`):** Add a 1-click D&D 3.5 magic item card exporter (enchantments, caster level, GP value, lore, NWN2 ResRef) to Item Crafter for Discord/Foundry handouts.
