// Small pure helpers every module may import (no DOM, no Home Assistant; tested in Node).

/** FNV-1a 32-bit hash of a string, as 8 hex digits (fast; for change detection, not security). */
export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The hash a dashboard config is compared by (Home Assistant serves keys in a stable order). */
export const configHash = (config) => hash(JSON.stringify(config ?? null));

export const clone = (value) => (typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value)));

/** "views.3.cards.0" <-> ["views", 3, "cards", 0] */
export function parsePath(path) {
  if (Array.isArray(path)) return path;
  if (typeof path !== "string" || path === "") return [];
  return path.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

export const pathString = (path) => (Array.isArray(path) ? path.join(".") : String(path ?? ""));

export function getAt(root, path) {
  let node = root;
  for (const key of parsePath(path)) {
    if (node === null || typeof node !== "object") return undefined;
    node = node[key];
  }
  return node;
}

/** The view, section and card indexes a card path points at (any can be undefined). */
export function locate(path) {
  const parts = parsePath(path);
  const at = (key) => {
    const i = parts.indexOf(key);
    return i >= 0 && typeof parts[i + 1] === "number" ? parts[i + 1] : undefined;
  };
  return { view: at("views"), section: at("sections"), card: parts.includes("cards") ? parts[parts.lastIndexOf("cards") + 1] : undefined };
}

export function debounce(fn, ms) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function formatBytes(n) {
  if (!Number.isFinite(n)) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function formatAge(iso, nowMs = Date.now()) {
  if (!iso) return "never";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((nowMs - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Compare dotted versions ("4.2.0" vs "4.10"); non-numeric parts compare as text. */
export function compareVersions(a, b) {
  const pa = String(a ?? "")
    .replace(/^v/, "")
    .split(/[.+-]/);
  const pb = String(b ?? "")
    .replace(/^v/, "")
    .split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? "0";
    const y = pb[i] ?? "0";
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isFinite(nx) && Number.isFinite(ny)) {
      if (nx !== ny) return nx < ny ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}
