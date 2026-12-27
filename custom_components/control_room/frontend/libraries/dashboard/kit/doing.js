// What a button on a line can do, as the forms offer it (core/commands.js knows how for each kind of entity).

export const TO_OPTIONS = [
  ["off", "Turn it off"],
  ["on", "Turn it on"],
  ["toggle", "Switch it"],
  ["press", "Press it"],
  ["run", "Run it"],
  ["lock", "Lock it"],
  ["close", "Close it"],
  ["open", "Open it"],
  ["stop", "Stop it"],
  ["reset", "Reset it"],
];

/** The usual thing to do with an entity when nobody chose. */
export function usualTo(entity) {
  const domain = String(entity).split(".")[0];
  if (domain === "button" || domain === "input_button") return "press";
  if (domain === "script" || domain === "scene" || domain === "automation") return "run";
  if (domain === "lock") return "lock";
  if (domain === "cover" || domain === "valve") return "close";
  if (domain === "counter") return "reset";
  return "off";
}
