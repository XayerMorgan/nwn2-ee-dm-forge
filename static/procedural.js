/* NWN2 EE DM Forge — Module 4: Procedural Module Studio + 2D Map Maker + AI Dialogue */

const procState = {
  loaded: false,
  mode: "dungeon", // "dungeon", "city", "room"
  viewMode: "grid", // "grid" (Spatial Quadrant Painter) or "graph" (Story Node Graph)
  gridTool: "select", // "select", "stamp_building", "paint_road", "paint_plaza", "paint_trees", "paint_water", "stamp_prop", "erase"
  gridFacing: "S", // "N", "E", "S", "W"
  hoverCell: null, // { col, row }
  isPainting: false,
  mapTool: "select", // "select", "add_room", "connect_corridor", "connect_secret", "delete_room"
  connectFromId: null,
  underlayImg: null,
  archetypes: [],
  placeables: [],
  spawnRules: [],
  behaviors: [],
  factions: [],
  plan: null,
  selectedRoomId: null,
  draggingRoomId: null,
  clientErrors: [],
  mapZoom: 1.0,
  dramatisPersonae: [],
};

const GRID_FACING_ORDER = ["S", "W", "N", "E"];
const GRID_FACING_DELTA = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const GRID_TILE_COLORS = {
  road: "#5c4d3c",
  plaza: "#463d4f",
  trees: "#1e422b",
  water: "#1c4366",
};
const GRID_BLDG_COLORS = {
  tavern: "#c47c2b",
  armory: "#9e3b3b",
  library: "#4c5fa8",
  shrine: "#4c8e7c",
  rest_sanctuary: "#7d6852",
  house: "#7d6852",
  throne_room: "#a68032",
  treasure_vault: "#8a6d2b",
  gate: "#6a6475",
};

function ensureSpatialGrid(plan, forceAuto = false) {
  if (!plan) return null;
  const rooms = plan.rooms || [];
  let selSize = parseInt(pEl("procGridSizeSel")?.value || "12", 10) || 12;
  if (!forceAuto && plan.spatialGrid && Array.isArray(plan.spatialGrid.buildings)) {
    if (pEl("procGridSizeSel")) pEl("procGridSizeSel").value = String(plan.spatialGrid.size || 12);
    return plan.spatialGrid;
  }
  // v2.9.0 Auto-scale grid for large dungeons so 11-20 rooms NEVER stack!
  if (rooms.length >= 17 && selSize < 24) selSize = 24;
  else if (rooms.length >= 11 && selSize < 16) selSize = 16;
  if (pEl("procGridSizeSel")) pEl("procGridSizeSel").value = String(selSize);

  const N = selSize;
  const mid = Math.floor(N / 2);
  const tiles = {};
  const buildings = [];
  const props = [];

  if (String(plan.mode || "dungeon").toLowerCase() === "dungeon") {
    // True Randomized 2D Dungeon Floorplan Grid with guaranteed >=2-cell dispersion
    const xs = rooms.map((r) => Number(r.x ?? 30));
    const ys = rooms.map((r) => Number(r.y ?? 30));
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const placedCoords = [];
    const usedCells = new Set();
    const posByRoomId = {};

    const isWellSpaced = (tc, tr, minGap) => {
      if (tc < 1 || tc > N - 2 || tr < 1 || tr > N - 2) return false;
      if (usedCells.has(`${tc},${tr}`)) return false;
      for (const [oc, or] of placedCoords) {
        if (Math.abs(tc - oc) < minGap && Math.abs(tr - or) < minGap) return false;
      }
      return true;
    };

    rooms.forEach((r, idx) => {
      const nx = (Number(r.x ?? 30) - minX) / spanX;
      const ny = (Number(r.y ?? 30) - minY) / spanY;
      let col = Math.max(1, Math.min(N - 2, Math.round(1 + nx * (N - 3))));
      let row = Math.max(1, Math.min(N - 2, Math.round(1 + ny * (N - 3))));
      // Enforce >=2-cell spacing first (zero stacking!), fall back to 1-cell only if board is full
      if (!isWellSpaced(col, row, 2)) {
        let placed = false;
        for (const minGap of [2, 1]) {
          for (let rad = 1; rad < N && !placed; rad++) {
            for (let dr = -rad; dr <= rad && !placed; dr++) {
              for (let dc = -rad; dc <= rad && !placed; dc++) {
                const tc = col + dc, tr = row + dr;
                if (isWellSpaced(tc, tr, minGap)) {
                  col = tc; row = tr; placed = true;
                }
              }
            }
          }
          if (placed) break;
        }
      }
      usedCells.add(`${col},${row}`);
      placedCoords.push([col, row]);
      posByRoomId[r.id] = [col, row];
      buildings.push({
        id: `bldg_${idx + 1}`,
        roomId: r.id,
        name: r.name || `Chamber ${idx + 1}`,
        archetype: r.archetype || "combat_arena",
        tierLabel: r.tierLabel || "",
        col,
        row,
        facing: "S",
      });
    });

    // Auto-select an unblocked doorway facing for every chamber so Spatial QC starts at 0 Collisions
    const facings = ["S", "E", "N", "W"];
    buildings.forEach((b, idx) => {
      const rot = (idx + (Number(plan.seed) || 0)) % 4;
      for (let k = 0; k < 4; k++) {
        const f = facings[(rot + k) % 4];
        const [dx, dy] = GRID_FACING_DELTA[f];
        const dc = b.col + dx, dr = b.row + dy;
        if (dc >= 0 && dr >= 0 && dc < N && dr < N && !usedCells.has(`${dc},${dr}`)) {
          b.facing = f;
          break;
        }
      }
    });

    // Paint stone corridors along actual plan.edges (branching, hub, loop, or serpentine!)
    const edges = plan.edges || [];
    for (const ed of edges) {
      const a = posByRoomId[ed.from];
      const b = posByRoomId[ed.to];
      if (!a || !b) continue;
      let cx = a[0], cy = a[1];
      while (cx !== b[0]) {
        cx += cx < b[0] ? 1 : -1;
        if (!usedCells.has(`${cx},${cy}`)) tiles[`${cx},${cy}`] = ed.type === "secret" ? "road" : "plaza";
      }
      while (cy !== b[1]) {
        cy += cy < b[1] ? 1 : -1;
        if (!usedCells.has(`${cx},${cy}`)) tiles[`${cx},${cy}`] = ed.type === "secret" ? "road" : "plaza";
      }
    }
    plan.spatialGrid = { size: N, cellMeters: 10.0, tiles, buildings, props };
    return plan.spatialGrid;
  }

  // City / Exterior Mode: Paint a coherent Main Street + Cross-Street + 3x3 Central Town Plaza
  for (let i = 1; i < N - 1; i++) {
    tiles[`${i},${mid}`] = "road";
    tiles[`${mid},${i}`] = "road";
  }
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      tiles[`${mid + dx},${mid + dy}`] = "plaza";
    }
  }
  for (const [tc, tr] of [[0, 0], [1, 0], [0, 1], [N - 1, 0], [N - 2, 0], [N - 1, 1], [0, N - 1], [N - 1, N - 1]]) {
    tiles[`${tc},${tr}`] = "trees";
  }

  const slotDefs = [
    [mid - 2, Math.max(1, mid - 2), "S"],
    [Math.min(N - 2, mid + 2), Math.max(1, mid - 2), "S"],
    [Math.min(N - 2, mid + 2), Math.min(N - 2, mid + 2), "N"],
    [mid - 2, Math.min(N - 2, mid + 2), "N"],
    [Math.max(1, mid - 3), mid - 1, "S"],
    [Math.min(N - 2, mid + 3), mid + 1, "N"],
    [mid - 1, Math.max(1, mid - 3), "S"],
    [mid + 1, Math.min(N - 2, mid + 3), "N"],
  ];
  const bldgRooms = rooms.length > 1 ? rooms.slice(1) : rooms;
  bldgRooms.forEach((r, idx) => {
    const slot = slotDefs[idx % slotDefs.length];
    const col = Math.max(1, Math.min(N - 2, slot[0]));
    const row = Math.max(1, Math.min(N - 2, slot[1]));
    buildings.push({
      id: `bldg_${idx + 1}`,
      roomId: r.id,
      name: r.name || `Building ${idx + 1}`,
      archetype: r.archetype || "house",
      col,
      row,
      facing: slot[2],
    });
    delete tiles[`${col},${row}`];
  });

  props.push(
    { col: mid, row: mid, propId: "fountain" },
    { col: Math.max(1, mid - 1), row: mid, propId: "stall" },
    { col: Math.min(N - 2, mid + 1), row: mid, propId: "brazier" }
  );

  plan.spatialGrid = { size: N, cellMeters: 10.0, tiles, buildings, props };
  return plan.spatialGrid;
}

function cellToNwnWorld(col, row, size, cellMeters = 10.0) {
  const half = (size - 1) / 2.0;
  // Centered on level exterior terrain (120, 120); N = +Y in NWN2, S = -Y
  const wx = Math.round((120.0 + (col - half) * cellMeters) * 10) / 10;
  const wy = Math.round((120.0 - (row - half) * cellMeters) * 10) / 10;
  return { x: wx, y: wy };
}

function evaluateGridSpatialQc(grid) {
  if (!grid) return { collisions: 0, blockedIds: new Set(), issues: [] };
  const occupied = new Map();
  for (const b of grid.buildings || []) occupied.set(`${b.col},${b.row}`, b);
  const blockedIds = new Set();
  const issues = [];
  for (const b of grid.buildings || []) {
    const [dx, dy] = GRID_FACING_DELTA[b.facing || "S"] || [0, 1];
    const dc = b.col + dx;
    const dr = b.row + dy;
    let reason = "";
    if (dc < 0 || dr < 0 || dc >= grid.size || dr >= grid.size) {
      reason = `Door (${b.facing || "S"}) faces off map edge`;
    } else {
      const key = `${dc},${dr}`;
      const blocker = occupied.get(key);
      if (blocker) {
        reason = `Door (${b.facing || "S"}) blocked by "${blocker.name}" at (${dc + 1},${dr + 1})`;
      } else if (grid.tiles?.[key] === "water") {
        reason = `Door (${b.facing || "S"}) opens into Water at (${dc + 1},${dr + 1})`;
      } else if (grid.tiles?.[key] === "trees") {
        reason = `Door (${b.facing || "S"}) opens into Foliage at (${dc + 1},${dr + 1})`;
      }
    }
    if (reason) {
      blockedIds.add(b.id);
      issues.push({
        id: b.id,
        roomId: b.roomId,
        name: b.name || "Chamber",
        col: b.col,
        row: b.row,
        facing: b.facing || "S",
        reason,
      });
    }
  }
  return { collisions: blockedIds.size, blockedIds, issues };
}

function autoFixSpatialCollisions() {
  if (!procState.plan) return;
  const grid = ensureSpatialGrid(procState.plan);
  if (!grid) return;
  const N = grid.size || 12;
  const occupied = new Set((grid.buildings || []).map((b) => `${b.col},${b.row}`));
  let fixed = 0;

  for (const b of grid.buildings || []) {
    const [dx, dy] = GRID_FACING_DELTA[b.facing || "S"] || [0, 1];
    const dc = b.col + dx, dr = b.row + dy;
    const key = `${dc},${dr}`;
    const isBad =
      dc < 0 || dr < 0 || dc >= N || dr >= N ||
      occupied.has(key) || grid.tiles?.[key] === "water" || grid.tiles?.[key] === "trees";
    if (!isBad) continue;

    // Try rotating doorway to any clear open neighbor cell first
    let resolved = false;
    for (const f of GRID_FACING_ORDER) {
      const [fx, fy] = GRID_FACING_DELTA[f];
      const nc = b.col + fx, nr = b.row + fy;
      const nkey = `${nc},${nr}`;
      if (nc >= 0 && nr >= 0 && nc < N && nr < N && !occupied.has(nkey) && grid.tiles?.[nkey] !== "water" && grid.tiles?.[nkey] !== "trees") {
        b.facing = f;
        resolved = true;
        fixed++;
        break;
      }
    }
    // If blocked only by painted water/trees, clear the doorway landing tile
    if (!resolved) {
      for (const f of GRID_FACING_ORDER) {
        const [fx, fy] = GRID_FACING_DELTA[f];
        const nc = b.col + fx, nr = b.row + fy;
        const nkey = `${nc},${nr}`;
        if (nc >= 0 && nr >= 0 && nc < N && nr < N && !occupied.has(nkey)) {
          delete grid.tiles[nkey];
          b.facing = f;
          resolved = true;
          fixed++;
          break;
        }
      }
    }
    // Last resort: nudge chamber to nearest clear cell with an open doorway
    if (!resolved) {
      for (let rad = 1; rad < N && !resolved; rad++) {
        for (let rOff = -rad; rOff <= rad && !resolved; rOff++) {
          for (let cOff = -rad; cOff <= rad && !resolved; cOff++) {
            const tc = b.col + cOff, tr = b.row + rOff;
            if (tc < 1 || tr < 1 || tc >= N - 1 || tr >= N - 1) continue;
            if (occupied.has(`${tc},${tr}`)) continue;
            occupied.delete(`${b.col},${b.row}`);
            b.col = tc;
            b.row = tr;
            occupied.add(`${tc},${tr}`);
            for (const f of GRID_FACING_ORDER) {
              const [fx, fy] = GRID_FACING_DELTA[f];
              const nkey = `${tc + fx},${tr + fy}`;
              if (!occupied.has(nkey)) {
                delete grid.tiles[nkey];
                b.facing = f;
                break;
              }
            }
            resolved = true;
            fixed++;
          }
        }
      }
    }
  }
  syncPlanJsonView();
  drawProcMap();
  showToast(fixed > 0 ? `✨ Auto-fixed ${fixed} doorway collision${fixed === 1 ? "" : "s"}!` : "✓ All doorways are already clear!");
}

function getGridMetrics(w, h, size) {
  const padL = 28, padT = 22, padR = 14, padB = 14;
  const avail = Math.min(w - padL - padR, h - padT - padB);
  const cell = Math.max(10, Math.floor(avail / size));
  const boardPx = cell * size;
  const ox = Math.floor((w - boardPx) / 2) + 6;
  const oy = Math.floor((h - boardPx) / 2) + 4;
  return { ox, oy, cell, boardPx };
}

function getRealFloorplanMetrics(w, h, fp) {
  const tiles = fp.floorTiles || [];
  const xs = tiles.map(t => t[0]), ys = tiles.map(t => t[1]);
  const left = xs.length ? Math.min(...xs) : 0;
  const bottom = ys.length ? Math.min(...ys) : 0;
  const fw = xs.length ? Math.max(...xs) - left + 1 : Number(fp.width || 16);
  const fh = ys.length ? Math.max(...ys) - bottom + 1 : Number(fp.height || 16);
  const pad = h < 200 ? 6 : 42;
  const scale = Math.min((w - pad * 2) / fw, (h - pad * 2) / fh);
  const bw = fw * scale;
  const bh = fh * scale;
  const ox = Math.floor((w - bw) / 2 - left * scale);
  const oy = Math.floor((h - bh) / 2 + bottom * scale);
  return { ox, oy, scale, bw, bh, fw, fh,
    tileSize: Number(fp.tileSize || 9.0),
    originX: Number(fp.originX || 0.0),
    originY: Number(fp.originY || 0.0),
  };
}

function worldToFloorplanPx(wx, wy, m) {
  // NWN2 world: +X = East (right), +Y = North (up -> inverted canvas Y)
  // Exterior NWN2 areas start playable terrain at (originX=80m, originY=80m)
  const gx = (wx - (m.originX || 0)) / m.tileSize;
  const gy = (wy - (m.originY || 0)) / m.tileSize;
  return {
    x: m.ox + gx * m.scale,
    y: m.oy + (m.fh - gy) * m.scale,
  };
}

function drawRealNwn2Floorplan(ctx, w, h, fp, opts = {}) {
  const m = getRealFloorplanMetrics(w, h, fp);
  const showLabels = opts.labels !== false;
  const planRef = opts.plan || procState.plan;
  const selId = opts.selectedRoomId !== undefined ? opts.selectedRoomId : procState.selectedRoomId;
  const revealPct = opts.revealPct !== undefined ? opts.revealPct : 1;

  // Radial vignette backdrop (#172e36 -> #081015)
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bgGrad.addColorStop(0, "#172e36");
  bgGrad.addColorStop(1, "#081015");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle 7% gold cartographer grid
  if (showLabels) {
    ctx.strokeStyle = "rgba(217, 174, 95, 0.06)";
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 32) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
    for (let gy = 0; gy < h; gy += 32) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }
    ctx.fillStyle = "rgba(242, 207, 132, 0.78)";
    ctx.font = "700 12px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("N", w / 2, 18);
  }

  // Fast floor set for crisp outer wall border detection
  const floorSet = new Set();
  for (const [c, r] of fp.floorTiles || []) floorSet.add(`${c},${r}`);

  const biome = String(fp.biome || "dungeon").toLowerCase();
  const tileGrad = ctx.createLinearGradient(m.ox, m.oy, m.ox, m.oy + m.bh);
  if (biome === "outdoor") {
    tileGrad.addColorStop(0, "#233c29");
    tileGrad.addColorStop(1, "#182b1e");
  } else if (biome === "city") {
    tileGrad.addColorStop(0, "#433b33");
    tileGrad.addColorStop(1, "#2f2924");
  } else {
    tileGrad.addColorStop(0, "#3c5258");
    tileGrad.addColorStop(1, "#203038");
  }
  const tileGrid = biome === "outdoor" ? "rgba(74, 222, 128, 0.14)" : "rgba(217, 174, 95, 0.10)";

  // Dark carved wall halo behind floor footprint
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
  ctx.shadowBlur = 14;
  ctx.fillStyle = tileGrad;
  for (const [c, r] of fp.floorTiles || []) {
    const px = m.ox + c * m.scale;
    const py = m.oy + (m.fh - 1 - r) * m.scale;
    ctx.fillRect(px, py, m.scale + 0.6, m.scale + 0.6);
  }
  ctx.restore();

  for (const [c, r] of fp.floorTiles || []) {
    const px = m.ox + c * m.scale;
    const py = m.oy + (m.fh - 1 - r) * m.scale;
    ctx.strokeStyle = tileGrid;
    ctx.lineWidth = 0.75;
    ctx.strokeRect(px, py, m.scale, m.scale);

    // Crisp gilded stone walls on edges bordering void
    ctx.strokeStyle = "#c9a255";
    ctx.lineWidth = 2;
    if (!floorSet.has(`${c},${r + 1}`)) { ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + m.scale, py); ctx.stroke(); }
    if (!floorSet.has(`${c},${r - 1}`)) { ctx.beginPath(); ctx.moveTo(px, py + m.scale); ctx.lineTo(px + m.scale, py + m.scale); ctx.stroke(); }
    if (!floorSet.has(`${c - 1},${r}`)) { ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py + m.scale); ctx.stroke(); }
    if (!floorSet.has(`${c + 1},${r}`)) { ctx.beginPath(); ctx.moveTo(px + m.scale, py); ctx.lineTo(px + m.scale, py + m.scale); ctx.stroke(); }
  }

  // Torchlight pools from real per-room room.lighting.color using 'screen' compositing (Phase 3.3)
  const rooms = planRef?.rooms || [];
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  rooms.forEach((rm, idx) => {
    if (!Array.isArray(rm.worldPos) || rm.worldPos.length !== 2) return;
    if (revealPct < 1 && idx / Math.max(1, rooms.length) > revealPct) return;
    const rp = worldToFloorplanPx(rm.worldPos[0], rm.worldPos[1], m);
    const lcol = rm.lighting?.color || "#ffd8a8";
    const rad = Math.max(28, m.scale * 2.6);
    const tg = ctx.createRadialGradient(rp.x, rp.y, 2, rp.x, rp.y, rad);
    tg.addColorStop(0, _hexToRgba(lcol, 0.38));
    tg.addColorStop(0.55, _hexToRgba(lcol, 0.14));
    tg.addColorStop(1, _hexToRgba(lcol, 0));
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  // Exterior roads/trails & structures
  if (Array.isArray(fp.trailPoints) && fp.trailPoints.length > 1) {
    ctx.strokeStyle = biome === "city" ? "rgba(217, 174, 95, 0.28)" : "rgba(180, 148, 98, 0.36)";
    ctx.lineWidth = biome === "city" ? 4 : 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    fp.trailPoints.forEach(([tx, ty], i) => {
      const tp = worldToFloorplanPx(tx, ty, m);
      if (i === 0) ctx.moveTo(tp.x, tp.y);
      else ctx.lineTo(tp.x, tp.y);
    });
    ctx.stroke();
  }
  if (Array.isArray(fp.structures) && fp.structures.length) {
    ctx.fillStyle = biome === "city" ? "rgba(217, 174, 95, 0.34)" : "rgba(134, 239, 172, 0.3)";
    for (const [sx, sy] of fp.structures) {
      const sp = worldToFloorplanPx(sx, sy, m);
      ctx.fillRect(sp.x - 2.5, sp.y - 2.5, 5, 5);
    }
  }

  // Interior doors
  for (const [dx, dy] of fp.doors || []) {
    const dp = worldToFloorplanPx(dx, dy, m);
    ctx.fillStyle = "#f2cf84";
    ctx.fillRect(dp.x - 3, dp.y - 3, 6, 6);
  }

  // Dashed green 22m safe spawn ring (Phase 3.6)
  if (Array.isArray(fp.entrySpot) && fp.entrySpot.length === 2) {
    const ep = worldToFloorplanPx(fp.entrySpot[0], fp.entrySpot[1], m);
    const safeRadPx = (Number(fp.safeRadiusMeters || 22.0) / m.tileSize) * m.scale;
    ctx.fillStyle = "rgba(74, 222, 128, 0.10)";
    ctx.beginPath();
    ctx.arc(ep.x, ep.y, safeRadPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(74, 222, 128, 0.68)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(ep.x, ep.y, safeRadPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // An area template already has fixed geometry. Story links are drawn in Route only.
  const posById = {};
  rooms.forEach((rm) => {
    if (Array.isArray(rm.worldPos) && rm.worldPos.length === 2) {
      posById[rm.id] = worldToFloorplanPx(rm.worldPos[0], rm.worldPos[1], m);
    }
  });
  // Chamber plates + glyphs + full >=12px collision-avoided labels (Phase 3.4 & 3.5)
  const placedLabelBoxes = [];
  const pulse = _pfPrefersReducedMotion() ? 0.55 : (0.35 + 0.25 * Math.sin(Date.now() / 380));
  rooms.forEach((rm, idx) => {
    const rp = posById[rm.id];
    if (!rp) return;
    if (revealPct < 1 && idx / Math.max(1, rooms.length) > revealPct) return;
    const isSel = selId === rm.id;
    const isBoss = rm.archetype === "boss_chamber" || rm.isMiniBoss;
    const isEntry = idx === 0 || rm.archetype === "entrance";
    const isVault = rm.archetype === "treasure_vault";
    const plateSize = showLabels ? (isSel ? 28 : isBoss ? 26 : 22) : 12;
    const half = plateSize / 2;

    if (isSel && showLabels) {
      ctx.save();
      ctx.strokeStyle = `rgba(242, 207, 132, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(rp.x - half - 5, rp.y - half - 5, plateSize + 10, plateSize + 10, 9);
      else ctx.rect(rp.x - half - 5, rp.y - half - 5, plateSize + 10, plateSize + 10);
      ctx.stroke();
      ctx.restore();
    }

    const plateFill = isEntry ? "#1c4a31" : isBoss ? "#5c1b28" : isVault ? "#4d3b18" : "#15262f";
    const plateBorder = isSel ? "#f7dc94" : isEntry ? "#4ade80" : isBoss ? "#f43f5e" : isVault ? "#f2cf84" : "#c9a255";
    ctx.fillStyle = plateFill;
    ctx.strokeStyle = plateBorder;
    ctx.lineWidth = isSel ? 2.2 : 1.5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rp.x - half, rp.y - half, plateSize, plateSize, 6);
    else ctx.rect(rp.x - half, rp.y - half, plateSize, plateSize);
    ctx.fill();
    ctx.stroke();

    if (showLabels) {
      _drawChamberGlyph(ctx, rm.archetype, rp.x, rp.y, plateSize * 0.34, isSel ? "#fff8e7" : plateBorder);
      // Top-right numbered room order badge
      const bx = rp.x + half - 1;
      const by = rp.y - half + 1;
      ctx.fillStyle = isBoss ? "#e11d48" : isEntry ? "#16a34a" : "#c9a255";
      ctx.beginPath();
      ctx.arc(bx, by, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isBoss || isEntry ? "#ffffff" : "#141019";
      ctx.font = "700 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(idx + 1), bx, by + 0.5);
      ctx.textBaseline = "alphabetic";

      // Full >=12px chamber label (strip "<Theme> - " prefix) with collision flip
      const cleanLbl = _cleanMapChamberLabel(rm.name, planRef?.theme);
      ctx.font = isSel ? "700 12px Segoe UI, sans-serif" : "600 12px Segoe UI, sans-serif";
      const tw = ctx.measureText(cleanLbl).width;
      const pillW = tw + 14;
      const pillH = 20;
      let lx = Math.max(pillW / 2 + 6, Math.min(w - pillW / 2 - 6, rp.x));
      let ly = rp.y + half + 6;
      const overlaps = (x1, y1, w1, h1) =>
        placedLabelBoxes.some((b) => !(x1 + w1 < b.x || x1 > b.x + b.w || y1 + h1 < b.y || y1 > b.y + b.h));
      const choices = [ly, rp.y - half - pillH - 8];
      const fit = choices.find(y => y >= 12 && y + pillH < h - 14 &&
        !overlaps(lx - pillW / 2, y, pillW, pillH) &&
        !Object.values(posById).some(q => q !== rp && Math.abs(q.x-lx) < pillW/2 + 18 && Math.abs(q.y-y-pillH/2) < 29));
      if (fit === undefined && !isSel) return;
      ly = fit ?? (ly + pillH < h ? ly : choices[1]);
      placedLabelBoxes.push({ x: lx - pillW / 2, y: ly, w: pillW, h: pillH });

      ctx.fillStyle = isSel ? "rgba(32, 26, 42, 0.96)" : "rgba(13, 12, 18, 0.88)";
      ctx.strokeStyle = isSel ? "#f2cf84" : "rgba(217, 174, 95, 0.34)";
      ctx.lineWidth = isSel ? 1.5 : 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx - pillW / 2, ly, pillW, pillH, 5);
      else ctx.rect(lx - pillW / 2, ly, pillW, pillH);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isSel ? "#f7dc94" : "#f0e8d8";
      ctx.textAlign = "center";
      ctx.fillText(cleanLbl, lx, ly + 14);
    }
  });

  if (showLabels) {
    const qcBadge = pEl("procSpatialQcBadge");
    if (qcBadge) {
      qcBadge.textContent = fp.shellLabel || fp.shellResRef;
      qcBadge.style.borderColor = "var(--pf-safe)";
      qcBadge.style.color = "var(--pf-safe)";
    }
    if (pEl("procAutoFixQcBtn")) pEl("procAutoFixQcBtn").classList.add("hidden");
    if (pEl("procQcErrorList")) pEl("procQcErrorList").classList.add("hidden");
  }
}

function drawSpatialGrid(ctx, w, h) {
  if (procState.plan?.realFloorplan && Array.isArray(procState.plan.realFloorplan.floorTiles) && procState.plan.realFloorplan.floorTiles.length > 0) {
    drawRealNwn2Floorplan(ctx, w, h, procState.plan.realFloorplan);
    return;
  }
  const grid = ensureSpatialGrid(procState.plan);
  if (!grid) return;
  const N = grid.size || 12;
  const { ox, oy, cell, boardPx } = getGridMetrics(w, h, N);
  const qc = evaluateGridSpatialQc(grid);

  // Update QC badge + Clickable Collision Error List + Auto-Fix button
  const qcBadge = pEl("procSpatialQcBadge");
  const fixBtn = pEl("procAutoFixQcBtn");
  const errBox = pEl("procQcErrorList");
  if (qcBadge) {
    if (qc.collisions === 0) {
      qcBadge.textContent = `✓ Spatial QC: 0 Doorway Collisions (${N}×${N} = ${N * 10}m²)`;
      qcBadge.style.borderColor = "var(--emerald)";
      qcBadge.style.color = "#86efac";
    } else {
      qcBadge.textContent = `⚠ Spatial QC: ${qc.collisions} Blocked Doorway${qc.collisions === 1 ? "" : "s"} — Click an error below or Auto-Fix!`;
      qcBadge.style.borderColor = "var(--crimson-bright)";
      qcBadge.style.color = "#ffb3b8";
    }
  }
  if (fixBtn) {
    fixBtn.style.display = qc.collisions > 0 ? "inline-flex" : "none";
  }
  if (errBox) {
    if (qc.issues && qc.issues.length > 0) {
      errBox.style.display = "flex";
      errBox.innerHTML = "";
      qc.issues.forEach((iss) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "pill-btn";
        pill.style.cssText = "border-color:var(--crimson-bright); color:#ffb3b8; font-size:11px; padding:3px 9px;";
        pill.textContent = `⚠ ${iss.name} (${iss.col + 1},${iss.row + 1}): ${iss.reason} — Inspect`;
        pill.addEventListener("click", () => {
          procState.selectedRoomId = iss.roomId;
          procState.gridTool = "select";
          document.querySelectorAll("[data-grid-tool]").forEach((x) => x.classList.toggle("active", x.dataset.gridTool === "select"));
          renderSelectedRoomInspector();
          drawProcMap();
          showToast(`Selected "${iss.name}" at (${iss.col + 1}, ${iss.row + 1}) — click Auto-Fix or rotate doorway (R).`);
        });
        errBox.appendChild(pill);
      });
    } else {
      errBox.style.display = "none";
      errBox.innerHTML = "";
    }
  }

  // Board backdrop (grassland)
  ctx.fillStyle = "#18241b";
  ctx.fillRect(ox, oy, boardPx, boardPx);

  // Painted terrain tiles
  for (const [key, ttype] of Object.entries(grid.tiles || {})) {
    const [c, r] = key.split(",").map(Number);
    if (c < 0 || r < 0 || c >= N || r >= N) continue;
    ctx.fillStyle = GRID_TILE_COLORS[ttype] || "#243026";
    ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
    if (ttype === "trees" && cell >= 16) {
      ctx.fillStyle = "#4ade80";
      ctx.beginPath();
      ctx.arc(ox + c * cell + cell * 0.5, oy + r * cell + cell * 0.5, Math.max(3, cell * 0.24), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Grid lines & Quadrant axis indices
  ctx.strokeStyle = "rgba(217, 174, 95, 0.16)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= N; i++) {
    ctx.beginPath();
    ctx.moveTo(ox + i * cell, oy);
    ctx.lineTo(ox + i * cell, oy + boardPx);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ox, oy + i * cell);
    ctx.lineTo(ox + boardPx, oy + i * cell);
    ctx.stroke();
  }
  ctx.fillStyle = "#a19888";
  ctx.font = "10px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  const stepLbl = N >= 24 ? 4 : N >= 16 ? 2 : 1;
  for (let i = 0; i < N; i += stepLbl) {
    ctx.fillText(String(i + 1), ox + i * cell + cell / 2, oy - 6);
    ctx.fillText(String(i + 1), ox - 12, oy + i * cell + cell / 2 + 3);
  }

  // Courtyard Props
  const propIcons = { fountain: "⛲", stall: "🏪", brazier: "🔥", chest: "📦", statue: "🗿" };
  for (const pr of grid.props || []) {
    const px = ox + pr.col * cell + cell / 2;
    const py = oy + pr.row * cell + cell / 2;
    ctx.fillStyle = "rgba(217, 174, 95, 0.24)";
    ctx.beginPath();
    ctx.arc(px, py, Math.max(4, cell * 0.32), 0, Math.PI * 2);
    ctx.fill();
    if (cell >= 16) {
      ctx.font = `${Math.max(10, Math.floor(cell * 0.52))}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(propIcons[pr.propId] || "✦", px, py + cell * 0.18);
    }
  }

  // Stamped Buildings + Doorway Facing Arrows + Green/Red Arrival Clearance Zone
  for (const b of grid.buildings || []) {
    const bx = ox + b.col * cell;
    const by = oy + b.row * cell;
    const isBlocked = qc.blockedIds.has(b.id);
    const isSel = procState.selectedRoomId && b.roomId === procState.selectedRoomId;
    const [dx, dy] = GRID_FACING_DELTA[b.facing || "S"] || [0, 1];

    // Draw arrival clearance zone in front of doorway
    const ac = b.col + dx;
    const ar = b.row + dy;
    if (ac >= 0 && ar >= 0 && ac < N && ar < N) {
      ctx.fillStyle = isBlocked ? "rgba(230, 85, 94, 0.35)" : "rgba(74, 222, 128, 0.22)";
      ctx.fillRect(ox + ac * cell + 2, oy + ar * cell + 2, cell - 4, cell - 4);
    }

    // Building footprint
    ctx.fillStyle = GRID_BLDG_COLORS[b.archetype] || "#8f6b47";
    ctx.fillRect(bx + 2, by + 2, cell - 4, cell - 4);
    ctx.strokeStyle = isBlocked ? "#e6555e" : isSel ? "#f2cf84" : "#d9ae5f";
    ctx.lineWidth = isSel || isBlocked ? 2.5 : 1.5;
    ctx.strokeRect(bx + 2, by + 2, cell - 4, cell - 4);

    // Gold doorway marker on facing edge
    const cx = bx + cell / 2;
    const cy = by + cell / 2;
    const tx = cx + dx * (cell * 0.44);
    const ty = cy + dy * (cell * 0.44);
    ctx.fillStyle = isBlocked ? "#ffb3b8" : "#f2cf84";
    ctx.beginPath();
    ctx.arc(tx, ty, Math.max(3, cell * 0.16), 0, Math.PI * 2);
    ctx.fill();

    // Short label inside/above cell
    if (cell >= 20) {
      ctx.fillStyle = "#fff8e7";
      ctx.font = `700 ${Math.max(9, Math.min(11, Math.floor(cell * 0.32)))}px Segoe UI, sans-serif`;
      ctx.textAlign = "center";
      const shortLbl = (b.archetype || "Bldg").slice(0, 5).toUpperCase();
      ctx.fillText(shortLbl, cx, cy + 3);
    }
  }

  // Hover highlight
  if (procState.hoverCell) {
    const { col, row } = procState.hoverCell;
    if (col >= 0 && row >= 0 && col < N && row < N) {
      ctx.strokeStyle = "#f2cf84";
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + col * cell + 1, oy + row * cell + 1, cell - 2, cell - 2);
    }
  }
}

function applyGridToolAt(col, row) {
  const grid = ensureSpatialGrid(procState.plan);
  if (!grid || col < 0 || row < 0 || col >= grid.size || row >= grid.size) return;
  const key = `${col},${row}`;
  const tool = procState.gridTool;

  if (tool === "select") {
    let existing = (grid.buildings || []).find((b) => b.col === col && b.row === row);
    if (!existing) {
      // Allow forgiving 1-cell proximity click if user clicks just beside a chamber
      existing = (grid.buildings || []).find((b) => Math.abs(b.col - col) <= 1 && Math.abs(b.row - row) <= 1);
    }
    if (existing && existing.roomId) {
      procState.selectedRoomId = existing.roomId;
      renderSelectedRoomInspector();
      drawProcMap();
      if (window.ForgeAudio) window.ForgeAudio.playSfx("click");
    }
    return;
  } else if (tool === "erase") {
    delete grid.tiles[key];
    grid.props = (grid.props || []).filter((p) => !(p.col === col && p.row === row));
    const removed = (grid.buildings || []).find((b) => b.col === col && b.row === row);
    grid.buildings = (grid.buildings || []).filter((b) => !(b.col === col && b.row === row));
    if (removed && removed.roomId && procState.plan.rooms.length > 1) {
      procState.plan.rooms = procState.plan.rooms.filter((r) => r.id !== removed.roomId);
      procState.plan.edges = (procState.plan.edges || []).filter((e) => e.from !== removed.roomId && e.to !== removed.roomId);
    }
  } else if (tool.startsWith("paint_")) {
    const surf = tool.replace("paint_", "");
    grid.tiles[key] = surf;
  } else if (tool === "stamp_prop") {
    const propId = pEl("procStampPropSel")?.value || "fountain";
    grid.props = (grid.props || []).filter((p) => !(p.col === col && p.row === row));
    grid.props.push({ col, row, propId });
  } else if (tool === "stamp_building") {
    const existing = (grid.buildings || []).find((b) => b.col === col && b.row === row);
    if (existing) {
      // Clicking an existing building selects it and rotates its facing!
      existing.facing = procState.gridFacing;
      procState.selectedRoomId = existing.roomId;
      renderSelectedRoomInspector();
    } else {
      const arch = pEl("procStampBldgSel")?.value || "tavern";
      const archObj = procState.archetypes.find((a) => a.id === arch);
      const bNum = (grid.buildings?.length || 0) + 1;
      const newRid = `room_g_${Date.now().toString().slice(-4)}`;
      const bName = archObj ? archObj.name : arch;
      const wpos = cellToNwnWorld(col, row, grid.size, grid.cellMeters || 10.0);
      procState.plan.rooms.push({
        id: newRid,
        name: bName,
        archetype: arch === "gate" ? "combat_arena" : arch,
        level: 1,
        locked: false,
        x: wpos.x,
        y: wpos.y,
        description: `Placed at Quadrant (${col + 1}, ${row + 1}) facing ${procState.gridFacing}.`,
        lighting: { color: "#ffd8a8", intensity: 1.0, flicker: true },
        audio: { musicDay: 103, musicBattle: 40, ambient: 15 },
        props: ["brazier", "chest"],
        encounters: [],
        loot: [],
        npc: null,
      });
      const hubId = procState.plan.rooms[0]?.id;
      if (hubId && hubId !== newRid) {
        procState.plan.edges = procState.plan.edges || [];
        procState.plan.edges.push({ from: hubId, to: newRid, type: "corridor" });
      }
      grid.buildings.push({
        id: `bldg_${bNum}_${Date.now().toString().slice(-3)}`,
        roomId: newRid,
        name: bName,
        archetype: arch,
        col,
        row,
        facing: procState.gridFacing,
      });
      delete grid.tiles[key];
      procState.selectedRoomId = newRid;
      renderSelectedRoomInspector();
    }
  }
  syncPlanJsonView();
  drawProcMap();
}

let _aiTimerId = null;
let _aiStartTs = 0;

function setAiProgress(step, total, message, status = "working") {
  const banner = pEl("procAiProgressBanner");
  const badge = pEl("procAiStepBadge");
  const text = pEl("procAiStepText");
  const fill = pEl("procAiProgressFill");
  const elapsed = pEl("procAiElapsed");
  if (!banner) return;

  banner.classList.toggle("working", status === "working");
  banner.classList.toggle("error", status === "error");
  banner.classList.toggle("pf-compact-idle", status === "idle");
  const metricsWrap = pEl("procAiMetricsWrap");
  if (metricsWrap) {
    const useAi = Boolean(pEl("procUseAi")?.checked);
    metricsWrap.classList.toggle("pf-offline-hide", !useAi);
  }

  if (status === "working") {
    badge.textContent = `Step ${step} / ${total}`;
    badge.className = "tag-gold";
    if (!_aiTimerId) {
      _aiStartTs = Date.now();
      _aiTimerId = setInterval(() => {
        if (elapsed) elapsed.textContent = `${((Date.now() - _aiStartTs) / 1000).toFixed(1)}s`;
      }, 150);
    }
  } else {
    if (_aiTimerId) {
      clearInterval(_aiTimerId);
      _aiTimerId = null;
    }
    if (status === "done") {
      badge.textContent = `✓ Complete (${total}/${total})`;
      badge.className = "tag-safe";
    } else if (status === "error") {
      badge.textContent = "✕ AI Error";
      badge.className = "tag-gold";
    } else {
      badge.textContent = "Idle";
      badge.className = "tag-gold";
      if (elapsed) elapsed.textContent = "0.0s";
    }
  }
  if (text) text.textContent = message;
  if (fill) {
    const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((step / total) * 100))) : 0;
    fill.style.width = `${pct}%`;
  }
}

function startNewBlankModule(silent = false) {
  if (!silent && procState.plan) {
    pushProcUndo("New Blank Module");
  }
  const prevCount = procState.plan?.rooms?.length || 0;
  const N = parseInt(pEl("procGridSizeSel")?.value || "12", 10) || 12;
  procState.underlayImg = null;
  procState.connectFromId = null;
  pEl("procModuleFolder").value = "";
  pEl("procTheme").value = "";
  pEl("procFaction").value = "";
  pEl("procHooks").value = "";
  pEl("procFeedback").value = "";
  procState.plan = {
    schemaVersion: "1.0",
    generator: "blank_canvas",
    mode: procState.mode || "city",
    moduleName: "Untitled Adventure",
    moduleFolder: "",
    theme: "",
    difficulty: parseInt(pEl("procDifficulty")?.value || "5", 10) || 5,
    levels: 1,
    faction: "",
    treasure: "Standard",
    storyHooks: "",
    factions: {
      playerAllegiance: pEl("procPlayerAllegiance")?.value || "allied",
      goodFactionName: pEl("procFacGoodName")?.value || "City Watch & Allies",
      guildFactionName: pEl("procFacGuildName")?.value || "Free Guild & Mercenaries",
      evilFactionName: pEl("procFacEvilName")?.value || "Shadow Syndicate",
      goodRepToPlayer: parseInt(pEl("procFacGoodRep")?.value || "100", 10),
      guildRepToPlayer: parseInt(pEl("procFacGuildRep")?.value || "50", 10),
      evilRepToPlayer: parseInt(pEl("procFacEvilRep")?.value || "0", 10),
    },
    rooms: [
      {
        id: "room_1",
        name: "Main Square",
        archetype: "entrance",
        level: 1,
        locked: false,
        x: 200,
        y: 145,
        description: "Open starting area. Stamp chambers onto the map or forge from Stage 02.",
        lighting: { color: "#ffd8a8", intensity: 1.0, flicker: false },
        audio: { musicDay: 103, musicBattle: 40, ambient: 15 },
        props: [],
        encounters: [],
        loot: [],
        npcs: [],
        npc: null,
      },
    ],
    edges: [],
    spatialGrid: {
      size: N,
      cellMeters: 10.0,
      tiles: { "5,5": "plaza", "6,5": "plaza", "5,6": "plaza", "6,6": "plaza" },
      buildings: [{ id: "bldg_1", roomId: "room_1", archetype: "entrance", col: 5, row: 5, facing: "S" }],
      props: [],
    },
  };
  procState.selectedRoomId = "room_1";
  pEl("procAiNote").textContent = "Blank Canvas Ready";
  setAiProgress(0, 5, "Blank module ready.", "idle");
  renderSelectedRoomInspector();
  syncPlanJsonView();
  updatePfStepperSummaries();
  drawProcMap();
  if (!silent) {
    showProcMapToast(
      prevCount > 1 ? `Started blank module (cleared ${prevCount} chambers).` : "Started a fresh blank module.",
      { undoable: prevCount > 0 }
    );
  }
}

function clearSpatialGridOnly() {
  if (!procState.plan) return;
  const prevCount = procState.plan.rooms?.length || 0;
  pushProcUndo("Clear Map");
  const N = parseInt(pEl("procGridSizeSel")?.value || "12", 10) || 12;
  procState.plan.spatialGrid = { size: N, cellMeters: 10.0, tiles: {}, buildings: [], props: [] };
  delete procState.plan.realFloorplan;
  if (procState.plan.rooms && procState.plan.rooms.length > 1) {
    procState.plan.rooms = [procState.plan.rooms[0]];
    procState.plan.edges = [];
    procState.selectedRoomId = procState.plan.rooms[0].id;
  }
  renderSelectedRoomInspector();
  syncPlanJsonView();
  updatePfStepperSummaries();
  drawProcMap();
  showProcMapToast(`Cleared ${prevCount} chamber${prevCount === 1 ? "" : "s"}.`, { undoable: true });
}

async function refreshAiConsole() {
  try {
    const data = await apiGet("/api/procedural/logs");
    const logs = (data.logs || []).concat(procState.clientErrors || []);
    const box = pEl("procAiConsole");
    if (!box) return;
    if (!logs.length) {
      box.textContent = "No AI transactions recorded yet. Click Connect AI in the bottom bar or forge a dungeon in AI Mode.";
      pEl("procLastTpsBadge").textContent = "— tok/s";
      if (pEl("procAiBannerTps")) pEl("procAiBannerTps").textContent = "— tok/s";
      return;
    }
    const latestOk = logs.find((l) => l.status === "OK" && l.tokensPerSec > 0);
    const tpsText = latestOk ? `${latestOk.tokensPerSec} tok/s (${latestOk.durationSec}s)` : "— tok/s";
    pEl("procLastTpsBadge").textContent = tpsText;
    if (pEl("procAiBannerTps")) pEl("procAiBannerTps").textContent = tpsText;

    const lines = logs.map((l) => {
      const head = `[${l.timestamp}] [${l.status}] ${l.action} | ${l.model || "auto"} @ ${l.endpoint} | ${l.durationSec}s | in:${l.promptTokens} out:${l.completionTokens} | ${l.tokensPerSec} tok/s`;
      const body = l.error ? `   ERROR: ${l.error}` : l.detail ? `   OUT: ${l.detail}` : "";
      return body ? `${head}\n${body}` : head;
    });
    box.textContent = lines.join("\n\n");
  } catch (err) {
    console.error("refreshAiConsole error:", err);
  }
}
window.refreshAiConsole = refreshAiConsole;

function logClientAiError(action, err) {
  const now = new Date().toTimeString().slice(0, 8);
  procState.clientErrors.unshift({
    timestamp: now,
    status: "CLIENT_ERROR",
    action,
    endpoint: pEl("procLmUrl")?.value || "",
    model: pEl("procLmModel")?.value || "",
    durationSec: 0,
    promptTokens: 0,
    completionTokens: 0,
    tokensPerSec: 0,
    error: String(err?.message || err),
    detail: "Browser fetch failed (check if local server or LM Studio timed out/restarted).",
  });
  refreshAiConsole();
}

function pEl(id) {
  return document.getElementById(id);
}

async function initProceduralStudio() {
  if (procState.loaded) {
    drawProcMap();
    return;
  }
  try {
    const meta = await apiGet("/api/procedural/meta");
    procState.loaded = true;
    procState.archetypes = meta.archetypes || [];
    procState.placeables = meta.placeables || [];
    procState.spawnRules = meta.spawnRules || [];
    procState.behaviors = meta.behaviors || [];
    procState.factions = meta.factions || [];

    pEl("procSystemPrompt").value = meta.defaultSystemPrompt || "";
    const fillSel = (sel, items, valKey = "id", lblKey = "name") => {
      sel.innerHTML = "";
      for (const it of items) {
        const o = document.createElement("option");
        o.value = it[valKey];
        o.textContent = it[lblKey];
        sel.appendChild(o);
      }
    };

    fillSel(pEl("procSingleArch"), procState.archetypes);
    fillSel(pEl("procEditArch"), procState.archetypes);
    fillSel(pEl("procAddPlaceableSel"), procState.placeables);
    fillSel(pEl("procEncFaction"), procState.factions);
    fillSel(pEl("procEncBehavior"), procState.behaviors);
    fillSel(pEl("procEncSpawnRule"), procState.spawnRules);
    pEl("procSingleArch").value = "tavern";

    // Start on a clean blank workspace (no unwanted Dwarf Ruins detritus on open!)
    startNewBlankModule(true);
    await loadProceduralModulesList();
    await loadVoiceMicrophones();
  } catch (err) {
    showToast(`Procedural Studio error: ${err.message}`, true);
  }
}

let _aiConnected = false;

function updateAiCapabilityNotice() {
  const box = pEl("procAiCapabilityNotice");
  const useAi = Boolean(pEl("procUseAi")?.checked);
  const model = pEl("procLmModel")?.value || "loaded model";

  // Sync compact telemetry pills across Header, Home Launcher, and Procedural Studio
  const dot = pEl("headerAiDot");
  const homeAi = pEl("homeAiStatusVal");
  const studioAi = pEl("procStudioAiSummary");
  const rollHint = pEl("rollHint");
  if (_aiConnected && useAi) {
    if (dot) { dot.className = "status-dot online"; dot.title = `LM Studio Online (${model})`; }
    if (homeAi) { homeAi.textContent = `Online (${model})`; homeAi.className = "tel-val ok"; }
    if (studioAi) { studioAi.textContent = `AI: Online (${model})`; studioAi.className = "tag-safe"; }
    if (rollHint) { rollHint.textContent = "Quick roll · Level 8 · 8 chambers · 20 foes · Instant deterministic (AI ready in Studio)"; }
  } else if (!useAi) {
    if (dot) { dot.className = "status-dot offline"; dot.title = "Offline Deterministic Mode"; }
    if (homeAi) { homeAi.textContent = "Offline Mode"; homeAi.className = "tel-val"; }
    if (studioAi) { studioAi.textContent = "AI: Offline Deterministic"; studioAi.className = "tag-gold"; }
    if (rollHint) { rollHint.textContent = "Quick roll · Level 8 · 8 chambers · 20 foes · Offline deterministic"; }
  } else {
    if (dot) { dot.className = "status-dot offline"; dot.title = "LM Studio Not Connected"; }
    if (homeAi) { homeAi.textContent = "Not Connected"; homeAi.className = "tel-val warn"; }
    if (studioAi) { studioAi.textContent = "AI: Not Connected"; studioAi.className = "tag-warn"; }
    if (rollHint) { rollHint.textContent = "Quick roll · Level 8 · 8 chambers · 20 foes · Offline deterministic"; }
  }

  // Sync always-visible Bottom AI / Non-AI Quick Bar under LCARS stages
  const bottomBar = pEl("procBottomAiBar");
  const bottomDesc = pEl("procBottomAiDesc");
  const aiBtn = pEl("procModeAiBtn");
  const offBtn = pEl("procModeOfflineBtn");
  const metricsWrap = pEl("procAiMetricsWrap");
  if (metricsWrap) metricsWrap.classList.toggle("pf-offline-hide", !useAi);
  if (bottomBar) bottomBar.classList.toggle("offline-mode", !useAi);
  if (aiBtn) aiBtn.classList.toggle("active", useAi);
  if (offBtn) offBtn.classList.toggle("active", !useAi);
  if (bottomDesc) {
    if (_aiConnected && useAi) {
      bottomDesc.innerHTML = `<strong>✓ AI Connected (${escapeHtml(model)}):</strong> AI Story Writing, Story-to-Factions, Room Cast &amp; Dialogue are ready.`;
    } else if (!useAi) {
      bottomDesc.innerHTML = `<strong>⚙ Offline Mode (No AI):</strong> Deterministic Progressive Dungeons, 2D Map Painter, Real Interiors, Vendors &amp; Factions work 100% offline.`;
    } else {
      bottomDesc.innerHTML = `<strong>⚡ AI Mode (Not Connected):</strong> Click <strong>Connect AI</strong> to reach LM Studio, or switch to <strong>Offline (No AI)</strong> for instant deterministic dungeons.`;
    }
  }

  if (!box) return;
  if (_aiConnected && useAi) {
    box.classList.add("connected");
    box.innerHTML = `<span><strong>✓ AI Connected (${escapeHtml(model)}):</strong> Full AI Story Writing, Story-to-Factions Parsing, AI Room Cast Prompting, and AI Dialogue Generation are active.</span>`;
  } else if (!useAi) {
    box.classList.remove("connected");
    box.innerHTML = `<span><strong>⚙ Offline Deterministic Mode (No AI):</strong> Character Forge, Item Crafter, Creature Tuner, 2D Dungeon Map Painter, Progressive Dungeon Generator, Real Indoor Shells, Vendors &amp; Factions all work 100% offline. Enable <strong>AI Generation</strong> + connect <strong>LM Studio</strong> (or any OpenAI-compatible API + Key) to unlock custom AI Story Writing &amp; Dialogue.</span>`;
  } else {
    box.classList.remove("connected");
    box.innerHTML = `<span><strong>⚡ AI Backend Not Connected Yet:</strong> Custom AI Story Writing, AI Cast Prompting &amp; AI Dialogue require a running <strong>LM Studio</strong> server (local/LAN open-weights LLM) or an <strong>OpenAI-compatible API URL + Key</strong>. Click <strong>Test &amp; Models</strong> to connect — or uncheck <strong>Enable AI Generation</strong> for 100% offline Deterministic Dungeon Generation.</span>`;
  }
}

function updateMicSummaryDisplays() {
  const sel = pEl("procMicDeviceSel");
  const name = sel?.selectedOptions?.[0]?.textContent || "Default Mic";
  const shortName = name.length > 26 ? `${name.slice(0, 24)}…` : name;
  const homeMic = pEl("homeMicStatusVal");
  const studioMic = pEl("procStudioMicSummary");
  if (homeMic) homeMic.textContent = shortName;
  if (studioMic) studioMic.textContent = `🎙 Mic: ${shortName}`;
}

let _activeMicBtn = null;
let _voicePollTimer = null;
let _voiceTargetEl = null;
let _voiceBaseText = "";
let _voiceLastPartial = "";

async function loadVoiceMicrophones() {
  const sel = pEl("procMicDeviceSel");
  if (!sel) return;
  try {
    const res = await apiGet("/api/voice/devices");
    if (!res.ok || !Array.isArray(res.devices)) return;
    const saved = localStorage.getItem("dmForgeMicDeviceId");
    sel.innerHTML = "";
    for (const d of res.devices) {
      const opt = document.createElement("option");
      opt.value = String(d.id);
      opt.textContent = d.name;
      sel.appendChild(opt);
    }
    if (saved !== null && [...sel.options].some((o) => o.value === saved)) {
      sel.value = saved;
    }
    updateMicSummaryDisplays();
  } catch (_) {}
}
window.loadVoiceMicrophones = loadVoiceMicrophones;

async function stopVoiceDictation() {
  if (_voicePollTimer) {
    clearInterval(_voicePollTimer);
    _voicePollTimer = null;
  }
  const btn = _activeMicBtn;
  const targetEl = _voiceTargetEl;
  const baseText = _voiceBaseText;
  const lastPartial = _voiceLastPartial;
  _activeMicBtn = null;
  _voiceTargetEl = null;
  _voiceLastPartial = "";

  if (btn) {
    btn.classList.remove("listening");
    btn.textContent = btn.dataset.origLabel || "🎙 Talk";
  }

  try {
    const res = await apiPost("/api/voice/stop", {});
    if (targetEl) {
      const spoken = (res.finalText || lastPartial || "").trim();
      const combined = [baseText, spoken].filter(Boolean).join(" ").trim();
      if (combined) {
        targetEl.value = combined;
        targetEl.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  } catch (_) {}
}

async function toggleVoiceDictation(btn) {
  if (_activeMicBtn === btn) {
    await stopVoiceDictation();
    showToast("🎙 Voice dictation stopped.");
    return;
  }
  if (_activeMicBtn) {
    await stopVoiceDictation();
  }

  const targetEl = pEl(btn.dataset.micTarget);
  if (!targetEl) return;

  const micSel = pEl("procMicDeviceSel");
  const deviceId = micSel ? parseInt(micSel.value, 10) : -1;
  const micName = micSel?.selectedOptions?.[0]?.textContent || "Windows Default Microphone";

  btn.dataset.origLabel = btn.dataset.origLabel || btn.textContent;
  btn.classList.add("listening");
  btn.textContent = "● Starting mic...";
  _activeMicBtn = btn;
  _voiceTargetEl = targetEl;
  _voiceBaseText = targetEl.value.trim();
  _voiceLastPartial = "";

  try {
    const startRes = await apiPost("/api/voice/start", { deviceId: Number.isNaN(deviceId) ? -1 : deviceId });
    if (!startRes.ok) {
      await stopVoiceDictation();
      showToast(`Microphone error: ${startRes.error || "Could not start Windows Speech Recognition."}`, true);
      return;
    }
    btn.textContent = "● Listening...";
    showToast(`🎙 Listening offline on "${micName}" — speak now, then click again to stop!`);

    _voicePollTimer = setInterval(async () => {
      if (_activeMicBtn !== btn) return;
      try {
        const st = await apiGet("/api/voice/poll");
        if (!st.ok && st.error) {
          showToast(`Microphone error: ${st.error}`, true);
          await stopVoiceDictation();
          return;
        }
        const finalTxt = (st.finalText || "").trim();
        const partialTxt = (st.partialText || "").trim();
        if (partialTxt) _voiceLastPartial = partialTxt;

        const combined = [_voiceBaseText, finalTxt, partialTxt].filter(Boolean).join(" ").trim();
        if (combined && _voiceTargetEl) {
          _voiceTargetEl.value = combined;
          _voiceTargetEl.dispatchEvent(new Event("input", { bubbles: true }));
        }

        const lvl = Number(st.level || 0);
        const bars = lvl > 35 ? "▂▄▆" : lvl > 15 ? "▂▄" : lvl > 3 ? "▂" : "";
        btn.textContent = bars ? `● Listening ${bars}` : "● Listening...";

        if (!st.active) {
          await stopVoiceDictation();
        }
      } catch (_) {}
    }, 220);
  } catch (err) {
    await stopVoiceDictation();
    showToast(`Could not start microphone: ${err.message}`, true);
  }
}

async function testLmStudioConnection(opts = {}) {
  const silent = Boolean(opts && opts.silent);
  const url = (opts && opts.overrideUrl ? opts.overrideUrl : pEl("procLmUrl").value).trim();
  const apiKey = pEl("procLmKey").value.trim() || "lm-studio";
  const badge = pEl("procLmStatus");
  if (badge && !silent) {
    badge.textContent = "Testing...";
    badge.className = "tag-gold";
  }
  try {
    const res = await apiGet(`/api/procedural/test-lm?url=${encodeURIComponent(url)}&apiKey=${encodeURIComponent(apiKey)}`);
    if (res.ok) {
      _aiConnected = true;
      if (pEl("procLmUrl") && url) pEl("procLmUrl").value = url;
      try { localStorage.setItem("dmForgeLmUrl", url); } catch (_) {}
      if (badge) {
        badge.textContent = `Online (${res.models.length} models)`;
        badge.className = "tag-safe";
      }
      const mSel = pEl("procLmModel");
      const prevModel = mSel?.value || "";
      const recModel = res.recommendedModel || res.models[0] || "";
      const ordered = [];
      if (recModel && res.models.includes(recModel)) ordered.push(recModel);
      for (const m of res.models) {
        if (!ordered.includes(m)) ordered.push(m);
      }
      if (mSel) {
        mSel.innerHTML = "";
        for (const m of ordered) {
          const o = document.createElement("option");
          o.value = m;
          o.textContent = m === recModel ? `★ ${m} (Recommended)` : m;
          mSel.appendChild(o);
        }
        // Auto-select the recommended model unless user already chose another valid loaded model
        if (prevModel && ordered.includes(prevModel)) {
          mSel.value = prevModel;
        } else if (recModel) {
          mSel.value = recModel;
        }
      }
      updateAiCapabilityNotice();
      if (!silent) {
        showToast(`Connected to LM Studio! Selected best model: ${mSel?.value || recModel}`);
      }
      return true;
    } else {
      _aiConnected = false;
      if (badge) {
        badge.textContent = "Offline (Fallback Ready)";
        badge.className = "tag-warn";
      }
      updateAiCapabilityNotice();
      if (!silent) {
        showToast(`LM Studio unreachable: ${res.error}. Deterministic fallback active.`, true);
      }
      return false;
    }
  } catch (err) {
    _aiConnected = false;
    if (badge) {
      badge.textContent = "Offline (Fallback Ready)";
      badge.className = "tag-warn";
    }
    updateAiCapabilityNotice();
    if (!silent) {
      logClientAiError("Test Connection", err);
      showToast(err.message, true);
    }
    return false;
  } finally {
    refreshAiConsole();
  }
}

async function autoConnectLmStudioOnStartup() {
  const savedUrl = (() => {
    try { return localStorage.getItem("dmForgeLmUrl") || ""; } catch (_) { return ""; }
  })();
  const urlEl = pEl("procLmUrl");
  if (savedUrl && urlEl) urlEl.value = savedUrl;
  const primary = (urlEl?.value || "http://192.168.4.152:1234/v1").trim();
  const fallbacks = [primary, "http://192.168.4.152:1234/v1", "http://127.0.0.1:1234/v1"];
  const tried = new Set();
  for (const candidate of fallbacks) {
    if (!candidate || tried.has(candidate)) continue;
    tried.add(candidate);
    const ok = await testLmStudioConnection({ silent: true, overrideUrl: candidate });
    if (ok) return;
  }
}

function collectProcParams() {
  return {
    mode: procState.mode,
    theme: pEl("procTheme").value.trim() || "Ruined Dwarven Fortress",
    roomCount: parseInt(pEl("procRoomCount").value, 10) || 7,
    levels: parseInt(pEl("procLevels").value, 10) || 1,
    difficulty: parseInt(pEl("procDifficulty").value, 10) || 5,
    faction: pEl("procFaction").value.trim() || "Ironfang Raiders",
    treasure: pEl("procTreasure").value || "Standard",
    storyHooks: pEl("procHooks").value.trim(),
    seed: pEl("procSeed").value.trim(),
    archetype: pEl("procSingleArch").value || "tavern",
  };
}

function collectAiConfig(forceAi) {
  const stopRaw = pEl("procStopSeq").value.trim();
  return {
    useAi: forceAi !== undefined ? forceAi : pEl("procUseAi").checked,
    baseUrl: pEl("procLmUrl").value.trim() || "http://192.168.4.152:1234/v1",
    model: pEl("procLmModel").value || "",
    apiKey: pEl("procLmKey").value.trim() || "lm-studio",
    temperature: parseFloat(pEl("procTemp").value) || 0.7,
    maxTokens: parseInt(pEl("procMaxTokens").value, 10) || 2400,
    systemPrompt: pEl("procSystemPrompt").value,
    stop: stopRaw ? stopRaw.split(",").map((s) => s.trim()) : [],
  };
}

function renderRealityBlueprintSummary(plan) {
  const box = pEl("procRealitySummary");
  if (!box || !plan) return;
  const rooms = plan.rooms || [];
  const mode = String(plan.mode || "dungeon").toLowerCase();
  const shellNames = {
    tavern: "Timber Tavern Interior",
    armory: "Watch Armory Interior",
    library: "Arcane Study Interior",
    wizard_lab: "Arcane Study Interior",
    shrine: "Sacred Temple Interior",
    rest_sanctuary: "Town House Interior",
    house: "Town House Interior",
    throne_room: "Castle Keep Hall",
    boss_chamber: "Castle Keep Boss Hall",
    treasure_vault: "Vaulted Warehouse",
  };
  const lines = [];
  if (plan.gearReadiness?.summary) {
    lines.push(`⚔ ${plan.gearReadiness.summary}`);
  }
  if (plan.factions) {
    const f = plan.factions;
    lines.push(`⚑ Factions (repute.FAC): Good="${f.goodFactionName}" (${f.goodRepToPlayer}) • Guild="${f.guildFactionName}" (${f.guildRepToPlayer}) • Evil="${f.evilFactionName}" (${f.evilRepToPlayer}) • Commoners=Neutral(50)`);
  }
  rooms.forEach((r, idx) => {
    const isExt = mode === "city" && (idx === 0 || r.archetype === "entrance" || r.archetype === "market_plaza");
    const shell = isExt ? "Temperate Exterior Square" : (shellNames[r.archetype] || "Stone Crypt Interior");
    const encs = (r.encounters || []).map((e) => `${e.count || 1}× ${e.name} (CR ${e.cr})`).join(", ");
    const cast = Array.isArray(r.npcs) && r.npcs.length ? r.npcs : (r.npc && r.npc.name ? [r.npc] : []);
    const castStr = cast.length ? ` • Cast: ${cast.map((n) => n.name).join(", ")}` : "";
    const tierStr = r.tierLabel ? ` [${r.tierLabel}]` : "";
    const encStr = encs ? ` • Foes: ${encs}` : "";
    const location = plan.realFloorplan ? "Zone " + (idx + 1) : "Area " + (idx + 1);
    lines.push(`  ${location} (${r.name})${tierStr} → ${plan.realFloorplan?.shellLabel || shell}${encStr}${castStr}`);
  });
  box.textContent = lines.join("\n");
}

function applyFactionsToUi(fac) {
  if (!fac) return;
  if (pEl("procPlayerAllegiance") && fac.playerAllegiance) pEl("procPlayerAllegiance").value = fac.playerAllegiance;
  if (pEl("procFacGoodName") && fac.goodFactionName) pEl("procFacGoodName").value = fac.goodFactionName;
  if (pEl("procFacGuildName") && fac.guildFactionName) pEl("procFacGuildName").value = fac.guildFactionName;
  if (pEl("procFacEvilName") && fac.evilFactionName) pEl("procFacEvilName").value = fac.evilFactionName;
  if (pEl("procFacGoodRep") && fac.goodRepToPlayer != null) pEl("procFacGoodRep").value = String(fac.goodRepToPlayer >= 70 ? 100 : fac.goodRepToPlayer <= 20 ? 0 : 50);
  if (pEl("procFacGuildRep") && fac.guildRepToPlayer != null) pEl("procFacGuildRep").value = String(fac.guildRepToPlayer >= 70 ? 100 : fac.guildRepToPlayer <= 20 ? 0 : 50);
  if (pEl("procFacEvilRep") && fac.evilRepToPlayer != null) pEl("procFacEvilRep").value = String(fac.evilRepToPlayer >= 70 ? 100 : fac.evilRepToPlayer <= 20 ? 0 : 50);
}

function applyPlanToFullStudioUi(plan, folderOverride = "") {
  procState.plan = plan;
  procState.underlayImg = null;
  if (plan.mode) {
    procState.mode = String(plan.mode).toLowerCase();
    document.querySelectorAll("[data-proc-mode]").forEach((b) => {
      b.classList.toggle("active", b.dataset.procMode === procState.mode);
    });
    pEl("procSingleArchRow")?.classList.toggle("hidden", procState.mode !== "room");
  }
  pEl("procModuleFolder").value = folderOverride || plan.moduleFolder || plan.moduleName || "";
  pEl("procTheme").value = plan.theme || "";
  pEl("procFaction").value = plan.faction || "";
  pEl("procHooks").value = "";
  if (plan.storyHooks) {
    pEl("procHooks").value = plan.storyHooks;
    pEl("procHooks").dispatchEvent(new Event("input", { bubbles: true }));
  }
  pEl("procSeed").value = String(plan.seed ?? "");
  if (pEl("wizWorldKind") && (plan.worldKind || plan.realFloorplan?.biome)) {
    pEl("wizWorldKind").value = String(plan.worldKind || plan.realFloorplan?.biome || "dungeon").toLowerCase();
  }
  if (pEl("wizTargetLvl") && plan.difficulty) pEl("wizTargetLvl").value = String(plan.difficulty);
  const rms = plan.rooms || [];
  if (pEl("wizScope") && rms.length) pEl("wizScope").value = String(Math.max(3, Math.min(20, rms.length)));
  restoreDungeonSettings(plan);
  const bossEnc = rms.length ? (rms[rms.length - 1].encounters || [])[0] : null;
  pEl("wizVillainName").value = bossEnc?.name || "";

  // Sync Stage 02 Dramatis Personae from saved cast OR from room NPCs so user can tweak/redo dialogues across stages!
  if (Array.isArray(plan.dramatisPersonae) && plan.dramatisPersonae.length) {
    procState.dramatisPersonae = JSON.parse(JSON.stringify(plan.dramatisPersonae));
  } else {
    const cast = [];
    rms.forEach((rm, rIdx) => {
      const list = Array.isArray(rm.npcs) && rm.npcs.length ? rm.npcs : (rm.npc && rm.npc.name ? [rm.npc] : []);
      list.forEach((n) => {
        cast.push({
          name: n.name || "Dungeon NPC",
          role: n.role || "quest_giver",
          gender: n.gender || inferUiGender(n.name, n.role),
          roomIndex: rIdx + 1,
          triggerMode: n.triggerMode || "on_click",
          greeting: n.dialogue?.greeting || "",
          dialogue: n.dialogue || null,
        });
      });
    });
    procState.dramatisPersonae = cast;
  }
  renderDramatisPersonae();

  applyFactionsToUi(plan.factions);
  ensureSpatialGrid(plan, !plan.spatialGrid || !(plan.spatialGrid.buildings || []).length);
  procState.selectedRoomId = plan.rooms?.[0]?.id || null;
  pEl("procAiNote").textContent = plan.aiNote || `Loaded "${plan.moduleName || folderOverride}"`;
  renderSelectedRoomInspector();
  renderRealityBlueprintSummary(plan);
  syncPlanJsonView();
  updatePfStepperSummaries();
  drawProcMap();
  if (typeof renderStage2Preview === "function") renderStage2Preview();
}

function syncPlanJsonView() {
  if (procState.plan) {
    if (procState.plan.requestedHostiles != null) procState.plan.placedHostiles = countEnemies(procState.plan.rooms);
    pEl("procRawJson").value = JSON.stringify(procState.plan, null, 2);
    renderRealityBlueprintSummary(procState.plan);
  }
}

async function generateProceduralPlan(keepLocked = false, useAiOverride) {
  const btn = keepLocked ? pEl("procRegenUnlockedBtn") : pEl("procGenerateBtn");
  const origTxt = btn.textContent;
  const aiCfg = collectAiConfig(useAiOverride);
  const usingAi = aiCfg.useAi;
  const modelLbl = aiCfg.model || "loaded model";

  // Ensure a sensible theme if user left it blank
  if (!pEl("procTheme").value.trim()) {
    pEl("procTheme").value = procState.mode === "city" ? "Shadowport Harbor District" : "Forgotten Stone Crypt";
  }

  btn.disabled = true;
  btn.textContent = "Generating...";
  setAiProgress(
    1,
    5,
    usingAi ? `Connecting to LM Studio (${aiCfg.baseUrl})...` : "Preparing deterministic seeded layout...",
    "working"
  );

  // Advance visual step indicator while waiting for LLM generation so user sees live progress
  let step2Timer = setTimeout(() => {
    setAiProgress(
      2,
      5,
      usingAi ? `LM Studio (${modelLbl}) is generating room graph & story plan...` : "Building room archetypes & encounters...",
      "working"
    );
  }, 450);

  try {
    const lockedRooms = keepLocked && procState.plan ? procState.plan.rooms.filter((r) => r.locked) : [];
    const feedback = keepLocked ? pEl("procFeedback").value.trim() : "";
    const res = await apiPost("/api/procedural/generate", {
      params: collectProcParams(),
      aiConfig: aiCfg,
      lockedRooms,
      feedback,
    });
    clearTimeout(step2Timer);

    setAiProgress(3, 5, "Validating room graph JSON & narrative names...", "working");
    setAiProgress(4, 5, "Arranging Spatial Quadrant Grid & doorway clearances...", "working");
    applyPlanToFullStudioUi(res.plan);

    await refreshAiConsole();
    const tpsStr = pEl("procAiBannerTps")?.textContent || "";
    setAiProgress(
      5,
      5,
      `Generated "${res.plan.moduleName}" (${res.plan.rooms?.length || 0} areas) • ${res.plan.generator === "lm_studio" ? "LM Studio" : "Deterministic"} ${tpsStr !== "— tok/s" ? "• " + tpsStr : ""}`,
      "done"
    );
    goToLcarsStage(3);
    showToast(`Generated "${res.plan.moduleName}" — moved to Stage 03: 2D Dungeon Map!`);
  } catch (err) {
    clearTimeout(step2Timer);
    logClientAiError("Generate Plan", err);
    setAiProgress(2, 5, `Error: ${err.message} — click ▼ AI Log to inspect.`, "error");
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = origTxt;
    refreshAiConsole();
  }
}

function getRoomCanvasPos(room, w, h) {
  const pad = 54;
  const nx = Math.max(0, Math.min(1, (Number(room.x || 200) - 155) / 90));
  const ny = Math.max(0, Math.min(1, (Number(room.y || 136) - 100) / 90));
  return { x: pad + nx * (w - pad * 2), y: pad + ny * (h - pad * 2) };
}

function canvasToNwnPos(cx, cy, w, h) {
  const pad = 54;
  const nx = Math.max(0, Math.min(1, (cx - pad) / Math.max(1, w - pad * 2)));
  const ny = Math.max(0, Math.min(1, (cy - pad) / Math.max(1, h - pad * 2)));
  return { x: Math.round((155 + nx * 90) * 10) / 10, y: Math.round((100 + ny * 90) * 10) / 10 };
}

function drawProcMapTo(ctx, plan, w, h, opts = {}) {
  if (!plan) return;
  const showLabels = opts.labels !== false;
  const viewMode = opts.viewMode || procState.viewMode || "grid";
  const selId = opts.selectedRoomId !== undefined ? opts.selectedRoomId : procState.selectedRoomId;
  const revealPct = opts.revealPct !== undefined ? opts.revealPct : 1;

  ctx.clearRect(0, 0, w, h);

  // Illuminated vignette background (#172e36 -> #081015)
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bg.addColorStop(0, "#172e36");
  bg.addColorStop(1, "#081015");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const z = opts.zoom !== undefined ? opts.zoom : (procState.mapZoom || 1.0);
  ctx.save();
  if (z !== 1.0) {
    ctx.translate(w / 2, h / 2);
    ctx.scale(z, z);
    ctx.translate(-w / 2, -h / 2);
  }

  if (viewMode === "grid") {
    if (plan.realFloorplan && Array.isArray(plan.realFloorplan.floorTiles) && plan.realFloorplan.floorTiles.length > 0) {
      drawRealNwn2Floorplan(ctx, w, h, plan.realFloorplan, { labels: showLabels, plan, selectedRoomId: selId, revealPct });
      ctx.restore();
      return;
    }
    drawIlluminatedGrid(ctx, plan, w, h, { labels: showLabels, selectedRoomId: selId, revealPct });
    ctx.restore();
    return;
  }

  // STORY GRAPH VIEW — Fixed left-to-right progression layout fitted cleanly to canvas (fixes U10!)
  if (procState.underlayImg && showLabels) {
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.drawImage(procState.underlayImg, 0, 0, w, h);
    ctx.restore();
  }

  ctx.strokeStyle = "rgba(217, 174, 95, 0.07)";
  ctx.lineWidth = 1;
  for (let gx = 0; gx < w; gx += 36) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
  for (let gy = 0; gy < h; gy += 36) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

  const rooms = plan.rooms || [];
  const edges = plan.edges || [];
  // Render and hit-test with the same coordinates, including after a drag.
  const posById = Object.fromEntries(rooms.map(r => [r.id, getRoomCanvasPos(r, w, h)]));

  // Curved corridors & dashed gold secret doors
  for (const e of edges) {
    const a = posById[e.from];
    const b = posById[e.to];
    if (!a || !b) continue;
    ctx.save();
    ctx.beginPath();
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2 - (e.type === "secret" ? 34 : 12);
    if (e.type === "secret") {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "#f2cf84";
      ctx.lineWidth = 2;
    } else if (e.type === "stairs") {
      ctx.strokeStyle = "#7ab8f5";
      ctx.lineWidth = 2.5;
    } else {
      ctx.strokeStyle = "rgba(217, 174, 95, 0.55)";
      ctx.lineWidth = 2.5;
    }
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(mx, my, b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  // Torchlight pools in Graph view
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  rooms.forEach((r) => {
    const p = posById[r.id];
    const lc = r.lighting?.color || "#ffd8a8";
    const tg = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 58);
    tg.addColorStop(0, _hexToRgba(lc, 0.34));
    tg.addColorStop(1, _hexToRgba(lc, 0));
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 58, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  // Rounded-square plates + glyphs + full >=12px labels
  rooms.forEach((r, idx) => {
    const p = posById[r.id];
    const isSel = r.id === selId || r.id === procState.connectFromId;
    const isEntry = idx === 0 || r.archetype === "entrance";
    const isBoss = r.archetype === "boss_chamber" || r.isMiniBoss;
    const isVault = r.archetype === "treasure_vault";
    const plate = rooms.length > 12 ? 28 : 38;
    const half = plate / 2;

    if (isSel) {
      ctx.strokeStyle = "rgba(242, 207, 132, 0.55)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(p.x - half - 5, p.y - half - 5, plate + 10, plate + 10, 11);
      else ctx.rect(p.x - half - 5, p.y - half - 5, plate + 10, plate + 10);
      ctx.stroke();
    }

    const fill = isEntry ? "#1c4a31" : isBoss ? "#5c1b28" : isVault ? "#4d3b18" : "#15262f";
    const border = isSel ? "#f7dc94" : isEntry ? "#4ade80" : isBoss ? "#f43f5e" : isVault ? "#f2cf84" : "#c9a255";
    ctx.fillStyle = fill;
    ctx.strokeStyle = border;
    ctx.lineWidth = isSel ? 2.4 : 1.6;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(p.x - half, p.y - half, plate, plate, 9);
    else ctx.rect(p.x - half, p.y - half, plate, plate);
    ctx.fill();
    ctx.stroke();

    _drawChamberGlyph(ctx, r.archetype, p.x, p.y, 12, isSel ? "#fff8e7" : border);

    // Order badge
    ctx.fillStyle = isBoss ? "#e11d48" : isEntry ? "#16a34a" : "#c9a255";
    ctx.beginPath();
    ctx.arc(p.x + half - 1, p.y - half + 1, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isBoss || isEntry ? "#ffffff" : "#141019";
    ctx.font = "700 11px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(idx + 1), p.x + half - 1, p.y - half + 1.5);
    ctx.textBaseline = "alphabetic";

    if (showLabels && (isSel || rooms.length <= 8)) {
      const lbl = _cleanMapChamberLabel(r.name, plan.theme);
      ctx.font = isSel ? "700 12px Segoe UI, sans-serif" : "600 12px Segoe UI, sans-serif";
      const tw = ctx.measureText(lbl).width;
      const pw = tw + 14;
      const ph = 20;
      const ly = p.y + half + 8;
      ctx.fillStyle = "rgba(13, 12, 18, 0.9)";
      ctx.strokeStyle = isSel ? "#f2cf84" : "rgba(217, 174, 95, 0.34)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(p.x - pw / 2, ly, pw, ph, 5);
      else ctx.rect(p.x - pw / 2, ly, pw, ph);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isSel ? "#f7dc94" : "#f0e8d8";
      ctx.textAlign = "center";
      ctx.fillText(lbl, p.x, ly + 14);
    }
  });
  ctx.restore();
}

function drawIlluminatedGrid(ctx, plan, w, h, opts = {}) {
  const showLabels = opts.labels !== false;
  const selId = opts.selectedRoomId !== undefined ? opts.selectedRoomId : procState.selectedRoomId;
  const revealPct = opts.revealPct !== undefined ? opts.revealPct : 1;
  const grid = ensureSpatialGrid(plan);
  if (!grid) return;
  const N = grid.size || 12;
  const { ox, oy, cell, boardPx } = getGridMetrics(w, h, N);
  const qc = evaluateGridSpatialQc(grid);

  if (showLabels) {
    const qcBadge = pEl("procSpatialQcBadge");
    const fixBtn = pEl("procAutoFixQcBtn");
    const errBox = pEl("procQcErrorList");
    if (qcBadge) {
      if (qc.collisions === 0) {
        qcBadge.textContent = `✓ 0 Collisions (${N}×${N} = ${N * 10}m)`;
        qcBadge.style.borderColor = "var(--pf-safe)";
        qcBadge.style.color = "var(--pf-safe)";
      } else {
        qcBadge.textContent = `⚠ ${qc.collisions} Blocked Doorway${qc.collisions === 1 ? "" : "s"}`;
        qcBadge.style.borderColor = "var(--pf-danger)";
        qcBadge.style.color = "#ffb3b8";
      }
    }
    if (fixBtn) fixBtn.classList.toggle("hidden", qc.collisions === 0);
    if (errBox) {
      if (qc.issues && qc.issues.length > 0) {
        errBox.classList.remove("hidden");
        errBox.innerHTML = "";
        qc.issues.forEach((iss) => {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "pf-tool-btn";
          pill.style.cssText = "border-color:var(--pf-danger); color:#ffb3b8;";
          pill.textContent = `⚠ ${iss.name} (${iss.col + 1},${iss.row + 1}): ${iss.reason}`;
          pill.addEventListener("click", () => {
            procState.selectedRoomId = iss.roomId;
            renderSelectedRoomInspector();
            drawProcMap();
          });
          errBox.appendChild(pill);
        });
      } else {
        errBox.classList.add("hidden");
        errBox.innerHTML = "";
      }
    }
  }

  // Board surface
  ctx.fillStyle = "rgba(18, 15, 26, 0.72)";
  ctx.fillRect(ox, oy, boardPx, boardPx);

  // Carved stone corridors & painted tiles (Phase 3.2)
  const stoneGrad = ctx.createLinearGradient(ox, oy, ox, oy + boardPx);
  stoneGrad.addColorStop(0, "#3c5258");
  stoneGrad.addColorStop(1, "#203038");
  for (const [key, ttype] of Object.entries(grid.tiles || {})) {
    const [c, r] = key.split(",").map(Number);
    if (c < 0 || r < 0 || c >= N || r >= N) continue;
    ctx.fillStyle = ttype === "plaza" ? stoneGrad : (GRID_TILE_COLORS[ttype] || "#203038");
    ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
    if (ttype === "plaza") {
      ctx.strokeStyle = "rgba(11, 10, 16, 0.55)";
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + c * cell + 0.5, oy + r * cell + 0.5, cell - 1, cell - 1);
    }
  }

  // 7%-opacity gold cartographer grid (Phase 3.1)
  ctx.strokeStyle = "rgba(217, 174, 95, 0.08)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= N; i++) {
    ctx.beginPath(); ctx.moveTo(ox + i * cell, oy); ctx.lineTo(ox + i * cell, oy + boardPx); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox, oy + i * cell); ctx.lineTo(ox + boardPx, oy + i * cell); ctx.stroke();
  }

  // Torchlight pools per chamber using 'screen' compositing (Phase 3.3)
  const rooms = plan.rooms || [];
  const roomById = Object.fromEntries(rooms.map((rm) => [rm.id, rm]));
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  (grid.buildings || []).forEach((b, idx) => {
    if (revealPct < 1 && idx / Math.max(1, (grid.buildings || []).length) > revealPct) return;
    const rm = roomById[b.roomId];
    const lcol = rm?.lighting?.color || "#ffd8a8";
    const cx = ox + b.col * cell + cell / 2;
    const cy = oy + b.row * cell + cell / 2;
    const rad = Math.max(24, cell * 2.8);
    const tg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    tg.addColorStop(0, _hexToRgba(lcol, 0.36));
    tg.addColorStop(0.55, _hexToRgba(lcol, 0.14));
    tg.addColorStop(1, _hexToRgba(lcol, 0));
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  // Dashed gold secret doors & corridor links
  const bldgByRoom = Object.fromEntries((grid.buildings || []).map((b) => [b.roomId, b]));
  (plan.edges || []).forEach((ed) => {
    const ba = bldgByRoom[ed.from];
    const bb = bldgByRoom[ed.to];
    if (!ba || !bb) return;
    const ax = ox + ba.col * cell + cell / 2;
    const ay = oy + ba.row * cell + cell / 2;
    const bx = ox + bb.col * cell + cell / 2;
    const by = oy + bb.row * cell + cell / 2;
    ctx.save();
    ctx.beginPath();
    if (ed.type === "secret") {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "rgba(242, 207, 132, 0.78)";
      ctx.lineWidth = 1.75;
      const mx = (ax + bx) / 2 + (ay - by) * 0.16;
      const my = (ay + by) / 2 + (bx - ax) * 0.16;
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(mx, my, bx, by);
    } else {
      ctx.strokeStyle = "rgba(217, 174, 95, 0.28)";
      ctx.lineWidth = 1.5;
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
    }
    ctx.stroke();
    ctx.restore();
  });

  // Chamber plates (1.36 cells rounded squares) + glyphs + full >=12px collision-avoided labels
  const placedBoxes = [];
  const pulse = _pfPrefersReducedMotion() ? 0.55 : (0.35 + 0.25 * Math.sin(Date.now() / 380));
  (grid.buildings || []).forEach((b, idx) => {
    if (revealPct < 1 && idx / Math.max(1, (grid.buildings || []).length) > revealPct) return;
    const rm = roomById[b.roomId];
    const rOrder = rm ? rooms.indexOf(rm) + 1 : idx + 1;
    const cx = ox + b.col * cell + cell / 2;
    const cy = oy + b.row * cell + cell / 2;
    const plate = Math.max(14, Math.min(cell * 1.36, 42));
    const half = plate / 2;
    const isBlocked = qc.blockedIds.has(b.id);
    const isSel = selId && b.roomId === selId;
    const isEntry = b.archetype === "entrance" || rOrder === 1;
    const isBoss = b.archetype === "boss_chamber" || rOrder === rooms.length;
    const isVault = b.archetype === "treasure_vault";

    if (isEntry && showLabels) {
      ctx.save();
      ctx.strokeStyle = "rgba(74, 222, 128, 0.52)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 2.1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (isSel && showLabels) {
      ctx.strokeStyle = `rgba(242, 207, 132, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cx - half - 5, cy - half - 5, plate + 10, plate + 10, 9);
      else ctx.rect(cx - half - 5, cy - half - 5, plate + 10, plate + 10);
      ctx.stroke();
    }

    ctx.fillStyle = isEntry ? "#1c4a31" : isBoss ? "#5c1b28" : isVault ? "#4d3b18" : "#15262f";
    ctx.strokeStyle = isBlocked ? "#f43f5e" : isSel ? "#f7dc94" : isEntry ? "#4ade80" : isBoss ? "#f43f5e" : isVault ? "#f2cf84" : "#c9a255";
    ctx.lineWidth = isSel || isBlocked ? 2.2 : 1.5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cx - half, cy - half, plate, plate, 7);
    else ctx.rect(cx - half, cy - half, plate, plate);
    ctx.fill();
    ctx.stroke();

    if (showLabels) {
      _drawChamberGlyph(ctx, b.archetype, cx, cy, plate * 0.32, isSel ? "#fff8e7" : ctx.strokeStyle);
      // Order badge
      ctx.fillStyle = isBoss ? "#e11d48" : isEntry ? "#16a34a" : "#c9a255";
      ctx.beginPath();
      ctx.arc(cx + half - 1, cy - half + 1, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isBoss || isEntry ? "#ffffff" : "#141019";
      ctx.font = "700 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(rOrder), cx + half - 1, cy - half + 1.5);
      ctx.textBaseline = "alphabetic";

      // Full >=12px chamber name label with collision flip
      const fullName = _cleanMapChamberLabel(rm?.name || b.archetype || "Chamber", plan.theme);
      ctx.font = isSel ? "700 12px Segoe UI, sans-serif" : "600 12px Segoe UI, sans-serif";
      const tw = ctx.measureText(fullName).width;
      const pw = tw + 14;
      const ph = 20;
      let lx = Math.max(pw / 2 + 6, Math.min(w - pw / 2 - 6, cx));
      let ly = cy + half + 5;
      const overlaps = (x1, y1, w1, h1) =>
        placedBoxes.some((bx) => !(x1 + w1 < bx.x || x1 > bx.x + bx.w || y1 + h1 < bx.y || y1 > bx.y + bx.h));
      if (overlaps(lx - pw / 2, ly, pw, ph) || ly + ph > h - 24) {
        ly = cy - half - ph - 5;
      }
      if (ly < 28) ly = cy + half + 5;
      placedBoxes.push({ x: lx - pw / 2, y: ly, w: pw, h: ph });

      ctx.fillStyle = isSel ? "rgba(32, 26, 42, 0.96)" : "rgba(13, 12, 18, 0.88)";
      ctx.strokeStyle = isSel ? "#f2cf84" : "rgba(217, 174, 95, 0.34)";
      ctx.lineWidth = isSel ? 1.5 : 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx - pw / 2, ly, pw, ph, 5);
      else ctx.rect(lx - pw / 2, ly, pw, ph);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isSel ? "#f7dc94" : "#f0e8d8";
      ctx.textAlign = "center";
      ctx.fillText(fullName, lx, ly + 14);
    }
  });

  if (showLabels && procState.hoverCell) {
    const { col, row } = procState.hoverCell;
    if (col >= 0 && row >= 0 && col < N && row < N) {
      ctx.strokeStyle = "#f2cf84";
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + col * cell + 1, oy + row * cell + 1, cell - 2, cell - 2);
    }
  }
}

function drawProcMap() {
  const canvas = pEl("procMapCanvas");
  if (!canvas || !procState.plan) return;
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 480;
  renderAtlasSummary(procState.plan);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  drawProcMapTo(ctx, procState.plan, w, h, {
    labels: true,
    viewMode: procState.viewMode,
    selectedRoomId: procState.selectedRoomId,
    revealPct: procState._revealPct !== undefined ? procState._revealPct : 1,
  });
}

function autoTidyRoomLayout() {
  if (!procState.plan || !procState.plan.rooms || !procState.plan.rooms.length) return;
  const rooms = procState.plan.rooms;
  const n = rooms.length;
  const cols = Math.max(2, Math.ceil(Math.sqrt(n)));
  const rowsCnt = Math.max(1, Math.ceil(n / cols));
  rooms.forEach((r, i) => {
    const gy = Math.floor(i / cols);
    const rawGx = i % cols;
    const gx = gy % 2 === 0 ? rawGx : cols - 1 - rawGx;
    r.x = cols > 1 ? Math.round((165 + (gx / (cols - 1)) * 70) * 10) / 10 : 200;
    r.y = rowsCnt > 1 ? Math.round((114 + (gy / (rowsCnt - 1)) * 62) * 10) / 10 : 145;
  });
  syncPlanJsonView();
  drawProcMap();
  showToast("Rationalized room graph onto a clean non-overlapping serpentine grid!");
}

function getSelectedRoom() {
  if (!procState.plan || !procState.selectedRoomId) return null;
  return (procState.plan.rooms || []).find((r) => r.id === procState.selectedRoomId) || null;
}

function drawSingleRoomMiniMap(r) {
  const cv = pEl("procRoomMiniCanvas");
  if (!cv || !r) return;
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);

  // Chamber backdrop & stone walls
  ctx.fillStyle = "#12101a";
  ctx.fillRect(0, 0, W, H);
  const pad = 12;
  const rx = pad, ry = pad, rw = W - pad * 2, rh = H - pad * 2;
  ctx.fillStyle = "#1b1826";
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeStyle = "#d9ae5f";
  ctx.lineWidth = 2;
  ctx.strokeRect(rx, ry, rw, rh);

  // Safe Entry Arrival Band (bottom 26% of chamber)
  const safeH = Math.round(rh * 0.26);
  ctx.fillStyle = "rgba(74, 222, 128, 0.11)";
  ctx.fillRect(rx + 1, ry + rh - safeH, rw - 2, safeH - 1);
  ctx.strokeStyle = "rgba(74, 222, 128, 0.35)";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(rx + 2, ry + rh - safeH);
  ctx.lineTo(rx + rw - 2, ry + rh - safeH);
  ctx.stroke();
  ctx.setLineDash([]);

  // Entrance Doorway marker at bottom center
  ctx.fillStyle = "#4ade80";
  ctx.fillRect(W / 2 - 18, ry + rh - 5, 36, 7);
  ctx.fillStyle = "#86efac";
  ctx.font = "600 9px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("ENTRY (SAFE ZONE)", W / 2, ry + rh - 10);

  // Chamber Title & Dispersion badge at top
  const disp = r.dispersion || "spread";
  ctx.fillStyle = "rgba(242, 207, 132, 0.85)";
  ctx.font = "700 10px Segoe UI, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText((r.name || "Chamber").slice(0, 32), rx + 8, ry + 14);
  ctx.textAlign = "right";
  ctx.fillStyle = "#a19888";
  ctx.fillText(`Dispersion: ${disp.replace("_", " ").toUpperCase()}`, rx + rw - 8, ry + 14);

  // Compute hostile positions based on dispersion pattern (all safely above the entry band!)
  const encs = r.encounters || [];
  let totalFoes = 0;
  encs.forEach((e) => { totalFoes += Math.max(1, Number(e.count || 1)); });
  const drawFoes = Math.min(totalFoes, 12);
  const foeAreaTop = ry + 24;
  const foeAreaH = rh - safeH - 32;
  for (let i = 0; i < drawFoes; i++) {
    const t = drawFoes === 1 ? 0.5 : i / (drawFoes - 1);
    let fx = rx + 26 + t * (rw - 52);
    let fy = foeAreaTop + foeAreaH * 0.45;
    if (disp === "back_wall") {
      fy = foeAreaTop + 10 + (i % 2) * 14;
    } else if (disp === "flanks") {
      const left = i % 2 === 0;
      const laneIdx = Math.floor(i / 2);
      fx = left ? rx + 26 + (laneIdx % 2) * 20 : rx + rw - 26 - (laneIdx % 2) * 20;
      fy = foeAreaTop + 14 + Math.min(foeAreaH - 18, laneIdx * 18);
    } else if (disp === "patrol") {
      const ang = (i / Math.max(1, drawFoes)) * Math.PI * 2;
      fx = W / 2 + Math.cos(ang) * (rw * 0.28);
      fy = foeAreaTop + foeAreaH * 0.5 + Math.sin(ang) * (foeAreaH * 0.34);
    } else {
      // spread across room
      fy = foeAreaTop + 12 + ((i * 37) % Math.max(14, Math.floor(foeAreaH - 16)));
    }
    ctx.fillStyle = "#e6555e";
    ctx.beginPath();
    ctx.arc(fx, fy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffb3b8";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (totalFoes > 0) {
    ctx.fillStyle = "#ffb3b8";
    ctx.font = "600 9px Segoe UI, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`⚔ ${totalFoes} Foe${totalFoes === 1 ? "" : "s"}`, rx + 8, ry + rh - safeH - 6);
  }

  // Plot Friendly/Neutral NPCs (gold dots) respecting zonePos
  const cast = Array.isArray(r.npcs) && r.npcs.length ? r.npcs : (r.npc && r.npc.name ? [r.npc] : []);
  cast.forEach((n, idx) => {
    const zp = n.zonePos || "mid";
    const nx = rx + 42 + ((idx * 68) % Math.max(60, rw - 84));
    const ny = zp === "deep" ? foeAreaTop + 16 : zp === "entry" ? ry + rh - safeH + 14 : foeAreaTop + foeAreaH * 0.72;
    ctx.fillStyle = "#f2cf84";
    ctx.beginPath();
    ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff8e7";
    ctx.font = "600 9px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText((n.name || "NPC").split(" ")[0].slice(0, 10), nx, ny - 8);
  });

  // Plot Treasure Chests (amber diamonds along walls)
  const lootCount = Math.max(1, (r.loot || []).length);
  for (let i = 0; i < Math.min(lootCount, 4); i++) {
    const lx = rx + rw - 18 - i * 16;
    const ly = ry + rh - safeH - 12;
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(lx, ly - 5);
    ctx.lineTo(lx + 5, ly);
    ctx.lineTo(lx, ly + 5);
    ctx.lineTo(lx - 5, ly);
    ctx.closePath();
    ctx.fill();
  }

  // Plot Traps (orange triangles near entry corridor)
  const trapCount = (r.traps || []).length;
  for (let i = 0; i < Math.min(trapCount, 4); i++) {
    const tx = W / 2 - 42 + i * 28;
    const ty = ry + rh - safeH - 2;
    ctx.fillStyle = "#fb923c";
    ctx.beginPath();
    ctx.moveTo(tx, ty - 5);
    ctx.lineTo(tx + 5, ty + 4);
    ctx.lineTo(tx - 5, ty + 4);
    ctx.closePath();
    ctx.fill();
  }
}

function randomizeSingleRoom(r) {
  if (!r || !procState.plan) return;
  if (r.locked) return showToast("Unlock this chamber before rolling it again.", true);
  if (r.archetype === "entrance" || r.archetype === "treasure_vault" || r.archetype === "boss_chamber" || r.isMiniBoss) {
    return showToast("This is a story chamber. Use the room editor for individual changes.");
  }
  pushProcUndo("Roll chamber");
  const variants = ["spread", "back_wall", "flanks", "patrol"].filter(v => v !== (r.dispersion || "spread"));
  r.dispersion = variants[Math.floor(Math.random()*variants.length)];
  const faction = procState.plan.factions?.evilFactionName || procState.plan.faction || "Shadow Cult";
  const roles = ["Vanguard", "Skirmisher", "Hexblade", "Sentinel", "Ravager", "Acolyte", "Stalker"];
  const templates = [...new Set(procState.plan.rooms.flatMap(room => room.encounters || [])
    .filter(enc => enc.template && enc.behavior !== "boss").map(enc => enc.template))];
  for (const enc of r.encounters || []) {
    if (enc.behavior === "boss") continue;
    enc.name = faction + " " + roles[Math.floor(Math.random()*roles.length)];
    if (templates.length) enc.template = templates[Math.floor(Math.random()*templates.length)];
  }
  const traps = ["Poison Dart Pressure Plate", "Arcane Frost Glyph", "Swinging Scythe Blade", "Floor Flame Jet"];
  if (procState.plan.includeTraps) r.traps = Math.random() < .6 ? [traps[Math.floor(Math.random()*traps.length)]] : [];
  const cnt = (r.encounters || []).reduce((n, e) => n + Number(e.count || 1),0);
  renderSelectedRoomInspector();
  syncPlanJsonView();
  drawProcMap();
  if (window.ForgeAudio) window.ForgeAudio.playSfx("click");
  showToast(`🎲 Randomized "${r.name}" (${cnt} foes, ${r.dispersion.replace("_", " ")} dispersion)!`);
}

function renderSelectedRoomInspector() {
  const r = getSelectedRoom();
  const panel = pEl("procRoomInspector");
  if (!r) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");

  // Populate Inspector Display Header + Tab Counts (Phase 2.5)
  const rooms = procState.plan?.rooms || [];
  const rIdx = rooms.findIndex((rm) => rm.id === r.id);
  const titleEl = pEl("pfInspRoomTitle");
  if (titleEl) titleEl.textContent = r.name || "Chamber";
  const tierEl = pEl("pfInspRoomTier");
  if (tierEl) {
    const foesCnt = (r.encounters || []).reduce((s, e) => s + Math.max(1, Number(e.count || 1)), 0);
    tierEl.textContent = `Chamber ${rIdx + 1} of ${rooms.length} · ${r.tierLabel || `Depth ${r.level || 1}`} · ${foesCnt} foe${foesCnt === 1 ? "" : "s"}`;
  }
  const encTotal = (r.encounters || []).reduce((s, e) => s + Math.max(1, Number(e.count || 1)), 0);
  const castArr = Array.isArray(r.npcs) && r.npcs.length ? r.npcs : (r.npc && r.npc.name ? [r.npc] : []);
  const lootCnt = (r.loot || []).length + (r.traps || []).length;
  if (pEl("pfTabEncounters")) pEl("pfTabEncounters").textContent = `Foes (${encTotal})`;
  if (pEl("pfTabCast")) pEl("pfTabCast").textContent = `Cast (${castArr.length})`;
  if (pEl("pfTabLoot")) pEl("pfTabLoot").textContent = `Loot (${lootCnt})`;

  // Collectible Chamber Banner radial wash color by room type
  const headerCard = panel.querySelector(".pf-insp-header-card");
  if (headerCard) {
    const isEntry = rIdx === 0 || r.archetype === "entrance";
    const isBoss = r.archetype === "boss_chamber" || r.isMiniBoss;
    const isVault = r.archetype === "treasure_vault";
    const acc = isEntry ? "oklch(74% 0.14 150 / 0.25)" : isBoss ? "oklch(64% 0.19 22 / 0.30)" : isVault ? "oklch(82% 0.125 80 / 0.28)" : _hexToRgba(r.lighting?.color || "#d9ae5f", 0.22);
    const brd = isEntry ? "oklch(74% 0.14 150 / 0.45)" : isBoss ? "oklch(64% 0.19 22 / 0.50)" : "oklch(75% 0.13 78 / 0.35)";
    headerCard.style.setProperty("--pf-room-accent", acc);
    headerCard.style.setProperty("--pf-room-border", brd);
  }
  if (typeof renderAllChambersList === "function" && procState.plan) {
    renderAllChambersList(procState.plan);
  }
  if (typeof renderCartographerDock === "function" && procState.plan) {
    renderCartographerDock(procState.plan);
  }

  // Populate Room Stepper dropdown (full non-truncated name)
  const jumpSel = pEl("procRoomJumpSel");
  if (jumpSel) {
    jumpSel.innerHTML = "";
    rooms.forEach((rm, i) => {
      const opt = document.createElement("option");
      opt.value = rm.id;
      opt.textContent = `${i + 1}/${rooms.length} — ${rm.name || rm.id}`;
      jumpSel.appendChild(opt);
    });
    jumpSel.value = r.id;
  }
  if (pEl("procEditDispersion")) {
    pEl("procEditDispersion").value = r.dispersion || "spread";
  }
  drawSingleRoomMiniMap(r);

  pEl("procEditName").value = r.name || "";
  pEl("procEditArch").value = r.archetype || "entrance";
  pEl("procEditLevel").value = r.level || 1;
  pEl("procEditLight").value = r.lighting?.color || "#ffd8a8";
  pEl("procEditFlicker").checked = Boolean(r.lighting?.flicker);
  pEl("procEditDesc").value = r.description || "";
  pEl("procLockRoomBtn").textContent = r.locked ? "🔒 Locked" : "🔓 Lock";
  pEl("procLockRoomBtn").classList.toggle("active", Boolean(r.locked));

  // Placeables pills
  const propsEl = pEl("procRoomPropsPills");
  propsEl.innerHTML = "";
  (r.props || []).forEach((pr, idx) => {
    const pdef = procState.placeables.find((x) => x.id === pr);
    const span = document.createElement("span");
    span.className = "prop-pill";
    span.innerHTML = `${escapeHtml(pdef ? pdef.name : pr)} <button type="button" class="pill-x">✕</button>`;
    span.querySelector("button").addEventListener("click", () => {
      r.props.splice(idx, 1);
      renderSelectedRoomInspector();
      syncPlanJsonView();
    });
    propsEl.appendChild(span);
  });

  // Populate Dungeon Faction Critter Roster dropdown from all unique foes generated for THIS dungeon!
  const rosterSel = pEl("procDungeonFoeRosterSel");
  if (rosterSel && procState.plan) {
    const prevVal = rosterSel.value;
    const seen = new Map();
    for (const rm of procState.plan.rooms || []) {
      for (const e of rm.encounters || []) {
        if (!e?.name) continue;
        const key = `${e.name}__${e.cr || 5}`;
        if (!seen.has(key)) seen.set(key, e);
      }
    }
    rosterSel.innerHTML = `<option value="">⚔ Pick Dungeon Faction Critter (${seen.size})...</option>`;
    for (const [k, e] of seen.entries()) {
      const o = document.createElement("option");
      o.value = JSON.stringify({ name: e.name, cr: e.cr || 5, faction: e.faction || 7, template: e.template || "c_orc", behavior: e.behavior || "guard" });
      o.textContent = `${e.name} (CR ${e.cr || 5})`;
      rosterSel.appendChild(o);
    }
    if (prevVal) rosterSel.value = prevVal;
  }

  // Editable Encounter Squads with − / Count / + and ✕
  const encEl = pEl("procRoomEncList");
  encEl.innerHTML = "";
  (r.encounters || []).forEach((enc, idx) => {
    const fac = procState.factions.find((f) => Number(f.id) === Number(enc.faction || 1))?.name?.split(" ")[0] || "Hostile";
    const row = document.createElement("div");
    row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:6px; padding:4px 8px; border-radius:8px; background:rgba(220,38,38,0.12); border:1px solid rgba(230,85,94,0.35); font-size:12px;";
    row.innerHTML = `
      <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(enc.name)}">⚔ <strong>${escapeHtml(enc.name)}</strong> <em style="opacity:0.75;">(CR ${enc.cr} • ${fac})</em></span>
      <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
        <button type="button" class="pill-btn enc-dec" style="padding:1px 7px; font-size:12px;" title="Decrease count">−</button>
        <strong style="min-width:22px; text-align:center; color:var(--gold-bright);">${enc.count || 1}×</strong>
        <button type="button" class="pill-btn enc-inc" style="padding:1px 7px; font-size:12px;" title="Increase count">+</button>
        <button type="button" class="pill-x enc-del" style="margin-left:3px;" title="Remove squad">✕</button>
      </div>
    `;
    row.querySelector(".enc-dec").addEventListener("click", () => {
      enc.count = Math.max(1, Number(enc.count || 1) - 1);
      renderSelectedRoomInspector();
      syncPlanJsonView();
      drawProcMap();
    });
    row.querySelector(".enc-inc").addEventListener("click", () => {
      enc.count = Math.min(10, Number(enc.count || 1) + 1);
      renderSelectedRoomInspector();
      syncPlanJsonView();
      drawProcMap();
    });
    row.querySelector(".enc-del").addEventListener("click", () => {
      r.encounters.splice(idx, 1);
      renderSelectedRoomInspector();
      syncPlanJsonView();
      drawProcMap();
    });
    encEl.appendChild(row);
  });

  // Incremental Room Cast pills (Walking Waitresses, Vendors, Patrons, Guards, Quest NPCs)
  const castEl = pEl("procRoomCastList");
  if (castEl) {
    if (!Array.isArray(r.npcs)) {
      r.npcs = r.npc && r.npc.name ? [{ ...r.npc, role: r.npc.role || "quest_giver" }] : [];
    }
    castEl.innerHTML = "";
    r.npcs.forEach((n, idx) => {
      const roleTag = n.role === "vendor" || n.storeType ? `Vendor: ${n.storeType || "sundries"}` : n.role === "waitress" ? "Walking Waitress" : n.role === "guard" ? "Patrolling Guard" : n.role === "patron" ? "Walking Patron" : "NPC";
      const span = document.createElement("span");
      span.className = "prop-pill";
      const zoneTag = n.zonePos === "deep" ? "Deep" : n.zonePos === "entry" ? "Entry" : "Mid";
      span.innerHTML = `${escapeHtml(n.name)} <em style="opacity:0.8;">• ${roleTag}</em> <button type="button" class="pill-btn zone-cycle-btn" style="padding:1px 6px; font-size:10px; margin-left:4px;" title="Click to move NPC position inside room (Mid → Deep → Safe Entry)">📍${zoneTag}</button> <button type="button" class="pill-x" aria-label="Remove ${escapeHtml(n.name)}">✕</button>`;
      span.querySelector(".zone-cycle-btn").addEventListener("click", () => {
        const order = ["mid", "deep", "entry"];
        const cur = order.indexOf(n.zonePos || "mid");
        n.zonePos = order[(cur + 1) % order.length];
        renderSelectedRoomInspector();
        syncPlanJsonView();
      });
      span.querySelector(".pill-x").addEventListener("click", () => {
        r.npcs.splice(idx, 1);
        r.npc = r.npcs[0] || null;
        renderSelectedRoomInspector();
        syncPlanJsonView();
      });
      castEl.appendChild(span);
    });
  }

  // NPC & Dialogue preview (supports both choices[] and branches[])
  pEl("procNpcName").value = r.npc?.name || "";
  pEl("procNpcPersonality").value = r.npc?.personality || "";
  const dlgBox = pEl("procDlgPreview");
  const dlg = r.npc?.dialogue;
  if (dlg && dlg.greeting) {
    const lines = [`NPC Greeting: "${dlg.greeting}"`, ""];
    (dlg.choices || dlg.branches || []).forEach((b, i) => {
      lines.push(`  [${i + 1}] Player: "${b.player}"`);
      if (b.npc) lines.push(`      → NPC: "${b.npc}"`);
    });
    dlgBox.textContent = lines.join("\n");
  } else {
    dlgBox.innerHTML = `No NPC dialogue in this room yet. Enter an NPC Name and click <strong>✦ Gen .dlg</strong>.`;
  }

  // Enumerated Treasure & Loot list with Rarity-Coded Frames (Phase 1.1 & 2.5)
  const lootEl = pEl("procRoomLootList");
  if (lootEl) {
    lootEl.innerHTML = "";
    const lootArr = r.loot || [];
    if (!lootArr.length) {
      lootEl.innerHTML = `<span style="font-size:12px; color:var(--pf-text-muted);">No named relics in this chamber yet (click + Add Loot to place one).</span>`;
    } else {
      lootArr.forEach((lt, idx) => {
        const enhMatch = String(lt.name || "").match(/\+(\d+)/);
        const enh = Number(lt.enhancement ?? (enhMatch ? parseInt(enhMatch[1], 10) : 0));
        const rarity = enh >= 6
          ? { label: "Artifact", color: "var(--pf-rarity-artifact)" }
          : enh >= 4
            ? { label: "Legendary", color: "var(--pf-rarity-legendary)" }
            : enh === 3
              ? { label: "Epic", color: "var(--pf-rarity-epic)" }
              : enh === 2
                ? { label: "Rare", color: "var(--pf-rarity-rare)" }
                : enh === 1
                  ? { label: "Uncommon", color: "var(--pf-rarity-uncommon)" }
                  : { label: "Common", color: "var(--pf-rarity-common)" };
        const row = document.createElement("div");
        row.className = "pf-relic-row";
        row.style.setProperty("--pf-rarity-color", rarity.color);
        row.innerHTML = `
          <div style="min-width:0; flex:1;">
            <div style="font-weight:700; color:var(--pf-text-primary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(lt.name || "Treasure")}</div>
            <div class="pf-relic-badge">${rarity.label}${lt.value ? ` · ${Number(lt.value).toLocaleString()} gp` : ""}</div>
          </div>
          <button type="button" class="pill-x" aria-label="Remove loot">✕</button>
        `;
        row.querySelector("button").addEventListener("click", () => {
          pushProcUndo("Remove Loot");
          r.loot.splice(idx, 1);
          renderSelectedRoomInspector();
          syncPlanJsonView();
          renderExportManifest();
        });
        lootEl.appendChild(row);
      });
    }
  }

  // Enumerated Traps list with ✕ remove
  const trapsEl = pEl("procRoomTrapsList");
  if (trapsEl) {
    trapsEl.innerHTML = "";
    const trapsArr = r.traps || [];
    if (!trapsArr.length) {
      trapsEl.innerHTML = `<span style="font-size:11.5px; color:var(--text-dim);">No traps in this chamber.</span>`;
    } else {
      trapsArr.forEach((tr, idx) => {
        const sp = document.createElement("span");
        sp.className = "prop-pill";
        sp.style.borderColor = "var(--crimson-bright)";
        sp.innerHTML = `⚠ ${escapeHtml(String(tr))} <button type="button" class="pill-x" aria-label="Remove trap">✕</button>`;
        sp.querySelector("button").addEventListener("click", () => {
          r.traps.splice(idx, 1);
          renderSelectedRoomInspector();
          syncPlanJsonView();
          renderExportManifest();
        });
        trapsEl.appendChild(sp);
      });
    }
  }

  // Enumerated Connected Doors list with ✕ disconnect
  const doorsEl = pEl("procRoomDoorsList");
  if (doorsEl && procState.plan) {
    doorsEl.innerHTML = "";
    const edges = (procState.plan.edges || []).filter((e) => e.from === r.id || e.to === r.id);
    if (!edges.length) {
      doorsEl.innerHTML = `<span style="font-size:11.5px; color:var(--text-dim);">No door connections yet.</span>`;
    } else {
      edges.forEach((e) => {
        const otherId = e.from === r.id ? e.to : e.from;
        const other = (procState.plan.rooms || []).find((x) => x.id === otherId);
        const sp = document.createElement("span");
        sp.className = "prop-pill";
        sp.innerHTML = `🚪 ${e.type === "secret" ? "Secret → " : "Door → "}${escapeHtml(other?.name || otherId)} <button type="button" class="pill-x" aria-label="Disconnect door">✕</button>`;
        sp.querySelector("button").addEventListener("click", () => {
          procState.plan.edges = (procState.plan.edges || []).filter((ed) => ed !== e);
          renderSelectedRoomInspector();
          syncPlanJsonView();
          drawProcMap();
        });
        doorsEl.appendChild(sp);
      });
    }
  }
  renderExportManifest();
}

function renderExportManifest() {
  const box = pEl("procExportManifest");
  if (!box) return;
  const plan = procState.plan;
  if (!plan || !(plan.rooms || []).length) {
    box.textContent = "Generate or load a dungeon to view its pre-export manifest.";
    return;
  }
  const rooms = plan.rooms || [];
  const totalNpcs = rooms.reduce((acc, r) => acc + (r.npcs?.length || (r.npc ? 1 : 0)), 0);
  const totalEnc = rooms.reduce((acc, r) => acc + (r.encounters?.length || 0), 0);
  const totalLoot = rooms.reduce((acc, r) => acc + (r.loot?.length || 0), 0);
  const totalTraps = rooms.reduce((acc, r) => acc + (r.traps?.length || 0), 0);
  const topo = plan.realFloorplan?.shellLabel || (plan.topology || "custom").replace(/_/g, " ");
  box.innerHTML = `<strong>Export summary</strong> ${rooms.length} Chambers (${escapeHtml(topo)}) • <strong>${totalNpcs}</strong> cast members • <strong>${totalEnc}</strong> Encounter Groups • <strong>${totalLoot}</strong> planned items • <strong>${totalTraps}</strong> trap notes (Toolset setup required) • <strong>Seed #${escapeHtml(String(plan.seed ?? "Auto"))}</strong>`;
}

function renderDramatisPersonae() {
  const list = pEl("castRosterList");
  if (!list) return;
  const maxRooms = Math.max(3, parseInt(pEl("wizScope")?.value || "7", 10) || 7);
  if (!procState.dramatisPersonae.length) {
    list.innerHTML = `<div class="empty-state" style="padding:14px;">No cast members yet. Click <strong>+ Add NPC</strong> or advance from Stage 01 to auto-populate your Dramatis Personae.</div>`;
    return;
  }
  list.innerHTML = "";
  procState.dramatisPersonae.forEach((npc, idx) => {
    const row = document.createElement("div");
    row.className = "cast-row";
    const roomOpts = Array.from({ length: maxRooms }, (_, i) => {
      const n = i + 1;
      const lbl = n === 1 ? "Room 1 (Entry)" : n === maxRooms ? `Room ${n} (Boss)` : n === maxRooms - 1 ? `Room ${n} (Vault)` : `Room ${n}`;
      return `<option value="${n}" ${Number(npc.roomIndex) === n ? "selected" : ""}>${lbl}</option>`;
    }).join("");
    row.innerHTML = `
      <input type="text" class="forge-input cast-name" value="${escapeHtml(npc.name || "")}" placeholder="NPC Name" aria-label="NPC Name" />
      <select class="forge-input cast-role" aria-label="NPC Role">
        <option value="quest_giver" ${npc.role === "quest_giver" ? "selected" : ""}>Guide / Ally</option>
        <option value="scout" ${npc.role === "scout" || npc.role === "patron" ? "selected" : ""}>Scout / Informant</option>
        <option value="captive" ${npc.role === "captive" ? "selected" : ""}>Captive (Rescue)</option>
        <option value="vendor" ${npc.role === "vendor" ? "selected" : ""}>Merchant / Vendor</option>
        <option value="guard" ${npc.role === "guard" ? "selected" : ""}>Allied Guard</option>
      </select>
      <select class="forge-input cast-room" aria-label="Assigned Room">${roomOpts}</select>
      <select class="forge-input cast-trigger" aria-label="Dialogue Trigger">
        <option value="on_click" ${npc.triggerMode !== "area_trigger" ? "selected" : ""}>Talk on Click</option>
        <option value="area_trigger" ${npc.triggerMode === "area_trigger" ? "selected" : ""}>Area Trigger</option>
      </select>
      <input type="text" class="forge-input cast-greeting" value="${escapeHtml(npc.greeting || "")}" placeholder="Opening dialogue line (or click 🎲 to generate)..." aria-label="Opening Greeting" />
      <div style="display:flex; gap:5px; align-items:center;">
        <button type="button" class="pill-btn cast-gen-dlg" style="border-color:var(--gold); color:var(--gold-bright);" title="Generate / Re-roll unique dialogue for this NPC">🎲</button>
        <button type="button" class="pill-btn cast-del" style="border-color:var(--crimson-bright); color:#ffb3b8;" title="Remove NPC">✕</button>
      </div>
    `;
    row.querySelector(".cast-name").addEventListener("input", (e) => { npc.name = e.target.value; });
    row.querySelector(".cast-role").addEventListener("change", (e) => { npc.role = e.target.value; });
    row.querySelector(".cast-room").addEventListener("change", (e) => { npc.roomIndex = parseInt(e.target.value, 10) || 1; });
    row.querySelector(".cast-trigger").addEventListener("change", (e) => { npc.triggerMode = e.target.value; });
    row.querySelector(".cast-greeting").addEventListener("input", (e) => {
      npc.greeting = e.target.value;
      if (npc.dialogue) npc.dialogue.greeting = e.target.value;
    });
    row.querySelector(".cast-gen-dlg").addEventListener("click", async (e) => {
      const gbtn = e.currentTarget;
      gbtn.disabled = true;
      gbtn.textContent = "…";
      setAiProgress(1, 2, `Rolling unique dialogue for ${npc.name || "NPC"}...`, "working");
      try {
        const res = await apiPost("/api/procedural/generate-cast-dialogues", {
          story: pEl("procHooks")?.value.trim() || "",
          cast: [{ ...npc, variationNonce: Math.floor(Math.random() * 999999) }],
          villainName: pEl("wizVillainName")?.value.trim() || "",
          goodFactionName: pEl("procFacGoodName")?.value.trim() || "Neverwinter Guard",
          evilFactionName: pEl("procFacEvilName")?.value.trim() || "Cult of the Dragon",
          aiConfig: collectAiConfig(),
        });
        if (res.ok && Array.isArray(res.cast) && res.cast[0]) {
          npc.greeting = res.cast[0].greeting || npc.greeting;
          npc.dialogue = res.cast[0].dialogue || npc.dialogue;
          renderDramatisPersonae();
          setAiProgress(2, 2, `Generated unique dialogue for ${npc.name} (${res.source === "lm_studio" ? "LM Studio" : "Offline"})!`, "done");
          showToast(`🎲 Generated unique dialogue for ${npc.name}!`);
        }
      } catch (err) {
        logClientAiError(`Generate Dialogue (${npc.name})`, err);
        setAiProgress(1, 2, `Error: ${err.message}`, "error");
        showToast(err.message, true);
      } finally {
        gbtn.disabled = false;
        gbtn.textContent = "🎲";
        refreshAiConsole();
      }
    });
    row.querySelector(".cast-del").addEventListener("click", () => {
      procState.dramatisPersonae.splice(idx, 1);
      renderDramatisPersonae();
    });
    list.appendChild(row);
  });
}

async function generateRoomNpcDialogue() {
  const r = getSelectedRoom();
  if (!r) return;
  const npcName = pEl("procNpcName").value.trim() || `${r.name} Keeper`;
  const personality = pEl("procNpcPersonality").value.trim() || "Wary local with secrets";
  pEl("procNpcName").value = npcName;
  pEl("procGenDlgBtn").disabled = true;
  pEl("procGenDlgBtn").textContent = "Generating...";
  try {
    const res = await apiPost("/api/procedural/generate-dialogue", {
      npcName,
      personality,
      roomName: r.name,
      theme: procState.plan?.theme || "",
      faction: procState.plan?.faction || "",
      storyHooks: procState.plan?.storyHooks || "",
      aiConfig: collectAiConfig(),
    });
    r.npc = {
      name: npcName,
      personality,
      speakingStyle: "Forgotten Realms",
      faction: 2,
      behavior: "quest_giver",
      dialogue: res.dialogue,
    };
    renderSelectedRoomInspector();
    syncPlanJsonView();
    drawProcMap();
    showToast(`Generated ${res.source === "lm_studio" ? "LM Studio AI" : "themed"} dialogue tree for ${npcName}!`);
  } catch (err) {
    logClientAiError(`AI Dialogue (${npcName})`, err);
    showToast(err.message, true);
  } finally {
    pEl("procGenDlgBtn").disabled = false;
    pEl("procGenDlgBtn").textContent = "✦ AI Generate Dialogue";
    refreshAiConsole();
  }
}

async function handleImageImport(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const b64 = String(reader.result || "");
    const img = new Image();
    img.onload = () => {
      procState.underlayImg = img;
      drawProcMap();
    };
    img.src = b64;
    try {
      const params = collectProcParams();
      const res = await apiPost("/api/procedural/import-image", {
        imageData: b64,
        theme: params.theme,
        difficulty: params.difficulty,
        faction: params.faction,
      });
      procState.plan = res.plan;
      pEl("procModuleFolder").value = res.plan.moduleFolder || "Proc_Imported_Map";
      pEl("procAiNote").textContent = res.plan.aiNote || "Imported from image";
      syncPlanJsonView();
      if (res.plan.rooms?.length) procState.selectedRoomId = res.plan.rooms[0].id;
      renderSelectedRoomInspector();
      drawProcMap();
      showToast(`Imported ${res.plan.rooms.length} rooms from ${file.name}!`);
    } catch (err) {
      showToast(err.message, true);
    }
  };
  reader.readAsDataURL(file);
}

async function exportProceduralModule() {
  if (!procState.plan) return;
  procState.plan.moduleFolder = pEl("procModuleFolder").value.trim() || "Proc_Adventure";
  try {
    pEl("procExportBtn").disabled = true;
    const res = await apiPost("/api/procedural/export", { plan: procState.plan });
    showToast(
      `Exported "modules/${res.moduleFolder}"! (${res.areas || 1} connected areas, ${res.doors || 0} transition doors, ${res.placeables} buildings/props, ${res.placedCreatures} NPCs/foes, ${res.dialogues.length} .dlg)`
    );
    if (window.ForgeAudio) {
      window.ForgeAudio.playSfx("fanfare");
      setTimeout(() => window.ForgeAudio.playVoice("export_done"), 450);
    }
    try { await loadProceduralModulesList(); } catch (_) {}
    // Round-trip World Atlas auto-link if this area was forged from a World Atlas pin!
    if (worldCampState.activeForgePinId && res.moduleFolder) {
      const targetPin = worldCampState.pins.find((p) => p.id === worldCampState.activeForgePinId);
      if (targetPin) {
        targetPin.linkedModule = res.moduleFolder;
        if (pEl("procAtlasReturnText")) {
          pEl("procAtlasReturnText").textContent = `✓ Exported & auto-linked "${res.moduleFolder}" to World Atlas Pin "${targetPin.name}"!`;
        }
        renderWorldPinsAndPortals();
        drawWorldMapPinboard();
      }
    }
  } catch (err) {
    showToast(err.message, true);
  } finally {
    pEl("procExportBtn").disabled = false;
  }
}

async function loadProceduralModulesList() {
  const box = pEl("procModuleList");
  if (!box) return;
  try {
    const data = await apiGet("/api/procedural/modules");
    const mods = data.modules || [];
    if (!mods.length) {
      box.innerHTML = `<div class="empty-state">No NWN2 modules found in <code>modules/</code>.</div>`;
      return;
    }
    const dupSvg = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true" style="vertical-align:-2px;"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/></svg>`;
    box.innerHTML = "";
    for (const m of mods) {
      const row = document.createElement("div");
      row.className = "inv-row";
      row.style.alignItems = "center";
      row.style.justifyContent = "space-between";
      row.style.gap = "8px";
      row.innerHTML = `
        <div style="min-width:0; flex:1;">
          <div style="font-weight:600; color:var(--gold-bright); font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(m.folder)}">${escapeHtml(m.folder)}</div>
          <div style="font-size:12px; color:var(--text-dim);">${m.areas} area${m.areas === 1 ? "" : "s"} • ${escapeHtml(m.modifiedAt)}${m.protected ? " • Base Shell" : ""}</div>
        </div>
        <div style="display:flex; gap:5px; flex-shrink:0;">
          <button type="button" class="pill-btn mod-load-btn" title="${m.hasPlan ? "Load full project into all 4 stages" : "Reconstruct this NWN2 module directly into the 1:1 Map & Editor"}" aria-label="Load or reconstruct ${escapeHtml(m.folder)}">${m.hasPlan ? "📂 Load" : "🔧 Reconstruct"}</button>
          <button type="button" class="pill-btn mod-dup-btn" title="Duplicate module" aria-label="Duplicate module ${escapeHtml(m.folder)}">${dupSvg} Dup</button>
          ${
            m.protected
              ? `<button type="button" class="pill-btn" disabled title="Base template shell cannot be deleted" aria-label="Cannot delete base shell ${escapeHtml(m.folder)}" style="opacity:0.45;">✕</button>`
              : `<button type="button" class="pill-btn mod-del-btn" title="Delete module (saves safety .zip backup first)" aria-label="Delete module ${escapeHtml(m.folder)}" style="border-color:var(--crimson-bright); color:#ffb3b8;">✕</button>`
          }
        </div>
      `;
      row.querySelector(".mod-load-btn")?.addEventListener("click", async () => {
        try {
          const res = await apiGet(`/api/procedural/modules/plan?folder=${encodeURIComponent(m.folder)}`);
          applyPlanToFullStudioUi(res.plan, m.folder);
          setAiProgress(5, 5, `Loaded "${m.folder}" (${res.plan.rooms?.length || 0} areas) into Stage 03 2D Map Editor.`, "done");
          goToLcarsStage(3);
          showToast(`Loaded "${m.folder}" into Stage 03 2D Map Editor!`);
        } catch (err) {
          showToast(err.message, true);
        }
      });
      row.querySelector(".mod-dup-btn")?.addEventListener("click", async () => {
        const newTitle = window.prompt(`New English title for duplicate of "${m.folder}":`, `${m.folder} Copy`);
        if (!newTitle || !newTitle.trim()) return;
        try {
          const res = await apiPost("/api/procedural/modules/duplicate", { folder: m.folder, newTitle: newTitle.trim() });
          showToast(`Duplicated "${m.folder}" → "${res.folder}"!`);
          await loadProceduralModulesList();
        } catch (err) {
          showToast(err.message, true);
        }
      });
      row.querySelector(".mod-del-btn")?.addEventListener("click", async () => {
        if (!window.confirm(`Delete module "${m.folder}" from NWN2 modules/?\n\nA safety .zip backup will be saved in the tool's backups/ folder before removal.`)) {
          return;
        }
        try {
          const res = await apiPost("/api/procedural/modules/delete", { folder: m.folder });
          showToast(`Deleted "${res.deleted}" (safety backup: ${res.archivedAs})`);
          await loadProceduralModulesList();
        } catch (err) {
          showToast(err.message, true);
        }
      });
      box.appendChild(row);
    }
    // Sync World Stitcher checklist & Starting Hub dropdown!
    renderWorldStitcherModuleList(mods);
  } catch (err) {
    box.innerHTML = `<div class="empty-state">Failed to list modules: ${escapeHtml(err.message)}</div>`;
  }
}

function goToLcarsStage(stageNum) {
  const n = Number(stageNum) || 1;
  if (typeof clearProcMapToasts === "function") clearProcMapToasts();
  let activeSec = null;
  document.querySelectorAll(".lcars-stage").forEach((sec) => {
    const isAct = sec.id === `lcarsStage${n}`;
    sec.classList.toggle("active", isAct);
    if (isAct) activeSec = sec;
  });
  document.querySelectorAll(".lcars-step-pill[data-lcars-stage]").forEach((pill) => {
    const sn = Number(pill.dataset.lcarsStage);
    pill.classList.toggle("active", sn === n);
    pill.classList.toggle("done", sn < n);
    if (sn === n) pill.setAttribute("aria-current", "step");
    else pill.removeAttribute("aria-current");
  });
  const scroller = document.querySelector("#proceduralStudioStage .crafter-scroll");
  if (scroller) {
    scroller.scrollTo({ top: 0, behavior: "smooth" });
  } else if (activeSec) {
    activeSec.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  if (n === 2 && typeof renderStage2Preview === "function") {
    setTimeout(() => renderStage2Preview(), 40);
  }
  if (n === 3) {
    setTimeout(() => drawProcMap(), 50);
  }
  if (n === 4) {
    renderExportManifest();
  }
  if (typeof updatePfStepperSummaries === "function") updatePfStepperSummaries();
  if (window.ForgeAudio) {
    window.ForgeAudio.playSfx("parchment");
    window.ForgeAudio.playVoice(`stage${n}`, { once: true });
  }
}

async function runStoryExtraction(advanceToStage2 = false) {
  // Immediately move to Stage 02 so the user sees the Parse & Tune tab live while AI extracts!
  if (advanceToStage2) goToLcarsStage(2);
  const story = pEl("procHooks")?.value.trim() || "";
  if (!story) {
    if (!advanceToStage2) {
      showToast("Write or paste your dungeon storyline in Stage 01 first!", true);
    }
    return;
  }
  const btn = pEl("procExtractStoryBtn");
  if (btn) btn.disabled = true;
  const aiCfg = collectAiConfig();
  if (aiCfg.useAi) {
    const ok = await ensureAiReadyOrPrompt("Story Parsing");
    if (!ok) {
      aiCfg.useAi = false;
    }
  }
  setAiProgress(1, 3, "Parsing storyline for Title, Factions & Key NPCs...", "working");
  try {
    const res = await apiPostWithTimeout("/api/procedural/extract-story", {
      story,
      aiConfig: aiCfg,
    }, aiCfg.useAi ? 120000 : 20000);
    if (res.moduleTitle) {
      const themeEl = pEl("procTheme");
      if (themeEl && themeEl.dataset.userEdited !== "1") {
        themeEl.value = res.moduleTitle;
        setFieldProvenance("provBadgeTheme", "story");
      }
      pEl("procModuleFolder").value = res.moduleTitle;
    }
    if (res.factions) {
      applyFactionsToUi(res.factions);
      if (res.factions.goodFactionName) setFieldProvenance("provBadgeGood", "story");
      if (res.factions.guildFactionName) setFieldProvenance("provBadgeGuild", "story");
      if (res.factions.evilFactionName) {
        pEl("procFaction").value = res.factions.evilFactionName;
        setFieldProvenance("provBadgeEvil", "story");
      }
      if (procState.plan) procState.plan.factions = res.factions;
    }
    const maxRooms = Math.max(3, parseInt(pEl("wizScope")?.value || "7", 10) || 7);
    const evilFac = res.factions?.evilFactionName || pEl("procFacEvilName")?.value || "Cult of the Dragon";
    const goodFac = res.factions?.goodFactionName || pEl("procFacGoodName")?.value || "Neverwinter Guard";
    const extractedNpcs = res.keyNpcs || [];
    // Populate Step 02 Editable Dramatis Personae Roster (spread across Entry -> Mid -> Vault!)
    const builtCast = [];
    let villainFound = "";
    extractedNpcs.forEach((kn, i) => {
      const rl = String(kn.role || "").toLowerCase();
      if (rl.includes("villain") || rl.includes("boss") || kn.faction === 7) {
        villainFound = kn.name;
        return;
      }
      const assignedRoom = i === 0 ? 1 : (i === 1 ? Math.max(2, Math.floor(maxRooms / 2)) : Math.max(2, maxRooms - 1));
      const mappedRole = rl.includes("captive") || rl.includes("prisoner") ? "captive"
        : rl.includes("vendor") ? "vendor"
        : rl.includes("guard") ? "guard"
        : (i === 0 ? "quest_giver" : "scout");
      builtCast.push({
        name: kn.name,
        role: mappedRole,
        roomIndex: assignedRoom,
        triggerMode: pEl("wizAreaTriggers")?.checked ? "area_trigger" : "on_click",
        greeting: "",
        personality: kn.personality || "",
      });
    });
    if (!builtCast.length) {
      builtCast.push({ name: `Captain of the ${goodFac}`, role: "quest_giver", roomIndex: 1, triggerMode: "on_click", greeting: "" });
    }
    if (builtCast.length < 2) {
      builtCast.push({ name: `Wounded ${goodFac} Scout`, role: "scout", roomIndex: Math.max(2, Math.floor(maxRooms / 2)), triggerMode: "area_trigger", greeting: "" });
    }
    if (builtCast.length < 3 && maxRooms >= 4) {
      builtCast.push({ name: "Bound Captive", role: "captive", roomIndex: maxRooms - 1, triggerMode: "on_click", greeting: "" });
    }
    procState.dramatisPersonae = builtCast;
    const _randVillainFallback = () => {
      const titles = ["Ironmatron", "Dredge-Captain", "Bonewright", "Cinder-Duchess", "Houndmaster", "Glass-Alchemist", "Tide-Reaver", "Ruin-Warden", "Salt-Baroness", "Frost-Bailiff", "Hex-Butcher", "Forge-Tyrant"];
      const names = ["Vexra", "Korvath", "Selene", "Maelis", "Thorgar", "Orin", "Nym", "Brynn", "Kaelen", "Irya", "Morwen", "Drax"];
      return `${titles[Math.floor(Math.random() * titles.length)]} ${names[Math.floor(Math.random() * names.length)]}`;
    };
    const resolvedVillain = (res.villainName && !/grand\s+archon/i.test(res.villainName))
      ? res.villainName
      : (villainFound || _randVillainFallback());
    if (pEl("wizVillainName")) {
      pEl("wizVillainName").value = resolvedVillain;
    }
    renderDramatisPersonae();
    await refreshAiConsole();
    setAiProgress(3, 3, `Parsed "${res.moduleTitle || "Dungeon"}" • Factions: ${res.factions?.goodFactionName} / ${res.factions?.guildFactionName} / ${res.factions?.evilFactionName}`, "done");
    if (advanceToStage2) goToLcarsStage(2);
  } catch (err) {
    logClientAiError("Extract Story", err);
    setAiProgress(1, 3, `Error: ${err.message}`, "error");
    showToast(err.message, true);
    if (advanceToStage2) goToLcarsStage(2);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function bindProceduralEvents() {
  // Delegated 4-Stage Fantasy LCARS Stepper Rail & Next/Back navigation (works on any child click!)
  document.getElementById("proceduralStudioStage")?.addEventListener("click", (e) => {
    const pill = e.target.closest(".lcars-step-pill[data-lcars-stage]");
    if (pill) {
      goToLcarsStage(pill.dataset.lcarsStage);
      return;
    }
    const gotoBtn = e.target.closest("[data-lcars-goto]");
    if (gotoBtn) {
      goToLcarsStage(gotoBtn.dataset.lcarsGoto);
    }
  });

  // Push-to-Talk microphone buttons & device selector
  document.querySelectorAll(".mic-btn[data-mic-target]").forEach((btn) => {
    btn.addEventListener("click", () => toggleVoiceDictation(btn));
  });
  pEl("procMicDeviceSel")?.addEventListener("change", (e) => {
    try { localStorage.setItem("dmForgeMicDeviceId", e.target.value); } catch (_) {}
    updateMicSummaryDisplays();
  });
  pEl("refreshMicsBtn")?.addEventListener("click", async () => {
    await loadVoiceMicrophones();
    showToast("🎙 Refreshed Windows microphone list.");
  });
  loadVoiceMicrophones();
  autoConnectLmStudioOnStartup();
  pEl("procUseAi")?.addEventListener("change", updateAiCapabilityNotice);
  pEl("procLmModel")?.addEventListener("change", updateAiCapabilityNotice);
  pEl("procModeAiBtn")?.addEventListener("click", () => {
    const cb = pEl("procUseAi");
    if (cb) cb.checked = true;
    updateAiCapabilityNotice();
  });
  pEl("procModeOfflineBtn")?.addEventListener("click", () => {
    const cb = pEl("procUseAi");
    if (cb) cb.checked = false;
    hideAiGuardBanner();
    updateAiCapabilityNotice();
    showProcMapToast("Switched to 100% Offline Deterministic Mode (No AI required).");
  });
  pEl("procBottomTestAiBtn")?.addEventListener("click", () => {
    const cb = pEl("procUseAi");
    if (cb) cb.checked = true;
    testLmStudioConnection();
  });
  updateAiCapabilityNotice();

  // Stage 01: AI Story Writer from 1-Sentence Seed
  pEl("procWriteStoryBtn")?.addEventListener("click", async () => {
    const randomSeeds = [
      "A disgraced naval commodore has flooded an ancient sea-fortress to auction off a stolen royal cipher.",
      "Clockwork siege-engines are waking beneath a dwarven foundry after a guild-banker foreclosed on a cursed clan.",
      "A fungal druid-matriarch has overtaken a frontier watchtower, turning captured mercenaries into spore-bound wardens.",
      "A masked theatre syndicate is using a ruined abbey's catacombs to mint cursed blood-gold coins.",
      "Rival smuggler crews are trapped inside a collapsing cliffside mine with a starving beast-lord blocking the exit.",
      "A blind bell-founder's cursed chimes are enthralling the harbor watch from an abandoned lighthouse keep.",
      "A fey-touched tax collector has locked a merchant caravan inside a sunken manor, demanding memories as toll.",
      "An alchemical smuggler-baroness is brewing volatile dragon-oil in the sewers beneath a bustling trade district.",
    ];
    const seed = pEl("procStorySeed")?.value.trim() || randomSeeds[Math.floor(Math.random() * randomSeeds.length)];
    const btn = pEl("procWriteStoryBtn");
    btn.disabled = true;
    const aiCfg = collectAiConfig();
    if (aiCfg.useAi) {
      const ready = await ensureAiReadyOrPrompt("Write Story with AI");
      if (!ready) {
        btn.disabled = false;
        return;
      }
    }
    setAiProgress(1, 3, aiCfg.useAi ? `LM Studio (${aiCfg.model || "loaded model"}) writing dungeon story...` : "Writing offline story premise...", "working");
    try {
      const res = await apiPostWithTimeout("/api/procedural/write-story", {
        seed,
        theme: pEl("procTheme")?.value.trim() || "",
        aiConfig: aiCfg,
      }, aiCfg.useAi ? 120000 : 20000);
      hideAiGuardBanner();
      pEl("procHooks").value = res.story || "";
      pEl("procHooks").dispatchEvent(new Event("input", { bubbles: true }));
      await refreshAiConsole();
      setAiProgress(3, 3, `Story Genesis ready (${res.source === "lm_studio" ? "LM Studio" : "Offline Template"})! Click Next to parse factions & cast.`, "done");
      showToast("Dungeon storyline generated! Review or edit, then click Next.");
    } catch (err) {
      logClientAiError("Write Story", err);
      setAiProgress(1, 3, `Error: ${err.message}`, "error");
      showAiGuardBanner(`AI story generation failed (${err.message}). Reconnect LM Studio or switch to Offline (No AI) in the bottom bar.`);
    } finally {
      btn.disabled = false;
    }
  });

  // Stage 01 -> Stage 02: Auto-Parse Story & Advance
  pEl("lcarsNextTo2Btn")?.addEventListener("click", () => runStoryExtraction(true));

  pEl("procRefreshModsBtn")?.addEventListener("click", loadProceduralModulesList);
  pEl("procPresetLan")?.addEventListener("click", () => { pEl("procLmUrl").value = "http://192.168.4.152:1234/v1"; });
  pEl("procPresetLocal")?.addEventListener("click", () => { pEl("procLmUrl").value = "http://127.0.0.1:1234/v1"; });
  pEl("procTestLmBtn")?.addEventListener("click", testLmStudioConnection);

  document.querySelectorAll("[data-proc-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-proc-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      procState.mode = btn.dataset.procMode;
      pEl("procSingleArchRow")?.classList.toggle("hidden", procState.mode !== "room");
    });
  });

  // Spatial Grid vs Story Graph view toggle & grid tools
  document.querySelectorAll("[data-proc-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-proc-view]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      procState.viewMode = btn.dataset.procView;
      pEl("procGridToolbar")?.classList.toggle("hidden", procState.viewMode !== "grid");
      pEl("procGraphToolbar")?.classList.toggle("hidden", procState.viewMode !== "graph");
      pEl("procMapHint").textContent =
        procState.viewMode === "grid"
          ? "Click any quadrant to stamp or paint • Press R to rotate doorway facing (N/E/S/W)"
          : "Solid = Corridor • Dashed Gold = Secret Door • Blue = Stairs • 🔒 = Locked";
      drawProcMap();
    });
  });

  document.querySelectorAll("[data-grid-tool]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-grid-tool]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      procState.gridTool = btn.dataset.gridTool;
    });
  });

  const rotateFacing = () => {
    const idx = GRID_FACING_ORDER.indexOf(procState.gridFacing);
    procState.gridFacing = GRID_FACING_ORDER[(idx + 1) % GRID_FACING_ORDER.length];
    if (pEl("procFacingLbl")) pEl("procFacingLbl").textContent = procState.gridFacing;
    if (procState.plan?.spatialGrid && procState.selectedRoomId) {
      const b = (procState.plan.spatialGrid.buildings || []).find((x) => x.roomId === procState.selectedRoomId);
      if (b) {
        b.facing = procState.gridFacing;
        syncPlanJsonView();
        drawProcMap();
      }
    }
  };
  pEl("procRotateFacingBtn")?.addEventListener("click", rotateFacing);
  window.addEventListener("keydown", (e) => {
    if (procState.viewMode !== "grid") return;
    if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      rotateFacing();
    }
  });

  pEl("procGridSizeSel")?.addEventListener("change", () => {
    if (!procState.plan) return;
    ensureSpatialGrid(procState.plan, true);
    syncPlanJsonView();
    drawProcMap();
  });

  // Story-to-Factions & Key NPCs Re-Parse button in Stage 02
  pEl("procExtractStoryBtn")?.addEventListener("click", () => runStoryExtraction(false));

  // Quick-Gen Progressive Dungeon Wizard
  const updateWizReadiness = () => {
    const lvl = Math.max(1, Math.min(30, parseInt(pEl("wizTargetLvl")?.value || "8", 10) || 8));
    const enh = Math.max(1, Math.min(5, Math.floor((lvl + 2) / 4)));
    const ac = 14 + lvl;
    if (pEl("wizGearReadiness")) {
      pEl("wizGearReadiness").textContent = `Recommended: Level ${lvl}+ • +${enh} Weapon & Armor • AC ${ac}+ • Healing Potions`;
    }
  };
  pEl("wizTargetLvl")?.addEventListener("input", updateWizReadiness);
  pEl("procUseHeroLvlBtn")?.addEventListener("click", () => {
    const curLvlTxt = document.getElementById("heroCurrentLevel")?.textContent || "8";
    const lvl = Math.max(1, Math.min(30, parseInt(curLvlTxt, 10) || 8));
    if (pEl("wizTargetLvl")) pEl("wizTargetLvl").value = String(lvl);
    updateWizReadiness();
    showToast(`Set Dungeon Wizard target level to Hero Level ${lvl}!`);
  });

  pEl("wizGenerateBtnBottom")?.addEventListener("click", () => {
    const scroller = document.querySelector("#proceduralStudioStage .crafter-scroll");
    if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
    pEl("wizGenerateBtn")?.click();
  });
  pEl("wizGenerateBtn")?.addEventListener("click", () => forgeAdventure());
  async function forgeAdventure(quick = null) {
    if (procState.plan?.session && !window.confirm("Start a new dungeon? Save your session as a project first if you want to return to it.")) return;
    const btn = pEl("wizGenerateBtn");
    if (btn.disabled || !procState.loaded) return;
    btn.disabled = true;
    const aiCfg = collectAiConfig(quick ? false : undefined);
    if (aiCfg.useAi) {
      const ready = await ensureAiReadyOrPrompt("Forge Dungeon");
      if (!ready) {
        btn.disabled = false;
        return;
      }
    }
    if (procState.plan) pushProcUndo("Forge Map");
    goToLcarsStage(3);
    const controller = new AbortController();
    startForgingOverlay(controller, aiCfg.useAi ? "Forging with AI..." : "Forging Dungeon...");
    setAiProgress(1, 5, "Reading story & factions...", "working");
    const t2 = setTimeout(() => setForgingStep(2, "Placing chambers..."), 350);
    const t3 = setTimeout(() => setForgingStep(3, "Carving corridors & secret doors..."), 900);
    try {
      const timeoutMs = aiCfg.useAi ? 180000 : 25000;
      const res = await apiPostWithTimeout("/api/procedural/quick-dungeon", {
        params: quick || {
          targetLevel: parseInt(pEl("wizTargetLvl")?.value || "8", 10) || 8,
          worldKind: pEl("wizWorldKind")?.value || "dungeon",
          roomCount: Math.max(3, Math.min(20, parseInt(pEl("wizScope")?.value || "8", 10) || 8)),
          enemyCount: Math.max(4, Math.min(40, parseInt(pEl("wizNpcCount")?.value || "20", 10) || 20)),
          topology: pEl("wizTopology").value,
          partySize: Number(pEl("wizParty").value),
          autoFoes: pEl("wizAuto").checked,
          shell: pEl("wizShell").value,
          contiguousMap: (pEl("wizMapMode")?.value || "contiguous") === "contiguous",
          escalationCurve: pEl("wizCurve")?.value || "progressive",
          combatDensity: pEl("wizCombatDensity")?.value || "rich",
          stockSupplyChest: Boolean(pEl("wizSupplyChest")?.checked),
          includeTraps: Boolean(pEl("wizIncludeTraps")?.checked),
          areaTriggerDialogues: Boolean(pEl("wizAreaTriggers")?.checked),
          villainName: pEl("wizVillainName")?.value.trim() || "",
          goodFactionName: pEl("procFacGoodName")?.value.trim() || "Neverwinter Guard",
          dramatisPersonae: procState.dramatisPersonae || [],
          theme: pEl("procTheme").value.trim(),
          faction: pEl("procFaction").value.trim(),
          storyHooks: pEl("procHooks").value.trim(),
          seed: pEl("procSeed").value.trim() || null,
        },
        aiConfig: aiCfg,
      }, timeoutMs, controller);
      clearTimeout(t2);
      clearTimeout(t3);
      hideAiGuardBanner();
      setForgingStep(4, "Populating encounters...");
      if (res.plan?.seed != null && pEl("procSeed")) {
        pEl("procSeed").value = String(res.plan.seed);
      }
      if (quick?.quickBuild) res.plan.quickBuild = quick;
      delete res.plan.spatialGrid;
      setForgingStep(5, "Sealing relics & traps...");
      applyPlanToFullStudioUi(res.plan);
      renderExportManifest();
      await refreshAiConsole();
      stopForgingOverlay();
      triggerMapRevealAnimation();
      captureSeedCodex(res.plan);
      setAiProgress(5, 5, `Dungeon Ready: "${res.plan.moduleName}" (${res.plan.rooms?.length || 0} chambers)`, "done");
      showProcMapToast(`Forged "${res.plan.moduleName}" (Seed #${res.plan.seed})`, { undoable: true });
    } catch (err) {
      clearTimeout(t2);
      clearTimeout(t3);
      stopForgingOverlay();
      const errMsg = typeof err === "string" ? err : (err?.message || String(err || "Request failed"));
      if (controller.signal.aborted && controller.signal.reason === "user_cancel") {
        setAiProgress(0, 5, "Forging cancelled.", "idle");
        showProcMapToast("Forging cancelled.");
      } else {
        logClientAiError("Quick-Gen Dungeon", err instanceof Error ? err : new Error(errMsg));
        setAiProgress(2, 5, `Error: ${errMsg}`, "error");
        showAiGuardBanner(`Forging failed. ${errMsg}`);
      }
    } finally {
      btn.disabled = false;
    }
  }
  window.forgeAdventure = forgeAdventure;

  // Stage 01: Paste from clipboard, live word/character counter, Import .txt/.md & Offline Story
  const updateStoryCounter = () => {
    const cnt = pEl("procStoryCounter");
    const txt = pEl("procHooks")?.value || "";
    if (!cnt) return;
    const words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
    cnt.textContent = `${words.toLocaleString()} words · ${txt.length.toLocaleString()} characters`;
  };
  pEl("procHooks")?.addEventListener("input", updateStoryCounter);
  pEl("procTheme")?.addEventListener("input", (e) => { e.target.dataset.userEdited = e.target.value.trim() ? "1" : ""; });
  pEl("procPasteStoryBtn")?.addEventListener("click", async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        pEl("procHooks").value = clip;
        updateStoryCounter();
        showToast("📋 Pasted storyline from clipboard!");
      } else {
        pEl("procHooks")?.focus();
        showToast("Clipboard is empty — press Ctrl+V to paste.");
      }
    } catch (_) {
      pEl("procHooks")?.focus();
      showToast("Press Ctrl+V to paste into the storyline box.");
    }
  });
  pEl("procImportStoryInput")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      pEl("procHooks").value = String(reader.result || "");
      updateStoryCounter();
      showToast(`Imported storyline from "${file.name}"!`);
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  pEl("procOfflineStoryBtn")?.addEventListener("click", async () => {
    const seed = pEl("procStorySeed")?.value.trim() || "A forgotten crypt beneath Neverwinter hides a stolen infernal relic and a captive ally.";
    const res = await apiPost("/api/procedural/write-story", {
      seed,
      theme: pEl("procTheme")?.value.trim() || "",
      aiConfig: { useAi: false },
    });
    if (res.story) {
      pEl("procHooks").value = res.story;
      if (res.moduleTitle) {
        pEl("procTheme").value = res.moduleTitle;
        pEl("procModuleFolder").value = res.moduleTitle;
      }
      showToast("⚙ Generated offline story template (No AI required)!");
    }
  });

  // Stage 02: Re-Roll Seed, Add NPC, Room Count sync, and Generate All Cast Dialogues
  pEl("procRerollSeedBtn")?.addEventListener("click", () => {
    const fresh = Math.floor(100000 + Math.random() * 899999);
    if (pEl("procSeed")) pEl("procSeed").value = String(fresh);
    showToast(`🎲 Rolled fresh dungeon seed #${fresh}`);
  });

  pEl("wizScope")?.addEventListener("change", () => renderDramatisPersonae());

  pEl("addCastMemberBtn")?.addEventListener("click", () => {
    const maxRooms = Math.max(3, parseInt(pEl("wizScope")?.value || "7", 10) || 7);
    const nextIdx = procState.dramatisPersonae.length + 1;
    procState.dramatisPersonae.push({
      name: `Dungeon NPC ${nextIdx}`,
      role: nextIdx === 1 ? "quest_giver" : nextIdx === 2 ? "scout" : "captive",
      roomIndex: Math.min(maxRooms, nextIdx),
      triggerMode: pEl("wizAreaTriggers")?.checked ? "area_trigger" : "on_click",
      greeting: "",
    });
    renderDramatisPersonae();
  });

  pEl("genAllCastDlgBtn")?.addEventListener("click", async () => {
    if (!procState.dramatisPersonae.length) {
      showToast("Add at least one NPC to your Dramatis Personae first!", true);
      return;
    }
    const btn = pEl("genAllCastDlgBtn");
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = "Writing Dialogues...";
    setAiProgress(1, 3, "Generating story-consistent dialogue trees for all cast NPCs...", "working");
    try {
      const res = await apiPost("/api/procedural/generate-cast-dialogues", {
        story: pEl("procHooks")?.value.trim() || "",
        cast: procState.dramatisPersonae,
        villainName: pEl("wizVillainName")?.value.trim() || "",
        goodFactionName: pEl("procFacGoodName")?.value.trim() || "Neverwinter Guard",
        evilFactionName: pEl("procFacEvilName")?.value.trim() || "Cult of the Dragon",
        aiConfig: collectAiConfig(),
      });
      if (res.ok && Array.isArray(res.cast)) {
        procState.dramatisPersonae = res.cast;
        renderDramatisPersonae();
        setAiProgress(3, 3, `Generated dialogues for ${res.cast.length} cast NPCs (${res.source === "lm_studio" ? "LM Studio" : "Offline"})!`, "done");
        showToast(`✨ Generated dialogues for all ${res.cast.length} NPCs!`);
      }
    } catch (err) {
      logClientAiError("Generate Cast Dialogues", err);
      setAiProgress(1, 3, `Error: ${err.message}`, "error");
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
      refreshAiConsole();
    }
  });

  // Stage 03: Zoom controls, Re-Roll Map, Add Loot & Add Trap
  const setZoom = (val) => {
    procState.mapZoom = Math.max(0.6, Math.min(2.2, Math.round(val * 10) / 10));
    if (pEl("procZoomResetBtn")) pEl("procZoomResetBtn").textContent = `${Math.round(procState.mapZoom * 100)}%`;
    drawProcMap();
  };
  pEl("procZoomInBtn")?.addEventListener("click", () => setZoom((procState.mapZoom || 1.0) + 0.2));
  pEl("procZoomOutBtn")?.addEventListener("click", () => setZoom((procState.mapZoom || 1.0) - 0.2));
  pEl("procZoomResetBtn")?.addEventListener("click", () => setZoom(1.0));
  pEl("procMapCanvas")?.addEventListener("wheel", (e) => {
    e.preventDefault();
    setZoom((procState.mapZoom || 1.0) + (e.deltaY < 0 ? 0.15 : -0.15));
  }, { passive: false });

  pEl("procRerollMapBtn")?.addEventListener("click", () => rebuildFromMap(true));

  pEl("procAddLootBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    const itemName = window.prompt("Name of the enchanted treasure to place in this room's chest:", "Forged Relic Blade +2");
    if (!itemName || !itemName.trim()) return;
    r.loot = r.loot || [];
    r.loot.push({ name: itemName.trim(), baseKey: "longsword", enhancement: 2, value: 4500 });
    renderSelectedRoomInspector();
    syncPlanJsonView();
    showToast(`Added "${itemName.trim()}" to ${r.name}'s treasure chest!`);
  });

  pEl("procAddTrapBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    const trapName = window.prompt("Trap name for this chamber:", "Arcane Frost Ward");
    if (!trapName || !trapName.trim()) return;
    r.traps = r.traps || [];
    r.traps.push(trapName.trim());
    renderSelectedRoomInspector();
    syncPlanJsonView();
    showToast(`Added trap "${trapName.trim()}" to ${r.name}!`);
  });

  pEl("procNewBlankBtn")?.addEventListener("click", () => startNewBlankModule(false));
  pEl("procClearGridBtn")?.addEventListener("click", clearSpatialGridOnly);
  pEl("procLoadSampleBtn")?.addEventListener("click", async () => {
    if (procState.plan) pushProcUndo("Load Sample");
    pEl("procTheme").value = "Ruined Dwarven Fortress";
    pEl("procFaction").value = "Ironfang Raiders";
    await generateProceduralPlan(false, false);
    if (procState.plan) captureSeedCodex(procState.plan);
    showProcMapToast("Loaded sample: Ruined Dwarven Fortress", { undoable: true });
  });
  pEl("procJumpLogBtn")?.addEventListener("click", () => {
    pEl("procAiConsole")?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  pEl("procAutoGridBtn")?.addEventListener("click", () => {
    if (!procState.plan) return;
    pushProcUndo("Auto-Layout");
    ensureSpatialGrid(procState.plan, true);
    syncPlanJsonView();
    drawProcMap();
    const wk = String(procState.plan.worldKind || procState.mode || "dungeon").toLowerCase();
    const msg = wk === "city"
      ? "Arranged clean street grid with doorway-aligned buildings."
      : wk === "outdoor"
        ? "Arranged wilderness trail and landmark clearings."
        : "Arranged dungeon chambers along clean stone corridors.";
    showProcMapToast(msg, { undoable: true });
  });

  // Map Creation Palette buttons
  document.querySelectorAll("[data-map-tool]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-map-tool]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      procState.mapTool = btn.dataset.mapTool;
      procState.connectFromId = null;
      const hints = {
        select: "Click a room to edit • Drag to reposition NWN2 coordinates",
        add_room: "Click anywhere on the map to add a new room node",
        connect_corridor: "Click first room, then second room to connect with a Corridor",
        connect_secret: "Click first room, then second room to connect with a Secret Door",
        delete_room: "Click any room to remove it and its connections",
      };
      pEl("procMapHint").textContent = hints[procState.mapTool] || "";
      drawProcMap();
    });
  });

  pEl("procImportImgInput")?.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) handleImageImport(e.target.files[0]);
    e.target.value = "";
  });

  pEl("procAutoTidyBtn")?.addEventListener("click", autoTidyRoomLayout);
  pEl("procMapHelpBtn")?.addEventListener("click", () => {
    const w = 980, h = 780;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
    const win = window.open("help.html#procedural", "NWN2ForgeModeHelp", `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`);
    if (win) win.focus();
  });

  pEl("procGenerateBtn")?.addEventListener("click", () => generateProceduralPlan(false));
  pEl("procRegenUnlockedBtn")?.addEventListener("click", () => generateProceduralPlan(true));
  pEl("procExportBtn")?.addEventListener("click", exportProceduralModule);
  pEl("procGenDlgBtn")?.addEventListener("click", generateRoomNpcDialogue);

  pEl("procCopyLogBtn")?.addEventListener("click", () => {
    const txt = pEl("procAiConsole").textContent || "";
    navigator.clipboard?.writeText(txt);
    showToast("Copied AI Transaction & Error Log to clipboard!");
  });
  pEl("procClearLogBtn")?.addEventListener("click", async () => {
    procState.clientErrors = [];
    try { await apiPost("/api/procedural/logs/clear", {}); } catch (_) {}
    refreshAiConsole();
  });

  pEl("procAddPlaceableBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    r.props = r.props || [];
    r.props.push(pEl("procAddPlaceableSel").value);
    renderSelectedRoomInspector();
    syncPlanJsonView();
  });

  // Incremental Room Cast Quick-Add presets & AI Populate button
  const CAST_PRESETS = {
    waitress: { name: "Brynna the Barmaid", role: "waitress", gender: "female", storeType: "", personality: "Cheerful tavern waitress weaving between tables.", dialogue: { greeting: "Ale or spiced mead, traveler? Fresh from the cask!", branches: [{ player: "Heard any rumors tonight?", npc: "Plenty, if your coin is good. Folks whisper about trouble down by the docks.", end: false }, { player: "Nothing for now, thanks.", npc: "", end: true }] } },
    tavern_vendor: { name: "Garrick the Innkeep", role: "vendor", gender: "male", faction: 3, storeType: "sundries", personality: "Warm-hearted tavernkeeper selling provisions, ale, and supplies.", dialogue: { greeting: "Welcome to my hearth! Need rations, torches, or a stiff drink?", branches: [{ player: "Tell me about this district.", npc: "Rough streets outside, warm fire inside. Stay sharp.", end: false }, { player: "Farewell.", npc: "", end: true }] } },
    armory_vendor: { name: "Torin Ironhand", role: "vendor", gender: "male", faction: 3, storeType: "weapons", personality: "Master smith dealing in finely tempered steel.", dialogue: { greeting: "Looking for honest steel? My blades never chip.", branches: [{ player: "Farewell.", npc: "", end: true }] } },
    magic_vendor: { name: "Lyra Starweaver", role: "vendor", gender: "female", faction: 3, storeType: "magic", personality: "Arcane curio merchant with enchanted trinkets and potions.", dialogue: { greeting: "Step closer, seeker. Rare reagents and wards await.", branches: [{ player: "Farewell.", npc: "", end: true }] } },
    patron: { name: "Alden the Regular", role: "patron", gender: "male", faction: 2, storeType: "", personality: "Local patron wandering the room with a mug in hand.", dialogue: { greeting: "Cheers, friend! Best fire in the whole quarter.", branches: [{ player: "Farewell.", npc: "", end: true }] } },
    guard: { name: "Watchman Corvus", role: "guard", gender: "male", faction: 4, storeType: "", personality: "Vigilant guard patrolling the floor.", dialogue: { greeting: "Keep your weapons sheathed and we'll get along fine.", branches: [{ player: "Understood.", npc: "", end: true }] } },
  };
  document.querySelectorAll("[data-add-cast]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = getSelectedRoom();
      if (!r) return;
      if (!Array.isArray(r.npcs)) r.npcs = r.npc && r.npc.name ? [r.npc] : [];
      const base = CAST_PRESETS[btn.dataset.addCast];
      if (!base) return;
      const copyNpc = JSON.parse(JSON.stringify(base));
      const existingNames = new Set(r.npcs.map((x) => x.name));
      if (existingNames.has(copyNpc.name)) {
        const alts = ["Talia Quickstep", "Sera Hearthborn", "Maren Fairwind", "Joren Stone", "Kaelen Vance", "Orin Bright"];
        copyNpc.name = alts.find((a) => !existingNames.has(a)) || `${copyNpc.name} the Younger`;
      }
      r.npcs.push(copyNpc);
      if (!r.npc) r.npc = copyNpc;
      renderSelectedRoomInspector();
      syncPlanJsonView();
      showToast(`Added ${copyNpc.name} to ${r.name}!`);
    });
  });

  pEl("procPopulateCastBtn")?.addEventListener("click", async () => {
    const r = getSelectedRoom();
    if (!r) return;
    const promptTxt = pEl("procPopulatePrompt").value.trim() || "Add 2 walking waitresses and a tavern vendor";
    const btn = pEl("procPopulateCastBtn");
    btn.disabled = true;
    btn.textContent = "✦ Populating...";
    try {
      const storyCtx = (pEl("procHooks")?.value.trim() || procState.plan?.storyHooks || "").slice(0, 600);
      const res = await apiPost("/api/procedural/populate-room", {
        room: r,
        prompt: storyCtx ? `${promptTxt}\n\nKeep all characters strictly tied to this adventure storyline: ${storyCtx}` : promptTxt,
        theme: procState.plan?.theme || "",
        aiConfig: collectAiConfig(),
      });
      if (!Array.isArray(r.npcs)) r.npcs = r.npc && r.npc.name ? [r.npc] : [];
      for (const n of res.npcs || []) r.npcs.push(n);
      if (!r.npc && r.npcs.length) r.npc = r.npcs[0];
      pEl("procPopulatePrompt").value = "";
      renderSelectedRoomInspector();
      syncPlanJsonView();
      await refreshAiConsole();
      showToast(`Added ${(res.npcs || []).length} NPC(s) to ${r.name} (${res.source === "lm_studio" ? "LM Studio" : "Preset"})!`);
    } catch (err) {
      logClientAiError("Populate Cast", err);
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "✦ AI Add to Cast";
    }
  });

  // Module Factions & Player Allegiance sync (repute.FAC)
  const syncFactionsToPlan = () => {
    if (!procState.plan) return;
    procState.plan.factions = {
      playerAllegiance: pEl("procPlayerAllegiance")?.value || "allied",
      goodFactionName: pEl("procFacGoodName")?.value.trim() || "City Watch & Allies",
      guildFactionName: pEl("procFacGuildName")?.value.trim() || "Free Guild & Mercenaries",
      evilFactionName: pEl("procFacEvilName")?.value.trim() || "Shadow Syndicate",
      goodRepToPlayer: parseInt(pEl("procFacGoodRep")?.value || "100", 10),
      guildRepToPlayer: parseInt(pEl("procFacGuildRep")?.value || "50", 10),
      evilRepToPlayer: parseInt(pEl("procFacEvilRep")?.value || "0", 10),
    };
    syncPlanJsonView();
  };
  pEl("procPlayerAllegiance")?.addEventListener("change", (e) => {
    const map = {
      allied: [100, 50, 0],
      freelancer: [50, 50, 50],
      outlaw: [30, 100, 50],
      peaceful: [100, 100, 50],
    };
    const [g, gu, ev] = map[e.target.value] || [100, 50, 0];
    if (pEl("procFacGoodRep")) pEl("procFacGoodRep").value = String(g >= 70 ? 100 : g <= 20 ? 0 : 50);
    if (pEl("procFacGuildRep")) pEl("procFacGuildRep").value = String(gu >= 70 ? 100 : gu <= 20 ? 0 : 50);
    if (pEl("procFacEvilRep")) pEl("procFacEvilRep").value = String(ev >= 70 ? 100 : ev <= 20 ? 0 : 50);
    syncFactionsToPlan();
  });
  for (const fid of ["procFacGoodName", "procFacGuildName", "procFacEvilName", "procFacGoodRep", "procFacGuildRep", "procFacEvilRep"]) {
    pEl(fid)?.addEventListener("input", syncFactionsToPlan);
    pEl(fid)?.addEventListener("change", syncFactionsToPlan);
  }

  pEl("procDungeonFoeRosterSel")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    try {
      const picked = JSON.parse(e.target.value);
      if (pEl("procEncName")) pEl("procEncName").value = picked.name || "";
      if (pEl("procEncCr")) pEl("procEncCr").value = String(picked.cr || 5);
      if (pEl("procEncFaction")) pEl("procEncFaction").value = String(picked.faction || 7);
    } catch (_) {}
  });

  pEl("procAddEncBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    let picked = null;
    try {
      if (pEl("procDungeonFoeRosterSel")?.value) picked = JSON.parse(pEl("procDungeonFoeRosterSel").value);
    } catch (_) {}
    const name = pEl("procEncName").value.trim() || picked?.name || "Dungeon Guard";
    const cnt = Math.max(1, Math.min(10, parseInt(pEl("procEncCount")?.value || "3", 10) || 3));
    r.encounters = r.encounters || [];
    r.encounters.push({
      name,
      template: picked?.template || "c_orc",
      cr: parseInt(pEl("procEncCr").value, 10) || picked?.cr || 5,
      count: cnt,
      role: pEl("procEncBehavior").value,
      faction: parseInt(pEl("procEncFaction").value, 10) || picked?.faction || 7,
      behavior: pEl("procEncBehavior").value,
      spawnRule: pEl("procEncSpawnRule").value,
    });
    pEl("procEncName").value = "";
    renderSelectedRoomInspector();
    syncPlanJsonView();
    drawProcMap();
  });

  const syncRoomEdit = () => {
    const r = getSelectedRoom();
    if (!r) return;
    r.name = pEl("procEditName").value;
    r.archetype = pEl("procEditArch").value;
    r.level = Math.max(1, parseInt(pEl("procEditLevel").value, 10) || 1);
    r.lighting = { color: pEl("procEditLight").value, intensity: 1.0, flicker: pEl("procEditFlicker").checked };
    r.description = pEl("procEditDesc").value;
    if (pEl("procEditDispersion")) r.dispersion = pEl("procEditDispersion").value || "spread";
    drawSingleRoomMiniMap(r);
    syncPlanJsonView();
    drawProcMap();
  };
  for (const id of ["procEditName", "procEditArch", "procEditLevel", "procEditLight", "procEditFlicker", "procEditDesc", "procEditDispersion"]) {
    pEl(id)?.addEventListener("input", syncRoomEdit);
    pEl(id)?.addEventListener("change", syncRoomEdit);
  }
  // v2.9.0 Room Stepper, Single-Room Randomizer & Auto-Fix Collisions
  const stepRoom = (delta) => {
    const rooms = procState.plan?.rooms || [];
    if (!rooms.length) return;
    const curIdx = Math.max(0, rooms.findIndex((x) => x.id === procState.selectedRoomId));
    const nextIdx = (curIdx + delta + rooms.length) % rooms.length;
    procState.selectedRoomId = rooms[nextIdx].id;
    renderSelectedRoomInspector();
    drawProcMap();
    if (window.ForgeAudio) window.ForgeAudio.playSfx("click");
  };
  pEl("procPrevRoomBtn")?.addEventListener("click", () => stepRoom(-1));
  pEl("procNextRoomBtn")?.addEventListener("click", () => stepRoom(1));
  pEl("procRoomJumpSel")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    procState.selectedRoomId = e.target.value;
    renderSelectedRoomInspector();
    drawProcMap();
  });
  pEl("procRandomizeRoomBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (r) randomizeSingleRoom(r);
  });
  pEl("procAutoFixQcBtn")?.addEventListener("click", autoFixSpatialCollisions);
  pEl("procLockRoomBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    r.locked = !r.locked;
    renderSelectedRoomInspector();
    drawProcMap();
  });

  // 2D Map Canvas Palette & Drag Interactions
  const canvas = pEl("procMapCanvas");
  if (canvas) {
    canvas.addEventListener("pointerdown", (e) => {
      if (!procState.plan) return;
      const rect = canvas.getBoundingClientRect();
      const z = procState.mapZoom || 1.0;
      const mx = (e.clientX - rect.left - canvas.width / 2) / z + canvas.width / 2;
      const my = (e.clientY - rect.top - canvas.height / 2) / z + canvas.height / 2;

      if (procState.viewMode === "grid") {
        // 1:1 Real NWN2 Floorplan hit-test: Select existing chamber OR Add Chamber on any stone floor tile!
        if (procState.plan?.realFloorplan && Array.isArray(procState.plan.realFloorplan.floorTiles) && procState.plan.realFloorplan.floorTiles.length > 0) {
          const fp = procState.plan.realFloorplan;
          const m = getRealFloorplanMetrics(canvas.width, canvas.height, fp);
          if (procState.gridTool === "stamp_building") {
            // Convert canvas click back to exact NWN2 world (wx, wy) on the 1:1 floorplan!
            const wx = Math.round((((mx - m.ox) / m.scale) * m.tileSize + (m.originX || 0)) * 10) / 10;
            const wy = Math.round(((m.fh - (my - m.oy) / m.scale) * m.tileSize + (m.originY || 0)) * 10) / 10;
            const tc = Math.floor((wx - (m.originX || 0)) / m.tileSize);
            const tr = Math.floor((wy - (m.originY || 0)) / m.tileSize);
            const onFloor = (fp.floorTiles || []).some(([c, r]) => c === tc && r === tr);
            if (!onFloor) {
              showToast("Click on any stone floor tile inside the dungeon walls to place a new chamber!", true);
              return;
            }
            const arch = pEl("procStampBldgSel")?.value || "combat_arena";
            const archObj = procState.archetypes.find((a) => a.id === arch);
            if (procState.plan.rooms.some(r => r.worldPos && Math.hypot(wx - r.worldPos[0],wy - r.worldPos[1]) < 2)) {
              showToast("Choose a point at least 2 m from another marker.", true);
              return;
            }
            const newId = `room_c_${Date.now()}`;
            const newName = `${archObj ? archObj.name : "Custom Chamber"} ${(procState.plan.rooms || []).length + 1}`;
            const newRm = {
              id: newId,
              name: newName,
              archetype: arch,
              level: 1,
              locked: false,
              x: 165 + 70 * tc / Math.max(fp.width, 1),
              y: 114 + 62 * tr / Math.max(fp.height, 1),
              worldPos: [wx, wy],
              description: `Custom chamber added at (${wx}, ${wy}).`,
              lighting: { color: "#ffd8a8", intensity: 1.0, flicker: true },
              audio: { musicDay: 103, musicBattle: 40, ambient: 15 },
              props: [],
              encounters: [],
              loot: [],
              npcs: [],
              npc: null,
              traps: [],
              dispersion: "spread",
            };
            // Insert before Boss Sanctum so Boss stays the final chamber!
            const rms = procState.plan.rooms || [];
            const insertAt = rms.length >= 2 ? rms.length - 1 : rms.length;
            pushProcUndo("Add chamber");
            if (rms.length) procState.plan.edges.push({from: rms[Math.max(0,insertAt - 1)].id, to: newId, type: "corridor"});
            rms.splice(insertAt, 0, newRm);
            procState.plan.rooms = rms;
            procState.selectedRoomId = newId;
            renderSelectedRoomInspector();
            syncPlanJsonView();
            drawProcMap();
            if (window.ForgeAudio) window.ForgeAudio.playSfx("click");
            showToast(`✦ Added "${newName}" at (${wx}, ${wy}) — pick foes from the Dungeon Faction Roster on the right!`);
            return;
          }

          let best = null;
          let bestDist = 26;
          for (const rm of procState.plan.rooms || []) {
            if (!Array.isArray(rm.worldPos) || rm.worldPos.length !== 2) continue;
            const rp = worldToFloorplanPx(rm.worldPos[0], rm.worldPos[1], m);
            const d = Math.hypot(mx - rp.x, my - rp.y);
            if (d < bestDist) {
              bestDist = d;
              best = rm;
            }
          }
          if (best) {
            procState.selectedRoomId = best.id;
            renderSelectedRoomInspector();
            drawProcMap();
            if (window.ForgeAudio) window.ForgeAudio.playSfx("click");
          }
          return;
        }
        const grid = ensureSpatialGrid(procState.plan);
        const { ox, oy, cell } = getGridMetrics(canvas.width, canvas.height, grid.size || 12);
        const col = Math.floor((mx - ox) / cell);
        const row = Math.floor((my - oy) / cell);
        if (col >= 0 && row >= 0 && col < grid.size && row < grid.size) {
          procState.isPainting = procState.gridTool.startsWith("paint_") || procState.gridTool === "erase";
          applyGridToolAt(col, row);
        }
        return;
      }

      let hitRoom = null;
      for (const r of procState.plan.rooms || []) {
        const p = getRoomCanvasPos(r, canvas.width, canvas.height);
        if (Math.hypot(mx - p.x, my - p.y) <= 24) {
          hitRoom = r;
          break;
        }
      }

      if (procState.plan.realFloorplan && procState.mapTool === "add_room") {
        showToast("Switch to Map and place the chamber on a floor tile.", true);
        return;
      }
      if (procState.mapTool === "add_room" && !hitRoom) {
        const nwn = canvasToNwnPos(mx, my, canvas.width, canvas.height);
        const newId = `room_${Date.now()}`;
        const newRoom = {
          id: newId,
          name: `Custom Room ${(procState.plan.rooms.length || 0) + 1}`,
          archetype: "combat_arena",
          level: 1,
          locked: false,
          x: nwn.x,
          y: nwn.y,
          description: "Hand-placed custom room.",
          lighting: { color: "#ffd8a8", intensity: 1.0, flicker: true },
          audio: { musicDay: 103, musicBattle: 40, ambient: 15 },
          props: ["brazier", "chest"],
          encounters: [],
          loot: [],
          npc: null,
        };
        pushProcUndo("Add chamber");
        procState.plan.rooms.push(newRoom);
        ensureSpatialGrid(procState.plan, true);
        if (procState.selectedRoomId) {
          procState.plan.edges.push({ from: procState.selectedRoomId, to: newId, type: "corridor" });
        }
        procState.selectedRoomId = newId;
        renderSelectedRoomInspector();
        syncPlanJsonView();
        drawProcMap();
        return;
      }

      if (!hitRoom) return;

      if (procState.mapTool === "delete_room") {
        if (procState.plan.rooms.length === 1 || hitRoom.locked) return;
        pushProcUndo("Delete chamber");
        procState.plan.rooms = procState.plan.rooms.filter((x) => x.id !== hitRoom.id);
        procState.plan.edges = procState.plan.edges.filter((ed) => ed.from !== hitRoom.id && ed.to !== hitRoom.id);
        ensureSpatialGrid(procState.plan, true);
        if (procState.selectedRoomId === hitRoom.id) {
          procState.selectedRoomId = procState.plan.rooms[0]?.id || null;
        }
        renderSelectedRoomInspector();
        syncPlanJsonView();
        drawProcMap();
        return;
      }

      if (procState.mapTool === "connect_corridor" || procState.mapTool === "connect_secret") {
        if (!procState.connectFromId) {
          procState.connectFromId = hitRoom.id;
          drawProcMap();
        } else if (procState.connectFromId !== hitRoom.id) {
          if (procState.plan.edges.some(ed => [ed.from, ed.to].includes(hitRoom.id) && [ed.from, ed.to].includes(procState.connectFromId))) {
            procState.connectFromId = null;
            drawProcMap();
            return;
          }
          pushProcUndo("Link chambers");
          procState.plan.edges.push({
            from: procState.connectFromId,
            to: hitRoom.id,
            type: procState.mapTool === "connect_secret" ? "secret" : "corridor",
          });
          procState.connectFromId = null;
          syncPlanJsonView();
          drawProcMap();
        }
        return;
      }

      // Default select/drag
      procState.selectedRoomId = hitRoom.id;
      procState.draggingRoomId = hitRoom.locked ? null : hitRoom.id;
      procState.dragStarted = false;
      canvas.setPointerCapture(e.pointerId);
      renderSelectedRoomInspector();
      drawProcMap();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!procState.plan) return;
      const rect = canvas.getBoundingClientRect();
      const z = procState.mapZoom || 1.0;
      const mx = (e.clientX - rect.left - canvas.width / 2) / z + canvas.width / 2;
      const my = (e.clientY - rect.top - canvas.height / 2) / z + canvas.height / 2;
      if (procState.viewMode === "grid") {
        // 1:1 Real NWN2 Floorplan hit-test: Select existing chamber OR Add Chamber on any stone floor tile!
        if (procState.plan?.realFloorplan && Array.isArray(procState.plan.realFloorplan.floorTiles) && procState.plan.realFloorplan.floorTiles.length > 0) {
          const fp = procState.plan.realFloorplan;
          const m = getRealFloorplanMetrics(canvas.width, canvas.height, fp);
          // Moving the pointer is read-only. Stamping belongs to pointerdown.
          const wx = (mx - m.ox) * m.tileSize / m.scale + m.originX;
          const wy = (m.fh - (my - m.oy) / m.scale) * m.tileSize + m.originY;
          pEl("procGridCoordsLbl").textContent = `World  ${wx.toFixed(1)}, ${wy.toFixed(1)} m`;
          return;
        }
        const grid = ensureSpatialGrid(procState.plan);
        const { ox, oy, cell } = getGridMetrics(canvas.width, canvas.height, grid.size || 12);
        const col = Math.floor((mx - ox) / cell);
        const row = Math.floor((my - oy) / cell);
        if (col >= 0 && row >= 0 && col < grid.size && row < grid.size) {
          procState.hoverCell = { col, row };
          const wpos = cellToNwnWorld(col, row, grid.size, grid.cellMeters || 10.0);
          if (pEl("procGridCoordsLbl")) {
            pEl("procGridCoordsLbl").textContent = `Quadrant (${col + 1}, ${row + 1}) • NWN2 World: (${wpos.x}, ${wpos.y})`;
          }
          if (procState.isPainting) applyGridToolAt(col, row);
          else drawProcMap();
        }
        return;
      }
      if (!procState.draggingRoomId) return;
      const r = (procState.plan.rooms || []).find((x) => x.id === procState.draggingRoomId);
      if (!r) return;
      if (!procState.dragStarted) {
        pushProcUndo("Move chamber");
        procState.dragStarted = true;
      }
      const nwn = canvasToNwnPos(mx, my, canvas.width, canvas.height);
      r.x = nwn.x;
      r.y = nwn.y;
      drawProcMap();
    });

    const endDrag = () => {
      procState.isPainting = false;
      if (procState.draggingRoomId && procState.dragStarted) {
        syncPlanJsonView();
        procState.dragStarted = false;
      }
      procState.draggingRoomId = null;
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
  }
}

window.addEventListener("DOMContentLoaded", bindProceduralEvents);
window.initProceduralStudio = initProceduralStudio;

// ==================== DEDICATED ROOM CONTAINER EDITOR (v2.11.0) ====================
let _rcDragNpcIdx = -1;

function inferUiGender(name, role = "", explicit = "") {
  const eg = String(explicit || "").toLowerCase();
  if (eg === "female" || eg === "1") return "female";
  if (eg === "male" || eg === "0") return "male";
  const txt = `${name || ""} ${role || ""}`.toLowerCase();
  if (/\b(lady|duchess|baroness|countess|queen|princess|priestess|sorceress|witch|matron|mother|sister|dame|mistress|madam|waitress|barmaid|aribeth|lyra|vaelora|seraphina|elara|mira|isolde|selene|aria|freya|cassandra|elena|valeria)\b/.test(txt)) {
    return "female";
  }
  return "male";
}

function drawRoomContainerCanvas(r) {
  const cv = pEl("rcRoomCanvas");
  if (!cv || !r) return;
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0e0b16";
  ctx.fillRect(0, 0, W, H);

  const pad = 20;
  const rx = pad, ry = pad, rw = W - pad * 2, rh = H - pad * 2;
  ctx.fillStyle = "#1c1828";
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeStyle = "#d9ae5f";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(rx, ry, rw, rh);

  // Subtle 1m coordinate grid inside room (-8m..+8m X, -6m..+6m Y)
  ctx.strokeStyle = "rgba(217, 174, 95, 0.1)";
  ctx.lineWidth = 1;
  for (let gx = 1; gx < 8; gx++) {
    const x = rx + (rw * gx) / 8;
    ctx.beginPath(); ctx.moveTo(x, ry); ctx.lineTo(x, ry + rh); ctx.stroke();
  }
  for (let gy = 1; gy < 6; gy++) {
    const y = ry + (rh * gy) / 6;
    ctx.beginPath(); ctx.moveTo(rx, y); ctx.lineTo(rx + rw, y); ctx.stroke();
  }

  // Safe Entry Arrival Zone (bottom 22%)
  const safeH = Math.round(rh * 0.22);
  ctx.fillStyle = "rgba(74, 222, 128, 0.11)";
  ctx.fillRect(rx + 2, ry + rh - safeH, rw - 4, safeH - 2);
  ctx.strokeStyle = "rgba(74, 222, 128, 0.45)";
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(rx + 2, ry + rh - safeH);
  ctx.lineTo(rx + rw - 2, ry + rh - safeH);
  ctx.stroke();
  ctx.setLineDash([]);

  // Entrance Doorway
  ctx.fillStyle = "#4ade80";
  ctx.fillRect(W / 2 - 28, ry + rh - 6, 56, 8);
  ctx.fillStyle = "#86efac";
  ctx.font = "700 10px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("ENTRY DOORWAY (PARTY SAFE ARRIVAL)", W / 2, ry + rh - 14);

  // Title
  ctx.fillStyle = "#f2cf84";
  ctx.font = "700 12px Cinzel, Segoe UI, serif";
  ctx.textAlign = "left";
  ctx.fillText((r.name || "Chamber").slice(0, 42), rx + 10, ry + 18);

  // Hostile Squads (crimson circles) based on dispersion
  const disp = r.dispersion || "spread";
  const encs = r.encounters || [];
  let totalFoes = 0;
  encs.forEach((e) => { totalFoes += Math.max(1, Number(e.count || 1)); });
  const drawFoes = Math.min(totalFoes, 16);
  const foeTop = ry + 32;
  const foeH = rh - safeH - 42;
  for (let i = 0; i < drawFoes; i++) {
    const t = drawFoes === 1 ? 0.5 : i / (drawFoes - 1);
    let fx = rx + 36 + t * (rw - 72);
    let fy = foeTop + foeH * 0.45;
    if (disp === "back_wall") {
      fy = foeTop + 14 + (i % 2) * 20;
    } else if (disp === "flanks") {
      const left = i % 2 === 0;
      const lane = Math.floor(i / 2);
      fx = left ? rx + 36 + (lane % 2) * 26 : rx + rw - 36 - (lane % 2) * 26;
      fy = foeTop + 18 + Math.min(foeH - 20, lane * 26);
    } else if (disp === "patrol") {
      const ang = (i / Math.max(1, drawFoes)) * Math.PI * 2;
      fx = W / 2 + Math.cos(ang) * (rw * 0.3);
      fy = foeTop + foeH * 0.5 + Math.sin(ang) * (foeH * 0.36);
    } else {
      fy = foeTop + 16 + ((i * 53) % Math.max(20, Math.floor(foeH - 22)));
    }
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.arc(fx, fy, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffb3b8";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Loot Chests (amber diamonds)
  const lootArr = r.loot || [];
  for (let i = 0; i < Math.min(Math.max(1, lootArr.length), 6); i++) {
    const lx = rx + rw - 24 - i * 24;
    const ly = ry + rh - safeH - 18;
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(lx, ly - 7); ctx.lineTo(lx + 7, ly); ctx.lineTo(lx, ly + 7); ctx.lineTo(lx - 7, ly);
    ctx.closePath();
    ctx.fill();
  }

  // Traps (orange triangles)
  for (let i = 0; i < Math.min((r.traps || []).length, 6); i++) {
    const tx = W / 2 - 70 + i * 34;
    const ty = ry + rh - safeH - 4;
    ctx.fillStyle = "#fb923c";
    ctx.beginPath();
    ctx.moveTo(tx, ty - 7); ctx.lineTo(tx + 7, ty + 6); ctx.lineTo(tx - 7, ty + 6);
    ctx.closePath();
    ctx.fill();
  }

  // Draggable NPC Dots (gold circles with gender badge + name)
  if (!Array.isArray(r.npcs)) r.npcs = r.npc && r.npc.name ? [r.npc] : [];
  r.npcs.forEach((n, idx) => {
    const xOff = Number(n.xOffset ?? ((idx - (r.npcs.length - 1) / 2) * 2.5));
    const yOff = Number(n.yOffset ?? (n.zonePos === "deep" ? 3.5 : n.zonePos === "entry" ? -3.5 : 0.0));
    const nx = rx + rw / 2 + (xOff / 8.0) * (rw / 2 - 26);
    const ny = ry + rh / 2 - (yOff / 6.0) * (rh / 2 - 26);
    n._canvasX = nx;
    n._canvasY = ny;

    ctx.fillStyle = _rcDragNpcIdx === idx ? "#fff8e7" : "#f2cf84";
    ctx.beginPath();
    ctx.arc(nx, ny, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#18131f";
    ctx.lineWidth = 2;
    ctx.stroke();

    const g = inferUiGender(n.name, n.role, n.gender);
    ctx.fillStyle = "#120f18";
    ctx.font = "700 11px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(g === "female" ? "♀" : "♂", nx, ny + 4);

    ctx.fillStyle = "#fff8e7";
    ctx.font = "600 10px Segoe UI, sans-serif";
    ctx.fillText((n.name || "NPC").slice(0, 18), nx, ny - 14);
  });
}

function renderRoomContainerModal() {
  const r = getSelectedRoom();
  if (!r || !procState.plan) return;
  const rooms = procState.plan.rooms || [];
  const sel = pEl("rcRoomJumpSel");
  if (sel) {
    sel.innerHTML = "";
    rooms.forEach((rm, i) => {
      const o = document.createElement("option");
      o.value = rm.id;
      o.textContent = `Room ${i + 1} of ${rooms.length} — ${rm.name || rm.id}`;
      sel.appendChild(o);
    });
    sel.value = r.id;
  }
  if (pEl("rcDispersionSel")) pEl("rcDispersionSel").value = r.dispersion || "spread";

  // 1. Render NPCs in Room (with Name, Gender selector, Role, Offset, AI .dlg, Remove)
  if (!Array.isArray(r.npcs)) r.npcs = r.npc && r.npc.name ? [r.npc] : [];
  const npcBox = pEl("rcNpcList");
  if (npcBox) {
    npcBox.innerHTML = "";
    if (!r.npcs.length) {
      npcBox.innerHTML = `<div style="font-size:12px; color:var(--text-dim);">No NPCs in this room yet. Click <strong>+ Add NPC</strong> above.</div>`;
    } else {
      r.npcs.forEach((n, idx) => {
        n.gender = inferUiGender(n.name, n.role, n.gender);
        const row = document.createElement("div");
        row.style.cssText = "display:grid; grid-template-columns:1.3fr 88px 100px auto; gap:6px; align-items:center;";
        row.innerHTML = `
          <input type="text" class="forge-input rc-npc-name" value="${escapeHtml(n.name || "")}" placeholder="NPC Name (e.g. Lady Lyra)" style="padding:5px 8px; font-size:12px;" />
          <select class="forge-input rc-npc-gender" aria-label="NPC Gender" style="padding:5px 6px; font-size:11.5px;">
            <option value="female" ${n.gender === "female" ? "selected" : ""}>♀ Female</option>
            <option value="male" ${n.gender !== "female" ? "selected" : ""}>♂ Male</option>
          </select>
          <select class="forge-input rc-npc-role" aria-label="NPC Role" style="padding:5px 6px; font-size:11.5px;">
            <option value="quest_giver" ${(n.role || "") === "quest_giver" ? "selected" : ""}>Quest NPC</option>
            <option value="vendor" ${(n.role || "") === "vendor" ? "selected" : ""}>Vendor</option>
            <option value="waitress" ${(n.role || "") === "waitress" ? "selected" : ""}>Waitress</option>
            <option value="guard" ${(n.role || "") === "guard" ? "selected" : ""}>Guard</option>
            <option value="patron" ${(n.role || "") === "patron" ? "selected" : ""}>Patron</option>
          </select>
          <button type="button" class="pill-btn rc-npc-del" style="border-color:var(--crimson-bright); color:#ffb3b8; padding:4px 8px;" title="Remove NPC">✕</button>
        `;
        row.querySelector(".rc-npc-name").addEventListener("input", (e) => {
          n.name = e.target.value;
          const autoG = inferUiGender(n.name, n.role, "");
          if (/\b(lady|lord|queen|king|sir|dame|barmaid|waitress)\b/i.test(n.name)) {
            n.gender = autoG;
            row.querySelector(".rc-npc-gender").value = autoG;
          }
          if (idx === 0) r.npc = n;
          drawRoomContainerCanvas(r);
          renderSelectedRoomInspector();
          syncPlanJsonView();
        });
        row.querySelector(".rc-npc-gender").addEventListener("change", (e) => {
          n.gender = e.target.value;
          drawRoomContainerCanvas(r);
          syncPlanJsonView();
        });
        row.querySelector(".rc-npc-role").addEventListener("change", (e) => {
          n.role = e.target.value;
          if (n.role === "waitress") {
            n.gender = "female";
            row.querySelector(".rc-npc-gender").value = "female";
          }
          drawRoomContainerCanvas(r);
          renderSelectedRoomInspector();
          syncPlanJsonView();
        });
        row.querySelector(".rc-npc-del").addEventListener("click", () => {
          r.npcs.splice(idx, 1);
          r.npc = r.npcs[0] || null;
          renderRoomContainerModal();
          renderSelectedRoomInspector();
          syncPlanJsonView();
        });
        npcBox.appendChild(row);
      });
    }
  }

  // 2. Render Hostile Squads in Room
  const encBox = pEl("rcEncList");
  if (encBox) {
    encBox.innerHTML = "";
    const encs = r.encounters || [];
    if (!encs.length) {
      encBox.innerHTML = `<div style="font-size:12px; color:var(--text-dim);">No hostile squads in this chamber (Safe / Exploration zone).</div>`;
    } else {
      encs.forEach((enc, idx) => {
        const row = document.createElement("div");
        row.style.cssText = "display:grid; grid-template-columns:1.5fr 68px 68px auto; gap:6px; align-items:center;";
        row.innerHTML = `
          <input type="text" class="forge-input rc-enc-name" value="${escapeHtml(enc.name || "")}" style="padding:5px 8px; font-size:12px;" />
          <input type="number" class="forge-input rc-enc-cnt" min="1" max="10" value="${Number(enc.count || 1)}" title="Enemy Count" style="padding:5px 6px; font-size:12px;" />
          <input type="number" class="forge-input rc-enc-cr" min="1" max="40" value="${Number(enc.cr || 5)}" title="Challenge Rating" style="padding:5px 6px; font-size:12px;" />
          <button type="button" class="pill-btn rc-enc-del" style="border-color:var(--crimson-bright); color:#ffb3b8; padding:4px 8px;">✕</button>
        `;
        row.querySelector(".rc-enc-name").addEventListener("input", (e) => { enc.name = e.target.value; syncPlanJsonView(); renderSelectedRoomInspector(); });
        row.querySelector(".rc-enc-cnt").addEventListener("change", (e) => { enc.count = Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1)); drawRoomContainerCanvas(r); renderSelectedRoomInspector(); syncPlanJsonView(); drawProcMap(); });
        row.querySelector(".rc-enc-cr").addEventListener("change", (e) => { enc.cr = Math.max(1, parseInt(e.target.value, 10) || 5); renderSelectedRoomInspector(); syncPlanJsonView(); });
        row.querySelector(".rc-enc-del").addEventListener("click", () => { r.encounters.splice(idx, 1); renderRoomContainerModal(); renderSelectedRoomInspector(); syncPlanJsonView(); drawProcMap(); });
        encBox.appendChild(row);
      });
    }
  }

  // 3. Render Loot Relics
  const lootBox = pEl("rcLootList");
  if (lootBox) {
    lootBox.innerHTML = "";
    (r.loot || []).forEach((lt, idx) => {
      const sp = document.createElement("span");
      sp.className = "prop-pill";
      sp.innerHTML = `💎 ${escapeHtml(lt.name || "Treasure")} <button type="button" class="pill-x">✕</button>`;
      sp.querySelector("button").addEventListener("click", () => {
        r.loot.splice(idx, 1);
        renderRoomContainerModal();
        renderSelectedRoomInspector();
        syncPlanJsonView();
      });
      lootBox.appendChild(sp);
    });
    if (!(r.loot || []).length) lootBox.innerHTML = `<span style="font-size:11.5px; color:var(--text-dim);">Ambient treasure stocked automatically on export.</span>`;
  }

  // 4. Render Objects/Placeables + Traps
  const prBox = pEl("rcPropsList");
  if (prBox) {
    prBox.innerHTML = "";
    (r.props || []).forEach((pr, idx) => {
      const sp = document.createElement("span");
      sp.className = "prop-pill";
      sp.innerHTML = `🪑 ${escapeHtml(String(pr))} <button type="button" class="pill-x">✕</button>`;
      sp.querySelector("button").addEventListener("click", () => {
        r.props.splice(idx, 1);
        renderRoomContainerModal();
        renderSelectedRoomInspector();
        syncPlanJsonView();
      });
      prBox.appendChild(sp);
    });
    (r.traps || []).forEach((tr, idx) => {
      const sp = document.createElement("span");
      sp.className = "prop-pill";
      sp.style.borderColor = "var(--crimson-bright)";
      sp.innerHTML = `⚠ ${escapeHtml(String(tr))} <button type="button" class="pill-x">✕</button>`;
      sp.querySelector("button").addEventListener("click", () => {
        r.traps.splice(idx, 1);
        renderRoomContainerModal();
        renderSelectedRoomInspector();
        syncPlanJsonView();
      });
      prBox.appendChild(sp);
    });
  }

  drawRoomContainerCanvas(r);
}

function bindRoomContainerEvents() {
  const modal = pEl("roomContainerModal");
  if (!modal) return;
  const openModal = () => {
    if (!getSelectedRoom()) return;
    modal.classList.remove("hidden");
    renderRoomContainerModal();
  };
  const closeModal = () => modal.classList.add("hidden");

  pEl("openRoomContainerBtn")?.addEventListener("click", openModal);
  pEl("rcCloseBtn")?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal(); });

  const stepRc = (delta) => {
    const rooms = procState.plan?.rooms || [];
    if (!rooms.length) return;
    const cur = Math.max(0, rooms.findIndex((x) => x.id === procState.selectedRoomId));
    procState.selectedRoomId = rooms[(cur + delta + rooms.length) % rooms.length].id;
    renderSelectedRoomInspector();
    renderRoomContainerModal();
    drawProcMap();
  };
  pEl("rcPrevRoomBtn")?.addEventListener("click", () => stepRc(-1));
  pEl("rcNextRoomBtn")?.addEventListener("click", () => stepRc(1));
  pEl("rcRoomJumpSel")?.addEventListener("change", (e) => {
    procState.selectedRoomId = e.target.value;
    renderSelectedRoomInspector();
    renderRoomContainerModal();
    drawProcMap();
  });
  pEl("rcRandomizeBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (r) { randomizeSingleRoom(r); renderRoomContainerModal(); }
  });
  pEl("rcDispersionSel")?.addEventListener("change", (e) => {
    const r = getSelectedRoom();
    if (!r) return;
    r.dispersion = e.target.value;
    if (pEl("procEditDispersion")) pEl("procEditDispersion").value = r.dispersion;
    drawRoomContainerCanvas(r);
    drawSingleRoomMiniMap(r);
    syncPlanJsonView();
  });
  pEl("rcAddNpcBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    if (!Array.isArray(r.npcs)) r.npcs = [];
    r.npcs.push({ name: "Lady Seraphina", gender: "female", role: "quest_giver", faction: 2, xOffset: 0.0, yOffset: 0.0 });
    if (!r.npc) r.npc = r.npcs[0];
    renderRoomContainerModal();
    renderSelectedRoomInspector();
    syncPlanJsonView();
  });
  pEl("rcAddEncBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    r.encounters = r.encounters || [];
    const fac = procState.plan?.factions?.evilFactionName || "Cult";
    r.encounters.push({ name: `${fac} Vanguard`, template: "c_orc", cr: Number(procState.plan?.difficulty || 8), count: 3, faction: 7, behavior: "guard", spawnRule: "placed" });
    renderRoomContainerModal();
    renderSelectedRoomInspector();
    syncPlanJsonView();
    drawProcMap();
  });
  pEl("rcAddLootBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    const nm = window.prompt("Relic / Treasure Name:", "Enchanted Signet +2");
    if (!nm || !nm.trim()) return;
    r.loot = r.loot || [];
    r.loot.push({ name: nm.trim(), baseKey: "ring", enhancement: 2, value: 4500 });
    renderRoomContainerModal();
    renderSelectedRoomInspector();
    syncPlanJsonView();
  });
  pEl("rcAddPropBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    r.props = r.props || [];
    r.props.push(pEl("rcAddPropSel")?.value || "brazier");
    renderRoomContainerModal();
    renderSelectedRoomInspector();
    syncPlanJsonView();
  });
  pEl("rcAddTrapBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    r.traps = r.traps || [];
    r.traps.push("Arcane Frost Glyph");
    renderRoomContainerModal();
    renderSelectedRoomInspector();
    syncPlanJsonView();
  });

  // Drag-and-drop NPC placement on the Room Container Canvas!
  const cv = pEl("rcRoomCanvas");
  if (cv) {
    const toCanvasPt = (e) => {
      const rect = cv.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * cv.width,
        y: ((e.clientY - rect.top) / rect.height) * cv.height,
      };
    };
    cv.addEventListener("pointerdown", (e) => {
      const r = getSelectedRoom();
      if (!r || !Array.isArray(r.npcs)) return;
      const pt = toCanvasPt(e);
      _rcDragNpcIdx = -1;
      r.npcs.forEach((n, idx) => {
        if (Math.hypot(pt.x - (n._canvasX || 0), pt.y - (n._canvasY || 0)) <= 16) {
          _rcDragNpcIdx = idx;
        }
      });
      if (_rcDragNpcIdx >= 0) {
        cv.style.cursor = "grabbing";
        cv.setPointerCapture(e.pointerId);
      }
    });
    cv.addEventListener("pointermove", (e) => {
      if (_rcDragNpcIdx < 0) return;
      const r = getSelectedRoom();
      if (!r || !r.npcs?.[_rcDragNpcIdx]) return;
      const pt = toCanvasPt(e);
      const pad = 20, rw = cv.width - pad * 2, rh = cv.height - pad * 2;
      const xOff = Math.max(-7.5, Math.min(7.5, ((pt.x - (pad + rw / 2)) / (rw / 2 - 26)) * 8.0));
      const yOff = Math.max(-5.5, Math.min(5.5, -((pt.y - (pad + rh / 2)) / (rh / 2 - 26)) * 6.0));
      const n = r.npcs[_rcDragNpcIdx];
      n.xOffset = Math.round(xOff * 10) / 10;
      n.yOffset = Math.round(yOff * 10) / 10;
      if (pEl("rcDragReadout")) pEl("rcDragReadout").textContent = `${n.name}: (${n.xOffset > 0 ? "+" : ""}${n.xOffset}m, ${n.yOffset > 0 ? "+" : ""}${n.yOffset}m)`;
      drawRoomContainerCanvas(r);
    });
    const endRcDrag = () => {
      if (_rcDragNpcIdx >= 0) {
        _rcDragNpcIdx = -1;
        cv.style.cursor = "grab";
        syncPlanJsonView();
      }
    };
    cv.addEventListener("pointerup", endRcDrag);
    cv.addEventListener("pointercancel", endRcDrag);
  }
}

window.addEventListener("DOMContentLoaded", bindRoomContainerEvents);

// ==================== NWN2 DIRECTORY PICKER & AUTO-DETECT (v2.14.0) ====================
async function refreshNwn2PathsUi() {
  try {
    const st = await apiGet("/api/settings/paths");
    if (pEl("settingsNwn2RootInput")) pEl("settingsNwn2RootInput").value = st.nwn2Root || "";
    if (pEl("settingsNwn2DataInput")) pEl("settingsNwn2DataInput").value = st.nwn2DataDir || "";
    const rStat = pEl("settingsRootStatus");
    if (rStat) {
      rStat.textContent = st.nwn2RootExists ? `✓ Found (${st.userModuleCount} modules)` : "✕ Folder Not Found";
      rStat.style.color = st.nwn2RootExists ? "#86efac" : "#ffb3b8";
    }
    const dStat = pEl("settingsDataStatus");
    if (dStat) {
      dStat.textContent = st.nwn2DataDirExists ? "✓ Game Assets Ready" : "✕ Game Folder Not Found";
      dStat.style.color = st.nwn2DataDirExists ? "#86efac" : "#ffb3b8";
    }
    const badge = pEl("settingsPathsBadge");
    if (badge) {
      if (st.nwn2RootExists && st.nwn2DataDirExists) {
        badge.textContent = "✓ Both Folders Verified";
        badge.className = "tag-safe";
      } else {
        badge.textContent = "⚠ Select Missing Folder";
        badge.className = "tag-warn";
      }
    }
    if (pEl("rootPathDisplay") && st.nwn2Root) {
      pEl("rootPathDisplay").title = `NWN2 Root: ${st.nwn2Root}`;
    }
  } catch (err) {
    console.warn("refreshNwn2PathsUi:", err);
  }
}

function bindNwn2PathsSettings() {
  refreshNwn2PathsUi();

  pEl("settingsBrowseRootBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/settings/browse-folder", {
        title: "Select your Neverwinter Nights 2 Documents folder (contains localvault / saves / modules)",
        initialDir: pEl("settingsNwn2RootInput")?.value || "",
      });
      if (res.path && pEl("settingsNwn2RootInput")) {
        pEl("settingsNwn2RootInput").value = res.path;
        showToast(`Selected Documents folder: ${res.path} — click Save & Apply Paths!`);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  });

  pEl("settingsBrowseDataBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/settings/browse-folder", {
        title: "Select your NWN2 Enhanced Edition install folder (or its Data subfolder)",
        initialDir: pEl("settingsNwn2DataInput")?.value || "",
      });
      if (res.path && pEl("settingsNwn2DataInput")) {
        pEl("settingsNwn2DataInput").value = res.path;
        showToast(`Selected Game folder: ${res.path} — click Save & Apply Paths!`);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  });

  pEl("settingsAutoDetectPathsBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/settings/autodetect", {});
      if (res.nwn2Root && pEl("settingsNwn2RootInput")) pEl("settingsNwn2RootInput").value = res.nwn2Root;
      if (res.nwn2DataDir && pEl("settingsNwn2DataInput")) pEl("settingsNwn2DataInput").value = res.nwn2DataDir;
      showToast(
        res.nwn2RootExists || res.nwn2DataDirExists
          ? "🔍 Auto-detected NWN2 folders — click Save & Apply Paths to lock them in!"
          : "Could not auto-find NWN2 folders on this PC — click 📂 Browse to choose manually.",
        !(res.nwn2RootExists || res.nwn2DataDirExists)
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });

  pEl("settingsSavePathsBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/settings/paths", {
        nwn2Root: pEl("settingsNwn2RootInput")?.value.trim() || "",
        nwn2DataDir: pEl("settingsNwn2DataInput")?.value.trim() || "",
      });
      await refreshNwn2PathsUi();
      try { await loadProceduralModulesList(); } catch (_) {}
      showToast(`💾 Saved NWN2 paths! Modules folder ready (${res.userModuleCount} modules).`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

window.addEventListener("DOMContentLoaded", bindNwn2PathsSettings);

// ==================== PROJECT FILE OPEN / SAVE & COMMIT CAST TO MAP (v2.15.0) ====================
function bindProjectFileControls() {
  // 💾 Save complete 4-stage project directly into NWN2 modules/ via native Windows Save dialog
  pEl("procSaveProjectBtn")?.addEventListener("click", saveForgeProject);
  async function saveForgeProject() {
    const plan = procState.plan ? JSON.parse(JSON.stringify(procState.plan)) : {
      schemaVersion: "1.0",
      mode: "dungeon",
      rooms: [],
      edges: [],
    };
    plan.moduleName = pEl("procModuleFolder")?.value.trim() || pEl("procTheme")?.value.trim() || plan.moduleName || "Untitled Dungeon";
    plan.moduleFolder = pEl("procModuleFolder")?.value.trim() || plan.moduleName;
    plan.theme = pEl("procTheme")?.value.trim() || plan.theme || "";
    plan.storyHooks = pEl("procHooks")?.value.trim() || plan.storyHooks || "";
    plan.worldKind = pEl("wizWorldKind")?.value || plan.worldKind || "dungeon";
    plan.difficulty = parseInt(pEl("wizTargetLvl")?.value || "8", 10) || 8;
    plan.dramatisPersonae = JSON.parse(JSON.stringify(procState.dramatisPersonae || []));
    plan.savedAt = new Date().toISOString();

    try {
      const res = await apiPost("/api/procedural/project/save", { plan });
      if (res.cancelled) return "Save cancelled";
      const message = "Saved " + res.filename;
      showToast(message);
      return message;
    } catch (err) {
      const message = "Could not save project. " + err.message;
      showToast(message, true);
      return message;
    }
  }
  window.saveForgeProject = saveForgeProject;

  // 📂 Open saved .dmforge.json project directly from NWN2 modules/ via native Windows Open dialog
  pEl("procOpenProjectBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/procedural/project/open", {});
      if (res.cancelled) return;
      const loaded = res.plan;
      if (!loaded || !Array.isArray(loaded.rooms)) {
        throw new Error("Selected file is not a valid DM Forge project (.dmforge.json).");
      }
      applyPlanToFullStudioUi(loaded, loaded.moduleFolder || loaded.moduleName || "");
      setAiProgress(5, 5, `Opened "${loaded.moduleName || res.filename}" (${loaded.rooms.length} chambers) — edit any stage 01–04!`, "done");
      showToast(`📂 Opened "${res.filename}" across all 4 stages!`);
    } catch (err) {
      showToast(`Could not open project: ${err.message}`, true);
    }
  });

  // ✓ Commit Stage 02 Cast & Dialogues directly into existing Stage 03 Map (without regenerating layout!)
  pEl("commitCastToMapBtn")?.addEventListener("click", () => {
    if (!procState.plan || !(procState.plan.rooms || []).length) {
      showToast("Generate or load a map first, then commit cast & dialogue updates to it!", true);
      return;
    }
    const rooms = procState.plan.rooms;
    rooms.forEach((rm) => { rm.npcs = []; rm.npc = null; });
    (procState.dramatisPersonae || []).forEach((cn) => {
      const rIdx = Math.max(0, Math.min(rooms.length - 1, (parseInt(cn.roomIndex, 10) || 1) - 1));
      const role = String(cn.role || "quest_giver").toLowerCase();
      const fac = role === "vendor" ? 3 : role === "guard" ? 4 : role === "quest_giver" ? 5 : 2;
      const npcObj = {
        name: cn.name || "Dungeon NPC",
        role,
        gender: cn.gender || inferUiGender(cn.name, role),
        faction: fac,
        triggerMode: cn.triggerMode || "on_click",
        dialogue: cn.dialogue || (cn.greeting ? { greeting: cn.greeting, choices: [] } : null),
      };
      rooms[rIdx].npcs.push(npcObj);
      if (!rooms[rIdx].npc) rooms[rIdx].npc = npcObj;
    });
    const villain = pEl("wizVillainName")?.value.trim();
    if (villain && rooms[rooms.length - 1]?.encounters?.length) {
      rooms[rooms.length - 1].encounters[0].name = villain;
    }
    procState.plan.storyHooks = pEl("procHooks")?.value.trim() || procState.plan.storyHooks;
    procState.plan.dramatisPersonae = JSON.parse(JSON.stringify(procState.dramatisPersonae || []));
    renderSelectedRoomInspector();
    syncPlanJsonView();
    drawProcMap();
    showToast(`✓ Committed ${(procState.dramatisPersonae || []).length} NPC(s) & updated dialogues to your Stage 03 map!`);
  });
}

window.addEventListener("DOMContentLoaded", bindProjectFileControls);

// ==================== CAMPAIGN & WORLD MAP PINBOARD UI (v3.1.0) ====================
const worldCampState = {
  mapImageData: "",
  mapImageObj: null,
  pins: [],      // { id, name, worldKind, xPct, yPct, wPct?, hPct?, description, linkedModule }
  routes: [],    // { fromId, toId }
  toolMode: "draw", // "draw" | "move" | "connect"
  connectMode: false,
  connectFromId: null,
  dragPinId: null,
  drawStart: null, // { xPct, yPct }
  drawCur: null,   // { xPct, yPct }
  availableMods: [],
};

function drawWorldMapPinboard() {
  const cv = pEl("worldMapCanvas");
  if (!cv) return;
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0e0c16";
  ctx.fillRect(0, 0, W, H);

  if (worldCampState.mapImageObj) {
    ctx.drawImage(worldCampState.mapImageObj, 0, 0, W, H);
    ctx.fillStyle = "rgba(8, 7, 14, 0.16)";
    ctx.fillRect(0, 0, W, H);
  } else {
    // Subtle parchment grid backdrop before an image is uploaded
    ctx.strokeStyle = "rgba(217, 174, 95, 0.12)";
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 40; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.fillStyle = "rgba(242, 207, 132, 0.55)";
    ctx.font = "600 14px Cinzel, Segoe UI, serif";
    ctx.textAlign = "center";
    ctx.fillText("Upload a Fantasy World Map Image (PNG/JPG) — or click anywhere to drop World Pins", W / 2, H / 2);
  }

  // Draw dotted golden travel routes between connected pins
  const pinById = new Map(worldCampState.pins.map((p) => [p.id, p]));
  ctx.strokeStyle = "#fde047";
  ctx.lineWidth = 2.4;
  ctx.setLineDash([6, 5]);
  for (const rt of worldCampState.routes) {
    const a = pinById.get(rt.fromId);
    const b = pinById.get(rt.toId);
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo((a.xPct / 100) * W, (a.yPct / 100) * H);
    ctx.lineTo((b.xPct / 100) * W, (b.yPct / 100) * H);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Draw translucent painted module region boxes/zones ON TOP of the world map overlay!
  for (const p of worldCampState.pins) {
    if (p.wPct && p.hPct && p.wPct >= 2.0 && p.hPct >= 2.0) {
      const rx = ((p.xPct - p.wPct / 2) / 100) * W;
      const ry = ((p.yPct - p.hPct / 2) / 100) * H;
      const rw = (p.wPct / 100) * W;
      const rh = (p.hPct / 100) * H;
      const fillCol = p.worldKind === "city"
        ? "rgba(234, 179, 8, 0.22)"
        : p.worldKind === "outdoor"
          ? "rgba(34, 197, 94, 0.22)"
          : "rgba(220, 38, 38, 0.24)";
      const strokeCol = p.worldKind === "city" ? "#fde047" : p.worldKind === "outdoor" ? "#4ade80" : "#f87171";
      ctx.fillStyle = fillCol;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = p.linkedModule ? "#86efac" : strokeCol;
      ctx.lineWidth = p.linkedModule ? 2.4 : 1.8;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
    }
  }

  // Live rubber-band preview while user is dragging to draw a new module region on the map overlay!
  if (worldCampState.drawStart && worldCampState.drawCur) {
    const x1 = (worldCampState.drawStart.xPct / 100) * W;
    const y1 = (worldCampState.drawStart.yPct / 100) * H;
    const x2 = (worldCampState.drawCur.xPct / 100) * W;
    const y2 = (worldCampState.drawCur.yPct / 100) * H;
    ctx.fillStyle = "rgba(85, 214, 235, 0.2)";
    ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    ctx.strokeStyle = "#55d6eb";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    ctx.setLineDash([]);
  }

  // Draw pins (🏘 Gold = City, 🏰 Crimson = Dungeon, 🌲 Emerald = Outdoor)
  for (const p of worldCampState.pins) {
    const px = (p.xPct / 100) * W;
    const py = (p.yPct / 100) * H;
    const isConnSrc = worldCampState.connectFromId === p.id;
    const col = p.worldKind === "city" ? "#eab308" : p.worldKind === "outdoor" ? "#22c55e" : "#dc2626";
    const ico = p.worldKind === "city" ? "🏘" : p.worldKind === "outdoor" ? "🌲" : "🏰";

    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(px, py, isConnSrc ? 13 : 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isConnSrc ? "#55d6eb" : p.linkedModule ? "#86efac" : "#fff8e7";
    ctx.lineWidth = isConnSrc || p.linkedModule ? 3 : 2;
    ctx.stroke();

    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(ico, px, py + 4);

    // Label pill
    const lbl = p.linkedModule ? `${p.name} ✓` : p.name;
    ctx.font = "700 10.5px Segoe UI, sans-serif";
    const tw = ctx.measureText(lbl).width + 10;
    ctx.fillStyle = "rgba(12, 10, 18, 0.86)";
    ctx.fillRect(px - tw / 2, py - 27, tw, 15);
    ctx.strokeStyle = p.linkedModule ? "#4ade80" : "rgba(217, 174, 95, 0.55)";
    ctx.lineWidth = 1;
    ctx.strokeRect(px - tw / 2, py - 27, tw, 15);
    ctx.fillStyle = "#fff8e7";
    ctx.fillText(lbl, px, py - 16);
  }
}

function renderWorldPinsAndPortals() {
  const box = pEl("worldPinsList");
  if (box) {
    box.innerHTML = "";
    if (!worldCampState.pins.length) {
      box.innerHTML = `<span style="color:var(--text-dim);">Upload a world map and click on any City, Citadel, or Forest to pin it — then link or click <strong>⚡ Forge</strong> to build it!</span>`;
    } else {
      worldCampState.pins.forEach((p, idx) => {
        const row = document.createElement("div");
        row.style.cssText = "padding:6px 8px; border-radius:8px; background:rgba(28,24,40,0.9); border:1px solid rgba(217,174,95,0.28); display:flex; flex-direction:column; gap:5px;";
        const modOpts = [`<option value="">— Not linked to a module yet —</option>`]
          .concat(worldCampState.availableMods.map((m) => `<option value="${escapeHtml(m.folder)}" ${p.linkedModule === m.folder ? "selected" : ""}>${escapeHtml(m.folder)}</option>`))
          .join("");
        row.innerHTML = `
          <div style="display:flex; gap:5px; align-items:center;">
            <input type="text" class="forge-input wp-name" value="${escapeHtml(p.name)}" style="flex:1; padding:3px 6px; font-size:12px; font-weight:700;" />
            <select class="forge-input wp-kind" style="width:94px; padding:3px 4px; font-size:11px;">
              <option value="city" ${p.worldKind === "city" ? "selected" : ""}>🏘 City</option>
              <option value="dungeon" ${p.worldKind === "dungeon" ? "selected" : ""}>🏰 Dungeon</option>
              <option value="outdoor" ${p.worldKind === "outdoor" ? "selected" : ""}>🌲 Outdoor</option>
            </select>
            <button type="button" class="pill-btn wp-forge" style="padding:2px 7px; font-size:11px; border-color:var(--gold); color:var(--gold-bright);" title="Jump to Stage 01/02 pre-filled to forge this exact City, Dungeon, or Wilderness!">${p.linkedModule ? "📂 Edit" : "⚡ Forge"}</button>
            <button type="button" class="pill-x wp-del" title="Remove pin">✕</button>
          </div>
          <select class="forge-input wp-mod" style="padding:3px 6px; font-size:11.5px;">${modOpts}</select>
        `;
        row.querySelector(".wp-name").addEventListener("input", (e) => { p.name = e.target.value; drawWorldMapPinboard(); renderWorldPortalsList(); });
        row.querySelector(".wp-kind").addEventListener("change", (e) => { p.worldKind = e.target.value; drawWorldMapPinboard(); });
        row.querySelector(".wp-mod").addEventListener("change", (e) => {
          p.linkedModule = e.target.value;
          // Auto-check the linked module in the stitch checklist!
          if (p.linkedModule) {
            document.querySelectorAll(".stitch-mod-chk").forEach((chk) => {
              if (chk.value === p.linkedModule) chk.checked = true;
            });
          }
          drawWorldMapPinboard();
          renderWorldPortalsList();
        });
        row.querySelector(".wp-forge").addEventListener("click", async () => {
          worldCampState.activeForgePinId = p.id;
          const retBar = pEl("procAtlasReturnBar");
          if (retBar) {
            retBar.classList.remove("hidden");
            if (pEl("procAtlasReturnText")) {
              pEl("procAtlasReturnText").textContent = `🗺️ Forging World Atlas Zone: "${p.name}" (${(p.worldKind || "dungeon").toUpperCase()}) — Export to auto-link on your World Map!`;
            }
          }
          if (typeof window.switchForgeModule === "function") {
            window.switchForgeModule("procedural-studio");
          }
          if (p.linkedModule) {
            try {
              const res = await apiGet(`/api/procedural/modules/plan?folder=${encodeURIComponent(p.linkedModule)}`);
              applyPlanToFullStudioUi(res.plan, p.linkedModule);
              goToLcarsStage(3);
              showToast(`📂 Opened linked module "${p.linkedModule}" in Procedural Studio Stage 03!`);
              return;
            } catch (_) {}
          }
          if (pEl("wizWorldKind")) pEl("wizWorldKind").value = p.worldKind || "dungeon";
          if (pEl("procTheme")) pEl("procTheme").value = p.name;
          if (pEl("procModuleFolder")) pEl("procModuleFolder").value = p.name;
          if (pEl("procHooks")) {
            pEl("procHooks").value = p.description || `### The Premise: ${p.name}\n\nPart of the "${pEl("stitchCampaignName")?.value || "World"}" campaign. Build this ${p.worldKind} zone for players to explore, battle faction forces, and connect back into the overarching world map.`;
            pEl("procHooks").dispatchEvent(new Event("input", { bubbles: true }));
          }
          goToLcarsStage(2);
          showToast(`⚡ Ready to forge ${(p.worldKind || "dungeon").toUpperCase()} "${p.name}" — tune settings and click Generate 2D Map!`);
        });
        row.querySelector(".wp-del").addEventListener("click", () => {
          worldCampState.routes = worldCampState.routes.filter((rt) => rt.fromId !== p.id && rt.toId !== p.id);
          worldCampState.pins.splice(idx, 1);
          renderWorldPinsAndPortals();
          drawWorldMapPinboard();
        });
        box.appendChild(row);
      });
    }
  }
  renderWorldPortalsList();
}

function renderWorldPortalsList() {
  const pBox = pEl("stitchPortalsList");
  if (!pBox) return;
  const pinById = new Map(worldCampState.pins.map((p) => [p.id, p]));
  if (!worldCampState.routes.length) {
    pBox.innerHTML = `<span style="font-size:11.5px; color:var(--text-dim);">Auto-chains checked modules sequentially, or use <strong>🔗 Connect Portals</strong> on the World Map above.</span>`;
    return;
  }
  pBox.innerHTML = "";
  worldCampState.routes.forEach((rt, idx) => {
    const a = pinById.get(rt.fromId);
    const b = pinById.get(rt.toId);
    if (!a || !b) return;
    const sp = document.createElement("span");
    sp.className = "prop-pill";
    sp.innerHTML = `🔗 ${escapeHtml(a.name)} ↔ ${escapeHtml(b.name)} <button type="button" class="pill-x">✕</button>`;
    sp.querySelector("button").addEventListener("click", () => {
      worldCampState.routes.splice(idx, 1);
      renderWorldPortalsList();
      drawWorldMapPinboard();
    });
    pBox.appendChild(sp);
  });
}

function renderWorldStitcherModuleList(mods) {
  const listEl = pEl("stitchModuleCheckList");
  const startSel = pEl("stitchStartModuleSel");
  if (!listEl || !startSel) return;
  const usable = (mods || []).filter((m) => !m.protected);
  worldCampState.availableMods = usable;
  if (!usable.length) {
    listEl.innerHTML = `<span style="font-size:12px; color:var(--text-dim);">Export at least 2 Dungeons, Cities, or Outdoor Wildernesses first to stitch them into a unified campaign!</span>`;
    startSel.innerHTML = "";
    renderWorldPinsAndPortals();
    return;
  }
  const prevChecked = new Set(Array.from(document.querySelectorAll(".stitch-mod-chk:checked")).map((c) => c.value));
  const prevStart = startSel.value;
  listEl.innerHTML = "";
  startSel.innerHTML = "";
  usable.forEach((m) => {
    const lbl = document.createElement("label");
    lbl.className = "prop-pill";
    lbl.style.cssText = "cursor:pointer; display:inline-flex; align-items:center; gap:6px; padding:4px 10px;";
    const isChk = prevChecked.has(m.folder) || worldCampState.pins.some((p) => p.linkedModule === m.folder);
    lbl.innerHTML = `<input type="checkbox" class="stitch-mod-chk" value="${escapeHtml(m.folder)}" ${isChk ? "checked" : ""} /> <span>${escapeHtml(m.folder)}</span> <em style="opacity:0.7;">(${m.areas}a)</em>`;
    listEl.appendChild(lbl);

    const opt = document.createElement("option");
    opt.value = m.folder;
    opt.textContent = m.folder;
    startSel.appendChild(opt);
  });
  if (prevStart && usable.some((m) => m.folder === prevStart)) startSel.value = prevStart;
  renderWorldPinsAndPortals();
  drawWorldMapPinboard();
}

function bindWorldStitcherEvents() {
  // Upload illustrated fantasy world map image (like The Obsidian Citadels)
  pEl("worldMapImgInput")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      worldCampState.mapImageData = String(reader.result || "");
      const img = new Image();
      img.onload = () => {
        worldCampState.mapImageObj = img;
        drawWorldMapPinboard();
        showToast(`🗺️ Loaded world map "${file.name}" — click on any location to drop pins or click ✦ AI Scan Map Labels!`);
      };
      img.src = worldCampState.mapImageData;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  // AI Vision-LLM Scan of uploaded World Map
  pEl("worldMapAiScanBtn")?.addEventListener("click", async () => {
    if (!worldCampState.mapImageData) {
      showToast("Upload a fantasy world map image first!", true);
      return;
    }
    const btn = pEl("worldMapAiScanBtn");
    btn.disabled = true;
    btn.textContent = "✦ Scanning Map...";
    try {
      const res = await apiPost("/api/world/scan-map", {
        imageData: worldCampState.mapImageData,
        aiConfig: collectAiConfig(),
      });
      if (!res.ok) {
        showToast(res.error || "Vision scan failed.", true);
        return;
      }
      if (res.campaignName && pEl("stitchCampaignName")) pEl("stitchCampaignName").value = res.campaignName;
      worldCampState.pins = res.pins || [];
      const byName = new Map(worldCampState.pins.map((p) => [p.name.toLowerCase(), p.id]));
      worldCampState.routes = [];
      for (const rt of res.routes || []) {
        const a = byName.get(String(rt.from || "").toLowerCase());
        const b = byName.get(String(rt.to || "").toLowerCase());
        if (a && b && a !== b) worldCampState.routes.push({ fromId: a, toId: b });
      }
      renderWorldPinsAndPortals();
      drawWorldMapPinboard();
      showToast(`✦ AI Vision detected ${worldCampState.pins.length} locations & ${worldCampState.routes.length} routes on your world map!`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "✦ AI Scan Map Labels";
    }
  });

  // World Map Overlay Tool Mode Switcher (✏️ Draw/Pin | ✋ Drag Pins | 🔗 Connect Portals)
  const setWorldTool = (mode) => {
    worldCampState.toolMode = mode;
    worldCampState.connectMode = mode === "connect";
    worldCampState.connectFromId = null;
    worldCampState.dragPinId = null;
    worldCampState.drawStart = null;
    worldCampState.drawCur = null;
    pEl("worldPinDrawBtn")?.classList.toggle("active", mode === "draw");
    pEl("worldPinMoveBtn")?.classList.toggle("active", mode === "move");
    pEl("worldPinConnectBtn")?.classList.toggle("active", mode === "connect");
    const cv = pEl("worldMapCanvas");
    if (cv) cv.style.cursor = mode === "move" ? "grab" : mode === "connect" ? "pointer" : "crosshair";
    if (pEl("worldMapStatusLbl")) {
      pEl("worldMapStatusLbl").textContent =
        mode === "connect"
          ? "🔗 Portal Mode: Click Pin A, then Pin B to connect!"
          : mode === "move"
            ? "✋ Drag Mode: Grab any pin/zone to move it on the map overlay."
            : "✏️ Draw Mode: Click to drop a Pin, or click-and-drag to draw a Module Region!";
    }
    drawWorldMapPinboard();
  };
  pEl("worldPinDrawBtn")?.addEventListener("click", () => setWorldTool("draw"));
  pEl("worldPinMoveBtn")?.addEventListener("click", () => setWorldTool("move"));
  pEl("worldPinConnectBtn")?.addEventListener("click", () => setWorldTool(worldCampState.toolMode === "connect" ? "draw" : "connect"));

  // Interactive Map Overlay: Click-to-Pin, Click-and-Drag to Draw Module Region, Drag-to-Move, or Connect Portals!
  const wcv = pEl("worldMapCanvas");
  if (wcv) {
    const evToPct = (e) => {
      const rect = wcv.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * wcv.width;
      const my = ((e.clientY - rect.top) / rect.height) * wcv.height;
      return {
        mx,
        my,
        xPct: Math.max(2, Math.min(98, (mx / wcv.width) * 100)),
        yPct: Math.max(2, Math.min(98, (my / wcv.height) * 100)),
      };
    };

    wcv.addEventListener("pointerdown", (e) => {
      const { mx, my, xPct, yPct } = evToPct(e);
      const hit = worldCampState.pins.find((p) => Math.hypot(mx - (p.xPct / 100) * wcv.width, my - (p.yPct / 100) * wcv.height) <= 18);

      if (worldCampState.toolMode === "connect") {
        if (!hit) return;
        if (!worldCampState.connectFromId) {
          worldCampState.connectFromId = hit.id;
          drawWorldMapPinboard();
        } else if (worldCampState.connectFromId !== hit.id) {
          worldCampState.routes.push({ fromId: worldCampState.connectFromId, toId: hit.id });
          worldCampState.connectFromId = null;
          renderWorldPortalsList();
          drawWorldMapPinboard();
        }
        return;
      }

      if (worldCampState.toolMode === "move" || hit) {
        if (hit) {
          worldCampState.dragPinId = hit.id;
          wcv.style.cursor = "grabbing";
          wcv.setPointerCapture(e.pointerId);
        }
        return;
      }

      // Draw Mode: start click-or-drag region on the map overlay!
      worldCampState.drawStart = { xPct, yPct };
      worldCampState.drawCur = { xPct, yPct };
      wcv.setPointerCapture(e.pointerId);
      drawWorldMapPinboard();
    });

    wcv.addEventListener("pointermove", (e) => {
      const { xPct, yPct } = evToPct(e);
      if (worldCampState.dragPinId) {
        const p = worldCampState.pins.find((x) => x.id === worldCampState.dragPinId);
        if (p) {
          p.xPct = Math.round(xPct * 10) / 10;
          p.yPct = Math.round(yPct * 10) / 10;
          drawWorldMapPinboard();
        }
        return;
      }
      if (worldCampState.drawStart) {
        worldCampState.drawCur = { xPct, yPct };
        drawWorldMapPinboard();
      }
    });

    const finishWorldMapPointer = () => {
      if (worldCampState.dragPinId) {
        worldCampState.dragPinId = null;
        wcv.style.cursor = worldCampState.toolMode === "move" ? "grab" : "crosshair";
        return;
      }
      if (worldCampState.drawStart && worldCampState.drawCur) {
        const s = worldCampState.drawStart;
        const c = worldCampState.drawCur;
        worldCampState.drawStart = null;
        worldCampState.drawCur = null;
        const wPct = Math.round(Math.abs(c.xPct - s.xPct) * 10) / 10;
        const hPct = Math.round(Math.abs(c.yPct - s.yPct) * 10) / 10;
        const cxPct = Math.round(((s.xPct + c.xPct) / 2) * 10) / 10;
        const cyPct = Math.round(((s.yPct + c.yPct) / 2) * 10) / 10;
        const kind = pEl("worldPinKindSel")?.value || "dungeon";
        const defName = kind === "city" ? `Town ${worldCampState.pins.length + 1}` : kind === "outdoor" ? `Wilds ${worldCampState.pins.length + 1}` : `Citadel ${worldCampState.pins.length + 1}`;
        const nm = window.prompt(`Name this ${kind.toUpperCase()} ${wPct >= 3 ? "region" : "location"}:`, defName);
        if (nm && nm.trim()) {
          worldCampState.pins.push({
            id: `pin_${Date.now().toString().slice(-4)}_${worldCampState.pins.length + 1}`,
            name: nm.trim(),
            worldKind: kind,
            xPct: cxPct,
            yPct: cyPct,
            wPct: wPct >= 3.0 ? wPct : 0,
            hPct: hPct >= 3.0 ? hPct : 0,
            description: "",
            linkedModule: "",
          });
          renderWorldPinsAndPortals();
        }
        drawWorldMapPinboard();
      }
    };
    wcv.addEventListener("pointerup", finishWorldMapPointer);
    wcv.addEventListener("pointercancel", finishWorldMapPointer);
  }

  // 💾 Save Campaign Project (.campaign.json in NWN2 modules/)
  pEl("saveCampaignBtn")?.addEventListener("click", async () => {
    const checked = Array.from(document.querySelectorAll(".stitch-mod-chk:checked")).map((c) => c.value);
    const campaign = {
      schemaVersion: "3.1",
      campaignName: pEl("stitchCampaignName")?.value.trim() || "Forged Realms Campaign",
      startModule: pEl("stitchStartModuleSel")?.value || checked[0] || "",
      modules: checked,
      pins: worldCampState.pins,
      routes: worldCampState.routes,
      mapImageData: worldCampState.mapImageData || "",
      savedAt: new Date().toISOString(),
    };
    try {
      const res = await apiPost("/api/world/campaign/save", { campaign });
      if (res.cancelled) return;
      showToast(`💾 Saved World Campaign "${res.filename}" in your NWN2 modules/ folder!`);
    } catch (err) {
      showToast(`Could not save campaign: ${err.message}`, true);
    }
  });

  // 📂 Open Campaign Project (.campaign.json or campaign_manifest.json from NWN2 modules/)
  pEl("openCampaignBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/world/campaign/open", {});
      if (res.cancelled) return;
      const c = res.campaign || {};
      if (c.campaignName && pEl("stitchCampaignName")) pEl("stitchCampaignName").value = c.campaignName;
      worldCampState.pins = Array.isArray(c.pins) ? c.pins : [];
      worldCampState.routes = Array.isArray(c.routes) ? c.routes : [];
      worldCampState.mapImageData = c.mapImageData || "";
      if (worldCampState.mapImageData) {
        const img = new Image();
        img.onload = () => { worldCampState.mapImageObj = img; drawWorldMapPinboard(); };
        img.src = worldCampState.mapImageData;
      } else {
        worldCampState.mapImageObj = null;
      }
      const modSet = new Set(c.modules || []);
      document.querySelectorAll(".stitch-mod-chk").forEach((chk) => { chk.checked = modSet.has(chk.value); });
      if (c.startModule && pEl("stitchStartModuleSel")) pEl("stitchStartModuleSel").value = c.startModule;
      renderWorldPinsAndPortals();
      drawWorldMapPinboard();
      showToast(`📂 Opened World Campaign "${c.campaignName || res.filename}" (${worldCampState.pins.length} pins, ${(c.modules || []).length} modules)!`);
    } catch (err) {
      showToast(`Could not open campaign: ${err.message}`, true);
    }
  });

  // 🗺️ Stitch Unified NWN2 Campaign Module
  pEl("stitchCampaignBtn")?.addEventListener("click", async () => {
    const checked = new Set(Array.from(document.querySelectorAll(".stitch-mod-chk:checked")).map((c) => c.value));
    worldCampState.pins.forEach((p) => { if (p.linkedModule) checked.add(p.linkedModule); });
    const modList = Array.from(checked);
    if (modList.length < 2) {
      showToast("Link or check at least 2 exported modules below to stitch into a unified campaign!", true);
      return;
    }
    // Convert pin routes to explicit module-to-module portals!
    const pinById = new Map(worldCampState.pins.map((p) => [p.id, p]));
    const portals = [];
    for (const rt of worldCampState.routes) {
      const a = pinById.get(rt.fromId);
      const b = pinById.get(rt.toId);
      if (a?.linkedModule && b?.linkedModule && a.linkedModule !== b.linkedModule) {
        portals.push({ from: a.linkedModule, to: b.linkedModule, label: "" });
      }
    }
    const btn = pEl("stitchCampaignBtn");
    btn.disabled = true;
    btn.textContent = "🗺️ Stitching Campaign...";
    try {
      const res = await apiPost("/api/world/stitch", {
        campaignName: pEl("stitchCampaignName")?.value.trim() || "Forged Realms Campaign",
        modules: modList,
        startModule: pEl("stitchStartModuleSel")?.value || modList[0],
        portals,
      });
      if (window.ForgeAudio) window.ForgeAudio.playSfx("fanfare");
      showToast(`🗺️ Stitched "${res.campaignFolder}"! (${res.modulesStitched} modules, ${res.totalAreas} areas, ${res.wiredPortals} bidirectional portals, ${res.mergedQuests} quests)`);
      await loadProceduralModulesList();
    } catch (err) {
      showToast(`Campaign Stitch failed: ${err.message}`, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "🗺️ Stitch Unified Campaign";
    }
  });
  // ↻ Refresh Modules button inside World & Campaign Atlas
  pEl("atlasRefreshModsBtn")?.addEventListener("click", async () => {
    await loadProceduralModulesList();
    renderWorldPinsAndPortals();
    drawWorldMapPinboard();
    showToast("↻ Refreshed NWN2 modules for World Atlas.");
  });
}

async function initWorldAtlas() {
  try { await loadProceduralModulesList(); } catch (_) {}
  renderWorldPinsAndPortals();
  drawWorldMapPinboard();
}
window.initWorldAtlas = initWorldAtlas;

window.addEventListener("DOMContentLoaded", bindWorldStitcherEvents);

// ============================================================================
// PROCEDURAL STUDIO v5.0.0 — REFINED GRIMOIRE ENGINE
// Undo/Redo (Phase 0.1–0.2), Seed Codex (0.3), Illuminated Helpers (3),
// Stage 02 Presets & Provenance (4), Forging Overlay & AI 20s Guard (5),
// Keyboard Accessibility & ARIA Live Region (7)
// ============================================================================
const procHistory = { undo: [], redo: [], max: 50 };
const procSeedCodex = [];
let _pfForgeController = null;
let _pfForgeTimer = null;
let _pfForgeStartTs = 0;

function _pfClonePlan(plan) {
  try {
    return typeof structuredClone === "function" ? structuredClone(plan) : JSON.parse(JSON.stringify(plan));
  } catch (_) {
    return JSON.parse(JSON.stringify(plan || {}));
  }
}

function _pfPrefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function _hexToRgba(hex, alpha) {
  const m = String(hex || "#ffd8a8").trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return `rgba(255, 216, 168, ${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function _cleanMapChamberLabel(name, theme) {
  let s = String(name || "Chamber").trim();
  if (theme) {
    const tClean = String(theme).trim();
    if (s.toLowerCase().startsWith(tClean.toLowerCase() + " - ")) {
      s = s.slice(tClean.length + 3).trim();
    }
  }
  const dashIdx = s.indexOf(" - ");
  if (dashIdx > 0 && s.length > 26) {
    s = s.slice(dashIdx + 3).trim();
  }
  return s || "Chamber";
}

function _drawChamberGlyph(ctx, archetype, cx, cy, r, color) {
  ctx.save();
  ctx.strokeStyle = color || "#f2cf84";
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const a = String(archetype || "").toLowerCase();
  ctx.beginPath();
  if (a === "entrance" || a === "gate") {
    ctx.arc(cx, cy + r * 0.15, r * 0.72, Math.PI, 0);
    ctx.moveTo(cx - r * 0.72, cy + r * 0.15);
    ctx.lineTo(cx - r * 0.72, cy + r * 0.85);
    ctx.moveTo(cx + r * 0.72, cy + r * 0.15);
    ctx.lineTo(cx + r * 0.72, cy + r * 0.85);
  } else if (a === "boss_chamber" || a === "throne_room") {
    ctx.moveTo(cx - r * 0.8, cy + r * 0.6);
    ctx.lineTo(cx - r * 0.8, cy - r * 0.35);
    ctx.lineTo(cx - r * 0.3, cy + r * 0.1);
    ctx.lineTo(cx, cy - r * 0.65);
    ctx.lineTo(cx + r * 0.3, cy + r * 0.1);
    ctx.lineTo(cx + r * 0.8, cy - r * 0.35);
    ctx.lineTo(cx + r * 0.8, cy + r * 0.6);
    ctx.closePath();
  } else if (a === "treasure_vault") {
    ctx.moveTo(cx, cy - r * 0.82);
    ctx.lineTo(cx + r * 0.78, cy);
    ctx.lineTo(cx, cy + r * 0.82);
    ctx.lineTo(cx - r * 0.78, cy);
    ctx.closePath();
  } else if (a === "wizard_lab") {
    ctx.moveTo(cx - r * 0.35, cy - r * 0.75);
    ctx.lineTo(cx + r * 0.35, cy - r * 0.75);
    ctx.moveTo(cx - r * 0.22, cy - r * 0.75);
    ctx.lineTo(cx - r * 0.22, cy - r * 0.2);
    ctx.lineTo(cx - r * 0.72, cy + r * 0.72);
    ctx.lineTo(cx + r * 0.72, cy + r * 0.72);
    ctx.lineTo(cx + r * 0.22, cy - r * 0.2);
    ctx.lineTo(cx + r * 0.22, cy - r * 0.75);
  } else if (a === "library") {
    ctx.rect(cx - r * 0.72, cy - r * 0.62, r * 1.44, r * 1.24);
    ctx.moveTo(cx, cy - r * 0.62);
    ctx.lineTo(cx, cy + r * 0.62);
  } else if (a === "armory") {
    ctx.moveTo(cx, cy - r * 0.8);
    ctx.lineTo(cx + r * 0.72, cy - r * 0.35);
    ctx.lineTo(cx + r * 0.56, cy + r * 0.45);
    ctx.lineTo(cx, cy + r * 0.85);
    ctx.lineTo(cx - r * 0.56, cy + r * 0.45);
    ctx.lineTo(cx - r * 0.72, cy - r * 0.35);
    ctx.closePath();
  } else if (a === "prison" || a === "prison_block") {
    ctx.rect(cx - r * 0.7, cy - r * 0.65, r * 1.4, r * 1.3);
    ctx.moveTo(cx - r * 0.23, cy - r * 0.65); ctx.lineTo(cx - r * 0.23, cy + r * 0.65);
    ctx.moveTo(cx + r * 0.23, cy - r * 0.65); ctx.lineTo(cx + r * 0.23, cy + r * 0.65);
  } else if (a === "shrine" || a === "rest_sanctuary") {
    ctx.moveTo(cx, cy - r * 0.8);
    ctx.quadraticCurveTo(cx + r * 0.75, cy, cx, cy + r * 0.8);
    ctx.quadraticCurveTo(cx - r * 0.75, cy, cx, cy - r * 0.8);
  } else {
    // Crossed swords for combat / trap / general chambers
    ctx.moveTo(cx - r * 0.68, cy - r * 0.68); ctx.lineTo(cx + r * 0.68, cy + r * 0.68);
    ctx.moveTo(cx + r * 0.68, cy - r * 0.68); ctx.lineTo(cx - r * 0.68, cy + r * 0.68);
  }
  ctx.stroke();
  ctx.restore();
}

// --- Phase 0.1 & 0.2: Undo / Redo Stack ---
function updateProcUndoButtons() {
  const uBtn = pEl("procUndoBtn");
  const rBtn = pEl("procRedoBtn");
  if (uBtn) {
    uBtn.disabled = procHistory.undo.length === 0;
    const top = procHistory.undo[procHistory.undo.length - 1];
    uBtn.title = top ? `Undo ${top.label} (Ctrl+Z)` : "Nothing to undo (Ctrl+Z)";
  }
  if (rBtn) {
    rBtn.disabled = procHistory.redo.length === 0;
    const top = procHistory.redo[procHistory.redo.length - 1];
    rBtn.title = top ? `Redo ${top.label} (Ctrl+Shift+Z)` : "Nothing to redo (Ctrl+Shift+Z)";
  }
}

function pushProcUndo(label = "Edit") {
  if (!procState.plan) return;
  procHistory.undo.push({
    label,
    plan: _pfClonePlan(procState.plan),
    selectedRoomId: procState.selectedRoomId,
  });
  if (procHistory.undo.length > procHistory.max) {
    procHistory.undo.shift();
  }
  procHistory.redo = [];
  updateProcUndoButtons();
}

function undoProc() {
  if (!procHistory.undo.length) return false;
  const prev = procHistory.undo.pop();
  if (procState.plan) {
    procHistory.redo.push({
      label: prev.label,
      plan: _pfClonePlan(procState.plan),
      selectedRoomId: procState.selectedRoomId,
    });
  }
  applyPlanToFullStudioUi(_pfClonePlan(prev.plan));
  procState.selectedRoomId = prev.selectedRoomId || procState.plan.rooms?.[0]?.id || null;
  renderSelectedRoomInspector();
  renderRealityBlueprintSummary(procState.plan);
  syncPlanJsonView();
  updatePfStepperSummaries();
  drawProcMap();
  updateProcUndoButtons();
  showProcMapToast(`Undid ${prev.label}.`);
  return true;
}

function redoProc() {
  if (!procHistory.redo.length) return false;
  const next = procHistory.redo.pop();
  if (procState.plan) {
    procHistory.undo.push({
      label: next.label,
      plan: _pfClonePlan(procState.plan),
      selectedRoomId: procState.selectedRoomId,
    });
  }
  applyPlanToFullStudioUi(_pfClonePlan(next.plan));
  procState.selectedRoomId = next.selectedRoomId || procState.plan.rooms?.[0]?.id || null;
  renderSelectedRoomInspector();
  renderRealityBlueprintSummary(procState.plan);
  syncPlanJsonView();
  updatePfStepperSummaries();
  drawProcMap();
  updateProcUndoButtons();
  showProcMapToast(`Redid ${next.label}.`);
  return true;
}

// --- Phase 0.2 & 5.4: Inline Map Toast Dock (bottom-left of map, 4s auto-dismiss, clears on stage switch) ---
function clearProcMapToasts() {
  const dock = pEl("procMapToastDock");
  if (dock) dock.innerHTML = "";
}

function showProcMapToast(message, opts = {}) {
  const dock = pEl("procMapToastDock");
  if (!dock) {
    showToast(message, Boolean(opts.isError));
    return;
  }
  const toast = document.createElement("div");
  toast.className = `pf-map-toast${opts.isError ? " is-error" : ""}`;
  const textSpan = document.createElement("span");
  textSpan.textContent = message;
  toast.appendChild(textSpan);

  const actions = document.createElement("div");
  actions.className = "pf-map-toast-actions";
  if (opts.undoable && procHistory.undo.length > 0) {
    const uBtn = document.createElement("button");
    uBtn.type = "button";
    uBtn.className = "pf-tool-btn pf-primary-gold";
    uBtn.style.padding = "3px 9px";
    uBtn.textContent = "Undo";
    uBtn.addEventListener("click", () => {
      toast.remove();
      undoProc();
    });
    actions.appendChild(uBtn);
  }
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "pf-tool-btn";
  closeBtn.style.padding = "2px 6px";
  closeBtn.setAttribute("aria-label", "Dismiss");
  closeBtn.textContent = "✕";
  closeBtn.addEventListener("click", () => toast.remove());
  actions.appendChild(closeBtn);
  toast.appendChild(actions);

  while (dock.children.length >= 2) dock.firstElementChild.remove();
  dock.appendChild(toast);

  if (!opts.isError) {
    const ms = opts.undoable ? 6500 : 4000;
    setTimeout(() => { if (toast.parentElement) toast.remove(); }, ms);
  }
}

// --- Phase 0.3: Seed Codex (last 12 forged maps with thumbnails & pin toggle) ---
function captureSeedCodex(plan) {
  if (!plan || !plan.rooms || !plan.rooms.length) return;
  const seed = String(plan.seed ?? Math.floor(100000 + Math.random() * 899999));
  let thumbDataURL = "";
  try {
    const off = document.createElement("canvas");
    off.width = 220;
    off.height = 120;
    drawProcMapTo(off.getContext("2d"), plan, 220, 120, { labels: false, viewMode: "grid", zoom: 1.0 });
    thumbDataURL = off.toDataURL("image/png");
  } catch (_) {}

  const existingIdx = procSeedCodex.findIndex((x) => x.seed === seed);
  if (existingIdx >= 0) {
    procSeedCodex[existingIdx].plan = _pfClonePlan(plan);
    procSeedCodex[existingIdx].thumbDataURL = thumbDataURL;
    procSeedCodex[existingIdx].ts = Date.now();
  } else {
    procSeedCodex.unshift({
      seed,
      title: plan.moduleName || "Dungeon",
      roomsCount: plan.rooms.length,
      plan: _pfClonePlan(plan),
      thumbDataURL,
      pinned: false,
      ts: Date.now(),
    });
    // Trim unpinned entries beyond 12 while keeping pinned seeds!
    while (procSeedCodex.length > 12) {
      let dropIdx = -1;
      for (let i = procSeedCodex.length - 1; i >= 0; i--) {
        if (!procSeedCodex[i].pinned) { dropIdx = i; break; }
      }
      if (dropIdx >= 0) procSeedCodex.splice(dropIdx, 1);
      else break;
    }
  }
  renderSeedCodex();
}

function renderSeedCodex() {
  const strip = pEl("procSeedCodexStrip");
  if (!strip) return;
  if (!procSeedCodex.length) {
    strip.innerHTML = `<span style="font-size:12px; color:var(--pf-text-muted); padding:6px 2px;">Forge or re-roll a map to populate recent seeds.</span>`;
    return;
  }
  const activeSeed = String(procState.plan?.seed ?? "");
  strip.innerHTML = "";
  procSeedCodex.forEach((entry) => {
    const card = document.createElement("div");
    card.className = `pf-seed-card${entry.seed === activeSeed ? " active" : ""}`;
    card.title = `Restore "${entry.title}" (Seed #${entry.seed}, ${entry.roomsCount} chambers)`;
    card.innerHTML = `
      ${entry.thumbDataURL ? `<img src="${entry.thumbDataURL}" alt="Seed ${escapeHtml(entry.seed)} map thumbnail" />` : `<div style="height:58px; background:#081015; border-radius:4px;"></div>`}
      <div class="pf-seed-meta">
        <span>#${escapeHtml(entry.seed)}</span>
        <button type="button" class="pf-seed-pin${entry.pinned ? " pinned" : ""}" title="${entry.pinned ? "Unpin seed" : "Pin seed so it survives re-rolls"}" aria-label="Pin seed ${escapeHtml(entry.seed)}">${entry.pinned ? "★" : "☆"}</button>
      </div>
    `;
    card.querySelector(".pf-seed-pin").addEventListener("click", (e) => {
      e.stopPropagation();
      entry.pinned = !entry.pinned;
      renderSeedCodex();
    });
    card.addEventListener("click", () => {
      pushProcUndo(`Restore Seed #${entry.seed}`);
      applyPlanToFullStudioUi(_pfClonePlan(entry.plan));
      renderSeedCodex();
      showProcMapToast(`Restored Seed #${entry.seed} (${entry.roomsCount} chambers).`, { undoable: true });
    });
    strip.appendChild(card);
  });
}

// --- Phase 5.1 & 5.2: Forging Overlay & Staggered Reveal Animation ---
function startForgingOverlay(controller, title = "Forging Dungeon...") {
  _pfForgeController = controller;
  const ov = pEl("procForgingOverlay");
  if (!ov) return;
  ov.classList.remove("hidden");
  if (pEl("pfForgeTitle")) pEl("pfForgeTitle").textContent = title;
  _pfForgeStartTs = Date.now();
  setForgingStep(1, "Reading story & factions...");
  if (_pfForgeTimer) clearInterval(_pfForgeTimer);
  _pfForgeTimer = setInterval(() => {
    const el = pEl("pfForgeElapsed");
    if (el) el.textContent = `${((Date.now() - _pfForgeStartTs) / 1000).toFixed(1)}s · Press Esc to cancel`;
  }, 120);
}

function setForgingStep(stepNum, label) {
  const fill = pEl("pfForgeRingFill");
  if (fill) {
    const pct = Math.max(0.08, Math.min(1, stepNum / 5));
    fill.style.strokeDashoffset = String((125.66 * (1 - pct)).toFixed(2));
  }
  const list = pEl("pfForgeSteps");
  if (list) {
    list.querySelectorAll("li").forEach((li) => {
      const n = Number(li.dataset.fstep || 0);
      li.classList.toggle("done", n < stepNum);
      li.classList.toggle("active", n === stepNum);
    });
  }
  if (label && pEl("pfForgeTitle")) pEl("pfForgeTitle").textContent = label;
}

function stopForgingOverlay() {
  if (_pfForgeTimer) { clearInterval(_pfForgeTimer); _pfForgeTimer = null; }
  _pfForgeController = null;
  pEl("procForgingOverlay")?.classList.add("hidden");
}

function triggerMapRevealAnimation() {
  if (_pfPrefersReducedMotion()) {
    procState._revealPct = 1;
    drawProcMap();
    return;
  }
  const start = performance.now();
  const dur = 850;
  function tick(now) {
    const t = Math.min(1, (now - start) / dur);
    procState._revealPct = t;
    drawProcMap();
    if (t < 1) requestAnimationFrame(tick);
    else { procState._revealPct = 1; drawProcMap(); }
  }
  requestAnimationFrame(tick);
}

// --- Phase 5.3: AI Pre-Flight & 20s Timeout Guard ---
function showAiGuardBanner(msg) {
  const b = pEl("procAiGuardBanner");
  const t = pEl("procAiGuardText");
  if (t && msg) t.textContent = msg;
  if (b) b.classList.remove("hidden");
}

function hideAiGuardBanner() {
  pEl("procAiGuardBanner")?.classList.add("hidden");
}

async function ensureAiReadyOrPrompt(actionName) {
  if (!pEl("procUseAi")?.checked) return true;
  if (_aiConnected) {
    hideAiGuardBanner();
    return true;
  }
  const ok = await testLmStudioConnection({ silent: true });
  if (ok) {
    hideAiGuardBanner();
    return true;
  }
  showAiGuardBanner(`LM Studio is not reachable for "${actionName}". Click Reconnect or Switch to Offline (No AI).`);
  return false;
}

async function apiPostWithTimeout(url, body, timeoutMs = 180000, externalController = null) {
  const ctrl = externalController || new AbortController();
  const tid = setTimeout(() => ctrl.abort("timeout"), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }
    return data;
  } catch (err) {
    if (ctrl.signal.aborted && ctrl.signal.reason === "timeout") {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    if (ctrl.signal.aborted && ctrl.signal.reason === "user_cancel") {
      const ce = new Error("Cancelled by user");
      ce.name = "AbortError";
      throw ce;
    }
    throw (err instanceof Error ? err : new Error(String(err || "Request failed")));
  } finally {
    clearTimeout(tid);
  }
}

// --- Phase 2.2 & 4: Stepper Summaries, Provenance Badges & Stage 02 Preview ---
function setFieldProvenance(badgeId, prov) {
  const b = pEl(badgeId);
  if (!b) return;
  b.dataset.prov = prov;
  b.textContent = prov === "story" ? "From story" : prov === "edited" ? "Edited" : "Default";
}

function updatePfStepperSummaries() {
  const words = (pEl("procHooks")?.value || "").trim().split(/\s+/).filter(Boolean).length;
  if (pEl("pfStep1Summary")) pEl("pfStep1Summary").textContent = words > 0 ? `${words} words ready` : "Quick build or story";
  const lvl = pEl("wizTargetLvl")?.value || "8";
  if (pEl("pfStep2Summary")) pEl("pfStep2Summary").textContent = `3 factions · Lvl ${lvl}`;
  const rCnt = procState.plan?.rooms?.length || Number(pEl("wizScope")?.value || 8);
  if (pEl("pfStep3Summary")) pEl("pfStep3Summary").textContent = `${rCnt} chamber${rCnt === 1 ? "" : "s"}`;
  const modTitle = (pEl("procModuleFolder")?.value || procState.plan?.moduleName || "").trim();
  if (pEl("pfStep4Summary")) pEl("pfStep4Summary").textContent = modTitle ? modTitle.slice(0, 22) : "NWN2:EE modules/";
}

function renderStage2Preview() {
  const cv = pEl("pfStage2PreviewCanvas");
  if (!cv) return;
  const ctx = cv.getContext("2d");
  if (procState.plan && procState.plan.rooms && procState.plan.rooms.length) {
    drawProcMapTo(ctx, procState.plan, cv.width, cv.height, { labels: false, viewMode: "grid", zoom: 1.0 });
  } else {
    ctx.fillStyle = "#081015";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "rgba(217, 174, 95, 0.55)";
    ctx.font = "600 12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Click Forge This Map to generate preview", cv.width / 2, cv.height / 2);
  }
  const seedVal = (pEl("procSeed")?.value || procState.plan?.seed || "").toString().trim();
  if (pEl("pfStage2SeedTag")) pEl("pfStage2SeedTag").textContent = seedVal ? `Seed #${seedVal}` : "Seed: Auto";
  const ch = pEl("wizScope")?.value || "8";
  const foes = pEl("wizNpcCount")?.value || "20";
  const lvl = parseInt(pEl("wizTargetLvl")?.value || "8", 10) || 8;
  if (pEl("pfStage2Stats")) {
    pEl("pfStage2Stats").textContent = `${ch} chambers · ${foes} foes target · CR ${Math.max(1, lvl - 2)}–${Math.min(30, lvl + 4)}`;
  }
}

// --- Bind All v5.0.0 UI Controls & Keyboard Accessibility (Phase 7) ---
function bindRefinedGrimoireEvents() {
  // Undo / Redo toolbar buttons
  pEl("procUndoBtn")?.addEventListener("click", undoProc);
  pEl("procRedoBtn")?.addEventListener("click", redoProc);

  // Project & More dropdown menus
  const wireMenu = (btnId, menuId) => {
    const btn = pEl(btnId);
    const menu = pEl(menuId);
    if (!btn || !menu) return;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = menu.classList.contains("hidden");
      document.querySelectorAll("#proceduralStudioStage .pf-dropdown-menu").forEach((m) => m.classList.add("hidden"));
      menu.classList.toggle("hidden", !willOpen);
      btn.setAttribute("aria-expanded", String(willOpen));
    });
    menu.addEventListener("click", (e) => {
      if (e.target.closest("button.pf-dropdown-item")) {
        menu.classList.add("hidden");
        btn.setAttribute("aria-expanded", "false");
      }
    });
  };
  wireMenu("procProjectMenuBtn", "procProjectMenu");
  wireMenu("procMoreMenuBtn", "procMoreMenu");
  document.addEventListener("click", () => {
    document.querySelectorAll("#proceduralStudioStage .pf-dropdown-menu").forEach((m) => m.classList.add("hidden"));
  });

  // Inspector Tabs (Chamber | Foes | Cast | Loot)
  document.querySelectorAll("#proceduralStudioStage [data-insp-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.inspTab;
      document.querySelectorAll("#proceduralStudioStage [data-insp-tab]").forEach((t) => {
        const on = t.dataset.inspTab === target;
        t.classList.toggle("active", on);
        t.setAttribute("aria-selected", String(on));
      });
      document.querySelectorAll("#proceduralStudioStage [data-insp-pane]").forEach((p) => {
        p.classList.toggle("hidden", p.dataset.inspPane !== target);
      });
    });
  });

  // Stage 02 Shape Presets (Phase 4.1)
  document.querySelectorAll("#proceduralStudioStage [data-pf-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.pfPreset;
      document.querySelectorAll("#proceduralStudioStage [data-pf-preset]").forEach((b) => {
        const on = b.dataset.pfPreset === preset;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", String(on));
      });
      if (preset === "room") {
        procState.mode = "room";
        if (pEl("wizScope")) pEl("wizScope").value = "3";
      } else {
        procState.mode = preset === "city" ? "city" : "dungeon";
        if (pEl("wizWorldKind")) pEl("wizWorldKind").value = preset;
        updateFloorControl();
      }
      renderStage2Preview();
      updatePfStepperSummaries();
    });
  });

  // Stage 02 3-Way Segmented Faction Reputation Controls (Phase 4.5)
  document.querySelectorAll("#proceduralStudioStage .pf-rep-seg[data-rep-target]").forEach((seg) => {
    const sel = pEl(seg.dataset.repTarget);
    if (!sel) return;
    const syncFromSelect = () => {
      seg.querySelectorAll("button[data-rep]").forEach((b) => {
        b.classList.toggle("active", b.dataset.rep === String(sel.value));
      });
    };
    seg.querySelectorAll("button[data-rep]").forEach((b) => {
      b.addEventListener("click", () => {
        sel.value = b.dataset.rep;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        syncFromSelect();
      });
    });
    sel.addEventListener("change", syncFromSelect);
    syncFromSelect();
  });

  // Provenance badge tracking on manual edit (Phase 4.3)
  [
    ["procTheme", "provBadgeTheme"],
    ["procFacGoodName", "provBadgeGood"],
    ["procFacGuildName", "provBadgeGuild"],
    ["procFacEvilName", "provBadgeEvil"],
    ["wizVillainName", "provBadgeVillain"],
  ].forEach(([inpId, badgeId]) => {
    pEl(inpId)?.addEventListener("input", () => setFieldProvenance(badgeId, "edited"));
  });

  ["wizTargetLvl", "wizScope", "wizNpcCount", "procSeed"].forEach((id) => {
    pEl(id)?.addEventListener("input", () => { renderStage2Preview(); updatePfStepperSummaries(); });
  });

  // AI Guard Banner actions (Phase 5.3)
  pEl("procAiGuardReconnectBtn")?.addEventListener("click", async () => {
    const ok = await testLmStudioConnection({ silent: false });
    if (ok) hideAiGuardBanner();
  });
  pEl("procAiGuardOfflineBtn")?.addEventListener("click", () => {
    pEl("procModeOfflineBtn")?.click();
    hideAiGuardBanner();
  });
  pEl("procAiGuardDismissBtn")?.addEventListener("click", hideAiGuardBanner);

  // Forging Cancel button
  pEl("pfForgeCancelBtn")?.addEventListener("click", () => {
    if (_pfForgeController) _pfForgeController.abort("user_cancel");
  });

  // Sync aria-pressed on grid & view toggle buttons (Phase 7.3)
  document.querySelectorAll("#proceduralStudioStage [data-grid-tool]").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#proceduralStudioStage [data-grid-tool]").forEach((x) => {
        x.setAttribute("aria-pressed", String(x === b));
      });
    });
  });
  document.querySelectorAll("#proceduralStudioStage [data-proc-view]").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#proceduralStudioStage [data-proc-view]").forEach((x) => {
        x.setAttribute("aria-pressed", String(x === b));
      });
    });
  });

  // Phase 7.1: Full Keyboard Navigation on #procMapCanvas (Arrow keys, Enter, Delete)
  pEl("procMapCanvas")?.addEventListener("keydown", (e) => {
    if (!procState.plan || !procState.plan.rooms || !procState.plan.rooms.length) return;
    const rooms = procState.plan.rooms;
    const curIdx = Math.max(0, rooms.findIndex((r) => r.id === procState.selectedRoomId));
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      const nextIdx = (curIdx + 1) % rooms.length;
      procState.selectedRoomId = rooms[nextIdx].id;
      renderSelectedRoomInspector();
      drawProcMap();
      announceSelectedChamber(rooms[nextIdx], nextIdx, rooms.length);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const prevIdx = (curIdx - 1 + rooms.length) % rooms.length;
      procState.selectedRoomId = rooms[prevIdx].id;
      renderSelectedRoomInspector();
      drawProcMap();
      announceSelectedChamber(rooms[prevIdx], prevIdx, rooms.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pEl("openRoomContainerBtn")?.click();
    } else if ((e.key === "Delete" || e.key === "Backspace") && rooms.length > 1) {
      e.preventDefault();
      const rm = rooms[curIdx];
      if (rm.locked) return;
      pushProcUndo(`Delete ${rm.name}`);
      procState.plan.rooms = rooms.filter((r) => r.id !== rm.id);
      procState.plan.edges = (procState.plan.edges || []).filter((ed) => ed.from !== rm.id && ed.to !== rm.id);
      if (procState.plan.spatialGrid?.buildings) {
        procState.plan.spatialGrid.buildings = procState.plan.spatialGrid.buildings.filter((b) => b.roomId !== rm.id);
      }
      procState.selectedRoomId = procState.plan.rooms[Math.max(0, curIdx - 1)]?.id || null;
      renderSelectedRoomInspector();
      syncPlanJsonView();
      drawProcMap();
      showProcMapToast(`Removed "${rm.name}".`, { undoable: true });
    }
  });

  // Global Studio Keyboard Shortcuts: Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y, Ctrl+Enter (Stage 02), Esc (Forging)
  window.addEventListener("keydown", (e) => {
    const stage = pEl("proceduralStudioStage");
    if (!stage || stage.classList.contains("hidden")) return;
    if (e.key === "Escape" && _pfForgeController) {
      e.preventDefault();
      _pfForgeController.abort("user_cancel");
      return;
    }
    const inField = e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName);
    if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redoProc();
      else undoProc();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redoProc();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && pEl("lcarsStage2")?.classList.contains("active")) {
      e.preventDefault();
      pEl("wizGenerateBtn")?.click();
    }
  });

  updateProcUndoButtons();
  updatePfStepperSummaries();
}

function announceSelectedChamber(rm, idx, total) {
  const lr = pEl("procMapLiveRegion");
  if (!lr || !rm) return;
  const foes = countEnemies([rm]);
  lr.textContent = `Chamber ${idx + 1} of ${total}, ${rm.name || "Chamber"}, ${foes} foe${foes === 1 ? "" : "s"}`;
}

window.addEventListener("DOMContentLoaded", bindRefinedGrimoireEvents);

// ============================================================================
// CONCEPT A: "ARCANE CARTOGRAPHER" 3-COLUMN STUDIO LAYOUT (Phase 8 — v5.1.0)
// ============================================================================
function setStudioLayoutMode(mode) {
  const stage = pEl("proceduralStudioStage");
  if (!stage) return;
  const isCarto = mode === "cartographer";
  stage.classList.toggle("pf-mode-cartographer", isCarto);
  document.querySelectorAll("#proceduralStudioStage [data-pf-layout]").forEach((b) => {
    const on = b.dataset.pfLayout === (isCarto ? "cartographer" : "grimoire");
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  try { localStorage.setItem("dmForgeStudioLayout", isCarto ? "cartographer" : "grimoire"); } catch (_) {}
  setTimeout(() => drawProcMap(), 60);
}

function renderAllChambersList(plan) {
  const box = pEl("pfAllChambersList");
  if (!box || !plan) return;
  const rooms = plan.rooms || [];
  let totalFoes = 0;
  box.innerHTML = "";
  rooms.forEach((rm, idx) => {
    const foes = countEnemies([rm]);
    totalFoes += foes;
    const maxCr = (rm.encounters || []).reduce((m, e) => Math.max(m, Number(e.cr || 0)), 0);
    const isEntry = idx === 0 || rm.archetype === "entrance";
    const isBoss = rm.archetype === "boss_chamber" || rm.isMiniBoss;
    const isSel = rm.id === procState.selectedRoomId;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pf-chamber-row${isSel ? " active" : ""}`;
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(isSel));
    const badgeCls = isEntry && foes === 0 ? "safe" : isBoss ? "boss" : "";
    const badgeTxt = isEntry && foes === 0 ? "Entry" : maxCr > 0 ? `${foes} · CR ${maxCr}` : "Calm";
    btn.innerHTML = `
      <span style="display:flex; align-items:center; gap:7px; min-width:0;">
        <span class="pf-num" style="opacity:0.65; width:16px;">${idx + 1}</span>
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(_cleanMapChamberLabel(rm.name, plan.theme))}</span>
      </span>
      <span class="pf-chamber-cr ${badgeCls}">${badgeTxt}</span>
    `;
    btn.addEventListener("click", () => {
      procState.selectedRoomId = rm.id;
      renderSelectedRoomInspector();
      drawProcMap();
      announceSelectedChamber(rm, idx, rooms.length);
    });
    box.appendChild(btn);
  });
  const cntEl = pEl("pfAllChambersFoes");
  if (cntEl) {
    const req = plan.requestedHostiles;
    cntEl.textContent = req && req !== totalFoes ? `${totalFoes} of ${req} foes` : `${totalFoes} foes placed`;
  }
}

function renderThreatSparkline(plan) {
  const svg = pEl("pfThreatSparklineSvg");
  if (!svg || !plan) return;
  const rooms = plan.rooms || [];
  const crs = rooms.map((rm) => (rm.encounters || []).reduce((m, e) => Math.max(m, Number(e.cr || 0)), 0));
  const maxCr = Math.max(1, ...crs);
  if (pEl("pfSparkMaxCr")) pEl("pfSparkMaxCr").textContent = `CR ${maxCr}`;
  if (!crs.length) { svg.innerHTML = ""; return; }

  const W = 240, H = 54, padX = 8, padY = 8;
  const pts = crs.map((cr, i) => {
    const x = crs.length === 1 ? W / 2 : padX + (i / (crs.length - 1)) * (W - padX * 2);
    const y = H - padY - (cr / maxCr) * (H - padY * 2);
    return [x, y, cr];
  });
  const lineD = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaD = `${lineD} L${pts[pts.length - 1][0].toFixed(1)},${H - padY} L${pts[0][0].toFixed(1)},${H - padY} Z`;
  const dots = pts.map(([x, y, cr], i) => {
    const isBoss = i === pts.length - 1;
    const fill = isBoss ? "#f43f5e" : cr === 0 ? "#4ade80" : "#f2cf84";
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isBoss ? 3.5 : 2.3}" fill="${fill}" />`;
  }).join("");

  svg.innerHTML = `
    <defs>
      <linearGradient id="pfSparkGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#f2cf84" stop-opacity="0.38" />
        <stop offset="100%" stop-color="#f2cf84" stop-opacity="0.02" />
      </linearGradient>
    </defs>
    <path d="${areaD}" fill="url(#pfSparkGrad)" />
    <path d="${lineD}" fill="none" stroke="#f2cf84" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    ${dots}
  `;
}

function renderCartographerDock(plan) {
  if (!plan) return;
  const lvl = pEl("wizTargetLvl")?.value || String(plan.difficulty || 8);
  const rms = String(pEl("wizScope")?.value || plan.rooms?.length || 8);
  const foes = pEl("wizNpcCount")?.value || String(plan.requestedHostiles || 20);
  if (pEl("pfDockLvl")) pEl("pfDockLvl").value = lvl;
  if (pEl("pfDockLvlVal")) pEl("pfDockLvlVal").textContent = lvl;
  if (pEl("pfDockRooms")) pEl("pfDockRooms").value = rms;
  if (pEl("pfDockRoomsVal")) pEl("pfDockRoomsVal").textContent = rms;
  if (pEl("pfDockHostiles")) pEl("pfDockHostiles").value = foes;
  if (pEl("pfDockHostilesVal")) pEl("pfDockHostilesVal").textContent = foes;
  if (pEl("pfDockScopeTag")) pEl("pfDockScopeTag").textContent = `Lvl ${lvl} · ${rms} rms`;
  if (pEl("pfDockSeed")) pEl("pfDockSeed").value = pEl("procSeed").value;

  const fBox = pEl("pfDockFactionsSummary");
  if (fBox) {
    const f = plan.factions || {};
    const rows = [
      { name: f.goodFactionName || pEl("procFacGoodName")?.value || "City Watch", rep: "Friendly", col: "var(--pf-safe)" },
      { name: f.guildFactionName || pEl("procFacGuildName")?.value || "Free Guild", rep: "Neutral", col: "var(--pf-gold-400)" },
      { name: f.evilFactionName || pEl("procFacEvilName")?.value || "Antagonist", rep: "Hostile", col: "var(--pf-danger)" },
    ];
    fBox.innerHTML = rows.map((r) => `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(r.name)}</span>
        <span style="font-size:11px; font-weight:700; color:${r.col}; flex-shrink:0;">${r.rep}</span>
      </div>
    `).join("");
  }
  renderThreatSparkline(plan);
}

function bindArcaneCartographerEvents() {
  // Restore saved layout preference
  let savedLayout = "cartographer";
  try { savedLayout = localStorage.getItem("dmForgeStudioLayout") || "cartographer"; } catch (_) {}
  setStudioLayoutMode(savedLayout);

  document.querySelectorAll("#proceduralStudioStage [data-pf-layout]").forEach((btn) => {
    btn.addEventListener("click", () => setStudioLayoutMode(btn.dataset.pfLayout));
  });

  // Sync dock sliders <-> Stage 02 inputs
  const syncPair = (dockId, valId, targetId) => {
    const d = pEl(dockId), v = pEl(valId), t = pEl(targetId);
    if (!d || !t) return;
    d.addEventListener("input", () => {
      if (v) v.textContent = d.value;
      t.value = d.value;
      t.dispatchEvent(new Event("input", { bubbles: true }));
      if (pEl("pfDockScopeTag")) {
        pEl("pfDockScopeTag").textContent = `Lvl ${pEl("pfDockLvl")?.value || 8} · ${pEl("pfDockRooms")?.value || 8} rms`;
      }
    });
  };
  syncPair("pfDockLvl", "pfDockLvlVal", "wizTargetLvl");
  syncPair("pfDockRooms", "pfDockRoomsVal", "wizScope");
  syncPair("pfDockHostiles", "pfDockHostilesVal", "wizNpcCount");

  pEl("pfDockSeed")?.addEventListener("input", (e) => {
    if (pEl("procSeed")) pEl("procSeed").value = e.target.value;
  });
  pEl("pfDockClearSeedBtn")?.addEventListener("click", () => {
    if (pEl("pfDockSeed")) pEl("pfDockSeed").value = "";
    if (pEl("procSeed")) pEl("procSeed").value = "";
    rebuildFromMap(true);
  });
  pEl("pfDockForgeBtn")?.addEventListener("click", () => {
    if (pEl("procSeed") && pEl("pfDockSeed")) pEl("procSeed").value = pEl("pfDockSeed").value.trim();
    rebuildFromMap(false);
  });

  // Ctrl + ArrowLeft / ArrowRight steps through Seed Codex variations!
  window.addEventListener("keydown", (e) => {
    const stage = pEl("proceduralStudioStage");
    if (!stage || stage.classList.contains("hidden") || !procSeedCodex.length) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const inField = e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName);
    if (inField) return;
    e.preventDefault();
    const curSeed = String(procState.plan?.seed ?? "");
    const curIdx = Math.max(0, procSeedCodex.findIndex((x) => x.seed === curSeed));
    const nextIdx = e.key === "ArrowRight"
      ? (curIdx + 1) % procSeedCodex.length
      : (curIdx - 1 + procSeedCodex.length) % procSeedCodex.length;
    const entry = procSeedCodex[nextIdx];
    if (entry) {
      pushProcUndo(`Seed #${entry.seed}`);
      applyPlanToFullStudioUi(_pfClonePlan(entry.plan));
      renderSeedCodex();
      showProcMapToast(`Stepped to Seed #${entry.seed} (${nextIdx + 1}/${procSeedCodex.length}).`, { undoable: true });
    }
  });
}

window.addEventListener("DOMContentLoaded", bindArcaneCartographerEvents);

// ============================================================================
// PASS 3 WOW: LIVE HOVER CHAMBER SCOUT CARD + SEAMLESS LIVE DM BRIDGE
// ============================================================================
window.getActiveForgedPlan = function () {
  return procState.plan || null;
};

function bindPass3WowEvents() {
  // 1-Click "Run in Live DM" bridge from Dungeon Forge Stage 03
  pEl("pfRunInLiveDmBtn")?.addEventListener("click", () => {
    if (!procState.plan || !(procState.plan.rooms || []).length) {
      showProcMapToast("Forge or load a dungeon first before opening Live DM Tabletop.");
      return;
    }
    window._dmLaunchLiveForged = true;
    if (typeof window.switchForgeModule === "function") {
      window.switchForgeModule("dm-toolkit");
    }
  });

  // Live Hover Chamber Scout Card on #procMapCanvas
  const canvas = pEl("procMapCanvas");
  const card = pEl("pfMapHoverCard");
  if (!canvas || !card) return;

  const hideCard = () => card.classList.remove("visible");
  canvas.addEventListener("mouseleave", hideCard);
  canvas.addEventListener("mousedown", hideCard);

  canvas.addEventListener("mousemove", (e) => {
    const plan = procState.plan;
    if (!plan || !Array.isArray(plan.rooms) || !plan.rooms.length) {
      hideCard();
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const w = canvas.width;
    const h = canvas.height;
    const z = procState.mapZoom || 1.0;
    const cx = (mx - rect.width / 2) / z + w / 2;
    const cy = (my - rect.height / 2) / z + h / 2;

    let hitRoom = null;
    let hitIdx = -1;
    let bestD = 30;

    if (procState.viewMode === "grid" && plan.realFloorplan && Array.isArray(plan.realFloorplan.floorTiles) && plan.realFloorplan.floorTiles.length) {
      const m = getRealFloorplanMetrics(w, h, plan.realFloorplan);
      plan.rooms.forEach((rm, idx) => {
        if (!Array.isArray(rm.worldPos) || rm.worldPos.length !== 2) return;
        const rp = worldToFloorplanPx(rm.worldPos[0], rm.worldPos[1], m);
        const d = Math.hypot(cx - rp.x, cy - rp.y);
        if (d < bestD) { bestD = d; hitRoom = rm; hitIdx = idx; }
      });
    } else if (procState.viewMode === "grid" && plan.spatialGrid && Array.isArray(plan.spatialGrid.buildings)) {
      const N = plan.spatialGrid.size || 12;
      const { ox, oy, cell } = getGridMetrics(w, h, N);
      for (const b of plan.spatialGrid.buildings) {
        const bx = ox + b.col * cell + cell / 2;
        const by = oy + b.row * cell + cell / 2;
        const d = Math.hypot(cx - bx, cy - by);
        if (d < Math.max(24, cell * 0.72) && d < bestD + 8) {
          const idx = plan.rooms.findIndex((r) => r.id === b.roomId);
          if (idx >= 0) { bestD = d; hitRoom = plan.rooms[idx]; hitIdx = idx; }
        }
      }
    }

    if (!hitRoom) {
      hideCard();
      return;
    }

    const foes = (hitRoom.encounters || []).reduce((s, en) => s + Math.max(1, Number(en.count || 1)), 0);
    const maxCr = (hitRoom.encounters || []).reduce((m, en) => Math.max(m, Number(en.cr || 0)), 0);
    const cast = Array.isArray(hitRoom.npcs) && hitRoom.npcs.length ? hitRoom.npcs : (hitRoom.npc && hitRoom.npc.name ? [hitRoom.npc] : []);
    const loot = hitRoom.loot || [];
    const cleanName = _cleanMapChamberLabel(hitRoom.name, plan.theme);
    const foeBadge = foes > 0 ? `⚔ ${foes} foe${foes === 1 ? "" : "s"} (CR ${maxCr})` : "🕊 Safe Zone";

    card.innerHTML = `
      <div class="pf-hover-scout-title">${hitIdx + 1}. ${escapeHtml(cleanName)}</div>
      <div class="pf-hover-scout-meta">
        <span>${foeBadge}</span>
        ${loot.length ? `<span style="color:var(--pf-gold-300);">✦ ${escapeHtml(loot[0].name || "Relic")}</span>` : ""}
        ${cast.length ? `<span style="color:var(--pf-safe);">🗣 ${escapeHtml(cast[0].name || "NPC")}</span>` : ""}
      </div>
    `;

    // Keep card cleanly inside map stage bounds
    const cardW = 240, cardH = 82;
    let left = mx + 16;
    let top = my - 12;
    if (left + cardW > rect.width - 10) left = Math.max(10, mx - cardW - 16);
    if (top + cardH > rect.height - 36) top = Math.max(44, rect.height - cardH - 38);
    if (top < 44) top = 44;
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    card.classList.add("visible");
  });
}

window.addEventListener("DOMContentLoaded", bindPass3WowEvents);

// ============================================================
// 1-Click DM Session Briefing / Cheat Sheet Generator (v5.5.0)
// ============================================================
function initDmSessionBriefing() {
  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  function summarizePlan(plan) {
    const rooms = Array.isArray(plan?.rooms) ? plan.rooms : [];
    let totalHostiles = 0;
    let maxCr = 0;
    let totalTraps = 0;
    let totalLoot = 0;
    rooms.forEach((rm) => {
      (rm.encounters || []).forEach((en) => {
        totalHostiles += Math.max(1, Number(en.count || 1));
        maxCr = Math.max(maxCr, Number(en.cr || 0));
      });
      totalTraps += (rm.traps || []).length;
      totalLoot += (rm.loot || []).length;
    });
    return { rooms, totalHostiles, maxCr, totalTraps, totalLoot };
  }

  function roomExits(plan, room) {
    const edges = Array.isArray(plan?.edges) ? plan.edges : [];
    const byId = new Map((plan?.rooms || []).map((r, i) => [r.id, `${i + 1}. ${_cleanMapChamberLabel(r.name, plan?.theme)}`]));
    const outs = [];
    edges.forEach((e) => {
      if (e.from === room.id && byId.has(e.to)) {
        outs.push(byId.get(e.to) + (e.type === "secret" ? " (Secret)" : ""));
      } else if (e.to === room.id && byId.has(e.from)) {
        outs.push(byId.get(e.from) + (e.type === "secret" ? " (Secret)" : ""));
      }
    });
    return [...new Set(outs)];
  }

  function buildDmSessionMarkdown(plan) {
    const { rooms, totalHostiles, maxCr, totalTraps, totalLoot } = summarizePlan(plan);
    const title = plan?.moduleName || plan?.title || "Untitled Dungeon";
    const lines = [
      `# ${title} — DM Session Briefing`,
      ``,
      `- **Target Level:** ${plan?.difficulty || 8} · **Seed:** \`#${plan?.seed ?? "custom"}\` · **Layout:** ${plan?.topology || "dungeon"}`,
      `- **Scale:** ${rooms.length} chambers · ${totalHostiles} hostiles (Peak CR ${maxCr}) · ${totalLoot} relics · ${totalTraps} traps`,
    ];
    if (plan?.recommendedGear) lines.push(`- **Recommended Gear:** ${plan.recommendedGear}`);
    const f = plan?.factions || {};
    if (f.good || f.evil || f.guild) {
      lines.push(`- **Factions:** Allies: ${f.good || "—"} | Guild: ${f.guild || "—"} | Antagonists: ${f.evil || "—"}`);
    }
    if (plan?.storyHooks) {
      lines.push(``, `## Premise & Story Hook`, ``, `> ${String(plan.storyHooks).trim()}`);
    }
    lines.push(``, `## Chamber-by-Chamber Runbook`, ``);
    rooms.forEach((rm, idx) => {
      const cleanName = _cleanMapChamberLabel(rm.name, plan?.theme);
      const encs = rm.encounters || [];
      const foes = encs.reduce((s, e) => s + Math.max(1, Number(e.count || 1)), 0);
      const badge = rm.isBoss || encs.some((e) => /boss/i.test(e.role || ""))
        ? "RAID BOSS"
        : foes === 0 ? "SAFE ZONE" : `${foes} FOE${foes === 1 ? "" : "S"}`;
      lines.push(`### ${idx + 1}. ${cleanName} [${badge}]`);
      if (rm.description) lines.push(`> ${String(rm.description).trim()}`, ``);
      if (encs.length) {
        lines.push(`- **Encounters:** ` + encs.map((e) => `${e.count || 1}x ${e.name || "Foe"} (CR ${e.cr ?? "?"}${e.role ? `, ${e.role}` : ""})`).join("; "));
      } else {
        lines.push(`- **Encounters:** None (Safe / Staging chamber)`);
      }
      const cast = Array.isArray(rm.npcs) && rm.npcs.length ? rm.npcs : (rm.npc && rm.npc.name ? [rm.npc] : []);
      if (cast.length) {
        lines.push(`- **Cast / NPCs:** ` + cast.map((c) => `${c.name}${c.role ? ` (${c.role})` : ""}${c.greeting ? ` — "${c.greeting}"` : ""}`).join("; "));
      }
      if ((rm.loot || []).length) {
        lines.push(`- **Treasure & Relics:** ` + rm.loot.map((l) => `${l.name || "Relic"}${l.rarity ? ` [${l.rarity}]` : ""}`).join(", "));
      }
      if ((rm.traps || []).length) {
        lines.push(`- **Traps & Hazards:** ` + rm.traps.map((t) => `${t.name || t.type || "Trap"}${t.dc ? ` (DC ${t.dc})` : ""}`).join(", "));
      }
      const exits = roomExits(plan, rm);
      if (exits.length) lines.push(`- **Connected Exits:** ${exits.join(" · ")}`);
      lines.push(``);
    });
    return lines.join("\n");
  }

  function buildDmSessionInnerHtml(plan) {
    const { rooms } = summarizePlan(plan);
    const f = plan?.factions || {};
    const bannerParts = [];
    if (plan?.storyHooks) bannerParts.push(`<div><strong>Premise:</strong> ${esc(plan.storyHooks)}</div>`);
    if (f.good || f.evil || f.guild) {
      bannerParts.push(`<div style="margin-top:6px; color:var(--text-muted);"><strong>Factions:</strong> Allies: ${esc(f.good || "—")} · Guild: ${esc(f.guild || "—")} · Antagonists: ${esc(f.evil || "—")}</div>`);
    }
    if (plan?.recommendedGear) {
      bannerParts.push(`<div style="margin-top:4px; color:#f2cf84;"><strong>Party Prep:</strong> ${esc(plan.recommendedGear)}</div>`);
    }
    const bannerHtml = bannerParts.length ? `<div class="dm-sheet-banner">${bannerParts.join("")}</div>` : "";

    const roomCards = rooms.map((rm, idx) => {
      const cleanName = _cleanMapChamberLabel(rm.name, plan?.theme);
      const encs = rm.encounters || [];
      const foes = encs.reduce((s, e) => s + Math.max(1, Number(e.count || 1)), 0);
      const isBoss = Boolean(rm.isBoss || encs.some((e) => /boss/i.test(e.role || "")));
      const isSafe = foes === 0 && !isBoss;
      const badge = isBoss ? "💀 Raid Boss" : isSafe ? "🕊 Safe Zone" : `⚔ ${foes} foe${foes === 1 ? "" : "s"}`;
      const cast = Array.isArray(rm.npcs) && rm.npcs.length ? rm.npcs : (rm.npc && rm.npc.name ? [rm.npc] : []);
      const loot = rm.loot || [];
      const traps = rm.traps || [];
      const exits = roomExits(plan, rm);

      return `
        <section class="dm-sheet-room ${isBoss ? "is-boss" : isSafe ? "is-safe" : ""}">
          <div class="dm-sheet-room-head">
            <div class="dm-sheet-room-title">${idx + 1}. ${esc(cleanName)}</div>
            <span style="font-size:12px; color:${isBoss ? "#fca5a5" : isSafe ? "#7ee1c2" : "#f2cf84"}; font-weight:700;">${badge}</span>
          </div>
          ${rm.description ? `<blockquote class="dm-sheet-readaloud">${esc(rm.description)}</blockquote>` : ""}
          <div class="dm-sheet-grid">
            <div class="dm-sheet-box">
              <h4>Encounters</h4>
              ${encs.length
                ? `<ul>${encs.map((e) => `<li><strong>${esc(e.count || 1)}×</strong> ${esc(e.name || "Foe")} <span style="color:var(--text-muted);">(CR ${esc(e.cr ?? "?")}${e.role ? ` · ${esc(e.role)}` : ""})</span></li>`).join("")}</ul>`
                : `<div style="color:var(--text-muted);">No hostiles (Safe staging)</div>`}
            </div>
            <div class="dm-sheet-box">
              <h4>Cast &amp; Dialogue Cues</h4>
              ${cast.length
                ? `<ul>${cast.map((c) => `<li><strong>${esc(c.name)}</strong>${c.role ? ` (${esc(c.role)})` : ""}${c.greeting ? `<br><em>"${esc(c.greeting)}"</em>` : ""}</li>`).join("")}</ul>`
                : `<div style="color:var(--text-muted);">No named NPCs</div>`}
            </div>
            <div class="dm-sheet-box">
              <h4>Loot, Traps &amp; Exits</h4>
              <ul>
                <li><strong>Relics:</strong> ${loot.length ? loot.map((l) => esc(l.name || "Relic")).join(", ") : "None"}</li>
                <li><strong>Traps:</strong> ${traps.length ? traps.map((t) => `${esc(t.name || t.type || "Trap")}${t.dc ? ` (DC ${esc(t.dc)})` : ""}`).join(", ") : "None"}</li>
                <li><strong>Exits:</strong> ${exits.length ? exits.map(esc).join(" · ") : "Terminal chamber"}</li>
              </ul>
            </div>
          </div>
        </section>
      `;
    }).join("");

    return bannerHtml + (roomCards || `<div class="dm-sheet-banner">No chambers found in this dungeon plan yet.</div>`);
  }

  function buildPrintableStandaloneHtml(plan) {
    const title = plan?.moduleName || plan?.title || "DM Session Briefing";
    const { rooms, totalHostiles, maxCr, totalTraps, totalLoot } = summarizePlan(plan);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>${esc(title)} — DM Session Briefing</title>
<style>
  body{font-family:Georgia,serif;color:#1b1917;background:#fff;max-width:860px;margin:24px auto;padding:0 20px;line-height:1.45}
  h1{margin:0 0 6px;border-bottom:2px solid #8a6427;padding-bottom:6px;color:#2c1d0a}
  .meta{font-family:system-ui,sans-serif;font-size:13px;color:#57534e;margin-bottom:16px}
  .dm-sheet-banner{background:#faf6ee;border:1px solid #d6c39c;padding:12px 14px;border-radius:6px;margin-bottom:16px;font-size:14px}
  .dm-sheet-room{border:1px solid #d6d3d1;border-radius:6px;padding:12px 14px;margin-bottom:12px;page-break-inside:avoid}
  .dm-sheet-room.is-boss{border-color:#b91c1c;background:#fef2f2}
  .dm-sheet-room-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
  .dm-sheet-room-title{font-size:17px;font-weight:700}
  .dm-sheet-readaloud{margin:6px 0 10px;padding:8px 12px;border-left:3px solid #8a6427;background:#f8f5ef;font-style:italic}
  .dm-sheet-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;font-family:system-ui,sans-serif;font-size:12.5px}
  .dm-sheet-box h4{margin:0 0 4px;font-size:11px;text-transform:uppercase;color:#78531b}
  .dm-sheet-box ul{margin:0;padding-left:16px}
  @media print{body{margin:0;max-width:none}}
</style></head><body>
<h1>${esc(title)} — DM Session Briefing</h1>
<div class="meta">Level ${esc(plan?.difficulty || 8)} · Seed #${esc(plan?.seed ?? "custom")} · ${rooms.length} chambers · ${totalHostiles} hostiles (Peak CR ${maxCr}) · ${totalLoot} relics · ${totalTraps} traps</div>
${buildDmSessionInnerHtml(plan)}
</body></html>`;
  }

  let _activeSheetPlan = null;

  function openDmSessionSheet(plan) {
    const targetPlan = plan || procState.plan;
    if (!targetPlan || !Array.isArray(targetPlan.rooms) || !targetPlan.rooms.length) {
      if (typeof showToast === "function") showToast("Roll or load a dungeon first to build a DM Session Sheet.", "warn");
      return;
    }
    _activeSheetPlan = targetPlan;
    const modal = document.getElementById("dmSessionSheetModal");
    const titleEl = document.getElementById("dmSheetModalTitle");
    const metaEl = document.getElementById("dmSheetSummaryMeta");
    const bodyEl = document.getElementById("dmSheetBody");
    if (!modal || !bodyEl) return;

    const { rooms, totalHostiles, maxCr, totalTraps, totalLoot } = summarizePlan(targetPlan);
    if (titleEl) titleEl.textContent = `${targetPlan.moduleName || targetPlan.title || "Dungeon"} — Session Sheet`;
    if (metaEl) {
      metaEl.innerHTML = [
        `<span>Level ${esc(targetPlan.difficulty || 8)}</span>`,
        `<span>Seed #${esc(targetPlan.seed ?? "custom")}</span>`,
        `<span>${rooms.length} Chambers</span>`,
        `<span>${totalHostiles} Hostiles (Peak CR ${maxCr})</span>`,
        `<span>${totalLoot} Relics</span>`,
        `<span>${totalTraps} Traps</span>`,
      ].join("");
    }
    bodyEl.innerHTML = buildDmSessionInnerHtml(targetPlan);
    modal.classList.remove("hidden");
    document.getElementById("dmSheetCopyMdBtn")?.focus();
  }

  function closeDmSessionSheet() {
    document.getElementById("dmSessionSheetModal")?.classList.add("hidden");
  }

  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.getElementById("pfSessionSheetBtn")?.addEventListener("click", () => openDmSessionSheet(procState.plan));
  document.getElementById("dmSessionSheetBtn")?.addEventListener("click", () => openDmSessionSheet(procState.plan));
  document.getElementById("dmSheetCloseBtn")?.addEventListener("click", closeDmSessionSheet);
  document.getElementById("dmSessionSheetModal")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "dmSessionSheetModal") closeDmSessionSheet();
  });
  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById("dmSessionSheetModal");
    if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
      closeDmSessionSheet();
    }
  });

  document.getElementById("dmSheetCopyMdBtn")?.addEventListener("click", async () => {
    if (!_activeSheetPlan) return;
    const md = buildDmSessionMarkdown(_activeSheetPlan);
    try {
      await navigator.clipboard.writeText(md);
      if (typeof showToast === "function") showToast("DM Session Sheet copied as Markdown!", "success");
    } catch (_) {
      triggerDownload("dm_session_sheet.md", md, "text/markdown;charset=utf-8");
      if (typeof showToast === "function") showToast("Downloaded dm_session_sheet.md", "info");
    }
  });

  document.getElementById("dmSheetDownloadMdBtn")?.addEventListener("click", () => {
    if (!_activeSheetPlan) return;
    const slug = String(_activeSheetPlan.moduleName || "dungeon").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "dungeon";
    triggerDownload(`${slug}_session_sheet.md`, buildDmSessionMarkdown(_activeSheetPlan), "text/markdown;charset=utf-8");
    if (typeof showToast === "function") showToast(`Saved ${slug}_session_sheet.md`, "success");
  });

  document.getElementById("dmSheetDownloadHtmlBtn")?.addEventListener("click", () => {
    if (!_activeSheetPlan) return;
    const slug = String(_activeSheetPlan.moduleName || "dungeon").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "dungeon";
    triggerDownload(`${slug}_session_sheet.html`, buildPrintableStandaloneHtml(_activeSheetPlan), "text/html;charset=utf-8");
    if (typeof showToast === "function") showToast(`Saved printable ${slug}_session_sheet.html`, "success");
  });

  window.DMForgeSessionSheet = {
    open: openDmSessionSheet,
    close: closeDmSessionSheet,
    buildMarkdown: buildDmSessionMarkdown,
    buildPrintableHtml: buildPrintableStandaloneHtml,
  };
}

window.addEventListener("DOMContentLoaded", initDmSessionBriefing);

// ============================================================
// 1-Click Party CR & Encounter Auto-Rebalancer (v5.6.0)
// ============================================================
function initPartyRebalancer() {
  const TIERS = {
    story:    { label: "Story",    crDelta: -1, countMult: 0.75 },
    standard: { label: "Standard", crDelta:  0, countMult: 1.00 },
    heroic:   { label: "Heroic",   crDelta:  1, countMult: 1.25 },
    deadly:   { label: "Deadly",   crDelta:  2, countMult: 1.50 },
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function gearForLevel(lvl) {
    const plus = lvl >= 24 ? 5 : lvl >= 18 ? 4 : lvl >= 13 ? 3 : lvl >= 8 ? 2 : lvl >= 4 ? 1 : 0;
    const ac = 12 + Math.round(lvl * 1.15);
    return `Recommended: Level ${lvl}+ · ${plus > 0 ? `+${plus}` : "Masterwork"} Weapon & Armor · AC ${ac}+ · Healing Potions`;
  }

  function computeRebalanceStats(plan, newLevel, partySize, tierKey) {
    const tier = TIERS[tierKey] || TIERS.standard;
    const oldLevel = Math.max(1, Number(plan?.difficulty || 8));
    const crShift = (newLevel - oldLevel) + tier.crDelta;
    const countScale = (partySize / 4) * tier.countMult;

    let beforeFoes = 0, afterFoes = 0, beforeBossCr = 0, afterBossCr = 0;
    (plan?.rooms || []).forEach((rm) => {
      (rm.encounters || []).forEach((en) => {
        const oldCnt = Math.max(1, Number(en.count || 1));
        const oldCr = Math.max(1, Number(en.cr || oldLevel));
        const isBoss = Boolean(rm.isBoss || /boss/i.test(en.role || ""));
        beforeFoes += oldCnt;
        if (isBoss) beforeBossCr = Math.max(beforeBossCr, oldCr);

        const nextCnt = isBoss ? 1 : clamp(Math.round(oldCnt * countScale), 1, 8);
        const nextCr = isBoss
          ? clamp(newLevel + 3 + tier.crDelta, 1, 35)
          : clamp(oldCr + crShift, 1, 32);
        afterFoes += nextCnt;
        if (isBoss) afterBossCr = Math.max(afterBossCr, nextCr);
      });
    });
    return {
      tier, oldLevel, newLevel, partySize, crShift, countScale,
      beforeFoes, afterFoes, beforeBossCr, afterBossCr,
      gear: gearForLevel(newLevel),
    };
  }

  function renderPreview() {
    const plan = procState.plan;
    const box = document.getElementById("pfRebalancePreview");
    if (!plan || !box) return;
    const lvl = clamp(parseInt(document.getElementById("pfRebLevel")?.value, 10) || 8, 1, 30);
    const size = clamp(parseInt(document.getElementById("pfRebSize")?.value, 10) || 4, 1, 6);
    const tierKey = document.getElementById("pfRebTier")?.value || "standard";
    const s = computeRebalanceStats(plan, lvl, size, tierKey);
    const sign = s.afterFoes - s.beforeFoes;
    const deltaStr = sign === 0 ? "no change" : (sign > 0 ? `+${sign}` : `${sign}`);
    box.innerHTML = `
      <div><strong>Target:</strong> ${s.partySize}× Level ${s.newLevel} heroes (${s.tier.label})</div>
      <div style="margin-top:5px;"><strong>Hostiles:</strong> ${s.beforeFoes} → <strong style="color:var(--gold-bright);">${s.afterFoes}</strong> (${deltaStr}) · <strong>Boss CR:</strong> ${s.beforeBossCr || "—"} → <strong style="color:#fca5a5;">${s.afterBossCr || "—"}</strong></div>
      <div style="margin-top:5px; font-size:12px; color:var(--text-muted);">${escapeHtml(s.gear)}</div>
    `;
  }

  function openModal() {
    const plan = procState.plan;
    if (!plan || !Array.isArray(plan.rooms) || !plan.rooms.length) {
      if (typeof showToast === "function") showToast("Roll or load a dungeon first to rebalance encounters.", "warn");
      return;
    }
    const modal = document.getElementById("pfRebalanceModal");
    if (!modal) return;
    const lvlInput = document.getElementById("pfRebLevel");
    const sizeInput = document.getElementById("pfRebSize");
    if (lvlInput) lvlInput.value = String(clamp(Number(plan.difficulty || 8), 1, 30));
    if (sizeInput) sizeInput.value = String(clamp(Number(plan.partySize || 4), 1, 6));
    renderPreview();
    modal.classList.remove("hidden");
    lvlInput?.focus();
  }

  function closeModal() {
    document.getElementById("pfRebalanceModal")?.classList.add("hidden");
  }

  function applyRebalance() {
    const plan = procState.plan;
    if (!plan || !Array.isArray(plan.rooms) || !plan.rooms.length) return;
    const lvl = clamp(parseInt(document.getElementById("pfRebLevel")?.value, 10) || 8, 1, 30);
    const size = clamp(parseInt(document.getElementById("pfRebSize")?.value, 10) || 4, 1, 6);
    const tierKey = document.getElementById("pfRebTier")?.value || "standard";
    const s = computeRebalanceStats(plan, lvl, size, tierKey);

    if (typeof pushProcUndo === "function") {
      pushProcUndo(`Rebalance (${size}× Lvl ${lvl} ${s.tier.label})`);
    }

    plan.difficulty = lvl;
    plan.partySize = size;
    plan.recommendedGear = s.gear;

    plan.rooms.forEach((rm) => {
      (rm.encounters || []).forEach((en) => {
        const oldCnt = Math.max(1, Number(en.count || 1));
        const oldCr = Math.max(1, Number(en.cr || s.oldLevel));
        const isBoss = Boolean(rm.isBoss || /boss/i.test(en.role || ""));
        en.count = isBoss ? 1 : clamp(Math.round(oldCnt * s.countScale), 1, 8);
        en.cr = isBoss
          ? clamp(lvl + 3 + s.tier.crDelta, 1, 35)
          : clamp(oldCr + s.crShift, 1, 32);
      });
    });

    // Sync UI inputs & re-render map, threat curve, inspector, and atlas stats
    const diffEl = document.getElementById("procDifficulty");
    if (diffEl) diffEl.value = String(lvl);
    const enemyEl = document.getElementById("procEnemyCount");
    if (enemyEl) enemyEl.value = String(s.afterFoes);

    if (typeof renderProcPlan === "function") renderProcPlan();
    else {
      if (typeof drawProcMap === "function") drawProcMap();
      if (typeof renderRoomInspector === "function") renderRoomInspector();
    }
    closeModal();
    if (typeof showToast === "function") {
      showToast(`Rebalanced ${plan.rooms.length} chambers for ${size}× Level ${lvl} (${s.tier.label}) — Ctrl+Z to undo`, "success");
    }
  }

  document.getElementById("pfRebalanceBtn")?.addEventListener("click", openModal);
  document.getElementById("pfRebalanceCloseBtn")?.addEventListener("click", closeModal);
  document.getElementById("pfRebalanceCancelBtn")?.addEventListener("click", closeModal);
  document.getElementById("pfRebalanceApplyBtn")?.addEventListener("click", applyRebalance);
  document.getElementById("pfRebalanceModal")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "pfRebalanceModal") closeModal();
  });
  ["pfRebLevel", "pfRebSize", "pfRebTier"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", renderPreview);
    document.getElementById(id)?.addEventListener("change", renderPreview);
  });
  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById("pfRebalanceModal");
    if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) closeModal();
  });

  window.DMForgeRebalancer = { open: openModal, close: closeModal, compute: computeRebalanceStats };
}

window.addEventListener("DOMContentLoaded", initPartyRebalancer);

