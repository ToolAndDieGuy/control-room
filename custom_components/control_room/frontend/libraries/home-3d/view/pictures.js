// What a home's own pictures for the realistic look (view/realistic.js) say about its rooms and lamps.

const NEAR = 6; // feet: a light this close to where a lamp was drawn is that lamp

/** Which of the home's lights work each lamp in the pictures: the nearest one in the same rooms. */
export function lampsOf(index, placed) {
  const out = new Map(Object.keys(index.lamps ?? {}).map((name) => [name, []]));
  for (const d of placed) {
    if (d.kind !== "light" || !d.at) continue;
    const near = Object.entries(index.lamps ?? {})
      .filter(([, lamp]) => lamp.room === d.room)
      .map(([name, lamp]) => [name, Math.hypot(lamp.at[0] - d.at[0], lamp.at[1] - d.at[1])])
      .sort((a, b) => a[1] - b[1])[0];
    if (near && near[1] <= NEAR) out.get(near[0]).push(d.entity);
  }
  return out;
}

/** The list of rooms, or why it can't be used. */
export function readIndex(raw) {
  const rooms = raw?.rooms;
  if (!rooms || typeof rooms !== "object" || !Object.values(rooms).every((r) => Array.isArray(r) && r.length)) throw new Error("index.json lists no rooms");
  if (!Object.keys(rooms).every((id) => /^[a-z0-9_]+$/i.test(id))) throw new Error("index.json: a picture's name may only have letters, digits and _");
  return { rooms, lamps: raw.lamps ?? {}, open: raw.open ?? [] };
}
