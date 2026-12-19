/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The MCP descriptions report the same per-file limits the browser enforces.
const MiB = 1024 * 1024;
export const csvLimit = { bytes: 512000, rows: 5000, columns: 40 };
export const largeCsvLimit = {
  ...csvLimit,
  bytes: 16 * MiB,
  rows: 50000,
  timeout: 60000,
};
// Wide assay exports retain only the three interval keys and the requested grade.
export const assayCsvLimit = { ...largeCsvLimit, columns: 256 };
export const rasterLimit = {
  bytes: 16 * MiB,
  bands: 16,
  cells: 16000000,
  side: 16384,
  displayCells: 160000,
};

const count = (value) => value.toLocaleString("en-US");
export function sizeLabel({ bytes }) {
  return bytes % MiB === 0
    ? count(bytes / MiB) + " MiB"
    : count(bytes) + " bytes";
}
export function csvLimits(limit, unit = "data rows") {
  return `${count(limit.rows)} ${unit}, ${limit.columns} columns, and ${sizeLabel(limit)}`;
}
export const rasterDimensions = `${rasterLimit.bands} bands, ${count(rasterLimit.cells)} total cells, and ${count(rasterLimit.side)} cells per side`;
