// ============================================================
// NWN2 EE DM Forge — 1-Click Party CR & Encounter Auto-Rebalancer
// Dual-mode module: Browser global (window.DMForgeRebalancer) + CommonJS (Node tests)
// ============================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DMForgeRebalancer = api;
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  const TIERS = {
    story:    { label: "Story",    crDelta: -1, countMult: 0.75 },
    standard: { label: "Standard", crDelta:  0, countMult: 1.00 },
    heroic:   { label: "Heroic",   crDelta:  1, countMult: 1.25 },
    deadly:   { label: "Deadly",   crDelta:  2, countMult: 1.50 },
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function gearForLevel(lvl) {
    const L = clamp(Math.round(Number(lvl) || 8), 1, 30);
    const plus = L >= 24 ? 5 : L >= 18 ? 4 : L >= 13 ? 3 : L >= 8 ? 2 : L >= 4 ? 1 : 0;
    const ac = 12 + Math.round(L * 1.15);
    return `Recommended: Level ${L}+ · ${plus > 0 ? `+${plus}` : "Masterwork"} Weapon & Armor · AC ${ac}+ · Healing Potions`;
  }

  function compute(plan, newLevel, partySize, tierKey) {
    const tier = TIERS[tierKey] || TIERS.standard;
    const oldLevel = clamp(Number(plan?.difficulty || 8), 1, 30);
    const lvl = clamp(Math.round(Number(newLevel) || oldLevel), 1, 30);
    const size = clamp(Math.round(Number(partySize) || 4), 1, 6);
    const crShift = (lvl - oldLevel) + tier.crDelta;
    const countScale = (size / 4) * tier.countMult;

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
          ? clamp(lvl + 3 + tier.crDelta, 1, 35)
          : clamp(oldCr + crShift, 1, 32);
        afterFoes += nextCnt;
        if (isBoss) afterBossCr = Math.max(afterBossCr, nextCr);
      });
    });
    return {
      tier, oldLevel, newLevel: lvl, partySize: size, crShift, countScale,
      beforeFoes, afterFoes, beforeBossCr, afterBossCr,
      gear: gearForLevel(lvl),
    };
  }

  function applyToPlan(plan, newLevel, partySize, tierKey) {
    if (!plan || !Array.isArray(plan.rooms) || !plan.rooms.length) return null;
    const s = compute(plan, newLevel, partySize, tierKey);
    plan.difficulty = s.newLevel;
    plan.partySize = s.partySize;
    plan.recommendedGear = s.gear;

    plan.rooms.forEach((rm) => {
      (rm.encounters || []).forEach((en) => {
        const oldCnt = Math.max(1, Number(en.count || 1));
        const oldCr = Math.max(1, Number(en.cr || s.oldLevel));
        const isBoss = Boolean(rm.isBoss || /boss/i.test(en.role || ""));
        en.count = isBoss ? 1 : clamp(Math.round(oldCnt * s.countScale), 1, 8);
        en.cr = isBoss
          ? clamp(s.newLevel + 3 + s.tier.crDelta, 1, 35)
          : clamp(oldCr + s.crShift, 1, 32);
      });
    });
    return s;
  }

  function renderPreview() {
    const plan = typeof procState !== "undefined" ? procState.plan : null;
    const box = document.getElementById("pfRebalancePreview");
    if (!plan || !box) return;
    const lvl = clamp(parseInt(document.getElementById("pfRebLevel")?.value, 10) || 8, 1, 30);
    const size = clamp(parseInt(document.getElementById("pfRebSize")?.value, 10) || 4, 1, 6);
    const tierKey = document.getElementById("pfRebTier")?.value || "standard";
    const s = compute(plan, lvl, size, tierKey);
    const sign = s.afterFoes - s.beforeFoes;
    const deltaStr = sign === 0 ? "no change" : (sign > 0 ? `+${sign}` : `${sign}`);
    const escFn = typeof escapeHtml === "function" ? escapeHtml : (x) => String(x ?? "");
    box.innerHTML = `
      <div><strong>Target:</strong> ${s.partySize}× Level ${s.newLevel} heroes (${s.tier.label})</div>
      <div style="margin-top:5px;"><strong>Hostiles:</strong> ${s.beforeFoes} → <strong style="color:var(--gold-bright);">${s.afterFoes}</strong> (${deltaStr}) · <strong>Boss CR:</strong> ${s.beforeBossCr || "—"} → <strong style="color:#fca5a5;">${s.afterBossCr || "—"}</strong></div>
      <div style="margin-top:5px; font-size:12px; color:var(--text-muted);">${escFn(s.gear)}</div>
    `;
  }

  function open() {
    const plan = typeof procState !== "undefined" ? procState.plan : null;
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

  function close() {
    document.getElementById("pfRebalanceModal")?.classList.add("hidden");
  }

  function applyRebalance() {
    const plan = typeof procState !== "undefined" ? procState.plan : null;
    if (!plan || !Array.isArray(plan.rooms) || !plan.rooms.length) return;
    const lvl = clamp(parseInt(document.getElementById("pfRebLevel")?.value, 10) || 8, 1, 30);
    const size = clamp(parseInt(document.getElementById("pfRebSize")?.value, 10) || 4, 1, 6);
    const tierKey = document.getElementById("pfRebTier")?.value || "standard";
    const preview = compute(plan, lvl, size, tierKey);

    if (typeof pushProcUndo === "function") {
      pushProcUndo(`Rebalance (${size}× Lvl ${lvl} ${preview.tier.label})`);
    }
    const s = applyToPlan(plan, lvl, size, tierKey);

    const diffEl = document.getElementById("procDifficulty");
    if (diffEl) diffEl.value = String(s.newLevel);
    const enemyEl = document.getElementById("procEnemyCount");
    if (enemyEl) enemyEl.value = String(s.afterFoes);

    if (typeof renderProcPlan === "function") renderProcPlan();
    else {
      if (typeof drawProcMap === "function") drawProcMap();
      if (typeof renderRoomInspector === "function") renderRoomInspector();
    }
    close();
    if (typeof showToast === "function") {
      showToast(`Rebalanced ${plan.rooms.length} chambers for ${s.partySize}× Level ${s.newLevel} (${s.tier.label}) — Ctrl+Z to undo`, "success");
    }
  }

  function bindDom() {
    if (typeof document === "undefined") return;
    document.getElementById("pfRebalanceBtn")?.addEventListener("click", open);
    document.getElementById("pfRebalanceCloseBtn")?.addEventListener("click", close);
    document.getElementById("pfRebalanceCancelBtn")?.addEventListener("click", close);
    document.getElementById("pfRebalanceApplyBtn")?.addEventListener("click", applyRebalance);
    document.getElementById("pfRebalanceModal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "pfRebalanceModal") close();
    });
    ["pfRebLevel", "pfRebSize", "pfRebTier"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", renderPreview);
      document.getElementById(id)?.addEventListener("change", renderPreview);
    });
    document.addEventListener("keydown", (e) => {
      const modal = document.getElementById("pfRebalanceModal");
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) close();
    });
  }

  if (typeof window !== "undefined") {
    window.addEventListener("DOMContentLoaded", bindDom);
  }

  return { open, close, compute, applyToPlan, gearForLevel, TIERS };
});
