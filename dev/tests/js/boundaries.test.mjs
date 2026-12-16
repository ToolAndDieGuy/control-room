// The architecture check holds on the real source, and catches a planted violation of each kind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { check } from "../../check-boundaries.mjs";

const FRONTEND = fileURLToPath(new URL("../../../custom_components/control_room/frontend", import.meta.url));

test("no module in the integration talks to another directly", () => {
  assert.deepEqual(check(FRONTEND), []);
});

test("planted violations are caught", () => {
  const dir = mkdtempSync(join(tmpdir(), "cr-boundaries-"));
  try {
    cpSync(FRONTEND, dir, { recursive: true });
    writeFileSync(
      join(dir, "services/rogue.js"),
      [
        'import ha from "./ha.js";',
        'import { Coordinator } from "../core/coordinator.js";',
        'export default defineModule({ id: "rogue", create: () => ({ actions: {} }) });',
        "hass.callWS({ type: 'x' });",
      ].join("\n"),
    );
    writeFileSync(
      join(dir, "panel/pages/rogue-page.js"),
      'import dashboard from "../../services/dashboard.js";\nhistory.pushState(null, "", "/x");\nclass P {\n  remove(item) {}\n}\n',
    );
    const problems = check(dir);
    const has = (text) => problems.some((p) => p.includes(text));
    assert.ok(has("services/rogue.js:1: may not import ./ha.js"), problems.join("\n"));
    assert.ok(has("services/rogue.js:2: may not import ../core/coordinator.js"));
    assert.ok(has("Home Assistant's connection belongs to services/ha.js only"));
    assert.ok(has("panel/pages/rogue-page.js:1: may not import ../../services/dashboard.js"));
    assert.ok(has("browser navigation belongs to services/nav.js only"));
    assert.ok(has("panel/pages/rogue-page.js:4: method remove() replaces the DOM's own Element.remove()"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
