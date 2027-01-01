// The floor plan: checking it, and turning it into triangles. No DOM and no three.js here, so it can be tested on its own.
// Inside the view everything is in feet: x right, y down the drawing, z up.
import { gradeThrough } from "./grade.js";

/** What a surface looks like close up; the view's shader draws each by its number. */
export const SURFACES = { plain: 0, planks: 1, tile: 2, carpet: 3, concrete: 4, grass: 5, siding: 6, battens: 7, brick: 8, ribs: 9, shingles: 10, blocks: 11, louvers: 12, poured: 13, rug: 14, studs: 15, lattice: 16 };
const FEET = { ft: 1, m: 3.280839895, in: 1 / 12, cm: 0.03280839895 };

/** A length: a number in the plan's unit, or feet and inches as written on a drawing: 12'6", 12' 6 1/2", 9". */
export function toFeet(value, unit = "ft") {
  if (typeof value === "number" && Number.isFinite(value)) return value * FEET[unit];
  const text = String(value ?? "").trim().replace(/[′’]/g, "'").replace(/[″”]|''/g, '"');
  const m = /^(-)?(?:(\d+(?:\.\d+)?)')?[\s-]*(?:(\d+(?:\.\d+)?)?(?:\s*(\d+)\/(\d+))?")?$/.exec(text);
  if (m && (m[2] || m[3] || m[4])) {
    const inches = Number(m[3] ?? 0) + (m[4] ? Number(m[4]) / Number(m[5]) : 0);
    return (m[1] ? -1 : 1) * (Number(m[2] ?? 0) + inches / 12);
  }
  if (text !== "" && Number.isFinite(Number(text))) return Number(text) * FEET[unit];
  throw new Error(`"${value}" isn't a length`);
}

/** A checked copy of a plan, in feet with its defaults filled in. Throws, naming the place, when something is wrong. */
export function readPlan(raw) {
  if (!raw || !Array.isArray(raw.levels) || !raw.levels.length) throw new Error("plan: needs a list of levels");
  const unit = raw.unit ?? "ft";
  if (!FEET[unit]) throw new Error(`plan: unit must be one of ${Object.keys(FEET).join(", ")}`);
  const ids = new Set();
  const openings = new Set();
  const num = (v, where) => {
    try {
      return toFeet(v, unit);
    } catch (err) {
      throw new Error(`plan: ${where}: ${err.message}`);
    }
  };
  const pair = (v, where) => {
    if (!Array.isArray(v) || v.length !== 2) throw new Error(`plan: ${where}: needs [x, y]`);
    return [num(v[0], where), num(v[1], where)];
  };
  const surface = (name, where) => {
    if (!(name in SURFACES)) throw new Error(`plan: ${where}: surface must be one of ${Object.keys(SURFACES).join(", ")}`);
    return name;
  };
  const levels = raw.levels.map((level, li) => {
    for (const part of ["ground", "siding", "inside"]) if (level[part]) surface(level[part].surface ?? "plain", `${level.name ?? level.id}, ${part}`);
    const lname = level.name ?? level.id ?? `level ${li + 1}`;
    const rooms = (level.rooms ?? []).map((room) => {
      const where = `${lname}, ${room.name ?? room.id}`;
      if (!room.id) throw new Error(`plan: a room on ${lname} has no id`);
      if (ids.has(room.id)) throw new Error(`plan: two rooms have the id ${room.id}`);
      ids.add(room.id);
      if (!Array.isArray(room.at) || room.at.length < 3) throw new Error(`plan: ${where}: needs at least three corners`);
      return {
        id: room.id,
        name: room.name ?? room.id,
        area: room.area,
        ...(room.temperature && { temperature: String(room.temperature) }), // the reading that stands for this room
        floor: room.floor ?? "wood",
        ...(room.color && { color: String(room.color) }),
        ...(room.walls && { walls: { ...room.walls, surface: surface(room.walls.surface ?? "plain", `${where}, walls`) } }), // what its walls look like: {color, surface}
        outdoor: Boolean(room.outdoor || room.away),
        away: Boolean(room.away),
        level: level.id ?? `level_${li}`,
        at: room.at.map((p) => pair(p, where)),
      };
    });
    if (!rooms.length) throw new Error(`plan: ${lname} has no rooms`);
    const walls = (level.walls ?? []).map((wall, wi) => {
      const where = `${lname}, wall ${wi + 1}`;
      const from = pair(wall.from, where);
      const to = pair(wall.to, where);
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (length < 0.01) throw new Error(`plan: ${where} has no length`);
      const list = (wall.openings ?? [])
        .map((o) => {
          const at = num(o.at, where);
          const w = num(o.w, where);
          if (w <= 0 || at < -0.01 || at + w > length + 0.01) throw new Error(`plan: ${where}: an opening runs past the end of the wall`);
          if (o.id) {
            if (openings.has(o.id)) throw new Error(`plan: two openings have the id ${o.id}`);
            openings.add(o.id);
          }
          const type = o.type ?? "door";
          return { id: o.id, type, at, w, sill: type === "window" ? num(o.sill ?? toFeetDefault(2.5, unit), where) : 0, ...(o.h !== undefined && { h: num(o.h, where) }), ...(o.color && { color: String(o.color) }), ...(o.glass && { glass: true }) };
        })
        .sort((a, b) => a.at - b.at);
      for (let i = 1; i < list.length; i++)
        if (list[i].at < list[i - 1].at + list[i - 1].w - 0.01) throw new Error(`plan: ${where}: two openings overlap`);
      return { from, to, length, t: wall.t === undefined ? 0.4 : num(wall.t, where), openings: list, ...(wall.inside && { inside: { ...wall.inside, surface: surface(wall.inside.surface ?? "plain", where) } }), ...(wall.foot && { foot: wall.foot.map((p) => pair(p, `${where}, foot`)) }) };
    });
    const furniture = (level.furniture ?? []).map((f, i) => {
      const where = `${lname}, furniture ${i + 1}`;
      return { at: pair(f.at, where), size: pair(f.size, where), h: num(f.h, where), z: num(f.z ?? 0, where), shape: ["roof", "round", "bush", "slope", "soft", "tree", "pine"].includes(f.shape) ? f.shape : "box", color: f.color ?? "#8a8d90", ...(f.ground && { ground: true }), ...(f.shape === "slope" && { up: f.up ?? "north" }), ...(f.shape === "roof" && f.ends && { ends: f.ends }), ...(f.surface && { surface: surface(f.surface, where) }) };
    });
    const fixtures = (level.fixtures ?? []).map((f, i) => ({ at: pair(f.at, `${lname}, fixture ${i + 1}`), name: f.name ?? "Light without a switch", entity: f.entity ?? level.fixtures_entity ?? null, ...(f.fan && { fan: true }), ...(f.icon && { icon: String(f.icon) }) }));
    const stairs = (level.stairs ?? []).map((s, i) => {
      const where = `${lname}, stairs ${i + 1}`;
      return { at: pair(s.at, where), size: pair(s.size, where), steps: s.steps ?? 10, up: s.up ?? "north", down: Boolean(s.down), ...(s.open && { open: true }), ...(s.color && { color: String(s.color) }), rise: s.rise === undefined ? undefined : num(s.rise, where) };
    });
    return {
      id: level.id ?? `level_${li}`,
      name: lname,
      height: level.height === undefined ? 8 : num(level.height, lname),
      depth: num(level.depth ?? 0, `${lname}, depth`), // how far its floor lies below the level the ground is around
      ground: level.ground ?? null, // what lies around it: {color, surface}; false for nothing, over the roofs of the floor below
      siding: level.siding ?? null, // the outside of its walls: {color, surface}
      inside: level.inside ?? null, // and their inside
      rooms,
      walls,
      furniture,
      fixtures,
      stairs,
    };
  });
  if (raw.north !== undefined && !Number.isFinite(raw.north)) throw new Error("plan: north must be the compass bearing, in degrees, that the top of the plan points to");
  let grade = null;
  if (raw.grade) {
    const triple = (p, where) => {
      if (!Array.isArray(p) || p.length !== 3) throw new Error(`plan: ${where}: needs [x, y, height]`);
      return p.map((v) => num(v, where));
    };
    if (!Array.isArray(raw.grade.points) || raw.grade.points.length < 3) throw new Error("plan: grade: needs at least three points");
    const points = raw.grade.points.map((p, i) => triple(p, `grade, point ${i + 1}`));
    const { foundation = {}, yard } = raw.grade;
    if (yard && (!Array.isArray(yard.at) || yard.at.length !== 2)) throw new Error("plan: grade, yard: at needs two corners");
    grade = {
      points,
      at: gradeThrough(points),
      foundation: { color: String(foundation.color ?? "#a5a49e"), surface: surface(foundation.surface ?? "poured", "grade, foundation") },
      yard: yard ? { at: yard.at.flatMap((p) => pair(p, "grade, yard")), paths: (yard.paths ?? []).map((p, i) => ({ at: p.at.map((q) => pair(q, `grade, path ${i + 1}`)), color: p.color ? String(p.color) : null, surface: surface(p.surface ?? "concrete", `grade, path ${i + 1}`) })) } : null,
    };
    // What stands on the ground, such as a tree: its height counts from there.
    for (const level of levels) for (const f of level.furniture) if (f.ground) f.z += grade.at(f.at[0] + f.size[0] / 2, f.at[1] + f.size[1] / 2) + level.depth;
  }
  return { standIn: Boolean(raw.standIn), grade, north: raw.north ?? null, doors: raw.doors ?? null, trim: raw.trim ? String(raw.trim) : null, cut: raw.cut === undefined ? 4 : num(raw.cut, "cut"), levels };
}
const toFeetDefault = (feet, unit) => feet / FEET[unit];

export function inside([x, y], polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export function bounds(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** The ground a level is drawn on. Rooms marked `away`, such as a shed across the yard, have their own. */
export const levelBounds = (level) => {
  const near = level.rooms.filter((r) => !r.away);
  const roofs = level.ground === false ? level.furniture.filter((f) => f.shape === "roof" || f.shape === "slope") : [];
  return bounds([...(near.length ? near : level.rooms).flatMap((r) => r.at), ...roofs.flatMap(({ at: [x, y], size: [w, d] }) => [[x, y], [x + w, y + d]])]);
};

/** The room at a point of a level: an indoor one before an outdoor one. */
export function roomAt(level, point) {
  const hits = level.rooms.filter((r) => inside(point, r.at));
  return hits.find((r) => !r.outdoor) ?? hits[0] ?? null;
}

/** The building across the yard that something stands beside. */
const besides = (level, x, y) =>
  level.rooms.find((r) => {
    const b = bounds(r.at);
    return r.away && x > b.x0 - 3 && x < b.x1 + 3 && y > b.y0 - 3 && y < b.y1 + 3;
  }) ?? null;

/** A point well inside a room, for its label (the middle, or for an L-shape the roomiest spot). */
export function middle(room) {
  const b = bounds(room.at);
  const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  if (inside(c, room.at)) return c;
  let best = room.at[0];
  let far = -1;
  for (let i = 1; i < 12; i++)
    for (let j = 1; j < 12; j++) {
      const p = [b.x0 + ((b.x1 - b.x0) * i) / 12, b.y0 + ((b.y1 - b.y0) * j) / 12];
      if (!inside(p, room.at)) continue;
      const d = Math.min(...room.at.map((q, k) => edgeDistance(p, q, room.at[(k + 1) % room.at.length])));
      if (d > far) [far, best] = [d, p];
    }
  return best;
}
function edgeDistance([px, py], [ax, ay], [bx, by]) {
  const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2));
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
}

/** `count` spots spread evenly over a room. */
export function spread(room, count) {
  const b = bounds(room.at);
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  for (let grid = Math.max(1, Math.ceil(Math.sqrt(count))); grid < 30; grid++) {
    const cols = w >= h ? Math.max(grid, Math.ceil(count / Math.max(1, Math.round((grid * h) / w)))) : grid;
    const rows = Math.max(1, w >= h ? Math.round((cols * h) / w) : Math.ceil((cols * h) / w));
    const spots = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const p = [b.x0 + (w * (c + 0.5)) / cols, b.y0 + (h * (r + 0.5)) / rows];
        if (inside(p, room.at)) spots.push(p);
      }
    if (spots.length >= count) return Array.from({ length: count }, (_, i) => spots[Math.floor(((i + 0.5) * spots.length) / count)]);
  }
  return Array.from({ length: count }, () => middle(room));
}

/** The wall nearest to a spot: {at: the spot on its face, n: away from the wall, far: how far off it was, gap: over a door or window}. */
export function wallNear(level, [x, y]) {
  let best = null;
  for (const { from, to, length, t, openings } of level.walls) {
    const d = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const s = Math.max(0, Math.min(length, (x - from[0]) * d[0] + (y - from[1]) * d[1]));
    const p = [from[0] + d[0] * s, from[1] + d[1] * s];
    const far = Math.hypot(x - p[0], y - p[1]);
    if (best && far >= best.far) continue;
    const side = (x - from[0]) * -d[1] + (y - from[1]) * d[0] < 0 ? -1 : 1;
    const n = [-d[1] * side, d[0] * side];
    best = { at: [p[0] + n[0] * (t / 2 + 0.02), p[1] + n[1] * (t / 2 + 0.02)], n, far, gap: openings.some((o) => s > o.at && s < o.at + o.w) };
  }
  return best;
}

/** Where an opening is: its level, middle, direction along the wall, width, and the wall it is in. */
export function findOpening(plan, id) {
  for (const level of plan.levels)
    for (const wall of level.walls)
      for (const opening of wall.openings)
        if (opening.id === id) {
          const d = [(wall.to[0] - wall.from[0]) / wall.length, (wall.to[1] - wall.from[1]) / wall.length];
          const s = opening.at + opening.w / 2;
          return { level, wall, opening, d, at: [wall.from[0] + d[0] * s, wall.from[1] + d[1] * s] };
        }
  return null;
}

/**
 * A level's solid parts as quads, sorted into the room whose light falls on them ("outside" for everything else, apart from rooms marked `away`).
 * Each quad is {p: [four corners], n: normal, color, cap}; `cap` marks the cut through a wall.
 */
export function levelQuads(level, cut, wallColor = "#cfccc6", trimColor = null) {
  const groups = new Map();
  const home = levelBounds(level);
  // Far off in the yard, so drawn with the yard only.
  const afar = (x, y) => x < home.x0 - 8 || x > home.x1 + 8 || y < home.y0 - 8 || y > home.y1 + 8;
  const add = (room, quad) => {
    const key = room && (!room.outdoor || room.away) ? room.id : !room && afar(...quad.p[0]) ? "yard" : "outside";
    if (quad.wall) {
      const look = key === "outside" ? level.siding : (quad.look ?? room.walls ?? level.inside);
      quad = { ...quad, color: look?.color ?? wallColor, grain: SURFACES[look?.surface] ?? 0, wall: true };
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(quad);
  };
  const corners = level.rooms.flatMap((r) => r.at);

  for (const wall of level.walls) {
    const look = wall.inside; // this wall alone, on its room side
    const top = Math.min(cut, level.height);
    const [fx, fy] = wall.from;
    const d = [(wall.to[0] - fx) / wall.length, (wall.to[1] - fy) / wall.length];
    const n = [-d[1], d[0]];
    const half = wall.t / 2;
    const at = (s, side, z) => [fx + d[0] * s + n[0] * side, fy + d[1] * s + n[1] * side, z];
    const roomBy = (s, side) => roomAt(level, [fx + d[0] * s + n[0] * side, fy + d[1] * s + n[1] * side]);

    // Cut the wall where its height changes (openings) and where the room beside it changes.
    const stops = [-half, wall.length + half];
    for (const o of wall.openings) stops.push(o.at, o.at + o.w);
    for (const [x, y] of corners) {
      const s = (x - fx) * d[0] + (y - fy) * d[1];
      const off = Math.abs((x - fx) * n[0] + (y - fy) * n[1]);
      if (off < 1 && s > 0.05 && s < wall.length - 0.05) stops.push(s);
    }
    stops.sort((a, b) => a - b);
    const heightAt = (s) => {
      const o = wall.openings.find((q) => s > q.at && s < q.at + q.w);
      return o ? Math.min(top, o.sill) : top;
    };
    let before = 0;
    for (let i = 0; i < stops.length; i++) {
      const s0 = stops[i];
      const s1 = stops[i + 1];
      const h = s1 === undefined ? 0 : s1 - s0 < 0.001 ? before : heightAt((s0 + s1) / 2);
      if (Math.abs(h - before) > 0.001) {
        const face = h > before ? -1 : 1; // which way the exposed end looks
        const lo = Math.min(h, before);
        const hi = Math.max(h, before);
        const end = i === 0 || s1 === undefined;
        const room = roomBy(s0 + face * (end ? 0.3 : 0), end ? 0 : half + 0.3);
        add(room, { p: [at(s0, -half, lo), at(s0, half, lo), at(s0, half, hi), at(s0, -half, hi)], n: [d[0] * face, d[1] * face, 0], wall: true, look });
      }
      before = h;
      if (s1 === undefined || s1 - s0 < 0.001 || h < 0.001) continue;
      const mid = Math.max(0.05, Math.min(wall.length - 0.05, (s0 + s1) / 2));
      for (const side of [-1, 1])
        add(roomBy(mid, side * (half + 0.3)), {
          p: [at(s0, side * half, 0), at(s1, side * half, 0), at(s1, side * half, h), at(s0, side * half, h)],
          n: [n[0] * side, n[1] * side, 0],
          wall: true,
          look,
        });
      add(roomBy(mid, half + 0.3), {
        p: [at(s0, -half, h), at(s1, -half, h), at(s1, half, h), at(s0, half, h)],
        n: [0, 0, 1],
        color: wallColor,
        cap: h >= top - 0.001,
      });
    }
  }

  // Window sills and frames, and the casing of doors: trim that stands a little proud of the wall.
  const trim = trimColor ?? "#e6e3dc";
  for (const wall of level.walls) {
    const top = Math.min(cut, level.height);
    const d = [(wall.to[0] - wall.from[0]) / wall.length, (wall.to[1] - wall.from[1]) / wall.length];
    const n = [-d[1], d[0]];
    const at = (s, side, z) => [wall.from[0] + d[0] * s + n[0] * side, wall.from[1] + d[1] * s + n[1] * side, z];
    const slab = (s0, s1, a, b, z0, z1) => {
      const c = [at(s0, a, 0), at(s1, a, 0), at(s1, b, 0), at(s0, b, 0)].map(([x, y]) => [x, y]);
      const middle = at((s0 + s1) / 2, (a + b) / 2 + Math.sign(a + b) * 0.4, 0);
      const room = roomAt(level, [middle[0], middle[1]]);
      const put = (p, normal) => add(room, { p, n: normal, color: room && !room.outdoor ? trim : "#e6e3dc" });
      put(c.map((q) => [...q, z1]), [0, 0, 1]);
      const sides = [[0, 1, [-n[0], -n[1], 0]], [1, 2, [d[0], d[1], 0]], [2, 3, [n[0], n[1], 0]], [3, 0, [-d[0], -d[1], 0]]];
      for (const [i, j, normal] of sides) put([[...c[i], z0], [...c[j], z0], [...c[j], z1], [...c[i], z1]], normal);
    };
    const half = wall.t / 2;
    for (const o of wall.openings) {
      const low = o.type === "window" ? o.sill : 0;
      if (top - low < 0.4 || o.type === "gap") continue; // a gap is a way through without a door or casing
      for (const side of [-1, 1]) {
        const [a, b] = side > 0 ? [half, half + 0.07] : [-half - 0.07, -half];
        slab(o.at - 0.22, o.at, a, b, Math.max(0, low - 0.2), top);
        slab(o.at + o.w, o.at + o.w + 0.22, a, b, Math.max(0, low - 0.2), top);
        if (o.type === "window") slab(o.at - 0.3, o.at + o.w + 0.3, side > 0 ? half : -half - 0.16, side > 0 ? half + 0.16 : -half, low - 0.14, low + 0.02);
      }
      if (o.type !== "window") continue;
      const panes = Math.max(1, Math.round(o.w / 3.2)); // a wide one is several side by side
      for (let i = 0; i <= panes; i++) {
        const s = o.at + (o.w * i) / panes;
        slab(Math.max(o.at, s - 0.07), Math.min(o.at + o.w, s + 0.07), -0.07, 0.07, low, top);
      }
      slab(o.at, o.at + o.w, -0.07, 0.07, low, low + 0.12);
    }
  }

  // What a thing belongs to: the room under its middle, or the building across the yard that it is fixed to.
  const owner = (x, y) => roomAt(level, [x, y]) ?? besides(level, x, y);
  const box = (x, y, w, dpt, z0, z1, color, grain = 0) => {
    const room = owner(x + w / 2, y + dpt / 2);
    const q = (p, n) => add(room, { p, n, color, grain });
    const [X, Y] = [x + w, y + dpt];
    q([[x, y, z1], [X, y, z1], [X, Y, z1], [x, Y, z1]], [0, 0, 1]);
    q([[x, y, z0], [X, y, z0], [X, y, z1], [x, y, z1]], [0, -1, 0]);
    q([[x, Y, z0], [X, Y, z0], [X, Y, z1], [x, Y, z1]], [0, 1, 0]);
    q([[x, y, z0], [x, Y, z0], [x, Y, z1], [x, y, z1]], [-1, 0, 0]);
    q([[X, y, z0], [X, Y, z0], [X, Y, z1], [X, y, z1]], [1, 0, 0]);
  };
  // Something padded: a box whose upper edges are rounded off.
  const soft = ([x, y], [w, dpt], z0, h, color, grain) => {
    const room = owner(x + w / 2, y + dpt / 2);
    const r = Math.min(0.28, h * 0.45, w * 0.3, dpt * 0.3);
    const ring = (a) => { // the outline, `a` of the way round the edge
      const [i, c] = [r * (1 - Math.cos(a)), r * 0.7];
      const [x0, y0, x1, y1, z] = [x + i, y + i, x + w - i, y + dpt - i, z0 + h - r + r * Math.sin(a)];
      return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]].map((p) => [...p, z]);
    };
    const S = Math.SQRT1_2;
    const out = [[0, -1], [S, -S], [1, 0], [S, S], [0, 1], [-S, S], [-1, 0], [-S, -S]];
    const rings = [0, 1, 2, 3].map((k) => ring((k * Math.PI) / 6));
    const band = (low, high, up) => out.forEach(([a, b], k) => add(room, { p: [low[k], low[(k + 1) % 8], high[(k + 1) % 8], high[k]], n: [a * Math.cos(up), b * Math.cos(up), Math.sin(up)], color, grain }));
    band(rings[0].map(([a, b]) => [a, b, z0]), rings[0], 0);
    for (let k = 0; k < 3; k++) band(rings[k], rings[k + 1], ((k + 0.5) * Math.PI) / 6);
    const t = rings[3];
    for (const [a, b, c, d] of [[0, 1, 2, 7], [7, 2, 3, 6], [6, 3, 4, 5]]) add(room, { p: [t[a], t[b], t[c], t[d]], n: [0, 0, 1], color, grain });
  };
  // A gable roof: its ridge runs along the longer side.
  const roof = ([x, y], [w, dpt], z0, h, color, grain, ends) => {
    const room = owner(x + w / 2, y + dpt / 2);
    const long = w >= dpt;
    const [len, span] = long ? [w, dpt] : [dpt, w];
    const at = (a, b, z) => (long ? [x + a, y + b, z] : [x + b, y + a, z]);
    const n = (a, b, z) => (long ? [a, b, z] : [b, a, z]);
    const slope = Math.hypot(h, span / 2);
    for (const side of [0, 1])
      add(room, { p: [at(0, side * span, z0), at(len, side * span, z0), at(len, span / 2, z0 + h), at(0, span / 2, z0 + h)], n: n(0, ((side ? 1 : -1) * h) / slope, span / 2 / slope), color, grain });
    for (const end of [0, 1]) {
      const peak = at(end * len, span / 2, z0 + h);
      add(room, { p: [at(end * len, 0, z0), at(end * len, span, z0), peak, peak], n: n(end ? 1 : -1, 0, 0), color: ends?.color ?? color, grain: SURFACES[ends?.surface] ?? 0 });
    }
  };
  // A slanted roof up to where it is cut: it rises from the floor towards `up`, and that side stands open.
  const slope = ([x, y], [w, dpt], z0, h, color, grain, up) => {
    const room = owner(x + w / 2, y + dpt / 2);
    const along = up === "north" || up === "south"; // it rises along y
    const [len, run] = along ? [w, dpt] : [dpt, w];
    const back = up === "north" || up === "west";
    const at = (a, b, z) => (along ? [x + a, y + (back ? run - b : b), z] : [x + (back ? run - b : b), y + a, z]);
    const n = (a, b, z) => (along ? [a, back ? -b : b, z] : [back ? -b : b, a, z]);
    const long = Math.hypot(h, run);
    add(room, { p: [at(0, 0, z0), at(len, 0, z0), at(len, run, z0 + h), at(0, run, z0 + h)], n: n(0, -h / long, run / long), color, grain });
    add(room, { p: [at(0, run, z0), at(len, run, z0), at(len, run, z0 + h), at(0, run, z0 + h)], n: n(0, 1, 0), color: "#a08a68" });
    for (const end of [0, 1]) add(room, { p: [at(end * len, 0, z0), at(end * len, run, z0), at(end * len, run, z0 + h), at(end * len, run, z0 + h)], n: n(end ? 1 : -1, 0, 0), color: level.siding?.color ?? color, grain: SURFACES[level.siding?.surface] ?? 0 });
  };
  // A tank, standing.
  const round = ([x, y], [w, dpt], z0, z1, color, grain) => {
    const room = owner(x + w / 2, y + dpt / 2);
    const at = (k, z) => [x + (w / 2) * (1 + Math.cos((k * Math.PI) / 8)), y + (dpt / 2) * (1 + Math.sin((k * Math.PI) / 8)), z];
    for (let k = 0; k < 16; k++) {
      const turn = ((k + 0.5) * Math.PI) / 8;
      add(room, { p: [at(k, z0), at(k + 1, z0), at(k + 1, z1), at(k, z1)], n: [Math.cos(turn), Math.sin(turn), 0], color, grain });
      const middle = [x + w / 2, y + dpt / 2, z1];
      add(room, { p: [at(k, z1), at(k + 1, z1), middle, middle], n: [0, 0, 1], color });
    }
  };
  // A shrub: a rough dome of leaves.
  const bush = ([x, y], [w, dpt], z0, h, color) => {
    const room = owner(x + w / 2, y + dpt / 2);
    const rough = (k, j) => 1 + 0.16 * Math.sin(k * 2.3 + j * 4.1 + x) * (j < 4 ? 1 : 0);
    const at = (k, j) => {
      const up = (j / 4) * (Math.PI / 2);
      const wide = Math.cos(up) * rough(k % 10, j);
      return [x + (w / 2) * (1 + wide * Math.cos((k * Math.PI) / 5)), y + (dpt / 2) * (1 + wide * Math.sin((k * Math.PI) / 5)), z0 + h * Math.sin(up) * rough(k % 10, j)];
    };
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 10; k++) {
        const [turn, up] = [((k + 0.5) * Math.PI) / 5, ((j + 0.5) * Math.PI) / 8];
        add(room, { p: [at(k, j), at(k + 1, j), at(k + 1, j + 1), at(k, j + 1)], n: [Math.cos(turn) * Math.cos(up), Math.sin(turn) * Math.cos(up), Math.sin(up)], color, grain: SURFACES.grass });
      }
  };
  // A tree: its trunk and a rough round crown, or for a pine three cones.
  const turns = (k, n) => [Math.cos((k * 2 * Math.PI) / n), Math.sin((k * 2 * Math.PI) / n)];
  const rings = (key, cx, cy, list, n, color, grain, heart = 0) => {
    for (let j = 1; j < list.length; j++)
      for (let k = 0; k < n; k++) {
        const at = ([r, z], i) => {
          const rough = r ? 1 + 0.13 * Math.sin((i % n) * 2.7 + z * 1.3 + cx) : 1;
          const [c, s] = turns(i, n);
          return [cx + r * rough * c, cy + r * rough * s, z];
        };
        const [c, s] = turns(k + 0.5, n);
        const [[r0, z0], [r1, z1]] = [list[j - 1], list[j]];
        const l = Math.hypot(z1 - z0, r0 - r1) || 1;
        const p = [at(list[j - 1], k), at(list[j - 1], k + 1), at(list[j], k + 1), at(list[j], k)];
        const round = heart && p.map(([x, y, z]) => {
          const far = Math.hypot(x - cx, y - cy, z - heart) || 1;
          return [(x - cx) / far, (y - cy) / far, (z - heart) / far];
        });
        quad(key, { p, of: `${cx},${cy}`, ...(round && { ns: round }), n: [(c * (z1 - z0)) / l, (s * (z1 - z0)) / l, (r0 - r1) / l], color, grain });
      }
  };
  const quad = (key, q) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(q);
  };
  const tree = ({ at: [x, y], size: [w, dpt], z, h, color, shape }) => {
    const [cx, cy, r] = [x + w / 2, y + dpt / 2, Math.min(w, dpt) / 2];
    const key = afar(cx, cy) ? "trees" : "outside";
    rings(key, cx, cy, [[Math.max(0.12, h * 0.022), z - 0.5], [Math.max(0.1, h * 0.016), z + h * 0.35]], 6, "#6a5543", 0);
    if (shape === "pine") for (const [low, high, wide] of [[0.08, 0.5, 1], [0.34, 0.76, 0.74], [0.6, 1, 0.46]]) rings(key, cx, cy, [[0, z + h * (low + 0.04)], [r * wide, z + h * low], [0, z + h * high]], 9, color, SURFACES.grass);
    else rings(key, cx, cy, [[0, 0.24], [0.62, 0.27], [0.95, 0.43], [1, 0.58], [0.8, 0.8], [0.42, 0.95], [0, 1]].map(([a, b]) => [a * r, z + h * b]), 10, color, SURFACES.grass, z + h * 0.55);
  };
  for (const f of level.furniture) {
    if (f.shape === "tree" || f.shape === "pine") {
      tree(f);
      continue;
    }
    const grain = SURFACES[f.surface] ?? 0;
    if (f.shape === "roof") roof(f.at, f.size, f.z, f.h, f.color, grain, f.ends);
    else if (f.shape === "slope") slope(f.at, f.size, f.z, f.h, f.color, grain, f.up);
    else if (f.shape === "round") round(f.at, f.size, f.z, f.z + f.h, f.color, grain);
    else if (f.shape === "soft") soft(f.at, f.size, f.z, f.h, f.color, grain);
    else if (f.shape === "bush") bush(f.at, f.size, f.z, f.h, f.color);
    else box(f.at[0], f.at[1], f.size[0], f.size[1], f.z, f.z + f.h, f.color, grain);
  }
  for (const s of level.stairs) {
    const along = s.up === "north" || s.up === "south" ? 1 : 0;
    const run = s.size[along] / s.steps;
    for (let i = 0; i < s.steps; i++) {
      const k = s.up === "north" || s.up === "west" ? s.steps - 1 - i : i;
      const pos = [s.at[0], s.at[1]];
      pos[along] += run * k;
      const size = [s.size[0], s.size[1]];
      size[along] = run;
      // Stairs going up stop at the cut; the ones that lead down are drawn flat, shaded step by step.
      const h = s.down ? 0.06 : Math.min(((i + 1) / s.steps) * (s.rise ?? level.height), cut - 0.1);
      box(pos[0], pos[1], size[0], size[1], s.open ? Math.max(0, h - 0.14) : 0, h, s.down ? (i % 2 ? "#5d5146" : "#6b5e51") : (s.color ?? "#96795a"));
    }
  }
  return groups;
}

/**
 * Soft shade on the floor where walls and larger things stand, sorted by the room it lies in. Each piece is four corners,
 * the first two dark and the last two clear.
 */
export function levelShade(level) {
  const out = [];
  const put = (a, b, n, reach, dark) => {
    const [x, y] = [(a[0] + b[0]) / 2 + n[0] * 0.3, (a[1] + b[1]) / 2 + n[1] * 0.3];
    const room = roomAt(level, [x, y]) ?? besides(level, x, y);
    out.push({ room, dark, z: room?.outdoor ? 0.0 : 0.05, p: [a, b, [b[0] + n[0] * reach, b[1] + n[1] * reach], [a[0] + n[0] * reach, a[1] + n[1] * reach]] });
  };
  for (const wall of level.walls) {
    const d = [(wall.to[0] - wall.from[0]) / wall.length, (wall.to[1] - wall.from[1]) / wall.length];
    let s = 0;
    const solid = [];
    for (const o of wall.openings) {
      if (o.type === "window") continue;
      if (o.at - s > 0.05) solid.push([s, o.at]);
      s = o.at + o.w;
    }
    if (wall.length - s > 0.05) solid.push([s, wall.length]);
    for (const [s0, s1] of solid)
      for (const side of [-1, 1]) {
        const n = [-d[1] * side, d[0] * side];
        const at = (q) => [wall.from[0] + d[0] * q + (n[0] * wall.t) / 2, wall.from[1] + d[1] * q + (n[1] * wall.t) / 2];
        put(at(s0), at(s1), n, 1.5, 0.34);
      }
  }
  for (const f of level.furniture) {
    if (f.z > 0.4 || f.h < 0.5 || ["roof", "bush", "slope", "tree", "pine"].includes(f.shape) || Math.min(...f.size) < 0.5) continue;
    const [x0, y0, x1, y1] = [f.at[0], f.at[1], f.at[0] + f.size[0], f.at[1] + f.size[1]];
    const reach = Math.min(1, 0.3 + f.h * 0.2);
    for (const [a, b, n] of [[[x0, y0], [x1, y0], [0, -1]], [[x1, y0], [x1, y1], [1, 0]], [[x1, y1], [x0, y1], [0, 1]], [[x0, y1], [x0, y0], [-1, 0]]]) put(a, b, n, reach, 0.36);
  }
  return out;
}
