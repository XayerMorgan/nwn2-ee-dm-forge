// A player chart contains only geometry the party has seen. Never pass the DM's
// room objects to the player renderer, even as invisible SVG or tooltip content.
const Expedition = (() => {
  function party(plan) {
    const s = plan.session || {};
    // A 5.3 save did not distinguish a DM preview from a party move.
    const id = s.party ?? (s.actions?.[s.current] ? s.current : null);
    return plan.rooms.find(r=>r.id === id) || plan.rooms[0];
  }

  function trail(plan) {
    const ids = new Set(plan.rooms.map(r=>r.id));
    const s = plan.session || {};
    const visited = Array.isArray(s.visited) ? s.visited : Object.keys(s.actions || {});
    return [...new Set([plan.rooms[0].id,...visited,party(plan).id])].filter(id=>ids.has(id));
  }

  function move(plan,room) {
    if (!plan.rooms.includes(room)) return;
    const visited = [...new Set([...trail(plan),room.id])];
    plan.session = {...plan.session,party:room.id,current:room.id,visited};
  }

  function chart(plan,publicView,selected) {
    const seen = trail(plan);
    const here = party(plan);
    const fp = plan.realFloorplan;
    const points = new Map();
    const nodes = [], paths = [], tiles = [];
    const ids = new Map(plan.rooms.map((r,i)=>[r.id,i]));
    const revealed = publicView ? seen.map(id=>plan.rooms[ids.get(id)]) : plan.rooms;
    const hasGrid = revealed.every(r=>Number.isFinite(r.gridX) && Number.isFinite(r.gridY));
    const size = Number(fp?.tileSize) || 9;
    const events = plan.session?.actions || {};
    for (const [i,r] of revealed.entries()) {
      let x,y;
      if (fp && Array.isArray(r.worldPos)) {
        x=(r.worldPos[0]-(fp.originX || 0))/size;
        y=-(r.worldPos[1]-(fp.originY || 0))/size;
      } else if (hasGrid) {
        x=r.gridX; y=r.gridY;
      } else {
        x=Number(r.x); y=Number(r.y);
      }
      if (!Number.isFinite(x+y)) {x=i; y=0;}
      const point = {x,y,number:i+1,here:r===here,seen:seen.includes(r.id)};
      if (!publicView) {
        point.selected = r.id===selected;
        point.resolved = !!events[r.id];
        point.lead = !!r.scene?.proof;
        point.finale = r===plan.rooms.at(-1);
      }
      nodes.push(point);
      points.set(r.id,point);
    }
    if (fp) {
      // NWN2 floors are not encounter graphs. Show actual tiles only, with no
      // invented paths between zones or undiscovered wings in the public view.
      for (const [tx,ty] of fp.floorTiles || []) {
        const x=tx+.5,y=-ty-.5;
        if (!publicView || nodes.some(p=>Math.hypot(p.x-x,p.y-y)<1.6)) tiles.push({x,y});
      }
    } else {
      for (const edge of plan.edges || []) {
        const a=points.get(edge.from), b=points.get(edge.to);
        if (!a || !b) continue;
        const secret=edge.type==="secret";
        const discovered = !secret || [edge.from,edge.to].some(id=>events[id]==="search");
        if (publicView && !discovered) continue;
        paths.push({a,b,secret,discovered});
      }
    }
    return {nodes,paths,tiles,fixed:Boolean(fp)};
  }

  function draw(model, onSelect,reading=false) {
    const ns="http://www.w3.org/2000/svg";
    const node=(name,attrs={},text)=>{
      const n=document.createElementNS(ns,name);
      for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,String(v));
      if (text!=null) n.textContent=text;
      return n;
    };
    const {tiles,nodes,paths,fixed}=model;
    const all=[...tiles,...nodes];
    const x=all.map(p=>p.x),y=all.map(p=>p.y);
    const left=Math.min(...x),top=Math.min(...y);
    const dx=Math.max(...x)-left,dy=Math.max(...y)-top;
    const w=Math.max(720,fixed ? 720 : 103*dx+120), h=Math.max(370,fixed ? 490 : 96*dy+116);
    const width=Math.min(1600,w),height=Math.min(820,h);
    let sx=(width-142)/Math.max(1,dx), sy=(height-106)/Math.max(1,dy);
    if (fixed) sx=sy=Math.min(sx,sy);
    const X=p=>width/2+(p.x-left-dx/2)*sx,Y=p=>height/2+(p.y-top-dy/2)*sy;
    const svg=node("svg",{viewBox:"0 0 "+width+" "+height,role:onSelect?"group":"img",
      "aria-label":(fixed?"Floor plan":"Route map")+" · "+nodes.length+" markers"});
    svg.classList.add("exp-map");
    const radius=fixed ? 14 : 22;
    const line=(a,b,c)=>node("line",{x1:X(a),x2:X(b),y1:Y(a),y2:Y(b),class:c});
    // Fine navigation grid and a compass rose, drawn in map coordinates.
    const rose=node("g",{transform:"translate(36 40)",class:"exp-rose","aria-hidden":"true"});
    rose.append(node("circle",{r:15}),node("path",{d:"M0 -20 L5 0 L0 20 L-5 0 Z M-18 0 H18 M0 -18 V18"}),
      node("text",{y:-24},"N"));
    svg.append(rose);
    for (const t of tiles) {
      svg.append(node("rect",{x:X(t)-sx/2,y:Y(t)-sy/2,width:sx,height:sy,rx:2,class:"exp-tile"}));
    }
    for (const {a,b,secret,discovered} of paths) {
      if (!secret) svg.append(line(a,b,"exp-hall"));
      svg.append(line(a,b,secret ? "exp-secret"+(discovered?" found":"") :
        a.seen && b.seen ? "exp-link walked" : "exp-link"));
    }
    // Fan out crowded floor markers. Thin leader lines keep the exact anchor visible.
    const placed=[];
    for (const p of nodes) {
      const ax=X(p),ay=Y(p);
      let px=ax,py=ay;
      for (let i=1;i<=160 && placed.some(q=>Math.hypot(px-q.x,py-q.y)<2*radius+12);i++) {
        px=Math.min(width-32,Math.max(32,ax+14*Math.sqrt(i)*Math.cos(2.4*i)));
        py=Math.min(height-34,Math.max(34,ay+14*Math.sqrt(i)*Math.sin(2.4*i)));
      }
      placed.push({x:px,y:py});
      if(px!==ax || py!==ay) svg.append(node("line",{x1:ax,y1:ay,x2:px,y2:py,class:"exp-anchor"}));
    }
    for (const [i,p] of nodes.entries()) {
      const at=placed[i];
      const state=p.here?"party":p.resolved?"resolved":p.seen?"visited":"unseen";
      const group=node("g",{transform:"translate("+at.x+" "+at.y+")",class:"exp-mark "+state});
      if (onSelect) {
        const select=()=>onSelect(p.number-1);
        group.setAttribute("role","button");
        group.setAttribute("tabindex","0");
        group.setAttribute("aria-label",(reading?"Read scene ":"Preview chamber ")+p.number+", "+state+(p.lead?", lead":""));
        group.addEventListener("click",select);
        group.addEventListener("keydown",e=>{
          if(e.key==="Enter"||e.key===" ") {e.preventDefault();select();}
        });
      }
      if(p.selected) group.append(node("circle",{r:radius+9,class:"exp-selection"}));
      if(p.here) group.append(node("circle",{r:radius+5,class:"exp-halo"}));
      group.append(node("circle",{r:radius,class:"exp-core"}));
      group.append(node("text",{y:fixed?5:6,"font-size":fixed?15:19},String(p.number)));
      if(p.lead || p.finale) group.append(node("path",{d:"M0 -7 L6 0 L0 7 L-6 0Z",
        transform:"translate("+radius+" "+(-radius*.85)+")",class:p.lead?"exp-lead":"exp-end"}));
      svg.append(group);
    }
    return svg;
  }
  return {party,trail,move,chart,draw};
})();
if (typeof module !== "undefined") module.exports = Expedition;
