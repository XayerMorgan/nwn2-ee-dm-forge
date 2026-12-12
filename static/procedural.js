/* NWN2 EE DM Forge — Module 4: Procedural Module Studio + 2D Map Maker + AI Dialogue */

const procState = {
  loaded: false,
  mode: "dungeon", // "dungeon", "city", "room"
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
};

async function refreshAiConsole() {
  try {
    const data = await apiGet("/api/procedural/logs");
    const logs = (data.logs || []).concat(procState.clientErrors || []);
    const box = pEl("procAiConsole");
    if (!box) return;
    if (!logs.length) {
      box.textContent = "No AI transactions recorded yet. Click Test & Models, Generate Plan, or AI Generate Dialogue.";
      pEl("procLastTpsBadge").textContent = "— tok/s";
      return;
    }
    const latestOk = logs.find((l) => l.status === "OK" && l.tokensPerSec > 0);
    pEl("procLastTpsBadge").textContent = latestOk ? `${latestOk.tokensPerSec} tok/s (${latestOk.durationSec}s)` : "— tok/s";

    const lines = logs.map((l) => {
      const head = `[${l.timestamp}] [${l.status}] ${l.action} | ${l.model || "auto"} @ ${l.endpoint} | ${l.durationSec}s | in:${l.promptTokens} out:${l.completionTokens} | ${l.tokensPerSec} tok/s`;
      const body = l.error ? `   ERROR: ${l.error}` : l.detail ? `   OUT: ${l.detail}` : "";
      return body ? `${head}\n${body}` : head;
    });
    box.textContent = lines.join("\n\n");
  } catch (_) {}
}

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

    await generateProceduralPlan(false, false);
    await loadProceduralModulesList();
  } catch (err) {
    showToast(`Procedural Studio error: ${err.message}`, true);
  }
}

async function testLmStudioConnection() {
  const url = pEl("procLmUrl").value.trim();
  const apiKey = pEl("procLmKey").value.trim() || "lm-studio";
  const badge = pEl("procLmStatus");
  badge.textContent = "Testing...";
  badge.className = "tag-gold";
  try {
    const res = await apiGet(`/api/procedural/test-lm?url=${encodeURIComponent(url)}&apiKey=${encodeURIComponent(apiKey)}`);
    if (res.ok) {
      badge.textContent = `Online (${res.models.length} models)`;
      badge.className = "tag-safe";
      const mSel = pEl("procLmModel");
      mSel.innerHTML = "";
      for (const m of res.models) {
        const o = document.createElement("option");
        o.value = m;
        o.textContent = m;
        mSel.appendChild(o);
      }
      showToast(`Connected to LM Studio at ${url}!`);
    } else {
      badge.textContent = "Offline (Fallback Ready)";
      badge.className = "tag-warn";
      showToast(`LM Studio unreachable: ${res.error}. Deterministic fallback active.`, true);
    }
  } catch (err) {
    badge.textContent = "Offline (Fallback Ready)";
    badge.className = "tag-warn";
    logClientAiError("Test Connection", err);
    showToast(err.message, true);
  } finally {
    refreshAiConsole();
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

function syncPlanJsonView() {
  if (procState.plan) {
    pEl("procRawJson").value = JSON.stringify(procState.plan, null, 2);
  }
}

async function generateProceduralPlan(keepLocked = false, useAiOverride) {
  const btn = keepLocked ? pEl("procRegenUnlockedBtn") : pEl("procGenerateBtn");
  const origTxt = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generating...";
  try {
    const lockedRooms = keepLocked && procState.plan ? procState.plan.rooms.filter((r) => r.locked) : [];
    const feedback = keepLocked ? pEl("procFeedback").value.trim() : "";
    const res = await apiPost("/api/procedural/generate", {
      params: collectProcParams(),
      aiConfig: collectAiConfig(useAiOverride),
      lockedRooms,
      feedback,
    });
    procState.plan = res.plan;
    procState.underlayImg = null;
    pEl("procModuleFolder").value = res.plan.moduleFolder || "Proc_Adventure";
    pEl("procAiNote").textContent = res.plan.aiNote || `Generated via ${res.plan.generator}`;
    syncPlanJsonView();
    if (res.plan.rooms && res.plan.rooms.length) {
      procState.selectedRoomId = res.plan.rooms[0].id;
    }
    renderSelectedRoomInspector();
    drawProcMap();
  } catch (err) {
    logClientAiError("Generate Plan", err);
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

function drawProcMap() {
  const canvas = pEl("procMapCanvas");
  if (!canvas || !procState.plan) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(420, Math.floor(rect.width));
  const h = 360;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "#100d16";
  ctx.fillRect(0, 0, w, h);

  // Optional translucent uploaded map image underlay
  if (procState.underlayImg) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.drawImage(procState.underlayImg, 0, 0, w, h);
    ctx.restore();
  }

  ctx.strokeStyle = "rgba(217, 174, 95, 0.08)";
  ctx.lineWidth = 1;
  for (let gx = 0; gx < w; gx += 36) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
  }
  for (let gy = 0; gy < h; gy += 36) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  const rooms = procState.plan.rooms || [];
  const edges = procState.plan.edges || [];
  const posById = {};
  for (const r of rooms) posById[r.id] = getRoomCanvasPos(r, w, h);

  for (const e of edges) {
    const a = posById[e.from];
    const b = posById[e.to];
    if (!a || !b) continue;
    ctx.save();
    ctx.beginPath();
    if (e.type === "secret") {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "#f2cf84";
      ctx.lineWidth = 2;
    } else if (e.type === "stairs") {
      ctx.strokeStyle = "#7ab8f5";
      ctx.lineWidth = 3;
    } else {
      ctx.strokeStyle = "rgba(201, 162, 85, 0.58)";
      ctx.lineWidth = 2.5;
    }
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  for (const r of rooms) {
    const p = posById[r.id];
    const arch = procState.archetypes.find((a) => a.id === r.archetype);
    const fill = arch ? arch.color : "#5f8ca8";
    const isSel = r.id === procState.selectedRoomId || r.id === procState.connectFromId;

    if (isSel) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 28, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(242, 207, 132, 0.24)";
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, 21, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = isSel ? 3 : 1.5;
    ctx.strokeStyle = r.locked ? "#7ae0aa" : isSel ? "#f2cf84" : "rgba(255,255,255,0.4)";
    ctx.stroke();

    const badges = [];
    if (r.locked) badges.push("🔒");
    if ((r.encounters || []).length) badges.push("⚔");
    if ((r.loot || []).length) badges.push("✦");
    if (r.npc && r.npc.name) badges.push("💬");
    ctx.fillStyle = "#fff";
    ctx.font = "600 11px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(badges.join("") || `L${r.level || 1}`, p.x, p.y + 4);

    ctx.font = "600 11px Inter, sans-serif";
    const shortName = r.name.length > 22 ? r.name.slice(0, 20) + "…" : r.name;
    const tw = ctx.measureText(shortName).width;
    ctx.fillStyle = "rgba(13, 12, 17, 0.88)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(p.x - tw / 2 - 6, p.y + 24, tw + 12, 17, 5);
    else ctx.rect(p.x - tw / 2 - 6, p.y + 24, tw + 12, 17);
    ctx.fill();
    ctx.fillStyle = isSel ? "#f2cf84" : "#ede6d6";
    ctx.fillText(shortName, p.x, p.y + 36);
  }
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

function renderSelectedRoomInspector() {
  const r = getSelectedRoom();
  const panel = pEl("procRoomInspector");
  if (!r) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");
  pEl("procEditName").value = r.name || "";
  pEl("procEditArch").value = r.archetype || "entrance";
  pEl("procEditLevel").value = r.level || 1;
  pEl("procEditLight").value = r.lighting?.color || "#ffd8a8";
  pEl("procEditFlicker").checked = Boolean(r.lighting?.flicker);
  pEl("procEditDesc").value = r.description || "";
  pEl("procLockRoomBtn").textContent = r.locked ? "🔒 Locked (Click to Unlock)" : "🔓 Lock Room";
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

  // Encounters pills with Faction, Behavior, Spawn Rule
  const encEl = pEl("procRoomEncList");
  encEl.innerHTML = "";
  (r.encounters || []).forEach((enc, idx) => {
    const fac = procState.factions.find((f) => Number(f.id) === Number(enc.faction || 1))?.name?.split(" ")[0] || "Hostile";
    const span = document.createElement("span");
    span.className = "prop-pill";
    span.innerHTML = `⚔ ${enc.count || 1}× ${escapeHtml(enc.name)} (CR ${enc.cr} • ${fac} • ${escapeHtml(enc.behavior || "guard")} • ${escapeHtml(enc.spawnRule || "placed")}) <button type="button" class="pill-x">✕</button>`;
    span.querySelector("button").addEventListener("click", () => {
      r.encounters.splice(idx, 1);
      renderSelectedRoomInspector();
      syncPlanJsonView();
      drawProcMap();
    });
    encEl.appendChild(span);
  });

  // NPC & Dialogue preview
  pEl("procNpcName").value = r.npc?.name || "";
  pEl("procNpcPersonality").value = r.npc?.personality || "";
  const dlgBox = pEl("procDlgPreview");
  const dlg = r.npc?.dialogue;
  if (dlg && dlg.greeting) {
    const lines = [`NPC Greeting: "${dlg.greeting}"`, ""];
    (dlg.branches || []).forEach((b, i) => {
      lines.push(`  [${i + 1}] Player: "${b.player}"`);
      if (b.npc) lines.push(`      → NPC: "${b.npc}"`);
    });
    dlgBox.textContent = lines.join("\n");
  } else {
    dlgBox.innerHTML = `No NPC dialogue in this room yet. Enter an NPC Name and click <strong>✦ AI Generate Dialogue</strong>.`;
  }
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
    await loadProceduralModulesList();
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
          ${m.hasPlan ? `<button type="button" class="pill-btn mod-load-btn" aria-label="Load plan for ${escapeHtml(m.folder)}">Load</button>` : ""}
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
          procState.plan = res.plan;
          procState.selectedRoomId = procState.plan.rooms?.[0]?.id || null;
          pEl("procModuleFolder").value = m.folder;
          renderSelectedRoomInspector();
          syncPlanJsonView();
          drawProcMap();
          showToast(`Loaded "${m.folder}" into the 2D Map Maker!`);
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
        if (!window.confirm(`Delete module "${m.folder}" from NWN2 modules/?\n\nA safety .zip backup will be saved in tools/dm-character-editor/backups/ before removal.`)) {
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
  } catch (err) {
    box.innerHTML = `<div class="empty-state">Failed to list modules: ${escapeHtml(err.message)}</div>`;
  }
}

function bindProceduralEvents() {
  pEl("procRefreshModsBtn")?.addEventListener("click", loadProceduralModulesList);
  pEl("procPresetLan")?.addEventListener("click", () => { pEl("procLmUrl").value = "http://192.168.4.152:1234/v1"; });
  pEl("procPresetLocal")?.addEventListener("click", () => { pEl("procLmUrl").value = "http://127.0.0.1:1234/v1"; });
  pEl("procTestLmBtn")?.addEventListener("click", testLmStudioConnection);

  document.querySelectorAll("[data-proc-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-proc-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      procState.mode = btn.dataset.procMode;
      pEl("procSingleArchRow").classList.toggle("hidden", procState.mode !== "room");
    });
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

  pEl("procAddEncBtn")?.addEventListener("click", () => {
    const r = getSelectedRoom();
    if (!r) return;
    const name = pEl("procEncName").value.trim() || "Dungeon Guard";
    r.encounters = r.encounters || [];
    r.encounters.push({
      name,
      template: "c_orc",
      cr: parseInt(pEl("procEncCr").value, 10) || 5,
      count: 1,
      role: pEl("procEncBehavior").value,
      faction: parseInt(pEl("procEncFaction").value, 10) || 1,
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
    syncPlanJsonView();
    drawProcMap();
  };
  for (const id of ["procEditName", "procEditArch", "procEditLevel", "procEditLight", "procEditFlicker", "procEditDesc"]) {
    pEl(id)?.addEventListener("input", syncRoomEdit);
    pEl(id)?.addEventListener("change", syncRoomEdit);
  }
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
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      let hitRoom = null;
      for (const r of procState.plan.rooms || []) {
        const p = getRoomCanvasPos(r, canvas.width, canvas.height);
        if (Math.hypot(mx - p.x, my - p.y) <= 24) {
          hitRoom = r;
          break;
        }
      }

      if (procState.mapTool === "add_room" && !hitRoom) {
        const nwn = canvasToNwnPos(mx, my, canvas.width, canvas.height);
        const newId = `room_${Date.now().toString().slice(-4)}`;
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
        procState.plan.rooms.push(newRoom);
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
        procState.plan.rooms = procState.plan.rooms.filter((x) => x.id !== hitRoom.id);
        procState.plan.edges = procState.plan.edges.filter((ed) => ed.from !== hitRoom.id && ed.to !== hitRoom.id);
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
      procState.draggingRoomId = hitRoom.id;
      canvas.setPointerCapture(e.pointerId);
      renderSelectedRoomInspector();
      drawProcMap();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!procState.draggingRoomId || !procState.plan) return;
      const r = (procState.plan.rooms || []).find((x) => x.id === procState.draggingRoomId);
      if (!r) return;
      const rect = canvas.getBoundingClientRect();
      const nwn = canvasToNwnPos(e.clientX - rect.left, e.clientY - rect.top, canvas.width, canvas.height);
      r.x = nwn.x;
      r.y = nwn.y;
      drawProcMap();
    });

    const endDrag = () => {
      if (procState.draggingRoomId) syncPlanJsonView();
      procState.draggingRoomId = null;
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
  }
}

window.addEventListener("DOMContentLoaded", bindProceduralEvents);
window.initProceduralStudio = initProceduralStudio;
