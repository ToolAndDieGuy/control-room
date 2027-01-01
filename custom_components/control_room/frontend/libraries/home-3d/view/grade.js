// The ground a house stands in, when it isn't flat: its height anywhere, the earth as a picture, and what of the cellar shows above it.
// No DOM and no three.js here, like plan.js. Heights are in feet from the floor of the level the ground lies around (its `depth` is 0).
import { SURFACES, bounds, levelBounds, roomAt } from "./plan.js";

export const NEAR = 5; // feet of ground around the house that are always drawn; the rest of the yard comes with its level alone
const earth = () => ({ color: "#6b5744", grain: SURFACES.carpet }); // not a constant: plan.js and this file need each other
const SHOWS = 0.7; // how much of the foundation stands out of the ground where nothing else is said

/** A smooth surface through the given [x, y, z] spots: a thin plate bent through them, so a slope runs on evenly between two. */
export function gradeThrough(points) {
  const n = points.length;
  if (n < 3) return () => points[0]?.[2] ?? 0;
  const [cx, cy] = [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  const k = (r2) => (r2 < 1e-9 ? 0 : r2 * Math.log(r2));
  const p = points.map(([x, y]) => [(x - cx) / 50, (y - cy) / 50]);
  const rows = p.map(([x, y], i) => [...p.map(([u, v], j) => k((x - u) ** 2 + (y - v) ** 2) + (i === j ? 1e-4 : 0)), 1, x, y, points[i][2]]);
  for (const c of [0, 1, 2]) rows.push([...p.map(([x, y]) => [1, x, y][c]), 0, 0, 0, 0]);
  const m = n + 3;
  for (let i = 0; i < m; i++) {
    let best = i;
    for (let j = i + 1; j < m; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[best][i])) best = j;
    [rows[i], rows[best]] = [rows[best], rows[i]];
    if (Math.abs(rows[i][i]) < 1e-9) throw new Error("plan: grade: its points lie on one line");
    for (let j = i + 1; j < m; j++) {
      const f = rows[j][i] / rows[i][i];
      if (f) for (let c = i; c <= m; c++) rows[j][c] -= f * rows[i][c];
    }
  }
  const w = Array(m).fill(0);
  for (let i = m - 1; i >= 0; i--) w[i] = (rows[i][m] - rows[i].reduce((s, v, j) => (j > i && j < m ? s + v * w[j] : s), 0)) / rows[i][i];
  return (x, y) => {
    const [u, v] = [(x - cx) / 50, (y - cy) / 50];
    let z = w[n] + w[n + 1] * u + w[n + 2] * v;
    for (let i = 0; i < n; i++) z += w[i] * k((u - p[i][0]) ** 2 + (v - p[i][1]) ** 2);
    return z;
  };
}

/** Lines to lay a net on: every `step`, and exactly at each of `stops`. */
function lines(from, to, step, stops = []) {
  const all = [from, to, ...stops.filter((s) => s > from && s < to)].sort((a, b) => a - b);
  const out = [all[0]];
  for (let i = 1; i < all.length; i++) {
    const wide = all[i] - all[i - 1];
    if (wide < 0.02) continue;
    const parts = Math.max(1, Math.round(wide / step));
    for (let k = 1; k <= parts; k++) out.push(all[i - 1] + (wide * k) / parts);
  }
  return out;
}

const indoors = (level, x, y) => {
  const room = roomAt(level, [x, y]);
  if (room && !room.outdoor) return true;
  return level.walls.some(({ from, to, length, t }) => {
    const d = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const s = (x - from[0]) * d[0] + (y - from[1]) * d[1];
    return s > -t / 2 && s < length + t / 2 && Math.abs((x - from[0]) * -d[1] + (y - from[1]) * d[0]) < t / 2;
  });
};

/** The ground around a level: {near, far} quads. A level below the ground stands in cut earth; `far` is the yard further off. */
export function groundQuads(plan, level) {
  const { at, yard } = plan.grade;
  const b = levelBounds(level);
  const near = { x0: b.x0 - NEAR, y0: b.y0 - NEAR, x1: b.x1 + NEAR, y1: b.y1 + NEAR };
  const top = Math.min(plan.cut, level.height);
  const sunk = level.depth > 0;
  const z = (x, y) => Math.min(at(x, y) + level.depth, sunk ? top : Infinity);
  const look = { color: level.ground?.color ?? "#7d8184", grain: SURFACES[level.ground?.surface] ?? 0 };
  const lawn = sunk ? (plan.levels.find((l) => l.ground && !l.depth)?.ground ?? null) : null;
  const grass = lawn ? { color: lawn.color ?? look.color, grain: SURFACES[lawn.surface] ?? 0 } : look;
  const slope = (x, y) => {
    const [dx, dy] = [(z(x + 0.5, y) - z(x - 0.5, y)), (z(x, y + 0.5) - z(x, y - 0.5))];
    const l = Math.hypot(dx, dy, 1);
    return [-dx / l, -dy / l, 1 / l];
  };
  const net = (xs, ys, skip) => {
    const out = [];
    const spots = xs.map((x) => ys.map((y) => ({ p: [x, y, z(x, y)], n: slope(x, y) })));
    for (let i = 1; i < xs.length; i++)
      for (let j = 1; j < ys.length; j++) {
        if (skip((xs[i] + xs[i - 1]) / 2, (ys[j] + ys[j - 1]) / 2)) continue;
        const c = [spots[i - 1][j - 1], spots[i][j - 1], spots[i][j], spots[i - 1][j]];
        const cut = sunk && c.every(({ p }) => p[2] > top - 0.02);
        out.push({ p: c.map((q) => q.p), n: [0, 0, 1], ns: c.map((q) => q.n), ...(cut ? { color: look.color, grain: look.grain } : grass) });
      }
    return out;
  };
  // The edge of the piece of ground: earth, as if it was lifted out.
  const edge = (r, step) => {
    const out = [];
    const low = (q) => (sunk ? -0.5 : z(...q) - 1.5);
    const wall = (list, n) => {
      for (let i = 1; i < list.length; i++) {
        const [a, c] = [list[i - 1], list[i]];
        out.push({ p: [[...a, low(a)], [...c, low(c)], [...c, z(...c)], [...a, z(...a)]], n, ...earth() });
      }
    };
    const [xs, ys] = [lines(r.x0, r.x1, step), lines(r.y0, r.y1, step)];
    wall(xs.map((x) => [x, r.y0]), [0, -1, 0]);
    wall(xs.map((x) => [x, r.y1]), [0, 1, 0]);
    wall(ys.map((y) => [r.x0, y]), [-1, 0, 0]);
    wall(ys.map((y) => [r.x1, y]), [1, 0, 0]);
    return out;
  };
  // Where the ground would stand in the rooms it is left out, exactly along the walls.
  const faces = (k) => (sunk ? level.walls.flatMap((w) => (Math.abs(w.from[k] - w.to[k]) < 0.01 ? [w.from[k] - w.t / 2, w.from[k] + w.t / 2] : [])) : []);
  const close = net(lines(near.x0, near.x1, 2, faces(0)), lines(near.y0, near.y1, 2, faces(1)), (x, y) => sunk && indoors(level, x, y));
  const far = [];
  if (yard && !sunk) {
    const [x0, y0, x1, y1] = yard.at;
    const r = { x0: Math.min(x0, near.x0), y0: Math.min(y0, near.y0), x1: Math.max(x1, near.x1), y1: Math.max(y1, near.y1) };
    const out = (x, y) => x > near.x0 && x < near.x1 && y > near.y0 && y < near.y1;
    far.push(...net(lines(r.x0, r.x1, 7, [near.x0, near.x1]), lines(r.y0, r.y1, 7, [near.y0, near.y1]), out), ...edge(r, 7));
  }
  return { near: [...close, ...edge(near, 2)], far };
}

/** A flat shape laid over the ground, such as a driveway. */
export function laid(plan, level, points, { color, grain = 0, lift = 0.1, step = 3 }) {
  const b = bounds(points);
  const [xs, ys] = [lines(b.x0, b.x1, step), lines(b.y0, b.y1, step)];
  const quads = [];
  const z = (x, y) => plan.grade.at(x, y) + level.depth + lift;
  const clip = (poly, axis, limit, keep) => {
    const out = [];
    poly.forEach((a, i) => {
      const c = poly[(i + 1) % poly.length];
      const [ia, ic] = [(a[axis] - limit) * keep >= 0, (c[axis] - limit) * keep >= 0];
      if (ia) out.push(a);
      if (ia !== ic) {
        const t = (limit - a[axis]) / (c[axis] - a[axis]);
        out.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]);
      }
    });
    return out;
  };
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < ys.length; j++) {
      let p = points;
      for (const [axis, limit, keep] of [[0, xs[i - 1], 1], [0, xs[i], -1], [1, ys[j - 1], 1], [1, ys[j], -1]]) if (p.length) p = clip(p, axis, limit, keep);
      for (let k = 1; k + 1 < p.length; k++) {
        const t = [p[0], p[k], p[k + 1]].map(([x, y]) => [x, y, z(x, y)]);
        quads.push({ p: [...t, t[2]], n: [0, 0, 1], color, grain });
      }
    }
  return quads;
}

/** What shows of the house between its lowest drawn floor and the ground: siding, the foundation, and the cellar's doors and windows. */
export function footQuads(plan, level) {
  const { at, foundation } = plan.grade;
  const out = [];
  const stone = { color: foundation.color, grain: SURFACES[foundation.surface] ?? 0 };
  const siding = { color: level.siding?.color ?? "#cfccc6", grain: SURFACES[level.siding?.surface] ?? 0 };
  const open = (x, y) => {
    const room = roomAt(level, [x, y]);
    return !room || room.outdoor;
  };
  for (const wall of level.walls) {
    const d = [(wall.to[0] - wall.from[0]) / wall.length, (wall.to[1] - wall.from[1]) / wall.length];
    const half = wall.t / 2;
    for (const side of [-1, 1]) {
      const n = [-d[1] * side, d[0] * side];
      const on = (s, by) => [wall.from[0] + d[0] * s + n[0] * by, wall.from[1] + d[1] * s + n[1] * by];
      const stops = lines(-half, wall.length + half, 1, (wall.foot ?? []).map(([s]) => s));
      for (let i = 1; i < stops.length; i++) {
        const [s0, s1] = [stops[i - 1], stops[i]];
        const mid = Math.max(0.05, Math.min(wall.length - 0.05, (s0 + s1) / 2));
        if (!open(...on(mid, half + 0.4))) continue;
        const [a, c] = [on(s0, half), on(s1, half)];
        const [ga, gc] = [at(...a), at(...c)];
        if (ga > 0 && gc > 0) continue;
        const step = (wall.foot ?? []).filter(([s]) => s <= mid).at(-1)?.[1];
        const [ta, tc] = step === undefined ? [ga + SHOWS, gc + SHOWS] : [step, step];
        const band = (za0, zc0, za1, zc1, look) => (za1 > za0 || zc1 > zc0) && out.push({ p: [[...a, za0], [...c, zc0], [...c, Math.max(zc0, zc1)], [...a, Math.max(za0, za1)]], n: [...n, 0], ...look });
        band(ga - 0.6, gc - 0.6, Math.min(0, ta), Math.min(0, tc), stone);
        band(Math.max(ga - 0.6, Math.min(0, ta)), Math.max(gc - 0.6, Math.min(0, tc)), 0, 0, siding);
      }
    }
  }
  const below = plan.levels[plan.levels.indexOf(level) + 1];
  if (!below?.depth) return out;
  for (const wall of below.walls) {
    const d = [(wall.to[0] - wall.from[0]) / wall.length, (wall.to[1] - wall.from[1]) / wall.length];
    for (const side of [-1, 1]) {
      const n = [-d[1] * side, d[0] * side];
      const on = (s, by) => [wall.from[0] + d[0] * s + n[0] * (wall.t / 2 + by), wall.from[1] + d[1] * s + n[1] * (wall.t / 2 + by)];
      for (const o of wall.openings) {
        const hit = roomAt(below, on(o.at + o.w / 2, 0.5));
        if (hit && !hit.outdoor) continue;
        const z0 = o.sill - below.depth;
        const z1 = Math.min(-0.3, z0 + (o.h ?? (o.type === "window" ? 2 : 6.7)));
        const plate = (s0, s1, za, zb, by, color) => {
          out.push({ p: [[...on(s0, by), za], [...on(s1, by), za], [...on(s1, by), zb], [...on(s0, by), zb]], n: [...n, 0], color });
          for (const s of [s0, s1]) out.push({ p: [[...on(s, 0), za], [...on(s, by), za], [...on(s, by), zb], [...on(s, 0), zb]], n: [d[0] * (s === s0 ? -1 : 1), d[1] * (s === s0 ? -1 : 1), 0], color });
          out.push({ p: [[...on(s0, 0), zb], [...on(s1, 0), zb], [...on(s1, by), zb], [...on(s0, by), zb]], n: [0, 0, 1], color });
        };
        plate(o.at - 0.2, o.at + o.w + 0.2, z0 - (o.type === "window" ? 0.2 : 0), z1 + 0.2, 0.1, o.type === "window" ? "#4a3d33" : "#e9ebea");
        const parts = Math.max(1, Math.round(o.w / 3));
        for (let i = 0; i < parts; i++) plate(o.at + (o.w * i) / parts + 0.16, o.at + (o.w * (i + 1)) / parts - 0.16, z0 + 0.25, z1 - 0.15, 0.14, "#27323a");
      }
    }
  }
  return out;
}

/** Whether a room's floor lies on the ground itself: outdoors, and not a deck. */
export const onGround = (plan, room) => Boolean(plan.grade && room.outdoor && room.floor !== "deck");
