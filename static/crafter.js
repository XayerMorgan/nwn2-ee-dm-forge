/* NWN2 EE DM Forge — Module 2: Item Crafter Studio */

const crafterState = {
  loaded: false,
  baseItems: [],
  enchantments: [],
  customItems: [],
  availParts: { a: [], b: [], c: [] },
  spec: {
    baseKey: "longsword",
    name: "Blade of Neverwinter",
    description: "Forged in the arcane fires of the DM Forge.",
    cost: 15000,
    stackSize: 1,
    icon: 831,
    modelPart1: 2,
    modelPart2: 5,
    modelPart3: 4,
    tints: { "1": "#d4af37", "2": "#8b9bb4", "3": "#5a2a27" },
    enchantments: [
      { id: "enhancement", subtype: 0, value: 5, label: "Enhancement Bonus: +5" },
      { id: "damage_bonus", subtype: 10, value: 7, label: "Elemental / Bonus Damage: Fire (1d6)" },
      { id: "visual_vfx", subtype: 3, value: 0, label: "Visual Weapon Glow (VFX): Fire Glow" },
    ],
  },
};

function cEl(id) {
  return document.getElementById(id);
}

function getActiveBaseItem() {
  return crafterState.baseItems.find((b) => b.key === crafterState.spec.baseKey) || crafterState.baseItems[0];
}

function updateCrafterHeroButton() {
  const btn = cEl("crafterSendToHeroBtn");
  if (!btn) return;
  if (typeof state !== "undefined" && state.originalChar) {
    const c = state.originalChar;
    const heroName = `${c.firstName || ""} ${c.lastName || ""}`.trim() || c.displayFallback || c.file;
    btn.textContent = `⚔ Send to ${heroName}'s Backpack`;
    btn.disabled = false;
    btn.title = `Inject this forged .uti directly into ${heroName}'s inventory`;
  } else {
    btn.textContent = "Select a Hero in Character Forge to Send";
    btn.disabled = true;
    btn.title = "Open Character Forge and load a hero first to transfer this item directly into their backpack";
  }
}

function _computeCrafterRarity(spec) {
  let maxPower = 0;
  for (const en of spec.enchantments || []) {
    const m = String(en.label || "").match(/\+(\d+)/);
    const p = m ? parseInt(m[1], 10) : Math.max(1, Number(en.paramValue || 1));
    if (p > maxPower) maxPower = p;
  }
  const cnt = (spec.enchantments || []).length;
  const score = Math.max(maxPower, cnt >= 4 ? 4 : cnt);
  if (score >= 6) return { label: "Artifact", color: "var(--pf-rarity-artifact)" };
  if (score >= 4) return { label: "Legendary", color: "var(--pf-rarity-legendary)" };
  if (score === 3) return { label: "Epic", color: "var(--pf-rarity-epic)" };
  if (score === 2) return { label: "Rare", color: "var(--pf-rarity-rare)" };
  if (score >= 1) return { label: "Uncommon", color: "var(--pf-rarity-uncommon)" };
  return { label: "Common", color: "var(--pf-rarity-common)" };
}

function renderCrafterTooltip() {
  const s = crafterState.spec;
  const base = getActiveBaseItem();
  const card = cEl("crafterTooltipCard");
  if (!card) return;
  const rarity = _computeCrafterRarity(s);
  const heroBox = cEl("crafterHeroTooltipBox");
  const rPill = cEl("crafterRarityPill");
  if (heroBox) heroBox.style.setProperty("--pf-rarity-color", rarity.color);
  if (rPill) {
    rPill.textContent = rarity.label;
    rPill.style.setProperty("--pf-rarity-color", rarity.color);
  }

  const propsHtml = s.enchantments.length
    ? s.enchantments
        .map(
          (en, i) =>
            `<span class="prop-pill" style="border-color:${rarity.color};">${escapeHtml(en.label)} <button type="button" class="pill-x" data-rm-ench="${i}" title="Remove enchantment" aria-label="Remove enchantment">✕</button></span>`
        )
        .join("")
    : `<span class="race-ids" style="font-size:12px;">No enchantments added yet — forge properties below.</span>`;

  card.innerHTML = `
    <div class="insp-head">
      <div class="insp-icon" style="border-color:${rarity.color};"><img src="/api/items/icon?id=${encodeURIComponent(s.icon || 831)}" alt="" onerror="this.parentElement.textContent='⚔'" /></div>
      <div>
        <div class="insp-title" style="color:${rarity.color}; font-size:17px;">${escapeHtml(s.name || "Forged Item")}</div>
        <div class="insp-sub" style="font-variant-numeric:tabular-nums;">${escapeHtml(base ? base.name : "")} • ${Number(s.cost || 0).toLocaleString()} gp</div>
      </div>
    </div>
    <div class="insp-props">${propsHtml}</div>
    <div class="insp-desc">${escapeHtml(s.description || "")}</div>
  `;

  card.querySelectorAll("[data-rm-ench]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = parseInt(btn.dataset.rmEnch, 10);
      crafterState.spec.enchantments.splice(idx, 1);
      renderCrafterTooltip();
    });
  });
}

let _item3dTimer = null;
function scheduleItem3DRefresh() {
  clearTimeout(_item3dTimer);
  _item3dTimer = setTimeout(async () => {
    const base = getActiveBaseItem();
    if (!base) return;
    const isModular = base.modelType === 2 && Boolean(base.itemClass);
    const isSingle3D = base.modelType === 0 && Boolean(base.itemClass);
    cEl("part1Box").classList.toggle("hidden", !isModular && !isSingle3D);
    cEl("part2Box").classList.toggle("hidden", !isModular);
    cEl("part3Box").classList.toggle("hidden", !isModular);

    cEl("crafterPart1Val").textContent = `#${crafterState.spec.modelPart1}`;
    cEl("crafterPart2Val").textContent = `#${crafterState.spec.modelPart2}`;
    cEl("crafterPart3Val").textContent = `#${crafterState.spec.modelPart3}`;

    if (window.DMForgeItem3D) {
      const res = await window.DMForgeItem3D.loadItem({
        itemClass: base.itemClass,
        modelType: base.modelType,
        p1: crafterState.spec.modelPart1,
        p2: crafterState.spec.modelPart2,
        p3: crafterState.spec.modelPart3,
        tints: crafterState.spec.tints,
      });
      if (res) {
        crafterState.availParts = {
          a: res.availA || [],
          b: res.availB || [],
          c: res.availC || [],
        };
      }
    }
  }, 120);
}

function stepWeaponPart(which, delta) {
  const field = which === "a" ? "modelPart1" : which === "b" ? "modelPart2" : "modelPart3";
  const list = crafterState.availParts[which] || [];
  const cur = Number(crafterState.spec[field] || 1);
  let next = cur + delta;
  if (list.length) {
    const idx = list.indexOf(cur);
    next = idx >= 0 ? list[(idx + delta + list.length) % list.length] : list[0];
  } else {
    next = Math.max(1, Math.min(20, next));
  }
  crafterState.spec[field] = next;
  scheduleItem3DRefresh();
}

function populateEnchantmentSubControls() {
  const id = cEl("crafterEnchType").value;
  const def = crafterState.enchantments.find((e) => e.id === id);
  if (!def) return;
  const subSel = cEl("crafterEnchSubtype");
  const valSel = cEl("crafterEnchValue");
  subSel.innerHTML = "";
  valSel.innerHTML = "";
  for (const st of def.subtypes) {
    const o = document.createElement("option");
    o.value = st.id;
    o.textContent = st.name;
    subSel.appendChild(o);
  }
  for (const v of def.values) {
    const o = document.createElement("option");
    o.value = v.id;
    o.textContent = v.name;
    valSel.appendChild(o);
  }
}

function renderCustomLibrary() {
  const listEl = cEl("customLibraryList");
  if (!listEl) return;
  const items = crafterState.customItems || [];
  if (!items.length) {
    listEl.innerHTML = `<div class="empty-state">No saved custom blueprints yet. Click <strong>Save to Library</strong> above to store your creations.</div>`;
    return;
  }
  listEl.innerHTML = "";
  for (const it of items) {
    const row = document.createElement("div");
    row.className = "inv-item";
    row.innerHTML = `
      <div class="item-icon-box"><img src="/api/items/icon?id=${encodeURIComponent(it.icon || 831)}" alt="" onerror="this.parentElement.textContent='⚔'" /></div>
      <div class="inv-item-info">
        <div class="inv-item-name">${escapeHtml(it.name)}</div>
        <div class="inv-item-meta">${escapeHtml(it.baseItemName)} • ${Number(it.cost || 0).toLocaleString()} gp • <code>${escapeHtml(it.file)}</code></div>
      </div>
    `;
    listEl.appendChild(row);
  }
}

async function initItemCrafter() {
  if (crafterState.loaded) {
    updateCrafterHeroButton();
    if (window.DMForgeItem3D) window.DMForgeItem3D.resize();
    scheduleItem3DRefresh();
    return;
  }

  try {
    const data = await apiGet("/api/crafter/meta");
    crafterState.loaded = true;
    crafterState.baseItems = data.baseItems || [];
    crafterState.enchantments = data.enchantments || [];
    crafterState.customItems = data.customItems || [];

    const baseSel = cEl("crafterBaseSelect");
    baseSel.innerHTML = "";
    for (const b of crafterState.baseItems) {
      const opt = document.createElement("option");
      opt.value = b.key;
      opt.textContent = `${b.name} (${b.category})`;
      baseSel.appendChild(opt);
    }
    baseSel.value = crafterState.spec.baseKey;

    const enchSel = cEl("crafterEnchType");
    enchSel.innerHTML = "";
    for (const e of crafterState.enchantments) {
      const opt = document.createElement("option");
      opt.value = e.id;
      opt.textContent = `[${e.group}] ${e.name}`;
      enchSel.appendChild(opt);
    }
    populateEnchantmentSubControls();

    // Sync initial form inputs
    cEl("crafterName").value = crafterState.spec.name;
    cEl("crafterDesc").value = crafterState.spec.description;
    cEl("crafterCost").value = crafterState.spec.cost;
    cEl("crafterStack").value = crafterState.spec.stackSize;
    cEl("crafterIcon").value = crafterState.spec.icon;
    cEl("crafterTint1").value = crafterState.spec.tints["1"];
    cEl("crafterTint2").value = crafterState.spec.tints["2"];
    cEl("crafterTint3").value = crafterState.spec.tints["3"];

    renderCrafterTooltip();
    renderCustomLibrary();
    updateCrafterHeroButton();
    if (window.DMForgeItem3D) window.DMForgeItem3D.resize();
    scheduleItem3DRefresh();
  } catch (err) {
    showToast(`Item Crafter failed to load: ${err.message}`, true);
  }
}

const MODULE_META = {
  "home-launcher": { label: "Main Menu", icon: "assets/crest.webp" },
  "forge-hub": { label: "Forge & Bestiary", icon: "assets/nav_character_forge.webp" },
  "world-hub": { label: "World & Adventure Studio", icon: "assets/nav_world_atlas.webp" },
  "character-forge": { label: "Character Forge", icon: "assets/nav_character_forge.webp" },
  "item-crafter": { label: "Item Crafter", icon: "assets/nav_item_crafter.webp" },
  "creature-tuner": { label: "Creature Tuner", icon: "assets/nav_creature_tuner.webp" },
  "procedural-studio": { label: "Procedural Studio", icon: "assets/nav_procedural_studio.webp" },
  "world-atlas": { label: "World & Campaign Atlas", icon: "assets/nav_world_atlas.webp" },
  "world-lore": { label: "Dramatis Personae & Narrative Builder", icon: "assets/nav_world_lore.webp" },
  "dm-toolkit": { label: "Live DM Tabletop", icon: "assets/nav_dm_toolkit.webp" },
  "settings": { label: "AI & Audio Settings", icon: "assets/nav_settings.webp" },
};

function switchForgeModule(mod) {
  const target = MODULE_META[mod] ? mod : "home-launcher";
  const stages = {
    "home-launcher": cEl("homeLauncherStage"),
    "forge-hub": cEl("forgeHubStage"),
    "world-hub": cEl("worldHubStage"),
    "character-forge": cEl("characterForgeStage"),
    "item-crafter": cEl("itemCrafterStage"),
    "creature-tuner": cEl("creatureTunerStage"),
    "procedural-studio": cEl("proceduralStudioStage"),
    "world-atlas": cEl("worldAtlasStage"),
    "world-lore": cEl("worldLoreStage"),
    "dm-toolkit": cEl("dmToolkitStage"),
    "settings": cEl("settingsStage"),
  };
  for (const [key, node] of Object.entries(stages)) {
    if (node) node.classList.toggle("hidden", key !== target);
  }

  // Context-appropriate sidebar: Character Vault ONLY appears inside Character Forge!
  const vaultSidebar = cEl("vaultSidebar");
  if (vaultSidebar) {
    vaultSidebar.classList.toggle("hidden", target !== "character-forge");
  }

  // Compact header context controls (hide Back button & Active pill on Home Launcher)
  const isHome = target === "home-launcher";
  cEl("backToHomeBtn")?.classList.toggle("hidden", isHome);
  const forgeGroup = ["character-forge", "item-crafter", "creature-tuner"];
  const worldGroup = ["world-atlas", "procedural-studio", "world-lore"];
  cEl("forgePillarNav")?.classList.toggle("hidden", !forgeGroup.includes(target));
  cEl("worldPillarNav")?.classList.toggle("hidden", !worldGroup.includes(target));
  document.querySelectorAll(".pillar-sub-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.module === target);
  });
  const badge = cEl("activeModuleBadge");
  if (badge) {
    badge.classList.toggle("hidden", isHome || forgeGroup.includes(target) || worldGroup.includes(target));
    const meta = MODULE_META[target];
    if (meta) {
      const lbl = cEl("activeModuleLabel");
      const ico = cEl("activeModuleIcon");
      if (lbl) lbl.textContent = meta.label;
      if (ico) ico.src = meta.icon;
    }
  }

  // Update browser tab title dynamically to match the active workspace
  const pageTitles = {
    "home-launcher": "NWN2 EE DM Forge — Command Deck",
    "forge-hub": "NWN2 EE DM Forge — Forge & Bestiary",
    "world-hub": "NWN2 EE DM Forge — World & Adventure",
    "character-forge": "NWN2 EE DM Forge — Character Forge",
    "item-crafter": "NWN2 EE DM Forge — Item Crafter Studio",
    "creature-tuner": "NWN2 EE DM Forge — Creature Tuner",
    "procedural-studio": "NWN2 EE DM Forge — Dungeon Forge",
    "world-atlas": "NWN2 EE DM Forge — World & Campaign Atlas",
    "world-lore": "NWN2 EE DM Forge — Dramatis Personae & Lore",
    "dm-toolkit": "NWN2 EE DM Forge — Live DM Tabletop",
    settings: "NWN2 EE DM Forge — AI & Audio Settings",
  };
  document.title = pageTitles[target] || "NWN2 EE DM Forge";

  if (["character-forge", "item-crafter", "dm-toolkit"].includes(target) && typeof window.ensureCharacterForgeLoaded === "function") {
    window.ensureCharacterForgeLoaded();
  }
  if (target === "item-crafter") initItemCrafter();
  if (target === "creature-tuner" && typeof window.initCreatureTuner === "function") {
    window.initCreatureTuner();
  }
  if (target === "procedural-studio" && typeof window.initProceduralStudio === "function") {
    window.initProceduralStudio();
  }
  if (target === "world-atlas" && typeof window.initWorldAtlas === "function") {
    window.initWorldAtlas();
  }
  if (target === "world-lore" && typeof window.initWorldLore === "function") {
    window.initWorldLore();
  }
  if (target === "dm-toolkit" && typeof window.initDmToolkit === "function") {
    window.initDmToolkit();
  }
  if (target === "settings") {
    if (typeof window.loadVoiceMicrophones === "function") window.loadVoiceMicrophones();
    if (typeof window.refreshAiConsole === "function") window.refreshAiConsole();
  }
}
window.switchForgeModule = switchForgeModule;

function bindCrafterEvents() {
  // Delegated navigation for Home Launcher 3D tiles, Back to Main Menu, Settings & shortcuts
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-module]");
    if (trigger) {
      switchForgeModule(trigger.dataset.module);
    }
  });

  // Brand crest click / Enter returns to Main Menu
  const brandHome = cEl("brandHomeTrigger");
  if (brandHome) {
    brandHome.addEventListener("click", () => switchForgeModule("home-launcher"));
    brandHome.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        switchForgeModule("home-launcher");
      }
    });
  }

  // Help tile on Home Launcher opens Mode Help manual
  cEl("openHelpTileBtn")?.addEventListener("click", () => {
    window.open("/help.html", "NWN2ModeHelp", "width=1100,height=860,resizable=yes,scrollbars=yes");
  });

  // Multi-Provider Commercial & Cloud AI Quick-Presets (Gemini, Claude, OpenAI, OpenRouter/Azure)
  const applyAiPreset = (url, defaultModel, label) => {
    const u = cEl("procLmUrl");
    const m = cEl("procLmModel");
    if (u) u.value = url;
    if (m && defaultModel) {
      if (!Array.from(m.options).some((o) => o.value === defaultModel)) {
        const opt = document.createElement("option");
        opt.value = defaultModel;
        opt.textContent = defaultModel;
        m.appendChild(opt);
      }
      m.value = defaultModel;
    }
    showToast(`Switched AI preset to ${label} — paste your API Key below!`);
  };
  cEl("procPresetGemini")?.addEventListener("click", () => applyAiPreset("https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash", "Google Gemini API"));
  cEl("procPresetClaude")?.addEventListener("click", () => applyAiPreset("https://api.anthropic.com/v1", "claude-3-5-sonnet-latest", "Anthropic Claude API"));
  cEl("procPresetOpenAI")?.addEventListener("click", () => applyAiPreset("https://api.openai.com/v1", "gpt-4o-mini", "OpenAI API"));
  cEl("procPresetAzure")?.addEventListener("click", () => applyAiPreset("https://openrouter.ai/api/v1", "anthropic/claude-3.5-sonnet", "OpenRouter / Azure / Custom"));

  // Start on the LCARS × Game of Thrones Home Launcher
  switchForgeModule("home-launcher");

  cEl("crafterBaseSelect")?.addEventListener("change", (e) => {
    crafterState.spec.baseKey = e.target.value;
    const base = getActiveBaseItem();
    if (base) {
      crafterState.spec.icon = base.defaultIcon;
      crafterState.spec.modelPart1 = 1;
      crafterState.spec.modelPart2 = 1;
      crafterState.spec.modelPart3 = 1;
      cEl("crafterIcon").value = base.defaultIcon;
    }
    renderCrafterTooltip();
    scheduleItem3DRefresh();
  });

  cEl("crafterName")?.addEventListener("input", (e) => {
    crafterState.spec.name = e.target.value;
    renderCrafterTooltip();
  });
  cEl("crafterDesc")?.addEventListener("input", (e) => {
    crafterState.spec.description = e.target.value;
    renderCrafterTooltip();
  });
  cEl("crafterCost")?.addEventListener("input", (e) => {
    crafterState.spec.cost = Math.max(0, parseInt(e.target.value, 10) || 0);
    renderCrafterTooltip();
  });
  cEl("crafterStack")?.addEventListener("input", (e) => {
    crafterState.spec.stackSize = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1));
  });
  cEl("crafterIcon")?.addEventListener("input", (e) => {
    crafterState.spec.icon = Math.max(1, parseInt(e.target.value, 10) || 831);
    renderCrafterTooltip();
  });

  for (const [id, ch] of [["crafterTint1", "1"], ["crafterTint2", "2"], ["crafterTint3", "3"]]) {
    cEl(id)?.addEventListener("input", (e) => {
      crafterState.spec.tints[ch] = e.target.value;
      scheduleItem3DRefresh();
    });
  }

  cEl("part1Prev")?.addEventListener("click", () => stepWeaponPart("a", -1));
  cEl("part1Next")?.addEventListener("click", () => stepWeaponPart("a", 1));
  cEl("part2Prev")?.addEventListener("click", () => stepWeaponPart("b", -1));
  cEl("part2Next")?.addEventListener("click", () => stepWeaponPart("b", 1));
  cEl("part3Prev")?.addEventListener("click", () => stepWeaponPart("c", -1));
  cEl("part3Next")?.addEventListener("click", () => stepWeaponPart("c", 1));

  cEl("crafterEnchType")?.addEventListener("change", populateEnchantmentSubControls);

  cEl("crafterAddEnchBtn")?.addEventListener("click", () => {
    const id = cEl("crafterEnchType").value;
    const def = crafterState.enchantments.find((e) => e.id === id);
    if (!def) return;
    const subId = parseInt(cEl("crafterEnchSubtype").value, 10);
    const valId = parseInt(cEl("crafterEnchValue").value, 10);
    const subName = def.subtypes.find((s) => Number(s.id) === subId)?.name || "";
    const valName = def.values.find((v) => Number(v.id) === valId)?.name || "";
    const detail = [subName !== "Standard" && subName !== "Active" ? subName : "", valName !== "Enabled" ? valName : ""]
      .filter(Boolean)
      .join(" ");
    crafterState.spec.enchantments.push({
      id,
      subtype: subId,
      value: valId,
      label: detail ? `${def.name.split(" (")[0]}: ${detail}` : def.name.split(" (")[0],
    });
    renderCrafterTooltip();
  });

  cEl("crafterSaveLibBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/crafter/save-library", { spec: crafterState.spec });
      crafterState.customItems = res.customItems || [];
      renderCustomLibrary();
      showToast(`Saved ${res.item.name} (${res.item.file}) to My Forged Items!`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  cEl("crafterSendToHeroBtn")?.addEventListener("click", async () => {
    if (typeof state === "undefined" || !state.originalChar) {
      showToast("Select a character from the left sidebar first!", true);
      return;
    }
    const c = state.originalChar;
    try {
      const res = await apiPost("/api/crafter/inject", {
        sourceType: c.sourceType || "vault",
        vault: c.vault,
        saveFolder: c.saveFolder,
        file: c.file,
        spec: crafterState.spec,
      });
      state.originalChar = deepClone(res.character);
      state.draftChar = deepClone(res.character);
      state.backups = res.backups || [];
      populateEditorForm();
      showToast(`Forged "${crafterState.spec.name}" and added to backpack! (Backup: ${res.backupFile})`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

window.addEventListener("DOMContentLoaded", bindCrafterEvents);
window.updateCrafterHeroButton = updateCrafterHeroButton;
