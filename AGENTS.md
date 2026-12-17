# Agent & Build Conventions — NWN2 EE DM Forge

- **Standalone Project Repo:** `D:\Vibe Code Repo\NWN2\dm-character-editor` (`XayerMorgan/nwn2-ee-dm-forge`, branch `master`).
- **Single Source of Truth for Version:** `APP_VERSION` in `server.py` (keep `static/index.html`, `static/help.html`, and `README.md` in sync).
- **Build & Windows Installer:** Run `python build_exe.py`.
  - PyInstaller scratch files & intermediate `.exe` build in `%TEMP%\nwn2_forge_build` (never commit `build/`, `*.spec`, `dist/`, `backups/`, `custom_items/`, or `custom_creatures/`).
  - Final output inside this repo's `dist/` folder: **`dist\NWN2_EE_DM_Forge_Setup_<version>.exe`** (Windows NSIS Setup Installer with Start Menu shortcut, Desktop shortcut & Uninstaller).
- **Tests:** Run `python -m unittest discover -s tests -v` before committing or building.
- **No Detritus:** Do not leave `.patch` files, `dist/backups/`, duplicate EXEs, or unreferenced assets in the repo.
