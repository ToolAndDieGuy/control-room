// docs/DASHBOARD-CARDS.md is written from the cards; it must be current, and every card must be able to explain itself.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { cards, document } from "../../gen-cards.mjs";

const LIB = new URL("../../../custom_components/control_room/frontend/libraries/dashboard/", import.meta.url);

test("docs/DASHBOARD-CARDS.md matches the cards (run node dev/gen-cards.mjs)", async () => {
  assert.equal(readFileSync(new URL("../../../docs/DASHBOARD-CARDS.md", import.meta.url), "utf8"), await document());
});

test("every card file is in the manifest, and explains itself with an example", async () => {
  const listed = await cards();
  const files = readdirSync(new URL("cards/", LIB)).map((f) => `cr-${f.replace("-card.js", "")}`).sort();
  assert.deepEqual(listed.map((card) => card.type).sort(), files);
  for (const { type, name, description, blocks } of listed) {
    assert.ok(name && description.length > 20, type);
    assert.ok(blocks.some((block) => block.code?.startsWith(`type: custom:${type}`)), `${type} has no example`);
    assert.ok(existsSync(new URL(`cards/${type.slice(3)}-card.js`, LIB)));
  }
});

test("every setting has a name in plain words, once", async () => {
  for (const { type, cls } of await cards()) {
    const { schema, computeLabel } = cls.getConfigForm();
    const names = schema.map((field) => field.name);
    assert.equal(new Set(names).size, names.length, `${type} has a setting twice`);
    const walk = (fields, where) => {
      for (const [name, field] of fields) {
        const label = (field.label ?? computeLabel(field)).replace(/\(.*\)/, "").trim();
        assert.ok(label && (label !== name || /^[A-Z]/.test(label)) && !/_/.test(label), `${where}.${name} is called “${label}”`);
        const inner = field.selector?.object?.fields;
        if (inner) walk(Object.entries(inner), `${where}.${name}`);
      }
    };
    walk(schema.map((field) => [field.name, field]), type);
    for (const key of Object.keys(cls.defaults ?? {})) assert.ok(names.includes(key), `${type}: “${key}” has a default but no setting`);
  }
});
