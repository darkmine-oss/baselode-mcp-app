/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  baselode,
  demoDefinitions,
  nodePaths,
  prepareBaselode,
  revision,
} from "../baselode-source.js";
import pkg from "../package.json" with { type: "json" };

// The preview runs one bundle in Claude's session and one in the generated HTML.
const outdir = process.argv[2];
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
  entryPoints: ["claude/prepare.js"],
  platform: "node",
  format: "cjs",
  define: { ...shared.define, ...demoDefinitions() },
  outfile: resolve(outdir, "prepare.cjs"),
});
const { outputFiles } = await build({
  ...shared,
  entryPoints: ["claude/viewer.jsx"],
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
