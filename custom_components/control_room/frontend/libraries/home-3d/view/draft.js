// The card's configuration while it is being edited: what can be moved, renamed, tied to another entity, added and
// taken out, with undo. No DOM here. Everything it does not know in the configuration stays as it was.
//
// Each thing in the picture has a key: a device's is its entity, a light without a switch is `fixture:<level>:<n>`,
// a job that comes round is `job:<n>`, and the bins are `bins`.

const FEET = { ft: 1, m: 3.280839895, in: 1 / 12, cm: 0.03280839895 };
const copy = (v) => structuredClone(v);
const round = (n) => Math.round(n * 100) / 100;
const EXTRAS = ["watts", "temperature", "high_warning", "high_alarm", "plug", "alarm", "part_of", "battery", "running", "runs_above", "loads", "basket", "blades", "fan"];

/** The same whatever order the keys are in. */
export function sameConfig(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [Object.keys(a), Object.keys(b)];
  return x.length === y.length && x.every((k) => k in b && sameConfig(a[k], b[k]));
}

/** Every place in a dashboard that holds this kind of card: [{path, config}]. */
export function findCards(config, type) {
  const out = [];
  const walk = (node, path) => {
    if (!node || typeof node !== "object") return;
    if (!Array.isArray(node) && node.type === type) return void out.push({ path: path.join("."), config: node });
    for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
  };
  walk(config, []);
  return out;
}

export class Draft {
  constructor(config, now = Date.now) {
    this.first = copy(config);
    this.config = copy(config);
    this.past = [];
    this.future = [];
    this.now = now;
  }

  get changed() {
    return !sameConfig(this.first, this.config);
  }

  /** Several changes to the same thing right after each other (a name being typed, an arrow key held) are one step back. */
  step(change, same = null) {
    const before = copy(this.config);
    change(this.config);
    if (sameConfig(before, this.config)) return false;
    const now = this.now();
    if (!(same && this.last?.same === same && now - this.last.at < 1500)) this.past.push(before);
    if (this.past.length > 100) this.past.shift();
    this.last = { same, at: now };
    this.future = [];
    return true;
  }

  back() {
    if (!this.past.length) return false;
    this.future.push(this.config);
    this.config = this.past.pop();
    this.last = null;
    return true;
  }

  again() {
    if (!this.future.length) return false;
    this.past.push(this.config);
    this.config = this.future.pop();
    this.last = null;
    return true;
  }

  saved() {
    this.first = copy(this.config);
  }

  get unit() {
    return FEET[this.config.plan?.unit ?? "ft"] ?? 1;
  }

  device(entity) {
    return this.config.devices?.find((d) => d.entity === entity) ?? null;
  }

  fixture(key, config = this.config) {
    const [, level, n] = /^fixture:(.*):(\d+)$/.exec(key) ?? [];
    const levels = config.plan?.levels ?? [];
    const home = levels.find((l, i) => (l.id ?? `level_${i}`) === level);
    return home ? { level: home, list: home.fixtures ?? [], n: Number(n), item: home.fixtures?.[Number(n)] } : null;
  }

  job(key, config = this.config) {
    return key.startsWith("job:") ? (config.upkeep?.[Number(key.slice(4))] ?? null) : null;
  }

  /** Where something is. `place`: {level, room, at: [x, y, height]} in feet. `along`: devices placed by themselves until now, kept where they are. */
  move(key, { level, room, at }, { along = [], same = `move ${key}` } = {}) {
    const spot = at.map(round);
    return this.step((c) => {
      if (key.startsWith("fixture:")) {
        const f = this.fixture(key, c);
        if (f?.item) f.item.at = spot.slice(0, 2).map((v) => round(v / this.unit));
        return;
      }
      if (key === "bins") return void Object.assign(c.bins, { room, at: spot.slice(0, 2) });
      const job = this.job(key, c);
      if (job) return void Object.assign(job, { room, at: spot.slice(0, 2) });
      c.devices ??= [];
      for (const d of along) if (d.entity !== key && !c.devices.some((x) => x.entity === d.entity)) c.devices.push({ entity: d.entity, room: d.room, at: d.at.map(round) });
      let device = c.devices.find((d) => d.entity === key);
      if (!device) c.devices.push((device = { entity: key }));
      Object.assign(device, { room, at: spot });
      if (!room) delete device.room;
      if (device.level || !room) device.level = level;
    }, same);
  }

  /** Change fields of one thing; an empty one is taken out, so the usual applies again. */
  set(key, fields) {
    return this.step((c) => {
      let item = key === "bins" ? c.bins : key.startsWith("fixture:") ? this.fixture(key, c)?.item : (this.job(key, c) ?? c.devices?.find((d) => d.entity === key));
      if (!item) {
        c.devices ??= [];
        c.devices.push((item = { entity: key }));
      }
      for (const [k, v] of Object.entries(fields)) {
        if (v === undefined || v === null || v === "") delete item[k];
        else item[k] = v;
      }
    }, `set ${key} ${Object.keys(fields)}`);
  }

  add(entity, { level, room, at }, more = {}) {
    return this.step((c) => {
      c.devices ??= [];
      if (c.devices.some((d) => d.entity === entity)) return;
      c.devices.push({ entity, ...(room ? { room } : { level }), at: at.map(round), ...more });
      if (c.hide) c.hide = c.hide.filter((id) => id !== entity);
    });
  }

  /** What the drawer holds; the usual parts need no list. */
  drawer(list, usual) {
    return this.step((c) => {
      if (sameConfig(list, usual)) delete c.drawer;
      else c.drawer = copy(list);
    });
  }

  addJob(job) {
    let key = null;
    this.step((c) => {
      c.upkeep ??= [];
      key = `job:${c.upkeep.push(copy(job)) - 1}`;
    });
    return key;
  }

  /** Out of the picture. What Home Assistant would put back by itself is also listed under `hide`. */
  takeOut(key) {
    return this.step((c) => {
      if (key === "bins") return void delete c.bins;
      if (key.startsWith("job:")) return void c.upkeep.splice(Number(key.slice(4)), 1);
      if (key.startsWith("fixture:")) {
        const f = this.fixture(key, c);
        return void f?.list.splice(f.n, 1);
      }
      if (c.devices) c.devices = c.devices.filter((d) => d.entity !== key);
      this.leave(c, key);
    });
  }

  leave(c, entity) {
    if (c.auto_place === false) return;
    c.hide = [...new Set([...(c.hide ?? []), entity])];
  }

  /** Let something back that was left out. */
  unhide(entity) {
    return this.step((c) => (c.hide = (c.hide ?? []).filter((id) => id !== entity)));
  }

  /** The same symbol in the same place, now for another entity. */
  tie(key, entity, place = null) {
    return this.step((c) => {
      const job = this.job(key, c);
      if (job) return void (job.entity = entity);
      c.devices ??= [];
      let device = c.devices.find((d) => d.entity === key);
      if (!device) c.devices.push((device = { entity: key, ...(place && { room: place.room, at: place.at.map(round) }) }));
      const other = key.split(".")[0] !== entity.split(".")[0];
      device.entity = entity;
      if (other) for (const k of ["kind", "tap", "confirm"]) delete device[k];
      for (const k of EXTRAS) delete device[k]; // those told of the old one
      if (c.hide) c.hide = c.hide.filter((id) => id !== entity);
      this.leave(c, key);
    });
  }

  /** A light without a switch follows an entity (null: none any more). `all`: every one on its floor. */
  follow(key, entity, all = false) {
    return this.step((c) => {
      const f = this.fixture(key, c);
      if (!f?.item) return;
      if (all) delete f.level.fixtures_entity;
      else if (f.level.fixtures_entity) {
        // one for the whole floor until now: from here on each has its own
        for (const x of f.list) x.entity ??= f.level.fixtures_entity;
        delete f.level.fixtures_entity;
      }
      for (const x of all ? f.list.filter((y) => Boolean(y.fan) === Boolean(f.item.fan)) : [f.item]) {
        if (entity) x.entity = entity;
        else delete x.entity;
      }
    });
  }

  /** A light and a fan in one fixture: one symbol, the light's. `place`: where the light is, when it isn't listed yet. */
  join(light, fan, place) {
    return this.step((c) => {
      c.devices ??= [];
      let device = c.devices.find((d) => d.entity === light);
      if (!device) c.devices.push((device = { entity: light, room: place.room, at: place.at.map(round) }));
      for (const d of c.devices) if (d.fan === fan) delete d.fan;
      device.fan = fan;
      delete device.icon;
      c.devices = c.devices.filter((d) => d.entity !== fan);
      if (c.hide) c.hide = c.hide.filter((id) => id !== fan && id !== light);
    });
  }

  /** Apart again: the fan gets its own symbol beside the light. */
  part(light, place) {
    return this.step((c) => {
      const device = c.devices?.find((d) => d.entity === light);
      if (!device?.fan) return;
      c.devices.push({ entity: device.fan, room: place.room, at: [round(place.at[0] + 1.2), round(place.at[1]), round(place.at[2] ?? 7.5)] });
      delete device.fan;
    });
  }

  addFixture(level, at, name) {
    let key = null;
    this.step((c) => {
      const home = c.plan.levels.find((l, i) => (l.id ?? `level_${i}`) === level);
      home.fixtures ??= [];
      key = `fixture:${level}:${home.fixtures.push({ at: at.slice(0, 2).map((v) => round(v / this.unit)), name }) - 1}`;
    });
    return key;
  }

  /** A light without a switch gets an entity that isn't in the picture yet: it is that entity from now on. */
  promote(key, entity, place) {
    return this.step((c) => {
      const f = this.fixture(key, c);
      if (!f?.item) return;
      f.list.splice(f.n, 1);
      c.devices ??= [];
      c.devices.push({ entity, room: place.room, at: place.at.map(round) });
      if (c.hide) c.hide = c.hide.filter((id) => id !== entity);
    });
  }
}
