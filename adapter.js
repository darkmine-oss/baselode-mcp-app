/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import Papa from "papaparse";
import { standardizeColumns } from "baselode/data/keying.js";
import { parseAssayHolesFromRows } from "baselode/data/unifiedLoader.js";
import { classifyColumns } from "baselode/data/columnMeta.js";
import { coerceChartTypeForProperty } from "baselode/data/traceGridConfig.js";
import { detectOverlaps } from "baselode/data/intervals.js";
import { SerializableBaselodeStripLogSchema } from "baselode/tool-ui/schema.js";

import { getBaselodeToolUiSchemaContract } from "baselode/tool-ui/contractCore.js";
import { csvLimit, largeCsvLimit } from "./limits.js";
import { plotColumnKeys } from "./plots.js";

export function parseCsv(csv, limit = csvLimit, selectColumn) {
  const data = [];
  let meta, columns;
  Papa.parse(csv, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: (key) =>
      (!selectColumn || selectColumn(key)) &&
      !/^hole[_ -]?id$/i.test(key.trim()),
    // Validate complete records, including quoted fields and CRLF. Avoid
    // splitting a large upload into an unbounded array of lines first.
    fastMode: false,
    step(row) {
      meta = row.meta;
      if (
        // Single-column measurements have no delimiter to detect.
        row.errors.some(
          (e) =>
            e.code !== "UndetectableDelimiter" || meta.fields?.length !== 1,
        ) ||
        meta.fields?.length > limit.columns
      )
        throw Error(
          `Check the CSV structure. Use up to ${limit.columns} columns.`,
        );
      if (data.length >= limit.rows)
        throw Error(
          `This CSV exceeds ${limit.rows.toLocaleString("en-US")} data rows. Export a smaller selection.`,
        );
      // Validate full records before projecting a wide file to the requested fields.
      if (selectColumn) columns ??= meta.fields.filter(selectColumn);
      data.push(
        columns
          ? Object.fromEntries(columns.map((name) => [name, row.data[name]]))
          : row.data,
      );
    },
  });
  if (!data.length)
    throw Error("Check the CSV structure. Include at least one data row.");
  return { data, meta };
}

export function plotProps(csv, { kind, ...options }) {
  const columns = plotColumnKeys
    .map((key) => options[key])
    .filter((name) => name !== undefined);
  const { data: rows, meta } = parseCsv(csv, largeCsvLimit, (key) =>
    columns.includes(key),
  );
  if (columns.some((name) => !meta.fields.includes(name)))
    throw Error("Choose columns from " + meta.fields.join(", "));
  return getBaselodeToolUiSchemaContract(kind).schema.parse({
    ...options,
    id: kind,
    rows,
  });
}

// Transport mapping for the example file. Baselode owns column names, types and interval handling.
export function stripLog(csv, args = {}) {
  const parsed = parseCsv(csv);
  const columns = { from_m: "from", to_m: "to", ...args.mapping };
  const rows = parsed.data.map((row) => standardizeColumns(row, null, columns));
  const holes = parseAssayHolesFromRows(rows);
  if (
    !holes.length ||
    holes.reduce((n, h) => n + h.points.length, 0) !== rows.length ||
    rows.some((r) => r.from == null || r.to == null)
  )
    throw Error("Check hole IDs and measured depth intervals in metres.");
  const hole = args.hole ? holes.find((h) => h.holeId === args.hole) : holes[0];
  if (!hole) throw Error("Choose a hole in the attached CSV.");
  const { points, holeId: id } = hole;
  const { byType, categoricalCols } = classifyColumns(points);
  const propertyOptions = Object.keys(rows[0]).filter((k) =>
    ["numeric", "categorical"].includes(byType[k]),
  );
  const requested =
    args.tracks?.map(
      (k) => Object.keys(standardizeColumns({ [k]: 1 }, null, columns))[0],
    ) ?? propertyOptions.slice(0, 3);
  const tracks = requested.map((property, index) => {
    if (!propertyOptions.includes(property))
      throw Error("Choose columns from " + propertyOptions.join(", "));
    if (detectOverlaps(points.filter((p) => p[property] != null)).length)
      throw Error("Overlapping intervals in " + property);
    return {
      id: String(index),
      property,
      displayType: byType[property],
      chartType: coerceChartTypeForProperty({
        property,
        categoricalProps: categoricalCols,
        numericDefaultChartType: "bar",
      }),
    };
  });
  if (!tracks.length) throw Error("No selectable Baselode properties.");
  return SerializableBaselodeStripLogSchema.parse({
    id: "chat-strip-log-assay",
    title: "Assay strip log",
    hole: { id, points },
    tracks,
    propertyOptions,
    propertyMeta: {
      geology_code: { label: "lithology" },
      au_gpt: { label: "Au", unit: "g/t" },
      cu_pct: { label: "Cu", unit: "%" },
    },
    allowPropertySelection: true,
    allowChartTypeSelection: true,
    defaultDepthRange: args.range ?? [0, Math.max(...points.map((p) => p.to))],
  });
}
