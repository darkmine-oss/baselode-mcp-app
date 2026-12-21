/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Baselode main, including the ToolUI onBlockClick callback. All adapters,
// schemas, tests and views use one revision even when the checkout is on develop.
export const revision = "ffce061b2530c9f39dd857f98b39652a3042c51e";
const repo = resolve(
  process.env.BASELODE_ROOT || "../../darkmine-oss/baselode",
);
const pkg = "javascript/packages/baselode";
export const baselode = resolve("dist", "baselode-" + revision);
export const nodePaths = [
  resolve(repo, pkg, "node_modules"),
  resolve(repo, "node_modules"),
];

export function prepareBaselode() {
  const archive = execFileSync(
    "git",
    ["-C", repo, "archive", "--format=tar", revision + ":" + pkg + "/src"],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  mkdirSync(baselode, { recursive: true });
  execFileSync("tar", ["-xf", "-", "-C", baselode], { input: archive });
}

export function demoDefinitions() {
  return {
    BLOCKS_CSV: JSON.stringify(readFileSync("blocks.csv", "utf8")),
    TRACE_CSV: JSON.stringify(readFileSync("traces.csv", "utf8")),
    PLOT_CSV: JSON.stringify(readFileSync("plots.csv", "utf8")),
    DEMO_CSV: JSON.stringify(readFileSync("demo.csv", "utf8")),
  };
}
