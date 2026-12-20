/* NWN2 EE DM Forge — Character Grimoire Frontend */

const ABILITIES = [
  { key: "Str", name: "Strength" },
  { key: "Dex", name: "Dexterity" },
  { key: "Con", name: "Constitution" },
  { key: "Int", name: "Intelligence" },
  { key: "Wis", name: "Wisdom" },
  { key: "Cha", name: "Charisma" },
];

const state = {
  lookups: null,
  vaults: [],
  saves: [],
  activeVault: "localvault",
  activeSaveFolder: "",
  saveCharacters: [],
  pendingDelete: null,
  pendingDuplicate: null,
  available3DParts: { heads: [], hairs: [] },
  voiceFilter: "All",
  armory: { items: [], total: 0, offset: 0, loaded: false, selected: null },
  originalChar: null,
  draftChar: null,
  backups: [],
};

const $ = (id) => document.getElementById(id);

const DUP_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/></svg>`;

let _activeModal = null;
let _modalOpener = null;

function openAccessibleModal(modalEl, initialFocusEl, closeFn) {
  _modalOpener = document.activeElement;
  _activeModal = { el: modalEl, closeFn };
  modalEl.classList.remove("hidden");
  const shell = document.querySelector(".app-shell");
  if (shell) shell.inert = true;
  setTimeout(() => {
    const target = initialFocusEl || modalEl.querySelector("button, input, select, [tabindex='0']");
    if (target) target.focus();
  }, 0);
}

function closeAccessibleModal(modalEl) {
  modalEl.classList.add("hidden");
  const shell = document.querySelector(".app-shell");
  if (shell) shell.inert = false;
  _activeModal = null;
  if (_modalOpener && typeof _modalOpener.focus === "function") {
    _modalOpener.focus();
  }
  _modalOpener = null;
}

document.addEventListener("keydown", (e) => {
  if (!_activeModal) return;
  if (e.key === "Escape") {
    e.preventDefault();
    _activeModal.closeFn();
    return;
  }
  if (e.key === "Tab") {
    const focusables = Array.from(
      _activeModal.el.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
    ).filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

function hasUnsavedChanges() {
  if (!state.originalChar || !state.draftChar) return false;
  return JSON.stringify(state.originalChar) !== JSON.stringify(state.draftChar);
}

window.addEventListener("beforeunload", (e) => {
  if (hasUnsavedChanges()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

function showToast(msg, isError = false) {
  const el = $("toast");
  el.setAttribute("role", isError ? "alert" : "status");
  el.setAttribute("aria-live", isError ? "assertive" : "polite");
  el.innerHTML = `<span class="toast-msg">${escapeHtml(msg)}</span><button type="button" class="toast-close" aria-label="Dismiss notification">✕</button>`;
  el.querySelector(".toast-close").addEventListener("click", () => el.classList.add("hidden"));
  el.classList.toggle("error", isError);
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  // Keep errors visible until dismissed so save failures are never missed
  if (!isError) {
    showToast._timer = setTimeout(() => el.classList.add("hidden"), 4500);
  }
}

function xpForLevel(lvl) {
  const n = Math.max(1, Math.min(30, parseInt(lvl, 10) || 1));
  return 500 * n * (n - 1);
}

function levelForXp(xp) {
  const val = Math.max(0, parseInt(xp, 10) || 0);
  let lvl = 1;
  for (let i = 1; i <= 30; i++) {
    if (val >= xpForLevel(i)) lvl = i;
    else break;
  }
  return lvl;
}

function abilityMod(score) {
  const mod = Math.floor((Number(score) - 10) / 2);
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

function alignmentName(lc, ge) {
  const law = lc >= 70 ? "Lawful" : lc <= 30 ? "Chaotic" : "Neutral";
  const good = ge >= 70 ? "Good" : ge <= 30 ? "Evil" : "Neutral";
  if (law === "Neutral" && good === "Neutral") return "True Neutral";
  return `${law} ${good}`;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

async function apiGet(url) {
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function apiPost(url, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function populateVoiceSelect() {
  const sel = $("selectVoice");
  const all = (state.lookups && state.lookups.soundsets) || [];
  const curId = state.draftChar ? Number(state.draftChar.soundSetFile) : 216;
  const f = state.voiceFilter || "All";

  const filtered = all.filter((v) => {
    if (f === "Male") return v.group === "Player" && v.gender === "Male";
    if (f === "Female") return v.group === "Player" && v.gender === "Female";
    if (f === "Companion") return v.group === "Companion";
    return true;
  });

  sel.innerHTML = "";
  let found = false;
  for (const v of filtered) {
    const opt = document.createElement("option");
    opt.value = v.id;
    const tag = v.group === "Companion" ? `[Companion • ${v.gender}] ` : "";
    opt.textContent = `${tag}${v.name} (${v.id})`;
    if (Number(v.id) === curId) found = true;
    sel.appendChild(opt);
  }
  if (!found) {
    const match = all.find((v) => Number(v.id) === curId);
    const opt = document.createElement("option");
    opt.value = curId;
    opt.textContent = match ? `${match.name} (${curId})` : `Custom Voice ID (${curId})`;
    sel.insertBefore(opt, sel.firstChild);
  }
  sel.value = String(curId);
}

function populateSelect(selectEl, items, currentValue, customLabelPrefix = "Custom ID") {
  selectEl.innerHTML = "";
  let found = false;
  for (const item of items) {
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent = `${item.name} (${item.id})`;
    if (Number(item.id) === Number(currentValue)) found = true;
    selectEl.appendChild(opt);
  }
  if (currentValue !== undefined && !found) {
    const opt = document.createElement("option");
    opt.value = currentValue;
    opt.textContent = `${customLabelPrefix} (${currentValue})`;
    selectEl.appendChild(opt);
  }
  if (currentValue !== undefined) {
    selectEl.value = String(currentValue);
  }
}

function renderVaultList() {
  const container = $("characterList");
  const isSaves = state.activeVault === "saves";
  $("saveSelectorBox").classList.toggle("hidden", !isSaves);

  let chars = [];
  if (isSaves) {
    chars = state.saveCharacters || [];
    if (!state.saves.length) {
      container.innerHTML = `<div class="empty-state">No saved games with <code>resgff.zip</code> found in <code>saves/</code>.</div>`;
      return;
    }
  } else {
    const vaultObj = state.vaults.find((v) => v.vault === state.activeVault);
    chars = vaultObj ? vaultObj.characters : [];
  }

  if (!chars.length) {
    container.innerHTML = isSaves
      ? `<div class="empty-state">No characters found in this saved game.</div>`
      : `<div class="empty-state">No <code>.bic</code> characters found in <code>${state.activeVault}</code>.</div>`;
    return;
  }

  container.innerHTML = "";
  for (const c of chars) {
    const card = document.createElement("div");
    card.className = "char-card";

    const isSel =
      state.originalChar &&
      state.originalChar.sourceType === (c.sourceType || "vault") &&
      state.originalChar.file === c.file &&
      (c.sourceType === "save"
        ? state.originalChar.saveFolder === c.saveFolder
        : state.originalChar.vault === c.vault);
    if (isSel) card.classList.add("selected");

    const classText = (c.classes || []).map((cl) => `${cl.name} ${cl.level}`).join(" / ") || "Adventurer";
    const rolePill =
      c.sourceType === "save"
        ? c.isPlayer
          ? `<span class="role-pill role-player">Player</span>`
          : `<span class="role-pill role-companion">Companion</span>`
        : "";

    const deleteBtnHtml =
      c.sourceType !== "save"
        ? `<button type="button" class="char-delete-btn" title="Delete ${escapeHtml(c.file)} from vault" aria-label="Delete ${escapeHtml(c.name || c.file)}">✕</button>`
        : "";
    const dupBtnHtml = `<button type="button" class="char-action-btn char-dup-btn" title="Duplicate (and optionally flip gender) to Local Vault" aria-label="Duplicate ${escapeHtml(c.name || c.file)}">${DUP_SVG}</button>`;

    card.innerHTML = `
      <div class="char-card-row">
        <button type="button" class="char-card-select" aria-pressed="${isSel ? "true" : "false"}">
          <div class="char-card-name">${escapeHtml(c.name || c.file)}${rolePill}</div>
          <div class="char-card-meta">${escapeHtml(c.subraceName || c.raceName || "")} • ${escapeHtml(classText)}</div>
          <div class="char-card-footer">
            <span>${escapeHtml(c.file)}</span>
            <span class="char-card-gold">${Number(c.gold || 0).toLocaleString()} gp</span>
          </div>
        </button>
        <div class="char-card-actions">${dupBtnHtml}${deleteBtnHtml}</div>
      </div>
    `;

    card.querySelector(".char-card-select").addEventListener("click", () => {
      if (hasUnsavedChanges() && !window.confirm("You have unsaved edits to the current character. Discard them and switch?")) {
        return;
      }
      if (c.sourceType === "save") {
        loadSaveCharacter(c.saveFolder, c.file);
      } else {
        loadCharacter(c.vault, c.file);
      }
    });

    const dupBtn = card.querySelector(".char-dup-btn");
    if (dupBtn) {
      dupBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openDuplicateModal(c);
      });
    }

    const delBtn = card.querySelector(".char-delete-btn");
    if (delBtn) {
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteModal(c);
      });
    }

    container.appendChild(card);
  }
}

function openDuplicateModal(charObj) {
  state.pendingDuplicate = charObj;
  const first = charObj.firstName || charObj.name || "Hero";
  const last = charObj.lastName || "";
  $("duplicateModalSub").textContent = `Source: ${
    charObj.sourceType === "save" ? `Save (${charObj.saveFolder}) / ${charObj.file}` : `${charObj.vault} / ${charObj.file}`
  }`;
  $("dupFirstName").value = `${first} Copy`;
  $("dupLastName").value = last;
  $("dupFlipGender").checked = false;
  openAccessibleModal($("duplicateModal"), $("cancelDuplicateBtn"), closeDuplicateModal);
}

function closeDuplicateModal() {
  state.pendingDuplicate = null;
  closeAccessibleModal($("duplicateModal"));
}

async function confirmDuplicateCharacter() {
  const src = state.pendingDuplicate;
  if (!src) return;
  try {
    const res = await apiPost("/api/character/duplicate", {
      sourceType: src.sourceType || "vault",
      vault: src.vault,
      saveFolder: src.saveFolder,
      file: src.file,
      targetVault: "localvault",
      newFirstName: $("dupFirstName").value.trim(),
      newLastName: $("dupLastName").value.trim(),
      flipGender: $("dupFlipGender").checked,
    });
    closeDuplicateModal();
    // Switch to localvault and open the newly duplicated hero
    state.activeVault = "localvault";
    document.querySelectorAll(".vault-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.vault === "localvault");
    });
    await loadVaults();
    await loadCharacter("localvault", res.file);
    showToast(`Created ${res.file} in localvault!`);
  } catch (err) {
    closeDuplicateModal();
    showToast(err.message, true);
  }
}

function openVisualGuide(section = "races") {
  const w = Math.min(1160, Math.max(820, window.outerWidth - 80));
  const h = Math.min(860, Math.max(640, window.outerHeight - 60));
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
  const hash = section ? `#${section}` : "";
  const win = window.open(
    `reference.html${hash}`,
    "NWN2ForgeVisualGuide",
    `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );
  if (win) {
    win.focus();
  } else {
    showToast("Popup blocked — allow popups for 127.0.0.1 or open reference.html in a new tab.", true);
  }
}

function openModeHelp(mode) {
  const map = { localvault: "local", dmvault: "dm", servervault: "server", saves: "saves" };
  const hash = map[mode || state.activeVault] || "local";
  const w = Math.min(980, Math.max(720, window.outerWidth - 120));
  const h = Math.min(780, Math.max(580, window.outerHeight - 80));
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
  const win = window.open(
    `help.html#${hash}`,
    "NWN2ForgeModeHelp",
    `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );
  if (win) {
    win.focus();
  } else {
    showToast("Popup blocked — allow popups for 127.0.0.1 or open help.html in a new tab.", true);
  }
}

function updateRespecInfo() {
  if (!state.lookups || !state.lookups.baseClasses) return;
  const id = parseInt($("selectRespecClass").value, 10);
  const bc = state.lookups.baseClasses.find((x) => Number(x.id) === id);
  if (!bc) return;
  $("respecClassInfo").textContent = `${bc.name} • d${bc.hitDie} HP • ${bc.skillPts}+INT skill pts/lvl • ${bc.alignNote}`;
}

function openRespecModal() {
  const c = state.originalChar;
  if (!c) return;
  const id = parseInt($("selectRespecClass").value, 10);
  const bc = state.lookups.baseClasses.find((x) => Number(x.id) === id);
  const keepXp = $("respecKeepXp").checked;
  const autoAlign = $("respecAutoAlign").checked;
  const curClasses = (c.classes || []).map((cl) => `${cl.name} ${cl.level}`).join(" / ");
  $("respecModalBody").innerHTML = `Reset <strong>${escapeHtml(
    `${c.firstName || ""} ${c.lastName || ""}`.replace(/\s+/g, " ").trim() || c.displayFallback || c.file
  )}</strong> from <strong>${escapeHtml(curClasses)}</strong> to <strong>Level 1 ${escapeHtml(bc.name)}</strong>?<br/><br/>` +
    `${keepXp ? `XP (<strong>${Number(c.experience).toLocaleString()}</strong> — Level ${levelForXp(c.experience)} eligible) will be preserved.` : "XP will be reset to 0."}` +
    `${autoAlign && bc.autoAlign ? `<br/>Alignment will be adjusted to satisfy <strong>${escapeHtml(bc.alignNote)}</strong>.` : ""}`;
  openAccessibleModal($("respecModal"), $("cancelRespecBtn"), closeRespecModal);
}

function closeRespecModal() {
  closeAccessibleModal($("respecModal"));
}

async function confirmRespecCharacter() {
  const c = state.originalChar;
  if (!c) return;
  const newClassId = parseInt($("selectRespecClass").value, 10);
  const keepXp = $("respecKeepXp").checked;
  const autoAlign = $("respecAutoAlign").checked;
  try {
    const res = await apiPost("/api/character/respec", {
      sourceType: c.sourceType || "vault",
      vault: c.vault,
      saveFolder: c.saveFolder,
      file: c.file,
      newClassId,
      keepXp,
      autoAlign,
    });
    closeRespecModal();
    state.originalChar = deepClone(res.character);
    state.draftChar = deepClone(res.character);
    state.backups = res.backups || [];
    populateEditorForm();
    if (c.sourceType === "save") {
      await loadSaveCharacters(c.saveFolder);
    } else {
      await loadVaults();
    }
    showToast(`Respecced to Level 1! Load in NWN2 EE and click Level Up to rebuild. (Backup: ${res.backupFile})`);
  } catch (err) {
    closeRespecModal();
    showToast(err.message, true);
  }
}

function openDeleteModal(charSummary) {
  state.pendingDelete = { kind: "character", ...charSummary };
  $("deleteModalTitle").textContent = "Delete Character from Vault?";
  $("deleteModalBody").innerHTML = `Are you sure you want to permanently remove <strong>${escapeHtml(
    charSummary.name || charSummary.file
  )}</strong> (<code>${escapeHtml(charSummary.file)}</code>) from <code>${escapeHtml(charSummary.vault)}</code>?`;
  $("confirmDeleteBtn").textContent = "Yes, Delete Character";
  openAccessibleModal($("deleteModal"), $("cancelDeleteBtn"), closeDeleteModal);
}

function closeDeleteModal() {
  state.pendingDelete = null;
  closeAccessibleModal($("deleteModal"));
}

async function confirmDeleteCharacter() {
  const target = state.pendingDelete;
  if (!target) return;
  if (target.kind === "item") {
    closeDeleteModal();
    await modifyInventory(target.action, { index: target.item.index });
    return;
  }
  try {
    const res = await apiPost("/api/character/delete", {
      vault: target.vault,
      file: target.file,
    });
    closeDeleteModal();
    if (
      state.originalChar &&
      state.originalChar.sourceType === "vault" &&
      state.originalChar.vault === target.vault &&
      state.originalChar.file === target.file
    ) {
      state.originalChar = null;
      state.draftChar = null;
      $("editorPanel").classList.add("hidden");
      $("noSelectionPanel").classList.remove("hidden");
    }
    await loadVaults();
    showToast(`Deleted ${target.file} (safety archive: ${res.archivedAs})`);
  } catch (err) {
    closeDeleteModal();
    showToast(err.message, true);
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderAbilityGrid() {
  const grid = $("abilityGrid");
  grid.innerHTML = "";
  const attrs = state.draftChar.attributes;

  for (const ab of ABILITIES) {
    const val = attrs[ab.key];
    const card = document.createElement("div");
    card.className = "ability-card";
    card.innerHTML = `
      <div class="ability-abbr">${ab.key.toUpperCase()}</div>
      <label class="ability-name" for="stat-${ab.key}">${ab.name}</label>
      <div class="ability-controls">
        <button type="button" class="stat-step" data-stat="${ab.key}" data-delta="-1" aria-label="Decrease ${ab.name}">−</button>
        <input type="number" class="forge-input ability-input" id="stat-${ab.key}" aria-label="${ab.name} score" min="1" max="255" value="${val}" />
        <button type="button" class="stat-step" data-stat="${ab.key}" data-delta="1" aria-label="Increase ${ab.name}">+</button>
      </div>
      <div class="ability-mod" id="mod-${ab.key}">${abilityMod(val)}</div>
    `;
    grid.appendChild(card);
  }

  grid.querySelectorAll(".stat-step").forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.stat;
      const d = parseInt(btn.dataset.delta, 10);
      const next = Math.max(1, Math.min(255, Number(state.draftChar.attributes[k]) + d));
      state.draftChar.attributes[k] = next;
      $(`stat-${k}`).value = next;
      $(`mod-${k}`).textContent = abilityMod(next);
      updateDirtyState();
    });
  });

  for (const ab of ABILITIES) {
    $(`stat-${ab.key}`).addEventListener("input", (e) => {
      const next = Math.max(1, Math.min(255, parseInt(e.target.value, 10) || 1));
      state.draftChar.attributes[ab.key] = next;
      $(`mod-${ab.key}`).textContent = abilityMod(next);
      updateDirtyState();
    });
  }
}

function renderClassEditor() {
  const container = $("classListEditor");
  container.innerHTML = "";
  const classes = state.draftChar.classes || [];
  if (!classes.length) {
    container.innerHTML = `<div class="empty-state">No classes found in ClassList.</div>`;
    return;
  }
  classes.forEach((cl, idx) => {
    const row = document.createElement("div");
    row.className = "class-row";
    row.innerHTML = `
      <strong>${escapeHtml(cl.name)}</strong>
      <label>Level</label>
      <input type="number" class="forge-input" min="1" max="30" value="${cl.level}" data-class-idx="${idx}" />
    `;
    row.querySelector("input").addEventListener("input", (e) => {
      const lvl = Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 1));
      state.draftChar.classes[idx].level = lvl;
      updateHeroHeader();
      updateDirtyState();
    });
    container.appendChild(row);
  });
}

function renderBackups() {
  const list = $("backupList");
  $("backupCountBadge").textContent = state.backups.length;
  if (!state.backups.length) {
    list.innerHTML = `<div class="empty-state">No backups yet for this character. One will be created automatically when you click <strong>Inscribe to Vault</strong>.</div>`;
    return;
  }
  list.innerHTML = "";
  for (const b of state.backups) {
    const row = document.createElement("div");
    row.className = "backup-item";
    row.innerHTML = `
      <div>
        <div class="backup-name">${escapeHtml(b.backupFile)}</div>
        <div class="backup-meta">${escapeHtml(b.createdAt)} • ${(b.sizeBytes / 1024).toFixed(1)} KB</div>
      </div>
      <button class="pill-btn">Restore</button>
    `;
    row.querySelector("button").addEventListener("click", () => restoreBackup(b.backupFile));
    list.appendChild(row);
  }
}

function updateHeroHeader() {
  const c = state.draftChar;
  if (!c) return;
  const fullName = `${c.firstName || ""} ${c.lastName || ""}`.replace(/\s+/g, " ").trim() || c.displayFallback || c.file;
  const sub = state.lookups.subraces.find((s) => Number(s.id) === Number(c.subrace));
  const race = state.lookups.races.find((r) => Number(r.id) === Number(c.race));
  const raceLabel = sub ? sub.name : race ? race.name : `Race ${c.race}`;
  const classStr = (c.classes || []).map((cl) => `${cl.name} ${cl.level}`).join(" / ");
  const totalLvl = (c.classes || []).reduce((sum, cl) => sum + Number(cl.level || 0), 0);

  if (c.sourceType === "save") {
    const sv = state.saves.find((s) => s.saveFolder === c.saveFolder);
    $("heroVaultBadge").textContent = sv ? `Save: ${sv.saveName}` : `Save: ${c.saveFolder}`;
  } else {
    $("heroVaultBadge").textContent = c.vault;
  }
  $("heroFileBadge").textContent = c.file;
  $("heroDisplayName").textContent = fullName;
  $("heroSubtitle").textContent = `${raceLabel} • ${classStr}`;
  $("heroCurrentLevel").textContent = totalLvl;
  $("heroXpLevel").textContent = levelForXp(c.experience);
  $("heroGoldSummary").textContent = Number(c.gold || 0).toLocaleString();
}

function updateAlignmentUI() {
  const lc = Number(state.draftChar.alignment.lawfulChaotic);
  const ge = Number(state.draftChar.alignment.goodEvil);
  $("inputLawfulChaotic").value = lc;
  $("inputGoodEvil").value = ge;
  $("lcValue").textContent = lc;
  $("geValue").textContent = ge;
  const name = alignmentName(lc, ge);
  $("alignmentReadout").textContent = name;

  document.querySelectorAll(".align-cell").forEach((cell) => {
    const cellName = alignmentName(Number(cell.dataset.lc), Number(cell.dataset.ge));
    cell.classList.toggle("active", cellName === name);
  });
}

function populateEditorForm() {
  const c = state.draftChar;
  const L = state.lookups;

  updateHeroHeader();

  // Progression & Gold
  const xpLvl = levelForXp(c.experience);
  $("targetLevelSlider").value = xpLvl;
  $("targetLevelReadout").textContent = `Level ${xpLvl}`;
  $("inputExperience").value = c.experience;
  $("inputGold").value = c.gold;
  $("inputMaxHp").value = c.combat.maxHitPoints;
  $("inputCurrentHp").value = c.combat.currentHitPoints;
  $("inputSkillPoints").value = c.combat.skillPoints;
  $("inputBab").value = c.combat.baseAttackBonus;
  renderClassEditor();

  // Class Respec controls
  const curClassStr = (c.classes || []).map((cl) => `${cl.name} ${cl.level}`).join(" / ") || "None";
  $("respecCurrentClasses").textContent = curClassStr;
  const respecSel = $("selectRespecClass");
  if (!respecSel.options.length && L.baseClasses) {
    for (const bc of L.baseClasses) {
      const opt = document.createElement("option");
      opt.value = bc.id;
      opt.textContent = bc.name;
      respecSel.appendChild(opt);
    }
    respecSel.value = "6"; // Default to Paladin
  }
  updateRespecInfo();

  // Attributes & Alignment
  renderAbilityGrid();
  updateAlignmentUI();

  // Race & Appearance
  populateSelect($("selectSubrace"), L.subraces, c.subrace, "Subrace ID");
  populateSelect($("selectRace"), L.races, c.race, "Race ID");
  populateSelect($("selectGender"), L.genders, c.gender, "Gender");
  populateSelect($("selectAppearance"), L.appearances, c.appearance.type, "Appearance ID");
  populateSelect($("selectWings"), L.wings, c.appearance.wings, "Wings ID");
  populateSelect($("selectTail"), L.tails, c.appearance.tail, "Tail ID");
  populateVoiceSelect();

  $("inputAppearanceRaw").value = c.appearance.type;
  $("inputHead").value = c.appearance.head;
  $("inputHair").value = c.appearance.hair;
  $("inputFHair").value = c.appearance.fhair;
  $("inputNeverDrawHelmet").checked = Boolean(c.appearance.neverDrawHelmet);
  $("inputScaleX").value = c.appearance.modelScale.x;
  $("inputScaleY").value = c.appearance.modelScale.y;
  $("inputScaleZ").value = c.appearance.modelScale.z;

  $("tintHead1").value = c.tints.head["1"];
  $("tintHead2").value = c.tints.head["2"];
  $("tintHead3").value = c.tints.head["3"];
  $("tintHair1").value = c.tints.hair["1"];
  $("tintHair2").value = c.tints.hair["2"];
  $("tintHair3").value = c.tints.hair["3"];

  // Identity & Lore
  $("inputFirstName").value = c.firstName;
  $("inputLastName").value = c.lastName;
  $("inputAge").value = c.age;
  $("inputDeity").value = c.deity;
  $("inputPortrait").value = c.portrait;
  $("inputDescription").value = c.description;

  renderBackups();
  renderInventory();
  updateDirtyState();
  schedule3DRefresh();
  if (typeof window.updateCrafterHeroButton === "function") {
    window.updateCrafterHeroButton();
  }
}

function itemIconHtml(iconId) {
  if (!iconId) return `<div class="item-icon-box">⚔</div>`;
  return `<div class="item-icon-box"><img src="/api/items/icon?id=${encodeURIComponent(iconId)}" alt="" loading="lazy" onerror="this.parentElement.textContent='⚔'" /></div>`;
}

function renderInventory() {
  const c = state.draftChar;
  const inv = (c && c.inventory) || { equipped: [], backpack: [] };
  const eq = inv.equipped || [];
  const bp = inv.backpack || [];

  $("invCountBadge").textContent = eq.length + bp.length;
  $("equippedCountTag").textContent = `${eq.length} equipped`;
  $("backpackCountTag").textContent = `${bp.length} in backpack`;

  const eqEl = $("equippedList");
  if (!eq.length) {
    eqEl.innerHTML = `<div class="empty-state">No equipped gear.</div>`;
  } else {
    eqEl.innerHTML = "";
    eq.forEach((it) => {
      const card = document.createElement("div");
      card.className = "inv-item";
      card.innerHTML = `
        ${itemIconHtml(it.icon)}
        <div class="inv-item-info">
          <div class="inv-item-name">${escapeHtml(it.name)}</div>
          <div class="inv-item-meta">${escapeHtml(it.baseItemName)} • ${Number(it.cost || 0).toLocaleString()} gp</div>
        </div>
        <button class="char-delete-btn inv-delete-btn" title="Delete ${escapeHtml(it.name)} from equipped gear" aria-label="Delete ${escapeHtml(it.name)}">✕</button>
      `;
      card.addEventListener("click", (e) => {
        if (e.target.closest(".char-delete-btn")) return;
        inspectItem(it, "equipped");
      });
      card.querySelector(".char-delete-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteItemModal(it, "remove_equipped", "Equipped Gear");
      });
      eqEl.appendChild(card);
    });
  }

  const bpEl = $("backpackList");
  if (!bp.length) {
    bpEl.innerHTML = `<div class="empty-state">Backpack is empty. Add items from the Armory below!</div>`;
  } else {
    bpEl.innerHTML = "";
    bp.forEach((it) => {
      const card = document.createElement("div");
      card.className = "inv-item";
      const stackTxt = it.stackSize > 1 ? ` ×${it.stackSize}` : "";
      card.innerHTML = `
        ${itemIconHtml(it.icon)}
        <div class="inv-item-info">
          <div class="inv-item-name">${escapeHtml(it.name)}${stackTxt}</div>
          <div class="inv-item-meta">${escapeHtml(it.baseItemName)} • ${Number(it.cost || 0).toLocaleString()} gp</div>
        </div>
        <button class="char-delete-btn inv-delete-btn" title="Delete ${escapeHtml(it.name)} from backpack" aria-label="Delete ${escapeHtml(it.name)}">✕</button>
      `;
      card.addEventListener("click", (e) => {
        if (e.target.closest(".char-delete-btn")) return;
        inspectItem(it, "backpack");
      });
      card.querySelector(".char-delete-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteItemModal(it, "remove", "Backpack");
      });
      bpEl.appendChild(card);
    });
  }
}

function openDeleteItemModal(item, action, locationLabel) {
  state.pendingDelete = { kind: "item", item, action, locationLabel };
  $("deleteModalTitle").textContent = `Delete Item from ${locationLabel}?`;
  $("deleteModalBody").innerHTML = `Are you sure you want to remove <strong>${escapeHtml(item.name)}</strong> (${escapeHtml(
    item.baseItemName
  )}) from your character's <strong>${escapeHtml(locationLabel)}</strong>?`;
  $("confirmDeleteBtn").textContent = "Yes, Delete Item";
  $("deleteModal").classList.remove("hidden");
}

function inspectItem(item, mode) {
  state.armory.selected = { item, mode };
  const panel = $("itemInspector");
  const propsHtml = (item.properties || []).length
    ? `<div class="insp-props">${item.properties.map((p) => `<span class="prop-pill">${escapeHtml(p)}</span>`).join("")}</div>`
    : `<div class="insp-props"><span class="race-ids">Standard / Non-magical</span></div>`;

  const descText = item.description ? item.description : "No additional lore description in dialog.tlk for this item.";
  const srcBadge = item.source ? ` • ${escapeHtml(item.source)}` : "";

  let actionHtml = "";
  if (mode === "catalog") {
    actionHtml = `
      <div class="insp-add-row">
        <label style="font-size:12px; color:var(--text-muted);">Qty</label>
        <input type="number" id="inspAddQty" class="forge-input" min="1" max="999" value="${item.stackSize || 1}" />
        <button id="inspAddBtn" class="btn-gold" style="flex:1;">+ Add to Backpack</button>
      </div>
    `;
  } else if (mode === "backpack") {
    actionHtml = `
      <div class="insp-add-row">
        <label style="font-size:12px; color:var(--text-muted);">Stack</label>
        <input type="number" id="inspStackQty" class="forge-input" min="1" max="999" value="${item.stackSize || 1}" />
        <button id="inspUpdateStackBtn" class="pill-btn">Update Qty</button>
        <button id="inspRemoveBtn" class="btn-danger" style="padding:8px 12px; font-size:12px;">Remove</button>
      </div>
    `;
  } else {
    actionHtml = `
      <div class="insp-add-row">
        <span class="race-ids" style="flex:1;">Equipped (Slot ${item.slotId})</span>
        <button id="inspRemoveEqBtn" class="btn-danger" style="padding:8px 12px; font-size:12px;">Delete</button>
      </div>
    `;
  }

  panel.innerHTML = `
    <div class="insp-head">
      <div class="insp-icon">${
        item.icon
          ? `<img src="/api/items/icon?id=${encodeURIComponent(item.icon)}" alt="" onerror="this.parentElement.textContent='⚔'" />`
          : "⚔"
      }</div>
      <div>
        <div class="insp-title">${escapeHtml(item.name)}</div>
        <div class="insp-sub">${escapeHtml(item.baseItemName)} (${escapeHtml(item.category)})${srcBadge}</div>
        <div class="insp-sub" style="color:var(--gold); font-weight:600;">${Number(item.cost || 0).toLocaleString()} gp &nbsp;•&nbsp; <code>${escapeHtml(item.resref)}</code></div>
      </div>
    </div>
    ${propsHtml}
    <div class="insp-desc">${escapeHtml(descText)}</div>
    ${actionHtml}
  `;

  if (mode === "catalog") {
    $("inspAddBtn").addEventListener("click", () => {
      const qty = Math.max(1, Math.min(999, parseInt($("inspAddQty").value, 10) || 1));
      modifyInventory("add", { resref: item.resref, stackSize: qty });
    });
  } else if (mode === "backpack") {
    $("inspUpdateStackBtn").addEventListener("click", () => {
      const qty = Math.max(1, Math.min(999, parseInt($("inspStackQty").value, 10) || 1));
      modifyInventory("stack", { index: item.index, stackSize: qty });
    });
    $("inspRemoveBtn").addEventListener("click", () => {
      openDeleteItemModal(item, "remove", "Backpack");
    });
  } else if (mode === "equipped") {
    $("inspRemoveEqBtn").addEventListener("click", () => {
      openDeleteItemModal(item, "remove_equipped", "Equipped Gear");
    });
  }
}

async function loadArmoryCatalog(reset = true) {
  const q = $("itemSearchInput").value.trim();
  const category = $("itemCategorySelect").value || "All";
  const subtype = $("itemSubtypeSelect").value || "All";
  const magicOnly = $("itemMagicOnly").checked ? "1" : "0";
  const sort = $("itemSortSelect").value || "magic";
  if (reset) {
    state.armory.offset = 0;
    state.armory.items = [];
  }
  try {
    const qs = new URLSearchParams({
      q,
      category,
      subtype,
      magicOnly,
      sort,
      limit: "60",
      offset: String(state.armory.offset),
    });
    const data = await apiGet(`/api/items/catalog?${qs.toString()}`);
    state.armory.loaded = true;
    state.armory.total = data.total;
    state.armory.items = reset ? data.items : state.armory.items.concat(data.items);
    state.armory.offset = state.armory.items.length;

    $("catalogTotalTag").textContent = `${Number(data.catalogTotal || 0).toLocaleString()} NWN2 EE Items`;
    const catSel = $("itemCategorySelect");
    if (!catSel.options.length && data.categories) {
      for (const c of data.categories) {
        const opt = document.createElement("option");
        opt.value = c;
        opt.textContent = c === "All" ? "All Categories" : c;
        catSel.appendChild(opt);
      }
    }

    // Refresh granular Subtype dropdown for the active Category
    const subSel = $("itemSubtypeSelect");
    const prevSub = subSel.value || "All";
    subSel.innerHTML = `<option value="All">All Item Types</option>`;
    for (const st of data.subtypes || []) {
      const opt = document.createElement("option");
      opt.value = st.name;
      opt.textContent = `${st.name} (${st.count})`;
      subSel.appendChild(opt);
    }
    subSel.value = Array.from(subSel.options).some((o) => o.value === prevSub) ? prevSub : "All";

    const grid = $("armoryGrid");
    if (!state.armory.items.length) {
      grid.innerHTML = `<div class="empty-state">No items matched your search.</div>`;
    } else {
      grid.innerHTML = "";
      for (const it of state.armory.items) {
        const card = document.createElement("div");
        card.className = "inv-item";
        const magicDot = it.properties && it.properties.length ? "✦ " : "";
        card.innerHTML = `
          ${itemIconHtml(it.icon)}
          <div class="inv-item-info">
            <div class="inv-item-name">${magicDot}${escapeHtml(it.name)}</div>
            <div class="inv-item-meta">${escapeHtml(it.baseItemName)} • ${Number(it.cost || 0).toLocaleString()} gp</div>
          </div>
        `;
        card.addEventListener("click", () => {
          grid.querySelectorAll(".inv-item.selected").forEach((el) => el.classList.remove("selected"));
          card.classList.add("selected");
          inspectItem(it, "catalog");
        });
        grid.appendChild(card);
      }
    }

    $("armoryResultCount").textContent = `Showing ${state.armory.items.length} of ${state.armory.total.toLocaleString()} matching items`;
    $("armoryLoadMoreBtn").classList.toggle("hidden", state.armory.items.length >= state.armory.total);
  } catch (err) {
    showToast(`Armory error: ${err.message}`, true);
  }
}

async function modifyInventory(action, extra) {
  const c = state.originalChar;
  if (!c) return;
  try {
    const res = await apiPost("/api/inventory/modify", {
      sourceType: c.sourceType || "vault",
      vault: c.vault,
      saveFolder: c.saveFolder,
      file: c.file,
      action,
      ...extra,
    });
    state.originalChar = deepClone(res.character);
    state.draftChar = deepClone(res.character);
    state.backups = res.backups || [];
    populateEditorForm();
    const verb = action === "add" ? "Added item to backpack" : action === "remove" ? "Removed item from backpack" : "Updated item stack";
    showToast(`${verb}! (Backup: ${res.backupFile})`);
  } catch (err) {
    showToast(err.message, true);
  }
}

let _preview3DTimer = null;
function schedule3DRefresh() {
  if (!state.draftChar) return;
  $("stepperHeadVal").textContent = `#${state.draftChar.appearance.head}`;
  $("stepperHairVal").textContent = `#${state.draftChar.appearance.hair}`;
  $("stepperFHairVal").textContent = `#${state.draftChar.appearance.fhair}`;
  clearTimeout(_preview3DTimer);
  _preview3DTimer = setTimeout(async () => {
    if (!state.draftChar) return;
    await refreshAvailable3DParts();
    if (window.DMForge3D) {
      window.DMForge3D.loadCharacter(state.draftChar);
    }
  }, 140);
}

async function refreshAvailable3DParts() {
  const c = state.draftChar;
  if (!c) return;
  try {
    const qs = new URLSearchParams({
      race: String(c.race ?? 6),
      subrace: String(c.subrace ?? 17),
      appearance: String(c.appearance?.type ?? 6),
      gender: String(c.gender ?? 0),
    });
    const data = await apiGet(`/api/3d/parts?${qs.toString()}`);
    state.available3DParts = { heads: data.heads || [], hairs: data.hairs || [] };
    $("availHeadsCount").textContent = data.heads?.length ? `(${data.heads.length} in game)` : "";
    $("availHairsCount").textContent = data.hairs?.length ? `(${data.hairs.length} in game)` : "";
  } catch (_) {}
}

function stepPartId(field, delta) {
  if (!state.draftChar) return;
  if (field === "fhair") {
    const next = Math.max(0, Math.min(12, Number(state.draftChar.appearance.fhair || 0) + delta));
    state.draftChar.appearance.fhair = next;
    $("inputFHair").value = next;
  } else {
    const list = field === "head" ? state.available3DParts.heads : state.available3DParts.hairs;
    const cur = Number(state.draftChar.appearance[field] || 1);
    let next = cur + delta;
    if (list && list.length) {
      const idx = list.indexOf(cur);
      if (idx >= 0) {
        next = list[(idx + delta + list.length) % list.length];
      } else {
        next = delta > 0 ? list[0] : list[list.length - 1];
      }
    } else {
      next = Math.max(field === "hair" ? 0 : 1, Math.min(30, next));
    }
    state.draftChar.appearance[field] = next;
    $(field === "head" ? "inputHead" : "inputHair").value = next;
  }
  updateDirtyState();
  schedule3DRefresh();
}

function computeChangedFields() {
  const o = state.originalChar;
  const d = state.draftChar;
  if (!o || !d) return [];
  const changed = [];
  if (o.firstName !== d.firstName || o.lastName !== d.lastName) changed.push("Name");
  if (o.gold !== d.gold) changed.push("Gold");
  if (o.experience !== d.experience) changed.push("XP/Level");
  if (JSON.stringify(o.attributes) !== JSON.stringify(d.attributes)) changed.push("Attributes");
  if (JSON.stringify(o.combat) !== JSON.stringify(d.combat)) changed.push("Vitals");
  if (JSON.stringify(o.alignment) !== JSON.stringify(d.alignment)) changed.push("Alignment");
  if (o.race !== d.race || o.subrace !== d.subrace) changed.push("Race/Subrace");
  if (o.gender !== d.gender) changed.push("Gender");
  if (o.soundSetFile !== d.soundSetFile) changed.push("Voice");
  if (JSON.stringify(o.appearance) !== JSON.stringify(d.appearance)) changed.push("Appearance");
  if (JSON.stringify(o.tints) !== JSON.stringify(d.tints)) changed.push("Tints");
  if (o.age !== d.age || o.deity !== d.deity || o.portrait !== d.portrait || o.description !== d.description) {
    changed.push("Lore/Identity");
  }
  if (JSON.stringify(o.classes) !== JSON.stringify(d.classes)) changed.push("Class Levels");
  return changed;
}

function updateDirtyState() {
  const changed = computeChangedFields();
  const dirty = changed.length > 0;
  $("dirtyDot").classList.toggle("dirty", dirty);
  $("dirtySummary").textContent = dirty
    ? `Pending changes: ${changed.join(", ")}`
    : "No unsaved changes";
  $("saveBtn").disabled = !dirty;
  $("revertBtn").disabled = !dirty;
}

async function loadVaults() {
  try {
    const data = await apiGet("/api/vaults");
    state.vaults = data.vaults || [];
    if (state.activeVault !== "saves") renderVaultList();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadSavesList() {
  try {
    const data = await apiGet("/api/saves");
    state.saves = data.saves || [];
    const sel = $("selectSaveFolder");
    sel.innerHTML = "";
    for (const s of state.saves) {
      const opt = document.createElement("option");
      opt.value = s.saveFolder;
      const modPart = s.module ? ` (${s.module})` : "";
      opt.textContent = `${s.saveName}${modPart} — ${s.modifiedAt}`;
      sel.appendChild(opt);
    }
    if (state.saves.length) {
      if (!state.activeSaveFolder || !state.saves.some((s) => s.saveFolder === state.activeSaveFolder)) {
        state.activeSaveFolder = state.saves[0].saveFolder;
      }
      sel.value = state.activeSaveFolder;
      await loadSaveCharacters(state.activeSaveFolder);
    } else {
      state.saveCharacters = [];
      if (state.activeVault === "saves") renderVaultList();
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadSaveCharacters(saveFolder) {
  try {
    state.activeSaveFolder = saveFolder;
    const data = await apiGet(`/api/save/characters?saveFolder=${encodeURIComponent(saveFolder)}`);
    state.saveCharacters = data.characters || [];
    if (state.activeVault === "saves") renderVaultList();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadCharacter(vault, file) {
  try {
    const data = await apiGet(
      `/api/character?sourceType=vault&vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file)}`
    );
    state.originalChar = deepClone(data.character);
    state.draftChar = deepClone(data.character);
    state.backups = data.backups || [];

    $("noSelectionPanel").classList.add("hidden");
    $("editorPanel").classList.remove("hidden");
    populateEditorForm();
    renderVaultList();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadSaveCharacter(saveFolder, file) {
  try {
    const data = await apiGet(
      `/api/character?sourceType=save&saveFolder=${encodeURIComponent(saveFolder)}&file=${encodeURIComponent(file)}`
    );
    state.originalChar = deepClone(data.character);
    state.draftChar = deepClone(data.character);
    state.backups = data.backups || [];

    $("noSelectionPanel").classList.add("hidden");
    $("editorPanel").classList.remove("hidden");
    populateEditorForm();
    renderVaultList();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function saveCharacter() {
  const d = state.draftChar;
  const o = state.originalChar;
  if (!d) return;

  const edits = {
    firstName: d.firstName,
    lastName: d.lastName,
    description: d.description,
    deity: d.deity,
    age: d.age,
    gender: d.gender,
    soundSetFile: d.soundSetFile,
    portrait: d.portrait,
    gold: d.gold,
    experience: d.experience,
    attributes: d.attributes,
    combat: d.combat,
    alignment: d.alignment,
    race: d.race,
    subrace: d.subrace,
    appearance: d.appearance,
    tints: d.tints,
  };

  if (JSON.stringify(o.classes) !== JSON.stringify(d.classes)) {
    edits.classes = d.classes.map((cl) => ({ index: cl.index, level: cl.level }));
  }

  try {
    $("saveBtn").disabled = true;
    const res = await apiPost("/api/character/save", {
      sourceType: d.sourceType || "vault",
      vault: d.vault,
      saveFolder: d.saveFolder,
      file: d.file,
      edits,
    });
    state.originalChar = deepClone(res.character);
    state.draftChar = deepClone(res.character);
    state.backups = res.backups || [];
    populateEditorForm();
    if (d.sourceType === "save") {
      await loadSaveCharacters(d.saveFolder);
    } else {
      await loadVaults();
    }
    const extra = d.sourceType === "save" && d.file.toLowerCase() === "player.bic" ? " (+ synced playerlist.ifo)" : "";
    showToast(`Inscribed ${d.file}${extra}! Backup saved as ${res.backupFile}`);
  } catch (err) {
    showToast(err.message, true);
    updateDirtyState();
  }
}

async function restoreBackup(backupFile) {
  const c = state.originalChar;
  if (!c) return;
  try {
    const res = await apiPost("/api/backups/restore", {
      sourceType: c.sourceType || "vault",
      vault: c.vault,
      saveFolder: c.saveFolder,
      file: c.file,
      backupFile,
    });
    state.originalChar = deepClone(res.character);
    state.draftChar = deepClone(res.character);
    state.backups = res.backups || [];
    populateEditorForm();
    if (c.sourceType === "save") {
      await loadSaveCharacters(c.saveFolder);
    } else {
      await loadVaults();
    }
    showToast(`Restored ${backupFile} (previous state archived to ${res.safetyBackup})`);
  } catch (err) {
    showToast(err.message, true);
  }
}

function bindEvents() {
  // Vault tabs (with full ARIA tab + arrow-key support)
  const vaultTabs = Array.from(document.querySelectorAll(".vault-tab"));
  vaultTabs.forEach((btn, idx) => {
    btn.addEventListener("click", async () => {
      vaultTabs.forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      state.activeVault = btn.dataset.vault;
      if (state.activeVault === "saves") {
        await loadSavesList();
      } else {
        renderVaultList();
      }
    });
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const next = vaultTabs[(idx + (e.key === "ArrowRight" ? 1 : -1) + vaultTabs.length) % vaultTabs.length];
        next.focus();
        next.click();
      }
    });
  });

  $("selectSaveFolder").addEventListener("change", (e) => {
    loadSaveCharacters(e.target.value);
  });

  $("refreshVaultsBtn").addEventListener("click", async () => {
    if (state.activeVault === "saves") {
      await loadSavesList();
    } else {
      await loadVaults();
    }
  });

  // Delete modal
  $("cancelDeleteBtn").addEventListener("click", closeDeleteModal);
  $("confirmDeleteBtn").addEventListener("click", confirmDeleteCharacter);
  $("deleteModal").addEventListener("click", (e) => {
    if (e.target === $("deleteModal")) closeDeleteModal();
  });

  // Duplicate modal & Hero button
  $("heroDuplicateBtn").addEventListener("click", () => {
    if (state.draftChar) openDuplicateModal(state.draftChar);
  });
  $("cancelDuplicateBtn").addEventListener("click", closeDuplicateModal);
  $("confirmDuplicateBtn").addEventListener("click", confirmDuplicateCharacter);
  $("duplicateModal").addEventListener("click", (e) => {
    if (e.target === $("duplicateModal")) closeDuplicateModal();
  });

  // Flip Gender button inside Race & Appearance
  $("flipGenderBtn").addEventListener("click", () => {
    if (!state.draftChar) return;
    const next = Number(state.draftChar.gender) === 0 ? 1 : 0;
    state.draftChar.gender = next;
    $("selectGender").value = String(next);
    if (next === 1) {
      state.draftChar.appearance.fhair = 0;
      $("inputFHair").value = 0;
    }
    updateDirtyState();
    showToast(`Flipped gender to ${next === 1 ? "Female" : "Male"}. Click Inscribe to save.`);
  });

  // Pop-out Visual Guide & Mode Help buttons
  $("openGuideHeaderBtn").addEventListener("click", () => openVisualGuide("races"));
  $("openGuideTabBtn").addEventListener("click", () => openVisualGuide("races"));
  $("openHelpHeaderBtn").addEventListener("click", () => openModeHelp());
  $("openModeHelpBtn").addEventListener("click", () => openModeHelp());
  document.querySelectorAll("[data-open-guide]").forEach((btn) => {
    btn.addEventListener("click", () => openVisualGuide(btn.dataset.openGuide));
  });

  // Class Respec events
  $("selectRespecClass").addEventListener("change", updateRespecInfo);
  $("openRespecBtn").addEventListener("click", openRespecModal);
  $("cancelRespecBtn").addEventListener("click", closeRespecModal);
  $("confirmRespecBtn").addEventListener("click", confirmRespecCharacter);
  $("respecModal").addEventListener("click", (e) => {
    if (e.target === $("respecModal")) closeRespecModal();
  });

  // 3D Live Stepper buttons
  $("headPrevBtn").addEventListener("click", () => stepPartId("head", -1));
  $("headNextBtn").addEventListener("click", () => stepPartId("head", 1));
  $("hairPrevBtn").addEventListener("click", () => stepPartId("hair", -1));
  $("hairNextBtn").addEventListener("click", () => stepPartId("hair", 1));
  $("fhairPrevBtn").addEventListener("click", () => stepPartId("fhair", -1));
  $("fhairNextBtn").addEventListener("click", () => stepPartId("fhair", 1));

  // Listen for one-click Apply messages from the Pop-out Visual Guide
  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || msg.source !== "NWN2_DM_FORGE_GUIDE" || !state.draftChar) return;
    if (msg.type === "APPLY_RACE") {
      state.draftChar.race = msg.payload.race;
      state.draftChar.subrace = msg.payload.subrace;
      state.draftChar.appearance.type = msg.payload.appearance;
      populateEditorForm();
      showToast("Applied Race, Subrace & Body Appearance from Visual Guide!");
    } else if (msg.type === "APPLY_HAIR") {
      state.draftChar.appearance.hair = msg.payload.value;
      populateEditorForm();
      showToast(`Applied Hair Style #${msg.payload.value} from Visual Guide!`);
    } else if (msg.type === "APPLY_HEAD") {
      state.draftChar.appearance.head = msg.payload.value;
      populateEditorForm();
      showToast(`Applied Head Model #${msg.payload.value} from Visual Guide!`);
    } else if (msg.type === "APPLY_FHAIR") {
      state.draftChar.appearance.fhair = msg.payload.value;
      populateEditorForm();
      showToast(`Applied Facial Hair #${msg.payload.value} from Visual Guide!`);
    } else if (msg.type === "APPLY_APPEARANCE") {
      state.draftChar.appearance.type = msg.payload.value;
      populateEditorForm();
      showToast(`Applied Raw Appearance ID ${msg.payload.value} from Visual Guide!`);
    } else if (msg.type === "APPLY_EXTRA") {
      if (msg.payload.field === "wings") state.draftChar.appearance.wings = msg.payload.value;
      if (msg.payload.field === "tail") state.draftChar.appearance.tail = msg.payload.value;
      populateEditorForm();
      showToast(`Applied ${msg.payload.field} (${msg.payload.value}) from Visual Guide!`);
    } else if (msg.type === "APPLY_TINTS") {
      state.draftChar.tints.head = { ...msg.payload.head };
      state.draftChar.tints.hair = { ...msg.payload.hair };
      populateEditorForm();
      showToast("Applied Forgotten Realms tint palette from Visual Guide!");
    }
  });

  // Grimoire tabs (with full ARIA tab + arrow-key support)
  const grimoireTabs = Array.from(document.querySelectorAll(".grimoire-tab"));
  grimoireTabs.forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      grimoireTabs.forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      $(`tab-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "appearance") {
        setTimeout(() => {
          if (window.DMForge3D) window.DMForge3D.resize();
          schedule3DRefresh();
        }, 40);
      } else if (btn.dataset.tab === "inventory" && !state.armory.loaded) {
        loadArmoryCatalog(true);
      }
    });
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const next = grimoireTabs[(idx + (e.key === "ArrowRight" ? 1 : -1) + grimoireTabs.length) % grimoireTabs.length];
        next.focus();
        next.click();
      }
    });
  });

  // Armory search & filters
  let _armorySearchTimer = null;
  $("itemSearchInput").addEventListener("input", () => {
    clearTimeout(_armorySearchTimer);
    _armorySearchTimer = setTimeout(() => loadArmoryCatalog(true), 220);
  });
  $("itemCategorySelect").addEventListener("change", () => {
    $("itemSubtypeSelect").value = "All";
    loadArmoryCatalog(true);
  });
  $("itemSubtypeSelect").addEventListener("change", () => loadArmoryCatalog(true));
  $("itemMagicOnly").addEventListener("change", () => loadArmoryCatalog(true));
  $("itemSortSelect").addEventListener("change", () => loadArmoryCatalog(true));
  $("itemResetFiltersBtn").addEventListener("click", () => {
    $("itemSearchInput").value = "";
    $("itemCategorySelect").value = "All";
    $("itemSubtypeSelect").value = "All";
    $("itemMagicOnly").checked = false;
    $("itemSortSelect").value = "magic";
    loadArmoryCatalog(true);
  });
  $("armoryLoadMoreBtn").addEventListener("click", () => loadArmoryCatalog(false));

  // XP & Level slider
  $("targetLevelSlider").addEventListener("input", (e) => {
    const lvl = parseInt(e.target.value, 10);
    const xp = xpForLevel(lvl);
    $("targetLevelReadout").textContent = `Level ${lvl}`;
    $("inputExperience").value = xp;
    state.draftChar.experience = xp;
    updateHeroHeader();
    updateDirtyState();
  });

  document.querySelectorAll("[data-set-level]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const lvl = parseInt(btn.dataset.setLevel, 10);
      const xp = xpForLevel(lvl);
      $("targetLevelSlider").value = lvl;
      $("targetLevelReadout").textContent = `Level ${lvl}`;
      $("inputExperience").value = xp;
      state.draftChar.experience = xp;
      updateHeroHeader();
      updateDirtyState();
    });
  });

  $("inputExperience").addEventListener("input", (e) => {
    const xp = Math.max(0, parseInt(e.target.value, 10) || 0);
    state.draftChar.experience = xp;
    const lvl = levelForXp(xp);
    $("targetLevelSlider").value = lvl;
    $("targetLevelReadout").textContent = `Level ${lvl}`;
    updateHeroHeader();
    updateDirtyState();
  });

  // Gold & Vitals
  $("inputGold").addEventListener("input", (e) => {
    state.draftChar.gold = Math.max(0, parseInt(e.target.value, 10) || 0);
    updateHeroHeader();
    updateDirtyState();
  });

  document.querySelectorAll("[data-add-gold]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const delta = parseInt(btn.dataset.addGold, 10);
      state.draftChar.gold = Math.max(0, Number(state.draftChar.gold || 0) + delta);
      $("inputGold").value = state.draftChar.gold;
      updateHeroHeader();
      updateDirtyState();
    });
  });

  $("inputMaxHp").addEventListener("input", (e) => {
    state.draftChar.combat.maxHitPoints = Math.max(1, parseInt(e.target.value, 10) || 1);
    updateDirtyState();
  });
  $("inputCurrentHp").addEventListener("input", (e) => {
    state.draftChar.combat.currentHitPoints = Math.max(1, parseInt(e.target.value, 10) || 1);
    updateDirtyState();
  });
  $("inputSkillPoints").addEventListener("input", (e) => {
    state.draftChar.combat.skillPoints = Math.max(0, parseInt(e.target.value, 10) || 0);
    updateDirtyState();
  });
  $("inputBab").addEventListener("input", (e) => {
    state.draftChar.combat.baseAttackBonus = Math.max(0, parseInt(e.target.value, 10) || 0);
    updateDirtyState();
  });

  // Ability Presets
  $("presetHeroicBtn").addEventListener("click", () => {
    for (const ab of ABILITIES) state.draftChar.attributes[ab.key] = 16;
    renderAbilityGrid();
    updateDirtyState();
  });
  $("presetDemigodBtn").addEventListener("click", () => {
    for (const ab of ABILITIES) state.draftChar.attributes[ab.key] = 22;
    renderAbilityGrid();
    updateDirtyState();
  });

  // Alignment
  document.querySelectorAll(".align-cell").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.draftChar.alignment.lawfulChaotic = parseInt(btn.dataset.lc, 10);
      state.draftChar.alignment.goodEvil = parseInt(btn.dataset.ge, 10);
      updateAlignmentUI();
      updateDirtyState();
    });
  });
  $("inputLawfulChaotic").addEventListener("input", (e) => {
    state.draftChar.alignment.lawfulChaotic = parseInt(e.target.value, 10);
    updateAlignmentUI();
    updateDirtyState();
  });
  $("inputGoodEvil").addEventListener("input", (e) => {
    state.draftChar.alignment.goodEvil = parseInt(e.target.value, 10);
    updateAlignmentUI();
    updateDirtyState();
  });

  // Race & Appearance
  $("selectSubrace").addEventListener("change", (e) => {
    const subId = parseInt(e.target.value, 10);
    state.draftChar.subrace = subId;
    if ($("autoSyncAppearance").checked) {
      const sub = state.lookups.subraces.find((s) => Number(s.id) === subId);
      if (sub) {
        state.draftChar.race = sub.race;
        state.draftChar.appearance.type = sub.appearance;
        populateSelect($("selectRace"), state.lookups.races, sub.race, "Race ID");
        populateSelect($("selectAppearance"), state.lookups.appearances, sub.appearance, "Appearance ID");
        $("inputAppearanceRaw").value = sub.appearance;
      }
    }
    updateHeroHeader();
    updateDirtyState();
    schedule3DRefresh();
  });

  $("selectRace").addEventListener("change", (e) => {
    state.draftChar.race = parseInt(e.target.value, 10);
    updateHeroHeader();
    updateDirtyState();
    schedule3DRefresh();
  });

  $("selectGender").addEventListener("change", (e) => {
    state.draftChar.gender = parseInt(e.target.value, 10);
    updateDirtyState();
    schedule3DRefresh();
  });

  $("selectVoice").addEventListener("change", (e) => {
    state.draftChar.soundSetFile = parseInt(e.target.value, 10);
    state._voiceClipIdx = 0;
    updateDirtyState();
  });

  $("previewVoiceBtn").addEventListener("click", () => {
    const sid = parseInt($("selectVoice").value, 10);
    if (Number.isNaN(sid)) return;
    const clip = state._voiceClipIdx || 0;
    state._voiceClipIdx = (clip + 1) % 6;
    if (state._voiceAudio) {
      state._voiceAudio.pause();
    }
    const audio = new Audio(`/api/voice/preview?id=${encodeURIComponent(sid)}&clip=${clip}&t=${Date.now()}`);
    state._voiceAudio = audio;
    audio.play().catch(() => showToast("No audio sample found for this voice set.", true));
  });

  document.querySelectorAll(".voice-filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".voice-filter").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.voiceFilter = btn.dataset.vfilter;
      populateVoiceSelect();
    });
  });

  $("selectAppearance").addEventListener("change", (e) => {
    const id = parseInt(e.target.value, 10);
    state.draftChar.appearance.type = id;
    $("inputAppearanceRaw").value = id;
    updateDirtyState();
    schedule3DRefresh();
  });

  $("inputAppearanceRaw").addEventListener("input", (e) => {
    const id = Math.max(0, parseInt(e.target.value, 10) || 0);
    state.draftChar.appearance.type = id;
    populateSelect($("selectAppearance"), state.lookups.appearances, id, "Appearance ID");
    updateDirtyState();
    schedule3DRefresh();
  });

  $("inputHead").addEventListener("input", (e) => {
    state.draftChar.appearance.head = Math.max(0, parseInt(e.target.value, 10) || 0);
    updateDirtyState();
    schedule3DRefresh();
  });
  $("inputHair").addEventListener("input", (e) => {
    state.draftChar.appearance.hair = Math.max(0, parseInt(e.target.value, 10) || 0);
    updateDirtyState();
    schedule3DRefresh();
  });
  $("inputFHair").addEventListener("input", (e) => {
    state.draftChar.appearance.fhair = Math.max(0, parseInt(e.target.value, 10) || 0);
    updateDirtyState();
    schedule3DRefresh();
  });
  $("selectWings").addEventListener("change", (e) => {
    state.draftChar.appearance.wings = parseInt(e.target.value, 10);
    updateDirtyState();
  });
  $("selectTail").addEventListener("change", (e) => {
    state.draftChar.appearance.tail = parseInt(e.target.value, 10);
    updateDirtyState();
  });
  $("inputNeverDrawHelmet").addEventListener("change", (e) => {
    state.draftChar.appearance.neverDrawHelmet = e.target.checked ? 1 : 0;
    updateDirtyState();
  });

  for (const axis of ["x", "y", "z"]) {
    $(`inputScale${axis.toUpperCase()}`).addEventListener("input", (e) => {
      const val = Math.max(0.25, Math.min(3.0, parseFloat(e.target.value) || 1.0));
      if ($("lockUniformScale").checked) {
        state.draftChar.appearance.modelScale = { x: val, y: val, z: val };
        $("inputScaleX").value = val;
        $("inputScaleY").value = val;
        $("inputScaleZ").value = val;
      } else {
        state.draftChar.appearance.modelScale[axis] = val;
      }
      updateDirtyState();
    });
  }

  for (const [elId, group, ch] of [
    ["tintHead1", "head", "1"],
    ["tintHead2", "head", "2"],
    ["tintHead3", "head", "3"],
    ["tintHair1", "hair", "1"],
    ["tintHair2", "hair", "2"],
    ["tintHair3", "hair", "3"],
  ]) {
    $(elId).addEventListener("input", (e) => {
      state.draftChar.tints[group][ch] = e.target.value;
      updateDirtyState();
      schedule3DRefresh();
    });
  }

  // Identity & Lore
  $("inputFirstName").addEventListener("input", (e) => {
    state.draftChar.firstName = e.target.value;
    updateHeroHeader();
    updateDirtyState();
  });
  $("inputLastName").addEventListener("input", (e) => {
    state.draftChar.lastName = e.target.value;
    updateHeroHeader();
    updateDirtyState();
  });
  $("inputAge").addEventListener("input", (e) => {
    state.draftChar.age = Math.max(1, parseInt(e.target.value, 10) || 1);
    updateDirtyState();
  });
  $("inputDeity").addEventListener("input", (e) => {
    state.draftChar.deity = e.target.value;
    updateDirtyState();
  });
  $("inputPortrait").addEventListener("input", (e) => {
    state.draftChar.portrait = e.target.value;
    updateDirtyState();
  });
  $("inputDescription").addEventListener("input", (e) => {
    state.draftChar.description = e.target.value;
    updateDirtyState();
  });

  // Save & Revert
  $("saveBtn").addEventListener("click", saveCharacter);
  $("revertBtn").addEventListener("click", () => {
    state.draftChar = deepClone(state.originalChar);
    populateEditorForm();
    showToast("Reverted unsaved edits.");
  });
}

let _vaultsBootLoaded = false;
async function ensureCharacterForgeLoaded() {
  if (_vaultsBootLoaded) return;
  _vaultsBootLoaded = true;
  await loadVaults();
  const lv = state.vaults.find((v) => v.vault === "localvault");
  if (lv && lv.characters && lv.characters.length) {
    await loadCharacter("localvault", lv.characters[0].file);
  }
}
window.ensureCharacterForgeLoaded = ensureCharacterForgeLoaded;

async function init() {
  bindEvents();
  try {
    state.lookups = await apiGet("/api/lookups");
    if (state.lookups.appVersion && $("appVersionBadge")) {
      $("appVersionBadge").textContent = `v${state.lookups.appVersion}`;
    }
    $("rootPathDisplay").textContent = "Local Vault Grimoire • 100% Offline Execution";
    $("rootPathDisplay").title = `NWN2 Root: ${state.lookups.nwn2Root}`;
    // Defer vault & 3D .mdb/.dds loading until the user opens Character Forge / Item Crafter / Live DM
  } catch (err) {
    showToast(`Initialization failed: ${err.message}`, true);
  }
}

init();
