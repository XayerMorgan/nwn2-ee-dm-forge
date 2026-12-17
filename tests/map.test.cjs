// Run with node tests/map.test.cjs. No browser, network, or npm packages required.
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const assert = require("node:assert/strict");
const html = readFileSync("static/index.html", "utf8");
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
const elements = {};
const noop = () => {};
const element = () => ({
  classList: {toggle: noop,add:noop,remove:noop}, dataset:{},style:{},value:"",
  addEventListener:noop, setAttribute:noop,append:noop,appendChild:noop,replaceChildren:noop,
});
const document = {
  createElement:element,querySelectorAll:()=>[],
  getElementById(id) {return ids.has(id) ? elements[id] ??= element() : null;}
};
const ctx = new Proxy({
  createLinearGradient:()=>({addColorStop:noop}),
  createRadialGradient:()=>({addColorStop:noop}),
  measureText:txt=>({width:txt.length*6}),
}, {get(obj,k){return obj[k] ?? ((...args)=>{
  for (const arg of args) if (typeof arg === "number") assert.ok(Number.isFinite(arg),String(k));
});}});
const sources = ["static/procedural.js","static/forge.js"].map(f=>readFileSync(f,"utf8"));
for (const match of sources[1].matchAll(/pEl\("([^"]+)"\)/g)) {
  assert.ok(ids.has(match[1]),"Missing control " + match[1]);
}
runInNewContext(sources.join("\n")+ `
const fp = {floorTiles:[[4,4],[4,5],[5,5],[6,5]],entrySpot:[40.5,40.5],tileSize:9};
floorCard({width:162,height:100,getContext:()=>ctx},fp);
floorCard({width:162,height:100,getContext:()=>ctx});
const rooms = Array.from({length:8},(_,i)=>({id:"r"+i,name:"Chamber "+i,x:165+(i%4)*22,
  y:i<4?114:176,worldPos:[40.5+i*2,40.5+i],archetype:i===0?"entrance":"armory",
  encounters:i===0?[]:[{count:3,cr:4}],loot:[]}));
const plan = {rooms,edges:[{from:"r0",to:"r1",type:"corridor"}],mode:"dungeon",seed:0};
procState.plan=plan;
restoreDungeonSettings(plan);
for (const width of [405,640,920]) {
  const m = getRealFloorplanMetrics(width,460,fp);
  for (const [x,y] of fp.floorTiles) {
    const pixel=worldToFloorplanPx((x+.5)*9,(y+.5)*9,m);
    assert.ok(pixel.x>0 && pixel.x<width && pixel.y>0 && pixel.y<460);
  }
  for(const r of rooms){
    const pixel=getRoomCanvasPos(r,width,460);
    const coords=canvasToNwnPos(pixel.x,pixel.y,width,460);
    assert.equal(coords.x,r.x);assert.equal(coords.y,r.y);
  }
  for (const template of [null,fp]) {
    plan.realFloorplan=template;
    renderAtlasSummary(plan);
    for (const viewMode of ["grid","graph"]) {
      drawProcMapTo(ctx,plan,width,460,{viewMode,selectedRoomId:"r1"});
      drawProcMapTo(ctx,plan,220,120,{viewMode,labels:false});
    }
  }
}
`,{window:{addEventListener:noop},document,ctx,assert,escapeHtml:String,console});
console.log("Map controls, floor alignment, drag coordinates and canvas calls passed.");
