const test = require("node:test");
const assert = require("node:assert/strict");

const sheet = require("../static/session_sheet.js");
const rebalancer = require("../static/rebalancer.js");

const samplePlan = {
  moduleName: "Vault of <Ash> & Bone",
  seed: 424242,
  difficulty: 8,
  topology: "branching",
  storyHooks: "Recover the Ashen Seal before <script>alert(1)</script> breaks.",
  factions: { good: "Neverwinter Guard", guild: "Free Blades", evil: "Ashen Cult" },
  rooms: [
    { id: "r1", name: "Entrance Hall", description: "Cold torches flicker.", encounters: [], loot: [], traps: [] },
    {
      id: "r2",
      name: "Guard Barracks",
      description: "Rusted spears line the wall.",
      encounters: [{ name: "Ashen Zealot", count: 4, cr: 7, role: "Skirmisher" }],
      loot: [{ name: "Sunblade +2", rarity: "Rare" }],
      traps: [{ name: "Flame Glyph", dc: 18 }],
    },
    {
      id: "r3",
      name: "Sanctum of the Maw",
      isBoss: true,
      description: "An obsidian altar pulses.",
      encounters: [{ name: "High Auditor Vex", count: 1, cr: 11, role: "Raid Boss" }],
      loot: [{ name: "Ledger of Souls", rarity: "Artifact" }],
      traps: [],
    },
  ],
  edges: [
    { from: "r1", to: "r2", type: "door" },
    { from: "r2", to: "r3", type: "secret" },
  ],
};

test("Session Sheet builds Markdown and escapes XSS in Printable HTML", () => {
  const md = sheet.buildMarkdown(samplePlan);
  assert.match(md, /# Vault of <Ash> & Bone — DM Session Briefing/);
  assert.match(md, /3 chambers · 5 hostiles \(Peak CR 11\)/);
  assert.match(md, /3\. Sanctum of the Maw \[RAID BOSS\]/);
  assert.match(md, /Flame Glyph \(DC 18\)/);

  const html = sheet.buildPrintableHtml(samplePlan);
  assert.ok(!html.includes("<script>alert(1)</script>"), "Raw script tag must be escaped");
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("Vault of &lt;Ash&gt; &amp; Bone"));
});

test("Session Sheet handles empty/malformed plans safely", () => {
  const emptyMd = sheet.buildMarkdown({});
  assert.match(emptyMd, /0 chambers · 0 hostiles/);
  const emptyHtml = sheet.buildPrintableHtml(null);
  assert.match(emptyHtml, /No chambers found/);
});

test("Rebalancer scales CRs, counts, and gear accurately with clamping", () => {
  const planCopy = structuredClone(samplePlan);
  const stats = rebalancer.compute(planCopy, 15, 6, "heroic");
  assert.equal(stats.beforeFoes, 5);
  assert.equal(stats.afterFoes, 9); // 4 * (6/4) * 1.25 = 7.5 -> 8 + 1 boss = 9
  assert.equal(stats.afterBossCr, 19); // 15 + 3 + 1

  const applied = rebalancer.applyToPlan(planCopy, 15, 6, "heroic");
  assert.equal(applied.newLevel, 15);
  assert.equal(planCopy.difficulty, 15);
  assert.equal(planCopy.rooms[1].encounters[0].count, 8);
  assert.equal(planCopy.rooms[1].encounters[0].cr, 15); // 7 + (15-8) + 1
  assert.equal(planCopy.rooms[2].encounters[0].count, 1); // Boss always stays 1
  assert.equal(planCopy.rooms[2].encounters[0].cr, 19);
  assert.match(planCopy.recommendedGear, /\+3 Weapon & Armor/);

  // Extreme clamping: level 99, size 20, deadly
  const extreme = rebalancer.compute(planCopy, 99, 20, "deadly");
  assert.equal(extreme.newLevel, 30);
  assert.equal(extreme.partySize, 6);
  assert.equal(extreme.afterBossCr, 35);
});

test("Session Sheet generates deduplicated D&D 3.5 VTT / Discord statblocks", () => {
  const vtt = sheet.buildVttStatblocks(samplePlan);
  assert.match(vtt, /D&D 3\.5 \/ NWN2:EE Encounter Statblocks/);
  assert.match(vtt, /2 unique creature profiles/);
  assert.match(vtt, /Ashen Zealot \(CR 7/);
  assert.match(vtt, /\[BOSS\] High Auditor Vex \(CR 11/);
  assert.match(vtt, /Boss Trait: Command Aura/);

  const emptyVtt = sheet.buildVttStatblocks({ rooms: [] });
  assert.match(emptyVtt, /No hostile encounters/);
});

test("formatCreatureVtt formats exact custom .utc creature stats for Discord/VTT", () => {
  const txt = sheet.formatCreatureVtt({
    firstName: "Vaelor",
    lastName: "the Undying",
    challengeRating: 16,
    maxHp: 245,
    naturalAc: 9,
    bab: 14,
    fort: 12,
    ref: 8,
    will: 15,
    gold: 1200,
    resref: "boss_vaelor",
    abilities: { str: 18, dex: 14, con: 20, int: 22, wis: 16, cha: 20 },
  });
  assert.match(txt, /Vaelor the Undying \(CR 16\)/);
  assert.match(txt, /HP: 245\s+AC: 21 \(Natural \+9\)\s+BAB: \+14/);
  assert.match(txt, /STR 18 \(\+4\) \| DEX 14 \(\+2\)/);
  assert.match(txt, /NWN2 ResRef: boss_vaelor/);
});
