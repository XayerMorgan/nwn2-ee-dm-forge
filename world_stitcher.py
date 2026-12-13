"""
NWN2 EE DM Forge — Campaign & World Stitcher (v3.0.0)

Combines 2 to 20+ individual NWN2:EE directory modules (Cities, Outdoor Wildernesses,
and Dungeons) into ONE seamless multi-area NWN2:EE Campaign Module with:
- Cleanly namespaced Area ResRefs (`w01_a1`, `w02_a1`, ...)
- Real bidirectional Area Transition Portals (Door + Arrival Waypoint + PartyTransition)
- Merged 3-Act Quest Journal (`module.JRL`) across all stitched adventures
- Unified `module.IFO` starting in your chosen Hub / Starting Zone
"""

from __future__ import annotations

import copy
import json
import math
import shutil
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from gff import (
    GFF_BYTE,
    GFF_CEXOLOC_STRING,
    GFF_CEXOS_STRING,
    GFF_CRESREF,
    GFF_DWORD,
    GFF_FLOAT,
    GFF_INT,
    GFF_LIST,
    GFF_VOID,
    GffField,
    GffFile,
    GffLocString,
    GffStruct,
    parse_gff,
    serialize_gff,
)
from procedural_studio import (
    _build_clean_module_ifo_bytes,
    _clean_english_module_folder,
    _load_base_door_struct,
    _make_proto_waypoint,
    build_repute_fac_bytes,
    default_module_factions,
)


def stitch_nwn2_campaign(
    nwn2_root: Path,
    campaign_name: str,
    module_folders: List[str],
    portals: List[Dict[str, str]],
    start_module: str = "",
) -> Dict[str, Any]:
    """Stitch multiple existing NWN2:EE directory modules into one unified multi-area campaign."""
    mods_root = (nwn2_root / "modules").resolve()
    clean_modules = [str(m).strip() for m in (module_folders or []) if str(m).strip()]
    # Deduplicate preserving order
    seen_m: set = set()
    ordered_mods: List[str] = []
    for m in clean_modules:
        if m not in seen_m and (mods_root / m).is_dir():
            seen_m.add(m)
            ordered_mods.append(m)
    if len(ordered_mods) < 2:
        raise ValueError("Select at least 2 existing NWN2 modules to stitch into a campaign.")

    clean_camp = _clean_english_module_folder(campaign_name or "Forged World Campaign")
    dest_dir = (mods_root / clean_camp).resolve()
    if dest_dir.parent != mods_root:
        raise ValueError("Invalid campaign folder name.")
    dest_dir.mkdir(parents=True, exist_ok=True)

    # Track each module's primary area resref, entry spot, and loaded GIT for portal wiring
    mod_primary_area: Dict[str, str] = {}
    mod_entry_xy: Dict[str, Tuple[float, float]] = {}
    mod_git_map: Dict[str, GffFile] = {}
    area_list_structs: List[GffStruct] = []
    merged_jrl_cats: List[GffStruct] = []
    total_areas = 0
    total_resources = 0

    for m_idx, m_folder in enumerate(ordered_mods):
        src_dir = mods_root / m_folder
        prefix = f"w{m_idx + 1:02d}"

        # Read source module.IFO to find its entry area & entry coordinates
        ifo_p = next((x for x in src_dir.iterdir() if x.is_file() and x.name.lower() == "module.ifo"), None)
        src_entry_area = ""
        src_ex, src_ey = 20.0, 20.0
        if ifo_p:
            try:
                ifo_r = parse_gff(ifo_p.read_bytes()).root
                src_entry_area = str(ifo_r.get("Mod_Entry_Area", "") or "").lower()
                src_ex = float(ifo_r.get("Mod_Entry_X", 20.0) or 20.0)
                src_ey = float(ifo_r.get("Mod_Entry_Y", 20.0) or 20.0)
            except Exception:
                pass

        # Merge source module.JRL quest categories (namespaced Tag so quests don't overwrite!)
        jrl_p = next((x for x in src_dir.iterdir() if x.is_file() and x.name.lower() == "module.jrl"), None)
        if jrl_p:
            try:
                jrl_r = parse_gff(jrl_p.read_bytes()).root
                for c_idx, cat in enumerate(jrl_r.get("Categories") or []):
                    if isinstance(cat, GffStruct):
                        c_copy = copy.deepcopy(cat)
                        old_tag = str(c_copy.get("Tag") or f"QST_{c_idx + 1}")
                        c_copy.set_value("Tag", f"{prefix}_{old_tag}"[:32], GFF_CEXOS_STRING)
                        merged_jrl_cats.append(c_copy)
            except Exception:
                pass

        # Copy all non-area blueprint resources (.utc, .uti, .dlg, .utm, .nss)
        for fp in src_dir.iterdir():
            if not fp.is_file():
                continue
            ext = fp.suffix.lower()
            if ext in (".utc", ".uti", ".dlg", ".utm", ".nss"):
                dest_fp = dest_dir / fp.name
                if not dest_fp.exists():
                    shutil.copy2(fp, dest_fp)
                    total_resources += 1

        # Copy & namespace all area files (.ARE, .GIT, .GIC, .TRN, .trx)
        are_files = sorted([x for x in src_dir.iterdir() if x.is_file() and x.suffix.lower() == ".are"])
        for a_idx, are_p in enumerate(are_files):
            old_stem = are_p.stem.lower()
            new_resref = f"{prefix}_a{a_idx + 1}"
            is_primary = (old_stem == src_entry_area) or (a_idx == 0 and m_folder not in mod_primary_area)

            # Update .ARE ResRef & Tag
            are_gff = parse_gff(are_p.read_bytes())
            are_gff.root.set_value("ResRef", new_resref, GFF_CRESREF)
            are_gff.root.set_value("Tag", new_resref.upper(), GFF_CEXOS_STRING)
            (dest_dir / f"{new_resref}.ARE").write_bytes(serialize_gff(are_gff))
            area_list_structs.append(GffStruct(struct_id=6, fields={"Area_Name": GffField(GFF_CRESREF, new_resref)}))
            total_areas += 1

            # Copy companion GIC / TRN / trx
            for comp_ext in (".GIC", ".TRN", ".trx"):
                comp_src = next((x for x in src_dir.iterdir() if x.is_file() and x.stem.lower() == old_stem and x.suffix.lower() == comp_ext.lower()), None)
                if comp_src:
                    shutil.copy2(comp_src, dest_dir / f"{new_resref}{comp_ext}")

            # Load .GIT (kept in memory for primary area so we can wire portals!)
            git_src = next((x for x in src_dir.iterdir() if x.is_file() and x.stem.lower() == old_stem and x.suffix.lower() == ".git"), None)
            if git_src:
                git_gff = parse_gff(git_src.read_bytes())
                if is_primary:
                    mod_primary_area[m_folder] = new_resref
                    mod_entry_xy[m_folder] = (round(src_ex, 2), round(src_ey, 2))
                    mod_git_map[m_folder] = git_gff
                else:
                    (dest_dir / f"{new_resref}.GIT").write_bytes(serialize_gff(git_gff))

    # Build clean bidirectional portal list (auto-chain modules sequentially if user didn't specify custom portals!)
    effective_portals: List[Tuple[str, str, str]] = []
    if portals:
        for p in portals:
            u = str(p.get("from", "")).strip()
            v = str(p.get("to", "")).strip()
            lbl = str(p.get("label", "")).strip()
            if u in mod_git_map and v in mod_git_map and u != v:
                effective_portals.append((u, v, lbl))
    if not effective_portals:
        for i in range(len(ordered_mods) - 1):
            effective_portals.append((ordered_mods[i], ordered_mods[i + 1], ""))

    # Wire real bidirectional Area Transition Portals (Door + Arrival Waypoint) in each connected module's primary .GIT!
    proto_door = _load_base_door_struct()
    proto_wp = _make_proto_waypoint()
    portal_slot_idx: Dict[str, int] = {m: 0 for m in ordered_mods}
    wired_portals = 0

    for p_i, (u_mod, v_mod, custom_lbl) in enumerate(effective_portals):
        for src_m, dst_m in ((u_mod, v_mod), (v_mod, u_mod)):
            git_gff = mod_git_map[src_m]
            sx, sy = mod_entry_xy[src_m]
            slot = portal_slot_idx[src_m]
            portal_slot_idx[src_m] = slot + 1

            # Offset each portal cleanly around the entry zone (3.8m away so players see it right away without collision)
            ang = (slot * 1.15) + 0.65
            px = round(sx + math.cos(ang) * 3.8, 2)
            py = round(sy + math.sin(ang) * 3.8, 2)
            ax = round(sx + math.cos(ang) * 2.2, 2)
            ay = round(sy + math.sin(ang) * 2.2, 2)

            arr_wp_tag = f"WP_W_{p_i + 1}_{mod_primary_area[dst_m]}_TO_{mod_primary_area[src_m]}"[:32]
            tgt_wp_tag = f"WP_W_{p_i + 1}_{mod_primary_area[src_m]}_TO_{mod_primary_area[dst_m]}"[:32]
            door_label = custom_lbl or f"Travel to {dst_m}"

            # Arrival Waypoint inside src_m
            awp = copy.deepcopy(proto_wp)
            awp.set_value("XPosition", ax, GFF_FLOAT)
            awp.set_value("YPosition", ay, GFF_FLOAT)
            awp.set_value("ZPosition", 0.0, GFF_FLOAT)
            awp.set_value("Tag", arr_wp_tag, GFF_CEXOS_STRING)
            awp.set_value("HasMapNote", 1, GFF_BYTE)
            awp.set_value("MapNote", GffLocString(-1, [(0, door_label)]), GFF_CEXOLOC_STRING)
            awp.set_value("LocalizedName", GffLocString(-1, [(0, door_label)]), GFF_CEXOLOC_STRING)
            awp.set_value("GUID", uuid.uuid4().bytes, GFF_VOID)
            wps = list(git_gff.root.get("WaypointList") or [])
            wps.append(awp)
            git_gff.root.set_value("WaypointList", wps, GFF_LIST)

            # Clickable Transition Portal Door inside src_m -> dst_m
            d = copy.deepcopy(proto_door)
            d.struct_id = 8
            d.set_value("X", px, GFF_FLOAT)
            d.set_value("Y", py, GFF_FLOAT)
            d.set_value("Z", 0.0, GFF_FLOAT)
            d.set_value("Bearing", round(ang + math.pi, 3), GFF_FLOAT)
            d.set_value("Tag", f"PORTAL_{p_i + 1}_{slot}"[:32], GFF_CEXOS_STRING)
            d.set_value("LocName", GffLocString(-1, [(0, door_label)]), GFF_CEXOLOC_STRING)
            d.set_value("Description", GffLocString(-1, [(0, f"World portal leading directly to {dst_m}.")]), GFF_CEXOLOC_STRING)
            d.set_value("LinkedTo", tgt_wp_tag, GFF_CEXOS_STRING)
            d.set_value("LinkedToFlags", 2, GFF_BYTE)
            d.set_value("PartyTransition", 1, GFF_INT)
            d.set_value("Locked", 0, GFF_BYTE)
            d.set_value("KeyRequired", 0, GFF_BYTE)
            d.set_value("Plot", 1, GFF_BYTE)
            doors = list(git_gff.root.get("Door List") or [])
            doors.append(d)
            git_gff.root.set_value("Door List", doors, GFF_LIST)
        wired_portals += 1

    # Write all modified primary .GIT files
    for m_folder, git_gff in mod_git_map.items():
        (dest_dir / f"{mod_primary_area[m_folder]}.GIT").write_bytes(serialize_gff(git_gff))

    # Write unified module.IFO starting in chosen Hub / Start Module
    start_m = start_module if start_module in mod_primary_area else ordered_mods[0]
    start_resref = mod_primary_area[start_m]
    start_x, start_y = mod_entry_xy[start_m]
    ifo_gff = parse_gff(_build_clean_module_ifo_bytes(clean_camp, start_resref))
    ifo_gff.root.set_value("Mod_Area_list", area_list_structs, GFF_LIST)
    ifo_gff.root.set_value("Mod_Entry_Area", start_resref, GFF_CRESREF)
    ifo_gff.root.set_value("Mod_Entry_X", start_x, GFF_FLOAT)
    ifo_gff.root.set_value("Mod_Entry_Y", start_y, GFF_FLOAT)
    ifo_gff.root.set_value("Mod_Entry_Z", 0.0, GFF_FLOAT)
    ifo_gff.root.set_value("Mod_Description", GffLocString(-1, [(0, f"Stitched NWN2:EE Campaign combining {len(ordered_mods)} modules: " + ", ".join(ordered_mods))]), GFF_CEXOLOC_STRING)
    (dest_dir / "module.IFO").write_bytes(serialize_gff(ifo_gff))

    # Write merged module.JRL & unified repute.FAC
    jrl_root = GffStruct(struct_id=0xFFFFFFFF, fields={"Categories": GffField(GFF_LIST, merged_jrl_cats)})
    (dest_dir / "module.JRL").write_bytes(serialize_gff(GffFile("JRL ", "V3.2", jrl_root)))
    (dest_dir / "repute.FAC").write_bytes(build_repute_fac_bytes(default_module_factions("Antagonist Forces")))

    # Save campaign manifest for easy reloading
    manifest = {
        "campaignName": clean_camp,
        "startModule": start_m,
        "modules": ordered_mods,
        "portals": [{"from": u, "to": v, "label": l} for u, v, l in effective_portals],
        "areas": total_areas,
    }
    (dest_dir / "campaign_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return {
        "ok": True,
        "campaignFolder": clean_camp,
        "modulesStitched": len(ordered_mods),
        "totalAreas": total_areas,
        "wiredPortals": wired_portals,
        "mergedQuests": len(merged_jrl_cats),
        "copiedResources": total_resources,
        "startModule": start_m,
    }


def scan_world_map_with_vision(
    image_data_url: str,
    ai_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """Use a local/LAN LM Studio Vision-LLM (e.g. qwen3-vl / gemma-3) to read an illustrated
    fantasy world map (like 'The Obsidian Citadels') and extract named Cities, Dungeons/Citadels,
    Wilderness regions, their (xPct, yPct) positions, and travel routes!"""
    import urllib.request
    from procedural_studio import _extract_json_block

    base_url = str(ai_cfg.get("baseUrl") or "http://192.168.4.152:1234/v1").rstrip("/")
    model = str(ai_cfg.get("model") or "").strip()
    api_key = str(ai_cfg.get("apiKey") or "lm-studio").strip()
    if not image_data_url or not image_data_url.startswith("data:image"):
        raise ValueError("Please upload a PNG or JPG world map image first.")

    prompt = (
        "Analyze this illustrated fantasy world map image and identify all named locations, settlements, "
        "citadels/fortresses/dungeons, and wilderness regions.\n"
        "Output ONLY valid JSON in this exact schema (no markdown fences):\n"
        "{\n"
        '  "campaignName": "Map Title",\n'
        '  "pins": [\n'
        '    {"name": "Location Name", "worldKind": "city|dungeon|outdoor", "xPct": 25.0, "yPct": 60.0, "description": "Short 1-sentence lore hook"}\n'
        "  ],\n"
        '  "routes": [\n'
        '    {"from": "Location A", "to": "Location B"}\n'
        "  ]\n"
        "}\n"
        "Rules: xPct is 0..100 left-to-right, yPct is 0..100 top-to-bottom. "
        "Use worldKind='city' for towns/villages/harbors, 'dungeon' for citadels/fortresses/keeps/deeps/ruins, "
        "and 'outdoor' for forests/thickets/mountain passes/wilderness regions."
    )
    payload = {
        "model": model or "local-model",
        "temperature": 0.25,
        "max_tokens": 2000,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": image_data_url}},
                ],
            }
        ],
    }
    req = urllib.request.Request(
        f"{base_url}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        content = raw.get("choices", [{}])[0].get("message", {}).get("content", "")
        parsed = _extract_json_block(content)
        if not parsed or not isinstance(parsed.get("pins"), list):
            return {"ok": False, "error": "Model did not return structured pins JSON. Make sure a Vision-capable model (like gemma-3 or qwen3-vl) is selected in AI Settings, or click directly on the map to place pins manually!"}
        clean_pins = []
        for idx, p in enumerate(parsed.get("pins") or []):
            if not isinstance(p, dict) or not p.get("name"):
                continue
            wk = str(p.get("worldKind", "dungeon")).lower()
            if wk not in ("city", "dungeon", "outdoor"):
                wk = "dungeon"
            clean_pins.append({
                "id": f"pin_{idx + 1}",
                "name": str(p["name"]).strip()[:48],
                "worldKind": wk,
                "xPct": max(3.0, min(97.0, float(p.get("xPct", 50.0)))),
                "yPct": max(3.0, min(97.0, float(p.get("yPct", 50.0)))),
                "description": str(p.get("description", "")).strip()[:200],
                "linkedModule": "",
            })
        clean_routes = []
        for rt in (parsed.get("routes") or []):
            if isinstance(rt, dict) and rt.get("from") and rt.get("to"):
                clean_routes.append({"from": str(rt["from"]).strip(), "to": str(rt["to"]).strip()})
        return {
            "ok": True,
            "campaignName": str(parsed.get("campaignName") or "Forged World Campaign").strip()[:64],
            "pins": clean_pins,
            "routes": clean_routes,
        }
    except Exception as exc:
        return {
            "ok": False,
            "error": f"Vision scan failed ({exc}). Select a Vision model (e.g. gemma-3-27b or qwen3-vl) in AI Settings — or simply click anywhere on your map to drop pins manually!",
        }
