// The architecture rule, checked on the source: modules never import each other.
//   - a service imports only core helpers (contracts, util, transforms, tokens, dialog), never another service;
//   - a page imports only core helpers, the panel kit and Lit, never a service, the coordinator or the runtime;
//   - only the composition roots import modules: core/runtime.js (services) and the panel shell (its pages);
//   - only the ha service touches Home Assistant's connection; only the dashboard service saves a dashboard;
//     only notify shows toasts; only nav moves the browser.
// Run: node dev/check-boundaries.mjs [frontend dir]   (exits 1 and lists every violation)

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(process.argv[2] ?? join(here, "../custom_components/control_room/frontend"));

const CORE_HELPERS = /^\.\.\/core\/(contracts|util|transforms|describe|edits|queue|recipes|tokens|dialog|commands)\.js$/;
const RULES = [
  { area: /^vendor\//, skip: true },
  { area: /^core\/runtime\.js$/, may: [/^\.\/(coordinator|contracts|tokens)\.js$/, /^\.\.\/services\/[a-z-]+\.js$/] },
  { area: /^core\//, may: [/^\.\/(contracts|util|describe)\.js$/] },
  { area: /^services\//, may: [CORE_HELPERS] },
  {
    area: /^panel\/control-room-panel\.js$/,
    may: [/^\.\.\/core\/(runtime|contracts|tokens)\.js$/, /^\.\/kit\.js$/, /^\.\.\/vendor\/lit\.js$/, /^\.\/pages\/[a-z-]+\.js$/],
  },
  { area: /^panel\/kit\.js$/, may: [/^\.\.\/core\/(contracts|util|tokens|transforms)\.js$/, /^\.\.\/vendor\/lit\.js$/] },
  // a page and its parts: the parts get the page's own port (ctx), so its contract covers them
  {
    area: /^panel\/(pages|board)\//,
    may: [
      /^\.\.\/\.\.\/core\/(contracts|util|tokens|transforms|describe|edits|queue|recipes)\.js$/,
      /^\.\.\/kit\.js$/,
      /^\.\.\/\.\.\/vendor\/lit\.js$/,
      /^(\.\.\/board|\.)\/(live-card|canvas|todo|inspector|editor|composer|replace|find|move|section|parts)\.js$/,
    ],
  },
  { area: /^sdk\//, may: [/^\.\.\/core\/(runtime|contracts|tokens|util)\.js$/, /^\.\.\/vendor\/lit\.js$/] },
  // a library imports its own files and the SDK (built-in ones by a relative path, the person's own at /control_room/sdk.js)
  { area: /^libraries\/[^/]+\//, may: [/^\.\.?\/[A-Za-z0-9_./-]+$/, /^\/control_room\/sdk\.js$/], library: true },
];

// [what, pattern, the only file allowed to do it]
const TOKENS = [
  [
    "Home Assistant's connection",
    /\.callWS\(|\.callService\(|\.callApi\(|\.connection\.|sendMessagePromise|subscribeMessage\(/,
    "services/ha.js",
  ],
  ["a dashboard save", /lovelace\/config\/save/, "services/dashboard.js"],
  ["a toast", /hass-notification/, "services/notify.js"],
  ["browser navigation", /history\.(pushState|replaceState)\(/, "services/nav.js"],
];

// Element classes (pages, cards, the SDK) must not define a method the DOM or Lit calls on every element:
// a page's remove(backup) once replaced Element.remove(), so Lit could never take the page out of the document.
const DOM_METHODS = new Set([
  "remove",
  "append",
  "prepend",
  "before",
  "after",
  "replaceWith",
  "click",
  "focus",
  "blur",
  "animate",
  "closest",
  "matches",
  "contains",
  "normalize",
  "scroll",
  "scrollTo",
  "scrollBy",
  "scrollIntoView",
  "attachShadow",
  "getAttribute",
  "setAttribute",
  "removeAttribute",
  "hasAttribute",
  "toggleAttribute",
  "dispatchEvent",
  "addEventListener",
  "removeEventListener",
  "replaceChildren",
  "insertBefore",
  "appendChild",
  "removeChild",
  "cloneNode",
  "querySelector",
  "querySelectorAll",
  "getBoundingClientRect",
  "showPopover",
  "hidePopover",
  "togglePopover",
]);
const ELEMENT_AREAS = /^(panel|libraries|sdk)\//;

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".js") ? [path] : [];
  });
}

function importsOf(text) {
  const out = [];
  const lines = text.split("\n");
  const patterns = [
    /^\s*import\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/,
    /^\s*export\s+[^"'`]*?\s+from\s+["']([^"']+)["']/,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  ];
  lines.forEach((line, i) => {
    for (const pattern of patterns) {
      if (pattern.global) {
        for (const m of line.matchAll(pattern)) out.push({ spec: m[1], line: i + 1 });
      } else {
        const m = line.match(pattern);
        if (m) out.push({ spec: m[1], line: i + 1 });
      }
    }
  });
  return out;
}

const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

export function check(root = ROOT) {
  const problems = [];
  for (const path of files(root)) {
    const rel = relative(root, path).split("\\").join("/");
    const rule = RULES.find((r) => r.area.test(rel));
    if (rule?.skip) continue;
    const text = readFileSync(path, "utf8");
    if (!rule) {
      problems.push(`${rel}: a file outside every known area (add a rule for it in dev/check-boundaries.mjs)`);
      continue;
    }
    for (const { spec, line } of importsOf(text)) {
      if (!rule.may.some((ok) => ok.test(spec))) {
        problems.push(`${rel}:${line}: may not import ${spec}`);
      } else if (rule.library && spec.startsWith(".")) {
        const target = posix.normalize(posix.join(posix.dirname(rel), spec));
        const own = rel.split("/").slice(0, 2).join("/") + "/";
        if (!target.startsWith(own) && target !== "sdk/index.js")
          problems.push(`${rel}:${line}: may import only its own files and the SDK, not ${target}`);
      }
    }
    const code = stripComments(text);
    for (const [what, pattern, owner] of TOKENS) {
      if (rel === owner) continue;
      const lines = code.split("\n");
      lines.forEach((line, i) => {
        if (pattern.test(line)) problems.push(`${rel}:${i + 1}: ${what} belongs to ${owner} only`);
      });
    }
    if (ELEMENT_AREAS.test(rel)) {
      code.split("\n").forEach((line, i) => {
        const m = line.match(/^  (?:static )?(?:async )?([A-Za-z_$][\w$]*)\s*\(/);
        if (m && DOM_METHODS.has(m[1])) problems.push(`${rel}:${i + 1}: method ${m[1]}() replaces the DOM's own Element.${m[1]}()`);
      });
    }
    if (rel.startsWith("services/")) {
      const id = text.match(/defineModule\(\{\s*id:\s*"([^"]+)"/)?.[1];
      const name = rel.slice("services/".length, -3);
      if (id !== name) problems.push(`${rel}: its module id is ${JSON.stringify(id)}, its file name says ${name}`);
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = check();
  if (problems.length) {
    console.error(`Architecture check: ${problems.length} violation(s)\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`Architecture check: ${files(ROOT).length} files, no module talks to another directly`);
}
