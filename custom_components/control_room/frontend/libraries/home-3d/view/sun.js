// The real sun: where it stands over the plan, and where it falls through the windows. No DOM and no three.js here.
import { roomAt } from "./plan.js";

const HEAD = 6.7; // feet: the top of a usual window or sliding door

/**
 * The sun over the plan: {to: [x, y, z] towards it, height (degrees), strength 0 to 1, color [r, g, b]}, or null when it is
 * down. Without the plan's `north` it still colours the day, but has no direction.
 */
export function sunOver(plan, state, cloud = 0) {
  const { elevation, azimuth } = state?.attributes ?? {};
  if (!Number.isFinite(elevation) || elevation <= 0) return null;
  const k = Math.min(1, elevation / 28);
  const color = [1, 0.62 + 0.33 * k, 0.32 + 0.54 * k]; // low sun is orange
  const strength = Math.min(1, elevation / 9) * (1 - 0.9 * Math.min(1, cloud));
  if (plan.north === null || !Number.isFinite(azimuth)) return { to: null, height: elevation, strength, color };
  const turn = ((azimuth - plan.north) * Math.PI) / 180;
  const up = (elevation * Math.PI) / 180;
  return { to: [Math.sin(turn) * Math.cos(up), -Math.cos(turn) * Math.cos(up), Math.sin(up)], height: elevation, strength, color };
}

/** Cut a shape to what lies inside a convex one. */
export function clip(shape, convex) {
  const area = convex.reduce((s, [x, y], i) => s + x * convex[(i + 1) % convex.length][1] - convex[(i + 1) % convex.length][0] * y, 0);
  let out = shape;
  for (let i = 0; i < convex.length && out.length; i++) {
    const a = convex[i];
    const b = convex[(i + 1) % convex.length];
    const side = ([x, y]) => ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) * Math.sign(area);
    const next = [];
    out.forEach((p, j) => {
      const q = out[(j + 1) % out.length];
      const [sp, sq] = [side(p), side(q)];
      if (sp >= 0) next.push(p);
      if (sp >= 0 !== sq >= 0) next.push([p[0] + ((q[0] - p[0]) * sp) / (sp - sq), p[1] + ((q[1] - p[1]) * sp) / (sp - sq)]);
    });
    out = next;
  }
  return out;
}

/** The patches of sunlight on a level's floors: [{room, at: corners}]. */
export function sunbeams(level, sun) {
  if (!sun?.to) return [];
  const flat = Math.hypot(sun.to[0], sun.to[1]);
  if (sun.to[2] < 0.02 || flat < 0.02) return [];
  const reach = Math.min(flat / sun.to[2], 8); // feet along the floor for each foot of height
  const along = [(-sun.to[0] / flat) * reach, (-sun.to[1] / flat) * reach];
  const out = [];
  for (const wall of level.walls) {
    const d = [(wall.to[0] - wall.from[0]) / wall.length, (wall.to[1] - wall.from[1]) / wall.length];
    for (const o of wall.openings) {
      if (o.type !== "window" && o.type !== "slider") continue;
      const at = (s) => [wall.from[0] + d[0] * s, wall.from[1] + d[1] * s];
      const c = at(o.at + o.w / 2);
      const beside = [1, -1].map((s) => roomAt(level, [c[0] - d[1] * s * (wall.t / 2 + 0.4), c[1] + d[0] * s * (wall.t / 2 + 0.4)]));
      const within = beside.map((r) => Boolean(r && !r.outdoor));
      if (within[0] === within[1]) continue; // between two rooms, or two yards
      const s = within[0] ? 1 : -1;
      const room = beside[within[0] ? 0 : 1];
      if (along[0] * -d[1] * s + along[1] * d[0] * s <= 0.02) continue; // the sun is behind this wall
      const [a, b] = [at(o.at), at(o.at + o.w)];
      const land = (p, z) => [p[0] + along[0] * z, p[1] + along[1] * z];
      const shape = clip(room.at, [land(a, o.sill), land(b, o.sill), land(b, HEAD), land(a, HEAD)]);
      if (shape.length > 2) out.push({ room: room.id, at: shape });
    }
  }
  return out;
}
