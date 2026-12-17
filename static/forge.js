/* Quick build and inspection use the same project, undo stack and export path as the story wizard. */
const dungeonThemes = [
  ["The Bells of Hollowmere", "Undead Choir", "The bells toll below a ruined abbey. Recover the sacred seal before the choir finishes its final verse."],
  ["Crypt of the Sunless King", "Undead Court", "Rescue the keeper of the royal tombs. The dead king wants his crown returned before dawn."],
  ["The Cinder Covenant", "Elemental Cult", "Steal the obsidian ledger from the cult before they open the furnace gates."],
  ["Dwarven Hold of Greywatch", "Ironfang Raiders", "Free the last smith of Greywatch and reclaim the fortress from the raiders."],
  ["The Broken Stair", "Cave Wardens", "Follow the vanished expedition through the underground halls and recover its stolen relic."],
];

function restoreDungeonSettings(plan) {
  const settings = {wizMapMode: plan.contiguousMap === false ? "instanced" : "contiguous",
    wizTopology: plan.routeChoice ?? plan.topology ?? "auto", wizShell: plan.shellChoice ?? "auto", wizNpcCount: plan.requestedHostiles,
    wizCurve: plan.escalationCurve, wizCombatDensity: plan.combatDensity};
  for (const [id,value] of Object.entries(settings)) {
    if (value != null) pEl(id).value = String(value);
  }
  for (const [id,value] of Object.entries({wizSupplyChest:plan.stockSupplyChest,
    wizIncludeTraps:plan.includeTraps, wizAreaTriggers:plan.areaTriggerDialogues})) {
    if (value != null) pEl(id).checked = value;
  }
  updateFloorControl();
}

function updateFloorControl() {
  const show = pEl("wizWorldKind").value === "dungeon" && pEl("wizMapMode").value === "contiguous";
  for (const id of ["wizShell","wizShellLabel"]) pEl(id).hidden = !show;
}

function countEnemies(rooms) {
  return rooms.reduce((sum,r) => sum + (r.encounters || []).reduce((n,e) =>
    n + ([1,7].includes(Number(e.faction ?? 1)) ? Number(e.count ?? 1) : 0),0),0);
}

function renderAtlasSummary(plan) {
  const rooms = plan.rooms || [];
  const fp = plan.realFloorplan;
  const foes = countEnemies(rooms);
  const loot = rooms.reduce((sum,r) => sum + (r.loot?.length || 0),0);
  const key = [plan.moduleName,plan.topology,fp?.shellLabel,plan.seed,rooms.length,foes,loot,plan.layoutWarning,procState.viewMode].join("|");
  const strip = pEl("atlasStats");
  if (strip.dataset.key === key) return;
  strip.dataset.key = key;
  pEl("atlasName").textContent = plan.moduleName || "Untitled adventure";
  pEl("atlasType").textContent = fp?.shellLabel || (plan.topology || "Custom map").replaceAll("_"," ");
  pEl("atlasNote").textContent = plan.layoutWarning || (fp
    ? (procState.viewMode === "grid" ? "NWN2 floor plan · Markers show encounter zones. The green ring marks the entrance buffer." :
      "Story order only. The original NWN2 floor determines which passages are open.")
    : "Linked areas · Each chamber exports as an area. Use Route to edit connections.");
  strip.replaceChildren();
  for (const [value,label] of [[rooms.length,"Chambers"],[foes,"Foes"],[loot,"Relics"],[plan.seed ?? "Auto","Seed"]]) {
    const cell = document.createElement("span");
    const count = document.createElement("strong");
    count.textContent = value;
    cell.append(count,label);
    strip.append(cell);
  }
  pEl("proceduralStudioStage").classList.toggle("fixed-floor", Boolean(fp));
  pEl("rerollMap").hidden = !plan.gearReadiness;
  pEl("procRerollMapBtn").hidden = Boolean(plan.gearReadiness);
}

function floorCard(canvas, floor) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  if (!floor) {
    const nodes = [[12,50],[47,24],[47,76],[82,24],[82,76],[116,50],[150,50]];
    ctx.strokeStyle = "#d1aa67";
    ctx.lineWidth = 2;
    for (const [a,b] of [[0,1],[0,2],[1,3],[2,4],[3,5],[4,5],[5,6]]) {
      ctx.beginPath(); ctx.moveTo(...nodes[a]); ctx.lineTo(...nodes[b]); ctx.stroke();
    }
    nodes.forEach(([x,y],i) => {
      ctx.fillStyle = i === 0 ? "#58d7bf" : i === 6 ? "#f58063" : "#263f4b";
      ctx.fillRect(x-6,y-6,12,12); ctx.strokeRect(x-6,y-6,12,12);
    });
    return;
  }
  const m = getRealFloorplanMetrics(w,h,floor);
  ctx.fillStyle = "#b6c3b7";
  for (const [x,y] of floor.floorTiles) {
    ctx.fillRect(m.ox+x*m.scale,m.oy+(m.fh-y-1)*m.scale,m.scale-.65,m.scale-.65);
  }
  const entry = worldToFloorplanPx(...floor.entrySpot,m);
  ctx.fillStyle = "#6cffe1"; ctx.strokeStyle = "#092220"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(entry.x,entry.y,4,0,Math.PI*2);ctx.fill();ctx.stroke();
}

async function loadFloorCards() {
  const cards = [...document.querySelectorAll(".floor-choices label")];
  floorCard(cards[4].querySelector("canvas"));
  try {
    const {floors} = await apiGet("/api/procedural/floors");
    floors.forEach((floor,i) => {
      const card = cards[i];
      if (floor) floorCard(card.querySelector("canvas"),floor);
      else {
        card.querySelector("input").disabled = true;
        card.querySelector("small").textContent = "Unavailable";
      }
    });
    if (pEl("quickForm").querySelector("input:checked:disabled")) {
      document.querySelector(".floor-choices input:enabled").checked = true;
    }
    updateQuickHint();
  } catch {
    pEl("quickHint").textContent = "Floor previews unavailable. Linked areas can still be planned.";
  }
}

function updateQuickHint() {
  const linked = pEl("quickForm").elements.floor.value === "linked";
  pEl("quickRouteLabel").hidden = !linked;
  const n = Number(pEl("quickRooms").value);
  const crowd = Number(pEl("quickFoes").value) > 8 * Math.max(1,n-3) + 1;
  pEl("quickHint").textContent = crowd ? "Dense encounters. Check creature clearance in the Toolset before play." :
    linked ? "Each room has its own area. Six or more chambers give branching routes room to spread out." :
    "One seamless area. The marker shows the entrance. Leave the seed blank for a fresh roll.";
}

function rebuildFromMap(fresh) {
  const options = procState.plan?.quickBuild;
  if (!options) {
    if (fresh) pEl("procSeed").value = "";
    pEl("wizGenerateBtn").click();
    return;
  }
  window.forgeAdventure({...options, targetLevel:Number(pEl("wizTargetLvl").value),
    roomCount:Number(pEl("wizScope").value), enemyCount:Number(pEl("wizNpcCount").value),
    seed:fresh ? null : pEl("procSeed").value.trim() || null});
}

async function quickDungeon(floor, defaults=false) {
  if (!procState.loaded) await initProceduralStudio();
  if (!procState.loaded || pEl("wizGenerateBtn").disabled) return;
  const linked = floor === "linked";
  const [theme,faction,storyHooks] = dungeonThemes[linked ? 4 : Number(floor)];
  switchForgeModule("procedural-studio");
  pEl("procViewGridBtn").click();
  document.querySelector('[data-grid-tool="select"]').click();
  pEl("procZoomResetBtn").click();
  await window.forgeAdventure({
    theme, faction, storyHooks, worldKind:"dungeon", shell: linked ? "auto" : floor,
    targetLevel:defaults ? 8 : Number(pEl("quickLevel").value),
    roomCount:defaults ? 8 : Number(pEl("quickRooms").value),
    enemyCount:defaults ? 20 : Number(pEl("quickFoes").value),
    contiguousMap:!linked, topology:linked ? pEl("quickRoute").value : "auto",
    seed:defaults ? null : pEl("quickSeed").value.trim() || null,
    quickBuild:true,
  });
}

window.addEventListener("DOMContentLoaded", () => {
  pEl("quickRoute").innerHTML = pEl("wizTopology").innerHTML;
  pEl("quickForm").addEventListener("input",updateQuickHint);
  pEl("quickForm").addEventListener("submit",e => {
    e.preventDefault();
    quickDungeon(e.currentTarget.elements.floor.value);
  });
  pEl("rollDungeon").addEventListener("click",async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try { await quickDungeon(String(Math.floor(Math.random()*4)),true); }
    finally { btn.disabled = false; }
  });
  pEl("rerollMap").addEventListener("click", () => rebuildFromMap(true));
  for (const id of ["wizWorldKind","wizMapMode"]) pEl(id).addEventListener("change",updateFloorControl);
  const observer = new ResizeObserver(() => {
    if (pEl("procMapCanvas").clientHeight) drawProcMap();
  });
  observer.observe(pEl("procMapCanvas").parentElement);
  loadFloorCards();
});
