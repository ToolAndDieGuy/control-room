// What a device can do, read from what Home Assistant says about it: what a tap does, and the controls in its menu.
// No DOM here. A command is {to, value} (Control Room knows how) or {action, data, expect} (an action of Home Assistant's own).

const domainOf = (id) => id.split(".")[0];
const OFFLINE = new Set(["unavailable", "unknown"]);
const TOGGLES = new Set(["light", "switch", "fan", "input_boolean", "siren", "humidifier", "automation", "remote"]);
const words = (v) => {
  const t = String(v).replace(/_/g, " ").trim();
  return { heat_cool: "Heat or cool", fan_only: "Fan only" }[v] ?? (t ? t[0].toUpperCase() + t.slice(1) : t);
};
export const TAPS = [
  { id: "", name: "What's usual for it" },
  { id: "toggle", name: "Switch it right away" },
  { id: "ask", name: "Ask first" },
  { id: "menu", name: "Open its menu" },
];

/**
 * What a tap does: {to, label, ask} or null when there is nothing to switch (its menu opens instead). `ask` puts the question on
 * the screen first: for what lets someone in, or moves something heavy.
 */
export function tapOf(device, state) {
  if (!state || OFFLINE.has(state.state) || device.tap === "menu") return null;
  const domain = domainOf(device.entity);
  const s = state.state;
  const f = Number(state.attributes?.supported_features ?? 0);
  const does = (to, label, ask = false) => ({ to, label, ask: device.tap === "toggle" ? false : Boolean(ask || device.confirm || device.tap === "ask") });
  if (TOGGLES.has(domain)) return s === "on" ? does("off", "Turn off", ["machine", "power"].includes(device.kind)) : does("on", "Turn on");
  switch (domain) {
    case "lock":
      return s === "locked" ? does("unlock", "Unlock", true) : ["unlocked", "open"].includes(s) ? does("lock", "Lock") : null;
    case "cover":
    case "valve": {
      const heavy = domain === "valve" || ["garage", "door"].includes(device.kind) || ["garage", "gate", "door"].includes(state.attributes?.device_class);
      if (domain === "cover" && ["opening", "closing"].includes(s)) return f & 8 ? { to: "stop", label: "Stop", ask: false } : null;
      return s === "closed" ? does("open", "Open", heavy) : does("close", "Close", heavy);
    }
    case "media_player":
      if (["playing", "buffering"].includes(s)) return f & 1 || !f ? does("pause", "Pause") : f & 4096 ? does("stop", "Stop") : null;
      if (s === "paused") return does("play", "Play");
      return ["off", "standby"].includes(s) && f & 128 ? does("on", "Turn on") : null;
    case "scene":
    case "script":
      return does("run", domain === "scene" ? "Set the scene" : "Run");
    case "button":
    case "input_button":
      return does("press", "Press");
    case "vacuum":
      return s === "cleaning" ? does("return", "Send it back") : does("start", "Start", true);
    default:
      return null; // a thermostat or a sensor: a tap never changes it
  }
}

const media = (to, states) => ({ action: `media_player.media_${to}`, expect: states ? { states } : null });
/** play and pause aren't among Control Room's own words. */
export const commandOf = (to, value) =>
  to === "play" ? media("play", ["playing", "buffering"]) : to === "pause" ? media("pause", ["paused", "idle", "off"]) : { to, value };

const pick = (id, label, options, now, send) => (options?.length > 1 ? [{ type: "choice", id, label, now, options: options.map((v) => ({ value: v, label: words(v) })), send }] : []);
const range = (id, label, now, send, more = {}) => ({ type: "range", id, label, now, min: 0, max: 100, step: 1, unit: "%", send, ...more });

/** The colours offered as swatches: whites by their warmth, then hues. */
export const HUES = [["Red", 0], ["Orange", 28], ["Yellow", 52], ["Green", 120], ["Teal", 175], ["Blue", 228], ["Purple", 275], ["Pink", 325]];

/** The controls of a device's menu, in order. */
export function abilities(device, state) {
  if (!state || OFFLINE.has(state.state)) return [];
  const a = state.attributes ?? {};
  const s = state.state;
  const f = Number(a.supported_features ?? 0);
  const on = s === "on";
  const out = [];
  switch (domainOf(device.entity)) {
    case "light": {
      const modes = a.supported_color_modes ?? [];
      if (modes.some((m) => m !== "onoff")) out.push(range("brightness", "Brightness", on ? Math.max(1, Math.round((a.brightness ?? 255) / 2.55)) : 0, (v) => (v ? { to: "set", value: v } : { to: "off" })));
      if (modes.includes("color_temp")) {
        const [min, max] = [a.min_color_temp_kelvin ?? 2000, a.max_color_temp_kelvin ?? 6500];
        out.push(range("warmth", "Warm to cool", a.color_temp_kelvin ?? Math.round((min + max) / 2), (v) => ({ action: "light.turn_on", data: { color_temp_kelvin: v } }), { min, max, step: 50, unit: " K", look: "warmth", unset: a.color_temp_kelvin == null }));
      }
      if (modes.some((m) => ["hs", "rgb", "rgbw", "rgbww", "xy"].includes(m)))
        out.push({ type: "color", id: "color", label: "Color", now: on && ["hs", "rgb", "rgbw", "rgbww", "xy"].includes(a.color_mode) && a.hs_color?.[1] > 15 ? a.hs_color[0] : null, send: (hue) => ({ action: "light.turn_on", data: { hs_color: [hue, 100] } }) });
      if (f & 4) out.push(...pick("effect", "Effect", a.effect_list, a.effect, (v) => ({ action: "light.turn_on", data: { effect: v } })));
      break;
    }
    case "fan":
      if (f & 1 || Number.isFinite(a.percentage)) {
        const step = a.percentage_step ?? 1;
        const speeds = Math.round(100 / step);
        const now = on ? Math.round(a.percentage ?? 0) : 0;
        const send = (v) => (v ? { to: "set", value: v } : { to: "off" });
        if (speeds >= 2 && speeds <= 6) {
          const names = speeds === 3 ? ["Low", "Medium", "High"] : Array.from({ length: speeds }, (_, i) => String(i + 1));
          const values = names.map((_, i) => Math.round((i + 1) * step));
          out.push({ type: "choice", id: "speed", label: "Speed", now: values.find((v) => Math.abs(v - now) < step / 2), options: names.map((label, i) => ({ value: values[i], label })), send });
        } else out.push(range("speed", "Speed", now, send, { step }));
      }
      if (f & 8) out.push(...pick("preset", "Preset", a.preset_modes, a.preset_mode, (v) => ({ action: "fan.set_preset_mode", data: { preset_mode: v } })));
      if (f & 4) out.push({ type: "choice", id: "direction", label: "Direction", now: a.direction, options: [{ value: "forward", label: "Down" }, { value: "reverse", label: "Up" }], send: (v) => ({ action: "fan.set_direction", data: { direction: v }, expect: { attribute: "direction", value: v } }) });
      if (f & 2) out.push({ type: "choice", id: "oscillate", label: "Swing", now: Boolean(a.oscillating), options: [{ value: false, label: "Off" }, { value: true, label: "On" }], send: (v) => ({ action: "fan.oscillate", data: { oscillating: v }, expect: { attribute: "oscillating", value: v } }) });
      break;
    case "media_player": {
      const live = !["off", "standby", "unavailable"].includes(s);
      const keys = [];
      if (f & 16 && live) keys.push({ icon: "prev", label: "Previous", command: media("previous_track") });
      if (s === "playing" || s === "buffering") keys.push({ icon: "pause", label: "Pause", command: commandOf("pause") });
      else if (live && (f & 16384 || s === "paused")) keys.push({ icon: "play", label: "Play", command: commandOf("play") });
      if (f & 32 && live) keys.push({ icon: "next", label: "Next", command: media("next_track") });
      if (f & 8 && live) keys.push({ icon: a.is_volume_muted ? "volume" : "mute", label: a.is_volume_muted ? "Unmute" : "Mute", command: { action: "media_player.volume_mute", data: { is_volume_muted: !a.is_volume_muted }, expect: { attribute: "is_volume_muted", value: !a.is_volume_muted } } });
      if (f & (live ? 256 : 128)) keys.push({ icon: "off", label: live ? "Turn off" : "Turn on", command: { to: live ? "off" : "on" } });
      if (keys.length) out.push({ type: "keys", id: "play", keys });
      if (live && typeof a.volume_level === "number") out.push(range("volume", "Volume", Math.round(a.volume_level * 100), (v) => ({ to: "set", value: v / 100 })));
      if (f & 2048 && live) out.push(...pick("source", "Source", a.source_list, a.source, (v) => ({ action: "media_player.select_source", data: { source: v } })));
      break;
    }
    case "climate": {
      const [min, max, step] = [a.min_temp ?? 45, a.max_temp ?? 95, a.target_temp_step ?? 1];
      const degrees = { min, max, step, unit: "°" };
      if (s !== "off" && Number.isFinite(a.temperature)) out.push({ type: "step", id: "target", label: "Set to", now: a.temperature, ...degrees, send: (v) => ({ to: "set", value: v }) });
      else if (s !== "off" && Number.isFinite(a.target_temp_low) && Number.isFinite(a.target_temp_high)) {
        const both = (low, high) => ({ to: "set", value: { low, high } });
        out.push({ type: "step", id: "low", label: "Heat to", now: a.target_temp_low, ...degrees, max: a.target_temp_high - step, send: (v) => both(v, a.target_temp_high) });
        out.push({ type: "step", id: "high", label: "Cool to", now: a.target_temp_high, ...degrees, min: a.target_temp_low + step, send: (v) => both(a.target_temp_low, v) });
      }
      out.push(...pick("mode", "Mode", a.hvac_modes, s, (v) => ({ to: "set", value: { mode: v } })));
      if (f & 8) out.push(...pick("fan", "Fan", a.fan_modes, a.fan_mode, (v) => ({ to: "set", value: { fan: v } })));
      if (f & 16) out.push(...pick("preset", "Preset", a.preset_modes, a.preset_mode, (v) => ({ to: "set", value: { preset: v } })));
      break;
    }
    case "cover": {
      const keys = [];
      if (f & 1 || !f) keys.push({ label: "Open", command: { to: "open" }, off: s === "open" && (a.current_position ?? 100) === 100 });
      if (f & 8) keys.push({ label: "Stop", command: { to: "stop" }, off: !["opening", "closing"].includes(s) });
      if (f & 2 || !f) keys.push({ label: "Close", command: { to: "close" }, off: s === "closed" });
      out.push({ type: "keys", id: "move", keys });
      if (f & 4) out.push(range("position", "Open", a.current_position ?? (s === "closed" ? 0 : 100), (v) => ({ to: "set", value: v })));
      break;
    }
    case "lock":
      if (f & 1) out.push({ type: "keys", id: "latch", keys: [{ label: "Open the latch", command: { action: "lock.open" } }] });
      break;
    case "vacuum":
      out.push({ type: "keys", id: "clean", keys: [{ label: "Start", command: { to: "start" }, off: s === "cleaning" }, ...(f & 4 ? [{ label: "Pause", command: { action: "vacuum.pause" }, off: s !== "cleaning" }] : []), { label: "Send it back", command: { to: "return" }, off: s === "docked" }] });
      break;
    case "humidifier":
      if (Number.isFinite(a.humidity)) out.push(range("humidity", "Humidity", a.humidity, (v) => ({ action: "humidifier.set_humidity", data: { humidity: v } }), { min: a.min_humidity ?? 0, max: a.max_humidity ?? 100 }));
      break;
    case "input_number":
    case "number":
      out.push(range("value", "Value", Number(s), (v) => ({ to: "set", value: v }), { min: a.min ?? 0, max: a.max ?? 100, step: a.step ?? 1, unit: a.unit_of_measurement ? ` ${a.unit_of_measurement}` : "" }));
      break;
    case "input_select":
    case "select":
      out.push(...pick("option", "Choice", a.options, s, (v) => ({ to: "set", value: v })));
      break;
    case "automation":
      out.push({ type: "keys", id: "run", keys: [{ label: "Run it now", command: { to: "run" } }] });
      break;
  }
  return out;
}
