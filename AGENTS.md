# Agent & Build Conventions — NWN2 EE DM Forge

- **Canonical Repo Directory:** `D:\Vibe Code Repo\NWN2\dm-character-editor` (`XayerMorgan/nwn2-ee-dm-forge`, branch `master`). Both Antigravity and ChatGPT/Codex work in this exact folder.
- **Single Source of Truth for Version:** `APP_VERSION` in `server.py` (keep `static/index.html`, `static/help.html`, and `README.md` in sync).
- **Build & Windows Installer:** Run `python build_exe.py`.
  - PyInstaller scratch files go to `%TEMP%\nwn2_forge_build` (never commit `build/`, `*.spec`, `dist/`, `backups/`, `custom_items/`, or `custom_creatures/`).
  - Outputs:
    - `dist\NWN2_EE_DM_Forge.exe` (standalone portable exe)
    - `dist\NWN2_EE_DM_Forge_Setup_<version>.exe` (Windows NSIS Setup Installer with Start Menu, Desktop shortcut & Uninstaller)
    - Automatically stages a clean copy into `D:\Vibe Code Repo\NWN2\Installers\NWN2_EE_DM_Forge_Setup_<version>.exe`.
- **Tests:** Run `python -m unittest discover -s tests -v` before committing or building.
- **No Detritus:** Do not leave `.patch` files, `dist/backups/`, or unreferenced assets in the repo.
