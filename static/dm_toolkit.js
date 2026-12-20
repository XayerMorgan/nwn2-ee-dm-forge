/* NWN2 EE DM Forge — Visual Live DM Tabletop & Floating Palette Controller (v4.1.0) */
(() => {
  const dmEl = (id) => document.getElementById(id);

  const dmState = {
    initialized: false,
    install: {},
    state: {
      serverPresets: [],
      macros: [],
      stagingTray: [],
      autoSend: true,
      activeModule: "",
      paletteWidgets: { actions: true, scenes: true, voice: true, spawns: true },
    },
    vaultBics: [],
    modules: [],
    activePlan: null,
    selectedRoomIdx: 0,
    activeBicRel: "",
    activeLocalVars: [],
    activeInventory: null,
    specMarkdown: "",
  };

  async function dmApiGet(url) {
    const r = await fetch(url);
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  async function dmApiPost(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  function escHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  async function persistDmState() {
    const res = await dmApiPost("/api/dm/state", {
      serverPresets: dmState.state.serverPresets,
      macros: dmState.state.macros,
      stagingTray: dmState.state.stagingTray,
      autoSend: dmState.state.autoSend,
      activeModule: dmState.state.activeModule,
      paletteWidgets: dmState.state.paletteWidgets,
    });
    dmState.state = res.state;
  }

  // ---- AUTO-SEND TO NWN2 OR CLIPBOARD ----
  async function fireDmCommand(text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    const autoSend = dmEl("dmAutoSendChk")?.checked ?? true;
    try {
      const res = await dmApiPost("/api/dm/send", { text: clean, autoSend });
      if (window.ForgeAudio) window.ForgeAudio.playSfx("click");
      if (res.mode === "nwn2_sent") {
        showToast(`⚡ Sent straight to NWN2: ${clean}`);
      } else {
        showToast(res.note || `📋 Copied to clipboard: ${clean}`);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // ---- POP-OUT ALWAYS-ON-TOP FLOATING PALETTE ----
  async function openFloatingPalette() {
    try {
      if (window.pywebview?.api?.open_floating_palette) {
        const res = await window.pywebview.api.open_floating_palette();
        if (res?.ok) {
          showToast("🪟 Opened Always-On-Top Floating DM Palette!");
          return;
        }
      }
    } catch (_) {}
    window.open("/palette.html", "NWN2DMPalette", "width=365,height=680,resizable=yes,scrollbars=yes");
    showToast("🪟 Opened Floating DM Palette window!");
  }

  // ---- LAUNCH NWN2 ----
  async function triggerLaunch(dmMode, address = "") {
    try {
      const res = await dmApiPost("/api/dm/launch", { dmMode, connectAddress: address, toolset: false });
      showToast(`🚀 Launched: ${res.launched.join(" ")}`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // ---- WIDGET VISIBILITY ----
  function applyWidgetVisibility() {
    const w = dmState.state.paletteWidgets || {};
    ["actions", "scenes", "voice", "spawns"].forEach((k) => {
      const visible = w[k] !== false;
      dmEl(`dmCard_${k}`)?.classList.toggle("hidden", !visible);
      const chk = document.querySelector(`.dm-widget-chk[data-widget="${k}"]`);
      if (chk) chk.checked = visible;
    });
  }

  // ---- ACTIVE MODULE SCENES & LIVE CAST ----
  async function loadModuleIntoTabletop(folder) {
    dmState.state.activeModule = folder || "";
    const grid = dmEl("dmScenesGrid");
    if (!folder) {
      dmState.activePlan = null;
      if (grid) grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1; padding:18px;">Select an adventure module in the top bar to load your live room-by-room DM screen.</div>`;
      renderSceneCastChips();
      return;
    }
    if (folder === "__forged_live__") {
      const livePlan = typeof window.getActiveForgedPlan === "function" ? window.getActiveForgedPlan() : null;
      if (livePlan && Array.isArray(livePlan.rooms) && livePlan.rooms.length) {
        dmState.activePlan = livePlan;
        dmState.selectedRoomIdx = 0;
        renderScenesGrid();
        renderSceneCastChips();
        return;
      }
    }
    try {
      const res = await dmApiGet(`/api/procedural/modules/plan?folder=${encodeURIComponent(folder)}`);
      dmState.activePlan = res.plan;
      dmState.selectedRoomIdx = 0;
      renderScenesGrid();
      renderSceneCastChips();
      await persistDmState();
    } catch (err) {
      showToast(`Could not load module "${folder}": ${err.message}`, true);
    }
  }

  function renderScenesGrid() {
    const grid = dmEl("dmScenesGrid");
    if (!grid) return;
    const rooms = dmState.activePlan?.rooms || [];
    if (!rooms.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1; padding:14px;">No chambers found in this module.</div>`;
      return;
    }
    if (dmEl("dmSceneSubtitle")) {
      dmEl("dmSceneSubtitle").textContent = `${dmState.activePlan.moduleName || dmState.state.activeModule} • ${rooms.length} Chambers — Click any room to focus its NPCs`;
    }
    grid.innerHTML = "";
    rooms.forEach((rm, idx) => {
      const isSel = idx === dmState.selectedRoomIdx;
      const isBoss = idx === rooms.length - 1 || rm.archetype === "boss_chamber";
      const foeCount = (rm.encounters || []).reduce((acc, e) => acc + (parseInt(e.count, 10) || 1), 0);
      const npcs = Array.isArray(rm.npcs) ? rm.npcs : (rm.npc ? [rm.npc] : []);
      const card = document.createElement("button");
      card.type = "button";
      card.style.cssText = `text-align:left; padding:10px 11px; border-radius:10px; cursor:pointer; background:${isSel ? "rgba(45,212,191,0.14)" : "rgba(15,13,24,0.82)"}; border:1px solid ${isSel ? "#2dd4bf" : isBoss ? "rgba(250,204,21,0.45)" : "var(--border-subtle)"}; color:var(--text-main); display:flex; flex-direction:column; gap:4px;`;
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
          <strong style="color:${isBoss ? "#fde047" : "var(--gold-bright)"}; font-size:12.5px;">${isBoss ? "👑" : String(idx + 1).padStart(2, "0")} ${escHtml(rm.name || "Chamber")}</strong>
        </div>
        <div style="font-size:11px; color:var(--text-dim);">
          ${foeCount ? `⚔ ${foeCount} foe${foeCount === 1 ? "" : "s"}` : "🕊 Safe"} • ${npcs.length ? `🗣 ${npcs.map((n) => n.name).join(", ")}` : "No NPC"}
        </div>
      `;
      card.addEventListener("click", () => {
        dmState.selectedRoomIdx = idx;
        renderScenesGrid();
        renderSceneCastChips();
      });
      grid.appendChild(card);
    });
  }

  function renderSceneCastChips() {
    const box = dmEl("dmSceneCastChips");
    if (!box) return;
    const rooms = dmState.activePlan?.rooms || [];
    const curRoom = rooms[dmState.selectedRoomIdx];
    const cast = [];
    if (curRoom) {
      const npcs = Array.isArray(curRoom.npcs) ? curRoom.npcs : (curRoom.npc ? [curRoom.npc] : []);
      npcs.forEach((n) => { if (n?.name) cast.push({ name: n.name, greeting: n.dialogue?.greeting || "" }); });
      (curRoom.encounters || []).forEach((e) => { if (e?.name) cast.push({ name: e.name, greeting: "" }); });
    }
    if (!cast.length) {
      box.innerHTML = `<span style="font-size:11.5px; color:var(--text-dim);">Select a scene with NPCs, or type any character name below to speak in-character.</span>`;
      return;
    }
    box.innerHTML = "";
    cast.forEach((c) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pill-btn";
      btn.style.cssText = "border-color:var(--border-gold); color:var(--gold-bright); font-size:11.5px; padding:3px 9px;";
      btn.textContent = `🎭 ${c.name}`;
      btn.addEventListener("click", () => {
        if (dmEl("dmRpSpeaker")) dmEl("dmRpSpeaker").value = c.name;
        if (c.greeting && dmEl("dmRpInput")) dmEl("dmRpInput").value = c.greeting;
      });
      box.appendChild(btn);
    });
  }

  // ---- FANTASY LANGUAGE SCRAMBLER ----
  const LANG_SYLLABLES = {
    Elven: ["ael", "sil", "thal", "lor", "vyn", "iel", "ser", "mir", "cal", "eth"],
    Dwarven: ["khaz", "dorn", "grum", "bar", "thrak", "kuld", "mor", "dru", "grom", "kaz"],
    Abyssal: ["xar", "goth", "vraz", "zhl", "krax", "norg", "thaz", "qor", "mal", "skyr"],
    Infernal: ["asmo", "vel", "keth", "syr", "zar", "vok", "rax", "drel", "nox", "thal"],
    Draconic: ["bah", "kras", "vyrm", "saur", "thax", "vor", "drak", "ix", "szar", "keth"],
    "Thieves' Cant": ["twig", "brass", "cove", "nix", "lark", "chiv", "fence", "mark", "pip", "glim"],
    Orcish: ["gruk", "zog", "krag", "mok", "dakka", "ug", "snag", "thar", "borg", "gash"],
  };

  function scrambleFantasyLang(text, lang) {
    if (lang === "Common") return text;
    const syls = LANG_SYLLABLES[lang] || LANG_SYLLABLES.Elven;
    return text.replace(/[A-Za-z]+/g, (word) => {
      let h = 0;
      for (let i = 0; i < word.length; i++) h = (h * 31 + word.charCodeAt(i)) >>> 0;
      const parts = word.length > 6 ? 2 : 1;
      let out = "";
      for (let p = 0; p < parts; p++) out += syls[(h + p * 7) % syls.length];
      if (word[0] === word[0].toUpperCase()) out = out[0].toUpperCase() + out.slice(1);
      return out;
    });
  }

  // ---- PINNED MACROS & SPAWNS ----
  function renderPinnedMacrosAndSpawns() {
    const mBox = dmEl("dmMacrosBar");
    if (mBox) {
      mBox.innerHTML = "";
      (dmState.state.macros || []).forEach((m, idx) => {
        const chip = document.createElement("div");
        chip.style.cssText = "display:inline-flex; align-items:center; gap:4px; padding:4px 9px; border-radius:999px; background:rgba(217,174,95,0.12); border:1px solid var(--border-gold); font-size:11.5px;";
        chip.innerHTML = `
          <button type="button" class="mc-fire" style="background:none; border:none; color:var(--gold-bright); cursor:pointer; font-weight:600; padding:0;" title="${escHtml(m.cmd)}">⚡ ${escHtml(m.name)}</button>
          <button type="button" class="mc-del" style="background:none; border:none; color:#f87171; cursor:pointer; padding:0 2px;">✕</button>
        `;
        chip.querySelector(".mc-fire").addEventListener("click", () => fireDmCommand(m.cmd));
        chip.querySelector(".mc-del").addEventListener("click", async () => {
          dmState.state.macros.splice(idx, 1);
          await persistDmState();
          renderPinnedMacrosAndSpawns();
        });
        mBox.appendChild(chip);
      });
    }

    const sBox = dmEl("dmStagingTrayList");
    const tray = dmState.state.stagingTray || [];
    const macroCount = (dmState.state.macros || []).length;
    if (dmEl("dmStagingCountLbl")) {
      dmEl("dmStagingCountLbl").textContent = `${macroCount} macros · ${tray.length} / 20 staged`;
    }
    if (sBox) {
      sBox.innerHTML = "";
      tray.forEach((item, idx) => {
        const chip = document.createElement("div");
        chip.style.cssText = "display:inline-flex; align-items:center; gap:4px; padding:4px 9px; border-radius:999px; background:rgba(45,212,191,0.12); border:1px solid rgba(45,212,191,0.4); font-size:11.5px;";
        chip.innerHTML = `
          <button type="button" class="st-fire" style="background:none; border:none; color:#99f6e4; cursor:pointer; font-weight:600; padding:0;" title="${escHtml(item.resref)}">📦 ${escHtml(item.name)}</button>
          <button type="button" class="st-del" style="background:none; border:none; color:#f87171; cursor:pointer; padding:0 2px;">✕</button>
        `;
        chip.querySelector(".st-fire").addEventListener("click", () => {
          const cmd = item.kind === "Creature"
            ? `CreateObject(OBJECT_TYPE_CREATURE, "${item.resref}", GetLocation(GetFirstPC()));`
            : `##giveitem ${item.resref}`;
          fireDmCommand(cmd);
        });
        chip.querySelector(".st-del").addEventListener("click", async () => {
          dmState.state.stagingTray.splice(idx, 1);
          await persistDmState();
          renderPinnedMacrosAndSpawns();
        });
        sBox.appendChild(chip);
      });
    }
  }

  // ---- ADVANCED DRAWER: PRESETS, HERO AUDIT & SPEC ----
  function renderServerPresets() {
    const pBox = dmEl("dmServerPresetsList");
    if (!pBox) return;
    const presets = dmState.state.serverPresets || [];
    if (!presets.length) {
      pBox.innerHTML = `<div style="font-size:11.5px; color:var(--text-dim);">No saved server presets yet.</div>`;
      return;
    }
    pBox.innerHTML = "";
    presets.forEach((pr, idx) => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:7px; background:rgba(13,12,20,0.78); border:1px solid var(--border-subtle); font-size:12px;";
      row.innerHTML = `
        <div><strong style="color:var(--gold-bright);">${escHtml(pr.name)}</strong> <code style="color:#5eead4; font-size:11px;">${escHtml(pr.address)}</code></div>
        <div style="display:flex; gap:4px;">
          <button type="button" class="pill-btn pr-dm" style="font-size:11px; padding:2px 7px;">🎲 DM</button>
          <button type="button" class="pill-btn pr-pc" style="font-size:11px; padding:2px 7px;">⚔ Play</button>
          <button type="button" class="pill-btn pr-del" style="color:#f87171; padding:2px 6px;">✕</button>
        </div>
      `;
      row.querySelector(".pr-dm").addEventListener("click", () => triggerLaunch(true, pr.address));
      row.querySelector(".pr-pc").addEventListener("click", () => triggerLaunch(false, pr.address));
      row.querySelector(".pr-del").addEventListener("click", async () => {
        dmState.state.serverPresets.splice(idx, 1);
        await persistDmState();
        renderServerPresets();
      });
      pBox.appendChild(row);
    });
  }

  function renderBicSelector() {
    const sel = dmEl("dmBicSelect");
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = `<option value="">-- Select Hero (.bic) to Audit Flags & Local Vars --</option>`;
    (dmState.vaultBics || []).forEach((b) => {
      const opt = document.createElement("option");
      opt.value = b.relPath;
      opt.textContent = `[${b.vault}] ${b.name}`;
      sel.appendChild(opt);
    });
    if (prev && Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
  }

  async function inspectSelectedBic() {
    const rel = dmEl("dmBicSelect")?.value || "";
    if (!rel) return;
    try {
      const res = await dmApiGet(`/api/dm/inspect-bic?relPath=${encodeURIComponent(rel)}`);
      dmState.activeBicRel = rel;
      dmState.activeLocalVars = res.localVars || [];
      dmState.activeInventory = res.inventory || null;
      renderBicAuditUi();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function renderBicAuditUi() {
    const inv = dmState.activeInventory;
    const wBox = dmEl("dmWealthSummary");
    if (wBox && inv) {
      wBox.innerHTML = `<strong>Gold:</strong> ${inv.gold.toLocaleString()} gp • <strong>Equipped:</strong> ${inv.equippedValue.toLocaleString()} gp • <strong>Carried:</strong> ${inv.carriedValue.toLocaleString()} gp • <strong style="color:var(--gold-bright);">Total: ${inv.totalWealth.toLocaleString()} gp</strong>`;
    }
    const iBox = dmEl("dmItemFlagsList");
    if (iBox && inv) {
      iBox.innerHTML = "";
      inv.items.forEach((it) => {
        const row = document.createElement("div");
        row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:6px; padding:5px 7px; border-radius:6px; background:rgba(13,12,20,0.75); border:1px solid var(--border-subtle); flex-wrap:wrap; font-size:11.5px;";
        const mk = (k, l, c) => `<label style="display:inline-flex; align-items:center; gap:2px; cursor:pointer; font-size:10.5px;"><input type="checkbox" class="iflag-chk" data-flag="${k}" ${c ? "checked" : ""} />${l}</label>`;
        row.innerHTML = `
          <div><strong>${escHtml(it.name)}</strong> <span style="color:var(--text-dim);">(${it.container})</span></div>
          <div style="display:flex; gap:6px;">${mk("identified", "ID", it.identified)}${mk("plot", "Plot", it.plot)}${mk("stolen", "Stolen", it.stolen)}${mk("cursed", "Cursed", it.cursed)}${mk("dropable", "Drop", it.dropable)}</div>
        `;
        row.querySelectorAll(".iflag-chk").forEach((chk) => {
          chk.addEventListener("change", async (e) => {
            try {
              const res = await dmApiPost("/api/dm/item-flags", { relPath: dmState.activeBicRel, container: it.container, index: it.index, flags: { [e.target.dataset.flag]: e.target.checked } });
              dmState.activeInventory = res.inventory;
              showToast(`✓ Updated ${e.target.dataset.flag} on "${it.name}" (backup saved).`);
            } catch (err) { showToast(err.message, true); }
          });
        });
        iBox.appendChild(row);
      });
    }
    const vBox = dmEl("dmLocalVarsList");
    if (vBox) {
      vBox.innerHTML = "";
      dmState.activeLocalVars.forEach((lv, idx) => {
        const row = document.createElement("div");
        row.style.cssText = "display:flex; gap:5px; align-items:center;";
        row.innerHTML = `
          <input type="text" class="forge-input lv-name" value="${escHtml(lv.name)}" style="flex:1; padding:3px 6px; font-size:11.5px;" />
          <select class="forge-input lv-type" style="width:76px; padding:3px 4px; font-size:11.5px;">
            <option value="Int" ${lv.type === "Int" ? "selected" : ""}>Int</option>
            <option value="Float" ${lv.type === "Float" ? "selected" : ""}>Float</option>
            <option value="String" ${lv.type === "String" ? "selected" : ""}>String</option>
          </select>
          <input type="text" class="forge-input lv-val" value="${escHtml(lv.value)}" style="flex:1; padding:3px 6px; font-size:11.5px;" />
          <button type="button" class="pill-btn lv-del" style="color:#f87171; padding:2px 6px;">✕</button>
        `;
        row.querySelector(".lv-name").addEventListener("input", (e) => { lv.name = e.target.value; });
        row.querySelector(".lv-type").addEventListener("change", (e) => { lv.type = e.target.value; });
        row.querySelector(".lv-val").addEventListener("input", (e) => { lv.value = e.target.value; });
        row.querySelector(".lv-del").addEventListener("click", () => { dmState.activeLocalVars.splice(idx, 1); renderBicAuditUi(); });
        vBox.appendChild(row);
      });
    }
  }

  async function loadAndRenderSpec() {
    const out = dmEl("dmSpecViewer");
    if (!out) return;
    out.classList.remove("hidden");
    if (!dmState.specMarkdown) {
      try {
        const res = await dmApiGet("/api/dm/spec");
        dmState.specMarkdown = res.markdown || "";
      } catch (err) {
        dmState.specMarkdown = `Could not load specification: ${err.message}`;
      }
    }
    const q = (dmEl("dmSpecSearch")?.value || "").trim().toLowerCase();
    let lines = dmState.specMarkdown.split(/\r?\n/);
    if (q) lines = lines.filter((ln) => ln.toLowerCase().includes(q) || ln.startsWith("#"));
    out.textContent = lines.join("\n");
  }

  function bindDmToolkitEvents() {
    document.querySelectorAll(".dm-visual-tile[data-cmd]").forEach((btn) => {
      btn.addEventListener("click", () => fireDmCommand(btn.dataset.cmd));
    });

    dmEl("dmPopoutPaletteBtn")?.addEventListener("click", openFloatingPalette);
    dmEl("dmLaunchDmcBtn")?.addEventListener("click", () => triggerLaunch(true, ""));
    dmEl("dmLaunchPlayerBtn")?.addEventListener("click", () => triggerLaunch(false, ""));
    dmEl("dmToggleCustomizeBtn")?.addEventListener("click", () => {
      dmEl("dmWidgetCustomizer")?.classList.toggle("hidden");
    });
    dmEl("dmAutoSendChk")?.addEventListener("change", async (e) => {
      dmState.state.autoSend = e.target.checked;
      await persistDmState();
    });
    document.querySelectorAll(".dm-widget-chk").forEach((chk) => {
      chk.addEventListener("change", async (e) => {
        dmState.state.paletteWidgets = dmState.state.paletteWidgets || {};
        dmState.state.paletteWidgets[e.target.dataset.widget] = e.target.checked;
        applyWidgetVisibility();
        await persistDmState();
      });
    });

    dmEl("dmActiveModuleSel")?.addEventListener("change", (e) => loadModuleIntoTabletop(e.target.value));

    dmEl("dmSendVoiceBtn")?.addEventListener("click", () => {
      const txt = dmEl("dmRpInput")?.value.trim();
      if (!txt) return showToast("Type a line (or click ✨ AI Improv) first!", true);
      const sp = dmEl("dmRpSpeaker")?.value.trim();
      const lang = dmEl("dmRpLangSel")?.value || "Common";
      const body = lang === "Common" ? txt : `[${lang}]: ${scrambleFantasyLang(txt, lang)}`;
      fireDmCommand(sp ? `[${sp}] ${body}` : body);
    });

    dmEl("dmAiImprovBtn")?.addEventListener("click", async () => {
      const btn = dmEl("dmAiImprovBtn");
      const npcName = dmEl("dmRpSpeaker")?.value.trim() || "Dungeon Guide";
      const curRoom = (dmState.activePlan?.rooms || [])[dmState.selectedRoomIdx];
      const scene = curRoom ? `${curRoom.name} (${curRoom.description || ""})` : "a dark fantasy dungeon";
      const hint = dmEl("dmRpInput")?.value.trim() || "Deliver a sharp, atmospheric in-character line to the party.";
      const aiCfg = {
        useAi: dmEl("procUseAi")?.checked !== false,
        baseUrl: dmEl("procLmUrl")?.value?.trim() || "http://192.168.4.152:1234/v1",
        model: dmEl("procLmModel")?.value?.trim() || "",
        apiKey: dmEl("procLmKey")?.value?.trim() || "lm-studio",
      };
      btn.disabled = true;
      btn.textContent = "✨ Thinking...";
      try {
        const res = await dmApiPost("/api/dm/improv", { npcName, scene, hint, aiConfig: aiCfg });
        if (dmEl("dmRpInput") && res.line) dmEl("dmRpInput").value = res.line;
      } catch (err) {
        showToast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = "✨ AI Improv Line";
      }
    });

    dmEl("dmAddStagingBtn")?.addEventListener("click", async () => {
      const kind = dmEl("dmStageKind")?.value || "Item";
      const name = dmEl("dmStageName")?.value.trim();
      const resref = dmEl("dmStageResref")?.value.trim();
      if (!name || !resref) return showToast("Enter both a Button Label and ResRef / Command.", true);
      if (kind === "Macro") {
        dmState.state.macros.push({ name, cmd: resref, category: "Custom" });
      } else {
        if ((dmState.state.stagingTray || []).length >= 20) return showToast("Staging tray is full (20/20).", true);
        dmState.state.stagingTray.push({ name, resref, kind });
      }
      await persistDmState();
      if (dmEl("dmStageName")) dmEl("dmStageName").value = "";
      if (dmEl("dmStageResref")) dmEl("dmStageResref").value = "";
      renderPinnedMacrosAndSpawns();
      showToast(`Pinned "${name}" to Tabletop & Floating Palette!`);
    });

    dmEl("dmAddPresetBtn")?.addEventListener("click", async () => {
      const name = dmEl("dmPresetName")?.value.trim();
      const address = dmEl("dmPresetAddr")?.value.trim();
      if (!name || !address) return showToast("Enter Server Name and IP:Port.", true);
      dmState.state.serverPresets.push({ name, address, dmMode: true });
      await persistDmState();
      if (dmEl("dmPresetName")) dmEl("dmPresetName").value = "";
      if (dmEl("dmPresetAddr")) dmEl("dmPresetAddr").value = "";
      renderServerPresets();
    });

    dmEl("dmBicSelect")?.addEventListener("change", inspectSelectedBic);
    dmEl("dmRefreshBicsBtn")?.addEventListener("click", initDmToolkit);
    dmEl("dmAddLocalVarBtn")?.addEventListener("click", () => {
      if (!dmState.activeBicRel) return showToast("Select a Hero (.bic) first.", true);
      dmState.activeLocalVars.push({ name: "NEW_VAR", type: "Int", value: 1 });
      renderBicAuditUi();
    });
    dmEl("dmSaveLocalVarsBtn")?.addEventListener("click", async () => {
      if (!dmState.activeBicRel) return showToast("Select a Hero (.bic) first.", true);
      try {
        const res = await dmApiPost("/api/dm/gff/vars", { relPath: dmState.activeBicRel, variables: dmState.activeLocalVars });
        dmState.activeLocalVars = res.localVars || [];
        renderBicAuditUi();
        showToast("💾 Saved Local Variables (backup created)!");
      } catch (err) { showToast(err.message, true); }
    });

    dmEl("dmLoadSpecBtn")?.addEventListener("click", loadAndRenderSpec);
    dmEl("dmSpecSearch")?.addEventListener("input", () => {
      if (!dmEl("dmSpecViewer")?.classList.contains("hidden")) loadAndRenderSpec();
    });
  }

  async function initDmToolkit() {
    if (!dmState.initialized) {
      bindDmToolkitEvents();
      dmState.initialized = true;
    }
    try {
      const [data, modData] = await Promise.all([
        dmApiGet("/api/dm/status"),
        dmApiGet("/api/procedural/modules").catch(() => ({ modules: [] })),
      ]);
      dmState.install = data.install || {};
      dmState.state = data.state || dmState.state;
      dmState.vaultBics = data.vaultBics || [];
      dmState.modules = modData.modules || [];

      if (dmEl("dmAutoSendChk")) dmEl("dmAutoSendChk").checked = dmState.state.autoSend === true;
      const goatBadge = dmEl("dmGoatStatusBadge");
      if (goatBadge) {
        goatBadge.textContent = dmState.install.goatInstalled ? "✓ G.O.A.T. (version.dll) Active" : "○ G.O.A.T. Not Installed (Optional)";
      }
      const modSel = dmEl("dmActiveModuleSel");
      if (modSel) {
        modSel.innerHTML = `<option value="">-- Load Active Adventure Module --</option>`;
        const livePlan = typeof window.getActiveForgedPlan === "function" ? window.getActiveForgedPlan() : null;
        if (livePlan && Array.isArray(livePlan.rooms) && livePlan.rooms.length > 1) {
          const liveOpt = document.createElement("option");
          liveOpt.value = "__forged_live__";
          liveOpt.textContent = `★ Active Forged: ${livePlan.moduleName || "Current Dungeon"} (${livePlan.rooms.length} rooms)`;
          modSel.appendChild(liveOpt);
        }
        dmState.modules.forEach((m) => {
          const opt = document.createElement("option");
          opt.value = m.folder;
          opt.textContent = m.folder;
          modSel.appendChild(opt);
        });
        if (window._dmLaunchLiveForged && livePlan && livePlan.rooms.length > 1) {
          window._dmLaunchLiveForged = false;
          modSel.value = "__forged_live__";
          loadModuleIntoTabletop("__forged_live__");
        } else if (dmState.state.activeModule && dmState.modules.some((m) => m.folder === dmState.state.activeModule)) {
          modSel.value = dmState.state.activeModule;
          loadModuleIntoTabletop(dmState.state.activeModule);
        } else if (livePlan && livePlan.rooms.length > 1) {
          modSel.value = "__forged_live__";
          loadModuleIntoTabletop("__forged_live__");
        }
      }
      applyWidgetVisibility();
      renderPinnedMacrosAndSpawns();
      renderServerPresets();
      renderBicSelector();
    } catch (err) {
      showToast(`Live DM Tabletop load error: ${err.message}`, true);
    }
  }

  window.initDmToolkit = initDmToolkit;
})();
