"""
Build script to compile NWN2 EE DM Forge into its own Windows Setup Installer:
  dist/NWN2_EE_DM_Forge_Setup_<version>.exe

Uses PyInstaller (scratch & intermediate exe in %TEMP% so the repo stays 100% clean)
and NSIS. A native x64 .NET Framework packager handles systems without a working NSIS compiler.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image

TOOL_DIR = Path(__file__).resolve().parent
CREST_JPG = TOOL_DIR / "static" / "assets" / "crest.webp"
CREST_ICO = TOOL_DIR / "static" / "assets" / "crest.ico"
DIST_DIR = TOOL_DIR / "dist"


def read_app_version() -> str:
    server_py = TOOL_DIR / "server.py"
    if server_py.is_file():
        m = re.search(r'^APP_VERSION\s*=\s*"([^"]+)"', server_py.read_text(encoding="utf-8"), re.M)
        if m:
            return m.group(1).strip()
    raise ValueError("APP_VERSION missing in server.py")


def ensure_icon() -> None:
    if CREST_JPG.is_file():
        im = Image.open(CREST_JPG).convert("RGBA")
        im.save(
            CREST_ICO,
            format="ICO",
            sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
        )
        print(f"Generated icon: {CREST_ICO}")


def find_makensis() -> Path | None:
    on_path = shutil.which("makensis")
    if on_path:
        return Path(on_path)
    for candidate in (
        Path(r"C:\Program Files (x86)\NSIS\makensis.exe"),
        Path(r"C:\Program Files\NSIS\makensis.exe"),
    ):
        if candidate.is_file():
            return candidate
    local_app = Path(os.environ.get("LOCALAPPDATA", ""))
    eb_cache = local_app / "electron-builder" / "Cache"
    if eb_cache.is_dir():
        for hit in sorted(eb_cache.rglob("makensis.exe"), reverse=True):
            return hit
    return None


def publish_build(source: Path, installer: bool) -> Path:
    """Copy to the destination volume and switch atomically, even on cross-drive builds."""
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    target = DIST_DIR / source.name
    with tempfile.NamedTemporaryFile(dir=DIST_DIR, suffix=".tmp", delete=False) as fp:
        staging = Path(fp.name)
    try:
        shutil.copyfile(source, staging)
        if staging.stat().st_size != source.stat().st_size or not staging.stat().st_size:
            raise RuntimeError("Incomplete build")
        staging.replace(target)
    finally:
        staging.unlink(missing_ok=True)
    if installer:
        for previous in DIST_DIR.glob("NWN2_EE_DM_Forge_Setup_*.exe"):
            if previous != target and re.fullmatch(r"NWN2_EE_DM_Forge_Setup_\d+\.\d+\.\d+\.exe", previous.name):
                try:
                    previous.unlink()
                except OSError as err:
                    print(f"Could not retire {previous}: {err}")
    return target


def build_nsis_installer(standalone_exe: Path, version: str, workpath: Path) -> Path | None:
    makensis = find_makensis()
    if not makensis:
        print("WARNING: makensis.exe not found; skipping Windows Setup Installer build.")
        return None

    setup_name = f"NWN2_EE_DM_Forge_Setup_{version}.exe"
    setup_out = workpath / setup_name
    nsi_script = workpath / "dm_forge_installer.nsi"

    # Clean per-user Windows installer with Start Menu, Desktop shortcut & Uninstaller
    nsi_content = f'''Unicode True
!include "MUI2.nsh"

Name "NWN2 EE DM Forge {version}"
OutFile "{setup_out}"
InstallDir "$LOCALAPPDATA\\Programs\\NWN2 EE DM Forge"
InstallDirRegKey HKCU "Software\\NWN2 EE DM Forge" "InstallDir"
RequestExecutionLevel user

!define MUI_ICON "{CREST_ICO}"
!define MUI_UNICON "{CREST_ICO}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\\NWN2_EE_DM_Forge.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch NWN2 EE DM Forge"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "NWN2 EE DM Forge" SecMain
  SetOutPath "$INSTDIR"
  File "/oname=NWN2_EE_DM_Forge.exe" "{standalone_exe}"
  File "{CREST_ICO}"

  WriteUninstaller "$INSTDIR\\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\\NWN2 EE DM Forge"
  CreateShortcut "$SMPROGRAMS\\NWN2 EE DM Forge\\NWN2 EE DM Forge.lnk" "$INSTDIR\\NWN2_EE_DM_Forge.exe" "" "$INSTDIR\\crest.ico"
  CreateShortcut "$SMPROGRAMS\\NWN2 EE DM Forge\\Uninstall NWN2 EE DM Forge.lnk" "$INSTDIR\\Uninstall.exe"
  CreateShortcut "$DESKTOP\\NWN2 EE DM Forge.lnk" "$INSTDIR\\NWN2_EE_DM_Forge.exe" "" "$INSTDIR\\crest.ico"

  WriteRegStr HKCU "Software\\NWN2 EE DM Forge" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NWN2_EE_DM_Forge" "DisplayName" "NWN2 EE DM Forge"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NWN2_EE_DM_Forge" "DisplayVersion" "{version}"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NWN2_EE_DM_Forge" "Publisher" "NWN2 EE DM Forge (MIT)"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NWN2_EE_DM_Forge" "DisplayIcon" "$INSTDIR\\crest.ico"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NWN2_EE_DM_Forge" "UninstallString" '"$INSTDIR\\Uninstall.exe"'
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\\NWN2_EE_DM_Forge.exe"
  Delete "$INSTDIR\\crest.ico"
  Delete "$INSTDIR\\Uninstall.exe"
  RMDir "$INSTDIR"

  Delete "$DESKTOP\\NWN2 EE DM Forge.lnk"
  Delete "$SMPROGRAMS\\NWN2 EE DM Forge\\NWN2 EE DM Forge.lnk"
  Delete "$SMPROGRAMS\\NWN2 EE DM Forge\\Uninstall NWN2 EE DM Forge.lnk"
  RMDir "$SMPROGRAMS\\NWN2 EE DM Forge"

  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NWN2_EE_DM_Forge"
  DeleteRegKey HKCU "Software\\NWN2 EE DM Forge"
SectionEnd
'''
    nsi_script.write_text(nsi_content, encoding="utf-8")
    print(f"Building Windows Setup Installer with {makensis}...")
    subprocess.run([str(makensis), "/V2", str(nsi_script)], check=True)
    if not setup_out.is_file():
        raise RuntimeError(f"Installer build finished but {setup_out} was not found.")
    return setup_out


def build_windows_installer(standalone: Path, version: str, workpath: Path) -> Path | None:
    """Prefer the regular NSIS install. Keep build-script errors visible."""
    try:
        setup = build_nsis_installer(standalone, version, workpath)
        if setup:
            return setup
    except OSError as err:
        if getattr(err, "winerror", None) not in (193, 216, 623):
            raise
        print(f"NSIS could not start (Windows error {err.winerror}). Trying x64 setup.")
    compiler = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    if not compiler.is_file():
        return None
    setup = workpath / f"NWN2_EE_DM_Forge_Setup_{version}.exe"
    remove = workpath / "Uninstall.exe"
    attributes = workpath / "Version.cs"
    attributes.write_text(f'[assembly: System.Reflection.AssemblyVersion("{version}.0")]\n'
                          '[assembly: System.Reflection.AssemblyProduct("NWN2 EE DM Forge")]\n',
                          encoding="utf-8")
    cmd = [str(compiler), "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
           f"/win32icon:{CREST_ICO}", "/reference:System.Windows.Forms.dll",
           "/reference:System.Drawing.dll", "/reference:Microsoft.CSharp.dll"]
    files = [str(TOOL_DIR / "Setup.cs"), str(attributes)]
    subprocess.run(cmd + ["/define:REMOVE", f"/out:{remove}"] + files, check=True)
    resources = [f"/resource:{path},{path.name}" for path in (standalone, remove, CREST_ICO)]
    subprocess.run(cmd + [f"/out:{setup}"] + resources + files, check=True)
    if setup.stat().st_size <= standalone.stat().st_size:
        raise RuntimeError("Missing x64 installer payload")
    return setup


def main() -> None:
    version = read_app_version()
    if not CREST_ICO.is_file():
        ensure_icon()

    with tempfile.TemporaryDirectory(prefix="nwn2_forge_build_") as folder:
        build(version, Path(folder))


def build(version: str, workpath: Path) -> None:
    stage_dist = workpath / "pyinstaller_dist"
    stage_dist.mkdir(parents=True, exist_ok=True)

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
        "--specpath",
        str(workpath),
        "--distpath",
        str(stage_dist),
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

    built_exe = stage_dist / "NWN2_EE_DM_Forge.exe"
    if not built_exe.is_file():
        raise RuntimeError("Build finished but executable was not found.")
    print(f"Intermediate EXE: {built_exe} ({built_exe.stat().st_size / (1024*1024):.1f} MB)")

    setup_exe = build_windows_installer(built_exe, version, workpath)
    if setup_exe:
        setup_exe = publish_build(setup_exe, True)
        print(f"Installer ready:  {setup_exe} ({setup_exe.stat().st_size / (1024*1024):.1f} MB)")
    else:
        fallback = publish_build(built_exe, False)
        print(f"Fallback EXE:     {fallback}")


if __name__ == "__main__":
    main()
