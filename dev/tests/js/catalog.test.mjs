// docs/ACTIONS.md is generated from the modules' contracts; it must be current.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { catalog } from "../../gen-catalog.mjs";

test("docs/ACTIONS.md matches the modules' contracts (run node dev/gen-catalog.mjs)", async () => {
  const current = readFileSync(new URL("../../../docs/ACTIONS.md", import.meta.url), "utf8");
  assert.equal(current, await catalog());
});

test("every service's actions live in its own namespace", async () => {
  const text = await catalog();
  for (const row of text.split("\n").filter((line) => line.startsWith("| `") && !line.includes("coordinator"))) {
    const id = row.match(/^\| `([a-z]+)`/)[1];
    const provides = row
      .split("|")[2]
      .match(/`([^`]+)`/g)
      .map((s) => s.slice(1, -1));
    for (const action of provides) assert.ok(action.startsWith(`${id}.`), `${action} is outside ${id}'s namespace`);
  }
});
