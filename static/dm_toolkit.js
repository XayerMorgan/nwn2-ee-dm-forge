/* NWN2 EE DM Forge — Module 6: All-in-One Live DM Command Deck (v4.0.0) */
(() => {
  const dmEl = (id) => document.getElementById(id);

  const dmState = {
    initialized: false,
    install: {},
    state: { serverPresets: [], macros: [], stagingTray: [] },
    commands: [],
    vfxCatalog: [],
    vaultBics: [],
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

  function copyText(text, label = "Copied") {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(`📋 ${label}: ${text}`)).catch(() => showToast(text));
    } else {
      showToast(text);
    }
  }

  function escHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  async function persistDmState() {
    const res = await dmApiPost("/api/dm/state", {
      serverPresets: dmState.state.serverPresets,
      macros: dmState.state.macros,
      stagingTray: dmState.state.stagingTray,
    });
    dmState.state = res.state;
  }

  // ---- TAB 1: LAUNCHER & G.O.A.T. ----
  function renderLaunchTab() {
    const inst = dmState.install || {};
    if (dmEl("dmExePathLbl")) {
      dmEl("dmExePathLbl").textContent = inst.nwn2Exe || "Not detected — configure Game Install folder in AI & Audio Settings";
    }
    const goatBadge = dmEl("dmGoatStatusBadge");
    if (goatBadge) {
      if (inst.goatInstalled) {
        goatBadge.textContent = "✓ G.O.A.T. (version.dll) Detected";
        goatBadge.style.borderColor = "#34d399";
        goatBadge.style.color = "#6ee7b7";
      } else {
        goatBadge.textContent = "○ G.O.A.T. Not Installed (Optional EE x64 Proxy)";
        goatBadge.style.borderColor = "var(--border-gold)";
        goatBadge.style.color = "var(--text-dim)";
      }
    }
    const pBox = dmEl("dmServerPresetsList");
    if (!pBox) return;
    const presets = dmState.state.serverPresets || [];
    if (!presets.length) {
      pBox.innerHTML = `<div class="empty-state" style="padding:12px;">No saved server presets yet. Add your LAN or PW server below.</div>`;
      return;
    }
    pBox.innerHTML = "";
    presets.forEach((pr, idx) => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px; border-radius:8px; background:rgba(15,13,24,0.8); border:1px solid var(--border-subtle); flex-wrap:wrap;";
      row.innerHTML = `
        <div>
          <strong style="color:var(--gold-bright); font-size:13px;">${escHtml(pr.name)}</strong>
          <span style="font-family:Consolas,monospace; font-size:12px; color:#5eead4; margin-left:8px;">${escHtml(pr.address)}</span>
          ${pr.notes ? `<div style="font-size:11.5px; color:var(--text-dim);">${escHtml(pr.notes)}</div>` : ""}
        </div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="pill-btn pr-dm" style="border-color:var(--gold); color:var(--gold-bright);">🎲 Join as DM (-dmc)</button>
          <button type="button" class="pill-btn pr-pc">⚔ Join as Player</button>
          <button type="button" class="pill-btn pr-del" title="Remove preset" style="color:#f87171;">✕</button>
        </div>
      `;
      row.querySelector(".pr-dm").addEventListener("click", () => triggerLaunch(true, pr.address, false));
      row.querySelector(".pr-pc").addEventListener("click", () => triggerLaunch(false, pr.address, false));
      row.querySelector(".pr-del").addEventListener("click", async () => {
        dmState.state.serverPresets.splice(idx, 1);
        await persistDmState();
        renderLaunchTab();
      });
      pBox.appendChild(row);
    });
  }

  async function triggerLaunch(dmMode, address = "", toolset = false) {
    try {
      const res = await dmApiPost("/api/dm/launch", { dmMode, connectAddress: address, toolset });
      showToast(`🚀 Launched: ${res.launched.join(" ")}`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // ---- TAB 2: dm_* CONSOLE & MACROS ----
  function renderConsoleAndMacros() {
    const mBox = dmEl("dmMacrosBar");
    if (mBox) {
      const macros = dmState.state.macros || [];
      mBox.innerHTML = "";
      macros.forEach((m, idx) => {
        const chip = document.createElement("div");
        chip.style.cssText = "display:inline-flex; align-items:center; gap:5px; padding:4px 9px; border-radius:999px; background:rgba(217,174,95,0.13); border:1px solid var(--border-gold); font-size:12px;";
        chip.innerHTML = `
          <button type="button" class="mc-copy" style="background:none; border:none; color:var(--gold-bright); cursor:pointer; font-weight:600; padding:0;" title="${escHtml(m.cmd)}">📋 ${escHtml(m.name)}</button>
          <code style="font-size:11px; color:#5eead4;">${escHtml(m.cmd)}</code>
          <button type="button" class="mc-del" style="background:none; border:none; color:#f87171; cursor:pointer; padding:0 2px;" title="Delete macro">✕</button>
        `;
        chip.querySelector(".mc-copy").addEventListener("click", () => copyText(m.cmd, `Macro "${m.name}"`));
        chip.querySelector(".mc-del").addEventListener("click", async () => {
          dmState.state.macros.splice(idx, 1);
          await persistDmState();
          renderConsoleAndMacros();
        });
        mBox.appendChild(chip);
      });
    }

    const q = (dmEl("dmCmdSearch")?.value || "").trim().toLowerCase();
    const useChatPrefix = dmEl("dmCmdChatPrefixChk")?.checked ?? true;
    const cBox = dmEl("dmCommandsList");
    if (!cBox) return;
    const filtered = (dmState.commands || []).filter((c) => !q || `${c.cmd} ${c.cat} ${c.desc}`.toLowerCase().includes(q));
    cBox.innerHTML = "";
    filtered.forEach((c) => {
      const card = document.createElement("div");
      card.style.cssText = "display:flex; flex-direction:column; gap:6px; padding:9px 11px; border-radius:9px; background:rgba(15,13,24,0.78); border:1px solid var(--border-subtle);";
      const argInputs = (c.args || []).map((a) => `<input type="text" class="forge-input dm-arg-in" data-arg="${escHtml(a)}" placeholder="${escHtml(a)}" style="width:110px; padding:3px 7px; font-size:12px;" />`).join("");
      card.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <div>
            <code style="color:#5eead4; font-size:13px; font-weight:700;">${escHtml(c.cmd)}</code>
            <span class="tag-gold" style="margin-left:6px; font-size:10px;">${escHtml(c.cat)}</span>
          </div>
          <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
            ${argInputs}
            <button type="button" class="pill-btn cmd-copy" style="border-color:var(--lcars-teal); color:#b2f5ea;">📋 Copy</button>
            <button type="button" class="pill-btn cmd-pin" title="Pin to custom macro bar">+ Macro</button>
          </div>
        </div>
        <div style="font-size:11.5px; color:var(--text-dim);">${escHtml(c.desc)}</div>
      `;
      const buildStr = () => {
        const vals = Array.from(card.querySelectorAll(".dm-arg-in")).map((inp) => inp.value.trim()).filter(Boolean);
        const prefix = useChatPrefix ? "##" : "";
        return `${prefix}${c.cmd}${vals.length ? " " + vals.join(" ") : ""}`;
      };
      card.querySelector(".cmd-copy").addEventListener("click", () => copyText(buildStr(), "Command copied"));
      card.querySelector(".cmd-pin").addEventListener("click", async () => {
        const full = buildStr();
        dmState.state.macros.push({ name: c.cmd, cmd: full, category: c.cat });
        await persistDmState();
        renderConsoleAndMacros();
        showToast(`Pinned "${full}" to your DM Macro Bar!`);
      });
      cBox.appendChild(card);
    });
  }

  // ---- TAB 3: INVENTORY FLAGS & LOCAL VARIABLES (CAOS81-STYLE) ----
  function renderBicSelector() {
    const sel = dmEl("dmBicSelect");
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = `<option value="">-- Select any Local / DM / Server Vault Character (.bic) --</option>`;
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
      wBox.innerHTML = `
        <span><strong>Gold:</strong> ${inv.gold.toLocaleString()} gp</span> •
        <span><strong>Equipped Value:</strong> ${inv.equippedValue.toLocaleString()} gp</span> •
        <span><strong>Carried Value:</strong> ${inv.carriedValue.toLocaleString()} gp</span> •
        <span style="color:var(--gold-bright);"><strong>Total Wealth:</strong> ${inv.totalWealth.toLocaleString()} gp</span>
      `;
    }
    const iBox = dmEl("dmItemFlagsList");
    if (iBox && inv) {
      if (!inv.items.length) {
        iBox.innerHTML = `<div class="empty-state" style="padding:10px;">No items in this character's inventory.</div>`;
      } else {
        iBox.innerHTML = "";
        inv.items.forEach((it) => {
          const row = document.createElement("div");
          row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 8px; border-radius:7px; background:rgba(13,12,20,0.75); border:1px solid var(--border-subtle); flex-wrap:wrap; font-size:12px;";
          const mkChk = (key, lbl, checked) => `<label style="display:inline-flex; align-items:center; gap:3px; cursor:pointer; font-size:11px; color:var(--text-muted);"><input type="checkbox" class="iflag-chk" data-flag="${key}" ${checked ? "checked" : ""} />${lbl}</label>`;
          row.innerHTML = `
            <div style="min-width:170px;">
              <span class="tag-gold" style="font-size:10px;">${escHtml(it.container)}</span>
              <strong style="color:var(--text-main); margin-left:4px;">${escHtml(it.name)}</strong>
              <span style="color:var(--text-dim); font-size:11px;"> ×${it.stack} (${it.totalCost.toLocaleString()} gp)</span>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              ${mkChk("identified", "Identified", it.identified)}
              ${mkChk("plot", "Plot", it.plot)}
              ${mkChk("stolen", "Stolen", it.stolen)}
              ${mkChk("cursed", "Cursed", it.cursed)}
              ${mkChk("dropable", "Droppable", it.dropable)}
            </div>
          `;
          row.querySelectorAll(".iflag-chk").forEach((chk) => {
            chk.addEventListener("change", async (e) => {
              try {
                const res = await dmApiPost("/api/dm/item-flags", {
                  relPath: dmState.activeBicRel,
                  container: it.container,
                  index: it.index,
                  flags: { [e.target.dataset.flag]: e.target.checked },
                });
                dmState.activeInventory = res.inventory;
                showToast(`✓ Updated ${e.target.dataset.flag} flag on "${it.name}" (backup saved).`);
              } catch (err) {
                showToast(err.message, true);
              }
            });
          });
          iBox.appendChild(row);
        });
      }
    }

    const vBox = dmEl("dmLocalVarsList");
    if (vBox) {
      if (!dmState.activeLocalVars.length) {
        vBox.innerHTML = `<div class="empty-state" style="padding:10px;">No Local Variables (VarTable) on this character yet. Click <strong>+ Add Variable</strong> to create one.</div>`;
      } else {
        vBox.innerHTML = "";
        dmState.activeLocalVars.forEach((lv, idx) => {
          const row = document.createElement("div");
          row.style.cssText = "display:flex; gap:6px; align-items:center; flex-wrap:wrap; padding:5px 7px; border-radius:7px; background:rgba(13,12,20,0.75); border:1px solid var(--border-subtle);";
          row.innerHTML = `
            <input type="text" class="forge-input lv-name" value="${escHtml(lv.name)}" placeholder="Variable Name" style="flex:1; min-width:130px; padding:4px 7px; font-size:12px;" />
            <select class="forge-input lv-type" style="width:92px; padding:4px 6px; font-size:12px;">
              <option value="Int" ${lv.type === "Int" ? "selected" : ""}>Int</option>
              <option value="Float" ${lv.type === "Float" ? "selected" : ""}>Float</option>
              <option value="String" ${lv.type === "String" ? "selected" : ""}>String</option>
            </select>
            <input type="text" class="forge-input lv-val" value="${escHtml(lv.value)}" placeholder="Value" style="flex:1; min-width:110px; padding:4px 7px; font-size:12px;" />
            <button type="button" class="pill-btn lv-del" style="color:#f87171; padding:3px 7px;">✕</button>
          `;
          row.querySelector(".lv-name").addEventListener("input", (e) => { lv.name = e.target.value; });
          row.querySelector(".lv-type").addEventListener("change", (e) => { lv.type = e.target.value; });
          row.querySelector(".lv-val").addEventListener("input", (e) => { lv.value = e.target.value; });
          row.querySelector(".lv-del").addEventListener("click", () => {
            dmState.activeLocalVars.splice(idx, 1);
            renderBicAuditUi();
          });
          vBox.appendChild(row);
        });
      }
    }
  }

  // ---- TAB 4: ROLEPLAY LANGUAGES, VFX & 20-SLOT STAGING TRAY (DMFI-STYLE) ----
  const LANG_SYLLABLES = {
    Elven: ["ael", "sil", "thal", "lor", "vyn", "iel", "ser", "mir", "cal", "eth"],
    Dwarven: ["khaz", "dorn", "grum", "bar", "thrak", "kuld", "mor", "dru", "grom", "kaz"],
    Abyssal: ["xar", "goth", "vraz", "zhl", "krax", "norg", "thaz", "qor", "mal", "skyr"],
    Infernal: ["asmo", "vel", "keth", "syr", "zar", "vok", "rax", "drel", "nox", "thal"],
    Draconic: ["bah", "kras", "vyrm", "saur", "thax", "vor", "drak", "ix", "szar", "keth"],
    "Thieves' Cant": ["twig", "brass", "cove", "nix", "lark", "chiv", "fence", "mark", "pip", "glim"],
    Orcish: ["gruk", "zog", "krag", "mok", "dakka", "ug", "snag", "thar", "borg", "gash"],
    Undercommon: ["ilith", "xil", "drow", "ssin", "vha", "zau", "nyr", "velk", "ul", "kyr"],
  };

  function scrambleFantasyLang(text, lang) {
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

  function renderVfxAndStaging() {
    const q = (dmEl("dmVfxSearch")?.value || "").trim().toLowerCase();
    const vBox = dmEl("dmVfxList");
    if (vBox) {
      const list = (dmState.vfxCatalog || []).filter((v) => !q || `${v.name} ${v.const} ${v.cat}`.toLowerCase().includes(q));
      vBox.innerHTML = "";
      list.forEach((v) => {
        const chip = document.createElement("div");
        chip.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 9px; border-radius:8px; background:rgba(13,12,20,0.75); border:1px solid var(--border-subtle); font-size:12px;";
        chip.innerHTML = `
          <div>
            <strong style="color:var(--gold-bright);">${escHtml(v.name)}</strong>
            <code style="color:#5eead4; font-size:11px; margin-left:6px;">${escHtml(v.const)} (${v.id})</code>
          </div>
          <button type="button" class="pill-btn vfx-copy" style="font-size:11px; padding:2px 8px;">📋 Copy NWScript</button>
        `;
        chip.querySelector(".vfx-copy").addEventListener("click", () => {
          const snip = `ApplyEffectToObject(DURATION_TYPE_${v.type.toUpperCase()}, EffectVisualEffect(${v.const}), oTarget${v.type === "Duration" ? ", 30.0" : ""});`;
          copyText(snip, `VFX ${v.name}`);
        });
        vBox.appendChild(chip);
      });
    }

    const sBox = dmEl("dmStagingTrayList");
    if (sBox) {
      const tray = dmState.state.stagingTray || [];
      if (dmEl("dmStagingCountLbl")) dmEl("dmStagingCountLbl").textContent = `${tray.length} / 20 Slots Used`;
      if (!tray.length) {
        sBox.innerHTML = `<div class="empty-state" style="padding:10px;">Your 20-Slot DM Staging Tray is empty. Pin favorite items, creatures, or ResRefs below for instant live-session recall!</div>`;
      } else {
        sBox.innerHTML = "";
        tray.forEach((item, idx) => {
          const row = document.createElement("div");
          row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:7px; background:rgba(15,13,24,0.8); border:1px solid var(--border-subtle); font-size:12px;";
          row.innerHTML = `
            <div>
              <span class="tag-gold" style="font-size:10px;">${escHtml(item.kind || "Item")}</span>
              <strong style="color:var(--text-main); margin-left:4px;">${escHtml(item.name)}</strong>
              <code style="color:#5eead4; font-size:11px; margin-left:6px;">${escHtml(item.resref)}</code>
            </div>
            <div style="display:flex; gap:5px;">
              <button type="button" class="pill-btn st-copy" style="font-size:11px; padding:2px 8px;">📋 Copy Spawn</button>
              <button type="button" class="pill-btn st-del" style="color:#f87171; padding:2px 6px;">✕</button>
            </div>
          `;
          row.querySelector(".st-copy").addEventListener("click", () => {
            const cmd = item.kind === "Creature"
              ? `CreateObject(OBJECT_TYPE_CREATURE, "${item.resref}", GetLocation(GetFirstPC()));`
              : `##giveitem ${item.resref}`;
            copyText(cmd, `Staging Slot #${idx + 1}`);
          });
          row.querySelector(".st-del").addEventListener("click", async () => {
            dmState.state.stagingTray.splice(idx, 1);
            await persistDmState();
            renderVfxAndStaging();
          });
          sBox.appendChild(row);
        });
      }
    }
  }

  // ---- TAB 5: EMBEDDED DM TOOLS SPECIFICATION ----
  async function loadAndRenderSpec() {
    if (!dmState.specMarkdown) {
      try {
        const res = await dmApiGet("/api/dm/spec");
        dmState.specMarkdown = res.markdown || "";
      } catch (err) {
        dmState.specMarkdown = `Could not load specification: ${err.message}`;
      }
    }
    const q = (dmEl("dmSpecSearch")?.value || "").trim().toLowerCase();
    const out = dmEl("dmSpecViewer");
    if (!out) return;
    let lines = dmState.specMarkdown.split(/\r?\n/);
    if (q) {
      lines = lines.filter((ln) => ln.toLowerCase().includes(q) || ln.startsWith("#"));
    }
    out.textContent = lines.join("\n");
  }

  function switchDmSubTab(tabName) {
    document.querySelectorAll(".dm-subtab-btn").forEach((b) => {
      const active = b.dataset.dmtab === tabName;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".dm-subtab-panel").forEach((p) => {
      p.classList.toggle("hidden", p.id !== `dmTab_${tabName}`);
    });
    if (tabName === "spec") loadAndRenderSpec();
  }

  function bindDmToolkitEvents() {
    document.querySelectorAll(".dm-subtab-btn").forEach((b) => {
      b.addEventListener("click", () => switchDmSubTab(b.dataset.dmtab));
    });

    dmEl("dmLaunchDmcBtn")?.addEventListener("click", () => triggerLaunch(true, dmEl("dmQuickConnectAddr")?.value || "", false));
    dmEl("dmLaunchPlayerBtn")?.addEventListener("click", () => triggerLaunch(false, dmEl("dmQuickConnectAddr")?.value || "", false));
    dmEl("dmLaunchToolsetBtn")?.addEventListener("click", () => triggerLaunch(false, "", true));

    dmEl("dmAddPresetBtn")?.addEventListener("click", async () => {
      const name = dmEl("dmPresetName")?.value.trim();
      const address = dmEl("dmPresetAddr")?.value.trim();
      if (!name || !address) return showToast("Enter both a Server Name and IP:Port address.", true);
      dmState.state.serverPresets.push({ name, address, dmMode: true, notes: dmEl("dmPresetNotes")?.value.trim() || "" });
      await persistDmState();
      if (dmEl("dmPresetName")) dmEl("dmPresetName").value = "";
      if (dmEl("dmPresetAddr")) dmEl("dmPresetAddr").value = "";
      if (dmEl("dmPresetNotes")) dmEl("dmPresetNotes").value = "";
      renderLaunchTab();
      showToast(`Saved server preset "${name}".`);
    });

    dmEl("dmCmdSearch")?.addEventListener("input", renderConsoleAndMacros);
    dmEl("dmCmdChatPrefixChk")?.addEventListener("change", renderConsoleAndMacros);

    dmEl("dmBicSelect")?.addEventListener("change", inspectSelectedBic);
    dmEl("dmRefreshBicsBtn")?.addEventListener("click", initDmToolkit);
    dmEl("dmAddLocalVarBtn")?.addEventListener("click", () => {
      if (!dmState.activeBicRel) return showToast("Select a character (.bic) first.", true);
      dmState.activeLocalVars.push({ name: "NEW_VAR", type: "Int", value: 1 });
      renderBicAuditUi();
    });
    dmEl("dmSaveLocalVarsBtn")?.addEventListener("click", async () => {
      if (!dmState.activeBicRel) return showToast("Select a character (.bic) first.", true);
      try {
        const res = await dmApiPost("/api/dm/gff/vars", {
          relPath: dmState.activeBicRel,
          variables: dmState.activeLocalVars,
        });
        dmState.activeLocalVars = res.localVars || [];
        renderBicAuditUi();
        showToast(`💾 Saved ${dmState.activeLocalVars.length} Local Variables (automatic backup created)!`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // DMFI Language Scrambler & Voice Throw
    const updateRpPreview = () => {
      const text = dmEl("dmRpInput")?.value || "";
      const lang = dmEl("dmRpLangSel")?.value || "Elven";
      const speaker = dmEl("dmRpSpeaker")?.value.trim();
      const scrambled = text ? scrambleFantasyLang(text, lang) : "";
      const prefix = speaker ? `[${speaker}] ` : "";
      if (dmEl("dmRpScrambledOut")) dmEl("dmRpScrambledOut").value = text ? `${prefix}[${lang}]: ${scrambled}` : "";
      if (dmEl("dmRpClearOut")) dmEl("dmRpClearOut").value = text ? `${prefix}[${lang} — Translated]: ${text}` : "";
    };
    dmEl("dmRpInput")?.addEventListener("input", updateRpPreview);
    dmEl("dmRpLangSel")?.addEventListener("change", updateRpPreview);
    dmEl("dmRpSpeaker")?.addEventListener("input", updateRpPreview);
    dmEl("dmCopyScrambledBtn")?.addEventListener("click", () => copyText(dmEl("dmRpScrambledOut")?.value || "", "Scrambled RP"));
    dmEl("dmCopyClearBtn")?.addEventListener("click", () => copyText(dmEl("dmRpClearOut")?.value || "", "Translated RP"));

    dmEl("dmVfxSearch")?.addEventListener("input", renderVfxAndStaging);
    dmEl("dmAddStagingBtn")?.addEventListener("click", async () => {
      if ((dmState.state.stagingTray || []).length >= 20) return showToast("Staging Tray is full (20/20 slots). Remove a slot first.", true);
      const name = dmEl("dmStageName")?.value.trim();
      const resref = dmEl("dmStageResref")?.value.trim();
      const kind = dmEl("dmStageKind")?.value || "Item";
      if (!name || !resref) return showToast("Enter a Label and NWN2 ResRef.", true);
      dmState.state.stagingTray.push({ name, resref, kind });
      await persistDmState();
      if (dmEl("dmStageName")) dmEl("dmStageName").value = "";
      if (dmEl("dmStageResref")) dmEl("dmStageResref").value = "";
      renderVfxAndStaging();
      showToast(`Pinned "${name}" to DM Staging Tray!`);
    });

    dmEl("dmSpecSearch")?.addEventListener("input", loadAndRenderSpec);
  }

  async function initDmToolkit() {
    if (!dmState.initialized) {
      bindDmToolkitEvents();
      dmState.initialized = true;
    }
    try {
      const data = await dmApiGet("/api/dm/status");
      dmState.install = data.install || {};
      dmState.state = data.state || dmState.state;
      dmState.commands = data.commands || [];
      dmState.vfxCatalog = data.vfxCatalog || [];
      dmState.vaultBics = data.vaultBics || [];
      renderLaunchTab();
      renderConsoleAndMacros();
      renderBicSelector();
      renderVfxAndStaging();
    } catch (err) {
      showToast(`DM Command Deck load error: ${err.message}`, true);
    }
  }

  window.initDmToolkit = initDmToolkit;
})();
