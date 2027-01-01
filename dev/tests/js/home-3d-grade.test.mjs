// The ground around the 3D home: its height, what shows of the foundation, and the cut earth around a cellar.
import assert from "node:assert/strict";
import { test } from "node:test";

const LIB = "../../../custom_components/control_room/frontend/libraries/home-3d/view/";
const { readPlan, levelQuads } = await import(`${LIB}plan.js`);
const { footQuads, gradeThrough, groundQuads, laid } = await import(`${LIB}grade.js`);

const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const walls = (w, d, openings) => [[[0, 0], [w, 0]], [[w, 0], [w, d]], [[w, d], [0, d]], [[0, d], [0, 0]]].map(([from, to], i) => ({ from, to, t: 0.5, ...(i === 0 && openings) }));
const RAW = {
  grade: { points: [[-20, 40, -1], [50, 40, -1], [50, -20, -9], [-20, -20, -9], [15, 20, -1], [15, 0, -9]], yard: { at: [[-40, -40], [80, 60]], paths: [{ at: box(10, 22, 20, 50) }] } },
  levels: [
    { id: "main", ground: { color: "#4a5", surface: "grass" }, rooms: [{ id: "hall", at: box(0, 0, 30, 20) }], walls: walls(30, 20), furniture: [{ at: [60, 30], size: [6, 6], h: 20, shape: "tree", ground: true }] },
    { id: "cellar", depth: 9, rooms: [{ id: "cellar", at: box(0, 0, 30, 20) }], walls: walls(30, 20, { openings: [{ at: 5, w: 6, type: "slider" }] }) },
  ],
};
const plan = readPlan(RAW);
const [main, cellar] = plan.levels;
const zs = (quads) => quads.flatMap((q) => q.p.map((p) => p[2]));

test("the ground goes through its points, and evenly between them", () => {
  for (const [x, y, z] of RAW.grade.points) assert.ok(Math.abs(plan.grade.at(x, y) - z) < 0.05);
  const flat = gradeThrough([[0, 0, 0], [10, 0, -5], [0, 10, 0], [10, 10, -5]]);
  assert.ok(Math.abs(flat(5, 5) + 2.5) < 0.05);
  for (const bad of [{ points: [[0, 0, 0]] }, { points: [[0, 0], [1, 1], [2, 0]] }]) assert.throws(() => readPlan({ ...RAW, grade: bad }), /grade/);
  assert.equal(readPlan({ ...RAW, grade: undefined }).grade, null);
});

test("the foundation and the cellar's door show only where the ground is lower", () => {
  const foot = footQuads(plan, main);
  const rear = foot.filter((q) => q.n[1] === -1);
  const front = foot.filter((q) => q.n[1] === 1);
  assert.ok(Math.min(...zs(rear)) < -8.5 && Math.min(...zs(front)) > -3);
  assert.ok(foot.every((q) => q.p.every((p) => p[2] <= 0.001)), "nothing above the floor");
  assert.ok(foot.some((q) => q.color === "#27323a"), "the slider");
});

test("a cellar stands in earth up to the cut, which never fills its rooms", () => {
  const { near, far } = groundQuads(plan, cellar);
  assert.equal(far.length, 0);
  assert.ok(Math.max(...zs(near)) <= plan.cut + 0.001);
  for (const q of near) {
    const [x, y] = [0, 1].map((k) => q.p.reduce((s, p) => s + p[k], 0) / 4);
    assert.ok(!(x > 0.3 && x < 29.7 && y > 0.3 && y < 19.7), `${x}, ${y}`);
  }
});

test("the yard: its ground further off, its path on the ground, and a tree that stands on it", () => {
  const { far } = groundQuads(plan, main);
  assert.ok(Math.min(...far.flatMap((q) => q.p.map((p) => p[0]))) === -40);
  for (const q of laid(plan, main, plan.grade.yard.paths[0].at, { color: "#999" })) for (const [x, y, z] of q.p) assert.ok(Math.abs(z - plan.grade.at(x, y) - 0.1) < 1e-6);
  const tree = levelQuads(main, plan.cut).get("trees");
  assert.ok(tree.length > 40 && Math.abs(Math.min(...zs(tree)) - plan.grade.at(63, 33) + 0.5) < 0.01);
});
