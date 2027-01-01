// An item's own card over the picture, and a room's: what it can do, as its dot is pressed. It opens beside the dot, on a
// phone at the bottom of the screen. `card` is the home-3d-card it belongs to; what a device can do comes from
// view/abilities.js, and which of it shows, in what order and with what else, from `card` on the device's entry.
import { css, html, nothing } from "/control_room/sdk.js";
import { HUES, abilities, tapOf } from "../view/abilities.js";
import { kindOf, readState, together } from "../view/devices.js";
import { domainOf, icon } from "./home-3d-card.js";
import { talkMenu } from "./talk.js";

const TIMERS = [15, 30, 60, 120]; // minutes
const ENDS = new Set(["light", "switch", "fan", "media_player", "input_boolean", "humidifier"]); // what a timer can end
const near = (a, b) => a === b || (Number.isFinite(Number(a)) && typeof a !== "boolean" && typeof b !== "boolean" && a !== null && b !== null && Number(a) === Number(b));

export function renderMenu(card) {
  const m = card._menu;
  const body = m.talk ? talkMenu(card) : m.room ? roomMenu(card, m.room) : deviceMenu(card, m.entity);
  if (!body) return nothing;
  return html`<div class="shade" @pointerdown=${card._closeMenu} @wheel=${card._closeMenu}></div>
    <div class="menu" role="dialog" aria-label=${body.name} tabindex="-1" @keydown=${(e) => e.key === "Escape" && (e.stopPropagation(), card._closeMenu())}>${body.parts}</div>`;
}

const head = (card, name, text, sign, level = "normal", more = nothing) => html`<div class="menu-head" data-level=${level}>${sign ? icon(sign) : nothing}
  <div><strong>${name}</strong><small>${text}</small></div>${more}
  <button type="button" class="tool" aria-label="Close" .press=${{ tap: card._closeMenu }}>${icon("close")}</button></div>`;

/**
 * What can be on a device's card: [{id, name, draw}], in the usual order. The editor lists the same parts, to leave some out.
 * `switch` is drawn at the top, beside the name.
 */
export function cardParts(card, d) {
  const entity = d.entity;
  const r = card._readings.get(entity);
  const state = card.hass.states[entity];
  const work = card._works.get(entity);
  const send = (command) => card._send(entity, command);
  const tap = r && !r.missing && tapOf({ ...d, tap: d.tap === "menu" ? undefined : d.tap }, state);
  const list = abilities(d, state);
  const covered = list.some((c) => ["play", "move", "clean"].includes(c.id)); // these have the same buttons already
  const switched = tap && ["on", "off"].includes(tap.to) && !tap.ask && domainOf(entity) !== "media_player";
  const out = [];
  if (tap && (!covered || tap.ask)) {
    if (switched) out.push({ id: "switch", name: "Switch", top: true, draw: () => card._toggle(d.fan ? `${r.name}: light` : r.name, r.on, () => send(tap.to), false, work?.level === "busy") });
    else
      out.push({
        id: "switch",
        name: tap.label,
        draw: () => html`<button type="button" class="act main" ?disabled=${work?.level === "busy"} .press=${tap.ask ? { hold: () => send(tap.to), confirm: true, tap: card._hint(`${tap.label.toLowerCase()}`) } : { tap: () => send(tap.to) }}>${tap.ask ? `Hold: ${tap.label.toLowerCase()}` : tap.label}</button>`,
      });
  }
  for (const c of list) if (!(tap?.ask && ["move", "clean"].includes(c.id))) out.push({ id: c.id, name: c.label ?? { play: "Playback", move: "Open and close", clean: "Cleaning", latch: "Latch", run: "Run it" }[c.id] ?? c.id, draw: () => control(card, entity, c, send) });
  if (ENDS.has(domainOf(entity)))
    out.push({
      id: "timer",
      name: "Turn off in a while",
      draw: () => {
        const timer = card._timer(entity);
        if (timer) return card._option("close", `Cancel: off at ${card._clock(Date.parse(timer.at))}`, () => card._ask("later.cancel", { id: timer.id }));
        return r.on ? timers(card, d, r, d.fan ? "Light off in" : undefined) : nothing;
      },
    });
  if (d.fan) out.push({ id: "fan", name: "Fan", draw: () => fanPart(card, d) });
  out.push({ id: "since", name: "Last change", draw: () => since(card, d, r, state) });
  return out;
}

function since(card, d, r, state) {
  const changed = Date.parse(state?.last_changed);
  if (!Number.isFinite(changed) || r.missing) return nothing;
  const user = state.context?.user_id;
  const person = user && Object.values(card.hass.states).find((s) => s.attributes?.user_id === user)?.attributes.friendly_name;
  const battery = card._batteries.find((b) => b.of === d.entity);
  const what = d.kind === "light" ? (r.on ? "On since" : "Off since") : ["climate", "temperature", "sensor", "power"].includes(d.kind) ? "Last change" : `${r.text} since`;
  return html`<p>${what} ${card._when(changed)}${person ? `, by ${person}` : ""}${battery ? `. Battery ${battery.percent}%` : ""}.</p>`;
}

/** Something else a person wants on this card: a reading, or a thing with its own controls. */
function also(card, id) {
  const state = card.hass.states[id];
  const d = { entity: id, kind: kindOf(id, state?.attributes) ?? "sensor" };
  const r = readState(d, card.hass);
  const work = card._works.get(id);
  const tap = !r.missing && tapOf(d, state);
  const send = (command) => card._send(id, command);
  const toggles = tap && ["on", "off"].includes(tap.to) && domainOf(id) !== "media_player";
  const list = abilities(d, state).filter((c) => c.type !== "keys" || c.id === "play" || c.id === "move");
  return html`<div class="part also"><strong>${r.name}</strong><small>${work?.text ?? r.text}</small>${toggles ? card._toggle(r.name, r.on, () => send(tap.to), false, work?.level === "busy") : nothing}</div>
    ${tap && !toggles && !list.length ? html`<button type="button" class="act" .press=${tap.ask ? { hold: () => send(tap.to), confirm: true, tap: card._hint(tap.label.toLowerCase()) } : { tap: () => send(tap.to) }}>${tap.ask ? `Hold: ${tap.label.toLowerCase()}` : tap.label}</button>` : nothing}
    ${list.map((c) => control(card, id, c, send))}`;
}

/** Which of the parts show, in the person's own order. */
export function chosenParts(d, parts) {
  const show = d.card?.show;
  return show ? show.map((id) => parts.find((p) => p.id === id)).filter(Boolean) : parts;
}

function deviceMenu(card, entity) {
  const d = card._deviceOf(entity) ?? (card.hass.states[entity] && { entity, kind: kindOf(entity, card.hass.states[entity].attributes) ?? "sensor" });
  const r = d && (card._readings.get(entity) ?? readState(d, card.hass));
  if (!r) return null;
  const work = card._works.get(entity);
  const parts = r.missing ? [] : chosenParts(d, cardParts(card, d));
  const text = work ? work.text : [r.text, card._roomName(d.room)].filter(Boolean).join(", ");
  return {
    name: r.name,
    parts: html`${head(card, r.name, text, r.icon, work?.level === "warning" ? "warning" : r.level, parts.filter((p) => p.top).map((p) => p.draw()))}
      ${r.missing ? html`<p>It isn't reporting to Home Assistant, so it can't be worked from here.</p>` : nothing}
      ${work?.retry ? html`<button type="button" class="act" .press=${{ tap: work.retry }}>Try again</button>` : nothing}
      ${parts.filter((p) => !p.top).map((p) => p.draw())}
      ${(d.card?.also ?? []).map((id) => also(card, id))}
      <div class="pair">
        ${card._option("info", "Details", () => (card._closeMenu(), card._more(entity)))}
        ${d.room && card._room !== d.room ? card._option("top", "Show the room", () => card._pickRoom(d.room)) : nothing}
        ${card.isAdmin && !card._wall ? card._option("edit", "Change this card", () => card._startEdit(entity)) : nothing}
      </div>`,
  };
}

/** The fan that shares the fixture. */
function fanPart(card, d) {
  const r = d.fan && card._readings.get(d.fan);
  if (!r) return nothing;
  const fan = { entity: d.fan, kind: "fan" };
  const work = card._works.get(d.fan);
  const timer = card._timer(d.fan);
  const send = (command) => card._send(d.fan, command);
  return html`<div class="part"><strong>Fan</strong><small>${work ? work.text : r.text}</small></div>
    ${r.missing ? nothing : html`<button type="button" class="act main" ?disabled=${work?.level === "busy"} .press=${{ tap: () => send(r.on ? "off" : "on") }}>${r.on ? "Fan off" : "Fan on"}</button>`}
    ${abilities(fan, card.hass.states[d.fan]).map((c) => control(card, d.fan, c, send))}
    ${timer
      ? card._option("close", `Cancel: fan off at ${card._clock(Date.parse(timer.at))}`, () => card._ask("later.cancel", { id: timer.id }))
      : r.on ? timers(card, fan, r, "Fan off in") : nothing}`;
}

function timers(card, d, r, label = "Turn off in") {
  const end = (minutes) => () => {
    const at = Date.now() + minutes * 60000;
    card._closeMenu();
    card._ask("later.add", { entity: d.entity, to: "off", at, name: `Turn off ${r.name}` }, `${r.name} goes off at ${card._clock(at)}`);
  };
  return html`<div class="control"><span>${label}</span><div class="choices">${TIMERS.map((m) => html`<button type="button" class="act small" .press=${{ tap: end(m) }}>${m < 60 ? `${m} min` : `${m / 60} h`}</button>`)}</div></div>`;
}

function control(card, entity, c, send) {
  if (c.type === "range") {
    const at = (v) => ((v - c.min) / (c.max - c.min || 1)) * 100;
    const say = (v) => `${Math.round(v * 100) / 100}${c.unit}`;
    return html`<label class="control range" data-look=${c.look ?? ""}><span>${c.label}<b>${c.unset ? "" : say(c.now)}</b></span>
      <input type="range" min=${c.min} max=${c.max} step=${c.step} .value=${String(c.now)} style="--at:${at(c.now)}%"
        @input=${(e) => (e.target.style.setProperty("--at", `${at(e.target.value)}%`), (e.target.parentNode.querySelector("b").textContent = say(Number(e.target.value))))}
        @change=${(e) => send(c.send(Number(e.target.value)))} /></label>`;
  }
  if (c.type === "keys")
    return html`<div class="keys">${c.keys.map((k) => html`<button type="button" class="act" ?disabled=${Boolean(k.off)} title=${k.label} aria-label=${k.label} .press=${{ tap: () => send(k.command) }}>${k.icon ? icon(k.icon) : k.label}</button>`)}</div>`;
  if (c.type === "step") {
    const id = `${entity} ${c.id}`;
    const now = card._targets?.get(id) ?? c.now;
    const by = (sign) => () => card._setTarget(id, entity, c, sign);
    return html`<div class="control line"><span>${c.label}</span><span class="step">
      <button type="button" class="tool" aria-label="Lower" ?disabled=${now <= c.min} .press=${{ tap: by(-1) }}>${icon("minus")}</button><b>${now}${c.unit}</b>
      <button type="button" class="tool" aria-label="Raise" ?disabled=${now >= c.max} .press=${{ tap: by(1) }}>${icon("plus")}</button></span></div>`;
  }
  if (c.type === "color")
    return html`<div class="control"><span>${c.label}</span><div class="hues">${HUES.map(([name, hue]) => html`<button type="button" title=${name} aria-label=${name} aria-pressed=${c.now !== null && Math.min(Math.abs(c.now - hue), 360 - Math.abs(c.now - hue)) < 14} style="--hue:hsl(${hue} 85% 58%)" .press=${{ tap: () => send(c.send(hue)) }}></button>`)}</div></div>`;
  // a choice: buttons for a few, a list for many
  if (c.options.length <= 5)
    return html`<div class="control"><span>${c.label}</span><div class="choices">${c.options.map((o) => html`<button type="button" class="act small" aria-pressed=${near(o.value, c.now)} .press=${{ tap: () => send(c.send(o.value)) }}>${o.label}</button>`)}</div></div>`;
  return html`<label class="control line"><span>${c.label}</span><select @change=${(e) => send(c.send(c.options[e.target.selectedIndex].value))}>
    ${c.options.map((o) => html`<option ?selected=${near(o.value, c.now)}>${o.label}</option>`)}</select></label>`;
}

function roomMenu(card, id) {
  const here = card._placed.filter((d) => d.room === id);
  const read = (d) => card._readings.get(d.entity);
  const lights = together(here).filter((d) => d.kind === "light" && !read(d).missing);
  const lit = lights.filter((d) => read(d).on);
  const dim = lit.filter((d) => read(d).dimmable);
  const all = together(here).filter((d) => ["light", "fan", "media"].includes(d.kind) && read(d).on);
  const level = dim.length ? Math.round((dim.reduce((s, d) => s + read(d).brightness, 0) / dim.length) * 100) : 0;
  const name = card._roomName(id);
  return {
    name,
    parts: html`${head(card, name, lights.length ? (lit.length ? `${lit.length} of ${lights.length} ${lights.length === 1 ? "light" : "lights"} on` : "Lights off") : card._levelOf(id)?.name)}
      ${lights.length ? html`<button type="button" class="act main" .press=${{ tap: () => card._switchRoom(lights) }}>${lit.length ? "Lights off" : "Lights on"}</button>` : nothing}
      ${dim.length ? html`<label class="control range"><span>${dim.length > 1 ? "Brightness of those that are on" : "Brightness"}</span>
        <input type="range" min="1" max="100" .value=${String(level)} style="--at:${level}%" @input=${(e) => e.target.style.setProperty("--at", `${e.target.value}%`)}
          @change=${(e) => dim.forEach((d) => card._send(d.entity, "set", Number(e.target.value)))} /></label>` : nothing}
      <div class="pair">
        ${all.length > lit.length ? card._pressButton("Hold: everything off", { hold: () => (card._closeMenu(), card._allOff(all)), confirm: true, tap: card._hint("turn off the lights, fans and players here") }) : nothing}
        ${card._option("top", "Show the room", () => card._pickRoom(id))}
      </div>`,
  };
}

export const menuStyles = css`
  .shade { position: absolute; inset: 0; z-index: 8; }
  .menu { position: absolute; z-index: 9; left: 0; top: 0; transform: translate(var(--x, 8px), var(--y, 8px)); width: 320px; max-height: calc(100% - 16px); overflow-y: auto; overscroll-behavior: contain;
    display: grid; gap: 12px; padding: 12px 14px 14px; border-radius: 16px; background: color-mix(in srgb, var(--h3-card) 94%, var(--h3-ink)); box-shadow: 0 10px 36px rgb(0 0 0 / 0.45), 0 0 0 1px var(--h3-line); outline: none; }
  @media (prefers-reduced-motion: no-preference) { .menu { animation: appear 0.13s ease-out; } }
  @keyframes appear { from { opacity: 0; } }
  .menu p { margin: 0; font-size: 13px; color: var(--h3-soft); }
  .menu-head { display: flex; align-items: center; gap: 12px; }
  .menu-head > div { flex: 1; min-width: 0; }
  .menu-head strong { display: block; font-size: 16px; line-height: 1.25; font-weight: 600; overflow-wrap: anywhere; }
  .menu-head > .icon { color: var(--mark, var(--h3-soft)); }
  .menu-head .tool { margin: -4px -8px -4px 0; }
  .part { display: flex; align-items: baseline; gap: 8px; margin-top: 4px; padding-top: 12px; border-top: 1px solid var(--h3-line); }
  .part strong { font-size: 15px; font-weight: 600; }
  .part.also { align-items: center; }
  .part.also small { flex: 1; }
  .part.also .switch { margin: -10px 0; }
  .menu-head .switch { margin: -4px 0; }
  .menu .act { min-height: 44px; }
  .menu .act.small { min-height: 40px; padding: 0 12px; }
  .menu .act.main, .act.main { background: var(--h3-accent); color: var(--text-primary-color, #fff); font-size: 15px; }
  .menu .ask .act { flex: 1; }
  .menu .act[aria-pressed="true"] { background: color-mix(in srgb, var(--h3-accent) 32%, transparent); box-shadow: inset 0 0 0 1.5px var(--h3-accent); }
  .control { display: grid; gap: 6px; font-size: 14px; color: var(--h3-soft); }
  .control > span { display: flex; justify-content: space-between; }
  .control b { font-weight: 600; color: var(--h3-ink); font-variant-numeric: tabular-nums; }
  .control.line { grid-template-columns: 1fr auto; align-items: center; }
  .choices { display: flex; flex-wrap: wrap; gap: 6px; }
  .choices .act { color: var(--h3-ink); }
  .keys { display: flex; gap: 6px; }
  .keys .act { flex: 1; display: grid; place-items: center; padding: 0 8px; }
  .control.range input { width: 100%; height: 40px; }
  .control[data-look="warmth"] input::-webkit-slider-runnable-track { background: linear-gradient(to right, #ff9d3d, #fff1dc, #bcd8ff); }
  .control[data-look="warmth"] input::-moz-range-track { background: linear-gradient(to right, #ff9d3d, #fff1dc, #bcd8ff); }
  .hues { display: flex; flex-wrap: wrap; justify-content: space-between; }
  .hues button { width: 36px; height: 44px; display: grid; place-items: center; }
  .hues button::before { content: ""; width: 28px; height: 28px; border-radius: 50%; background: var(--hue); }
  .hues button[aria-pressed="true"]::before { outline: 2px solid var(--h3-ink); outline-offset: 2px; }
  select, input[type="text"], input[type="number"], input[type="search"] { font: inherit; font-size: 15px; min-height: 42px; min-width: 0; padding: 0 10px; border-radius: 10px; border: 1px solid var(--h3-line); color: var(--h3-ink); background: var(--h3-fill); }
  select option, select optgroup { background: var(--h3-card); color: var(--h3-ink); }
  select:focus-visible { outline: 2px solid var(--h3-accent); outline-offset: 1px; }
  @container home (max-width: 760px) {
    .shade { background: rgb(0 0 0 / 0.35); }
    .menu { inset: auto 8px 8px; width: auto; transform: none; padding: 14px 16px 18px; max-height: 76%; }
  }
`;
