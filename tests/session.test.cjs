// No networking, NWN2 install or JavaScript packages required.
const assert = require("node:assert/strict");
const {inspect,choose,handout,exits} = require("../static/session.js");
const rooms = Array.from({length:8},(_,n)=>({
  id:"room_"+n, description:"Private objective", scene:{readAloud:"Safe line "+n, discovery:"Secret"}
}));
const plan = {rooms, edges:[
  {from:"room_1",to:"room_0",type:"stairs"},
  {from:"room_1",to:"room_3",type:"secret"},
  {from:"room_1",to:"unknown",type:"corridor"}
]};
const [entry,a,b,c] = rooms;
const last = rooms.at(-1);
assert.deepEqual(exits(plan,a),[{room:entry,type:"stairs"},{room:rooms[3],type:"secret"}]);
assert.deepEqual(exits({...plan,realFloorplan:{}},a).map(e=>e.room),[entry,b]);
assert.equal(handout(entry),"Safe line 0");
assert.ok(!handout({description:"Private objective"}).includes("Private"));
assert.equal(choose(plan,last,"bargain"),false);
assert.equal(choose(plan,a,"strike"),false);
assert.equal(choose(plan,a,"search"),true);
assert.equal(choose(plan,a,"search"),false);
assert.equal(choose(plan,b,"pass"),true);
assert.equal(inspect(plan).clues,1);
assert.equal(choose(plan,last,"bargain"),false);
assert.equal(choose(plan,c,"search"),true);
assert.equal(inspect(plan).alarm,"Alert");
assert.equal(choose(plan,entry,"search"),true);
assert.equal(inspect(plan).alarm,"Ambush");
assert.equal(choose(plan,last,"bargain"),true);
assert.equal(choose(plan,a,"undo"),false);
plan.session.notes={room_0:"Private note"};
const reopened=JSON.parse(JSON.stringify(plan));
assert.equal(inspect(reopened).ending,"bargain");
assert.equal(inspect(reopened).notes.get(entry.id),"Private note");
assert.ok(choose(reopened,reopened.rooms.at(-1),"undo"));
assert.ok(choose(reopened,reopened.rooms[0],"undo"));
assert.equal(inspect(reopened).clues,2);
assert.equal(inspect(plan).clues,3);
const removed={...plan,rooms:[entry,b,last]};
assert.equal(inspect(removed).clues,1);
assert.equal(inspect(removed).needed,1);
assert.equal(inspect({...plan,rooms:[rooms[4],last]}).ending,undefined);
assert.equal(choose(plan,entry,"invalid"),false);
console.log("Session routes, privacy, alarm, finale, undo and JSON reload passed.");
