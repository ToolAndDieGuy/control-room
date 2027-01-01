// What the drawer on the right holds: readings of the home, and what works the whole home. No DOM here.
// `drawer` in the card's configuration is a list, in the order it is shown:
//   summary | attention | todo | talk | rooms     the parts the card makes itself
//   {entity: sensor.x, name, icon, graph: true}   one reading, or a button for a scene, a script or a helper
//   {card: {type: ...}}                           any dashboard card
export const PARTS = { summary: "Summary", attention: "Needs attention", todo: "To do", talk: "Speak to the home", rooms: "Rooms" };
export const USUAL = ["summary", "attention", "todo", "talk", "rooms"];
const ENTITY = /^[a-z_]+\.[a-z0-9_]+$/;

export function readDrawer(raw) {
  if (raw === undefined || raw === null) return USUAL.map((part) => ({ part }));
  if (!Array.isArray(raw)) throw new Error("drawer: must be a list");
  return raw.map((x, i) => {
    if (typeof x === "string" && Object.hasOwn(PARTS, x)) return { part: x };
    if (x?.entity && ENTITY.test(x.entity)) return { ...x };
    if (x?.card && typeof x.card.type === "string") return { card: x.card };
    throw new Error(`drawer: entry ${i + 1} must be one of ${Object.keys(PARTS).join(", ")}, or have an entity or a card`);
  });
}

const PRESS = new Set(["scene", "script", "button", "input_button", "automation"]);
const SWITCH = new Set(["switch", "input_boolean", "light", "fan", "siren", "humidifier"]);
/** How an entity shows in the drawer: a button, a switch or a reading. */
export const drawnAs = (id) => (PRESS.has(id.split(".")[0]) ? "button" : SWITCH.has(id.split(".")[0]) ? "switch" : "reading");

/** A small line through the readings: an SVG path in a box of `w` by `h`. */
export function sparkline(points, w = 120, h = 28) {
  const list = (points ?? []).map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p.t, Number(p.s)])).filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v));
  if (list.length < 2) return "";
  const [t0, t1] = [list[0][0], list.at(-1)[0]];
  const vs = list.map((p) => p[1]);
  const [low, high] = [Math.min(...vs), Math.max(...vs)];
  return list.map(([t, v], i) => `${i ? "L" : "M"}${(((t - t0) / (t1 - t0 || 1)) * w).toFixed(1)},${(h - 2 - ((v - low) / (high - low || 1)) * (h - 4)).toFixed(1)}`).join("");
}
