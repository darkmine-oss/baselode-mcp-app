/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Use only files explicitly supplied for the requested view. No dependency installation or service calls.
const { readFileSync, statSync, writeFileSync } = require("node:fs");
const { resolve, extname } = require("node:path");
const { parseArgs } = require("node:util");
const { settings, prepare, downloadLimit } = require("../assets/prepare.cjs");

function load(path, limit) {
  const info = statSync(path);
  if (!info.isFile() || info.size === 0)
    throw Error("Select a non-empty local file.");
  if (info.size > limit.bytes) throw Error(limit.error);
  const bytes = readFileSync(path);
  if (bytes.length > limit.bytes) throw Error(limit.error);
  return new Uint8Array(bytes);
}

function buildPage(kind, props) {
  const asset = (name) =>
    readFileSync(resolve(__dirname, "..", "assets", name), "utf8").replace(
      /\r\n?/g,
      "\n",
    );
  const code = asset("viewer.js"),
    css = asset("viewer.css");
  // Allow the preview host to manage script execution. Keep viewer data and assets local.
  const csp =
    "connect-src 'none'; img-src data: blob:; font-src data:; media-src data: blob:; worker-src blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
  // Text fields are data, even when they contain literal HTML tags or script terminators.
  const payload = JSON.stringify({ kind, props }, (_, v) =>
    ArrayBuffer.isView(v) ? Array.from(v) : v,
  )
    .replaceAll("\uFFFD", "\\uFFFD")
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">',
    "<title>Baselode</title><style>" + css + "</style></head><body>",
    '<div id="root">If the interactive view does not open here, download this HTML file and open it in your browser.</div>',
    '<script type="application/json" id="baselode-view">' +
      payload +
      "</script>",
    "<script>" + code + "</script></body></html>",
  ].join("\n");
}

async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      demo: { type: "boolean" },
      file: { type: "string" },
      survey: { type: "string" },
      assay: { type: "string" },
      data: { type: "string" },
      options: { type: "string", default: "{}" },
      output: { type: "string" },
    },
  });
  if (
    positionals.length !== 1 ||
    !v.output ||
    extname(v.output).toLowerCase() !== ".html"
  )
    throw Error(
      "Use node render.cjs VIEW (--file PATH | --demo) [--options JSON] --output FILE.html",
    );
  const kind = positionals[0],
    options = settings(kind, JSON.parse(v.options));
  if (
    v.demo &&
    [v.file, v.survey, v.assay, v.data].some((p) => p !== undefined)
  )
    throw Error("Use --demo alone for the built-in example.");
  if (!v.demo && !v.file)
    throw Error(
      "Supply the input with --file. Use --demo only for a requested example.",
    );
  if (v.data && kind !== "geophysics-raster")
    throw Error("Use --data only with an ER Mapper header.");
  if ((v.assay || v.survey) && (kind !== "3d-scene" || options.blockProperty))
    throw Error("Use --assay and --survey with drillholes.");
  if (options.blockProperty && (options.assayProperty || options.holes))
    throw Error("Choose a block model or drillholes for a single 3D view.");
  if (!v.demo && Boolean(v.assay) !== Boolean(options.assayProperty))
    throw Error(
      "For assay colour, supply --assay and the exact grade column in assayProperty.",
    );
  const paths = [v.file, v.survey || v.data, v.assay];
  const files = v.demo
    ? undefined
    : paths
        .map((p, i) =>
          p
            ? load(p, downloadLimit(options, ["file", "companion", "assay"][i]))
            : undefined,
        )
        .filter(Boolean);
  const props = await prepare(options, files);
  writeFileSync(v.output, buildPage(kind, props), { flag: "wx", mode: 0o600 });
  console.log(
    "Created an interactive Baselode " +
      kind +
      " HTML file. The file contains data used in this view.",
  );
}
main().catch((e) => {
  const reason =
    e?.code === "EEXIST"
      ? "Choose a new HTML output filename."
      : e?.name === "ZodError"
        ? e.issues
            .slice(0, 3)
            .map((i) => (i.path.join(".") || "Settings") + " " + i.message)
            .join(" / ")
        : e.message;
  console.error(String(reason).slice(0, 600));
  process.exitCode = 1;
});
