// Builds custom_components/control_room/frontend/vendor/lit.js: one readable (unminified) ES module holding Lit,
// so the panel, the SDK and card libraries need no build step and no network at runtime.
//   npm install && node dev/build-vendor.mjs
import { build } from "esbuild";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const litDir = join(root, "node_modules/lit");
const litPkg = JSON.parse(readFileSync(join(litDir, "package.json"), "utf8"));
const out = join(root, "custom_components/control_room/frontend/vendor/lit.js");

await build({
  entryPoints: [join(root, "dev/vendor-entry.js")],
  bundle: true,
  format: "esm",
  target: "es2021",
  minify: false,
  legalComments: "inline",
  outfile: out,
  logLevel: "warning",
});
const body = readFileSync(out, "utf8");
writeFileSync(
  out,
  `// Lit ${litPkg.version} (BSD-3-Clause, see LICENSE-lit.txt), bundled unminified by dev/build-vendor.mjs.\n` +
    `// Do not edit by hand.\n` +
    // source comments name each file from node_modules/, wherever node_modules really is
    body.replace(/^\/\/ \S*?node_modules\//gm, "// node_modules/"),
);
copyFileSync(join(litDir, "LICENSE"), join(dirname(out), "LICENSE-lit.txt"));
console.log(`vendor/lit.js: Lit ${litPkg.version}, ${(Buffer.byteLength(readFileSync(out)) / 1024).toFixed(1)} KB`);
