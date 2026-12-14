/* NWN2 EE DM Forge — Dramatis Personae & Narrative Builder (World-Building Bible Prototype — v4.3.0) */
(() => {
  const wlEl = (id) => document.getElementById(id);

  const wlState = {
    initialized: false,
    pillarsMeta: [],
    overlayLayers: [],
    polti36: [],
    mythicStructures: [],
    psychologyProfiles: [],
    activePillar: "history",
    activeLayer: "climate",
    visibleLayers: { climate: true, political: true, ethnic: false, religion: false, trade: false },
    bible: null,
    mapImgObj: null,
    drawStart: null,
    drawCur: null,
    googleDriveFolder: "",
  };

  async function wlGet(url) {
    const r = await fetch(url);
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  async function wlPost(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  function escH(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function getAiCfg() {
    return {
      useAi: wlEl("procUseAi")?.checked !== false,
      baseUrl: wlEl("procLmUrl")?.value?.trim() || "http://192.168.4.152:1234/v1",
      model: wlEl("procLmModel")?.value?.trim() || "",
      apiKey: wlEl("procLmKey")?.value?.trim() || "lm-studio",
    };
  }

  function drawLoreOverlayCanvas() {
    const cv = wlEl("wlOverlayCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    const W = cv.width, H = cv.height;
    ctx.fillStyle = "#0e0c16";
    ctx.fillRect(0, 0, W, H);

    if (wlState.mapImgObj) {
      ctx.drawImage(wlState.mapImgObj, 0, 0, W, H);
    } else {
      ctx.strokeStyle = "rgba(217,174,95,0.12)";
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      ctx.fillStyle = "rgba(242,207,132,0.75)";
      ctx.font = "600 14px Cinzel, Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillText("Upload a World Map to paint Climate, Political, Ethnic, Religious & Trade Overlays", W / 2, H / 2);
    }

    const overlays = wlState.bible?.overlays || {};
    wlState.overlayLayers.forEach((lay) => {
      if (!wlState.visibleLayers[lay.key]) return;
      const zones = overlays[lay.key] || [];
      zones.forEach((z) => {
        const x = (z.xPct / 100) * W;
        const y = (z.yPct / 100) * H;
        const rw = Math.max(24, (z.wPct || 14) / 100 * W);
        const rh = Math.max(20, (z.hPct || 12) / 100 * H);
        ctx.fillStyle = `${z.color || lay.color}33`;
        ctx.strokeStyle = z.color || lay.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.fillRect(x - rw / 2, y - rh / 2, rw, rh);
        ctx.strokeRect(x - rw / 2, y - rh / 2, rw, rh);
        ctx.setLineDash([]);
        ctx.fillStyle = "#fff8e7";
        ctx.font = "700 11px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(z.label || lay.key, x, y + 4);
      });
    });

    if (wlState.drawStart && wlState.drawCur) {
      const x1 = (wlState.drawStart.xPct / 100) * W;
      const y1 = (wlState.drawStart.yPct / 100) * H;
      const x2 = (wlState.drawCur.xPct / 100) * W;
      const y2 = (wlState.drawCur.yPct / 100) * H;
      ctx.fillStyle = "rgba(56,189,248,0.22)";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    }
  }

  function renderPillarTabsAndEntries() {
    const tabBar = wlEl("wlPillarTabs");
    if (tabBar) {
      tabBar.innerHTML = "";
      wlState.pillarsMeta.forEach((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `pill-btn ${m.key === wlState.activePillar ? "active" : ""}`;
        b.style.fontSize = "12px";
        const cnt = (wlState.bible?.pillars?.[m.key] || []).length;
        b.textContent = `${m.icon} ${m.title.split(" ")[0]} (${cnt})`;
        b.title = m.title;
        b.addEventListener("click", () => {
          wlState.activePillar = m.key;
          renderPillarTabsAndEntries();
        });
        tabBar.appendChild(b);
      });
    }

    const meta = wlState.pillarsMeta.find((m) => m.key === wlState.activePillar) || wlState.pillarsMeta[0];
    if (meta && wlEl("wlActivePillarTitle")) {
      wlEl("wlActivePillarTitle").textContent = `${meta.icon} ${meta.title}`;
      wlEl("wlActivePillarDesc").textContent = meta.desc;
    }

    const list = wlEl("wlEntriesList");
    if (!list || !wlState.bible) return;
    const entries = wlState.bible.pillars[wlState.activePillar] || [];
    if (!entries.length) {
      list.innerHTML = `<div class="empty-state" style="padding:14px;">No entries yet for this pillar. Click <strong>+ Add Entry</strong> or <strong>✨ AI Generate Pillar</strong>!</div>`;
      return;
    }
    list.innerHTML = "";
    entries.forEach((e, idx) => {
      const card = document.createElement("div");
      card.style.cssText = "padding:10px; border-radius:9px; background:rgba(15,13,24,0.82); border:1px solid var(--border-subtle); display:flex; flex-direction:column; gap:6px;";
      card.innerHTML = `
        <div style="display:flex; gap:6px; align-items:center;">
          <input type="text" class="forge-input wl-en-name" value="${escH(e.name)}" placeholder="Name / Title" style="flex:1; padding:4px 8px; font-size:12.5px; font-weight:700; color:var(--gold-bright);" />
          <input type="text" class="forge-input wl-en-sub" value="${escH(e.subtitle)}" placeholder="Era / Ruler / Language / Domain" style="flex:1; padding:4px 8px; font-size:12px;" />
          <button type="button" class="pill-btn wl-en-del" style="color:#f87171; padding:3px 7px;" title="Delete entry">✕</button>
        </div>
        <textarea rows="2" class="forge-input wl-en-sum" placeholder="Deep lore, history, customs, bloodlines, or hooks..." style="font-size:12px;">${escH(e.summary)}</textarea>
      `;
      card.querySelector(".wl-en-name").addEventListener("input", (ev) => { e.name = ev.target.value; });
      card.querySelector(".wl-en-sub").addEventListener("input", (ev) => { e.subtitle = ev.target.value; });
      card.querySelector(".wl-en-sum").addEventListener("input", (ev) => { e.summary = ev.target.value; });
      card.querySelector(".wl-en-del").addEventListener("click", () => {
        entries.splice(idx, 1);
        renderPillarTabsAndEntries();
      });
      list.appendChild(card);
    });
  }

  function renderLayerToggles() {
    const box = wlEl("wlLayerToggles");
    if (!box) return;
    box.innerHTML = "";
    wlState.overlayLayers.forEach((lay) => {
      const lbl = document.createElement("label");
      lbl.style.cssText = `display:inline-flex; align-items:center; gap:5px; padding:4px 9px; border-radius:999px; font-size:11.5px; cursor:pointer; border:1px solid ${lay.color}66; background:${wlState.visibleLayers[lay.key] ? lay.color + "22" : "rgba(15,13,24,0.7)"}; color:#f4efe6;`;
      lbl.innerHTML = `<input type="checkbox" ${wlState.visibleLayers[lay.key] ? "checked" : ""} /> ${escH(lay.label)}`;
      lbl.querySelector("input").addEventListener("change", (e) => {
        wlState.visibleLayers[lay.key] = e.target.checked;
        drawLoreOverlayCanvas();
      });
      box.appendChild(lbl);
    });
  }

  function bindWorldLoreEvents() {
    wlEl("wlWorldName")?.addEventListener("input", (e) => { if (wlState.bible) wlState.bible.worldName = e.target.value; });
    wlEl("wlWorldSeed")?.addEventListener("input", (e) => { if (wlState.bible) wlState.bible.worldSeed = e.target.value; });
    wlEl("wlDrawLayerSel")?.addEventListener("change", (e) => {
      wlState.activeLayer = e.target.value;
      wlState.visibleLayers[wlState.activeLayer] = true;
      renderLayerToggles();
      drawLoreOverlayCanvas();
    });

    wlEl("wlMapImgInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          wlState.mapImgObj = img;
          if (wlState.bible) wlState.bible.mapImageData = reader.result;
          drawLoreOverlayCanvas();
          showToast(`🖼 Loaded world map "${file.name}" for Climate & Political Overlays!`);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    // Click-and-drag overlay region painter
    const cv = wlEl("wlOverlayCanvas");
    if (cv) {
      const getPct = (ev) => {
        const r = cv.getBoundingClientRect();
        return {
          xPct: Math.max(1, Math.min(99, ((ev.clientX - r.left) / r.width) * 100)),
          yPct: Math.max(1, Math.min(99, ((ev.clientY - r.top) / r.height) * 100)),
        };
      };
      cv.addEventListener("mousedown", (ev) => {
        wlState.drawStart = getPct(ev);
        wlState.drawCur = wlState.drawStart;
      });
      cv.addEventListener("mousemove", (ev) => {
        if (!wlState.drawStart) return;
        wlState.drawCur = getPct(ev);
        drawLoreOverlayCanvas();
      });
      cv.addEventListener("mouseup", (ev) => {
        if (!wlState.drawStart || !wlState.bible) return;
        const end = getPct(ev);
        const cx = (wlState.drawStart.xPct + end.xPct) / 2;
        const cy = (wlState.drawStart.yPct + end.yPct) / 2;
        const wPct = Math.max(10, Math.abs(end.xPct - wlState.drawStart.xPct));
        const hPct = Math.max(9, Math.abs(end.yPct - wlState.drawStart.yPct));
        wlState.drawStart = null;
        wlState.drawCur = null;
        const lay = wlState.overlayLayers.find((l) => l.key === wlState.activeLayer) || { key: "climate", color: "#38bdf8", label: "Region" };
        const label = prompt(`Name this ${lay.label} region:`, `${lay.key.toUpperCase()} Zone ${(wlState.bible.overlays[lay.key] || []).length + 1}`);
        if (label && label.trim()) {
          wlState.bible.overlays[lay.key] = wlState.bible.overlays[lay.key] || [];
          wlState.bible.overlays[lay.key].push({ id: `ov_${Date.now()}`, label: label.trim(), color: lay.color, xPct: cx, yPct: cy, wPct, hPct, notes: "" });
        }
        drawLoreOverlayCanvas();
      });
    }

    wlEl("wlClearLayerBtn")?.addEventListener("click", () => {
      if (!wlState.bible) return;
      wlState.bible.overlays[wlState.activeLayer] = [];
      drawLoreOverlayCanvas();
      showToast(`Cleared ${wlState.activeLayer} overlay regions.`);
    });

    wlEl("wlAddEntryBtn")?.addEventListener("click", () => {
      if (!wlState.bible) return;
      wlState.bible.pillars[wlState.activePillar] = wlState.bible.pillars[wlState.activePillar] || [];
      wlState.bible.pillars[wlState.activePillar].push({ name: "New Entry", subtitle: "", summary: "" });
      renderPillarTabsAndEntries();
    });

    wlEl("wlAiGenPillarBtn")?.addEventListener("click", async () => {
      if (!wlState.bible) return;
      const btn = wlEl("wlAiGenPillarBtn");
      btn.disabled = true;
      btn.textContent = "✨ Forging Lore...";
      try {
        const res = await wlPost("/api/world/lore/generate", {
          worldName: wlState.bible.worldName,
          worldSeed: wlState.bible.worldSeed,
          pillar: wlState.activePillar,
          aiConfig: getAiCfg(),
        });
        wlState.bible.pillars[wlState.activePillar] = (wlState.bible.pillars[wlState.activePillar] || []).concat(res.entries || []);
        renderPillarTabsAndEntries();
        showToast(`✨ Generated ${(res.entries || []).length} lore entries (${res.source.toUpperCase()})!`);
      } catch (err) {
        showToast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = "✨ AI Generate Pillar";
      }
    });

    wlEl("wlSaveBibleBtn")?.addEventListener("click", async () => {
      try {
        const res = await wlPost("/api/world/lore/save", { bible: wlState.bible });
        if (!res.cancelled) showToast(`💾 Saved World Bible & Markdown to ${res.path}`);
      } catch (err) { showToast(err.message, true); }
    });

    wlEl("wlOpenBibleBtn")?.addEventListener("click", async () => {
      try {
        const res = await wlPost("/api/world/lore/open", {});
        if (!res.cancelled && res.bible) {
          wlState.bible = res.bible;
          if (wlEl("wlWorldName")) wlEl("wlWorldName").value = wlState.bible.worldName || "";
          if (wlEl("wlWorldSeed")) wlEl("wlWorldSeed").value = wlState.bible.worldSeed || "";
          if (wlState.bible.mapImageData) {
            const img = new Image();
            img.onload = () => { wlState.mapImgObj = img; drawLoreOverlayCanvas(); };
            img.src = wlState.bible.mapImageData;
          }
          renderPillarTabsAndEntries();
          drawLoreOverlayCanvas();
          showToast(`📂 Opened World Bible "${wlState.bible.worldName}"!`);
        }
      } catch (err) { showToast(err.message, true); }
    });

    wlEl("wlGoogleDriveSyncBtn")?.addEventListener("click", async () => {
      try {
        const res = await wlPost("/api/world/lore/gdrive-sync", {
          bible: wlState.bible,
          googleDriveFolder: wlState.googleDriveFolder,
          browse: !wlState.googleDriveFolder,
        });
        if (!res.cancelled) {
          wlState.googleDriveFolder = res.googleDriveFolder || wlState.googleDriveFolder;
          if (wlEl("wlGdriveStatusLbl")) wlEl("wlGdriveStatusLbl").textContent = `☁️ Synced to: ${res.folder}`;
          showToast(`☁️ Synced World Bible (.md + .json) to Google Drive: ${res.folder}`);
        }
      } catch (err) { showToast(err.message, true); }
    });

    // 4-Tab Narrative Studio Switching
    document.querySelectorAll(".wl-subtab-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const tab = b.dataset.wltab;
        document.querySelectorAll(".wl-subtab-btn").forEach((x) => {
          const on = x.dataset.wltab === tab;
          x.classList.toggle("active", on);
          x.setAttribute("aria-selected", on ? "true" : "false");
        });
        document.querySelectorAll(".wl-subtab-panel").forEach((p) => {
          p.classList.toggle("hidden", p.id !== `wlTab_${tab}`);
        });
      });
    });

    // Polti 36 + Mythic Arc Builder
    wlEl("wlGenPlotBtn")?.addEventListener("click", async () => {
      const btn = wlEl("wlGenPlotBtn");
      btn.disabled = true; btn.textContent = "✨ Forging Arc...";
      try {
        const res = await wlPost("/api/world/lore/plot", {
          worldName: wlState.bible?.worldName || "The Obsidian Citadels",
          worldSeed: wlState.bible?.worldSeed || "",
          poltiId: parseInt(wlEl("wlPoltiSel")?.value || "1", 10),
          structureId: wlEl("wlMythicSel")?.value || "heros_journey",
          realmContext: wlEl("wlPlotRealmIn")?.value.trim() || "",
          aiConfig: getAiCfg(),
        });
        if (res.arc) {
          wlState.bible.plotArcs = wlState.bible.plotArcs || [];
          wlState.bible.plotArcs.unshift(res.arc);
          renderPlotArcs();
          showToast(`📐 Generated "${res.arc.title}" (${res.source.toUpperCase()})!`);
        }
      } catch (err) { showToast(err.message, true); }
      finally { btn.disabled = false; btn.textContent = "✨ Generate Mythic Plot Arc"; }
    });

    // Dialogue Chain & DSM-5-TR Psychology Builder
    wlEl("wlDlgPsychSel")?.addEventListener("change", updatePsychCue);
    wlEl("wlGenDlgChainBtn")?.addEventListener("click", async () => {
      const btn = wlEl("wlGenDlgChainBtn");
      btn.disabled = true; btn.textContent = "✨ Writing Dialogue...";
      try {
        const res = await wlPost("/api/world/lore/dialogue-chain", {
          npcName: wlEl("wlDlgNpcIn")?.value.trim() || "High Forgemaster Torin",
          psychologyId: wlEl("wlDlgPsychSel")?.value || "none",
          factionContext: wlEl("wlDlgFactionIn")?.value.trim() || "",
          topic: wlEl("wlDlgTopicIn")?.value.trim() || "",
          aiConfig: getAiCfg(),
        });
        if (res.chain) {
          wlState.bible.dialogueChains = wlState.bible.dialogueChains || [];
          wlState.bible.dialogueChains.unshift(res.chain);
          renderDialogueChains();
          showToast(`💬 Built psychological dialogue chain for ${res.chain.npcName}!`);
        }
      } catch (err) { showToast(err.message, true); }
      finally { btn.disabled = false; btn.textContent = "✨ Build Psychological Dialogue Chain"; }
    });

    // NWScript (.nss) Scene Builder
    wlEl("wlGenScriptBtn")?.addEventListener("click", async () => {
      try {
        const res = await wlPost("/api/world/lore/script", {
          trigger: wlEl("wlScrTriggerSel")?.value || "OnEnter",
          action: wlEl("wlScrActionSel")?.value || "journal_advance",
          targetTag: wlEl("wlScrTagIn")?.value.trim() || "boss_npc",
          journalTag: wlEl("wlScrJrlIn")?.value.trim() || "main_quest",
          notes: `${wlState.bible?.worldName || "World"} narrative beat`,
        });
        if (wlEl("wlScrCodeOut")) wlEl("wlScrCodeOut").value = res.code || "";
        showToast(`📜 Generated ${res.filename}!`);
      } catch (err) { showToast(err.message, true); }
    });
    wlEl("wlCopyScriptBtn")?.addEventListener("click", () => {
      const code = wlEl("wlScrCodeOut")?.value || "";
      if (!code) return showToast("Generate a script first!", true);
      navigator.clipboard?.writeText(code).then(() => showToast("📋 Copied NWN2 NWScript (.nss) to clipboard!"));
    });
  }

  function updatePsychCue() {
    const id = wlEl("wlDlgPsychSel")?.value || "none";
    const p = wlState.psychologyProfiles.find((x) => x.id === id);
    if (wlEl("wlDlgPsychCue") && p) {
      wlEl("wlDlgPsychCue").textContent = `🧠 Roleplay & Behavioral Cue (${p.group}): ${p.rpCue}`;
    }
  }

  function renderPlotArcs() {
    const box = wlEl("wlPlotArcsList");
    const arcs = wlState.bible?.plotArcs || [];
    if (!box || !arcs.length) return;
    box.innerHTML = "";
    arcs.forEach((a) => {
      const card = document.createElement("div");
      card.style.cssText = "padding:12px; border-radius:10px; background:rgba(15,13,24,0.86); border:1px solid var(--border-gold);";
      const beatsHtml = (a.beats || []).map((b) => `<div style="padding:5px 8px; border-left:2px solid #2dd4bf; margin-top:5px; font-size:12px;"><strong style="color:#5eead4;">${escH(b.stage)}</strong> <span style="color:var(--text-dim);">(${escH(b.location || "")})</span><div>${escH(b.summary)}</div></div>`).join("");
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <strong style="color:var(--gold-bright); font-size:14px;">📐 ${escH(a.title)}</strong>
          <span class="tag-gold" style="font-size:11px;">Polti ${escH(a.polti)} • ${escH(a.structure)}</span>
        </div>
        <p style="font-size:12.5px; color:var(--text-muted); margin:6px 0;">${escH(a.premise)}</p>
        ${beatsHtml}
      `;
      box.appendChild(card);
    });
  }

  function renderDialogueChains() {
    const box = wlEl("wlDlgChainsList");
    const chains = wlState.bible?.dialogueChains || [];
    if (!box || !chains.length) return;
    box.innerHTML = "";
    chains.forEach((ch) => {
      const card = document.createElement("div");
      card.style.cssText = "padding:12px; border-radius:10px; background:rgba(15,13,24,0.86); border:1px solid rgba(192,132,252,0.45);";
      const nodesHtml = (ch.nodes || []).map((nd) => {
        const chHtml = (nd.choices || []).map((c) => `<div style="margin-left:14px; margin-top:5px; padding:5px 8px; border-left:2px solid var(--gold); font-size:12px;"><strong style="color:var(--gold-bright);">[${escH(c.tag || "Choice")}] Player:</strong> "${escH(c.player)}"<div style="color:#cbd5e1; margin-top:2px;">↳ <em>${escH(ch.npcName)}:</em> "${escH(c.nextNpc)}"</div></div>`).join("");
        return `<div style="margin-top:6px;"><div style="font-size:12.5px; color:#f4efe6;"><strong>${escH(ch.npcName)}:</strong> "${escH(nd.npcLine)}"</div>${chHtml}</div>`;
      }).join("");
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <strong style="color:#e9d5ff; font-size:13.5px;">💬 ${escH(ch.npcName)} — ${escH(ch.topic || "Dialogue Chain")}</strong>
          <span class="tag-gold" style="font-size:11px;">🧠 ${escH(ch.psychology)}</span>
        </div>
        ${nodesHtml}
      `;
      box.appendChild(card);
    });
  }

  async function initWorldLore() {
    if (!wlState.initialized) {
      bindWorldLoreEvents();
      wlState.initialized = true;
    }
    if (!wlState.bible) {
      try {
        const meta = await wlGet("/api/world/lore/meta");
        wlState.pillarsMeta = meta.pillars || [];
        wlState.overlayLayers = meta.overlayLayers || [];
        wlState.polti36 = meta.polti36 || [];
        wlState.mythicStructures = meta.mythicStructures || [];
        wlState.psychologyProfiles = meta.psychologyProfiles || [];
        wlState.bible = meta.defaultBible;
        wlState.googleDriveFolder = meta.googleDriveFolder || "";
        if (wlEl("wlWorldName")) wlEl("wlWorldName").value = wlState.bible.worldName || "";
        if (wlEl("wlWorldSeed")) wlEl("wlWorldSeed").value = wlState.bible.worldSeed || "";
        if (wlEl("wlPoltiSel")) {
          wlEl("wlPoltiSel").innerHTML = wlState.polti36.map((p) => `<option value="${p.id}">#${p.id} ${escH(p.name)} — ${escH(p.elements)}</option>`).join("");
        }
        if (wlEl("wlMythicSel")) {
          wlEl("wlMythicSel").innerHTML = wlState.mythicStructures.map((s) => `<option value="${s.id}">${escH(s.name)}</option>`).join("");
        }
        if (wlEl("wlDlgPsychSel")) {
          wlEl("wlDlgPsychSel").innerHTML = wlState.psychologyProfiles.map((p) => `<option value="${p.id}">${escH(p.name)}</option>`).join("");
          updatePsychCue();
        }
        if (wlEl("wlGdriveStatusLbl")) {
          wlEl("wlGdriveStatusLbl").textContent = wlState.googleDriveFolder
            ? `☁️ Google Drive Detected: ${wlState.googleDriveFolder}`
            : "☁️ Click Sync to Google Drive to pick your Drive folder";
        }
      } catch (err) {
        showToast(`World Lore init error: ${err.message}`, true);
        return;
      }
    }
    renderLayerToggles();
    renderPillarTabsAndEntries();
    drawLoreOverlayCanvas();
  }

  window.initWorldLore = initWorldLore;
})();
