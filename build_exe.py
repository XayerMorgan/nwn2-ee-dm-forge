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
    if not CREST_ICO.is_file():
        ensure_icon()
    workpath = TOOL_DIR / "build"
    distpath = TOOL_DIR / "dist"
    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--onefile",
        "--windowed",
        "--workpath",
        str(workpath),
        "--distpath",
        str(distpath),
        "--name",
        "NWN2_DM_Forge_5.2",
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
    built_exe = distpath / "NWN2_DM_Forge_5.2.exe"
    if not built_exe.is_file():
        raise RuntimeError("Build finished but executable was not found.")
    print(f"Built {built_exe} ({built_exe.stat().st_size / (1024*1024):.1f} MB)")


if __name__ == "__main__":
    main()
