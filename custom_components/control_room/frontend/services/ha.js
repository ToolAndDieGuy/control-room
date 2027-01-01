// The Home Assistant gateway: the only module that touches Home Assistant's connection. Every websocket command,
// action call, REST call and subscription anyone makes goes through here (so it's traced, timed and typed).

import { CRError, ERR, defineModule, toCRError } from "../core/contracts.js";

const READY_WAIT_MS = 20000;

export default defineModule({
  id: "ha",
  kind: "service",
  description: "Home Assistant's connection: websocket commands, actions, REST calls, subscriptions and templates.",
  capabilities: ["host"],
  provides: [
    "ha.callWS",
    "ha.callService",
    "ha.callApi",
    "ha.getHass",
    "ha.getStates",
    "ha.user",
    "ha.titles",
    "ha.subscribe",
    "ha.sendBinary",
    "ha.subscribeTemplate",
    "ha.renderTemplate",
    "ha.waitFor",
  ],
  emits: ["ha.ready"],
  create(ctx) {
    let hass = null;
    let announced = false;

    const adopt = (next) => {
      hass = next;
      if (!announced && next?.connection) {
        announced = true;
        ctx.emit("ha.ready", { userId: next.user?.id ?? null, isAdmin: Boolean(next.user?.is_admin) }, { sticky: true });
      }
    };
    const offHass = ctx.host.onHass(adopt);

    const need = () => {
      const found = hass ?? ctx.host.getHass();
      if (found) {
        if (found !== hass) adopt(found);
        return Promise.resolve(found);
      }
      return new Promise((resolve, reject) => {
        const t0 = Date.now();
        const tick = () => {
          const later = hass ?? ctx.host.getHass();
          if (later) {
            adopt(later);
            resolve(later);
          } else if (Date.now() - t0 > READY_WAIT_MS) {
            reject(new CRError(ERR.NOT_READY, "Home Assistant's connection isn't available yet"));
          } else {
            setTimeout(tick, 250);
          }
        };
        tick();
      });
    };

    const ha = async (fn) => {
      try {
        return await fn(await need());
      } catch (err) {
        throw toCRError(err);
      }
    };

    const subscribeTemplate = ({ template, variables = {}, onResult, onError }) =>
      ha((h) =>
        h.connection.subscribeMessage(
          (msg) => {
            if (msg?.error !== undefined || msg?.level === "ERROR") onError?.(msg.error ?? msg.message ?? msg);
            else if (msg?.level === "WARNING") onError?.(msg.message, { warning: true });
            else if ("result" in (msg ?? {})) onResult?.(msg.result, msg);
          },
          { type: "render_template", template, variables, strict: false, report_errors: true },
        ),
      ).then((unsubscribe) => ({ unsubscribe }));

    return {
      actions: {
        "ha.callWS": (msg) => {
          if (!msg || typeof msg.type !== "string") throw new CRError(ERR.INVALID, "ha.callWS needs a message with a type");
          return ha((h) => h.callWS(msg));
        },
        "ha.callService": ({ domain, service, data, target, returnResponse } = {}) => {
          if (!domain || !service) throw new CRError(ERR.INVALID, "ha.callService needs a domain and a service");
          return ha((h) => h.callService(domain, service, data, target, undefined, returnResponse));
        },
        "ha.callApi": ({ method = "GET", path, body } = {}) => {
          if (!path) throw new CRError(ERR.INVALID, "ha.callApi needs a path");
          return ha((h) => h.callApi(method, path, body));
        },
        "ha.getHass": () => need(),
        "ha.getStates": ({ entityIds } = {}) =>
          ha((h) => (Array.isArray(entityIds) ? Object.fromEntries(entityIds.map((id) => [id, h.states[id] ?? null])) : h.states)),
        "ha.user": () =>
          ha((h) => ({
            id: h.user?.id ?? null,
            name: h.user?.name ?? "",
            isAdmin: Boolean(h.user?.is_admin),
            language: h.language ?? "en",
          })),
        // integrations by the name a person knows them by: { zwave_js: "Z-Wave" } (Home Assistant loads these on request)
        "ha.titles": ({ integrations = [] } = {}) =>
          ha(async (h) => {
            const localize = (await h.loadBackendTranslation?.("title", integrations)) ?? h.localize;
            return Object.fromEntries(integrations.map((domain) => [domain, localize?.(`component.${domain}.title`) || null]));
          }),
        "ha.subscribe": ({ message, onMessage } = {}) => {
          if (!message?.type || typeof onMessage !== "function")
            throw new CRError(ERR.INVALID, "ha.subscribe needs a message and onMessage");
          return ha((h) => h.connection.subscribeMessage(onMessage, message)).then((unsubscribe) => ({ unsubscribe }));
        },
        // sound for a command that asked for it: the first byte is the number that command gave
        "ha.sendBinary": ({ data } = {}) => {
          if (!(data instanceof Uint8Array)) throw new CRError(ERR.INVALID, "ha.sendBinary needs bytes");
          return ha((h) => h.connection.socket.send(data));
        },
        // Resolves with the entity once `test(state)` says yes, or null after `timeout` ms. `onChange` hears every change.
        "ha.waitFor": ({ entityId, test, timeout = 8000, onChange } = {}) => {
          if (!entityId || typeof test !== "function") throw new CRError(ERR.INVALID, "ha.waitFor needs an entityId and a test");
          return new Promise((resolve) => {
            const t0 = Date.now();
            let last;
            const look = () => {
              const state = ctx.host.getHass()?.states?.[entityId];
              if (state !== last) {
                last = state;
                onChange?.(state);
                if (state && test(state)) return resolve(state);
              }
              if (Date.now() - t0 >= timeout) return resolve(null);
              return setTimeout(look, 150);
            };
            look();
          });
        },
        "ha.subscribeTemplate": (payload = {}) => {
          if (typeof payload.template !== "string") throw new CRError(ERR.INVALID, "ha.subscribeTemplate needs a template");
          return subscribeTemplate(payload);
        },
        "ha.renderTemplate": ({ template, variables = {}, timeout = 10000 } = {}) =>
          new Promise((resolve, reject) => {
            let sub = null;
            let settled = false;
            const finish = (fn, value) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              Promise.resolve(sub)
                .then((s) => s?.unsubscribe?.())
                .catch(() => {});
              fn(value);
            };
            const timer = setTimeout(() => finish(reject, new CRError(ERR.TIMEOUT, "the template didn't render in time")), timeout);
            sub = subscribeTemplate({
              template,
              variables,
              onResult: (result) => finish(resolve, result),
              onError: (error, meta) => {
                if (!meta?.warning) finish(reject, new CRError(ERR.HANDLER, String(error)));
              },
            }).catch((err) => finish(reject, err));
          }),
      },
      stop() {
        offHass();
      },
    };
  },
});
