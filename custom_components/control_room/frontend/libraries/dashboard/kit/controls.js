// Things you work: one look and one behaviour wherever they stand (cr-controls, cr-room, cr-on-now).
//
//   tap    switches it, and says what's happening until it has: "Turning off…", then "Didn't respond · tap to retry"
//   hold   its menu: the same thing as a button first, then off after a while, brightness, who switched it, its details
// Where a tap isn't plain, it says so in a small word: "Start", "Run", and "Open…" when that opens the menu first. One
// with `confirm` never works from a tap: the menu has a button to hold. With `confirm_off` that goes for ending it only.
// A thermostat is never switched by a tap either: heating isn't a lamp. Something that isn't reporting opens its menu too:
// it says why nothing can be done, or lets you try to start it all the same.
//
// item: { entity, name, icon, confirm, confirm_off, watts, start, data, on_when: {attribute, contains}, text_on, text_off }

import { css, html, nothing } from "./card.js";
import { domainOf, nameOf, whoChanged } from "./entities.js";
import { HOUR, MINUTE, ago, clock, daysAway, isOffline, listed, sentence, stateText, when } from "./format.js";
import { happened } from "./happened.js";
import { isOn, isWorking } from "./on.js";

const RUNS = new Set(["script", "scene", "button", "input_button"]);
const ENDS = new Set(["light", "switch", "fan", "input_boolean", "media_player", "climate", "humidifier", "siren", "cover", "lock", "valve", "automation"]);
const CAREFUL = new Set(["climate", "water_heater"]);
const TIMERS = [15, 30, 60, 120];

/** Is it on, by the item's own rule when it has one ("on while it plays the thunderstorm")? */
export function itemOn(state, item = {}) {
  if (!item.on_when?.attribute) return isOn(state);
  const value = String(state?.attributes?.[item.on_when.attribute] ?? "");
  return isOn(state) && value.toLowerCase().includes(String(item.on_when.contains ?? "").toLowerCase());
}

export const endOf = (entity) => ({ cover: "close", valve: "close", lock: "lock", media_player: "off" })[domainOf(entity)] ?? "off";
export const runs = (entity) => RUNS.has(domainOf(entity));
/** Does it take a hold to do what a tap would? */
const guarded = (item, on) => Boolean(item.confirm || (item.confirm_off && on) || CAREFUL.has(domainOf(item.entity)));

/** The timed action waiting for an entity, if any. */
export const timerFor = (card, entity) => card.home.later.find((item) => item.target?.entity_id?.includes(entity));

/** What a control is doing, in a few words. */
export function controlText(card, state, item, on) {
  const hass = card.hass;
  const domain = domainOf(item.entity);
  const timer = timerFor(card, item.entity);
  if (timer) return html`${sentence(endWord(item.entity))} at ${clock(Date.parse(timer.at), hass)}`;
  if (domain === "script") {
    const last = state.attributes.last_triggered;
    return state.state === "on" ? "Running" : last ? `Ran ${ago(Date.parse(last))}` : "Never run";
  }
  if (domain === "scene" || domain === "button" || domain === "input_button") {
    const last = Date.parse(state.state);
    return Number.isFinite(last) ? `${domain === "scene" ? "Used" : "Pressed"} ${ago(last)}` : "Not used yet";
  }
  if (domain === "automation") {
    const last = state.attributes.last_triggered;
    return `${state.state === "on" ? "On" : "Off"}${last ? ` · ran ${ago(Date.parse(last))}` : ""}`;
  }
  if (on && item.text_on) return item.text_on;
  if (!on && item.text_off) return item.text_off;
  if (domain === "light" && on && state.attributes.brightness) return `${Math.max(1, Math.round(state.attributes.brightness / 2.55))}%`;
  if (domain === "fan" && on && state.attributes.percentage) return `${state.attributes.percentage}%`;
  if (domain === "climate") {
    const target = state.attributes.temperature;
    return `${stateText(hass, state)}${target ? ` · ${target}°` : ""}`;
  }
  const watts = item.watts ? card.state(item.watts) : null;
  if (watts && !isOffline(watts) && on) return `${stateText(hass, state)} · ${stateText(hass, watts)}`;
  return stateText(hass, state);
}

const endWord = (entity) => ({ close: "closes", lock: "locks" })[endOf(entity)] ?? "off";

/** Switch it (or start and stop it, for one with its own `start`; `again` starts one that says it's on already). */
export function use(card, item, state, on, { again = false } = {}) {
  if (item.start && (!on || again)) {
    const payload = { entity: item.entity, by: item.start, data: item.data, when: item.on_when, again };
    return card.send(item.entity, "start", { action: "control.start", payload, doing: "Starting…", missed: "Didn't start" });
  }
  if (item.start) return card.send(item.entity, domainOf(item.entity) === "media_player" ? "stop" : endOf(item.entity));
  if (runs(item.entity)) return card.send(item.entity, "run", { value: item.data });
  const to = domainOf(item.entity) === "lock" || domainOf(item.entity) === "cover" ? "toggle" : on ? "off" : "on";
  return card.send(item.entity, to, { doing: DOING(item.entity, on) });
}
const DOING = (entity, on) => {
  const domain = domainOf(entity);
  if (domain === "lock") return on ? "Locking…" : "Unlocking…";
  if (domain === "cover" || domain === "valve") return on ? "Closing…" : "Opening…";
  return on ? "Turning off…" : "Turning on…";
};
const VERB = (entity, on) => DOING(entity, on).replace("ing on…", " on").replace("ing off…", " off").replace("Closing…", "Close").replace("Opening…", "Open").replace("Unlocking…", "Unlock").replace("Locking…", "Lock");
const VERB_ICON = { Start: "mdi:play", Run: "mdi:play", Stop: "mdi:stop", Use: "mdi:play", Press: "mdi:gesture-tap", Lock: "mdi:lock-outline", Unlock: "mdi:lock-open-variant-outline", Open: "mdi:arrow-up", Close: "mdi:arrow-down" };

/** What it does when it's pressed, in a word: "Start", "Run", "Turn off". */
export function verbFor(item, on) {
  const domain = domainOf(item.entity);
  if (item.start) return on ? "Stop" : "Start";
  if (domain === "script") return "Run";
  if (domain === "scene") return "Use";
  if (domain === "button" || domain === "input_button") return "Press";
  return VERB(item.entity, on);
}

function slider(card, item, state) {
  const domain = domainOf(item.entity);
  const a = state.attributes;
  const now =
    domain === "light" && (a.supported_color_modes ?? []).some((mode) => mode !== "onoff")
      ? Math.round((a.brightness ?? 0) / 2.55)
      : domain === "fan" && a.percentage !== undefined
        ? a.percentage
        : domain === "cover" && a.current_position !== undefined
          ? a.current_position
          : domain === "media_player" && a.volume_level !== undefined
            ? Math.round(a.volume_level * 100)
            : null;
  if (now === null) return nothing;
  const label = { light: "Brightness", fan: "Speed", cover: "Position", media_player: "Volume" }[domain];
  const set = (event) => {
    const value = Number(event.target.value);
    card.send(item.entity, "set", { value: domain === "media_player" ? value / 100 : value });
  };
  return html`<label class="slide"><span>${label}</span><input type="range" min="0" max="100" step=${domain === "fan" ? (a.percentage_step ?? 1) : 1} .value=${String(now)} @change=${set} /></label>`;
}

/** The menu under a control: what it does first, as a button of its own, then the rest. */
export function controlOptions(card, item, state, on) {
  const name = nameOf(card.hass, item.entity, item.name);
  if (!state) return html`<div class="full"><b>${name}</b> isn't in Home Assistant any more (${item.entity}). Edit this card to choose something else.</div>`;
  const timer = timerFor(card, item.entity);
  const who = whoChanged(card.hass, state);
  const at = card.since(state);
  const close = () => (card._open = undefined);
  const offline = isOffline(state) && !runs(item.entity);
  const verb = verbFor(item, on);
  const does = /^(Start|Stop|Run|Use|Press)$/.test(verb) ? `${verb} it` : verb;
  const act = (again) => () => (close(), use(card, item, state, on, { again }));
  const later = (minutes) => {
    close();
    const to = endOf(item.entity);
    card.ask("later.add", { entity: item.entity, to, at: Date.now() + minutes * MINUTE, name: `${VERB(item.entity, true)} ${name}` });
  };
  if (offline) {
    const how = card.forHow(state);
    return html`<div class="full"><b>${name}</b> ${how === "now" ? "isn't reporting to Home Assistant" : `hasn't reported to Home Assistant for ${how}`}${item.start ? ". Starting it may still work." : ", so it can't be worked until it's back."}</div>
      ${item.start ? card.button("Try to start it", { tap: act() }, { cls: "act", icon: VERB_ICON.Start }) : nothing}
      ${card.button("Details", { tap: () => card.details(item.entity) }, { icon: "mdi:information-outline" })}`;
  }
  return html`${
      Number.isFinite(at) && !runs(item.entity)
        ? html`<div class="full"><b>${name}</b> ${happened(card.hass, state, state.state)} ${daysAway(at) === 0 ? "at " : ""}${when(at, card.hass)}${who ? `, by ${who}` : ""}.</div>`
        : nothing
    }
    ${
      guarded(item, on)
        ? card.button(`Hold: ${does.toLowerCase()}`, { hold: act(), confirm: true, tap: card.hint(does.toLowerCase()) }, { cls: "act", icon: "mdi:gesture-tap-hold" })
        : card.button(does, { tap: act() }, { cls: "act", icon: VERB_ICON[verb] ?? "mdi:power" })
    }
    ${item.start && on ? card.button("Start it again", { tap: act(true) }, { icon: "mdi:restart" }) : nothing}
    ${slider(card, item, state)}
    ${
      timer
        ? card.button(`Cancel: ${endWord(item.entity)} at ${clock(Date.parse(timer.at), card.hass)}`, { tap: () => card.ask("later.cancel", { id: timer.id }) }, { icon: "mdi:timer-off-outline" })
        : on && ENDS.has(domainOf(item.entity)) && !item.start && domainOf(item.entity) !== "automation"
          ? html`<span class="group"><ha-icon .icon=${"mdi:timer-outline"}></ha-icon>${sentence(endOf(item.entity))} in ${TIMERS.map((m) => card.button(m < 60 ? `${m} min` : `${m / 60} h`, { tap: () => later(m) }))}</span>`
          : nothing
    }
    ${card.button("Details", { tap: () => card.details(item.entity) }, { icon: "mdi:information-outline" })}`;
}

/** One control: as a cell of a grid, or as a line with how long it's been on. `words`: each says what a tap does. */
export function control(card, item, { as = "cell", name, end = nothing, words = false } = {}) {
  const state = card.state(item.entity);
  const shown = name ?? nameOf(card.hass, item.entity, item.name);
  const work = card.work(item.entity);
  const offline = !state || (isOffline(state) && !runs(item.entity)); // a script that was never run is "unknown", and fine
  const on = !offline && !runs(item.entity) && itemOn(state, item);
  const held = guarded(item, on);
  const open = card._open === item.entity;
  const busy = work?.level === "busy";
  const said = work ? (work.retry ? html`${work.text} · tap to retry` : work.text) : offline ? card.silence(state) : controlText(card, state, item, on);
  const menu = () => card.toggleOpen(item.entity);
  const press = {
    tap: () => (work?.retry ? work.retry() : busy ? nothing : held || offline ? menu() : use(card, item, state, on)),
    hold: menu,
  };
  const verb = verbFor(item, on);
  // a thermostat's tap is for its menu, not for turning it off; what can't be worked has no word for it
  const tells = !work && !CAREFUL.has(domainOf(item.entity)) && (offline ? item.start : words || held || item.start || runs(item.entity));
  const text = tells ? html`${said} <span class="does">${verb}${held || offline ? "…" : ""}</span>` : said;
  const level = work?.level === "warning" ? "warning" : state?.state === "jammed" ? "alarm" : "normal";
  const options = open ? controlOptions(card, item, state, on) : nothing;
  const title = held || offline ? "Tap for its menu" : `Tap: ${verb.toLowerCase()}. Hold: more`;
  if (as === "line") {
    return card.row({ icon: item.icon, state, level, on: on || (runs(item.entity) && state?.state === "on"), offline, busy, name: shown, text, end, press, title, drawer: options });
  }
  const running = domainOf(item.entity) === "script" ? state?.state === "on" : on && isWorking(state);
  return html`<div class="cell ${level} ${running && level === "normal" ? "on" : ""} ${offline ? "offline" : ""} ${open ? "open" : ""}">
      <button class="hit" title=${title} aria-pressed=${runs(item.entity) ? nothing : on ? "true" : "false"} .press=${press}>
        ${card.icon(item.icon, { state, busy })}<span class="text stack"><b>${shown}</b><span class="msg ${tells ? "tells" : ""}">${text}</span></span>
      </button>
    </div>
    ${options === nothing ? nothing : html`<div class="drawer">${options}</div>`}`;
}

/** The longest a timer offers, for tests and texts. */
export const LONGEST_TIMER = Math.max(...TIMERS) * MINUTE;
export const isLongOn = (since, hours) => Number(hours) > 0 && Date.now() - since > hours * HOUR;

/** Turn several off at once and check each one: the ones that never answered say so on their own line. */
export async function allOff(card, items) {
  for (const item of items) card._works.set(item.entity, { text: "Turning off…", level: "busy" });
  card.requestUpdate();
  const answers = (await card.ask("control.many", { items: items.map((item) => ({ entity: item.entity, to: endOf(item.entity) })) })) ?? [];
  for (const item of items) card._works.delete(item.entity);
  const failed = answers.filter((answer) => answer.result !== "done" && answer.result !== "sent").map((answer) => answer.entity);
  for (const id of failed) card._works.set(id, { text: "Didn't respond", level: "warning", retry: () => card.send(id, endOf(id)) });
  card.requestUpdate();
  if (failed.length) card.say(`Still on: ${listed(failed.map((id) => nameOf(card.hass, id)))}`);
}

/** What the options and the guard need beyond the shared look. */
export function controlStyles() {
  return css`
    /* a menu opens under its own row, and the cells beside it stay where they are */
    .cells {
      grid-auto-flow: row dense;
    }
    .cell.open,
    .cells > .drawer {
      box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--primary-text-color) 22%, transparent);
    }
    /* what a tap does, in a word */
    .does {
      display: inline-block;
      padding: 0 8px;
      border-radius: 9px;
      background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
      color: var(--primary-text-color);
      font-size: 0.75rem;
      font-weight: 500;
      line-height: 18px;
      white-space: nowrap;
    }
    .stack > .msg.tells {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 3px 8px;
      margin-top: 2px;
    }
    .slide {
      display: flex;
      align-items: center;
      gap: 10px;
      flex: 1 1 200px;
      max-width: 360px;
    }
    .group {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      --mdc-icon-size: 18px;
      color: var(--quiet);
    }
    .group .btn {
      padding: 4px 11px;
    }
  `;
}
