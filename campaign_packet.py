"""Build a self-contained shareable DM Campaign Packet (.zip) using stdlib zipfile."""
from __future__ import annotations

import base64
import io
import json
import re
import zipfile
from typing import Any, Dict, Tuple


def _safe_slug(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", str(name or "").lower()).strip("_")
    return slug[:48] or "dm_forge_campaign"


def _decode_png_data_url(data_url: str) -> bytes | None:
    if not data_url or not isinstance(data_url, str):
        return None
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        return None
    try:
        raw = base64.b64decode(data_url[len(prefix):], validate=True)
        # Verify PNG signature
        if raw[:8] != b"\x89PNG\r\n\x1a\n":
            return None
        return raw
    except Exception:
        return None


def build_campaign_packet_zip(
    plan: Dict[str, Any],
    *,
    session_md: str = "",
    session_html: str = "",
    vtt_statblocks: str = "",
    map_png_data_url: str = "",
    app_version: str = "5.8.0",
) -> Tuple[str, bytes]:
    """Return (filename, zip_bytes) for a shareable DM Campaign Packet."""
    if not isinstance(plan, dict) or not plan.get("rooms"):
        raise ValueError("Campaign packet requires a dungeon plan with at least one chamber.")

    title = str(plan.get("moduleName") or plan.get("title") or "Untitled Dungeon").strip()
    slug = _safe_slug(title)
    filename = f"{slug}_campaign_packet.zip"

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        # 1. Editable DM Forge Project JSON
        project_payload = {
            "format": "nwn2-ee-dm-forge-project",
            "version": app_version,
            "plan": plan,
        }
        zf.writestr(f"{slug}/{slug}.dmforge.json", json.dumps(project_payload, indent=2, ensure_ascii=False))

        # 2. Markdown & Printable HTML Session Sheets
        if session_md.strip():
            zf.writestr(f"{slug}/{slug}_session_sheet.md", session_md)
        if session_html.strip():
            zf.writestr(f"{slug}/{slug}_session_sheet.html", session_html)

        # 3. D&D 3.5 / VTT Encounter Statblocks
        if vtt_statblocks.strip():
            zf.writestr(f"{slug}/{slug}_vtt_statblocks.txt", vtt_statblocks)

        # 4. Illuminated 2D Dungeon Map PNG (optional, validated)
        png_bytes = _decode_png_data_url(map_png_data_url)
        if png_bytes:
            zf.writestr(f"{slug}/{slug}_dungeon_map.png", png_bytes)

        # 5. Quick-Start README
        readme_lines = [
            f"{title} — NWN2 EE DM Forge Campaign Packet (v{app_version})",
            "=" * 64,
            f"Seed: #{plan.get('seed', 'custom')} | Target Level: {plan.get('difficulty', 8)} | Chambers: {len(plan.get('rooms', []))}",
            "",
            "Included Files:",
            f"  - {slug}.dmforge.json      : Re-open inside NWN2 EE DM Forge (Project -> Open Project)",
        ]
        if session_html.strip():
            readme_lines.append(f"  - {slug}_session_sheet.html: Open in any browser & print to PDF for your DM binder")
        if session_md.strip():
            readme_lines.append(f"  - {slug}_session_sheet.md  : Import into Notion, Obsidian, or GitHub")
        if vtt_statblocks.strip():
            readme_lines.append(f"  - {slug}_vtt_statblocks.txt: Paste D&D 3.5 encounter statblocks into Discord / Foundry / Roll20")
        if png_bytes:
            readme_lines.append(f"  - {slug}_dungeon_map.png   : High-contrast 2D illuminated dungeon map")
        zf.writestr(f"{slug}/README.txt", "\n".join(readme_lines) + "\n")

    return filename, buf.getvalue()
