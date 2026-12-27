// A chain of layers, each needing the ones before it: where a failure starts, and what only fails because of it. Pure.

import { rank } from "../kit/levels.js";
import { itemsFor } from "./alarms.js";

/** Each layer with its alarms: {name, icon, page, level, items, state: "ok" | "advisory" | "start" | "because" | "own"}. */
export function chain(layers, active) {
  const out = layers.map((layer, index) => {
    const mine = itemsFor(active, { page: layer.page && !layer.alarms?.length ? layer.page : null, systems: layer.alarms });
    return { ...layer, index, level: mine.level, items: mine.items };
  });
  // the first layer that's really in trouble is where to start; the ones after it may only be suffering from it
  const start = out.findIndex((layer) => rank(layer.level) >= rank("warning"));
  for (const layer of out) {
    const loud = rank(layer.level) >= rank("warning");
    if (!loud) layer.role = layer.level === "advisory" ? "advisory" : "ok";
    else if (layer.index === start) layer.role = "start";
    // an alarm further on is probably the first one's doing when that one is an alarm too; a mere warning brings nothing down
    else layer.role = out[start].level === "alarm" ? "because" : "own";
  }
  return { layers: out, start: start < 0 ? null : out[start], because: out.filter((layer) => layer.role === "because") };
}
