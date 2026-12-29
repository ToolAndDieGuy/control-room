import test from "node:test"; import assert from "node:assert/strict";
import { abilities, tapOf, commandOf } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/abilities.js"; import { Draft, findCards, sameConfig } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/draft.js";
const S=(state,attributes={})=>({state,attributes}); const D=(entity,more={})=>({entity,...more});
test("taps",()=>{
  assert.deepEqual(tapOf(D("light.a"),S("on")),{to:"off",label:"Turn off",ask:false});
  assert.equal(tapOf(D("lock.a"),S("locked")).ask,true); assert.equal(tapOf(D("lock.a"),S("unlocked")).ask,false);
  assert.equal(tapOf(D("cover.g",{kind:"garage"}),S("closed")).ask,true); assert.equal(tapOf(D("cover.g",{kind:"garage"}),S("open")).ask,true); assert.equal(tapOf(D("cover.b",{kind:"cover"}),S("closed",{device_class:"blind"})).ask,false);
  assert.equal(tapOf(D("switch.f",{kind:"machine"}),S("on")).ask,true); assert.equal(tapOf(D("sensor.a"),S("5")),null); assert.equal(tapOf(D("climate.a"),S("heat")),null);
  assert.equal(tapOf(D("light.a"),S("unavailable")),null); assert.equal(tapOf(D("light.a",{tap:"menu"}),S("on")),null); assert.equal(tapOf(D("light.a",{tap:"ask"}),S("on")).ask,true);
  assert.equal(commandOf("play").action,"media_player.media_play");
});
test("menus fit the device",()=>{
  const ids=(d,s)=>abilities(D(d),s).map(c=>c.id);
  assert.deepEqual(ids("light.a",S("on",{supported_color_modes:["onoff"]})),[]); assert.deepEqual(ids("light.a",S("on",{supported_color_modes:["brightness"]})),["brightness"]); assert.deepEqual(ids("light.a",S("on",{supported_color_modes:["color_temp","xy"]})),["brightness","warmth","color"]);
  assert.deepEqual(ids("light.a",S("unavailable",{supported_color_modes:["brightness"]})),[]);
  const fan=abilities(D("fan.a"),S("on",{percentage:33,percentage_step:33.333,supported_features:1}))[0]; assert.deepEqual(fan.options.map(o=>[o.label,o.value]),[["Low",33],["Medium",67],["High",100]]); assert.equal(fan.now,33); assert.deepEqual(fan.send(67),{to:"set",value:67});
  assert.deepEqual(ids("media_player.a",S("playing",{supported_features:4|8|16384|1,volume_level:.4})),["play","volume"]);
  assert.deepEqual(ids("climate.a",S("heat_cool",{target_temp_low:66,target_temp_high:74,hvac_modes:["off","heat_cool"]})),["low","high","mode"]);
});
const C=()=>({type:"custom:x",extra:{keep:1},plan:{levels:[{id:"m",fixtures_entity:"light.z",fixtures:[{at:[1,1]},{at:[2,2]}]}]},devices:[{entity:"light.a",room:"r",at:[1,2,3]}],hide:["light.h"],upkeep:[{entity:"counter.c"}]});
test("draft: move, undo, redo, untouched rest",()=>{const d=new Draft(C()); d.move("light.a",{level:"m",room:"q",at:[5,6,3]}); assert.equal(d.device("light.a").room,"q"); assert.ok(d.changed); d.back(); assert.ok(!d.changed); d.again(); assert.equal(d.config.extra.keep,1);});
test("draft: add, remove, hide",()=>{const d=new Draft(C()); d.add("light.h",{room:"r",at:[1,1,1]}); assert.deepEqual(d.config.hide,[]); d.takeOut("light.h"); assert.deepEqual(d.config.hide,["light.h"]); assert.equal(d.config.devices.length,1);});
test("draft: tie keeps the place",()=>{const d=new Draft(C()); d.tie("light.a","switch.b"); assert.deepEqual(d.device("switch.b").at,[1,2,3]); assert.ok(!d.device("light.a"));});
test("draft: fixtures",()=>{const d=new Draft(C()); d.follow("fixture:m:0","light.k"); const l=d.config.plan.levels[0]; assert.equal(l.fixtures_entity,undefined); assert.deepEqual(l.fixtures.map(f=>f.entity),["light.k","light.z"]); d.promote("fixture:m:0","light.n",{room:"r",at:[1,1,7]}); assert.equal(l!==undefined&&d.config.plan.levels[0].fixtures.length,1); assert.ok(d.device("light.n"));});
test("find cards",()=>{const c=C(); assert.deepEqual(findCards({views:[{sections:[{cards:[c]}]}]},"custom:x").map(x=>x.path),["views.0.sections.0.cards.0"]); assert.ok(sameConfig({a:1,b:[1]},{b:[1],a:1})); assert.ok(!sameConfig({a:1},{a:1,b:2}));});
