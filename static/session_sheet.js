// ============================================================
// NWN2 EE DM Forge — 1-Click DM Session Briefing & VTT Export
// Dual-mode module: Browser global (window.DMForgeSessionSheet) + CommonJS (Node tests)
// ============================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DMForgeSessionSheet = api;
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  function cleanLabel(name, theme) {
    if (typeof _cleanMapChamberLabel === "function") {
      return _cleanMapChamberLabel(name, theme);
    }
    const raw = String(name || "Chamber").trim();
    if (theme && raw.toLowerCase().startsWith(String(theme).toLowerCase() + " - ")) {
      return raw.slice(String(theme).length + 3).trim() || raw;
    }
    return raw;
  }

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
    const byId = new Map((plan?.rooms || []).map((r, i) => [r.id, `${i + 1}. ${cleanLabel(r.name, plan?.theme)}`]));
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

  function buildMarkdown(plan) {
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
      const cname = cleanLabel(rm.name, plan?.theme);
      const encs = rm.encounters || [];
      const foes = encs.reduce((s, e) => s + Math.max(1, Number(e.count || 1)), 0);
      const badge = rm.isBoss || encs.some((e) => /boss/i.test(e.role || ""))
        ? "RAID BOSS"
        : foes === 0 ? "SAFE ZONE" : `${foes} FOE${foes === 1 ? "" : "S"}`;
      lines.push(`### ${idx + 1}. ${cname} [${badge}]`);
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

  function buildInnerHtml(plan) {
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
      const cname = cleanLabel(rm.name, plan?.theme);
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
            <div class="dm-sheet-room-title">${idx + 1}. ${esc(cname)}</div>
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

  function buildPrintableHtml(plan) {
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
${buildInnerHtml(plan)}
</body></html>`;
  }

  function deriveDnd35Stats(cr, role, isBoss) {
    const c = Math.max(1, Math.min(35, Math.round(Number(cr) || 4)));
    const boss = Boolean(isBoss || /boss/i.test(role || ""));
    const hp = Math.round((boss ? 16 : 9.5) * c + (boss ? 35 : 8));
    const ac = 12 + Math.round(c * 0.85) + (boss ? 2 : 0);
    const bab = Math.max(1, Math.round(c * 0.85));
    const atk = bab + Math.max(1, Math.floor(c / 3)) + (boss ? 2 : 0);
    const dmgBonus = Math.max(1, Math.floor(c * 0.65)) + (boss ? 3 : 0);
    const dmgDie = boss ? "2d6" : (c >= 10 ? "1d10" : "1d8");
    const fort = Math.round(c * 0.55) + (boss ? 3 : 2);
    const ref = Math.round(c * 0.45) + 1;
    const will = Math.round(c * 0.5) + (boss ? 3 : 1);
    const xp = Math.round(c * 300 * (boss ? 1.5 : 1));
    return { cr: c, boss, hp, ac, bab, atk, dmg: `${dmgDie}+${dmgBonus}`, fort, ref, will, xp };
  }

  function buildVttStatblocks(plan) {
    const title = plan?.moduleName || plan?.title || "Untitled Dungeon";
    const rooms = Array.isArray(plan?.rooms) ? plan.rooms : [];
    const roster = new Map();
    rooms.forEach((rm, idx) => {
      const rLabel = `${idx + 1}. ${cleanLabel(rm.name, plan?.theme)}`;
      (rm.encounters || []).forEach((en) => {
        const name = String(en.name || "Dungeon Foe").trim();
        const cr = Math.max(1, Number(en.cr || plan?.difficulty || 6));
        const role = String(en.role || (rm.isBoss ? "Raid Boss" : "Skirmisher")).trim();
        const isBoss = Boolean(rm.isBoss || /boss/i.test(role));
        const key = `${name.toLowerCase()}|${cr}|${isBoss ? "B" : "M"}`;
        if (!roster.has(key)) {
          roster.set(key, { name, cr, role, isBoss, totalCount: 0, rooms: [] });
        }
        const entry = roster.get(key);
        entry.totalCount += Math.max(1, Number(en.count || 1));
        if (!entry.rooms.includes(rLabel)) entry.rooms.push(rLabel);
      });
    });

    if (!roster.size) {
      return `# ${title} — VTT / Discord Statblocks\n\nNo hostile encounters in this dungeon plan.`;
    }

    const lines = [
      `# ${title} — D&D 3.5 / NWN2:EE Encounter Statblocks`,
      `_Seed #${plan?.seed ?? "custom"} · Target Level ${plan?.difficulty || 8} · ${roster.size} unique creature profiles_`,
      ``,
    ];
    for (const entry of roster.values()) {
      const st = deriveDnd35Stats(entry.cr, entry.role, entry.isBoss);
      lines.push(`### ${entry.isBoss ? "💀 [BOSS] " : "⚔ "}${entry.name} (CR ${st.cr} · ${entry.role})`);
      lines.push("```");
      lines.push(`HP: ${st.hp}   AC: ${st.ac}   BAB: +${st.bab}   XP: ${st.xp}`);
      lines.push(`Attack: +${st.atk} melee (${st.dmg})   Saves: Fort +${st.fort} / Ref +${st.ref} / Will +${st.will}`);
      lines.push(`Count: ${entry.totalCount} total   Locations: ${entry.rooms.join(", ")}`);
      if (st.boss) {
        lines.push(`Boss Trait: Command Aura (+2 morale to allies within 30 ft) · Cleaving Strike`);
      }
      lines.push("```", ``);
    }
    return lines.join("\n");
  }

  function formatCreatureVtt(c) {
    if (!c || typeof c !== "object") return "No creature selected.";
    const fullName = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.name || "Unnamed Creature";
    const cr = Number(c.challengeRating ?? c.cr ?? 1);
    const hp = Number(c.maxHp ?? c.hp ?? 10);
    const natAc = Number(c.naturalAc ?? 0);
    const ab = c.abilities || {};
    const str = Number(ab.str ?? 10), dex = Number(ab.dex ?? 10), con = Number(ab.con ?? 10);
    const intl = Number(ab.int ?? 10), wis = Number(ab.wis ?? 10), cha = Number(ab.cha ?? 10);
    const mod = (v) => {
      const m = Math.floor((v - 10) / 2);
      return m >= 0 ? `+${m}` : `${m}`;
    };
    const ac = 10 + natAc + Math.floor((dex - 10) / 2);
    const bab = Number(c.bab ?? Math.max(1, Math.round(cr * 0.85)));
    const fort = Number(c.fort ?? Math.floor((con - 10) / 2));
    const ref = Number(c.ref ?? Math.floor((dex - 10) / 2));
    const will = Number(c.will ?? Math.floor((wis - 10) / 2));
    const xp = Math.max(50, Math.round(cr * 300));
    const gold = Number(c.gold ?? 0);
    const lines = [
      `### ⚔ ${fullName} (CR ${cr})`,
      "```",
      `HP: ${hp}   AC: ${ac} (Natural +${natAc})   BAB: +${bab}   XP: ${xp}${gold > 0 ? `   Loot: ${gold} gp` : ""}`,
      `Saves: Fort ${fort >= 0 ? "+" : ""}${fort} / Ref ${ref >= 0 ? "+" : ""}${ref} / Will ${will >= 0 ? "+" : ""}${will}`,
      `STR ${str} (${mod(str)}) | DEX ${dex} (${mod(dex)}) | CON ${con} (${mod(con)}) | INT ${intl} (${mod(intl)}) | WIS ${wis} (${mod(wis)}) | CHA ${cha} (${mod(cha)})`,
    ];
    if (c.resref) lines.push(`NWN2 ResRef: ${c.resref}   Tag: ${c.tag || c.resref}`);
    if (c.description) lines.push(`Notes: ${String(c.description).trim().slice(0, 220)}`);
    lines.push("```");
    return lines.join("\n");
  }

  let _activeSheetPlan = null;

  function open(plan) {
    const targetPlan = plan || (typeof procState !== "undefined" ? procState.plan : null);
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
    bodyEl.innerHTML = buildInnerHtml(targetPlan);
    modal.classList.remove("hidden");
    document.getElementById("dmSheetCopyMdBtn")?.focus();
  }

  function close() {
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

  function bindDom() {
    if (typeof document === "undefined") return;
    document.getElementById("pfSessionSheetBtn")?.addEventListener("click", () => open());
    document.getElementById("dmSessionSheetBtn")?.addEventListener("click", () => open());
    document.getElementById("dmSheetCloseBtn")?.addEventListener("click", close);
    document.getElementById("dmSessionSheetModal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "dmSessionSheetModal") close();
    });
    document.addEventListener("keydown", (e) => {
      const modal = document.getElementById("dmSessionSheetModal");
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) close();
    });

    document.getElementById("dmSheetCopyMdBtn")?.addEventListener("click", async () => {
      if (!_activeSheetPlan) return;
      const md = buildMarkdown(_activeSheetPlan);
      try {
        await navigator.clipboard.writeText(md);
        if (typeof showToast === "function") showToast("DM Session Sheet copied as Markdown!", "success");
      } catch (_) {
        triggerDownload("dm_session_sheet.md", md, "text/markdown;charset=utf-8");
        if (typeof showToast === "function") showToast("Downloaded dm_session_sheet.md", "info");
      }
    });

    document.getElementById("dmSheetCopyVttBtn")?.addEventListener("click", async () => {
      if (!_activeSheetPlan) return;
      const vtt = buildVttStatblocks(_activeSheetPlan);
      try {
        await navigator.clipboard.writeText(vtt);
        if (typeof showToast === "function") showToast("Copied D&D 3.5 / VTT statblocks for Discord & Foundry!", "success");
      } catch (_) {
        const slug = String(_activeSheetPlan.moduleName || "dungeon").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "dungeon";
        triggerDownload(`${slug}_vtt_statblocks.txt`, vtt, "text/plain;charset=utf-8");
        if (typeof showToast === "function") showToast(`Saved ${slug}_vtt_statblocks.txt`, "info");
      }
    });

    document.getElementById("dmSheetDownloadMdBtn")?.addEventListener("click", () => {
      if (!_activeSheetPlan) return;
      const slug = String(_activeSheetPlan.moduleName || "dungeon").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "dungeon";
      triggerDownload(`${slug}_session_sheet.md`, buildMarkdown(_activeSheetPlan), "text/markdown;charset=utf-8");
      if (typeof showToast === "function") showToast(`Saved ${slug}_session_sheet.md`, "success");
    });

    document.getElementById("dmSheetDownloadHtmlBtn")?.addEventListener("click", () => {
      if (!_activeSheetPlan) return;
      const slug = String(_activeSheetPlan.moduleName || "dungeon").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "dungeon";
      triggerDownload(`${slug}_session_sheet.html`, buildPrintableHtml(_activeSheetPlan), "text/html;charset=utf-8");
      if (typeof showToast === "function") showToast(`Saved printable ${slug}_session_sheet.html`, "success");
    });

    document.getElementById("dmSheetDownloadZipBtn")?.addEventListener("click", async () => {
      if (!_activeSheetPlan) return;
      await downloadCampaignPacket(_activeSheetPlan);
    });
  }

  async function downloadCampaignPacket(plan) {
    const target = plan || _activeSheetPlan || (typeof procState !== "undefined" ? procState.plan : null);
    if (!target || !Array.isArray(target.rooms) || !target.rooms.length) {
      if (typeof showToast === "function") showToast("Roll or load a dungeon first to build a Campaign Packet.", "warn");
      return false;
    }
    let mapPngDataUrl = "";
    try {
      const canvas = document.getElementById("procMapCanvas");
      if (canvas && canvas.width > 0 && canvas.height > 0) {
        mapPngDataUrl = canvas.toDataURL("image/png");
      }
    } catch (_) { /* ignore tainted canvas */ }

    try {
      const resp = await fetch("/api/procedural/campaign-packet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: target,
          sessionMd: buildMarkdown(target),
          sessionHtml: buildPrintableHtml(target),
          vttStatblocks: buildVttStatblocks(target),
          mapPngDataUrl,
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const slug = String(target.moduleName || "dungeon").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "dungeon";
      const fname = `${slug}_campaign_packet.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      if (typeof showToast === "function") showToast(`Saved shareable ${fname}!`, "success");
      return true;
    } catch (err) {
      if (typeof showToast === "function") showToast(`Campaign Packet failed: ${err.message}`, true);
      return false;
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("DOMContentLoaded", bindDom);
  }

  return {
    open,
    close,
    summarizePlan,
    buildMarkdown,
    buildPrintableHtml,
    buildVttStatblocks,
    formatCreatureVtt,
    deriveDnd35Stats,
    downloadCampaignPacket,
    _triggerDownload: triggerDownload,
    _getActivePlan: () => _activeSheetPlan,
  };
});
