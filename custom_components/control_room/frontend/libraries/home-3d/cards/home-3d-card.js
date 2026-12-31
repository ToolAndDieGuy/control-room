// home-3d-card: the home as a 3D model with its devices in place.
//
//   type: custom:home-3d-card
//   plan: {...}            the floor plan (README.md); without one, an invented stand-in house is shown
//   devices: [...]         where devices are; anything not listed is placed by its Home Assistant area
//   auto_place: true       place unlisted devices by area
//   hide: [entity, ...]    entities never to show
//   alarms: sensor.control_room_alarms    your alarm list (the Alarms card's sensor); false for none
//   alarm_rooms: { Freezers: basement }   where an alarm belongs when its device doesn't say so (false: nowhere)
//   weather: weather.home  rain, snow and clouds around the house; false for none (default: the first weather entity)
//   power_total: sensor.x  the whole house's power, for the power view
//   upkeep: [{entity: counter.furnace_filter, done: script.filter_done, name: Furnace filter, room: basement}]    jobs that come round
//   bins: {day: thursday, room: driveway, at: [70, 45]}     the bins, from noon the day before pickup
//   low_battery: 20        percent
//   wall: true             start as a wall screen (or add ?wall to the address, or press the button on the picture)
//   realistic: home-3d     your own pictures for the realistic look, in /config/control_room/private/home-3d (README.md)
//   effects: false         nothing moves by itself
//   height: 640px          for a dashboard section; a panel view fills the screen by itself
//
// Keep the real plan here, in the dashboard's config, and not in this library's files: those are served without a login.
import { ControlRoomCard, TOKENS_CSS, css, html, nothing, svg, unsafeCSS } from "/control_room/sdk.js";
import { ANGLES, HomeView } from "../view/home-view.js";
import { readPlan, roomAt } from "../view/plan.js";
import { LAYERS, comfort, daylight, entitiesOf, inLayer, kindOf, layerOf, placeDevices, readDevices, roomClimate, together, readState, readWeather, roomWatts, wattText, wattsOf } from "../view/devices.js";
import { applyQuiet, placeAlarms, quietKey, readAlarms } from "../view/alarms.js";
import { jobState, jobText, lastLoad, pickup, readBins, readUpkeep } from "../view/chores.js";
import { sunOver } from "../view/sun.js";
import { RealRooms } from "../view/realistic.js";
import { attachPress } from "../view/press.js";
import { ICONS } from "../view/icons.js";
import { abilities, commandOf, tapOf } from "../view/abilities.js";
import { menuStyles, renderMenu } from "./menu.js";
import { Editing, editStyles } from "./editing.js";
import { SAMPLE_PLAN } from "../sample/plan.js";

const SEEN = "home-3d-card:done"; // laundry and bins dealt with, on this screen
const MOVED = "home-3d-card:moved"; // has moved the picture before, on this screen
const ANGLE = "home-3d-card:angle"; // where it is looked at from, on this screen
const WALL = "home-3d-card:wall";
const REAL = "home-3d-card:realistic"; // the realistic look is on, on this screen
const PRIVATE = "/api/control_room/private"; // files of this home, only for who is logged in
const IDLE_MS = 60000;
const HOUR = 3600000;
const NOTICE_MS = 20000;
const NO_HOME = Object.freeze({ quiet: [], journal: [], later: [] });
const ENDS = new Set(["light", "switch", "fan", "media_player"]); // what a timer can end
const DOING = { on: "Turning on…", off: "Turning off…", lock: "Locking…", unlock: "Unlocking…", open: "Opening…", close: "Closing…", set: "Setting…", run: "Starting…", press: "Sending…", start: "Starting…", return: "Returning…", stop: "Stopping…", play: "Starting…", pause: "Pausing…" };
export const icon = (name) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${svg`<path d=${ICONS[name]}></path>`}</svg>`;
export const domainOf = (id) => id.split(".")[0];

export class Home3dCard extends Editing(ControlRoomCard) {
  static properties = {
    ...ControlRoomCard.properties,
    layout: { type: String, reflect: true }, // Home Assistant sets "panel" on the one card of a panel view
    _layer: { state: true },
    _level: { state: true },
    _room: { state: true },
    _open: { state: true },
    _angle: { state: true },
    _choosing: { state: true },
    _works: { state: true },
    _home: { state: true },
    _menu: { state: true },
    _touched: { state: true },
    _notes: { state: true },
    _noView: { state: true },
    _now: { state: true },
    _loads: { state: true },
    _seen: { state: true },
    _wall: { state: true },
    _idle: { state: true },
    _real: { state: true },
    _telling: { state: true },
  };

  createRenderRoot() {
    const root = super.createRenderRoot();
    attachPress(root);
    return root;
  }

  static getStubConfig() {
    return {};
  }

  constructor() {
    super();
    this._layer = "lights";
    this._level = null;
    this._room = null;
    const angle = readKept(ANGLE);
    this._angle = Object.hasOwn(ANGLES, angle) ? angle : "front";
    this._choosing = false; // the views to choose from are unfolded
    this._open = null; // which alarm or job is open in the list
    this._menu = null; // the menu over the picture: {entity | room, ask, x, y}
    this._touched = false;
    this._notes = false; // whether the blue lines are unfolded
    this._works = new Map(); // entity -> {text, level: "busy" | "warning", retry}
    this._home = NO_HOME; // quieted alarms and timed actions, shared with Control Room's other cards
    this._from = this._target = this._marked = null; // shown from another card: where from, what, and which symbol is marked
    this._alarms = [];
    this._quieted = [];
    this._batteries = [];
    this._chores = [];
    this._now = Date.now();
    this._loads = new Map(); // washer or dryer -> its last load
    this._seen = readKept(SEEN) ?? {};
    this._newHere = !readKept(MOVED);
    this._wall = false;
    this._idle = false;
    this._real = Boolean(readKept(REAL));
    this._telling = null; // what the realistic look has to say
    this._inside = this._before = null; // the room looked into, and the angle from before
    this._readings = new Map();
    this._placed = [];
    this._unplaced = [];
  }

  validateConfig(config) {
    let plan = readPlan(config.plan ?? SAMPLE_PLAN);
    const devices = readDevices(config.devices, plan);
    // While editing only what stands in the house changes: the house itself is drawn once.
    const drawn = JSON.stringify({ ...plan, levels: plan.levels.map(({ fixtures, ...l }) => l) });
    if (drawn === this._drawn) {
      this._plan.levels.forEach((l, i) => (l.fixtures = plan.levels[i].fixtures));
      plan = this._plan;
    } else this._newPlan = true;
    this._drawn = drawn;
    this._plan = plan;
    this._raw = config;
    this._listed = devices;
    this._stale = true;
    const hasRoom = (id) => plan.levels.some((l) => l.rooms.some((r) => r.id === id));
    this._upkeep = readUpkeep(config.upkeep, hasRoom);
    this._bins = readBins(config.bins, hasRoom);
    if (config.realistic && !/^[a-z0-9_-]+$/i.test(config.realistic)) throw new Error("realistic: the name of a folder in /config/control_room/private, such as home-3d");
    this._wall = !this.keeper && Boolean(config.wall || readKept(WALL) || new URLSearchParams(location.search).has("wall"));
    this._idle = this._wall;
    for (const room of Object.values(config.alarm_rooms ?? {}))
      if (room !== false && !hasRoom(room)) throw new Error(`alarm_rooms: the plan has no room ${room}`);
    return { auto_place: true, hide: [], alarms: "sensor.control_room_alarms", alarm_rooms: {}, effects: true, ...config };
  }

  getCardSize() {
    return 12;
  }

  getGridOptions() {
    return { columns: "full", rows: this.config?.height ? "auto" : 12, min_columns: 6, min_rows: 6 };
  }

  // ---- keeping up with Home Assistant ----

  hassChanged(hass, old) {
    // Home Assistant sends a new object for every change anywhere; only some of them concern the model.
    if (!old || hass.entities !== old.entities || hass.devices !== old.devices || hass.areas !== old.areas) this._stale = true;
    else if (hass.states !== old.states) {
      if (Object.keys(hass.states).length !== Object.keys(old.states).length) this._stale = true;
      if (this._watched?.some((id) => hass.states[id] !== old.states[id])) this._fresh = true;
    }
    if (hass.themes !== old?.themes) this._fresh = true;
  }

  shouldUpdate(changed) {
    if (changed.size === 1 && changed.has("hass")) return Boolean(this._stale || this._fresh);
    return true;
  }

  willUpdate() {
    if (!this.hass || !this.config) return;
    if (this._stale) {
      const places = placeDevices(this._plan, this._listed, this.hass, { auto: this.config.auto_place, hide: this.config.hide });
      this._placed = places.placed.map((d) => ({ ...d, layer: layerOf(d.kind) }));
      this._unplaced = places.unplaced;
      this._weather = this.config.weather === false ? null : (this.config.weather ?? Object.keys(this.hass.states).find((id) => id.startsWith("weather.")) ?? null);
      this._watched = [...new Set([...this._placed, ...this._unplaced].flatMap(entitiesOf).concat(this._plan.levels.flatMap((l) => l.fixtures.flatMap((f) => f.entity ?? []))).concat("sun.sun", this._weather ?? [], this.config.alarms || [], this.config.power_total ?? [], this._upkeep.map((j) => j.entity)))];
      this._newDevices = true;
    }
    this._readings = new Map([...this._followed(), ...this._placed, ...this._unplaced].map((d) => [d.entity, readState(d, this.hass)]));
    this._batteries = this._findBatteries();
    this._sort();
    this._chores = this._findChores();
    this._stale = this._fresh = false;
    if (this._target) this._arrive();
    this._goOn();
  }

  /** What a light without a switch follows, when that isn't in the picture itself. */
  _followed() {
    const known = new Set([...this._placed, ...this._unplaced].map((d) => d.entity));
    const ids = new Set(this._plan.levels.flatMap((l) => l.fixtures.flatMap((f) => f.entity ?? [])));
    return [...ids].filter((id) => !known.has(id)).map((entity) => ({ entity, kind: kindOf(entity, this.hass.states[entity]?.attributes) ?? "sensor" }));
  }

  _deviceOf = (entity) => this._placed.find((d) => d.entity === entity) ?? this._followed().find((d) => d.entity === entity);

  /** What has the symbol: for a fan with a light in it, that light. */
  _ownerOf = (entity) => {
    const d = this._deviceOf(entity);
    return d?.joined ? this._deviceOf(d.joined) : d;
  };

  /** What there is to do about the house, each with its room. */
  _findChores() {
    const out = [];
    const rooms = this._plan.levels.flatMap((l) => l.rooms);
    for (const job of this._upkeep) {
      const state = this.hass.states[job.entity];
      const found = jobState(job, state, this._now);
      const entry = this.hass.entities?.[job.entity];
      const area = entry?.area_id ?? this.hass.devices?.[entry?.device_id]?.area_id;
      const room = job.room ?? (area && rooms.find((r) => r.area === area || r.id === area)?.id) ?? null;
      const name = job.name ?? state?.attributes.friendly_name ?? job.entity;
      out.push({ id: `job:${job.entity}`, icon: "wrench", name, text: jobText(found), when: found.when, room, at: job.at ?? null, job });
    }
    for (const d of this._placed) {
      const load = d.loads && this._loads.get(d.entity);
      const id = `load:${d.entity}`;
      if (!load?.ended || this._now - load.ended > 12 * HOUR || this._seen[id] === load.ended) continue;
      const at = [d.at[0] - 2.6, d.at[1] + 1.5]; // in front of the machine unless the list says where
      out.push({ id, icon: "basket", name: "Laundry is done", label: "Laundry", text: `Finished at ${this._when(load.ended)}`, when: "due", room: d.room, at: d.basket ?? at, prop: "basket", seen: load.ended, clear: "It's emptied", entity: d.entity });
    }
    const next = pickup(this._bins, new Date(this._now));
    if (next) {
      const out_ = this._seen.bins === next.key;
      out.push({ id: "bins", icon: "bin", name: `${this._bins.name} pickup ${next.when}`, label: `${this._bins.name} ${next.when}`, text: `${out_ ? "It's out" : "Not marked as out yet"}${next.late ? `. A day late after ${next.late}` : ""}`, when: out_ ? "fine" : "due", room: this._bins.room, at: this._bins.at ?? null, prop: "bin", seen: next.key, clear: "It's out" });
    }
    return out;
  }

  /** Washers and dryers don't say when a load is done, but their power does. */
  async _readLoads() {
    const machines = this._placed.filter((d) => d.loads);
    if (!machines.length || !this.cr || this._reading) return;
    this._reading = true;
    try {
      const now = Date.now();
      const all = await this.cr.request("history.states", { entities: machines.map((d) => d.entity), hours: 20 }, { timeout: 60000 });
      this._loads = new Map(machines.map((d) => [d.entity, lastLoad((all[d.entity] ?? []).map((p) => ({ t: p.t, w: Number(p.s) })), { above: Number(d.runs_above) || 20, now })]));
    } catch (err) {
      console.warn("[home-3d] no history for the laundry:", err?.message ?? err);
    } finally {
      this._reading = false;
    }
  }

  _clearChore(c) {
    if (this._inert()) return;
    this._open = null;
    this._seen = { ...this._seen, [c.id]: c.seen };
    keep(SEEN, this._seen);
  }

  /** Run the job's own reset, or set its counter back. */
  async _jobDone({ job, name }) {
    if (this._inert()) return;
    this._open = null;
    const domain = domainOf(job.done ?? job.entity);
    try {
      const answer = job.done
        ? await this.cr.request("control.run", { entity: job.done, to: domain.includes("button") ? "press" : "run" }, { timeout: 90000 })
        : await this.cr.request("control.call", { action: "counter.reset", target: { entity_id: job.entity }, entity: job.entity, expect: { notStates: [this.hass.states[job.entity].state] } }, { timeout: 60000 });
      const good = answer?.result === "done" || answer?.result === "sent";
      if (good) this.cr.request("journal.add", { text: `${name}: done`, kind: "done", about: job.entity }).catch(() => {});
      this._say(good ? `${name} is done` : answer?.text || `${name}: that didn't work`);
    } catch (err) {
      this._say(err?.message ?? String(err));
    }
  }

  /** The batteries of the devices shown here: each is another entity of the same device in Home Assistant. */
  _findBatteries() {
    const { entities = {}, states } = this.hass;
    if (this._batteriesFrom !== entities) {
      this._batteriesFrom = entities;
      this._batteryOf = new Map();
      for (const [id, e] of Object.entries(entities)) if (e.device_id && id.startsWith("sensor.") && states[id]?.attributes.device_class === "battery") this._batteryOf.set(e.device_id, id);
    }
    const low = Number(this.config.low_battery ?? 20);
    return this._placed.flatMap((d) => {
      const id = d.battery ?? this._batteryOf.get(entities[d.entity]?.device_id);
      const percent = Number(states[id]?.state);
      return id && Number.isFinite(percent) ? [{ of: d.entity, room: d.room, id, percent: Math.round(percent), low: percent <= low }] : [];
    });
  }

  /** The alarms that are on, each with its room; the quieted ones apart. */
  _sort() {
    const { status, items } = this.config.alarms ? readAlarms(this.hass.states[this.config.alarms]) : { status: "missing", items: [] };
    this._alarmList = status;
    const { active, quieted } = applyQuiet(items, this._home.quiet);
    const rooms = this._plan.levels.flatMap((l) => l.rooms);
    const place = {
      rooms: this.config.alarm_rooms,
      placed: this._placed,
      roomForArea: (area) => (area ? (rooms.find((r) => r.area === area || r.id === area)?.id ?? null) : null),
      areaOf: (id) => {
        const entry = this.hass.entities?.[id];
        return entry?.area_id ?? this.hass.devices?.[entry?.device_id]?.area_id ?? null;
      },
    };
    this._alarms = placeAlarms(active, place);
    this._quieted = placeAlarms(quieted, place);
  }

  updated() {
    if (!this.hass || !this.config) return;
    const stage = this.renderRoot.querySelector(".stage");
    if (!stage) return;
    if (!this._view && !this._noView && this.isConnected) {
      try {
        this._view = new HomeView(stage, {
          pin: (entity, el) => (this._draft ? this._select(entity) : this._pin(entity, el)),
          hold: (entity, el) => !this._draft && this._openMenu({ entity }, el),
          chip: (room, el, warns) => this._chip(room, el, warns),
          chipHold: (room, el) => (this._draft ? this._editRoom(room) : this._openMenu({ room }, el)),
          touched: (yes) => {
            this._touched = yes;
            if (yes && this._newHere) keep(MOVED, !(this._newHere = false)); // they know how it moves
          },
          alarm: (room) => !this._draft && this._showAlarm(room),
          room: (id) => (this._draft ? this._editRoom(id) : this._pickRoom(id)),
          moved: (key, place) => this._moved(key, place),
          shown: () => this.requestUpdate("_layer"),
        });
        this._view.setAngle(this._angle);
        this._newPlan = this._newDevices = true;
      } catch (err) {
        console.warn("[home-3d] no 3D here:", err);
        this._noView = true;
        return;
      }
    }
    const view = this._view;
    if (!view) return;
    if (this._newPlan) view.setPlan(this._plan);
    this._paintReal(view);
    if (this._newPlan || this._newDevices || this._shownDraft !== Boolean(this._draft)) view.setDevices(this._draft ? [...this._things(), ...this._placed.filter((d) => d.joined)] : this._placed, Boolean(this._draft));
    this._shownDraft = Boolean(this._draft);
    this._newPlan = this._newDevices = false;
    const style = getComputedStyle(this);
    const color = (name, fallback) => toRgb(style.getPropertyValue(name).trim(), stage) ?? fallback;
    const weather = readWeather(this.hass.states[this._weather], this._plan.north ?? 0);
    view.update({
      readings: this._draft ? this._thingReadings() : this._readings,
      works: this._works,
      picked: this._draft ? this._picked : (this._menu?.entity ?? this._marked ?? null),
      day: daylight(this.hass),
      layer: this._layer,
      placing: Boolean(this._draft),
      focus: { level: this._level, room: this._room },
      tints: this._layer === "climate" ? this._tints() : this._layer === "power" ? this._powerTints() : null,
      alarms: this._alarms,
      service: this._service(),
      weather,
      sun: sunOver(this._plan, this.hass.states["sun.sun"], weather?.cloud ?? 0),
      props: this._chores.filter((c) => c.prop).map((c) => ({ kind: c.prop, room: c.room, at: c.at })),
      still: this.config.effects === false,
      symbols: this.config.symbols === true || Boolean(view.painter?.on), // those rooms have no lamps of their own to press
      colors: { cap: color("--h3-cut", "#777"), leaf: color("--h3-leaf", "#888"), accent: color("--h3-accent", "#03a9f4"), advisory: color("--cr-advisory", "#2196f3"), warning: color("--cr-warning", "#f2b01e"), alarm: color("--cr-alarm", "#e5443b") },
    });
    if (view.angle !== this._angle) view.setAngle(this._angle);
    this._lookInside(view);
    if (this._menu) this._placeMenu();
  }

  // ---- the realistic look ----

  /** Your own pictures, drawn in the place of the ordinary ones while that look is on. */
  _paintReal(view) {
    const wanted = this._real && Boolean(this.config.realistic) && !this._draft;
    if (view.painter) {
      if (view.painter.on !== wanted) view.painter.on = wanted;
      if (this._newDevices || this._newPlan) view.painter.follow(this._placed);
    } else if (wanted && this._fetching !== view) this._fetchReal(view);
  }

  async _fetchReal(view) {
    this._fetching = view;
    this._telling = { text: "Loading the realistic look…", busy: true };
    const open = async (path) => {
      const answer = await this.hass.fetchWithAuth(`${PRIVATE}/${this.config.realistic}/${path}`);
      if (!answer.ok) throw new Error(answer.status === 404 ? `${path} isn't in /config/control_room/private/${this.config.realistic}` : `Home Assistant answered ${answer.status} for ${path}`);
      return answer.blob();
    };
    const tell = (text) => (this._telling = text ? { text } : null);
    try {
      const rooms = await RealRooms.make(view, open, {
        loading: (id, n, of) => (this._telling = id ? { text: of ? `Loading the realistic look, ${n} of ${of}…` : "Loading the realistic look…", busy: true } : this._telling?.busy ? null : this._telling),
        failed: (id, error) => (console.warn("[home-3d]", error), tell(`Not everything loaded: ${error.message}`)),
        stopped: (text) => (this._setReal(false), tell(text)),
      });
      if (view.gone) return rooms.close();
      view.painter = rooms;
      rooms.follow(this._placed);
      this._telling = null;
      this.requestUpdate("_layer");
    } catch (error) {
      if (view.gone) return;
      console.warn("[home-3d]", error);
      this._setReal(false);
      tell(`The realistic look didn't load: ${error.message}`);
    } finally {
      if (this._fetching === view) this._fetching = null;
    }
  }

  _setReal(on) {
    this._real = on;
    this._choosing = false;
    this._telling = null;
    keep(REAL, on || null);
  }

  /** A realistic room is looked into from its own angle; leaving it brings the angle from before back. */
  _lookInside(view) {
    const inside = view.painter?.on && this._room && view.painter.pictureOf(this._room) ? this._room : null;
    if (inside === this._inside) return;
    this._inside = inside;
    if (inside) {
      this._before ??= this._angle;
      this._angle = "free";
      view.setAngle("free");
      view.lookInto(inside);
    } else {
      if (this._angle === "free") this._angle = this._before;
      this._before = null;
    }
  }

  _fit = () => (this._inside ? this._view?.lookInto(this._inside) : this._view?.fit(true));

  // ---- wall screen ----

  /** Fills the screen with the picture and a clock. After a minute untouched it goes back to the whole house. */
  _setWall(on) {
    this._wall = on;
    this._idle = on;
    keep(WALL, on || null);
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (on) this._rest();
  }

  /** The first touch of a wall screen at rest only wakes it: whoever taps it may not see yet what they tap. An alarm opens. */
  _rouse = (e) => {
    const alarm = this.renderRoot.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest(".beacon")).find(Boolean);
    this._wake(null);
    alarm?.press.tap();
  };

  _wake = (e) => {
    if (!this._wall || (e?.type === "pointerdown" && this._idle && this.config.wake !== "act")) return; // `_rouse` does it once the finger is up
    this._idle = false;
    clearTimeout(this._resting);
    this._resting = setTimeout(() => this._rest(), IDLE_MS);
  };

  _rest() {
    if (this._draft) return;
    Object.assign(this, { _idle: true, _room: null, _level: null, _open: null, _menu: null, _choosing: false, _layer: "lights" });
    this.updateComplete.then(() => this._view?.fit(true));
  }

  _tick = () => {
    this._now = Date.now();
    if (this._now - (this._loadsAt ?? 0) > 170000) {
      this._loadsAt = this._now;
      this._readLoads();
    }
  };

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._ticking);
    clearTimeout(this._resting);
    this._stop?.();
    this._stop = null;
    this._view?.destroy();
    this._view = this._inside = null;
  }

  connectedCallback() {
    super.connectedCallback();
    const stops = [this.cr?.on?.("home.changed", (home) => (this._home = home)), this.cr?.on?.("places.changed", this._aim)];
    this._stop = () => stops.forEach((stop) => stop?.());
    this.cr?.request("places.current").then(this._aim).catch(() => {});
    this.cr?.request("home.state").catch(() => {});
    this._ticking = setInterval(this._tick, 20000);
    setTimeout(this._tick, 1500); // once the devices are placed
    if (this.hasUpdated) this.requestUpdate("_layer"); // back on screen: the view is made again
  }

  _tints() {
    const tints = new Map();
    for (const room of this._plan.levels.flatMap((l) => l.rooms)) {
      const r = roomClimate(room, this._placed, this._readings);
      if (!r) continue;
      const c = comfort(r.value, r.unit);
      tints.set(room.id, { color: c < 0 ? "#3f8fd8" : c > 0 ? "#e2a02c" : "#8b9094", by: c === 0 ? 0.35 : 0.35 + 0.22 * Math.abs(c) });
    }
    return tints;
  }

  /** Rooms where something needs a hand: a device that is silent, a battery that is nearly empty. */
  _service() {
    const out = new Map();
    for (const c of this._chores) {
      if (c.when !== "due" || !c.room) continue;
      const had = out.get(c.room);
      out.set(c.room, { icon: had?.icon ?? c.icon, at: had ? had.at : c.at, label: had ? `${had.label.replace(/ \+\d+$/, "")} +${had.words.length}` : (c.label ?? c.name), words: [...(had?.words ?? []), `${c.name}, ${c.text}`] });
    }
    const add = (room, icon, words) => room && out.set(room, { ...(out.get(room)?.label ? out.get(room) : { icon }), words: [...(out.get(room)?.words ?? []), words] });
    for (const d of this._placed) {
      const r = this._readings.get(d.entity);
      if (r.missing) add(d.room, "offline", `${r.name} isn't reporting`);
    }
    for (const b of this._batteries) if (b.low) add(b.room, out.has(b.room) ? "offline" : "battery", `${this._readings.get(b.of).name}: battery ${b.percent}%`);
    return out;
  }

  _powerTints() {
    const all = new Map();
    for (const room of this._plan.levels.flatMap((l) => l.rooms)) {
      const w = roomWatts(this._placed.filter((d) => d.room === room.id), this._readings);
      if (w > 1) all.set(room.id, w);
    }
    // Ten times the power is one step stronger, so a lamp still shows next to a dryer.
    return new Map([...all].map(([id, w]) => [id, { color: "#9b7fe0", by: Math.min(0.75, 0.12 + 0.17 * Math.log10(w)) }]));
  }

  // ---- shown from elsewhere ----

  /** Another card asked for something on this page (services/places.js); null once this page is left. */
  _aim = (target) => {
    if (this.keeper || (target && target.path !== location.pathname)) return;
    this._from = target?.from ? target : null;
    if (!target) this._marked = null;
    else if (target.id !== this._aimed) this._target = target;
    this.requestUpdate("_layer");
  };

  /** Go to what was asked for: its room, its symbol marked, its alarm open. Nothing is switched. */
  _arrive() {
    const t = this._target;
    this._target = null;
    this._aimed = t.id;
    if (this._draft) return void this._say("Finish editing first, then ask for it again.");
    const ids = [t.entity, ...t.entities].filter(Boolean);
    const deviceOf = (id) => this.hass.entities?.[id]?.device_id;
    const alarm = t.system && this._alarms.find((a) => a.system === t.system && (!t.entities.length || t.entities.includes(a.entity)));
    const device =
      this._placed.find((d) => ids.includes(d.entity)) ??
      this._placed.find((d) => entitiesOf(d).some((id) => ids.includes(id))) ??
      this._placed.find((d) => deviceOf(d.entity) && ids.some((id) => deviceOf(id) === deviceOf(d.entity)));
    const room = alarm?.room ?? t.room ?? device?.room ?? null;
    this._wake(null);
    if (room && this._levelOf(room)) this._pickRoom(room);
    if (device && device.room === room) {
      this._marked = device.joined ?? device.entity;
      if (!inLayer(device, this._layer)) this._layer = device.layer;
    }
    if (alarm) this._open = `alarm:${quietKey(alarm)}`;
    this.updateComplete.then(() => this.renderRoot.querySelector(".drawer, .spot")?.scrollIntoView({ block: "nearest" }));
  }

  // ---- doing things ----

  /** While the picture is being edited nothing in the house is touched, whatever led here. */
  _inert() {
    if (this._draft) this._say("Finish editing first. Nothing was switched.");
    return Boolean(this._draft);
  }

  /** Work a device and say how it went on its own line, like Control Room's other cards. `command`: see view/abilities.js. */
  async _send(entity, command, value) {
    if (this._inert()) return false;
    const c = typeof command === "string" ? commandOf(command, value) : command;
    this._note(entity, { text: DOING[c.to ?? command] ?? "Setting…", level: "busy" });
    let answer;
    try {
      answer = c.action
        ? await this.cr.request("control.call", { action: c.action, data: c.data ?? {}, target: { entity_id: entity }, entity, ...(c.expect && { expect: c.expect }) }, { timeout: 60000 })
        : await this.cr.request("control.run", { entity, to: c.to, value: c.value }, { timeout: 150000 });
    } catch (err) {
      answer = { result: "failed", text: err?.message ?? String(err) };
    }
    if (answer?.result === "done" || answer?.result === "sent") {
      this._note(entity, null);
      return true;
    }
    const text = { no_response: "Didn't respond", unfinished: "Started, but didn't finish" }[answer?.result] ?? (answer?.text || "Didn't work");
    const work = { text, level: "warning", retry: () => this._send(entity, command, value) };
    this._note(entity, work);
    setTimeout(() => this._works.get(entity) === work && this._note(entity, null), NOTICE_MS);
    return false;
  }

  _note(entity, work) {
    const next = new Map(this._works);
    if (work) next.set(entity, work);
    else next.delete(entity);
    this._works = next;
  }

  async _ask(action, payload, said) {
    if (this._inert()) return;
    try {
      await this.cr.request(action, payload, { timeout: 90000 });
      if (said) this._say(said);
    } catch (err) {
      this._say(err?.message ?? String(err));
    }
  }

  _say = (message) => this.cr.request("notify.toast", { message }).catch(() => {});
  _hint = (what) => () => this._say(`Press and hold to ${what}`);

  /** A tap switches; what lets someone in or moves something heavy asks first; what has nothing to switch opens its menu. */
  _tap(d, el) {
    const work = this._works.get(d.entity);
    if (work?.level === "busy") return;
    if (work?.retry) return void work.retry();
    if (d.fan && this._layer === "more") return this._openMenu({ entity: d.entity }, el); // among the equipment it is the fan as much as the light
    const tap = tapOf(d, this.hass.states[d.entity]);
    if (!tap) return this._openMenu({ entity: d.entity }, el);
    if (tap.ask) return this._openMenu({ entity: d.entity, ask: true }, el);
    this._send(d.entity, tap.to);
  }

  _tapFan(d) {
    const work = this._works.get(d.fan);
    if (work?.level === "busy") return;
    if (work?.retry) return void work.retry();
    this._send(d.fan, this._readings.get(d.fan)?.on ? "off" : "on");
  }

  _toggleOpen(key) {
    this._open = this._open === key ? null : key;
  }

  _pin(entity, el) {
    const device = this._ownerOf(entity);
    if (device) this._tap(device, el);
  }

  /** A room's number: in the Lights view it switches the room's lights, elsewhere it leads to the room. A warning always leads to the room. */
  _chip(room, el, warns = false) {
    const lights = together(this._placed).filter((d) => d.room === room && d.kind === "light" && !this._readings.get(d.entity)?.missing);
    if (this._draft || warns || this._layer !== "lights" || !lights.length) return this._draft ? this._editRoom(room) : this._pickRoom(room);
    if (el) window.dispatchEvent(new CustomEvent("haptic", { detail: "light" }));
    this._switchRoom(lights);
  }

  _switchRoom(lights) {
    if (lights.some((d) => this._readings.get(d.entity)?.on)) this._allOff(lights);
    else this._lightsOn(lights);
  }

  // ---- the menu ----

  /** Opens beside what was held (`el`); on a phone at the bottom of the screen. */
  _openMenu(menu, el) {
    if (menu.entity) menu = { ...menu, entity: this._ownerOf(menu.entity)?.entity ?? menu.entity };
    const frame = this.renderRoot.querySelector(".frame").getBoundingClientRect();
    const at = (el?.isConnected ? el : this).getBoundingClientRect();
    this._menu = { ...menu, box: el ? { left: at.left - frame.left, right: at.right - frame.left, top: at.top - frame.top, bottom: at.bottom - frame.top } : null };
    this._opener = el ?? null;
    this.updateComplete.then(() => this.renderRoot.querySelector(".menu")?.focus({ preventScroll: true }));
  }

  _closeMenu = () => {
    if (!this._menu) return;
    this._menu = null;
    if (this._opener?.isConnected && !this._opener.hidden) this._opener.focus({ preventScroll: true });
    this._opener = null;
  };

  /** Beside what was pressed, inside the card. (On a phone the style sheet puts it at the bottom.) */
  _placeMenu() {
    const el = this.renderRoot.querySelector(".menu");
    const frame = this.renderRoot.querySelector(".frame");
    if (!el || !frame) return;
    const [W, H, w, h] = [frame.clientWidth, frame.clientHeight, el.offsetWidth, el.offsetHeight];
    const b = this._menu.box ?? { left: W / 2, right: W / 2 - w - 20, top: H / 2 - h / 2, bottom: H / 2 };
    const x = b.right + 10 + w <= W - 8 ? b.right + 10 : b.left - 10 - w >= 8 ? b.left - 10 - w : Math.max(8, W - w - 8);
    const y = Math.max(8, Math.min(H - h - 8, (b.top + b.bottom) / 2 - 40));
    el.style.setProperty("--x", `${Math.round(x)}px`);
    el.style.setProperty("--y", `${Math.round(y)}px`);
  }

  /** From the list: its room, with its menu open. */
  _show(entity, el) {
    const device = this._placed.find((d) => d.entity === entity);
    if (!device?.room) return this._more(entity);
    this._pickRoom(device.room);
    this._openMenu({ entity }, el);
  }

  _showAlarm(room) {
    const first = this._alarms.find((a) => a.room === room);
    this._pickRoom(room);
    if (first) this._open = `alarm:${quietKey(first)}`;
    this._bring();
  }

  _bring() {
    this.updateComplete.then(() => this.renderRoot.querySelector(".drawer")?.scrollIntoView({ block: "nearest" }));
  }

  _pickRoom(id) {
    this._room = id;
    this._open = null;
    this._menu = null;
    this._marked = null;
    if (id && this._level) this._level = this._levelOf(id).id;
    this.renderRoot.querySelector(".list")?.scrollTo({ top: 0 });
  }

  _levelOf = (room) => this._plan.levels.find((l) => l.rooms.some((r) => r.id === room));

  _more(entity) {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: entity }, bubbles: true, composed: true }));
  }

  /** An alarm's page is one of the control room dashboard's, whichever dashboard this card is on. */
  _page(view) {
    const path = view.startsWith("/") ? view : `/${this.config.dashboard ?? "control-room"}/${view}`;
    this.cr.request("nav.openHA", { path }).catch(() => {});
  }

  /** Turn several off at once, each checked. */
  _allOff(devices) {
    return this._several(devices.filter((d) => ENDS.has(domainOf(d.entity)) && this._readings.get(d.entity)?.on), "off");
  }

  _lightsOn(devices) {
    return this._several(
      devices.filter((d) => {
        const r = this._readings.get(d.entity);
        return d.kind === "light" && r && !r.on && !r.missing;
      }),
      "on",
    );
  }

  /** Each says on its own line how it went; which ones didn't do it is also said once for all of them. */
  async _several(devices, to) {
    if (this._inert()) return;
    const went = await Promise.all(together(devices).map(async (d) => ({ d, good: await this._send(d.entity, to) })));
    const not = went.filter((w) => !w.good).map((w) => this._readings.get(w.d.entity)?.name ?? w.d.entity);
    if (went.length > 1 && not.length) this._say(`${went.length - not.length} of ${went.length} ${to}. Didn't respond: ${not.join(", ")}`);
  }

  // ---- drawing ----

  render() {
    if (!this.config || !this.hass) return nothing;
    const { levels } = this._plan;
    const h = this.config.height;
    return html`<ha-card class="${this._wall ? "wall" : ""} ${this._wall && this._idle ? "idle" : ""}" style=${h && !this._wall ? `height:${h}` : ""} @pointerdown=${this._wake}><div class="frame" @wheel=${this._keepPage} @touchstart=${this._keepPage} @touchmove=${this._keepPage} @gesturestart=${this._keepPage} @gesturechange=${this._keepPage}>
      <div class="picture">
        <div class="stage" @contextmenu=${(e) => e.preventDefault()}></div>
        ${this._noView ? html`<p class="no-view">This browser can't draw the 3D picture. The list still works.</p>` : nothing}
        <div class="top">
          <div class="seg" role="group" aria-label="Floor">
            ${levels.length > 1 ? this._seg("All", !this._level, () => this._pickLevel(null)) : nothing}
            ${levels.map((l) => this._seg(l.name, this._level === l.id, () => this._pickLevel(l.id)))}
          </div>
          <div class="tools">
            <button type="button" class="tool views-open" title="Choose a view" aria-label="Choose a view" aria-expanded=${this._choosing} .press=${{ tap: () => (this._choosing = !this._choosing) }}>${icon("view")}<span>${viewName(this._angle)}</span></button>
            ${this._touched ? html`<button type="button" class="tool" title="Fit to screen" aria-label="Fit to screen" .press=${{ tap: this._fit }}>${icon("fit")}</button>` : nothing}
            ${this.config.realistic && !this._draft && !this._noView ? html`<button type="button" class="tool roomy" title="Realistic look" aria-label="Realistic look" aria-pressed=${this._real} .press=${{ tap: () => this._setReal(!this._real) }}>${icon("photo")}</button>` : nothing}
            ${this.isAdmin && !this._wall && !this._draft ? html`<button type="button" class="tool roomy" title="Edit the picture" aria-label="Edit the picture" .press=${{ tap: () => this._startEdit() }}>${icon("edit")}</button>` : nothing}
            ${this.keeper ? nothing : html`<button type="button" class="tool ${this._wall ? "" : "roomy"}" title=${this._wall ? "Leave the wall screen" : "Wall screen"} aria-label=${this._wall ? "Leave the wall screen" : "Wall screen"} .press=${{ tap: () => this._setWall(!this._wall) }}>${icon(this._wall ? "unwall" : "wall")}</button>`}
          </div>
        </div>
        ${this._renderSky()}
        ${this._noView ? nothing : this._renderNav()}
        ${this._wall && this._idle ? this._renderClock() : nothing}
        ${this._choosing ? this._renderViews() : nothing}
        ${this._telling && !(this._wall && this._idle) ? html`<button type="button" class="telling" role="status" .press=${{ tap: () => (this._telling = null) }}>${this._telling.text}</button>` : nothing}
        ${this._wall && this._idle && this.config.wake !== "act" ? html`<div class="asleep" @click=${this._rouse} @wheel=${this._wake}></div>` : nothing}
        ${this._plan.standIn ? html`<div class="stand-in">Stand-in floor plan, not your home</div>` : nothing}
        <div class="seg layers" role="group" aria-label="What to show">
          ${LAYERS.map((l) => this._seg(l.name, this._layer === l.id, () => ((this._layer = l.id), (this._open = this._menu = null)), l.icon))}
        </div>
      </div>
      <div class="list">${this._from && !this._draft ? html`<button type="button" class="option from" .press=${{ tap: () => this.cr.request("places.back").catch(() => {}) }}>${icon("back")}${this._from.back}</button>` : nothing}${this._draft ? this._renderEdit() : this._room ? this._renderRoom() : this._renderHome()}</div>
      ${this._menu ? renderMenu(this) : nothing}
    </div></ha-card>`;
  }

  /** The angles to look from, laid out around the house as on its drawing: the front is at the bottom. */
  _renderViews() {
    const go = (id) => html`<button type="button" class="view" data-at=${id} aria-pressed=${this._angle === id} .press=${{ tap: () => this._pickAngle(id) }}>${icon(id === "top" ? "top" : id === "free" ? "turnRight" : "arrow")}<span>${viewName(id)}</span></button>`;
    const shut = () => (this._choosing = false);
    return html`<div class="shade" @pointerdown=${shut}></div>
      <div class="views" role="dialog" aria-label="Choose a view" @keydown=${(e) => e.key === "Escape" && (e.stopPropagation(), shut())}>
        <div class="around">${Object.keys(ANGLES).filter((id) => id !== "free").map(go)}</div>
        <p>Corners are isometric. In these views the angle is locked: drag to move, pinch or scroll to zoom.</p>
        ${go("free")}
        <p>Free drag also turns and tilts.</p>
        ${this.config.realistic && !this._draft ? html`<button type="button" class="view cramped" aria-pressed=${this._real} .press=${{ tap: () => this._setReal(!this._real) }}>${icon("photo")}<span>Realistic look</span></button>` : nothing}
      </div>`;
  }

  _pickAngle(id) {
    this._choosing = false;
    keep(ANGLE, id);
    if (id === this._angle && id !== "free") this._view?.fit(true);
    this._angle = id;
  }

  /** A pinch that touches the picture, or a touchpad's, is for the picture: it must not zoom the whole page. In the list it still can. */
  _keepPage = (e) => {
    const inList = (el) => Boolean(el?.closest?.(".list"));
    if (e.type === "wheel" ? e.ctrlKey && !inList(e.target) : e.touches ? e.touches.length > 1 && [...e.touches].some((t) => !inList(t.target)) : !inList(e.target)) if (e.cancelable) e.preventDefault();
  };

  /** Zooming and turning without gestures; and, until the first time someone moves the picture, how that is done. */
  _renderNav() {
    const go = (name, sign, by) => html`<button type="button" class="tool" title=${name} aria-label=${name} .press=${{ tap: () => this._view?.nudge(by) }}>${icon(sign)}</button>`;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const free = this._angle === "free";
    const how = touch ? (free ? "Drag to move. Two fingers zoom, turn and tilt." : "Drag to move. Pinch to zoom.") : free ? "Drag to move, scroll to zoom, drag with the right button to turn." : "Drag to move, scroll to zoom.";
    return html`<div class="nav">
        <div>${go("Zoom in", "plus", { zoom: 0.67 })}${go("Zoom out", "minus", { zoom: 1.5 })}</div>
        ${free ? html`<div>${go("Turn left", "turnLeft", { turn: Math.PI / 4 })}${go("Turn right", "turnRight", { turn: -Math.PI / 4 })}</div>` : nothing}
      </div>
      ${this._newHere && !this._wall ? html`<p class="how">${how}</p>` : nothing}`;
  }

  _renderClock() {
    const on = this._placed.filter((d) => d.kind === "light" && this._readings.get(d.entity).on).length;
    const open = this._placed.filter((d) => ["lock", "door", "window", "garage"].includes(d.kind) && this._readings.get(d.entity).on).length;
    const date = new Intl.DateTimeFormat(this.hass.locale?.language ?? undefined, { weekday: "long", month: "long", day: "numeric" }).format(this._now);
    const night = new Date(this._now).getHours();
    return html`<div class="clock" ?data-night=${night >= 22 || night < 6}><strong>${this._clock(this._now)}</strong><span>${date}</span>
      <span>${on ? `${on} ${on === 1 ? "light" : "lights"} on` : "Lights off"}${open ? `, ${open} open or unlocked` : ""}</span></div>`;
  }

  /** Something to do: a tap opens its menu. */
  _renderChore(c, withRoom) {
    const open = this._open === c.id;
    const room = withRoom ? this._roomName(c.room) : "";
    return html`<li data-level=${c.when === "due" ? "advisory" : "normal"}>
      <button type="button" aria-expanded=${open} .press=${{ tap: () => this._toggleOpen(c.id), hold: () => this._toggleOpen(c.id) }}>${icon(c.icon)}<span>${c.name}<small>${c.text}${room ? `, ${room}` : ""}</small></span></button>
      ${open
        ? html`<div class="drawer">
            ${c.job
              ? c.job.done || domainOf(c.job.entity) === "counter"
                ? html`<button type="button" class="option hold" .press=${{ hold: () => this._jobDone(c), confirm: true, tap: this._hint(`mark ${c.name} as done`) }}>${icon("ok")}Hold: it's done</button>`
                : nothing
              : c.when === "due"
                ? this._option("ok", c.clear, () => this._clearChore(c))
                : nothing}
            ${withRoom && c.room ? this._option("top", "Show the room", () => this._pickRoom(c.room)) : nothing}
            ${c.job || c.entity ? this._option("info", "Details", () => this._more(c.entity ?? c.job.entity)) : nothing}
          </div>`
        : nothing}
    </li>`;
  }

  _renderSky() {
    const w = readWeather(this.hass.states[this._weather]);
    if (!w) return nothing;
    const outside = this._placed.find((d) => d.kind === "temperature" && this._outside(d.room) && Number.isFinite(this._readings.get(d.entity)?.value));
    const t = outside ? Math.round(this._readings.get(outside.entity).value) : w.temperature;
    const dark = this.hass.states["sun.sun"]?.state === "below_horizon";
    const words = dark && w.text === "Sunny" ? "Clear" : w.text;
    const look = w.storm ? "storm" : w.snow ? "snow" : w.rain ? "rain" : w.fog ? "fog" : w.cloud > 0.4 ? "cloud" : dark ? "night" : "sun";
    return html`<button type="button" class="sky" title="The weather" .press=${{ tap: () => this._more(this._weather) }}>${icon(look)}${t === null ? words : html`${t}°<span>${words}</span>`}</button>`;
  }

  _seg(name, on, go, sign = null) {
    return html`<button type="button" aria-pressed=${on} .press=${{ tap: go }}>${sign ? icon(sign) : nothing}<span>${name}</span></button>`;
  }

  _pickLevel(id) {
    this._open = this._menu = null;
    this._level = id;
    this._room = null;
    this._marked = null;
  }

  _pressButton(label, press, cls = "act", what = null) {
    return html`<button type="button" class=${cls} aria-label=${what ?? nothing} .press=${press}>${label}</button>`;
  }

  /** The words on top of the list: what this view is about, in one line, and the button that goes with it. */
  _renderHead() {
    const read = (d) => this._readings.get(d.entity);
    const here = this._placed.filter((d) => !this._level || d.level === this._level);
    const mine = here.filter((d) => inLayer(d, this._layer));
    const where = this._level ? this._plan.levels.find((l) => l.id === this._level).name : "";
    const place = where ? html`<p class="calm">${where}</p>` : nothing;
    if (this._layer === "climate") {
      const thermostats = mine.filter((d) => d.kind === "climate");
      const rooms = this._plan.levels.filter((l) => !this._level || l.id === this._level).flatMap((l) => l.rooms).filter((r) => !this._outside(r.id));
      const temps = rooms.map((r) => roomClimate(r, here, this._readings)?.value).filter(Number.isFinite);
      const [low, high] = [Math.round(Math.min(...temps)), Math.round(Math.max(...temps))];
      return html`<div class="head"><div class="count">${temps.length ? html`<strong>${low === high ? `${low}°` : `${low}° to ${high}°`}</strong> <span>inside</span>` : html`<strong class="words">No temperatures</strong>`}</div></div>${place}
        ${thermostats.length ? html`<ul class="devices">${thermostats.map((d) => this._renderDevice(d))}</ul>` : nothing}`;
    }
    if (this._layer === "security") {
      // One that has no place in the picture is still a way in.
      const entries = [...mine, ...(this._level ? [] : this._unplaced)].filter((d) => ["lock", "door", "window", "garage"].includes(d.kind));
      const open = entries.filter((d) => read(d).on).length;
      const silent = entries.filter((d) => read(d).missing).length;
      const sensors = mine.filter((d) => d.kind === "motion");
      const moving = sensors.filter((d) => read(d).on).map((d) => this._roomName(d.room));
      const words = !entries.length ? "No doors or locks" : silent === entries.length ? "Not known" : silent ? "Closed, as far as known" : "Closed and locked";
      return html`<div class="head"><div class="count">${open ? html`<strong>${open}</strong> open or unlocked` : html`<strong class="words">${words}</strong>`}</div></div>${place}
        ${silent ? html`<p class="calm">${silent} ${silent === 1 ? "door or lock isn't" : "doors or locks aren't"} reporting.</p>` : nothing}
        ${sensors.length ? html`<p class="calm">${moving.length ? `Motion in: ${[...new Set(moving)].join(", ")}` : sensors.every((d) => read(d).missing) ? "No motion sensor is reporting" : "No motion right now"}</p>` : nothing}`;
    }
    if (this._layer === "power") {
      const total = !this._level && this.config.power_total ? wattsOf(this.hass.states[this.config.power_total]) : null;
      const known = roomWatts(here, this._readings);
      const silent = mine.filter((d) => !Number.isFinite(read(d).watts)).length;
      const rest = total === null ? 0 : total - (known ?? 0);
      return html`<div class="head"><div class="count">${total === null && known === null ? html`<strong class="words">No power readings</strong>` : html`<strong>${wattText(total ?? known)}</strong> <span>${total === null ? "measured" : "in the whole home"}</span>`}</div></div>${place}
        ${rest > 20 ? html`<p class="calm">${wattText(rest)} of it isn't measured by room.</p>` : nothing}
        ${silent && known !== null ? html`<p class="calm">${silent} ${silent === 1 ? "meter isn't" : "meters aren't"} reporting${total === null ? ", so it's at least this" : ""}.</p>` : nothing}`;
    }
    if (this._layer === "more") {
      const on = mine.filter((d) => read(d).on).length;
      return html`<div class="head"><div class="count"><strong>${on}</strong> running or on <span>of ${mine.length}</span></div></div>${place}`;
    }
    const lights = here.filter((d) => d.kind === "light");
    if (!lights.length) return html`<div class="head"><div class="count"><strong class="words">No lights ${where ? "here" : "yet"}</strong></div></div>${place}`;
    const lit = lights.filter((d) => read(d).on);
    const can = together(lit).filter((d) => ENDS.has(domainOf(d.entity)));
    const [on, n] = [lit.length, can.length];
    const scope = where ? `: ${where}` : " in the whole home";
    return html`<div class="head">
        <div class="count"><strong>${on}</strong> ${on === 1 ? "light" : "lights"} on <span>of ${lights.length}</span></div>
        ${n ? this._pressButton(where ? `Hold: ${n} off` : "Hold: all off", { hold: () => this._allOff(can), confirm: true, tap: this._hint(`turn off ${n === 1 ? "the light" : `the ${n} lights`}${scope}`) }, "act", `Hold to turn off ${n} ${n === 1 ? "light" : "lights"}${scope}`) : nothing}
      </div>${place}
      ${on > n ? html`<p class="calm">${on - n} of them ${on - n === 1 ? "is" : "are"} left out of "off": ${on - n === 1 ? "a switch that only sounds like a light, or one" : "switches that only sound like lights, or ones"} you excluded.</p>` : nothing}`;
  }

  _outside = (id) => {
    const room = this._plan.levels.flatMap((l) => l.rooms).find((r) => r.id === id);
    return !room || room.outdoor || room.away;
  };

  _renderHome() {
    const order = { alarm: 0, warning: 1, advisory: 2 };
    const home = this._layer === "lights"; // the other views keep to their subject, and to what is urgent
    const said = new Set([...this._alarms, ...this._quieted].map((a) => a.entity));
    const attention = [...this._placed, ...this._unplaced]
      .map((d) => ({ d, r: this._readings.get(d.entity) }))
      .filter(({ d, r }) => r && r.level !== "normal" && !entitiesOf(d).some((id) => said.has(id)))
      .filter(({ d, r }) => home || r.level !== "advisory" || inLayer(d, this._layer))
      .sort((a, b) => order[a.r.level] - order[b.r.level]);
    const todo = home ? this._chores.filter((c) => c.when === "due" || c.when === "soon") : [];
    // What is under To do already isn't said twice.
    const twice = (a) => a.level === "advisory" && todo.some((c) => c.job && (a.entity === c.job.entity || a.message?.toLowerCase().includes(c.name.toLowerCase())));
    const alarms = this._alarms.filter((a) => (home || a.level !== "advisory") && !twice(a));
    const deviceOf = (id) => this.hass.entities?.[id]?.device_id;
    const same = new Set(alarms.map((a) => a.entity && deviceOf(a.entity)).filter(Boolean));
    const quiet = attention.filter(({ d }) => !same.has(deviceOf(d.entity)));
    const rows = [
      ...alarms.map((a) => ({ level: a.level, name: a.system, draw: () => this._renderAlarm(a, true) })),
      ...quiet.map(({ d, r }) => ({
        level: r.level,
        name: r.name,
        draw: () => {
          const room = this._roomName(d.room);
          const text = [r.text, room || (this._unplaced.includes(d) ? "not in the picture" : "")].filter(Boolean).join(", ");
          return html`<li data-level=${r.level}>
            <button type="button" .press=${{ tap: (el) => this._show(d.entity, el), hold: (el) => this._openMenu({ entity: d.entity }, el) }}>${icon(r.icon)}<span>${r.name}<small>${text}</small></span></button>
          </li>`;
        },
      })),
    ];
    // Blue is only good to know: more than two share a line, so they don't push the rooms away.
    const urgent = rows.filter((x) => x.level !== "advisory");
    const notes = rows.filter((x) => x.level === "advisory");
    const missing = this._placed.filter((d) => this._readings.get(d.entity).missing).length;
    const flat = this._batteries.filter((b) => b.low).length;
    const levels = this._plan.levels.filter((l) => !this._level || l.id === this._level);
    const nobody = this._alarmList === "offline" || (this._alarmList === "missing" && Boolean(this._raw.alarms)); // a list that is asked for but isn't there
    const calm = !this._placed.length && !this._unplaced.length ? "No devices yet." : this._quieted.length ? "Nothing but what's quieted." : missing ? "Nothing that reports needs attention." : "Nothing needs attention.";
    return html`
      ${this._renderHead()}
      ${nobody ? html`<p class="calm">${icon("alert")} Your alarm list isn't reporting, so problems may not show here.</p>` : nothing}
      ${rows.length
        ? html`<ul class="attention">
            ${urgent.map((x) => x.draw())}
            ${notes.length > 2
              ? html`<li data-level="advisory"><button type="button" aria-expanded=${this._notes} .press=${{ tap: () => (this._notes = !this._notes) }}>${icon("info")}<span>${notes.length} things to know<small>${this._notes ? "Tap to fold them away" : [...new Set(notes.map((x) => x.name))].join(", ")}</small></span></button></li>`
              : nothing}
            ${notes.length <= 2 || this._notes ? notes.map((x) => x.draw()) : nothing}
          </ul>`
        : nobody || !home
          ? nothing
          : html`<p class="calm">${icon("ok")} ${calm}</p>`}
      ${todo.length ? html`<h3>To do</h3><ul class="attention">${todo.map((c) => this._renderChore(c, true))}</ul>` : nothing}
      ${levels.map((l) => {
        const rooms = l.rooms.filter((r) => this._placed.some((d) => d.room === r.id && (inLayer(d, this._layer) || (this._layer === "lights" && d.kind === "temperature"))));
        return rooms.length ? html`<h3>${l.name}</h3><ul class="rooms">${this._ranked(rooms).map((r) => this._renderRoomRow(r))}</ul>` : nothing;
      })}
      <div class="foot">
        ${missing ? html`<p>${missing} ${missing === 1 ? "device isn't" : "devices aren't"} reporting. Hollow pins mark them.</p>` : nothing}
        ${flat ? html`<p>${flat} ${flat === 1 ? "battery is" : "batteries are"} low.</p>` : nothing}
${this.isAdmin ? html`<button type="button" class="link" .press=${{ tap: () => this._startEdit() }}>${icon("edit")} Edit the picture${this._unplaced.length ? ` (${this._unplaced.length} not placed)` : ""}</button>` : nothing}
      </div>`;
  }

  /** In the power view, what uses most comes first. */
  _ranked(rooms) {
    if (this._layer !== "power") return rooms;
    const w = (r) => roomWatts(this._placed.filter((d) => d.room === r.id), this._readings) ?? 0;
    return [...rooms].sort((a, b) => w(b) - w(a));
  }

  /** An alarm: a tap opens its menu, with what the control room's alarm list offers for it. */
  _renderAlarm(a, withRoom) {
    const key = `alarm:${quietKey(a)}`;
    const open = this._open === key;
    const since = Date.parse(a.since);
    const hours = a.level === "alarm" ? 1 : 8;
    const quiet = (until) => () => {
      this._open = null;
      this._ask("alarms.quiet", { key: quietKey(a), name: `${a.system}: ${a.message}`.slice(0, 200), until }, `Quiet ${until ? `for ${hours} ${hours === 1 ? "hour" : "hours"}` : "until it clears"}. Alerts still go out.`);
    };
    const room = withRoom ? this._roomName(a.room) : "";
    return html`<li data-level=${a.quiet ? "normal" : a.level}>
      <button type="button" aria-expanded=${open} .press=${{ tap: () => this._toggleOpen(key), hold: () => this._toggleOpen(key) }}>
        ${icon(a.quiet ? "bellOff" : "alert")}<span>${a.system}<span class="sr">, ${a.level}</span><small>${a.message}${room ? html`<br />${room}` : nothing}</small></span>
      </button>
      ${open
        ? html`<div class="drawer">
            ${Number.isFinite(since) ? html`<p>Since ${this._when(since)}.</p>` : nothing}
            ${a.entity ? this._option("info", "Details", () => this._more(a.entity)) : nothing}
            ${a.view ? this._option("page", "Open its page", () => this._page(a.view)) : nothing}
            ${withRoom && a.room ? this._option("top", "Show the room", () => this._showAlarm(a.room)) : nothing}
            ${a.quiet
              ? this._option("bell", "Show it again", () => ((this._open = null), this._ask("alarms.unquiet", { key: a.quiet.key })))
              : html`${a.level === "alarm" ? nothing : this._option("bellOff", "Quiet until it clears", quiet(null))}${this._option("bellOff", `Quiet for ${hours} ${hours === 1 ? "hour" : "hours"}`, quiet(Date.now() + hours * HOUR))}`}
          </div>`
        : nothing}
    </li>`;
  }

  _option(name, label, run) {
    return html`<button type="button" class="option" .press=${{ tap: run }}>${icon(name)}${label}</button>`;
  }

  _clock(at) {
    const l = this.hass.locale ?? {};
    const twelve = l.time_format === "12" ? true : l.time_format === "24" ? false : undefined;
    return new Intl.DateTimeFormat(l.language ?? undefined, { hour: "numeric", minute: "2-digit", hour12: twelve }).format(at);
  }

  _when(at) {
    const day = new Date(at).toDateString() === new Date().toDateString() ? "" : `${new Intl.DateTimeFormat(this.hass.locale?.language ?? undefined, { month: "short", day: "numeric" }).format(at)}, `;
    return `${day}${this._clock(at)}`;
  }

  _roomName = (id) => this._plan.levels.flatMap((l) => l.rooms).find((r) => r.id === id)?.name ?? "";

  _renderRoomRow(room) {
    const here = this._placed.filter((d) => d.room === room.id);
    const read = (d) => this._readings.get(d.entity);
    const lights = here.filter((d) => d.kind === "light");
    const on = lights.filter((d) => read(d).on).length;
    const able = together(lights);
    let words = "";
    if (this._layer === "climate") {
      const temp = roomClimate(room, here, this._readings);
      words = temp ? `${Math.round(temp.value * 10) / 10}°` : "No reading";
    } else if (this._layer === "power") {
      const w = roomWatts(here, this._readings);
      words = w === null ? "No reading" : wattText(w);
    } else if (this._layer === "security") {
      const all = here.filter((d) => inLayer(d, "security"));
      const open = all.filter((d) => d.kind !== "motion" && read(d).on).map((d) => read(d).text);
      const motion = all.filter((d) => d.kind === "motion").map(read);
      const silent = all.filter((d) => read(d).missing).length;
      words = open.length ? open.join(", ") : motion.some((r) => r.on) ? "Motion" : silent === all.length ? "Not reporting" : silent ? `${silent} not reporting` : motion.length === all.length ? "Quiet" : "Secure";
    } else if (this._layer === "more") {
      const busy = here.filter((d) => inLayer(d, "more") && read(d).on);
      words = busy.length > 1 ? `${busy.length} on` : busy.length ? read(busy[0]).name : "Nothing on";
    } else {
      const temp = roomClimate(room, here, this._readings);
      words = [temp ? `${Math.round(temp.value)}°` : "", lights.length ? (on ? `${on} of ${lights.length} on` : "Off") : ""].filter(Boolean).join(", ");
    }
    return html`<li>
      <button type="button" class="room" .press=${{ tap: () => this._pickRoom(room.id) }}><span>${room.name}</span><small>${words}</small></button>
      ${this._layer !== "lights" ? nothing : able.length ? this._toggle(`${room.name} lights`, able.some((d) => read(d).on), () => this._switchRoom(able)) : html`<span class="gap"></span>`}
    </li>`;
  }

  _toggle(label, on, go, disabled = false, busy = false) {
    return html`<button type="button" class="switch ${busy ? "busy" : ""}" role="switch" aria-checked=${on} aria-label=${label} ?disabled=${disabled} .press=${{ tap: go }}><i></i></button>`;
  }

  _renderRoom() {
    const here = this._placed.filter((d) => d.room === this._room);
    const read = (d) => this._readings.get(d.entity);
    const level = this._levelOf(this._room);
    const alarms = [...this._alarms, ...this._quieted].filter((a) => a.room === this._room);
    const lights = together(here).filter((d) => d.kind === "light" && !read(d).missing);
    const lit = lights.filter((d) => read(d).on).length;
    // "Everything" is what the control room's own room card turns off: lights, fans and players. Never a plug: it could be a freezer's.
    const all = together(here).filter((d) => ["light", "fan", "media"].includes(d.kind) && read(d).on);
    // What this view is about comes first.
    const layers = [...LAYERS].sort((a, b) => (b.id === this._layer) - (a.id === this._layer)).filter((l) => l.id !== "power" || this._layer === "power");
    const shown = new Set();
    const watts = roomWatts(here, this._readings);
    return html`
      <div class="head room-head">
        <button type="button" class="tool" aria-label="Back to the whole home" .press=${{ tap: () => this._pickRoom(null) }}>${icon("back")}</button>
        <div><h2>${this._roomName(this._room)}</h2><small>${[level?.name, watts !== null && watts >= 1 ? wattText(watts) : ""].filter(Boolean).join(", ")}</small></div>
      </div>
      ${lights.length || all.length
        ? html`<div class="pair room-acts">
            ${lights.length ? this._pressButton(lit ? "Lights off" : "Lights on", { tap: () => (lit ? this._allOff(lights) : this._lightsOn(lights)) }) : nothing}
            ${all.length > lit ? this._pressButton("Hold: everything off", { hold: () => this._allOff(all), confirm: true, tap: this._hint("turn off the lights, fans and players here") }) : nothing}
          </div>`
        : nothing}
      ${alarms.length ? html`<ul class="attention">${alarms.map((a) => this._renderAlarm(a, false))}</ul>` : nothing}
      ${this._chores.some((c) => c.room === this._room) ? html`<h3>To do</h3><ul class="attention">${this._chores.filter((c) => c.room === this._room).map((c) => this._renderChore(c, false))}</ul>` : nothing}
      ${here.length
        ? layers.map((layer) => {
            const list = here.filter((d) => inLayer(d, layer.id) && !d.joined && !shown.has(d.entity));
            for (const d of list) shown.add(d.entity);
            return list.length ? html`<h3>${layer.name}</h3><ul class="devices">${list.map((d) => this._renderDevice(d))}</ul>` : nothing;
          })
        : html`<p class="calm">Nothing is placed in this room yet.</p>`}
      ${this._renderFixtures(level)}`;
  }

  /** The lights here without a switch of their own, counted by name: ones wired to another device, and ones nothing controls. */
  _renderFixtures(level) {
    const groups = new Map();
    for (const f of level?.fixtures ?? []) {
      if (roomAt(level, f.at)?.id !== this._room) continue;
      const title = f.entity ? `Follows ${this._readings.get(f.entity)?.name ?? f.entity}` : "Not in Home Assistant";
      if (!groups.has(title)) groups.set(title, new Map());
      const count = groups.get(title);
      count.set(f.name, (count.get(f.name) ?? 0) + 1);
    }
    return [...groups].map(
      ([title, count]) => html`<h3>${title}</h3><p class="calm">${[...count].map(([name, n]) => (n > 1 ? `${name} × ${n}` : name)).join(", ")}</p>`,
    );
  }

  /** One device: tap its line for what it usually does, hold it for its menu. */
  _renderDevice(d) {
    const r = this._readings.get(d.entity);
    const work = this._works.get(d.entity);
    const busy = work?.level === "busy";
    const state = this.hass.states[d.entity];
    const tap = tapOf(d, state);
    const target = d.kind === "climate" && abilities(d, state).find((c) => c.id === "target");
    const toggles = tap && !tap.ask && ["on", "off"].includes(tap.to) && domainOf(d.entity) !== "media_player";
    const timer = this._timer(d.entity);
    const battery = this._batteries.find((b) => b.of === d.entity && b.low);
    const fan = d.fan && this._readings.get(d.fan);
    const spin = this._works.get(d.fan);
    const text = !work && spin ? `Fan: ${spin.text}` : work ? `${work.text}${work.retry ? ", tap to try again" : ""}` : [r.text, timer ? `off at ${this._clock(Date.parse(timer.at))}` : "", battery ? `battery ${battery.percent}%` : ""].filter(Boolean).join(", ");
    return html`<li data-level=${work?.level === "warning" ? "warning" : r.level} class="${r.missing ? "missing" : ""} ${this._menu?.entity === d.entity ? "open" : ""} ${this._marked === d.entity ? "spot" : ""}">
      <button type="button" class="what" title=${tap ? `Tap: ${tap.label.toLowerCase()}. Hold: more` : "Tap for more"} .press=${{ tap: (el) => this._tap(d, el), hold: (el) => this._openMenu({ entity: d.entity }, el) }}>
        ${icon(r.icon)}<span>${r.name}<small>${text}</small></span>
      </button>
      ${fan && !fan.missing ? html`<button type="button" class="tool spin ${fan.on ? "on" : ""}" title="Fan" aria-label="${r.name}: fan" aria-pressed=${fan.on} ?disabled=${spin?.level === "busy"} .press=${{ tap: () => this._tapFan(d), hold: (el) => this._openMenu({ entity: d.entity }, el) }}>${icon("fan")}</button>` : nothing}
      ${target
        ? html`<span class="step">
            <button type="button" class="tool" aria-label="Lower ${r.name}" .press=${{ tap: () => this._setTarget(`${d.entity} target`, d.entity, target, -1) }}>${icon("minus")}</button><b>${this._targets?.get(`${d.entity} target`) ?? target.now}°</b>
            <button type="button" class="tool" aria-label="Raise ${r.name}" .press=${{ tap: () => this._setTarget(`${d.entity} target`, d.entity, target, 1) }}>${icon("plus")}</button></span>`
        : toggles
          ? this._toggle(r.name, r.on, () => this._tap(d), r.missing, busy)
          : tap
            ? this._pressButton(`${tap.label}${tap.ask ? "…" : ""}`, { tap: (el) => this._tap(d, el) })
            : nothing}
    </li>`;
  }

  _timer = (entity) => this._home.later?.find((item) => item.target?.entity_id?.includes(entity));

  /** Several presses in a row count together, and only the last is sent. `c`: the control, from view/abilities.js. */
  _setTarget(id, entity, c, sign) {
    this._targets ??= new Map();
    const to = Math.max(c.min, Math.min(c.max, (this._targets.get(id) ?? c.now) + c.step * sign));
    this._targets.set(id, to);
    this.requestUpdate("_layer");
    this._setting ??= new Map();
    clearTimeout(this._setting.get(id));
    this._setting.set(
      id,
      setTimeout(async () => {
        await this._send(entity, c.send(to));
        this._targets.delete(id);
        this.requestUpdate("_layer");
      }, 900),
    );
  }

  static styles = [css`
    :host {
      ${unsafeCSS(TOKENS_CSS)}
      --h3-ink: var(--primary-text-color, #e4e6e7);
      --h3-soft: var(--secondary-text-color, #9ba1a5);
      --h3-card: var(--ha-card-background, var(--card-background-color, #1c1f21));
      --h3-line: var(--divider-color, rgba(127, 127, 127, 0.25));
      --h3-accent: var(--primary-color, #03a9f4);
      --h3-fill: color-mix(in srgb, var(--h3-ink) 9%, transparent);
      --h3-cut: color-mix(in srgb, var(--h3-ink) 42%, var(--h3-card));
      --h3-leaf: color-mix(in srgb, var(--h3-ink) 30%, var(--h3-card));
      --h3-lit: #ffcf7d;
      display: block;
      height: 100%;
      color: var(--h3-ink);
      font-size: 15px;
      line-height: 1.4;
    }
    * { box-sizing: border-box; }
    ha-card {
      container: home / size;
      display: block;
      height: 100%;
      min-height: 480px;
      overflow: hidden;
      background: var(--h3-card);
    }
    /* A panel view gives the card no height of its own: fill the screen under Home Assistant's header. */
    :host([layout="panel"]) ha-card { height: calc(100dvh - var(--header-height, 56px)); border-radius: 0; border: 0; }
    .picture { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; }
    .stage { position: absolute; inset: 0; overflow: hidden; }
    .stage { cursor: grab; }
    .stage:active { cursor: grabbing; }
    .picture, .picture *, .shade { touch-action: none; } /* a drag or a pinch may begin on a symbol or a button; the page never zooms with it */
    .picture .seg, .picture .seg * { touch-action: pan-x; }
    .menu, .menu button { touch-action: pan-y; }
    .stage, .stage * { user-select: none; -webkit-user-select: none; }
    .stage canvas { width: 100%; height: 100%; display: block; outline: none; }
    .nav { position: absolute; right: 12px; bottom: 72px; display: grid; gap: 8px; }
    .nav div { display: grid; border-radius: 12px; background: color-mix(in srgb, var(--h3-card) 88%, var(--h3-ink)); }
    .how { position: absolute; left: 50%; bottom: 74px; transform: translateX(-50%); width: max-content; max-width: calc(100% - 140px); margin: 0; padding: 7px 13px; border-radius: 10px; background: var(--h3-ink); color: var(--h3-card); font-size: 14px; text-align: center; text-wrap: balance; pointer-events: none; }
    .list { flex: 0 0 340px; overflow-y: auto; padding: 16px 20px 24px; border-inline-start: 1px solid var(--h3-line); overscroll-behavior: contain; }
    .frame { display: flex; width: 100%; height: 100%; }
    @container home (max-width: 760px) {
      .frame { flex-direction: column; }
      .picture { flex: 1 1 58%; }
      .list { flex: 1 1 42%; min-height: 0; border-inline-start: 0; border-top: 1px solid var(--h3-line); padding: 10px 16px 24px; }
    }

    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
    button:disabled { cursor: default; opacity: 0.45; }
    button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid var(--h3-accent); outline-offset: 2px; }
    .icon { width: 22px; height: 22px; fill: currentColor; flex: none; }
    ul { list-style: none; margin: 0; padding: 0; }
    small { display: block; color: var(--h3-soft); font-size: 13px; }
    h2 { margin: 0; font-size: 20px; line-height: 1.2; font-weight: 600; }
    h3 { margin: 22px 0 4px; font-size: 14px; font-weight: 600; color: var(--h3-soft); }

    .top { position: absolute; inset: 12px 12px auto; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; pointer-events: none; }
    .top > *, .layers { pointer-events: auto; }
    .seg { display: flex; padding: 3px; border-radius: 12px; background: color-mix(in srgb, var(--h3-card) 88%, var(--h3-ink)); max-width: 100%; box-sizing: border-box; overflow-x: auto; scrollbar-width: none; }
    .seg button { min-height: 38px; padding: 0 13px; border-radius: 9px; font-size: 14px; font-weight: 500; color: var(--h3-soft); white-space: nowrap; }
    .seg button[aria-pressed="true"] { background: var(--h3-card); color: var(--h3-ink); }
    .layers { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 16px); }
    .tools { display: flex; gap: 6px; margin-inline-start: auto; }
    .tool { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px; flex: none; }
    .tools .tool { background: color-mix(in srgb, var(--h3-card) 88%, var(--h3-ink)); }
    .views-open { display: flex; align-items: center; gap: 7px; width: auto; padding: 0 13px 0 11px; font-size: 14px; font-weight: 500; white-space: nowrap; }
    .views { position: absolute; z-index: 9; top: 64px; right: 12px; width: 316px; max-width: calc(100% - 24px); box-sizing: border-box; padding: 12px; border-radius: 16px; background: var(--h3-card); box-shadow: 0 8px 30px rgb(0 0 0 / 0.35); max-height: calc(100% - 72px); overflow-y: auto; }
    .views p { margin: 8px 4px 12px; font-size: 13px; line-height: 1.35; color: var(--h3-soft); }
    .views p:last-child { margin-bottom: 0; }
    .around { display: grid; gap: 6px; grid-template: "rl r rr" "x t y" "fl f fr" / 1fr 1fr 1fr; }
    .view { display: grid; justify-items: center; align-content: center; gap: 3px; min-height: 58px; border-radius: 11px; background: var(--h3-fill); font-size: 13px; font-weight: 500; }
    .views > .view { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 46px; font-size: 14px; }
    .view[aria-pressed="true"] { background: color-mix(in srgb, var(--h3-accent) 32%, transparent); box-shadow: inset 0 0 0 1.5px var(--h3-accent); }
    [data-at="rearLeft"] { grid-area: rl; } [data-at="rearLeft"] .icon { transform: rotate(45deg); }
    [data-at="rear"] { grid-area: r; } [data-at="rear"] .icon { transform: rotate(90deg); }
    [data-at="rearRight"] { grid-area: rr; } [data-at="rearRight"] .icon { transform: rotate(135deg); }
    [data-at="top"] { grid-area: t; }
    [data-at="frontLeft"] { grid-area: fl; } [data-at="frontLeft"] .icon { transform: rotate(-45deg); }
    [data-at="front"] { grid-area: f; } [data-at="front"] .icon { transform: rotate(-90deg); }
    [data-at="frontRight"] { grid-area: fr; } [data-at="frontRight"] .icon { transform: rotate(-135deg); }
    .tools .tool[aria-pressed="true"] { background: color-mix(in srgb, var(--h3-accent) 32%, var(--h3-card)); box-shadow: inset 0 0 0 1.5px var(--h3-accent); }
    .cramped.view { display: none; }
    .telling { position: absolute; z-index: 5; left: 50%; bottom: 74px; transform: translateX(-50%); width: max-content; max-width: min(420px, calc(100% - 32px)); box-sizing: border-box; padding: 10px 14px; border-radius: 11px; background: var(--h3-card); box-shadow: 0 2px 12px rgb(0 0 0 / 0.3); font-size: 14px; line-height: 1.35; text-align: start; }
    .stand-in { position: absolute; top: 64px; left: 12px; padding: 3px 9px; border-radius: 8px; background: color-mix(in srgb, var(--h3-card) 82%, transparent); font-size: 13px; color: var(--h3-soft); pointer-events: none; }
    .no-view { position: absolute; inset: 40% 24px auto; text-align: center; color: var(--h3-soft); }
    .layers .icon { display: none; }
    @container home (max-width: 760px) {
      .roomy { display: none; }
      .cramped.view { display: flex; }
      .top { inset: 8px 8px auto; flex-wrap: nowrap; }
      .views { right: 8px; top: 58px; }
      .views-open { width: 44px; padding: 0; justify-content: center; }
      .views-open span { display: none; }
      .top .seg button { padding: 0 9px; font-size: 13px; min-height: 40px; }
      .layers { bottom: 8px; width: calc(100% - 16px); }
      .layers button { flex: 1 1 0; display: grid; justify-items: center; gap: 1px; padding: 5px 0 4px; font-size: 11px; line-height: 1.2; }
      .layers .icon { display: block; }
    }

    .pins { position: absolute; inset: 0; isolation: isolate; pointer-events: none; overflow: hidden; }
    .pin, .chip { position: absolute; left: 0; top: 0; pointer-events: auto; }
    .pin[hidden], .chip[hidden] { display: none; }
    .pin { min-width: 40px; height: 40px; display: grid; place-items: center; }
    .pin span { display: flex; align-items: center; justify-content: center; gap: 2px; min-width: 28px; height: 28px; padding: 0 4px; border-radius: 14px; background: color-mix(in srgb, var(--h3-card) 86%, var(--h3-ink)); color: var(--h3-ink); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35); }
    .pin svg { width: 18px; height: 18px; fill: currentColor; }
    .pin.light svg { width: 21px; height: 21px; }
    .spin { color: var(--h3-soft); }
    .spin.on { color: var(--cr-advisory); }
    /* The lamp, lock or door itself is what is pressed (view/models.js): its button stays for the keyboard and for something to say. */
    .pin.bare { pointer-events: none; }
    .pin.bare:not([data-say]):not(:focus-visible) span { opacity: 0; }
    .pin.bare[data-say] { pointer-events: auto; }
    .pin.bare[data-work="busy"] { pointer-events: none; }
    .pin b { font-size: 13px; font-weight: 600; padding-inline-end: 3px; }
    .pin b:empty { display: none; }
    .pin.light.on span { background: var(--glow, var(--h3-lit)); color: #2a2110; }
    .pin.missing span { background: none; box-shadow: none; border: 1.5px dashed var(--h3-soft); color: var(--h3-soft); }
    .pin[data-level="advisory"] span { background: var(--cr-advisory); color: #fff; }
    .pin[data-level="warning"] span { background: var(--cr-warning); color: #1d1600; }
    .pin[data-level="alarm"] span { background: var(--cr-alarm); color: #fff; }
    .pin.placing { cursor: grab; }
    .pin.picked { z-index: 2; }
    .pin.picked span { outline: 2.5px solid var(--h3-accent); outline-offset: 2px; }
    .pin[data-holding] span, .pin:active span { transform: scale(0.92); }
    .pin[data-work="busy"] span { animation: working 0.9s ease-in-out infinite alternate; }
    .pin[data-work="warning"] span { background: var(--cr-warning); color: #1d1600; }
    @keyframes working { to { opacity: 0.35; } }
    .pin.held { cursor: grabbing; z-index: 2; }
    .pin.held span { outline: 2px solid var(--h3-accent); }
    .chip { min-width: 40px; height: 40px; display: grid; place-items: center; font-size: 13px; font-weight: 600; color: var(--h3-ink); }
    .chip::before { content: ""; position: absolute; width: 26px; height: 26px; border-radius: 13px; z-index: -1; background: color-mix(in srgb, var(--h3-card) 80%, var(--h3-ink)); box-shadow: 0 1px 3px rgb(0 0 0 / 0.35); }
    .sign { position: absolute; left: 0; top: 0; pointer-events: auto; min-height: 40px; padding: 0 12px; border-radius: 12px; font-size: 14px; font-weight: 500; white-space: nowrap; background: color-mix(in srgb, var(--h3-card) 88%, var(--h3-ink)); }
    .sign[hidden] { display: none; }
    .sign[data-side="right"]::after { content: " \\2192"; }
    .sign[data-side="left"]::before { content: "\\2190 "; }
    .fixture { position: absolute; left: 0; top: 0; width: 20px; height: 20px; display: grid; place-items: center; border-radius: 50%; border: 1px solid var(--h3-pale, #c9cdd0); color: var(--h3-pale, #c9cdd0); background: rgb(0 0 0 / 0.45); pointer-events: auto; }
    .fixture svg { width: 14px; height: 14px; fill: currentColor; }
    button.fixture { padding: 0; }
    button.fixture::after { content: ""; position: absolute; inset: -10px; } /* easier to hit than it looks */
    .fixture.on { background: var(--h3-lit); color: #2a2110; }
    .fixture[hidden] { display: none; }
    .chip.quiet { font-size: 0; }
    .chip.quiet::before { width: 12px; height: 12px; }
    .chip.on { color: #2a2110; }
    .chip.on::before { background: var(--h3-lit); }
    .chip[data-level="advisory"] { color: #fff; }
    .chip[data-level="advisory"]::before { background: var(--cr-advisory); }
    .chip[data-level="alarm"] { color: #fff; }
    .chip[data-level="alarm"]::before { background: var(--cr-alarm); }
    .chip.wide { padding: 0 8px; }
    .chip.wide::before { inset: 7px 0; width: auto; height: auto; }
    .pin.running span { box-shadow: 0 0 0 2px var(--cr-advisory); }
    .pin.moved span { background: var(--cr-advisory); color: #fff; }
    .beacon { position: absolute; left: 0; top: 0; pointer-events: auto; display: flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 11px 0 9px; border-radius: 12px; font-size: 14px; font-weight: 600; white-space: nowrap; background: var(--mark, var(--h3-soft)); color: #fff; box-shadow: 0 2px 8px rgb(0 0 0 / 0.4); z-index: 1; }
    .beacon::after { content: ""; position: absolute; top: 100%; left: 50%; margin-left: -6px; border: 6px solid transparent; border-top-color: var(--mark, var(--h3-soft)); }
    .beacon[hidden] { display: none; }
    .beacon svg { width: 20px; height: 20px; fill: currentColor; flex: none; }
    .beacon[data-level="warning"] { color: #1d1600; }
    .beacon[data-level="advisory"] { min-height: 32px; padding: 0 9px 0 7px; font-size: 13px; }
    .beacon[data-level="service"] { min-height: 30px; padding: 0 7px; background: color-mix(in srgb, var(--h3-card) 80%, var(--h3-ink)); color: var(--h3-ink); --mark: color-mix(in srgb, var(--h3-card) 80%, var(--h3-ink)); }
    .beacon[data-level="service"] span:empty { display: none; }
    .beacon[data-level="advisory"], .beacon[data-level="advisory"]::after { --mark: var(--cr-advisory); }
    .beacon[data-level="warning"] { --mark: var(--cr-warning); }
    .beacon[data-level="alarm"] { --mark: var(--cr-alarm); }
    /* On a wall: the picture and a clock, over everything Home Assistant draws around the card. */
    ha-card.wall { position: fixed; inset: 0; z-index: 7; height: 100dvh !important; border-radius: 0; border: 0; }
    .wall.idle .list, .wall.idle .stand-in, .wall.idle .top, .wall.idle .nav, .wall.idle .layers { display: none; }
    .wall.idle .sky { bottom: auto; top: 28px; left: auto; right: 28px; font-size: 24px; background: none; }
    .wall.idle .sky .icon { width: 34px; height: 34px; }
    .asleep { position: absolute; inset: 0; z-index: 10; }
    .clock { position: absolute; top: 22px; left: 30px; display: grid; color: var(--h3-soft); font-size: 18px; pointer-events: none; }
    .clock strong { font-size: clamp(52px, 9cqh, 96px); line-height: 1.05; font-weight: 500; color: var(--h3-ink); font-variant-numeric: tabular-nums; }
    .wall.idle .picture:has(.clock[data-night]) { filter: brightness(0.55); }
    @container home (max-width: 760px) {
      .beacon[data-level="service"] span, .beacon[data-level="advisory"] span { display: none; }
      .beacon[data-level="service"], .beacon[data-level="advisory"] { padding: 0 6px; }
      .sky span { display: none; }
    }
    .sky { position: absolute; left: 12px; bottom: 72px; display: flex; align-items: center; gap: 7px; min-height: 40px; padding: 0 12px 0 10px; border-radius: 12px; font-size: 14px; font-weight: 500; background: color-mix(in srgb, var(--h3-card) 88%, var(--h3-ink)); }
    @container home (max-width: 760px) { .nav { right: 8px; } .how { bottom: auto; top: 62px; font-size: 13px; } .stand-in ~ .how, .how:has(~ .stand-in) { top: 96px; } }
    @container home (min-width: 1100px) { .sky, .nav { bottom: 14px; } }

    .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; }
    .room-head { justify-content: flex-start; margin-inline-start: -10px; }
    .count { font-size: 17px; }
    .count strong { font-size: 34px; line-height: 1; font-weight: 600; font-variant-numeric: tabular-nums; }
    .count span { color: var(--h3-soft); }
    .act { min-height: 40px; padding: 0 14px; border-radius: 10px; background: var(--h3-fill); font-size: 14px; font-weight: 500; flex: none; }
    .act.small { min-height: 36px; padding: 0 10px; font-size: 13px; }
    /* held down, a button fills until it goes ahead (press.js: 900 ms) */
    .act, .option { position: relative; overflow: hidden; }
    [data-holding]::before { content: ""; position: absolute; inset: 0; background: color-mix(in srgb, var(--h3-ink) 24%, transparent); transform-origin: left; animation: fill 900ms linear forwards; }
    @keyframes fill { from { transform: scaleX(0); } }
    button { -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .list > .from { position: sticky; top: 0; z-index: 3; margin-bottom: 8px; background: color-mix(in srgb, var(--h3-card) 86%, var(--h3-ink)); }
    .devices .spot { box-shadow: inset 3px 0 var(--h3-accent); padding-inline-start: 10px; }
    .drawer { flex: 1 0 100%; display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 0 14px 34px; }
    .drawer p { flex: 1 0 100%; margin: 0; font-size: 14px; color: var(--h3-soft); }
    .attention .drawer { padding: 8px 0 8px 12px; }
    .attention .drawer .option { width: auto; }
    .option, .attention button.option { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 13px 0 10px; border-radius: 10px; background: var(--h3-fill); font-size: 14px; font-weight: 500; }
    .option .icon, .attention .option .icon { width: 19px; height: 19px; color: var(--h3-soft); }
    .timers { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 1 0 100%; font-size: 14px; color: var(--h3-soft); }
    .timers .act { color: var(--h3-ink); }
    .timers .icon { width: 19px; height: 19px; }
    .range { flex: 1 0 100%; display: flex; align-items: center; gap: 12px; font-size: 14px; color: var(--h3-soft); }
    .range input { flex: 1; margin: 0; }
    .room-acts { margin: 8px 0 6px; }
    .count strong.words { font-size: 20px; }
    .calm { display: flex; align-items: center; gap: 8px; color: var(--h3-soft); font-size: 14px; }
    .attention { margin-top: 10px; display: grid; gap: 6px; }
    .attention button { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px; padding: 6px 12px; text-align: start; border-radius: 10px; background: color-mix(in srgb, var(--mark) 16%, transparent); }
    .attention .icon { color: var(--mark); }
    [data-level="advisory"] { --mark: var(--cr-advisory); }
    [data-level="warning"] { --mark: var(--cr-warning); }
    [data-level="alarm"] { --mark: var(--cr-alarm); }
    .rooms li, .devices li { display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px; border-bottom: 1px solid var(--h3-line); }
    .rooms li:last-child, .devices li:last-child { border-bottom: 0; }
    .room { flex: 1; min-height: 48px; display: flex; align-items: center; justify-content: space-between; gap: 10px; text-align: start; }
    .room small { flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .gap { width: 48px; }
    .what { flex: 1; min-width: 0; min-height: 56px; display: flex; align-items: center; gap: 12px; text-align: start; }
    .what span { min-width: 0; overflow-wrap: anywhere; }
    .what .icon { color: var(--mark, var(--h3-soft)); }
    .missing .what { color: var(--h3-soft); }
    .switch { width: 48px; height: 44px; display: grid; place-items: center; flex: none; }
    .switch i { width: 40px; height: 22px; border-radius: 11px; background: color-mix(in srgb, var(--h3-ink) 22%, transparent); position: relative; transition: background 0.15s; }
    .switch i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 8px; background: var(--h3-card); transition: transform 0.15s; }
    .switch[aria-checked="true"] i { background: var(--h3-lit); }
    .switch[aria-checked="true"] i::after { transform: translateX(18px); background: #4a3a17; }
    .switch.busy i { opacity: 0.55; }
    input[type="range"] { min-width: 0; appearance: none; height: 36px; margin: -6px 0 4px; background: none; cursor: pointer; }
    input[type="range"]::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: linear-gradient(to right, var(--h3-lit) var(--at), var(--h3-fill) var(--at)); }
    input[type="range"]::-moz-range-track { height: 6px; border-radius: 3px; background: linear-gradient(to right, var(--h3-lit) var(--at), var(--h3-fill) var(--at)); }
    input[type="range"]::-webkit-slider-thumb { appearance: none; width: 20px; height: 20px; margin-top: -7px; border-radius: 10px; background: var(--h3-ink); }
    input[type="range"]::-moz-range-thumb { width: 20px; height: 20px; border: 0; border-radius: 10px; background: var(--h3-ink); }
    .step { display: flex; align-items: center; }
    .step b { min-width: 34px; text-align: center; font-weight: 600; font-variant-numeric: tabular-nums; }
    .foot { margin-top: 18px; color: var(--h3-soft); font-size: 14px; }
    .link { display: flex; align-items: center; gap: 8px; min-height: 44px; color: var(--h3-ink); font-weight: 500; }
    .hint { margin: 4px 0 8px; font-size: 14px; color: var(--h3-soft); }
    .pair { display: flex; flex-wrap: wrap; gap: 8px; }
    textarea { width: 100%; margin-top: 10px; font: 13px/1.4 monospace; color: inherit; background: var(--h3-fill); border: 0; border-radius: 8px; padding: 10px; }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
  `, menuStyles, editStyles];
}

const VIEW_NAMES = { rearLeft: "Rear left", rear: "Rear", rearRight: "Rear right", top: "Top down", frontLeft: "Front left", front: "Front", frontRight: "Front right", free: "Free drag" };
const viewName = (id) => VIEW_NAMES[id];

/** What this browser remembers between visits. */
function readKept(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function keep(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is off: it lasts until the page closes.
  }
}

/** Any CSS colour as rgb(), which three.js can read; the browser does the mixing. */
let pen;
function toRgb(value, near) {
  if (!value) return null;
  const probe = document.createElement("i");
  probe.style.color = value;
  if (!probe.style.color) return null;
  near.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  if (!computed) return null;
  pen ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = computed;
  pen.fillRect(0, 0, 1, 1);
  const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}
