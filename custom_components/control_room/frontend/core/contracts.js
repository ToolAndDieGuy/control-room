// Contracts: how a module describes itself to the coordinator, the error type every request rejects with, and the
// name patterns used in contracts. Pure: no DOM, no Home Assistant, importable anywhere (and in Node for the tests).
//
// A module definition:
//   defineModule({
//     id: "dashboard",                       unique; libraries are "library:<id>", pages "page:<id>"
//     kind: "service",                       service | ui | library | system
//     description: "Reads and writes ...",
//     provides: ["dashboard.load", ...],     the actions it answers; exactly the keys of create()'s `actions`
//     requires: ["ha.callWS", "backups.*"],  the actions it may request (exact names or "prefix.*")
//     emits:    ["dashboard.saved"],         the events it may emit
//     listens:  ["settings.changed"],        the events it may listen to
//     capabilities: ["host"],                host = may read Home Assistant's connection (only the ha service)
//     create(ctx) { return { actions: { "dashboard.load": async (payload, call) => ... }, start, stop }; },
//   })
//
// The coordinator holds every instance. A module only ever gets its own ctx: it can't reach another module except by
// requesting an action or hearing an event through the coordinator, which refuses anything outside its contract.

export const CONTRACT_VERSION = 1;
export const KINDS = Object.freeze(["service", "ui", "library", "system"]);
export const CAPABILITIES = Object.freeze(["host"]);

export const ERR = Object.freeze({
  NO_PROVIDER: "no_provider", // nothing provides the action
  FORBIDDEN: "forbidden", // outside the caller's contract
  CONTRACT: "contract", // a module's definition or implementation breaks the rules
  DUPLICATE: "duplicate", // a second module with the same id, or providing the same action
  TIMEOUT: "timeout",
  HANDLER: "handler_error", // the provider failed
  UNAVAILABLE: "unavailable", // the provider failed to start or was unregistered
  DEPTH: "depth", // requests nested too deep (a loop)
  INVALID: "invalid", // a payload the provider can't use
  CONFLICT: "conflict", // what was read changed before the write
  NOT_READY: "not_ready", // Home Assistant's connection isn't there yet
  CANCELLED: "cancelled",
});

/** The error every coordinator request rejects with. `code` is one of ERR (or Home Assistant's own code). */
export class CRError extends Error {
  constructor(code, message, { cause, details } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "CRError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

/** Anything thrown, as a CRError (Home Assistant rejects with plain {code, message} objects). */
export function toCRError(err, fallbackCode = ERR.HANDLER) {
  if (err instanceof CRError) return err;
  if (err instanceof Error) return new CRError(err.code || fallbackCode, err.message, { cause: err });
  if (err && typeof err === "object") {
    return new CRError(err.code || fallbackCode, err.message || err.error || JSON.stringify(err), { details: err });
  }
  return new CRError(fallbackCode, String(err));
}

const NAME = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/;
const PATTERN = /^(\*|[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)*\.\*|[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+)$/;

export const isName = (name) => typeof name === "string" && NAME.test(name);
export const isPattern = (pattern) => typeof pattern === "string" && PATTERN.test(pattern);

/** Does a contract pattern ("dashboard.*", "ha.callWS", "*") match a name? */
export function matches(pattern, name) {
  if (pattern === "*" || pattern === name) return true;
  return pattern.endsWith(".*") && name.startsWith(pattern.slice(0, -1));
}

/** Does a declared pattern cover a requested name or pattern? ("maintenance.*" covers "maintenance.*" and "maintenance.report") */
export function covers(declared, requested) {
  if (!requested.endsWith("*")) return matches(declared, requested);
  if (declared === "*") return true;
  if (!declared.endsWith(".*")) return false;
  return requested.slice(0, -1).startsWith(declared.slice(0, -1));
}

const list = (value, field, id, check, what) => {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) throw new CRError(ERR.CONTRACT, `${id}: ${field} must be a list`);
  for (const item of value) {
    if (!check(item)) throw new CRError(ERR.CONTRACT, `${id}: ${field} has ${JSON.stringify(item)}, not ${what}`);
  }
  return Object.freeze([...new Set(value)]);
};

/** Check and freeze a module definition (throws CRError(contract) when it breaks the rules). */
export function defineModule(def) {
  if (!def || typeof def !== "object") throw new CRError(ERR.CONTRACT, "a module definition must be an object");
  const { id } = def;
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]*(:[a-z0-9][a-z0-9-]*)?$/.test(id)) {
    throw new CRError(ERR.CONTRACT, `module id ${JSON.stringify(id)} must be lowercase (a-z, 0-9, -), optionally kind:name`);
  }
  const kind = def.kind ?? "service";
  if (!KINDS.includes(kind)) throw new CRError(ERR.CONTRACT, `${id}: kind ${kind} is not one of ${KINDS.join(", ")}`);
  if (def.create !== undefined && typeof def.create !== "function") throw new CRError(ERR.CONTRACT, `${id}: create must be a function`);
  return Object.freeze({
    id,
    kind,
    description: typeof def.description === "string" ? def.description : "",
    version: typeof def.version === "string" ? def.version : "",
    provides: list(def.provides, "provides", id, isName, "an action name like area.verb"),
    requires: list(def.requires, "requires", id, isPattern, "an action name or pattern"),
    emits: list(def.emits, "emits", id, isName, "an event name like area.happened"),
    listens: list(def.listens, "listens", id, isPattern, "an event name or pattern"),
    capabilities: list(def.capabilities, "capabilities", id, (c) => CAPABILITIES.includes(c), CAPABILITIES.join(" or ")),
    create: def.create ?? (() => ({})),
  });
}
