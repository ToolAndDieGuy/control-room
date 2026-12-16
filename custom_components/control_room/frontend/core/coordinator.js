// The coordinator: the only way modules reach each other.
//
// It holds every module instance privately. A module gets one object from it, its ctx, which can:
//   ctx.request(action, payload)  ask the module that provides `action` (allowed only if the contract `requires` it)
//   ctx.emit(event, payload)      tell whoever listens (only events in `emits`; {sticky: true} keeps the last value)
//   ctx.on(event, fn)             listen (only events in `listens`; sticky values are replayed to new listeners)
//   ctx.log / ctx.signal / ctx.info, and ctx.host for the one module granted Home Assistant's connection
// Handlers get (payload, call); call.request() nests a request under the handler's own contract.
//
// Every request is routed, timed and traced; a provider that hasn't started is started first; a failed provider makes
// its actions unavailable instead of hanging. Contracts are checked at registration (the actions a module implements
// must be exactly the ones it declares) and continuously (system.health lists requires nobody provides).
// Pure: no DOM; tested in Node.

import { CRError, ERR, covers, defineModule, matches, toCRError } from "./contracts.js";

const STATE = Object.freeze({
  REGISTERED: "registered",
  STARTING: "starting",
  RUNNING: "running",
  FAILED: "failed",
  STOPPED: "stopped",
});

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function withTimeout(promise, ms, onTimeout) {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(onTimeout()), ms);
    }),
  ]);
}

export class Coordinator {
  #modules = new Map(); // id -> record
  #providers = new Map(); // action -> module id
  #listeners = new Set(); // {id, pattern, fn}
  #sticky = new Map(); // event -> {payload, from}
  #trace = [];
  #seq = 0;
  #opts;
  #host;
  #info;

  constructor({
    host = null,
    info = {},
    requestTimeout = 30000,
    startTimeout = 20000,
    maxDepth = 16,
    traceSize = 500,
    logger = console,
  } = {}) {
    this.#opts = { requestTimeout, startTimeout, maxDepth, traceSize, logger };
    this.#host = host;
    this.#info = Object.freeze({ ...info });
    this.#registerSystem();
  }

  // registration ---------------------------------------------------------------------------------------------------

  /**
   * Register a module and return its ctx (give it to nobody else). `grants` lists the capabilities the caller (the
   * composition root) allows; a module gets a capability only if it both asks for it and is granted it.
   */
  register(definition, { grants = [] } = {}) {
    const def = Object.isFrozen(definition) && definition.provides ? definition : defineModule(definition);
    if (this.#modules.has(def.id) && this.#modules.get(def.id).state !== STATE.FAILED) {
      throw new CRError(ERR.DUPLICATE, `a module ${def.id} is already registered`);
    }
    for (const action of def.provides) {
      const owner = this.#providers.get(action);
      if (owner && owner !== def.id) throw new CRError(ERR.DUPLICATE, `${def.id} provides ${action}, already provided by ${owner}`);
    }
    const rec = {
      def,
      id: def.id,
      state: STATE.REGISTERED,
      actions: Object.create(null),
      hooks: {},
      ready: null,
      error: null,
      abort: new AbortController(),
      stats: { requests: 0, served: 0, errors: 0, emitted: 0 },
      host: def.capabilities.includes("host") && grants.includes("host") ? this.#host : undefined,
    };
    this.#modules.set(def.id, rec);
    const ctx = this.#context(rec);
    let impl;
    try {
      impl = def.create(ctx) ?? {};
    } catch (err) {
      this.#modules.delete(def.id);
      throw new CRError(ERR.CONTRACT, `${def.id}: create() failed: ${err?.message ?? err}`, { cause: err });
    }
    const implemented = Object.keys(impl.actions ?? {}).sort();
    const declared = [...def.provides].sort();
    if (implemented.join("|") !== declared.join("|")) {
      this.#modules.delete(def.id);
      const extra = implemented.filter((a) => !declared.includes(a));
      const missing = declared.filter((a) => !implemented.includes(a));
      throw new CRError(
        ERR.CONTRACT,
        `${def.id}: implements actions that don't match its contract` +
          (missing.length ? `; declared but not implemented: ${missing.join(", ")}` : "") +
          (extra.length ? `; implemented but not declared: ${extra.join(", ")}` : ""),
      );
    }
    for (const action of declared) {
      if (typeof impl.actions[action] !== "function") {
        this.#modules.delete(def.id);
        throw new CRError(ERR.CONTRACT, `${def.id}: the handler for ${action} is not a function`);
      }
      rec.actions[action] = impl.actions[action];
      this.#providers.set(action, def.id);
    }
    rec.hooks = { start: impl.start, stop: impl.stop };
    this.#record({ kind: "lifecycle", module: def.id, name: "registered" });
    return ctx;
  }

  /** Start a module (idempotent); requests to it wait for this. */
  start(id) {
    const rec = this.#modules.get(id);
    if (!rec) return Promise.reject(new CRError(ERR.NO_PROVIDER, `no module ${id}`));
    if (rec.ready) return rec.ready;
    rec.state = STATE.STARTING;
    const t0 = now();
    rec.ready = (async () => {
      try {
        if (typeof rec.hooks.start === "function") {
          await withTimeout(
            Promise.resolve().then(() => rec.hooks.start()),
            this.#opts.startTimeout,
            () => new CRError(ERR.TIMEOUT, `${id} took longer than ${this.#opts.startTimeout} ms to start`),
          );
        }
        rec.state = STATE.RUNNING;
        this.#record({ kind: "lifecycle", module: id, name: "started", ms: now() - t0 });
      } catch (err) {
        rec.state = STATE.FAILED;
        rec.error = toCRError(err, ERR.UNAVAILABLE);
        this.#record({ kind: "lifecycle", module: id, name: "failed", ok: false, message: rec.error.message });
        this.#opts.logger?.error?.(`[control-room] ${id} failed to start:`, err);
        throw rec.error;
      }
    })();
    rec.ready.catch(() => {});
    return rec.ready;
  }

  /** Start every registered module that hasn't started; resolves when all have settled. */
  async startAll() {
    const pending = [...this.#modules.values()].filter((rec) => rec.state === STATE.REGISTERED).map((rec) => this.start(rec.id));
    await Promise.allSettled(pending);
  }

  /** Stop and remove a module: its actions, listeners and pending work go with it. */
  async unregister(id) {
    const rec = this.#modules.get(id);
    if (!rec) return;
    this.#modules.delete(id);
    for (const action of rec.def.provides) if (this.#providers.get(action) === id) this.#providers.delete(action);
    for (const listener of [...this.#listeners]) if (listener.id === id) this.#listeners.delete(listener);
    rec.abort.abort(new CRError(ERR.CANCELLED, `${id} was unregistered`));
    try {
      if (rec.state !== STATE.FAILED && typeof rec.hooks.stop === "function") await rec.hooks.stop();
    } catch (err) {
      this.#opts.logger?.warn?.(`[control-room] ${id} failed to stop cleanly:`, err);
    }
    rec.state = STATE.STOPPED;
    this.#record({ kind: "lifecycle", module: id, name: "unregistered" });
  }

  /** Note a module that couldn't even be registered (a card library whose file failed to load). */
  recordFailure(id, kind, err) {
    const error = toCRError(err, ERR.UNAVAILABLE);
    const def = defineModule({ id, kind });
    this.#modules.set(id, {
      def,
      id,
      state: STATE.FAILED,
      actions: Object.create(null),
      hooks: {},
      ready: Promise.reject(error),
      error,
      abort: new AbortController(),
      stats: { requests: 0, served: 0, errors: 1, emitted: 0 },
    });
    this.#modules.get(id).ready.catch(() => {});
    this.#record({ kind: "lifecycle", module: id, name: "failed", ok: false, message: error.message });
  }

  has(id) {
    return this.#modules.has(id);
  }

  // routing --------------------------------------------------------------------------------------------------------

  async #request(rec, action, payload, opts = {}, depth = 0) {
    const t0 = now();
    const seq = ++this.#seq;
    const fail = (err) => {
      rec.stats.errors += 1;
      this.#record({
        kind: "request",
        seq,
        from: rec.id,
        name: action,
        ok: false,
        code: err.code,
        message: err.message,
        ms: now() - t0,
        depth,
      });
      throw err;
    };
    rec.stats.requests += 1;
    if (typeof action !== "string") fail(new CRError(ERR.INVALID, `${rec.id} requested an action that isn't a name`));
    if (rec.state === STATE.STOPPED) fail(new CRError(ERR.CANCELLED, `${rec.id} is unregistered`));
    if (depth > this.#opts.maxDepth)
      fail(new CRError(ERR.DEPTH, `requests nested more than ${this.#opts.maxDepth} deep at ${action} (a loop?)`));
    if (!rec.def.requires.some((pattern) => matches(pattern, action))) {
      fail(new CRError(ERR.FORBIDDEN, `${rec.id} may not request ${action}: it's not in its contract (requires)`));
    }
    const providerId = this.#providers.get(action);
    const provider = providerId && this.#modules.get(providerId);
    if (!provider) fail(new CRError(ERR.NO_PROVIDER, `nothing provides ${action}`));
    try {
      await this.start(provider.id);
    } catch (err) {
      fail(new CRError(ERR.UNAVAILABLE, `${action} is unavailable: ${provider.id} failed to start (${err.message})`, { cause: err }));
    }
    const call = Object.freeze({
      from: rec.id,
      action,
      depth,
      signal: provider.abort.signal,
      request: (next, nextPayload, nextOpts) => this.#request(provider, next, nextPayload, nextOpts, depth + 1),
      emit: (event, eventPayload, emitOpts) => this.#emit(provider, event, eventPayload, emitOpts),
    });
    const timeout = opts.timeout ?? this.#opts.requestTimeout;
    try {
      const result = await withTimeout(
        Promise.resolve().then(() => provider.actions[action](payload, call)),
        timeout,
        () => new CRError(ERR.TIMEOUT, `${action} took longer than ${timeout} ms`),
      );
      provider.stats.served += 1;
      this.#record({ kind: "request", seq, from: rec.id, to: provider.id, name: action, ok: true, ms: now() - t0, depth });
      return result;
    } catch (err) {
      provider.stats.errors += 1;
      return fail(toCRError(err));
    }
  }

  #emit(rec, event, payload, { sticky = false } = {}) {
    if (!rec.def.emits.some((pattern) => matches(pattern, event))) {
      const err = new CRError(ERR.FORBIDDEN, `${rec.id} may not emit ${event}: it's not in its contract (emits)`);
      this.#record({ kind: "event", from: rec.id, name: event, ok: false, code: err.code, message: err.message });
      throw err;
    }
    rec.stats.emitted += 1;
    if (sticky) this.#sticky.set(event, { payload, from: rec.id });
    let delivered = 0;
    for (const listener of this.#listeners) {
      if (!matches(listener.pattern, event)) continue;
      delivered += 1;
      this.#deliver(listener, event, payload, rec.id);
    }
    this.#record({ kind: "event", from: rec.id, name: event, ok: true, delivered, sticky });
  }

  #deliver(listener, event, payload, from) {
    queueMicrotask(() => {
      if (!this.#listeners.has(listener)) return;
      try {
        const out = listener.fn(payload, { event, from });
        if (out && typeof out.catch === "function") out.catch((err) => this.#listenerFailed(listener, event, err));
      } catch (err) {
        this.#listenerFailed(listener, event, err);
      }
    });
  }

  #listenerFailed(listener, event, err) {
    this.#record({ kind: "event", from: listener.id, name: event, ok: false, message: `listener failed: ${err?.message ?? err}` });
    this.#opts.logger?.warn?.(`[control-room] ${listener.id} failed handling ${event}:`, err);
  }

  #on(rec, pattern, fn, { replay = true } = {}) {
    if (typeof fn !== "function") throw new CRError(ERR.INVALID, `${rec.id}: on() needs a function`);
    if (!rec.def.listens.some((declared) => covers(declared, pattern))) {
      throw new CRError(ERR.FORBIDDEN, `${rec.id} may not listen to ${pattern}: it's not in its contract (listens)`);
    }
    const listener = { id: rec.id, pattern, fn };
    this.#listeners.add(listener);
    if (replay) {
      for (const [event, { payload, from }] of this.#sticky) {
        if (matches(pattern, event)) this.#deliver(listener, event, payload, from);
      }
    }
    return () => this.#listeners.delete(listener);
  }

  #context(rec) {
    const prefix = `[control-room:${rec.id}]`;
    const logger = this.#opts.logger;
    const log = Object.freeze({
      debug: (...args) => {
        if (globalThis.localStorage?.getItem?.("controlRoomDebug")) logger?.debug?.(prefix, ...args);
      },
      info: (...args) => logger?.info?.(prefix, ...args),
      warn: (...args) => {
        this.#record({ kind: "log", module: rec.id, name: "warn", message: args.map(String).join(" ").slice(0, 300) });
        logger?.warn?.(prefix, ...args);
      },
      error: (...args) => {
        this.#record({ kind: "log", module: rec.id, name: "error", ok: false, message: args.map(String).join(" ").slice(0, 300) });
        logger?.error?.(prefix, ...args);
      },
    });
    const ctx = {
      id: rec.id,
      info: this.#info,
      signal: rec.abort.signal,
      log,
      request: (action, payload, opts) => this.#request(rec, action, payload, opts, 0),
      emit: (event, payload, opts) => this.#emit(rec, event, payload, opts),
      on: (pattern, fn, opts) => this.#on(rec, pattern, fn, opts),
    };
    if (rec.host) ctx.host = rec.host;
    return Object.freeze(ctx);
  }

  // diagnostics ----------------------------------------------------------------------------------------------------

  #record(entry) {
    this.#trace.push({
      seq: entry.seq ?? ++this.#seq,
      at: Date.now(),
      ok: true,
      ...entry,
      ms: entry.ms === undefined ? undefined : Math.round(entry.ms * 10) / 10,
    });
    if (this.#trace.length > this.#opts.traceSize) this.#trace.splice(0, this.#trace.length - this.#opts.traceSize);
  }

  inspect() {
    return {
      info: this.#info,
      modules: [...this.#modules.values()].map((rec) => ({
        id: rec.id,
        kind: rec.def.kind,
        description: rec.def.description,
        version: rec.def.version,
        state: rec.state,
        error: rec.error ? { code: rec.error.code, message: rec.error.message } : null,
        provides: [...rec.def.provides],
        requires: [...rec.def.requires],
        emits: [...rec.def.emits],
        listens: [...rec.def.listens],
        capabilities: rec.host ? ["host"] : [],
        stats: { ...rec.stats },
      })),
      providers: Object.fromEntries(this.#providers),
      sticky: [...this.#sticky.keys()],
      listeners: [...this.#listeners].map((l) => ({ module: l.id, pattern: l.pattern })),
    };
  }

  health() {
    const modules = [...this.#modules.values()];
    const problems = [];
    const notes = [];
    const providedActions = [...this.#providers.keys()];
    const emitted = modules.flatMap((rec) => rec.def.emits);
    for (const rec of modules) {
      if (rec.state === STATE.FAILED) problems.push({ module: rec.id, what: "failed", message: rec.error?.message ?? "" });
      for (const pattern of rec.def.requires) {
        if (!providedActions.some((action) => matches(pattern, action))) {
          problems.push({ module: rec.id, what: "unprovided", message: `requires ${pattern}, which nothing provides` });
        }
      }
      for (const pattern of rec.def.listens) {
        if (!emitted.some((event) => covers(pattern, event) || matches(pattern, event))) {
          notes.push({ module: rec.id, what: "silent", message: `listens to ${pattern}, which nothing emits` });
        }
      }
    }
    const required = modules.flatMap((rec) => rec.def.requires);
    for (const action of providedActions) {
      if (action.startsWith("system.")) continue;
      if (!required.some((pattern) => matches(pattern, action))) {
        notes.push({ module: this.#providers.get(action), what: "unused", message: `${action} isn't required by any module loaded now` });
      }
    }
    const count = (state) => modules.filter((rec) => rec.state === state).length;
    return {
      ok: problems.length === 0,
      modules: modules.length,
      running: count(STATE.RUNNING),
      failed: count(STATE.FAILED),
      starting: count(STATE.STARTING) + count(STATE.REGISTERED),
      problems,
      notes,
    };
  }

  trace({ since = 0, limit = 200 } = {}) {
    const rows = this.#trace.filter((row) => row.seq > since);
    return rows.slice(-limit);
  }

  #registerSystem() {
    this.register(
      defineModule({
        id: "coordinator",
        kind: "system",
        description: "The coordinator itself: what's registered, its health and the trace of recent traffic.",
        provides: ["system.inspect", "system.health", "system.trace"],
        create: () => ({
          actions: {
            "system.inspect": () => this.inspect(),
            "system.health": () => this.health(),
            "system.trace": (payload) => this.trace(payload ?? {}),
          },
        }),
      }),
    );
    this.start("coordinator");
  }
}

export { STATE };
