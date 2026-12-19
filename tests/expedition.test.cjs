const assert = require("node:assert/strict");
const {chart,party,move,trail} = require("../static/expedition.js");
const {inspect,choose} = require("../static/session.js");
const rooms=Array.from({length:8},(_,i)=>({
  id:"room"+i,name:"Private "+i,gridX:i,gridY:i%2,
  scene:{readAloud:"Safe "+i,proof:[2,3].includes(i)?"Secret evidence "+i:null}
}));
const [a,b,c,d]=rooms;
const plan={rooms,edges:[
  {from:a.id,to:b.id,type:"secret"},
  {from:b.id,to:c.id,type:"stairs"}
],sessionGuide:{reunion:"Truth"}};
assert.equal(party(plan),a);
assert.deepEqual(trail(plan),[a.id]);
move(plan,b);
assert.equal(chart(plan,true).paths.length,0);
assert.equal(chart(plan,false).paths.length,2);
assert.equal(chart(plan,true).nodes.length,2);
assert.equal(choose(plan,b,"search"),true);
assert.equal(chart(plan,true).paths.length,1);
move(plan,c);
move(plan,a);
move(plan,c);
assert.deepEqual(trail(plan),[a.id,b.id,c.id]);
assert.equal(party(plan),c);
assert.equal(choose(plan,c,"search"),true);
assert.equal(inspect(plan).clues,2);
assert.ok(!inspect(plan).reunion);
move(plan,d);
assert.equal(choose(plan,d,"search"),true);
assert.equal(inspect(plan).reunion,"Truth");
assert.equal(choose(plan,d,"undo"),true);
assert.ok(!inspect(plan).reunion);
plan.session.notes={room0:"Private note"};
const before=JSON.stringify(plan);
const data=chart(plan,true,rooms.at(-1).id);
assert.equal(data.nodes.length,4);
assert.ok(!JSON.stringify(data).match(/Private|Secret evidence|room7|selected|finale|lead|resolved/));
assert.equal(JSON.stringify(plan),before);
const reload=JSON.parse(before);
assert.equal(party(reload).id,d.id);
assert.deepEqual(trail(reload),[a.id,b.id,c.id,d.id]);
const floor={rooms:rooms.map((r,i)=>({...r,worldPos:[105+i*10,205]})),
  edges:plan.edges,realFloorplan:{tileSize:10,originX:100,originY:200,
    floorTiles:rooms.map((r,i)=>[i,0])}};
const publicMap=chart(floor,true);
assert.equal(publicMap.paths.length,0);
assert.equal(publicMap.tiles.length,2);
assert.equal(publicMap.nodes[0].x,.5);
assert.equal(chart(floor,false).tiles.length,8);
const legacy={rooms,session:{current:d.id,actions:{[b.id]:"pass"}}};
assert.equal(party(legacy),a);
assert.deepEqual(trail(legacy),[a.id,b.id]);
legacy.session.current=b.id;
assert.equal(party(legacy),b);
console.log("Exploration, fog, secret links, true endings, privacy and 5.3 saves passed.");
