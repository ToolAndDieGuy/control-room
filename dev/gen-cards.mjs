// Writes docs/DASHBOARD-CARDS.md from the pack itself: what each card says about itself at the top of its file, its
// example, and its settings with the words its form uses. Run it after changing a card; a test fails when it's stale.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const LIB = new URL("../custom_components/control_room/frontend/libraries/dashboard/", import.meta.url);
const OUT = new URL("../docs/DASHBOARD-CARDS.md", import.meta.url);

/** Just enough of a browser for the card files to load; nothing is drawn. */
function pretend() {
  const node = () => ({ append() {}, setAttribute() {}, content: { firstChild: null } });
  globalThis.HTMLElement ??= class {};
  globalThis.window ??= globalThis;
  globalThis.document ??= { createTreeWalker: () => ({}), createComment: node, createElement: node, importNode: node };
  globalThis.customElements ??= { get: () => undefined, define() {} };
  globalThis.CSSStyleSheet ??= class {
    replaceSync() {}
  };
}

/** A file's opening comment as blocks: {text} and {code}. */
export function explained(source) {
  const lines = source.split("\n");
  const end = lines.findIndex((line) => !line.startsWith("//"));
  const blocks = [];
  let last = null;
  for (const raw of lines.slice(0, end).map((line) => line.slice(2))) {
    if (!raw.trim()) {
      last = null;
      continue;
    }
    const code = raw.startsWith("   ");
    if (!last || last.code !== code) blocks.push((last = { code, lines: [] }));
    last.lines.push(code ? raw.slice(3) : raw.trim());
  }
  return blocks.map((block) => (block.code ? { code: block.lines.map(remark).join("\n") } : { text: block.lines.join(" ") }));
}

/** `low: 20       amber at or below` -> `low: 20  # amber at or below` */
const remark = (line) => line.replace(/^(\s*\S.*?)\s{2,}(\S.*)$/, "$1  # $2");

const LIMITS = ["low_alarm", "low_warning", "low", "high", "high_warning", "high_alarm"];
const RULES = ["domain", "area", "label", "integration", "device_class", "match"];
const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function choices(selector) {
  const options = selector.select?.custom_value ? null : selector.select?.options;
  return options ? `: ${options.map((o) => `${o.value === "" ? "nothing" : `\`${o.value ?? o}\``}${(o.label ?? "") && String(o.label).toLowerCase() !== String(o.value).toLowerCase() ? ` (${lower(o.label)})` : ""}`).join(", ")}` : "";
}
const lower = (text) => (/^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);

/** A list's own fields in one sentence; the ones every list shares are only named. */
function inside(fields) {
  const names = Object.keys(fields);
  const parts = [];
  const rest = names.filter((name) => !LIMITS.includes(name) && !(RULES.includes(name) && names.includes("match")));
  const plain = (name) => ["entity", "name", "icon"].includes(name) || lower(fields[name].label) === name;
  const simple = rest.filter(plain);
  if (simple.length) parts.push(simple.map((name) => `\`${name}\``).join(", "));
  for (const name of rest.filter((n) => !plain(n))) {
    const deeper = fields[name].selector?.object?.fields;
    parts.push(`\`${name}\` ${lower(fields[name].label)}${choices(fields[name].selector)}${deeper ? ` (each: ${inside(deeper)})` : ""}`);
  }
  if (names.includes("low_alarm")) parts.push("[limits](#limits)");
  if (names.includes("match")) parts.push("[rules](#finding-entities-by-rule)");
  return parts.join("; ");
}

function options(cls) {
  const { schema, computeLabel, computeHelper } = cls.getConfigForm();
  return schema.map((field) => {
    const label = field.label ?? computeLabel(field);
    const list = field.selector?.object?.fields;
    const start = cls.defaults?.[field.name];
    const usual = start === undefined || typeof start === "object" ? "" : ` Usually \`${start}\`.`;
    const help = computeHelper?.(field);
    return `| \`${field.name}\` | ${cap(label)}${choices(field.selector ?? {})}.${help ? ` ${help}` : ""}${list ? ` ${field.selector.object.multiple ? "Each" : "With"}: ${inside(list)}.` : ""}${usual} |`.replace(/([.!?])\.( |$)/g, "$1$2");
  });
}

export async function cards() {
  pretend();
  const manifest = JSON.parse(readFileSync(new URL("library.json", LIB), "utf8"));
  const out = [];
  for (const { type, name, description } of manifest.cards) {
    const file = new URL(`cards/${type.slice(3)}-card.js`, LIB);
    const module = await import(file);
    const cls = Object.values(module).find((value) => typeof value === "function" && value.getConfigForm);
    out.push({ type, name, description, cls, blocks: explained(readFileSync(file, "utf8")) });
  }
  return out;
}

export async function document() {
  const all = await cards();
  const intro = readFileSync(new URL("cards-intro.md", import.meta.url), "utf8").trimEnd();
  const index = all.map(({ type, name, description }) => `| [${name}](#${type}) | ${description} |`).join("\n");
  const parts = all.map(({ type, name, cls, blocks }) => {
    const [first, ...rest] = blocks;
    const said = cap(first.text.replace(new RegExp(`^${type}: `), ""));
    const body = rest.map((block) => (block.code ? `\`\`\`yaml\n${block.code}\n\`\`\`` : block.text)).join("\n\n");
    return `### ${type}\n\n**${name}.** ${said}\n\n${body}\n\n<details><summary>Every setting</summary>\n\n| Setting | |\n|---|---|\n${options(cls).join("\n")}\n\n</details>`;
  });
  return `${intro.replace("<!-- index -->", `| Card | What it's for |\n|---|---|\n${index}`)}\n\n## Card by card\n\n${parts.join("\n\n")}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, await document());
  console.log("docs/DASHBOARD-CARDS.md written");
}
