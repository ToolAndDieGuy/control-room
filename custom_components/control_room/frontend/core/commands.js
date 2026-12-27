// What to ask Home Assistant for, and how to tell that it happened. Pure: the control service sends it, the cards
// say what's going on with its words.
//
//   commandFor(state, "off")            -> { action: "light.turn_off", doing: "Turning off", expect: {...}, ... }
//   commandFor(state, "set", 68)        -> a helper's number, a select's option, a thermostat's target ...
//   isMet(expect, state, before)        -> has it happened?
//
// expect: { states: [...] } | { attribute, value } | { value } | { changed: true } | null (nothing to wait for)
//         | { on: true, attribute, contains }: on, and (when given) with that in the attribute: "plays the thunderstorm"
// moving: states on the way there (opening, locking): it's working, so the wait for the end is longer (finishMs)

const ON_OFF = new Set([
  "light",
  "switch",
  "fan",
  "input_boolean",
  "automation",
  "siren",
  "humidifier",
  "remote",
  "group",
  "media_player",
  "climate",
  "water_heater",
  "script",
]);
const OFF_STATES = new Set(["off", "standby", "idle", "unavailable", "unknown", "closed", "locked", "docked", "paused", "none", "0", ""]);
const domainOf = (id) => String(id ?? "").split(".")[0];

/** Is this running, open, playing, unlocked: the thing its button would end? */
export function isOn(state) {
  if (!state) return false;
  const domain = domainOf(state.entity_id);
  const now = state.state;
  if (now === "unavailable" || now === "unknown") return false;
  if (domain === "media_player") return ["on", "playing", "buffering"].includes(now);
  if (domain === "cover" || domain === "valve") return now !== "closed";
  if (domain === "lock") return now !== "locked";
  if (domain === "climate" || domain === "water_heater") return now !== "off";
  if (domain === "vacuum" || domain === "lawn_mower") return ["cleaning", "returning", "mowing", "on"].includes(now);
  if (domain === "timer") return now === "active";
  if (domain === "person" || domain === "device_tracker") return now === "home";
  // "Standby" is as off as "standby", and so is a reading of 0.0
  return !OFF_STATES.has(String(now).toLowerCase()) && !(String(now).trim() !== "" && Number(now) === 0);
}

const cmd = (action, doing, expect, extra = {}) => ({
  action,
  data: {},
  doing,
  expect,
  moving: [],
  timeoutMs: 8000,
  finishMs: 8000,
  ...extra,
});

/** Turn a wish ("off", "lock", "open", "press", "run", "set") into a command for this entity; null when it makes no sense. */
export function commandFor(state, to, value) {
  const id = state?.entity_id;
  const domain = domainOf(id);
  let want = to;
  if (want === "toggle") {
    const on = isOn(state);
    if (domain === "lock") want = on ? "lock" : "unlock";
    else if (domain === "cover" || domain === "valve") want = on ? "close" : "open";
    else if (domain === "button" || domain === "input_button") want = "press";
    else if (domain === "scene") want = "run";
    else want = on ? "off" : "on";
  }
  switch (want) {
    case "on":
    case "off": {
      if (domain === "scene") return want === "on" ? commandFor(state, "run") : null;
      if (domain === "cover" || domain === "valve") return commandFor(state, want === "on" ? "open" : "close");
      if (domain === "script" && want === "on") return commandFor(state, "run");
      if (domain === "vacuum") return commandFor(state, want === "on" ? "start" : "return");
      if (!ON_OFF.has(domain)) return null;
      const doing = want === "on" ? "Turning on" : "Turning off";
      if (domain === "media_player")
        return cmd(`media_player.turn_${want}`, doing, { states: want === "off" ? ["off", "standby", "idle"] : ["on", "idle", "playing", "paused"] });
      if (domain === "climate" || domain === "water_heater")
        return cmd(`${domain}.turn_${want}`, doing, want === "off" ? { states: ["off"] } : { notStates: ["off"] }, { timeoutMs: 30000 });
      return cmd(`${domain}.turn_${want}`, doing, { states: [want] });
    }
    case "stop":
      if (domain === "media_player") return cmd("media_player.media_stop", "Stopping", { notStates: ["playing", "buffering"] });
      if (domain === "cover") return cmd("cover.stop_cover", "Stopping", { notStates: ["opening", "closing"] });
      return null;
    case "lock":
    case "unlock":
      if (domain !== "lock") return null;
      return cmd(`lock.${want}`, want === "lock" ? "Locking" : "Unlocking", { states: [`${want}ed`] }, {
        moving: [`${want}ing`],
        timeoutMs: 15000,
        finishMs: 25000,
      });
    case "open":
    case "close": {
      if (domain !== "cover" && domain !== "valve") return null;
      const end = want === "open" ? "open" : "closed";
      return cmd(`${domain}.${want}_${domain}`, want === "open" ? "Opening" : "Closing", { states: [end] }, {
        moving: [want === "open" ? "opening" : "closing"],
        timeoutMs: 12000, // some openers beep for ten seconds before they move
        finishMs: 90000,
      });
    }
    case "press":
      if (domain !== "button" && domain !== "input_button") return null;
      return cmd(`${domain}.press`, "Sending", { changed: true }, { timeoutMs: 5000 });
    case "run":
      if (domain === "scene") return cmd("scene.turn_on", "Setting", { changed: true }, { timeoutMs: 5000 });
      if (domain === "script") return cmd("script.turn_on", "Starting", { ran: true }, { timeoutMs: 5000, ...(value && typeof value === "object" ? { data: { variables: value } } : {}) });
      if (domain === "automation") return cmd("automation.trigger", "Running", { ran: true }, { timeoutMs: 5000 });
      if (domain === "button" || domain === "input_button") return commandFor(state, "press");
      return null;
    case "start":
      if (domain === "vacuum") return cmd("vacuum.start", "Starting", { states: ["cleaning"] }, { timeoutMs: 20000 });
      if (domain === "timer") return cmd("timer.start", "Starting", { states: ["active"] });
      return null;
    case "return":
      if (domain === "vacuum") return cmd("vacuum.return_to_base", "Returning", { states: ["returning", "docked"] }, { timeoutMs: 20000 });
      return null;
    case "cancel":
      if (domain === "timer") return cmd("timer.cancel", "Cancelling", { states: ["idle"] });
      return null;
    case "reset":
      if (domain === "counter") return cmd("counter.reset", "Resetting", { changed: true });
      return null;
    case "install":
      if (domain !== "update") return null;
      return cmd("update.install", "Starting", { installing: true }, { timeoutMs: 30000 });
    case "skip":
      if (domain !== "update") return null;
      return cmd("update.skip", "Skipping", { states: ["off"] });
    case "set":
      return setCommand(state, domain, value);
    default:
      return null;
  }
}

function setCommand(state, domain, value) {
  switch (domain) {
    case "input_number":
    case "number":
      return cmd(`${domain}.set_value`, "Setting", { value: Number(value) }, { data: { value: Number(value) } });
    case "counter":
      return cmd("counter.set_value", "Setting", { value: Number(value) }, { data: { value: Number(value) } });
    case "input_select":
    case "select":
      return cmd(`${domain}.select_option`, "Setting", { states: [String(value)] }, { data: { option: String(value) } });
    case "input_text":
    case "text":
      return cmd(`${domain}.set_value`, "Setting", { states: [String(value)] }, { data: { value: String(value) } });
    case "input_datetime":
      // value: { time: "13:00" } | { date: "2027-11-01" } | both
      return cmd("input_datetime.set_datetime", "Setting", { changed: true, or: { startsWith: datetimeText(value) } }, { data: { ...value } });
    case "light":
      return cmd("light.turn_on", "Dimming", { states: ["on"] }, { data: { brightness_pct: Number(value) } });
    case "fan":
      return cmd("fan.set_percentage", "Setting", { attribute: "percentage", value: Number(value), near: 20 }, { data: { percentage: Number(value) } });
    case "cover":
      return cmd("cover.set_cover_position", "Moving", { attribute: "current_position", value: Number(value), near: 3 }, {
        data: { position: Number(value) },
        moving: ["opening", "closing"],
        timeoutMs: 12000,
        finishMs: 90000,
      });
    case "media_player":
      return cmd("media_player.volume_set", "Setting", { attribute: "volume_level", value: Number(value), near: 0.03 }, { data: { volume_level: Number(value) } });
    case "climate":
    case "water_heater": {
      // value: a number (the target), { low, high }, or { mode | fan | preset }
      if (value && typeof value === "object") {
        if ("mode" in value) {
          const [action, data] =
            domain === "climate" ? ["climate.set_hvac_mode", { hvac_mode: value.mode }] : ["water_heater.set_operation_mode", { operation_mode: value.mode }];
          return cmd(action, "Setting", { states: [value.mode] }, { data, timeoutMs: 30000 });
        }
        if ("fan" in value)
          return cmd("climate.set_fan_mode", "Setting", { attribute: "fan_mode", value: value.fan }, { data: { fan_mode: value.fan }, timeoutMs: 30000 });
        if ("preset" in value)
          return cmd("climate.set_preset_mode", "Setting", { attribute: "preset_mode", value: value.preset }, { data: { preset_mode: value.preset }, timeoutMs: 30000 });
        return cmd("climate.set_temperature", "Setting", { attribute: "target_temp_low", value: value.low, near: 0.3 }, {
          data: { target_temp_low: value.low, target_temp_high: value.high },
          timeoutMs: 30000,
        });
      }
      return cmd(`${domain}.set_temperature`, "Setting", { attribute: "temperature", value: Number(value), near: 0.3 }, {
        data: { temperature: Number(value) },
        timeoutMs: 30000,
      });
    }
    default:
      return null;
  }
}

const datetimeText = (value = {}) => [value.date, value.time].filter(Boolean).join(" ");
const stamp = (state) => state?.last_updated ?? state?.last_changed ?? "";
const near = (a, b, within = 1e-6) => Number.isFinite(Number(a)) && Math.abs(Number(a) - Number(b)) <= within;

/** Has what the command expects happened? `before` is the entity as it was when the command was sent. */
export function isMet(expect, state, before) {
  if (!expect) return true;
  if (!state) return false;
  if (expect.states) return expect.states.includes(state.state);
  if (expect.notStates) return !expect.notStates.includes(state.state) && state.state !== "unavailable";
  if (expect.on !== undefined) {
    const says = String(state.attributes?.[expect.attribute] ?? "").toLowerCase();
    return (isOn(state) && says.includes(String(expect.contains ?? "").toLowerCase())) === expect.on;
  }
  if (expect.attribute !== undefined) {
    const now = state.attributes?.[expect.attribute];
    return expect.near !== undefined ? near(now, expect.value, expect.near) : now === expect.value;
  }
  if (expect.ran)
    return state.state === "on" && before?.state !== "on" ? true : (state.attributes?.last_triggered ?? null) !== (before?.attributes?.last_triggered ?? null);
  if (expect.installing) return state.state === "off" || Boolean(state.attributes?.in_progress);
  if (expect.value !== undefined) return near(state.state, expect.value);
  if (expect.changed) return stamp(state) !== stamp(before) || Boolean(expect.or?.startsWith && String(state.state).startsWith(expect.or.startsWith));
  return true;
}
