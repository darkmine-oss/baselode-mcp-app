/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import {
  baselode,
  demoDefinitions,
  nodePaths,
  prepareBaselode,
  revision,
} from "../baselode-source.js";
import pkg from "../package.json" with { type: "json" };

// Claude prepares the view in the session. ChatGPT packages the inputs for the browser.
const [host, outdir] = process.argv.slice(2);
if (!["claude", "chatgpt"].includes(host))
  throw Error("Unknown local plugin host.");
const inBrowser = host === "chatgpt";
prepareBaselode();
const shared = {
  nodePaths,
  alias: { baselode, react: resolve("node_modules/react") },
  bundle: true,
  minify: true,
  target: "es2022",
  jsx: "automatic",
  legalComments: "inline",
  charset: "utf8",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: {
    js: `/*! Baselode. Copyright (C) 2026 Darkmine Pty Ltd. GPL-3.0-or-later. ${pkg.repository} https://github.com/darkmine-oss/baselode/tree/${revision} */`,
  },
};
await build({
  ...shared,
  entryPoints: ["local/prepare.js"],
  platform: "node",
  format: "cjs",
  define: { ...shared.define, ...demoDefinitions() },
  outfile: resolve(outdir, "prepare.cjs"),
});
if (inBrowser) {
  // The Python packer uses the same option names and byte limits as the JS adapters.
  const { inputs, downloadLimit } = createRequire(import.meta.url)(
    resolve(outdir, "prepare.cjs"),
  );
  const views = {};
  for (const [kind, fields] of Object.entries(inputs)) {
    views[kind] = {
      fields: Object.keys(fields),
      bytes: downloadLimit({ kind }, "file").bytes,
    };
  }
  const scene = { kind: "3d-scene" };
  const limits = {
    views,
    blocks: downloadLimit({ ...scene, blockProperty: true }, "file").bytes,
    survey: downloadLimit(scene, "companion").bytes,
    assay: downloadLimit(scene, "assay").bytes,
  };
  writeFileSync(resolve(outdir, "inputs.json"), JSON.stringify(limits));
}
const { outputFiles } = await build({
  ...shared,
  entryPoints: [inBrowser ? "local/chatgpt.jsx" : "local/viewer.jsx"],
  define: inBrowser
    ? { ...shared.define, ...demoDefinitions() }
    : shared.define,
  platform: "browser",
  format: "iife",
  outdir,
  write: false,
});
for (const file of outputFiles) {
  // Claude's artifact loader rejects literal replacement characters in the UTF-8 decoder.
  const text = file.path.endsWith(".js")
    ? file.text.replaceAll("\uFFFD", "\\uFFFD")
    : file.text;
  if (/<\/(script|style)(?=[\s/>])/i.test(text))
    throw Error("Unexpected closing tag in inline viewer asset.");
  writeFileSync(file.path, text);
}
