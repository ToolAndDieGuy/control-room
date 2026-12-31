// The realistic look of the 3D home: which light works which lamp in the pictures, and what a list of rooms must hold.
import assert from "node:assert/strict";
import { test } from "node:test";

const { lampsOf, readIndex } = await import("../../../custom_components/control_room/frontend/libraries/home-3d/view/pictures.js");
const index = { rooms: { den: ["den", "closet"] }, lamps: { ceiling: { room: "den", at: [10, 10] }, shelf: { room: "den", at: [20, 10] }, closet: { room: "closet", at: [30, 10] } } };
const light = (entity, room, at, kind = "light") => ({ entity, room, at, kind });

test("a light works the nearest lamp in its own room, two can share one, and a far one works none", () => {
  const lamps = lampsOf(index, [light("light.a", "den", [11, 10, 7]), light("light.b", "den", [20, 8]), light("light.c", "den", [20, 12]), light("light.far", "den", [10, 30]), light("light.next", "closet", [20, 10]), light("switch.a", "closet", [30, 10], "machine"), light("light.nowhere", "den", null)]);
  assert.deepEqual([...lamps], [["ceiling", ["light.a"]], ["shelf", ["light.b", "light.c"]], ["closet", []]]);
});

test("a list of rooms is checked before it is used", () => {
  assert.deepEqual(readIndex(index).open, []);
  for (const bad of [null, {}, { rooms: { den: [] } }, { rooms: { "../den": ["den"] } }]) assert.throws(() => readIndex(bad), /index\.json/);
});
