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
    import tempfile
    workpath = Path(tempfile.gettempdir()) / "nwn2_forge_build"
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
        "--name",
        "NWN2_EE_DM_Forge",
        "--icon",
        str(CREST_ICO),
        "--add-data",
        f"{TOOL_DIR / 'static'};static",
        str(TOOL_DIR / "desktop_app.py"),
    ]
    print("Running:", " ".join(cmd))
    subprocess.run(cmd, cwd=str(TOOL_DIR), check=True)
    exe = TOOL_DIR / "dist" / "NWN2_EE_DM_Forge.exe"
    if exe.is_file():
        print(f"\nSUCCESS! Built: {exe} ({exe.stat().st_size / (1024*1024):.1f} MB)")
    else:
        raise RuntimeError("Build finished but executable was not found.")


if __name__ == "__main__":
    main()
