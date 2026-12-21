/* NWN2 EE DM Forge — Module 3: Creature Creator & NPC Tuner (.utc Forge) */

const creatureState = {
  loaded: false,
  sourceTab: "bestiary", // "bestiary", "module", "custom"
  factions: [],
  presets: [],
  modules: [],
  bestiary: [],
  moduleCreatures: [],
  customCreatures: [],
  active: null,
};

function crEl(id) {
  return document.getElementById(id);
}

async function initCreatureTuner() {
  if (creatureState.loaded) {
    if (window.DMForgeCreature3D) window.DMForgeCreature3D.resize();
    if (creatureState.active) scheduleCreature3D();
    return;
  }

  try {
    const meta = await apiGet("/api/creatures/meta");
    creatureState.loaded = true;
    creatureState.factions = meta.factions || [];
    creatureState.presets = meta.presets || [];
    creatureState.modules = meta.modules || [];
    creatureState.customCreatures = meta.customCreatures || [];

    // Populate Faction select
    const facSel = crEl("crFaction");
    facSel.innerHTML = "";
    for (const f of creatureState.factions) {
      const o = document.createElement("option");
      o.value = f.id;
      o.textContent = f.name;
      facSel.appendChild(o);
    }

    // Populate Target Module select
    const modSel = crEl("crTargetModule");
    modSel.innerHTML = "";
    for (const m of creatureState.modules) {
      const o = document.createElement("option");
      o.value = m;
      o.textContent = m;
      modSel.appendChild(o);
    }

    // Populate Class & Voice selects from global lookups
    if (state.lookups) {
      const clsSel = crEl("crClassId");
      clsSel.innerHTML = "";
      for (const cl of state.lookups.classes || []) {
        const o = document.createElement("option");
        o.value = cl.id;
        o.textContent = `${cl.name} (${cl.id})`;
        clsSel.appendChild(o);
      }

      const vSel = crEl("crVoice");
      vSel.innerHTML = "";
      for (const v of state.lookups.soundsets || []) {
        const o = document.createElement("option");
        o.value = v.id;
        o.textContent = `${v.name} (${v.id})`;
        vSel.appendChild(o);
      }
    }

    // Render Encounter Difficulty Presets
    const presetRow = crEl("crPresetRow");
    presetRow.innerHTML = "";
    for (const pr of creatureState.presets) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pill-btn";
      btn.textContent = pr.name;
      btn.addEventListener("click", () => applyEncounterPreset(pr));
      presetRow.appendChild(btn);
    }

    await searchBestiary();
    if (creatureState.modules.length) {
      await loadModuleCreatures(creatureState.modules[0]);
    }
    if (creatureState.bestiary.length) {
      await loadCreatureBlueprint("template", "bestiary", creatureState.bestiary[0].resref);
    }
  } catch (err) {
    showToast(`Creature Tuner failed to load: ${err.message}`, true);
  }
}

async function searchBestiary() {
  const q = crEl("crSearchInput").value.trim();
  const sort = crEl("crSortSelect").value || "cr_asc";
  const data = await apiGet(`/api/creatures/catalog?q=${encodeURIComponent(q)}&sort=${encodeURIComponent(sort)}`);
  creatureState.bestiary = data.creatures || [];
  crEl("crBestiaryCount").textContent = `${data.catalogTotal || 0} NWN2 EE Blueprints`;
  if (creatureState.sourceTab === "bestiary") renderCreatureList();
}

async function loadModuleCreatures(modName) {
  if (!modName) return;
  const data = await apiGet(`/api/creatures/module?module=${encodeURIComponent(modName)}`);
  creatureState.moduleCreatures = data.creatures || [];
  if (creatureState.sourceTab === "module") renderCreatureList();
}

function renderCreatureList() {
  const listEl = crEl("crSourceList");
  let items = [];
  if (creatureState.sourceTab === "bestiary") items = creatureState.bestiary;
  else if (creatureState.sourceTab === "module") items = creatureState.moduleCreatures;
  else items = creatureState.customCreatures;

  if (!items.length) {
    listEl.innerHTML = `<div class="empty-state">No <code>.utc</code> creatures found here yet.</div>`;
    return;
  }

  listEl.innerHTML = "";
  for (const it of items) {
    const row = document.createElement("div");
    row.className = "inv-item";
    const isSel =
      creatureState.active &&
      (creatureState.active.resref === it.resref || creatureState.active.file === it.file);
    if (isSel) row.classList.add("selected");

    row.innerHTML = `
      <div class="inv-item-info">
        <div class="inv-item-name">${escapeHtml(it.name)}</div>
        <div class="inv-item-meta">CR ${it.cr} • ${it.maxHp} HP • <code>${escapeHtml(it.resref)}</code></div>
      </div>
    `;
    row.addEventListener("click", () => {
      if (creatureState.sourceTab === "bestiary") {
        loadCreatureBlueprint("template", "bestiary", it.resref);
      } else if (creatureState.sourceTab === "module") {
        loadCreatureBlueprint("module", crEl("crTargetModule").value, it.file);
      } else {
        loadCreatureBlueprint("custom", "custom_creatures", it.file);
      }
    });
    listEl.appendChild(row);
  }
}

async function loadCreatureBlueprint(sourceType, sourceName, file) {
  try {
    const qs = new URLSearchParams({ sourceType, sourceName, file });
    const data = await apiGet(`/api/creatures/load?${qs.toString()}`);
    creatureState.active = data.creature;
    populateCreatureForm();
    renderCreatureList();
  } catch (err) {
    showToast(err.message, true);
  }
}

function populateCreatureForm() {
  const c = creatureState.active;
  if (!c) return;

  crEl("crFirstName").value = c.firstName || "";
  crEl("crLastName").value = c.lastName || "";
  crEl("crResRef").value = c.resref || "";
  crEl("crTag").value = c.tag || "";
  crEl("crFaction").value = String(c.faction ?? 1);
  crEl("crCR").value = c.cr ?? 1.0;
  crEl("crClassId").value = String(c.classId ?? 4);
  crEl("crClassLevel").value = c.classLevel ?? 1;
  crEl("crMaxHp").value = c.maxHp ?? 20;
  crEl("crNatAc").value = c.naturalAc ?? 0;
  crEl("crBab").value = c.bab ?? 1;
  crEl("crGold").value = c.gold ?? 0;
  crEl("crFort").value = c.saves?.fort ?? 0;
  crEl("crRef").value = c.saves?.ref ?? 0;
  crEl("crWill").value = c.saves?.will ?? 0;

  for (const stat of ["Str", "Dex", "Con", "Int", "Wis", "Cha"]) {
    crEl(`crStat${stat}`).value = c.attributes?.[stat] ?? 12;
  }

  crEl("crAppearance").value = c.appearance ?? 6;
  crEl("crScale").value = c.scale ?? 1.0;
  crEl("crGender").value = String(c.gender ?? 0);
  crEl("crConversation").value = c.conversation || "";
  crEl("crVoice").value = String(c.soundSetFile ?? 216);
  crEl("crDesc").value = c.description || "";

  crEl("crFlagPlot").checked = Boolean(c.flags?.plot);
  crEl("crFlagImmortal").checked = Boolean(c.flags?.immortal);
  crEl("crFlagLootable").checked = c.flags?.lootable !== false;
  crEl("crFlagDisarmable").checked = c.flags?.disarmable !== false;

  crEl("crScriptHb").value = c.scripts?.heartbeat || "";
  crEl("crScriptNotice").value = c.scripts?.notice || "";
  crEl("crScriptAttacked").value = c.scripts?.attacked || "";
  crEl("crScriptDeath").value = c.scripts?.death || "";
  crEl("crScriptDialogue").value = c.scripts?.dialogue || "";
  crEl("crScriptSpawn").value = c.scripts?.spawn || "";

  updateSpawnSnippet();
  scheduleCreature3D();
}

function readCreatureFromForm() {
  const base = creatureState.active || {};
  return {
    ...base,
    firstName: crEl("crFirstName").value.trim(),
    lastName: crEl("crLastName").value.trim(),
    resref: crEl("crResRef").value.trim().toLowerCase(),
    tag: crEl("crTag").value.trim(),
    faction: parseInt(crEl("crFaction").value, 10) || 1,
    cr: parseFloat(crEl("crCR").value) || 1.0,
    classId: parseInt(crEl("crClassId").value, 10) || 4,
    classLevel: parseInt(crEl("crClassLevel").value, 10) || 1,
    maxHp: parseInt(crEl("crMaxHp").value, 10) || 20,
    naturalAc: parseInt(crEl("crNatAc").value, 10) || 0,
    bab: parseInt(crEl("crBab").value, 10) || 1,
    gold: parseInt(crEl("crGold").value, 10) || 0,
    saves: {
      fort: parseInt(crEl("crFort").value, 10) || 0,
      ref: parseInt(crEl("crRef").value, 10) || 0,
      will: parseInt(crEl("crWill").value, 10) || 0,
    },
    attributes: {
      Str: parseInt(crEl("crStatStr").value, 10) || 10,
      Dex: parseInt(crEl("crStatDex").value, 10) || 10,
      Con: parseInt(crEl("crStatCon").value, 10) || 10,
      Int: parseInt(crEl("crStatInt").value, 10) || 10,
      Wis: parseInt(crEl("crStatWis").value, 10) || 10,
      Cha: parseInt(crEl("crStatCha").value, 10) || 10,
    },
    appearance: parseInt(crEl("crAppearance").value, 10) || 6,
    scale: parseFloat(crEl("crScale").value) || 1.0,
    gender: parseInt(crEl("crGender").value, 10) || 0,
    conversation: crEl("crConversation").value.trim(),
    soundSetFile: parseInt(crEl("crVoice").value, 10) || 216,
    description: crEl("crDesc").value,
    flags: {
      plot: crEl("crFlagPlot").checked,
      immortal: crEl("crFlagImmortal").checked,
      lootable: crEl("crFlagLootable").checked,
      disarmable: crEl("crFlagDisarmable").checked,
    },
    scripts: {
      heartbeat: crEl("crScriptHb").value.trim(),
      notice: crEl("crScriptNotice").value.trim(),
      attacked: crEl("crScriptAttacked").value.trim(),
      death: crEl("crScriptDeath").value.trim(),
      dialogue: crEl("crScriptDialogue").value.trim(),
      spawn: crEl("crScriptSpawn").value.trim(),
    },
  };
}

function applyEncounterPreset(pr) {
  if (!creatureState.active) return;
  const [st, dx, co, it, wi, ch] = pr.stats;
  crEl("crCR").value = pr.cr;
  crEl("crClassLevel").value = pr.level;
  crEl("crMaxHp").value = pr.hp;
  crEl("crNatAc").value = pr.natAc;
  crEl("crBab").value = pr.bab;
  crEl("crScale").value = pr.scale;
  crEl("crStatStr").value = st;
  crEl("crStatDex").value = dx;
  crEl("crStatCon").value = co;
  crEl("crStatInt").value = it;
  crEl("crStatWis").value = wi;
  crEl("crStatCha").value = ch;
  showToast(`Applied ${pr.name} stats! Click Save to Module or My Bestiary to write .utc.`);
}

function updateSpawnSnippet() {
  const res = (crEl("crResRef").value || "dm_creature").trim().toLowerCase().slice(0, 16) || "dm_creature";
  crEl("crSpawnSnippet").textContent = `CreateObject(OBJECT_TYPE_CREATURE, "${res}", GetLocation(oWP));`;
}

let _cr3dTimer = null;
function scheduleCreature3D() {
  clearTimeout(_cr3dTimer);
  _cr3dTimer = setTimeout(() => {
    if (window.DMForgeCreature3D && creatureState.active) {
      const cur = readCreatureFromForm();
      window.DMForgeCreature3D.loadCreature(cur);
    }
  }, 150);
}

async function saveCreature(targetType) {
  const cur = readCreatureFromForm();
  const targetModule = crEl("crTargetModule").value;
  try {
    const res = await apiPost("/api/creatures/save", {
      targetType,
      targetModule,
      sourceType: creatureState.active?.sourceType || "template",
      sourceName: creatureState.active?.sourceName || "",
      sourceFile: creatureState.active?.file || "c_goblin.utc",
      creature: cur,
    });
    creatureState.active = res.creature;
    creatureState.customCreatures = res.customCreatures || [];
    if (targetType === "module") {
      await loadModuleCreatures(targetModule);
    }
    populateCreatureForm();
    renderCreatureList();
    const loc = targetType === "module" ? `modules/${targetModule}/${res.savedFile}` : `custom_creatures/${res.savedFile}`;
    showToast(`Forged ${loc}!${res.backupFile ? ` (Backup: ${res.backupFile})` : ""}`);
  } catch (err) {
    showToast(err.message, true);
  }
}

function bindCreatureEvents() {
  document.querySelectorAll("[data-cr-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-cr-tab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      creatureState.sourceTab = btn.dataset.crTab;
      renderCreatureList();
    });
  });

  let _searchT = null;
  crEl("crSearchInput")?.addEventListener("input", () => {
    clearTimeout(_searchT);
    _searchT = setTimeout(searchBestiary, 200);
  });
  crEl("crSortSelect")?.addEventListener("change", searchBestiary);
  crEl("crTargetModule")?.addEventListener("change", (e) => loadModuleCreatures(e.target.value));
  crEl("crResRef")?.addEventListener("input", updateSpawnSnippet);
  crEl("crAppearance")?.addEventListener("input", scheduleCreature3D);
  crEl("crGender")?.addEventListener("change", scheduleCreature3D);

  crEl("crPreviewVoiceBtn")?.addEventListener("click", () => {
    const sid = parseInt(crEl("crVoice").value, 10);
    if (Number.isNaN(sid)) return;
    const audio = new Audio(`/api/voice/preview?id=${encodeURIComponent(sid)}&clip=0&t=${Date.now()}`);
    audio.play().catch(() => showToast("No audio sample found for this voice.", true));
  });

  crEl("crSaveModuleBtn")?.addEventListener("click", () => saveCreature("module"));
  crEl("crSaveCustomBtn")?.addEventListener("click", () => saveCreature("custom"));
  crEl("crCopyVttBtn")?.addEventListener("click", async () => {
    const cur = readCreatureFromForm();
    const text = window.DMForgeSessionSheet?.formatCreatureVtt
      ? window.DMForgeSessionSheet.formatCreatureVtt(cur)
      : `${cur.firstName || "Creature"} (CR ${cur.challengeRating || 1})`;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied VTT statblock for ${[cur.firstName, cur.lastName].filter(Boolean).join(" ").trim() || "creature"}!`);
    } catch (_) {
      showToast("Clipboard unavailable — statblock prepared.", true);
    }
  });
}

window.addEventListener("DOMContentLoaded", bindCreatureEvents);
window.initCreatureTuner = initCreatureTuner;
