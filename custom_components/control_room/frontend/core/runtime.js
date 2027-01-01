// The runtime: the composition root. The only file that imports the service modules, and only to hand them to the
// coordinator. One runtime per browser tab, started by the loader on every page (or by the Center if it's first).
//
//   boot(info)        start it (or, if started, load any card libraries not loaded yet)
//   getRuntime()      the running one, or null
//   runtime.setHass(hass)          the Center and every Control Room card pass Home Assistant's object here
//   runtime.registerUi(def)        the Center's shell and pages join the coordinator (returns their ctx)
//   runtime.libraryPort(id)        a card library's ctx (its manifest's permissions, nothing more)

import { Coordinator } from "./coordinator.js";
import { CRError, ERR, defineModule } from "./contracts.js";
import { applyColorOverrides } from "./tokens.js";
import ha from "../services/ha.js";
import settings from "../services/settings.js";
import dashboard from "../services/dashboard.js";
import backups from "../services/backups.js";
import libraries from "../services/libraries.js";
import packs from "../services/packs.js";
import cards from "../services/cards.js";
import maintenance from "../services/maintenance.js";
import notify from "../services/notify.js";
import nav from "../services/nav.js";
import places from "../services/places.js";
import control from "../services/control.js";
import history from "../services/history.js";
import home from "../services/home.js";
import alarms from "../services/alarms.js";
import journal from "../services/journal.js";
import later from "../services/later.js";
import mine from "../services/mine.js";
import music from "../services/music.js";
import functions from "../services/functions.js";
import talk from "../services/talk.js";
import updates from "../services/updates.js";

/** Every service, in no particular order (the coordinator starts a provider before routing to it). */
export const SERVICES = Object.freeze([
  ha,
  settings,
  dashboard,
  backups,
  libraries,
  packs,
  cards,
  maintenance,
  notify,
  nav,
  places,
  control,
  history,
  home,
  alarms,
  journal,
  later,
  mine,
  music,
  functions,
  talk,
  updates,
]);
/** The only grant of Home Assistant's connection: everything else asks the ha service. */
const GRANTS = Object.freeze({ ha: ["host"] });
const KEY = Symbol.for("control-room.runtime");

class Runtime {
  #coordinator;
  #hass = null;
  #hassListeners = new Set();
  #libraries = new Map(); // id -> {meta, ctx, state, error}
  #ready;

  constructor(info) {
    this.info = Object.freeze({ ...info, libraries: undefined });
    const host = Object.freeze({
      getHass: () => globalThis.document?.querySelector?.("home-assistant")?.hass ?? this.#hass ?? null,
      onHass: (fn) => {
        this.#hassListeners.add(fn);
        if (this.#hass) fn(this.#hass);
        return () => this.#hassListeners.delete(fn);
      },
    });
    this.#coordinator = new Coordinator({ host, info: this.info });
    for (const service of SERVICES) this.#coordinator.register(service, { grants: GRANTS[service.id] ?? [] });
    applyColorOverrides(info.colors);
    this.#ready = this.#coordinator.startAll();
  }

  get ready() {
    return this.#ready;
  }

  /** Home Assistant's object, from whoever has it (the Center, a card); cheap to call on every update. */
  setHass(hass) {
    if (!hass || hass === this.#hass) return;
    this.#hass = hass;
    for (const fn of this.#hassListeners) {
      try {
        fn(hass);
      } catch (err) {
        console.error("[control-room] a hass listener failed", err);
      }
    }
  }

  /** The Center's shell and pages join here (kind "ui"; no grants). */
  registerUi(definition) {
    const ctx = this.#coordinator.register(defineModule({ ...definition, kind: "ui" }));
    this.#coordinator.start(ctx.id);
    return ctx;
  }

  async unregister(id) {
    await this.#coordinator.unregister(id);
  }

  has(id) {
    return this.#coordinator.has(id);
  }

  /** Import the card libraries the loader lists that aren't loaded yet. */
  async loadLibraries(list = []) {
    await Promise.all(list.filter((meta) => meta?.id && !this.#libraries.has(meta.id)).map((meta) => this.#loadLibrary(meta)));
  }

  async #loadLibrary(meta) {
    const id = `library:${meta.id}`;
    const record = { meta, ctx: null, state: "loading", error: null };
    this.#libraries.set(meta.id, record);
    try {
      record.ctx = this.#coordinator.register(
        defineModule({
          id,
          kind: "library",
          description: `${meta.name ?? meta.id} ${meta.version ?? ""} (${meta.source ?? "user"} card library)`.trim(),
          version: meta.version ?? "",
          requires: (meta.permissions ?? []).filter((p) => !p.startsWith("system.")),
          listens: meta.listens ?? [],
        }),
      );
      await this.#coordinator.start(id);
      await import(meta.url);
      record.state = "loaded";
    } catch (err) {
      record.state = "failed";
      record.error = err;
      if (this.#coordinator.has(id)) await this.#coordinator.unregister(id);
      this.#coordinator.recordFailure(id, "library", err);
      console.error(`[control-room] card library ${meta.id} failed to load from ${meta.url}`, err);
    }
  }

  /** A card library's ctx. A library loaded some other way (not by the loader) gets one with no permissions. */
  libraryPort(libraryId) {
    const known = this.#libraries.get(libraryId);
    if (known?.ctx) return known.ctx;
    const id = `library:${libraryId}`;
    if (!this.#coordinator.has(id)) {
      console.warn(`[control-room] card library ${libraryId} wasn't loaded by Control Room's loader: it gets no permissions`);
      const ctx = this.#coordinator.register(
        defineModule({ id, kind: "library", description: `${libraryId} (loaded outside Control Room)` }),
      );
      this.#libraries.set(libraryId, { meta: { id: libraryId }, ctx, state: "loaded", error: null });
      return ctx;
    }
    throw new CRError(ERR.DUPLICATE, `card library ${libraryId} is registered but has no port`);
  }

  /** Read-only views for diagnostics (also on window.__controlRoom). */
  inspect() {
    return this.#coordinator.inspect();
  }

  health() {
    return this.#coordinator.health();
  }

  trace(options) {
    return this.#coordinator.trace(options);
  }
}

export function getRuntime() {
  return globalThis[KEY] ?? null;
}

/** Start the runtime once per tab; later calls only load card libraries not loaded yet. */
export function boot(info = {}) {
  let runtime = globalThis[KEY];
  if (!runtime) {
    runtime = new Runtime(info);
    globalThis[KEY] = runtime;
    globalThis.__controlRoom = Object.freeze({
      version: info.version,
      inspect: () => runtime.inspect(),
      health: () => runtime.health(),
      trace: (options) => runtime.trace(options),
    });
  }
  runtime.loadLibraries(info.libraries ?? []);
  return runtime;
}

/** Resolves with the runtime once something has booted it. */
export function whenRuntime(timeoutMs = 30000) {
  const found = getRuntime();
  if (found) return Promise.resolve(found);
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const runtime = getRuntime();
      if (runtime) resolve(runtime);
      else if (Date.now() - t0 > timeoutMs)
        reject(new CRError(ERR.NOT_READY, "Control Room's runtime isn't running (is the integration loaded?)"));
      else setTimeout(tick, 100);
    };
    tick();
  });
}
