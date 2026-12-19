/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { build } from "esbuild";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  readdirSync,
  unlinkSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { baselode, nodePaths, prepareBaselode } from "./baselode-source.js";
prepareBaselode();
await build({
  nodePaths,
  stdin: {
    contents: 'export * from "./adapter.js"; export * from "./spatial.js";',
    resolveDir: process.cwd(),
  },
  outfile: "adapter.generated.js",
  bundle: true,
  platform: "browser",
  format: "esm",
  alias: { baselode },
  external: ["papaparse", "zod"],
});
// The Worker gets the same Zod contracts as the browser, without the React components.
await build({
  entryPoints: [resolve(baselode, "tool-ui/contractCore.js")],
  outfile: "dist/contracts.js",
  bundle: true,
  format: "esm",
  external: ["zod"],
});

const { outputFiles } = await build({
  nodePaths,
  alias: { baselode, react: resolve("node_modules/react") },
  entryPoints: ["widget.jsx"],
  bundle: true,
  minify: true,
  write: false,
  outdir: "dist",
  jsx: "automatic",
  legalComments: "inline",
  define: {
    "process.env.NODE_ENV": '"production"',
    BLOCKS_CSV: JSON.stringify(readFileSync("blocks.csv", "utf8")),
    TRACE_CSV: JSON.stringify(readFileSync("traces.csv", "utf8")),
    PLOT_CSV: JSON.stringify(readFileSync("plots.csv", "utf8")),
    DEMO_CSV: JSON.stringify(readFileSync("demo.csv", "utf8")),
  },
});
const get = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
const dir = "dist/assets";
mkdirSync(dir, { recursive: true });
for (const file of [
  "information.css",
  "privacy.html",
  "terms.html",
  "support.html",
])
  copyFileSync(file, dir + "/" + file);
// Existing ChatGPT listings still link to /data-use.
writeFileSync(
  dir + "/_redirects",
  "/data-use /privacy 301\n/data-use.html /privacy 301\n",
);
// Only these synthetic fixtures are public. Fetch them on demand.
mkdirSync(dir + "/examples", { recursive: true });
copyFileSync("demo.csv", dir + "/examples/intervals.csv");
copyFileSync("traces.csv", dir + "/examples/traces.csv");
copyFileSync("plots.csv", dir + "/examples/plots.csv");
copyFileSync("assets/baselode.png", dir + "/baselode.png");
// Cached widget HTML requires the exact bytes referenced by its integrity hash.
const releasedAssets = new Set([
  "widget-1596f8368b1f4268.js",
  "widget-f46e9dc6e92aa9b9.js",
  "widget-3e8742cca014d2be.js",
  "widget-9393faaa96de4820.js",
  "widget-f39cf9a525f0126d.js",
  "widget-f70ed4a62abfa99a.css",
  "widget-d366990b63716ad6.js",
  "widget-537af9da2222745c.js",
  "widget-32ffc29f29d6f5b6.css",
  "widget-678321d64c14cfc5.js",
  "widget-eab751c4a6abf7cb.js",
  "widget-b6c7e0e8e6e65d42.js",
  "widget-b5ea2a3b134bc495.js",
  "widget-273da921708e2833.js",
  "widget-1315df2045ca25ac.css",
]);
for (const name of readdirSync(dir)) {
  if (releasedAssets.has(name)) continue;
  if (
    /^widget-[a-f0-9]{16}\.(js|css)$/.test(name) ||
    name === "strip-log.json" ||
    name === "data-use.html"
  )
    unlinkSync(dir + "/" + name);
}
function asset(ext) {
  const text = get("." + ext);
  const hash = createHash("sha384").update(text).digest();
  const name = "widget-" + hash.toString("hex").slice(0, 16) + "." + ext;
  writeFileSync(dir + "/" + name, text);
  return { name, integrity: "sha384-" + hash.toString("base64") };
}
const js = asset("js"),
  css = asset("css");
const version = createHash("sha256")
  .update(js.name + css.name)
  .digest("hex")
  .slice(0, 16);
writeFileSync(
  "dist/manifest.js",
  "export const js=" +
    JSON.stringify(js) +
    ",css=" +
    JSON.stringify(css) +
    ",version=" +
    JSON.stringify(version) +
    ";",
);
const { widgetHtml } = await import("./resource.js");
writeFileSync(dir + "/index.html", widgetHtml(""));
writeFileSync(
  dir + "/_headers",
  "/widget-*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=31536000, immutable\n",
);
