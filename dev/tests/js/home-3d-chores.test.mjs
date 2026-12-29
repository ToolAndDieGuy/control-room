import test from "node:test"; import assert from "node:assert/strict";
import { jobState, lastLoad, pickup, readBins } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/chores.js";
import { clip, sunbeams, sunOver } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/sun.js";
import { readPlan } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/plan.js";
import { readState, roomWatts } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/devices.js";
import { applyQuiet, placeAlarms, readAlarms, quietKey } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/alarms.js";
const M=60000;
test("a load ends once, with its pauses inside it",()=>{
  const now=1000*M, p=(...l)=>l.map(([t,w])=>({t:t*M,w}));
  assert.deepEqual(lastLoad(p([0,0],[100,300],[130,2],[136,250],[160,0]),{now}),{running:false,ended:160*M});
  assert.deepEqual(lastLoad(p([0,0],[990,300]),{now}),{running:true,ended:null});
  assert.deepEqual(lastLoad(p([0,0],[960,300],[995,0]),{now}),{running:true,ended:null},"only just paused");
  assert.deepEqual(lastLoad(p([0,0],[100,300],[105,0]),{now}),{running:false,ended:null},"a burst");
});
test("pickup from noon the day before until noon",()=>{
  const b=readBins({day:"thursday",room:"d"},()=>true); // 31 Dec 2026 is a Thursday
  const at=(d,h)=>pickup(b,new Date(2026,11,d,h))?.when??null;
  assert.deepEqual([at(30,11),at(30,12),at(30,23),at(31,8),at(31,12)],[null,"tomorrow","tomorrow","today",null]);
  const two=readBins({day:"thu",room:"d",every:2,from:"2026-12-31"},()=>true);
  assert.equal(pickup(two,new Date(2027,0,7,8)),null);assert.equal(pickup(two,new Date(2027,0,14,8)).when,"today");
  assert.throws(()=>readBins({day:"noday",room:"d"},()=>true));
});
test("jobs",()=>{
  const j=(job,state)=>jobState(job,{state,attributes:{}},Date.parse("2026-12-29T00:00:00Z")).when;
  assert.equal(j({entity:"counter.a"},"0"),"due");assert.equal(j({entity:"counter.a"},"1"),"soon");assert.equal(j({entity:"counter.a"},"40"),"fine");
  assert.equal(j({entity:"sensor.d",full:100},"97"),"soon");assert.equal(j({entity:"sensor.d",empty:30},"30"),"due");
  assert.equal(j({entity:"sensor.n",soon_days:30},"2027-01-10T00:00:00+00:00"),"soon");assert.equal(j({entity:"counter.a"},"unavailable"),"unknown");
});
test("the sun comes in on its own side only",()=>{
  const plan=readPlan({north:0,levels:[{id:"l",rooms:[{id:"r",at:[[0,0],[20,0],[20,20],[0,20]]}],walls:[{from:[0,0],to:[20,0],openings:[{at:5,w:4,type:"window",sill:3}]},{from:[0,20],to:[20,20],openings:[{at:5,w:4,type:"window",sill:3}]}]}]});
  const sun=(az)=>sunOver(plan,{attributes:{elevation:45,azimuth:az}});
  const south=sunbeams(plan.levels[0],sun(180)); // the bottom of the plan looks south
  assert.equal(south.length,1);const ys=south[0].at.map(p=>p[1]);assert.ok(Math.abs(Math.max(...ys)-17)<0.01&&Math.abs(Math.min(...ys)-13.3)<0.01);
  assert.equal(sunbeams(plan.levels[0],sun(90)).length,0);
  assert.equal(sunOver(plan,{attributes:{elevation:-3,azimuth:10}}),null);
  assert.equal(clip([[0,0],[4,0],[4,4],[0,4]],[[2,2],[9,2],[9,9],[2,9]]).length,4);
});
test("alarms: room, quiet, and never all clear by mistake",()=>{
  assert.equal(readAlarms({state:"2",attributes:{}}).status,"offline");
  const {items}=readAlarms({state:"1",attributes:{items:[{p:2,sys:"Freezer",msg:"12°",entity:"sensor.t",k:"a",since:"2026-12-29T00:00:00Z"}]}});
  const placed=[{entity:"binary_sensor.f",temperature:"sensor.t",room:"base",at:[1,2]}];
  assert.equal(placeAlarms(items,{placed})[0].room,"base");assert.equal(placeAlarms(items,{placed,rooms:{Freezer:false}})[0].room,null);
  assert.equal(applyQuiet(items,[{key:quietKey(items[0]),at:"2026-12-29T01:00:00Z"}]).active.length,0);
  assert.equal(applyQuiet(items,[{key:quietKey(items[0]),at:"2026-12-28T01:00:00Z"}]).active.length,1,"it came back");
});
test("machines, and power counted once",()=>{
  const s=(state,a={})=>({state,attributes:a});
  const hass={states:{"sensor.p":s("30"),"sensor.t":s("22"),"switch.g":s("off")}};
  assert.equal(readState({entity:"sensor.p",kind:"machine",runs_above:40},hass).on,false);
  assert.equal(readState({entity:"sensor.p",kind:"machine",temperature:"sensor.t",high_warning:10,high_alarm:20},hass).level,"alarm");
  assert.equal(readState({entity:"sensor.p",kind:"machine",plug:"switch.g"},hass).level,"warning");
  const r=new Map([["a",{watts:100}],["b",{watts:60}]]);assert.equal(roomWatts([{entity:"a",kind:"power"},{entity:"b",kind:"machine",watts:"x",part_of:"a"}],r),100);
});
test("a day late after a holiday",()=>{
  const b=readBins({day:"friday",room:"d",holidays:true},()=>true);
  const at=(y,m,d,h=8)=>{const p=pickup(b,new Date(y,m-1,d,h));return p?`${p.when} ${p.late??""}`.trim():null};
  assert.equal(at(2026,12,31,20),null);assert.equal(at(2027,1,1),null,"New Year's Day itself");
  assert.equal(at(2027,1,1,18),"tomorrow New Year's Day");assert.equal(at(2027,1,2),"today New Year's Day");
  assert.equal(at(2027,1,7,18),"tomorrow");assert.equal(at(2027,1,8),"today");assert.equal(at(2027,1,9),null);
  assert.equal(at(2027,6,5),"today Memorial Day");assert.equal(at(2027,6,4),null);
  assert.equal(at(2027,7,2),"today","the 4th is on a Sunday");assert.equal(at(2027,7,9),"today");
  assert.equal(at(2027,9,11),"today Labor Day");assert.equal(at(2027,11,27),"today Thanksgiving");
  assert.throws(()=>readBins({day:"friday",room:"d",holidays:["christmas"]},()=>true));
});
