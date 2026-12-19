// Only room IDs and decisions persist. Derive the clock and outcome after every edit.
const SessionBook = (() => {
  const actions = new Set(["pass", "search", "strike", "bargain"]);
  function inspect(plan) {
    const rooms = plan.rooms;
    const last = rooms.at(-1);
    const marks = new Map();
    const notes = new Map();
    const saved = plan.session || {};
    for (const room of rooms) {
      const mark = saved.actions?.[room.id];
      if (actions.has(mark) && (last === room) === ["strike","bargain"].includes(mark)) marks.set(room.id,mark);
      const note = saved.notes?.[room.id];
      if (typeof note === "string" && note) notes.set(room.id,note);
    }
    const clues = [...marks.values()].filter(x=>x === "search").length;
    const needed = rooms.length < 5 ? 1 : 2;
    const alarm = clues >= 3 ? "Ambush" : clues >= 2 ? "Alert" : clues ? "Suspicious" : "Unaware";
    if (marks.get(last.id) === "bargain" && clues < needed) marks.delete(last.id);
    const leads = rooms.filter(r=>r.scene?.proof);
    const recovered = leads.filter(r=>marks.get(r.id)==="search");
    const reunion = leads.length===2 && recovered.length===2 && plan.sessionGuide?.reunion;
    return {marks,notes,clues,needed,alarm,last,ending:marks.get(last.id),leads,recovered,reunion};
  }

  function choose(plan, room, choice) {
    const {marks,ending,clues,needed,last} = inspect(plan);
    const final = room === last;
    if (!plan.rooms.includes(room) || (ending && !final)) return false;
    if (choice === "undo") marks.delete(room.id);
    else {
      if (!actions.has(choice) || marks.has(room.id)) return false;
      if (final !== ["strike","bargain"].includes(choice)) return false;
      if (choice === "bargain" && clues < needed) return false;
      marks.set(room.id,choice);
    }
    plan.session = {...plan.session, actions:Object.fromEntries(marks), current:room.id};
    return true;
  }

  function exits(plan, room) {
    if (plan.realFloorplan) {
      const i = plan.rooms.indexOf(room);
      return [i-1,i+1].filter(n=>plan.rooms[n]).map(n=>({room:plan.rooms[n],type:"scene"}));
    }
    const result = [];
    for (const edge of plan.edges || []) {
      const next = edge.from === room.id ? edge.to : edge.to === room.id ? edge.from : null;
      const target = plan.rooms.find(r=>r.id === next);
      if (target) result.push({room:target,type:edge.type});
    }
    return result;
  }

  // Never fall back to room descriptions, notes, NPCs or other private project data here.
  const handout = room => typeof room.scene?.readAloud === "string" ? room.scene.readAloud :
    "The passage opens before you. What do you do?";
  return {inspect,choose,exits,handout};
})();
if (typeof module !== "undefined") module.exports = SessionBook;

if (typeof window !== "undefined") window.addEventListener("DOMContentLoaded", () => {
  const el = (tag, cls, text) => {
    const item = document.createElement(tag);
    if (cls) item.className = cls;
    if (text != null) item.textContent = text;
    return item;
  };
  const button = (text, fn, cls="") => {
    const b = el("button",cls,text);
    b.type = "button";
    b.addEventListener("click",fn);
    return b;
  };
  const label = text=>el("div","sb-label",text);
  const sound = cue=>window.ForgeAudio?.playSfx?.(cue);
  const book = el("dialog","sb-book");
  book.setAttribute("aria-label","Dungeon session");
  const screen = el("dialog","sb-book sb-screen");
  screen.setAttribute("aria-label","Player scene");
  document.body.append(book,screen);
  for (const dialog of [book,screen]) {
    dialog.addEventListener("keydown",e=>e.stopPropagation());
    dialog.addEventListener("cancel",e=>{
      e.preventDefault();
      if (dialog === screen) coverScreen();
      else dialog.close();
    });
  }

  const title = el("h2");
  const status = el("span","sb-status");
  status.setAttribute("role","status");
  const header = el("header","sb-head");
  const sidebar = el("nav","sb-rooms");
  sidebar.setAttribute("aria-label","All chambers");
  const main = el("div","sb-page");
  const aside = el("aside","sb-rail");
  const body = el("div","sb-body");
  const save = button("Save project",async ()=>{
    save.disabled = true;
    const saving = plan, revision=changes.get(plan);
    try {
      const message = await window.saveForgeProject();
      if (message.startsWith("Saved ") && revision===changes.get(saving)) pending.delete(saving);
      if (plan === saving && revision===changes.get(saving)) status.textContent = message;
    }
    catch (err) {status.textContent = "Could not save. " + err.message;}
    finally {save.disabled = false;}
  });
  let chartOpen=false;
  const view = button("Chart",()=>{
    chartOpen=!chartOpen;
    paint();
    main.scrollTop=0;
    sound("parchment");
  });
  const audio = button("Mute",()=>{
    const api = window.ForgeAudio;
    api.setPref("muted",!api.prefs.muted);
    syncMute();
  });
  function syncMute() {
    const off=!!window.ForgeAudio?.prefs?.muted;
    audio.textContent=off ? "Unmute" : "Mute";
    audio.setAttribute("aria-pressed",String(off));
  }
  audio.hidden=!window.ForgeAudio;
  function coverScreen() {
    const mask=el("div","sb-card sb-break");
    mask.append(label("Intermission"),el("h2","","The table is paused"),
      el("p","","Stop sharing before returning to the DM screen."),
      button("Resume player view",()=>playerScene(false),"sb-primary"),
      button("Return to DM",()=>screen.close()));
    screen.replaceChildren(mask);
    mask.querySelector("button").focus();
  }
  function playerScene(map,readingIndex) {
    const here=Expedition.party(plan);
    const card=el("div","sb-card");
    let displayed=here;
    if (map) {
      const data=Expedition.chart(plan,true);
      const pane=el("div","exp-surface");
      const visits=Expedition.trail(plan);
      const index=readingIndex ?? visits.indexOf(here.id);
      displayed=plan.rooms.find(r=>r.id===visits[index]) || here;
      const reading=el("div","exp-reading");
      const badge=label((displayed===here ? "Party here" : "Earlier scene")+" · "+(index+1)+" of "+visits.length);
      const previous=button("Previous",()=>playerScene(true,index-1));
      const next=button("Next",()=>playerScene(true,index+1));
      previous.disabled=index===0;
      next.disabled=index===visits.length-1;
      reading.append(badge,el("blockquote","",SessionBook.handout(displayed)),previous,next);
      const spread=el("div","exp-spread");
      pane.append(Expedition.draw(data,i=>playerScene(true,i),true));
      spread.append(pane,reading);
      card.classList.add("exp-public");
      card.append(el("div","sb-art"),spread,
        el("p","",data.nodes.length+" explored · Gold marks the party · Select a number to revisit its reading"));
    } else {
      card.append(el("div","sb-art"),el("blockquote","",SessionBook.handout(here)));
    }
    const toggle=button(map?"Read scene":"Explored map",()=>playerScene(!map));
    const state=SessionBook.inspect(plan);
    const ending=state.ending==="strike" ? plan.sessionGuide?.cost :
      state.ending==="bargain" ? state.reunion || plan.sessionGuide?.earned : null;
    card.append(toggle);
    if (!map && here===state.last && ending) {
      const epilogue=button("Read ending",()=>{
        card.querySelector("blockquote").textContent=ending;
        epilogue.replaceWith(button("Back to scene",()=>playerScene(false)));
      });
      card.append(epilogue);
    }
    card.append(button("Cover screen",coverScreen));
    screen.dataset.plate=book.dataset.plate;
    screen.classList.toggle("sb-finale",displayed===plan.rooms.at(-1));
    screen.replaceChildren(card);
    if(!screen.open) screen.showModal();
    const focus=map && readingIndex!==undefined ? card.querySelectorAll(".exp-mark")[readingIndex] : toggle;
    focus?.focus({preventScroll:true});
  }
  const showPlayers = button("Player view",()=>playerScene(chartOpen),"sb-primary");
  header.append(title,status,audio,save,view,showPlayers,button("Back to map",()=>book.close()));
  body.append(sidebar,main,aside);
  book.append(header,body);
  let plan, room;
  const pending = new WeakSet();
  const changes = new WeakMap();

  function changed() {
    pending.add(plan);
    changes.set(plan,(changes.get(plan)||0)+1);
    status.textContent = "Unsaved session";
    window.syncSessionButton(plan);
  }
  function enter(target,travel=false) {
    room = target;
    if (travel) {
      Expedition.move(plan,room);
      changed();
      chartOpen=false;
    }
    paint();
    body.scrollTop = main.scrollTop = aside.scrollTop = 0;
    sound(travel ? "parchment" : "click");
  }
  function decide(value) {
    if (!SessionBook.choose(plan,room,value)) return;
    if (value!=="undo") Expedition.move(plan,room);
    changed();
    paint();
    const state=SessionBook.inspect(plan);
    if (value==="bargain" && state.reunion) sound("reunion");
    else if (value==="search" && state.clues===3) sound("alarm");
    else if (value==="search" && room.scene?.proof) sound("lead");
    else sound(["strike","bargain"].includes(value) ? "fanfare" : value === "search" ? "dice" : "click");
  }
  function paint() {
    const {marks,notes,clues,needed,alarm,last,ending,leads,recovered,reunion} = SessionBook.inspect(plan);
    const here=Expedition.party(plan);
    const preview=room!==here;
    view.textContent=chartOpen ? "Scene" : "Chart";
    view.setAttribute("aria-pressed",String(chartOpen));
    showPlayers.title="Show the party’s current location only";
    book.classList.toggle("sb-finale",room===last);
    const guide = plan.sessionGuide || {};
    const current = marks.get(room.id);
    const final = room === last;
    const n = plan.rooms.indexOf(room);
    const scene = room.scene || {};
    const fixed = Boolean(plan.realFloorplan);
    const number = i=>String(i+1).padStart(2,"0");
    const progress = el("progress");
    progress.max = plan.rooms.length;
    progress.value = marks.size;
    progress.setAttribute("aria-label","Resolved chambers");
    sidebar.replaceChildren(label(marks.size+" / "+plan.rooms.length+" resolved"),progress);
    for (const [i,r] of plan.rooms.entries()) {
      const resolved = marks.has(r.id);
      const b = button("",()=>enter(r),"sb-room");
      if (r===here) b.classList.add("sb-here");
      if (room === r) b.setAttribute("aria-current","step");
      const name = r.name?.replace(plan.theme+" - ","") || "Chamber";
      const info = el("span","",name);
      if (r===here) info.prepend(el("span","exp-badge","Party here"));
      if (r.scene?.proof && !resolved) info.append(el("span","exp-diamond"," ◆"));
      const foes = countEnemies([r]);
      info.append(el("small","",resolved ? marks.get(r.id)==="search" ? "Clue recovered" : "Resolved" :
        (r===last ? "Finale" : r.isMiniBoss ? "Wing leader" : foes ? "Encounter" : "Exploration")+
        (foes ? " · "+foes+(foes === 1 ? " foe" : " foes") : "")));
      b.append(el("span",resolved ? "sb-seal sb-done" : "sb-seal",resolved ? "✓" : number(i)),info);
      sidebar.append(b);
    }
    const art = el("div","sb-art");
    const heading = el("h3","",room.name?.replace(plan.theme+" - ","") || "Chamber");
    heading.tabIndex = -1;
    art.append(label((fixed ? "Scene " : "Chamber ")+number(n)+"  /  "+number(plan.rooms.length-1)),heading);
    const previewBar=el("div","sb-preview");
    if (preview) {
      previewBar.append(el("span","","DM preview · Players are in "+number(plan.rooms.indexOf(here))),
        button("Move party here",()=>enter(room,true),"sb-primary"),
        button("Find party",()=>enter(here)));
    }
    const copy = el("div","sb-copy");
    copy.append(label("Read aloud"),el("blockquote","",SessionBook.handout(room)));
    const edit = button("Edit reading",()=>{
      const field = el("textarea");
      field.setAttribute("aria-label","Text visible to players");
      field.value = SessionBook.handout(room);
      field.rows = 4;
      const apply = button("Use reading",()=>{
        if (!field.value.trim()) return field.focus();
        room.scene = {...room.scene,readAloud:field.value.trim()};
        changed();
        paint();
      });
      const editor = el("div","sb-editor");
      editor.append(field,apply,button("Cancel",paint));
      edit.replaceWith(editor);
      field.focus();
    },"sb-edit");
    copy.firstElementChild.append(edit);
    const direction = el("p","sb-direction",scene.direction || "Ask which detail catches the party’s eye first.");
    copy.append(direction);
    const choices = el("div","sb-choices");
    const offer = (key,name,effect,disabled=false)=>{
      const b = button(name,()=>decide(key));
      b.disabled = disabled;
      b.append(el("small","",effect));
      choices.append(b);
    };
    if (current) {
      const results = {
        pass:"Moved quietly. The watch heard nothing.",
        search:scene.discovery || "The party has proof of the guard rotation.",
        strike:guide.cost || "The opposition fights. Apply the watch response before rolling initiative.",
        bargain:reunion || guide.earned || "Present the evidence and offer safe passage for surrender."
      };
      copy.append(label(current==="search" ? scene.proof || "Clue recovered" : final ? (current==="bargain" && reunion ? "Full story" : "Resolution") : "Resolved"),
        el("p","sb-result",results[current]));
      if (!ending || final) choices.append(button(final ? "Reopen finale" : "Undo decision",()=>decide("undo")));
    } else if (preview) {
      choices.append(button("Move party here to resolve this scene",()=>enter(room,true)));
    } else if (ending) {
      choices.append(button("Review the ending",()=>enter(last)));
    } else if (final) {
      copy.append(label("Resolve the confrontation"));
      offer("strike",guide.hard || "Stand and fight","Face the watch at its current alert level.");
      offer("bargain",reunion ? "Reveal the full story" : "Use the evidence",clues < needed ? "Requires "+needed+" clues. Return to earlier rooms." :
        reunion || guide.earned || "Offer terms and avoid a fight.",clues < needed);
    } else {
      copy.append(label("After the encounter"));
      offer("pass","Move quietly","Resolve without raising the alarm.");
      offer("search","Investigate",scene.proof ? "Follow a key lead. Raise the alarm by one." : "Gain a clue. The watch grows more alert.");
    }
    copy.append(choices);
    const paths = el("div","sb-paths");
    for (const exit of SessionBook.exits(plan,room)) {
      const i = plan.rooms.indexOf(exit.room);
      const prefix = exit.type === "secret" ? "Secret · " : exit.type === "stairs" ? "Stairs · " : "";
      paths.append(button(prefix+number(i)+"  "+(exit.room.name || "Chamber").replace(plan.theme+" - ",""),()=>enter(exit.room,!preview)));
    }
    if (paths.childElementCount) copy.append(label(fixed ? "Story order · check passages on the map" : preview ? "Preview connections" : "Travel to a connected chamber"),paths);
    main.replaceChildren();
    if (preview) main.append(previewBar);
    if (chartOpen) {
      const sheet = el("section","exp-sheet");
      const route = fixed ? plan.realFloorplan.shellLabel || "Installed floor" : (plan.topology || "Linked areas").replaceAll("_"," ");
      sheet.append(label(route+" · "+(plan.partySize===1 ? "Solo" : (plan.partySize || 4)+" adventurers")));
      const head = el("h3","","Expedition chart");
      head.tabIndex=-1;
      sheet.append(head);
      const surface=el("div","exp-surface");
      surface.append(Expedition.draw(Expedition.chart(plan,false,room.id),i=>enter(plan.rooms[i])));
      const legend=el("div","exp-key");
      for (const [cls,text] of [["gold","Party"],["green","Resolved"],["lead","Key lead"],["last","Finale"]]) {
        if (cls!=="lead" || leads.length) legend.append(el("span",cls,text));
      }
      if (!fixed) legend.append(el("span","secret","Secret"));
      const pick=el("div","exp-pick");
      pick.append(el("b","",number(n)+"   "+heading.textContent),button("Read scene",()=>{chartOpen=false;paint();}));
      if (!preview) pick.append(el("small","",fixed ? "Zones show real floor positions, not walkable connections." :
        "Select a chamber to scout it privately. Searching either end reveals a secret link once both rooms are visited."));
      sheet.append(surface,legend,pick);
      if (paths.childElementCount) sheet.append(paths);
      const found=plan.rooms.filter(r=>marks.get(r.id)==="search");
      if (found.length) {
        sheet.append(label("Clue ledger · "+found.length));
        for (const r of found) {
          const detail=el("details","exp-clue");
          detail.append(el("summary","",r.scene?.proof || r.name),el("p","",r.scene?.discovery || "A clue was recovered here."));
          sheet.append(detail);
        }
      }
      main.append(sheet);
    } else main.append(art,copy);

    const threat = el("div","sb-clock");
    const pips = el("div","sb-pips");
    for (let i=0;i<3;i++) pips.append(el("i",i<clues ? "lit" : ""));
    const effects = [
      "The watch is asleep. Let a scout choose the opening position.",
      "A sentry listens. Give a quiet approach one chance to pass.",
      "The watch takes cover. Evidence can now prevent a fight.",
      "The watch sets an ambush. Telegraph it before the party enters."
    ];
    threat.append(label(ending ? "Session · Resolved" : "Watch · "+alarm),pips,
      el("p","",ending ? "Reopen the finale to change a decision." : effects[Math.min(3,clues)]),
      el("strong","",clues+(clues===1?" clue  ·  ":" clues  ·  ")+(ending ? "Final alarm · "+alarm : clues>=needed ? "Parley available" : needed+" needed for parley")));
    aside.replaceChildren(threat);
    if (leads.length) {
      aside.append(label("Key leads · "+recovered.length+" / "+leads.length));
      for (const lead of leads) {
        const done=recovered.includes(lead);
        aside.append(button((done ? "✓  " : "◇  ")+lead.scene.proof,()=>enter(lead),done?"sb-lead found":"sb-lead"));
      }
      aside.append(el("small","",ending ? "Open the finale to read the outcome." : reunion ? "The full ending is available." : "Investigate both leads for the full ending."));
    }
    if (plan.storyHooks) aside.append(label("Objective"),el("p","",plan.storyHooks));
    const foes = (room.encounters || []).filter(e=>[1,7].includes(Number(e.faction ?? 1)));
    if (foes.length) {
      const size=plan.partySize || 4;
      const enemies=countEnemies([room]);
      aside.append(label("Opposition · "+enemies+" vs "+size));
      if (enemies>size*2) aside.append(el("small","","Outnumbered. Consider holding half the group back until the second round."));
      for (const e of foes) aside.append(el("p","sb-foe",(e.count || 1)+" × "+e.name+(e.cr ? " · CR "+e.cr : "")));
    }
    for (const [key,items] of [["Hazards",room.traps],["Treasure",room.loot]]) {
      if (items?.length) aside.append(label(key),el("p","",items.map(v=>v.name || v).join(", ")));
    }
    for (const npc of room.npcs?.length ? room.npcs : room.npc ? [room.npc] : []) {
      if (npc.dialogue?.greeting) aside.append(label(npc.name),el("p","",npc.dialogue.greeting));
    }
    const note = el("textarea");
    note.id = "sb-note";
    note.rows = 3;
    note.placeholder = "Promises, injuries, loose ends…";
    note.value = notes.get(room.id) || "";
    note.addEventListener("input",()=>{
      if (note.value) notes.set(room.id,note.value);
      else notes.delete(room.id);
      plan.session = {...plan.session,notes:Object.fromEntries(notes)};
      changed();
    });
    const noteLabel = el("label","sb-label","Private notes");
    noteLabel.htmlFor = note.id;
    aside.append(noteLabel,note,el("small","","Use Save project to keep this session. Apply watch effects as DM rulings in play."));
    main.querySelector("h3")?.focus({preventScroll:true});
    sidebar.querySelector("[aria-current]")?.scrollIntoView({block:"nearest",inline:"nearest"});
  }

  function open() {
    plan = procState.plan;
    if (!canRun(plan) || book.open) return;
    room = Expedition.party(plan);
    chartOpen=false;
    syncMute();
    title.textContent = plan.theme || plan.moduleName || "Dungeon session";
    status.textContent = pending.has(plan) ? "Unsaved session" : "DM session";
    book.dataset.plate = plan.sessionGuide?.plate ?? 3;
    book.showModal();
    paint();
  }
  book.addEventListener("close",()=>{
    if (plan !== procState.plan) return;
    procState.selectedRoomId = Expedition.party(plan).id;
    syncPlanJsonView();
    drawProcMap();
    renderSelectedRoomInspector();
  });
  const canRun = p=>p?.rooms?.length >= 2 && (p.worldKind || p.mode) === "dungeon";
  const start = pEl("quickSession");
  const run = pEl("runSession");
  window.syncSessionButton = p=>{
    run.hidden = !canRun(p);
    run.textContent = p.session && canRun(p) ? "Resume session · "+SessionBook.inspect(p).marks.size+"/"+p.rooms.length : "Run session";
    start.textContent = canRun(p) ? run.textContent : "Run a one-shot";
    start.hidden = !!p.rooms?.length && !canRun(p);
  };
  run.addEventListener("click",open);
  start.addEventListener("click",async ()=>{
    start.disabled = true;
    try {
      if (!procState.plan?.rooms?.length) await quickDungeon("linked",true);
      if (canRun(procState.plan)) open();
    } finally { start.disabled = false; }
  });
  if (procState.plan) window.syncSessionButton(procState.plan);
});
