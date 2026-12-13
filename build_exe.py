"""
Build script to compile NWN2 EE DM Forge into a standalone Windows .exe
using PyInstaller + PyWebView + custom crest.ico.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from PIL import Image

TOOL_DIR = Path(__file__).resolve().parent
CREST_JPG = TOOL_DIR / "static" / "assets" / "crest.jpg"
CREST_ICO = TOOL_DIR / "static" / "assets" / "crest.ico"


def ensure_icon() -> None:
    if CREST_JPG.is_file():
        im = Image.open(CREST_JPG).convert("RGBA")
        im.save(
            CREST_ICO,
            format="ICO",
            sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
        )
        print(f"Generated icon: {CREST_ICO}")


def main() -> None:
    ensure_icon()
    import shutil
    import tempfile
    workpath = Path(tempfile.gettempdir()) / "nwn2_forge_build"
    distpath = Path(tempfile.gettempdir()) / "nwn2_forge_dist"
    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--windowed",
        "--workpath",
        str(workpath),
        "--distpath",
        str(distpath),
        "--name",
        "NWN2_EE_DM_Forge",
        "--icon",
        str(CREST_ICO),
        "--add-data",
        f"{TOOL_DIR / 'static'};static",
        "--add-data",
        f"{TOOL_DIR / 'docs'};docs",
        str(TOOL_DIR / "desktop_app.py"),
    ]
    print("Running:", " ".join(cmd))
    subprocess.run(cmd, cwd=str(TOOL_DIR), check=True)
    built_exe = distpath / "NWN2_EE_DM_Forge.exe"
    if not built_exe.is_file():
        raise RuntimeError("Build finished but executable was not found.")

    local_dist = TOOL_DIR / "dist"
    local_dist.mkdir(parents=True, exist_ok=True)
    final_exe = local_dist / "NWN2_EE_DM_Forge.exe"

    # Ensure no running instance locks dist\NWN2_EE_DM_Forge.exe and retry past brief OneDrive/AV scan locks
    import time
    subprocess.run(["taskkill", "/F", "/IM", "NWN2_EE_DM_Forge.exe"], capture_output=True)
    for attempt in range(6):
        try:
            shutil.copy2(built_exe, final_exe)
            break
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(1.0)
    # Clean up temporary staging folders so only ONE canonical .exe exists
    shutil.rmtree(distpath, ignore_errors=True)
    shutil.rmtree(workpath, ignore_errors=True)
    print(f"\nSUCCESS! Canonical EXE ready at: {final_exe} ({final_exe.stat().st_size / (1024*1024):.1f} MB)")


if __name__ == "__main__":
    main()
