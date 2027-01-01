// Editing the picture: add, move, rename and take out lights and other symbols, and tie each to an entity. The same
// for the button on the dashboard and for the page in the Control Room Center. What changes is kept in a Draft
// (view/draft.js) and shown at once; Save writes the card back to its dashboard, with a backup made first.
import { css, html, nothing } from "/control_room/sdk.js";
import { Draft, findCards, sameConfig } from "../view/draft.js";
import { KINDS, kindOf, layerOf, readState } from "../view/devices.js";
import { middle, roomAt } from "../view/plan.js";
import { PARTS, USUAL, drawnAs } from "../view/drawer.js";
import { cardParts } from "./menu.js";
import { ICONS } from "../view/icons.js";
import { domainOf, icon } from "./home-3d-card.js";

const TYPE = "custom:home-3d-card";
const KIND_NAMES = {
  light: "Light", lock: "Lock", door: "Door", window: "Window", garage: "Garage door", climate: "Thermostat", temperature: "Temperature", motion: "Motion", leak: "Leak sensor", smoke: "Smoke alarm",
  camera: "Camera", machine: "Equipment that runs", media: "Speaker or TV", fan: "Fan", cover: "Blind or curtain", power: "Power reading", switch: "Switch or plug", sensor: "Anything else",
};
const SYMBOLS = ["light", "ceilingLight", "fanLight", "pendant", "chandelier", "recessed", "track", "tube", "sconce", "vanity", "lamp", "floorLamp", "deskLamp", "strip", "string", "tree", "outdoor", "postLamp", "flood", "switch", "power", "fan", "climate", "temperature", "media", "tv", "camera", "lock", "door", "window", "garage", "cover", "motion", "leakOk", "smoke", "machine", "wrench", "timer", "bell", "sensor", "star"];
const NICE = { light: "Bulb", fanLight: "Ceiling fan with light", recessed: "Recessed light", track: "Track lights", sconce: "Wall light", vanity: "Vanity light", lamp: "Table lamp", strip: "Light strip", string: "String lights", outdoor: "Outdoor wall light", flood: "Floodlight" };
// What belongs in a picture of the home comes first in the list of entities.
const FIRST = ["light", "switch", "fan", "climate", "lock", "cover", "media_player", "camera", "vacuum", "humidifier", "binary_sensor", "sensor", "input_boolean", "scene", "script", "button", "number", "select"];
const HOW_HIGH = { light: 7.5, motion: 7, camera: 8, smoke: 8, leak: 0.3, climate: 5, temperature: 5, lock: 3.5 };

let going = null; // what was just saved, and by a card that looked where

export const Editing = (Base) =>
  class extends Base {
    static properties = { ...Base.properties, _draft: { state: true }, _picked: { state: true }, _picking: { state: true }, _query: { state: true }, _saving: { state: true }, _trouble: { state: true }, _changes: { state: true } };

    constructor() {
      super();
      this._draft = null;
      this._picked = null; // the key of what is being changed
      this._picking = null; // {title, only, take}: the list of entities is open
      this._query = "";
      this._saving = false;
      this._trouble = null;
      this._changes = 0;
      this._startedWith = null;
    }

    // ---- starting, saving, stopping ----

    /** The Control Room Center shows this card on a page of its own, always editing: {title, save(config)}. */
    set centerEditor({ save }) {
      this.keeper = save;
      this.setAttribute("editor", "");
    }

    /** On its own page it always edits. And after a save the dashboard draws its cards anew: go on where this one was. */
    _goOn() {
      if (this._draft || !this._raw) return;
      if (this.keeper) return this._startEdit();
      if (!going || Date.now() > going.until || !sameConfig(going.config, this._raw)) return;
      const { picked, view } = going;
      going = null;
      Object.assign(this, view);
      this._startEdit();
      this._picked = picked;
    }

    _startEdit(key = null) {
      if (!this.isAdmin) return this.keeper ? undefined : this._say("Only an administrator can change the picture");
      if (!this._draft) {
        this._draft = new Draft(this._raw);
        this._newDevices = true;
      }
      Object.assign(this, { _menu: null, _open: null, _trouble: null, _picking: null, _query: "" });
      // One floor at a time: with all of them side by side the symbols are too small to move.
      this._level ??= this._room ? this._levelOf(this._room).id : this._busiest();
      window.addEventListener("beforeunload", this._warn);
      window.addEventListener("keydown", this._keys);
      if (key) this._select(key);
    }

    _busiest() {
      const count = (l) => this._placed.filter((d) => d.level === l.id).length;
      return [...this._plan.levels].sort((a, b) => count(b) - count(a))[0].id;
    }

    _warn = (e) => this._draft?.changed && e.preventDefault();

    _stopEdit(ask = true) {
      if (ask && this._draft?.changed && this._trouble !== "leave") return void (this._trouble = "leave");
      const back = this._draft?.changed ? this._draft.first : null;
      this._draft = null;
      Object.assign(this, { _picked: null, _picking: null, _trouble: null });
      going = null;
      this._forget();
      if (back) this._use(back);
      this._newDevices = true;
      this.requestUpdate("_layer");
    }

    _forget() {
      window.removeEventListener("beforeunload", this._warn);
      window.removeEventListener("keydown", this._keys);
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      this._forget();
    }

    connectedCallback() {
      super.connectedCallback();
      if (!this._draft) return;
      window.addEventListener("beforeunload", this._warn);
      window.addEventListener("keydown", this._keys);
    }

    /** Show a configuration without waiting for Home Assistant to hand it over. */
    _use(config) {
      this.config = this.validateConfig({ ...config });
      this._newDevices = true;
    }

    /** One change to the draft, shown at once. A change the card can't show is taken back. */
    _change(run) {
      if (!run()) return false;
      this._trouble = null;
      return this._shown();
    }

    _shown() {
      try {
        this._use(this._draft.config);
      } catch (err) {
        this._draft.back();
        this._draft.future = [];
        this._use(this._draft.config);
        this._trouble = err.message;
        return false;
      }
      this._changes += 1;
      return true;
    }

    _undo(way) {
      if (!this._draft[way]()) return;
      this._shown();
      if (this._picked && !this._thing(this._picked)) this._picked = null;
    }

    /** Where this card is kept: the page that shows it can say so (`keeper`), else it is looked up in the dashboard in the address. */
    async _save() {
      this._saving = true;
      this._trouble = null;
      const config = this._draft.config;
      if (!this.keeper) going = { config, until: Date.now() + 15000, picked: this._picked, view: { _layer: this._layer, _level: this._level, _room: this._room, _angle: this._angle } };
      try {
        if (this.keeper) await this.keeper(config);
        else {
          const urlPath = location.pathname.split("/")[1] || "lovelace";
          const now = await this.cr.request("dashboard.load", { urlPath }, { timeout: 20000 });
          const cards = findCards(now.config, TYPE);
          const mine = cards.find((c) => sameConfig(c.config, this._draft.first));
          if (!mine) throw new Error(cards.length ? "The dashboard was changed somewhere else in the meantime. Nothing was saved. Refresh the page, then make your changes again." : "This card isn't kept in a dashboard that can be edited here.");
          await this.cr.request("dashboard.patch", { urlPath, baseHash: now.hash, reason: "3D home edited", ops: [{ op: "set", path: mine.path, value: config }] }, { timeout: 30000 });
        }
        this._draft.saved();
        this._changes += 1;
        this._say("Saved");
      } catch (err) {
        going = null;
        this._trouble = err?.message ?? String(err);
      } finally {
        this._saving = false;
      }
    }

    // ---- what is in the picture ----

    /** Everything that can be edited, as the view takes devices: {entity: key, kind, room, level, at}. */
    _things() {
      const out = this._placed.filter((d) => !d.joined).map((d) => ({ ...d }));
      for (const level of this._raw.plan ? this._plan.levels : [])
        level.fixtures.forEach((f, i) => out.push({ entity: `fixture:${level.id}:${i}`, kind: "light", fixture: f, level: level.id, room: roomAt(level, f.at)?.id ?? null, at: [...f.at, 7.5], layer: "lights" }));
      const spot = (key, item, what) => {
        const level = item.room && this._levelOf(item.room);
        if (!level) return;
        const room = level.rooms.find((r) => r.id === item.room);
        out.push({ entity: key, kind: "sensor", [what]: item, level: level.id, room: room.id, at: [...(item.at ?? middle(room)).slice(0, 2), 3], layer: "more" });
      };
      this._draft?.config.upkeep?.forEach((job, i) => spot(`job:${i}`, job, "job"));
      if (this._draft?.config.bins) spot("bins", this._draft.config.bins, "bins");
      return out;
    }

    _thing = (key) => this._things().find((t) => t.entity === key);

    _thingName(t) {
      if (t.fixture) return t.fixture.name;
      if (t.job) return t.job.name ?? this._nameOf(t.job.entity);
      if (t.bins) return t.bins.name ?? "Trash";
      return this._readings.get(t.entity)?.name ?? t.entity;
    }

    _thingIcon = (t) => (t.fixture ? (t.fixture.icon ?? (t.fixture.fan ? "fanLight" : "lightOff")) : t.job ? "wrench" : t.bins ? "bin" : (this._readings.get(t.entity)?.icon ?? "sensor"));

    _thingReadings() {
      const all = new Map(this._readings);
      for (const t of this._things()) {
        if (all.has(t.entity)) continue;
        const on = Boolean(t.fixture?.entity && this._readings.get(t.fixture.entity)?.on);
        all.set(t.entity, { name: this._thingName(t), text: t.fixture ? "No switch of its own" : t.job ? "Reminder" : "", icon: this._thingIcon(t), on: false, lit: on, level: "normal", missing: false });
      }
      return all;
    }

    _nameOf = (id) => this.hass.states[id]?.attributes.friendly_name ?? id;

    // ---- choosing and moving ----

    _select(key) {
      const t = key && this._thing(key);
      this._picked = t ? key : null;
      this._picking = null;
      this._trouble = null;
      if (t) {
        const layer = t.layer ?? layerOf(t.kind);
        if (this._layer !== layer && !(layer !== "power" && t.watts && this._layer === "power")) this._layer = layer;
        this._level = t.level;
        if (this._room && this._room !== t.room) this._room = null;
      }
      this.renderRoot.querySelector(".list")?.scrollTo({ top: 0 });
    }

    /** A tap on the floor while editing: nothing chosen any more, and that room is where new things go. */
    _editRoom(id) {
      this._picked = null;
      this._picking = null;
      this._room = id;
    }

    /** Devices that Home Assistant's areas put in a room by themselves shift when one of them gets its own place: keep them. */
    _along(room) {
      return this._placed.filter((d) => d.room === room && d.auto && !this._draft.device(d.entity));
    }

    _moved(key, place) {
      const t = this._thing(key);
      this._picked = key;
      const along = t && !t.fixture && !t.job && !t.bins ? this._along(t.room) : [];
      this._change(() => this._draft.move(key, place, { along, same: null }));
    }

    _place(t, at, room = null) {
      const level = this._plan.levels.find((l) => l.id === t.level);
      const here = room ?? roomAt(level, at)?.id ?? t.room;
      this._change(() => this._draft.move(t.entity, { level: t.level, room: here, at }, { along: this._along(t.room) }));
    }

    _keys = (e) => {
      if (!this._draft || this._picking) return;
      const typing = e.composedPath()[0]?.matches?.("input, select, textarea");
      if (typing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return this._undo(e.shiftKey ? "again" : "back");
      }
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const t = by && this._picked && this._thing(this._picked);
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      const far = e.shiftKey ? 1 : 0.25;
      this._place(t, [t.at[0] + by[0] * far, t.at[1] + by[1] * far, t.at[2]]);
    };

    /** Where something new goes: the room that was tapped, else the middle of what is on the screen. */
    _spot(kind = "sensor") {
      const levels = this._plan.levels;
      const level = (this._room && this._levelOf(this._room)) || levels.find((l) => l.id === this._level) || levels[Math.min(1, levels.length - 1)];
      const rooms = level.rooms.filter((r) => !r.outdoor);
      const room = level.rooms.find((r) => r.id === this._room) ?? [...rooms].sort((a, b) => size(b) - size(a))[0] ?? level.rooms[0];
      const taken = this._things().filter((t) => t.room === room.id);
      const [x, y] = middle(room);
      // beside what is there already
      const free = [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [1.5, 1.5], [-1.5, -1.5]].map(([a, b]) => [x + a, y + b]).find((p) => roomAt(level, p)?.id === room.id && taken.every((t) => Math.hypot(t.at[0] - p[0], t.at[1] - p[1]) > 1.2)) ?? [x, y];
      return { level: level.id, room: room.id, at: [...free, HOW_HIGH[kind] ?? 3] };
    }

    _add(entity) {
      const kind = kindOf(entity, this.hass.states[entity]?.attributes) ?? "sensor";
      if (this._change(() => this._draft.add(entity, this._spot(kind)))) this.updateComplete.then(() => this._select(entity));
    }

    // ---- drawing ----

    _renderEdit() {
      if (this._picking) return this._picking.card ? this._renderCardForm() : this._picking.cards ? this._renderCardPicker() : this._renderPicker();
      const d = this._draft;
      const t = this._picked && this._thing(this._picked);
      return html`
        <div class="head edit-head">
          ${this.keeper ? html`<h2>Edit the picture</h2>` : html`<button type="button" class="tool" title="Stop editing" aria-label="Stop editing" .press=${{ tap: () => this._stopEdit() }}>${icon("close")}</button><h2>Edit</h2>`}
          <button type="button" class="tool" title="Undo" aria-label="Undo" ?disabled=${!d.past.length} .press=${{ tap: () => this._undo("back") }}>${icon("undo")}</button>
          <button type="button" class="tool" title="Redo" aria-label="Redo" ?disabled=${!d.future.length} .press=${{ tap: () => this._undo("again") }}>${icon("redo")}</button>
          <button type="button" class="act main" ?disabled=${!d.changed || this._saving} .press=${{ tap: () => this._save() }}>${this._saving ? "Saving…" : d.changed ? "Save" : "Saved"}</button>
        </div>
        ${this._trouble === "leave"
          ? html`<div class="note"><p>Leave without saving your changes?</p><div class="pair">
              <button type="button" class="act" .press=${{ tap: () => this._stopEdit(false) }}>Leave them out</button><button type="button" class="act" .press=${{ tap: () => (this._trouble = null) }}>Keep editing</button></div></div>`
          : this._trouble ? html`<div class="note" role="alert"><p>${this._trouble}</p></div>` : nothing}
        ${t ? (t.fixture ? this._fixtureForm(t) : t.job ? this._jobForm(t) : t.bins ? this._binsForm(t) : this._deviceForm(t)) : this._renderThings()}`;
    }

    _renderThings() {
      const things = this._things();
      const words = this._query.toLowerCase().split(/\s+/).filter(Boolean);
      const fits = (t) => words.every((w) => `${this._thingName(t)} ${t.entity} ${this._roomName(t.room)}`.toLowerCase().includes(w));
      const mine = things.filter((t) => (words.length ? fits(t) : (t.layer ?? layerOf(t.kind)) === this._layer && (!this._level || t.level === this._level) && (!this._room || t.room === this._room)));
      const rooms = this._plan.levels.flatMap((l) => l.rooms).filter((r) => mine.some((t) => t.room === r.id));
      const loose = mine.filter((t) => !t.room);
      const row = (t) => html`<li><button type="button" class="what" .press=${{ tap: () => this._select(t.entity) }}>${icon(this._thingIcon(t))}<span>${this._thingName(t)}<small>${t.fixture ? (t.fixture.entity ? `Follows ${this._nameOf(t.fixture.entity)}` : "Not tied to anything") : t.job ? `Reminder, ${t.job.entity}` : t.entity}</small></span></button></li>`;
      const out = (this._draft.config.hide ?? []).filter((id) => this.hass.states[id]);
      return html`
        <p class="hint">Tap a symbol to change it, drag it to move it.${this._room ? html` New ones go in <b>${this._roomName(this._room)}</b>.` : " Tap a room to add to it."}</p>
        <div class="pair adds">
          <button type="button" class="act" .press=${{ tap: () => this._pick("Add to the picture", (id) => this._add(id)) }}>${icon("plus")}Add a device</button>
          ${this._raw.plan ? html`<button type="button" class="act" .press=${{ tap: () => this._addFixture() }}>${icon("lightOff")}Light without a switch</button>` : nothing}
          <button type="button" class="act" .press=${{ tap: () => this._pick("What counts the days?", (id) => this._addJob(id), { only: (id) => /^(counter|sensor|input_datetime|input_number|date)\./.test(id) }) }}>${icon("wrench")}Reminder</button>
        </div>
        <input type="search" placeholder="Find a symbol" aria-label="Find a symbol" .value=${this._query} @input=${(e) => (this._query = e.target.value)} />
        ${words.length ? nothing : html`${this._renderDrawerList()}${this._renderNew()}`}
        ${rooms.map((r) => html`<h3>${r.name}</h3><ul class="devices">${mine.filter((t) => t.room === r.id).map(row)}</ul>`)}
        ${loose.length ? html`<h3>In no room</h3><ul class="devices">${loose.map(row)}</ul>` : nothing}
        ${mine.length ? nothing : html`<p class="calm">Nothing here${words.length ? " by that name" : " in this view"}.</p>`}
        ${out.length ? html`<details><summary>Left out of the picture (${out.length})</summary><ul class="devices">${out.map((id) => html`<li><span class="what"><span>${this._nameOf(id)}<small>${id}</small></span></span>
            <button type="button" class="act small" .press=${{ tap: () => this._add(id) }}>Add</button></li>`)}</ul></details>` : nothing}`;
    }

    /** What Home Assistant has and the picture hasn't. */
    _renderNew() {
      const list = this._unplaced;
      if (!list.length) return nothing;
      const rows = html`<ul class="devices">${list.slice(0, 80).map((u) => html`<li><button type="button" class="what" .press=${{ tap: () => this._add(u.entity) }}>${icon(this._readings.get(u.entity)?.icon ?? "sensor")}<span>${this._nameOf(u.entity)}<small>${u.entity}</small></span></button>
          <button type="button" class="act small" .press=${{ tap: () => this._add(u.entity) }}>Add</button></li>`)}</ul>`;
      return list.length > 4 ? html`<details><summary>In Home Assistant, not in the picture (${list.length})</summary>${rows}</details>` : html`<h3>In Home Assistant, not in the picture</h3>${rows}`;
    }

    _back = () => html`<button type="button" class="link" .press=${{ tap: () => this._select(null) }}>${icon("back")}All symbols</button>`;

    _field = (label, control, hint = "") => html`<label class="field"><span>${label}</span>${control}${hint ? html`<small>${hint}</small>` : nothing}</label>`;

    _text(key, name, value, placeholder = "") {
      return html`<input type="text" .value=${value ?? ""} placeholder=${placeholder} @change=${(e) => this._change(() => this._draft.set(key, { [name]: e.target.value.trim() }))} />`;
    }

    _choose(value, options, take) {
      return html`<select @change=${(e) => take(e.target.value)}>${options.map((o) => html`<option value=${o.id} ?selected=${o.id === (value ?? "")}>${o.name}</option>`)}</select>`;
    }

    _entityButton(id, take, more = {}) {
      return html`<button type="button" class="entity" .press=${{ tap: () => this._pick("Choose an entity", take, more) }}><span>${id ? this._nameOf(id) : "Choose…"}<small>${id ?? "Not tied to anything"}</small></span>${icon("search")}</button>`;
    }

    /** Room, place and height. The arrow keys move it too. */
    _placeFields(t, high = true) {
      const number = (label, i) => html`<label><span>${label}</span><input type="number" step="0.25" .value=${String(Math.round(t.at[i] * 100) / 100)} @change=${(e) => {
        const v = Number(e.target.value);
        if (e.target.value === "" || !Number.isFinite(v)) return this.requestUpdate("_layer");
        this._place(t, t.at.map((o, j) => (j === i ? v : o)));
      }} /></label>`;
      return html`${this._field("Room", html`<select @change=${(e) => this._toRoom(t, e.target.value)}>${t.room ? nothing : html`<option selected>None</option>`}${this._plan.levels.map((l) => html`<optgroup label=${l.name}>${l.rooms.map((r) => html`<option value=${r.id} ?selected=${r.id === t.room}>${r.name}</option>`)}</optgroup>`)}</select>`)}
        <div class="field"><span>Place, in feet</span><div class="numbers">${number("Right", 0)}${number("Down", 1)}${high ? number("Up", 2) : nothing}</div><small>Drag it in the picture, or nudge it with the arrow keys.</small></div>`;
    }

    _toRoom(t, id) {
      const level = this._levelOf(id);
      const at = [...middle(level.rooms.find((r) => r.id === id)), t.at[2]];
      if (t.fixture && level.id !== t.level) return void (this._trouble = "A light without a switch stays on its floor. Take it out there and add one here.");
      this._change(() => this._draft.move(t.entity, { level: level.id, room: id, at }, { along: this._along(t.room), same: null }));
      this._level = level.id;
      this._room = null;
    }

    _removeButton = (t, words) => html`<button type="button" class="link out" .press=${{ tap: () => (this._change(() => this._draft.takeOut(t.entity)), this._select(null)) }}>${icon("trash")}${words}</button>`;

    _symbols(now, take) {
      return html`<div class="field"><span>Symbol</span><div class="symbols" role="group" aria-label="Symbol">
        <button type="button" class="auto" aria-pressed=${!now} .press=${{ tap: () => take("") }}>Usual</button>
        ${SYMBOLS.filter((s) => ICONS[s]).map((s) => html`<button type="button" title=${NICE[s] ?? nice(s)} aria-label=${NICE[s] ?? nice(s)} aria-pressed=${now === s} .press=${{ tap: () => take(s) }}>${icon(s)}</button>`)}</div></div>`;
    }

    /** A ceiling fan with a light in it: two things in Home Assistant, one symbol here. */
    _fanFields(t, own) {
      const join = (light, fan) => {
        const lamp = this._thing(light);
        this._change(() => this._draft.join(light, fan, lamp ?? t));
        this.updateComplete.then(() => this._select(light));
      };
      if (domainOf(t.entity) === "fan") return this._field("Light in the same fixture", this._entityButton(null, (id) => join(id, t.entity), { only: (id) => /^(light|switch)\./.test(id) }), "They then share one dot and one card.");
      if (t.kind !== "light") return nothing;
      return html`${this._field("Fan in the same fixture", this._entityButton(own.fan, (id) => join(t.entity, id), { only: (id) => /^(fan|switch)\./.test(id) }), "They then share one dot and one card.")}
        ${own.fan ? html`<button type="button" class="act small" .press=${{ tap: () => this._change(() => this._draft.part(t.entity, t)) }}>Give the fan its own symbol</button>` : nothing}`;
    }

    /** Lamps at more places on the same switch: either side of a driveway, a pair over a table. */
    _alsoFields(t, own, set) {
      const list = own.also ?? [];
      const keep = (next) => set({ also: next.length ? next : "" });
      if (t.kind !== "light") return nothing;
      return html`<div class="field"><span>Also at</span>
        ${list.map((at, n) => html`<div class="numbers">${["Right", "Down", "Up"].map((label, i) => html`<label><span>${label}</span><input type="number" step="0.25" .value=${String(at[i] ?? t.at[i])} @change=${(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(v)) keep(list.map((p, k) => (k === n ? [0, 1, 2].map((j) => (j === i ? v : (p[j] ?? t.at[j]))) : p)));
        }} /></label>`)}<button type="button" class="tool" aria-label="Take this one away" .press=${{ tap: () => keep(list.filter((_, k) => k !== n)) }}>${icon("trash")}</button></div>`)}
        <button type="button" class="act small" .press=${{ tap: () => keep([...list, [t.at[0] + 3, t.at[1], t.at[2]]]) }}>Add another on this switch</button>
        <small>Each lamp works them all.</small></div>`;
    }

    /** What is on the card that its dot opens: which parts, in what order, and anything else from the home. */
    _cardFields(t, own, set) {
      const parts = cardParts(this, { ...t, ...own });
      const shown = own.card?.show ?? parts.map((p) => p.id);
      const extra = own.card?.also ?? [];
      const keep = (show, more) => {
        const usual = show.length === parts.length && parts.every((p, i) => p.id === show[i]);
        set({ card: usual && !more.length ? "" : { ...(!usual && { show }), ...(more.length && { also: more }) } });
      };
      const order = [...shown.filter((id) => parts.some((p) => p.id === id)), ...parts.map((p) => p.id).filter((id) => !shown.includes(id))];
      const up = (list, i) => list.map((x, k) => (k === i - 1 ? list[i] : k === i ? list[i - 1] : x));
      return html`${this._field("Its dot", this._choose(own.dot === undefined ? "" : own.dot ? "on" : "off", [{ id: "", name: "When it can be worked (usual)" }, { id: "on", name: "Always" }, { id: "off", name: "Never" }], (v) => set({ dot: v === "" ? "" : v === "on" })))}
        ${parts.some((p) => p.id === "switch") ? this._field("Switching it", this._choose(own.tap === "menu" ? "" : (own.tap ?? (own.confirm ? "ask" : "")), [{ id: "", name: "What's usual for it" }, { id: "toggle", name: "Right away" }, { id: "ask", name: "Hold to confirm" }], (tap) => set({ tap, confirm: "" }))) : nothing}
        <div class="field"><span>On its card</span><ul class="parts">
          ${order.map((id, i) => {
            const on = shown.includes(id);
            return html`<li><label><input type="checkbox" .checked=${on} @change=${() => keep(on ? shown.filter((x) => x !== id) : [...shown, id], extra)} />${parts.find((p) => p.id === id).name}</label>
              ${on && i ? html`<button type="button" class="tool" aria-label="Move up" .press=${{ tap: () => keep(up(shown, i), extra) }}>${icon("up")}</button>` : nothing}</li>`;
          })}
          ${extra.map((id) => html`<li><label>${this._nameOf(id)}</label><button type="button" class="tool" aria-label="Take ${this._nameOf(id)} off the card" .press=${{ tap: () => keep(shown, extra.filter((x) => x !== id)) }}>${icon("trash")}</button></li>`)}
        </ul><button type="button" class="act small" .press=${{ tap: () => this._pick("Add to its card", (id) => keep(shown, [...new Set([...extra, id])]), { only: (id) => id !== t.entity }) }}>Add something else to it</button></div>`;
    }

    // ---- the drawer ----

    _renderDrawerList() {
      const list = this._draft.config.drawer ?? USUAL;
      const put = (next) => this._change(() => this._draft.drawer(next, USUAL));
      const name = (x) => (typeof x === "string" ? PARTS[x] : x.card ? `Card: ${x.card.title ?? x.card.name ?? x.card.type.replace(/^custom:/, "")}` : (x.name ?? this._nameOf(x.entity)));
      const change = (i, more) => put(list.map((x, k) => (k === i ? Object.fromEntries(Object.entries({ ...x, ...more }).filter(([, v]) => v !== "" && v !== false)) : x)));
      const left = USUAL.filter((p) => !list.includes(p));
      return html`<details class="drawer-list" ?open=${this._drawerOpen} @toggle=${(e) => (this._drawerOpen = e.target.open)}><summary>What's in the drawer (${list.length})</summary>
        <ul class="parts">${list.map((x, i) => html`<li><label>${name(x)}</label>
          ${x.entity && drawnAs(x.entity) === "reading" ? html`<label class="tick"><input type="checkbox" .checked=${Boolean(x.graph)} @change=${(e) => change(i, { graph: e.target.checked })} />Graph</label>` : nothing}
          ${x.card ? html`<button type="button" class="tool" aria-label="Edit this card" .press=${{ tap: () => this._editCard(x.card, (card) => put(list.map((y, k) => (k === i ? { card } : y)))) }}>${icon("edit")}</button>` : nothing}
          ${i ? html`<button type="button" class="tool" aria-label="Move up" .press=${{ tap: () => put(list.map((y, k) => (k === i - 1 ? list[i] : k === i ? list[i - 1] : y))) }}>${icon("up")}</button>` : nothing}
          <button type="button" class="tool" aria-label="Take it out" .press=${{ tap: () => put(list.filter((_, k) => k !== i)) }}>${icon("trash")}</button></li>`)}</ul>
        <div class="pair adds">
          <button type="button" class="act" .press=${{ tap: () => this._pick("Add to the drawer", (id) => put([...list, { entity: id }])) }}>${icon("plus")}Reading or button</button>
          <button type="button" class="act" .press=${{ tap: () => this._pickCard((card) => put([...list, { card }])) }}>${icon("plus")}Any card</button>
          ${left.map((p) => html`<button type="button" class="act" .press=${{ tap: () => put([...list, p]) }}>${icon("plus")}${PARTS[p]}</button>`)}
        </div></details>`;
    }

    /** Every card Home Assistant and its packs have, by name. */
    async _pickCard(take) {
      this._query = "";
      this._picking = { title: "Add a card", cards: [], take };
      try {
        const c = await this.cr.request("cards.catalog", {}, { timeout: 60000 });
        if (this._picking?.cards) this._picking = { ...this._picking, cards: [...c.libraries, ...c.builtin, ...c.packs, ...c.other].filter((x) => x.type !== TYPE), ready: true };
      } catch (err) {
        this._picking = null;
        this._trouble = err?.message ?? String(err);
      }
    }

    _renderCardPicker() {
      const { title, cards, ready, take } = this._picking;
      const words = this._query.toLowerCase().split(/\s+/).filter(Boolean);
      const found = cards.filter((c) => words.every((w) => `${c.name} ${c.type} ${c.source}`.toLowerCase().includes(w)));
      const close = () => ((this._picking = null), (this._query = ""));
      const add = async (type) => {
        close();
        const { config } = await this.cr.request("cards.preview", { type }, { timeout: 60000 }).catch(() => ({ config: { type } }));
        this._editCard(config, take);
      };
      return html`<div class="picker">
        <div class="head edit-head"><button type="button" class="tool" aria-label="Back" .press=${{ tap: close }}>${icon("back")}</button><h2>${title}</h2></div>
        <input type="search" placeholder="Name of a card" aria-label="Find a card" .value=${this._query} @input=${(e) => (this._query = e.target.value)} />
        ${ready ? nothing : html`<p class="calm">Loading…</p>`}
        <ul class="devices">${found.slice(0, 80).map((c) => html`<li><button type="button" class="what" .press=${{ tap: () => add(c.type) }}><span>${c.name}<small>${c.source}</small></span></button></li>`)}</ul></div>`;
    }

    /** A card's settings: its own form where it has one, and always its code. */
    async _editCard(config, take) {
      this._picking = { title: "Card", card: config, take, text: JSON.stringify(config, null, 2) };
      const made = await this.cr.request("cards.editor", { config }, { timeout: 60000 }).catch(() => null);
      if (this._picking?.card !== config || made?.kind !== "element") return;
      const el = made.element;
      el.hass = this.hass;
      try {
        el.setConfig(config);
      } catch {
        return; // it can't show this one; its code is there
      }
      el.addEventListener("config-changed", (e) => {
        e.stopPropagation();
        if (!this._picking) return;
        this._picking = { ...this._picking, card: e.detail.config, text: JSON.stringify(e.detail.config, null, 2), wrong: null };
        el.setConfig(e.detail.config);
      });
      this._picking = { ...this._picking, form: el };
    }

    _renderCardForm() {
      const p = this._picking;
      if (p.form) p.form.hass = this.hass;
      const typed = (e) => {
        try {
          const card = JSON.parse(e.target.value);
          if (typeof card?.type !== "string") throw new Error("It needs a type.");
          this._picking = { ...p, card, text: e.target.value, wrong: null };
          p.form?.setConfig(card);
        } catch (err) {
          this._picking = { ...p, text: e.target.value, wrong: err.message };
        }
      };
      return html`<div class="picker">
        <div class="head edit-head"><button type="button" class="tool" aria-label="Back" .press=${{ tap: () => (this._picking = null) }}>${icon("back")}</button><h2>${p.title}</h2>
          <button type="button" class="act main" ?disabled=${Boolean(p.wrong)} .press=${{ tap: () => ((this._picking = null), p.take(p.card)) }}>Use it</button></div>
        ${p.form ?? nothing}
        <details ?open=${!p.form}><summary>Its code (JSON)</summary><textarea rows="12" spellcheck="false" aria-label="The card's code" .value=${p.text} @change=${typed}></textarea></details>
        ${p.wrong ? html`<div class="note" role="alert"><p>${p.wrong}</p></div>` : nothing}</div>`;
    }

    _deviceForm(t) {
      const key = t.entity;
      const own = this._draft.device(key) ?? {};
      const usual = kindOf(key, this.hass.states[key]?.attributes) ?? "sensor";
      const openings = this._plan.levels.flatMap((l) => l.walls.flatMap((w) => w.openings.filter((o) => o.id).map((o) => ({ id: o.id, name: nice(o.id) }))));
      const set = (fields) => this._change(() => this._draft.set(key, { ...(own.entity ? {} : { room: t.room, at: t.at }), ...fields }));
      const moves = ["door", "window", "garage", "lock"].includes(t.kind);
      return html`${this._back()}
        <div class="form">
          ${this._field("Entity", this._entityButton(key, (id) => this._tie(t, id)), "What it shows and switches.")}
          ${this._field("Name", html`<input type="text" .value=${own.name ?? ""} placeholder=${this._nameOf(key)} @change=${(e) => set({ name: e.target.value.trim() })} />`)}
          ${this._field("Shown as", this._choose(own.kind, [{ id: "", name: `${KIND_NAMES[usual]} (usual)` }, ...KINDS.filter((k) => k !== usual).map((id) => ({ id, name: KIND_NAMES[id] ?? id }))], (kind) => set({ kind })), t.kind === "light" ? "A light shines in its room." : "")}
          ${this._symbols(own.icon, (icon) => set({ icon }))}
          ${this._fanFields(t, own)}
          ${this._cardFields(t, own, set)}
          ${this._placeFields(t)}
          ${this._alsoFields(t, own, set)}
          ${moves && openings.length ? this._field("Moves in the picture", this._choose(own.opening, [{ id: "", name: "Nothing" }, ...openings], (opening) => set({ opening }))) : nothing}
          ${t.kind === "light" ? this._field("Its light reaches, in feet", html`<input type="number" min="2" max="80" step="1" .value=${String(own.reach ?? 26)} @change=${(e) => set({ reach: Number(e.target.value) || "" })} />`) : nothing}
        </div>
        ${this._removeButton(t, "Take it out of the picture")}`;
    }

    _fixtureForm(t) {
      const f = this._draft.fixture(t.entity);
      const follows = f.item.entity ?? f.level.fixtures_entity;
      const others = f.list.filter((x) => Boolean(x.fan) === Boolean(f.item.fan)).length;
      return html`${this._back()}
        <div class="form">
          ${this._field("Entity", this._entityButton(follows, (id) => this._tie(t, id)), "Something already in the picture: this light follows it. Anything else: this becomes that light.")}
          ${follows ? html`<div class="pair">
              ${others > 1 ? html`<button type="button" class="act small" .press=${{ tap: () => this._change(() => this._draft.follow(t.entity, follows, true)) }}>All ${others} on this floor follow it</button>` : nothing}
              <button type="button" class="act small" .press=${{ tap: () => this._change(() => this._draft.follow(t.entity, null)) }}>Untie it</button></div>` : nothing}
          ${this._field("Name", this._text(t.entity, "name", f.item.name, "Light without a switch"))}
          ${this._symbols(f.item.icon, (icon) => this._change(() => this._draft.set(t.entity, { icon })))}
          ${this._placeFields(t, false)}
        </div>
        ${this._removeButton(t, "Take it out of the picture")}`;
    }

    _jobForm(t) {
      const set = (fields) => this._change(() => this._draft.set(t.entity, fields));
      return html`${this._back()}
        <div class="form">
          ${this._field("Name", this._text(t.entity, "name", t.job.name, this._nameOf(t.job.entity)))}
          ${this._field("Counted by", this._entityButton(t.job.entity, (id) => this._change(() => this._draft.tie(t.entity, id))))}
          ${this._field("Run when it's done", this._entityButton(t.job.done, (id) => set({ done: id }), { only: (id) => /^(script|automation|button|input_button|scene)\./.test(id) }), t.job.done ? "" : "A counter is set back by itself.")}
          ${this._field("Show it this many days before", html`<input type="number" min="0" max="365" .value=${String(t.job.soon_days ?? 1)} @change=${(e) => set({ soon_days: e.target.value === "" ? "" : Number(e.target.value) })} />`)}
          ${this._placeFields(t, false)}
        </div>
        ${this._removeButton(t, "Take the reminder out")}`;
    }

    _binsForm = (t) => html`${this._back()}<div class="form">${this._placeFields(t, false)}</div><p class="hint">They appear the day before pickup.</p>`;

    _addFixture() {
      const { level, at } = this._spot("light");
      let key = null;
      if (this._change(() => Boolean((key = this._draft.addFixture(level, at, "Light without a switch"))))) this.updateComplete.then(() => this._select(key));
    }

    _addJob(entity) {
      const { room, at } = this._spot();
      let key = null;
      if (this._change(() => Boolean((key = this._draft.addJob({ entity, name: this._nameOf(entity), room, at: at.slice(0, 2).map((v) => Math.round(v * 100) / 100) }))))) this.updateComplete.then(() => this._select(key));
    }

    /** Give a symbol another entity. */
    _tie(t, entity) {
      if (entity === t.entity) return;
      const there = this._placed.some((d) => d.entity === entity);
      let key = entity;
      if (t.fixture) {
        if (there || !entity.match(/^(light|switch)\./)) {
          key = t.entity;
          this._change(() => this._draft.follow(t.entity, entity));
        } else this._change(() => this._draft.promote(t.entity, entity, t));
      } else if (there) return void (this._trouble = `${this._nameOf(entity)} is in the picture already, in ${this._roomName(this._placed.find((d) => d.entity === entity).room) || "no room"}.`);
      else this._change(() => this._draft.tie(t.entity, entity, t));
      this.updateComplete.then(() => this._select(key));
    }

    _pick(title, take, { only = null } = {}) {
      this._query = "";
      this._picking = { title, only, take };
      this.updateComplete.then(() => this.renderRoot.querySelector(".picker input")?.focus());
    }

    /** Every entity, found by its name, id or area. */
    _renderPicker() {
      const { title, only, take } = this._picking;
      const words = this._query.toLowerCase().split(/\s+/).filter(Boolean);
      const { states, entities = {}, devices = {}, areas = {} } = this.hass;
      const areaOf = (id) => areas[entities[id]?.area_id ?? devices[entities[id]?.device_id]?.area_id]?.name ?? "";
      const here = new Set(this._placed.map((d) => d.entity));
      const rank = (id) => (FIRST.indexOf(domainOf(id)) + 1 || 99) + (entities[id]?.entity_category || entities[id]?.hidden ? 100 : 0) + (words.length || kindOf(id, states[id].attributes) ? 0 : 50);
      const found = Object.keys(states)
        .filter((id) => (!only || only(id)) && words.every((w) => `${id} ${this._nameOf(id)} ${areaOf(id)}`.toLowerCase().includes(w)))
        .sort((a, b) => rank(a) - rank(b) || this._nameOf(a).localeCompare(this._nameOf(b)));
      const close = () => ((this._picking = null), (this._query = ""));
      return html`<div class="picker">
        <div class="head edit-head"><button type="button" class="tool" aria-label="Back" .press=${{ tap: close }}>${icon("back")}</button><h2>${title}</h2></div>
        <input type="search" placeholder="Name, room or entity" aria-label="Find an entity" .value=${this._query} @input=${(e) => (this._query = e.target.value)} />
        <ul class="devices">${found.slice(0, 60).map((id) => {
          const r = readState({ entity: id, kind: kindOf(id, states[id].attributes) ?? "sensor" }, this.hass);
          return html`<li><button type="button" class="what" .press=${{ tap: () => (close(), take(id)) }}>${icon(r.icon)}<span>${r.name}<small>${[areaOf(id), r.text].filter(Boolean).join(", ")}${here.has(id) ? ". In the picture" : ""}<br />${id}</small></span></button></li>`;
        })}</ul>
        ${found.length > 60 ? html`<p class="hint">${found.length - 60} more. Type part of a name to find them.</p>` : found.length ? nothing : html`<p class="calm">Nothing by that name.</p>`}
      </div>`;
    }
  };

const size = (room) => {
  const xs = room.at.map((p) => p[0]);
  const ys = room.at.map((p) => p[1]);
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
};
const nice = (id) => {
  const t = id.replace(/([A-Z])/g, " $1").replace(/_/g, " ").toLowerCase().replace(/ (ok|off)$/, "");
  return t[0].toUpperCase() + t.slice(1);
};

export const editStyles = css`
  .edit-head { gap: 2px; margin-inline: -10px 0; position: sticky; top: -16px; z-index: 2; padding: 6px 0; background: var(--h3-card); }
  .edit-head h2 { flex: 1; padding-inline-start: 6px; font-size: 18px; }
  .edit-head .act { margin-inline-start: 6px; }
  .note { margin: 8px 0; padding: 10px 12px; border-radius: 10px; background: color-mix(in srgb, var(--cr-warning) 18%, transparent); font-size: 14px; }
  .note p { margin: 0; }
  .note .pair { margin-top: 10px; }
  .adds { margin: 10px 0 12px; }
  .adds .act { display: flex; align-items: center; gap: 7px; padding: 0 12px 0 9px; }
  .adds .icon { width: 19px; height: 19px; color: var(--h3-soft); }
  .list input[type="search"] { width: 100%; }
  .picker input { margin: 6px 0; }
  .picker .what { padding: 8px 0; }
  .form { display: grid; gap: 16px; padding: 6px 0 14px; }
  .field { display: grid; gap: 5px; font-size: 14px; }
  .field > span { color: var(--h3-soft); }
  .field select, .field > input { width: 100%; }
  .entity { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; padding: 6px 12px; border-radius: 10px; border: 1px solid var(--h3-line); background: var(--h3-fill); text-align: start; font-size: 15px; }
  .entity span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .entity .icon { width: 20px; height: 20px; color: var(--h3-soft); }
  .numbers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .numbers label { display: grid; gap: 3px; font-size: 13px; color: var(--h3-soft); }
  .symbols { display: flex; flex-wrap: wrap; gap: 4px; }
  .symbols button { min-width: 40px; height: 40px; display: grid; place-items: center; border-radius: 9px; color: var(--h3-soft); }
  .symbols .auto { padding: 0 12px; background: var(--h3-fill); }
  .symbols button[aria-pressed="true"] { background: color-mix(in srgb, var(--h3-accent) 32%, transparent); color: var(--h3-ink); box-shadow: inset 0 0 0 1.5px var(--h3-accent); }
  .link.out { margin-top: 4px; color: var(--cr-alarm); }
  details { margin-top: 10px; }
  .parts li { display: flex; align-items: center; min-height: 44px; border-bottom: 1px solid var(--h3-line); }
  .parts label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 40px; font-size: 15px; color: var(--h3-ink); overflow-wrap: anywhere; }
  .parts .tick { flex: none; font-size: 13px; color: var(--h3-soft); }
  .parts input { width: 18px; height: 18px; accent-color: var(--h3-accent); }
  .parts + .act { justify-self: start; margin-top: 6px; }
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-size: 14px; color: var(--h3-soft); }
  .picked-pin { outline: 2px solid var(--h3-accent); }
`;
