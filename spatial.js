/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import Papa from "papaparse";
import {
  parseBlockModelFromRows,
  calculatePropertyStats,
} from "baselode/data/blockModelLoader.js";
import { parseDrillholesFromRows } from "baselode/data/drillholeLoader.js";
import {
  dropUnusableSurveyRows,
  validateDrillholeDb,
} from "baselode/data/validateDrillholeDb.js";
import { buildTraces } from "baselode/data/desurveyMethods.js";
import { createColumnStandardizer } from "baselode/data/keying.js";
import { toFiniteNumber } from "baselode/data/csvRowUtils.js";
import { parseAssayHolesFromRows } from "baselode/data/unifiedLoader.js";
import { clip } from "baselode/data/intervals.js";
import { withMeasuredDepths } from "baselode/tool-ui/Baselode3DSceneToolUI.jsx";
import {
  createGeophysicsRaster,
  decimateGeophysicsRaster,
  loadGeoTiff,
  geophysicsRasterRange,
} from "baselode/data/geophysicsRaster.js";
import { readErs, parseErsHeader } from "baselode/data/ersLoader.js";
import { getBaselodeToolUiSchemaContract } from "baselode/tool-ui/contractCore.js";
import { decode } from "./attachment.js";
import {
  largeCsvLimit,
  assayCsvLimit,
  rasterLimit,
  rasterDimensions,
} from "./limits.js";
import { parseCsv } from "./adapter.js";

// Papa Parse leaves a leading plus sign as text. Only convert numeric fields,
// preserving identifiers, blank cells and booleans for their existing checks.
function sceneNumber(value) {
  return typeof value === "string" && value.trimStart().startsWith("+")
    ? toFiniteNumber(value, value)
    : value;
}

function sceneRows(file, limit) {
  const standardize = createColumnStandardizer();
  return parseCsv(decode(file), limit).data.map((raw) => {
    const row = standardize(raw);
    if (!String(row.hole_id ?? "").trim())
      throw Error("Every row needs a hole ID.");
    row.hole_id = String(row.hole_id).trim();
    for (const key of [
      "easting",
      "northing",
      "elevation",
      "depth",
      "order",
      "azimuth",
      "dip",
    ])
      if (typeof row[key] === "string") row[key] = sceneNumber(row[key]);
    return row;
  });
}
function requireLocations(rows) {
  // The upstream loader uses zero for malformed coordinates. Reject those
  // records before conversion so a typing error cannot move a collar.
  if (
    !rows.every((row) =>
      [row.easting, row.northing, row.elevation].every(Number.isFinite),
    )
  )
    throw Error(
      "Use projected easting, northing, and elevation (x, y, z) in metres for every point. Latitude and longitude alone are insufficient.",
    );
  if (new Set(rows.map((r) => r.crs).filter(Boolean)).size > 1)
    throw Error("Use one projected coordinate system for all holes.");
}
function traceRows(files) {
  if (files.length === 1) {
    const rows = sceneRows(files[0]);
    requireLocations(rows);
    if (
      rows.some(
        (row) =>
          (row.order != null && !Number.isFinite(row.order)) ||
          (row.depth != null && !Number.isFinite(row.depth)),
      )
    )
      throw Error("Trace order and measured depth must be numeric.");
    return {
      rows: rows.map((row) => ({ ...row, order: row.order ?? row.depth })),
    };
  }
  const collars = sceneRows(files[0]);
  const surveys = sceneRows(files[1], largeCsvLimit);
  requireLocations(collars);
  const ids = new Set(collars.map((row) => row.hole_id.toLowerCase()));
  if (ids.size !== collars.length) throw Error("Use one collar per hole.");
  // Blank spaces and booleans would otherwise coerce to a numeric bearing.
  const usable = dropUnusableSurveyRows(surveys).filter(
    ({ depth, azimuth, dip }) => [depth, azimuth, dip].every(Number.isFinite),
  );
  if (usable.some((r) => !ids.has(r.hole_id.toLowerCase()) || r.depth < 0))
    throw Error(
      "Check survey hole IDs and measured depths against the collars.",
    );
  if (!usable.length)
    throw Error(
      "No usable survey stations. Supply depth, azimuth, and dip together.",
    );
  const { issues } = validateDrillholeDb(
    { collar: collars, survey: usable },
    { allowFullCircle: true },
  );
  const invalid = issues.find((i) => i.severity === "error");
  if (invalid) throw Error(invalid.message);
  return {
    rows: buildTraces(collars, usable, { step: null }),
    collarCount: collars.length,
    skippedRows: surveys.length - usable.length,
  };
}

function sceneBlocks(files, options) {
  if (files.length !== 1 || options.holes || options.assayProperty)
    throw Error("Use a single block model CSV without drillhole options.");
  const rows = parseCsv(decode(files[0]), largeCsvLimit).data;
  const { data, properties } = parseBlockModelFromRows(rows);
  const selectedProperty = options.blockProperty;
  if (
    data.length !== rows.length ||
    data.some(
      (b) =>
        ![b.x, b.y, b.z].every(Number.isFinite) ||
        ![b.dx, b.dy, b.dz].every((n) => Number.isFinite(n) && n > 0),
    )
  )
    throw Error(
      "Blocks need numeric centres (x, y, z) and positive sizes (dx, dy, dz).",
    );
  if (
    !properties.includes(selectedProperty) ||
    data.some((b) => b[selectedProperty] == null)
  )
    throw Error("Use the exact column header for a populated block property.");
  const stats = calculatePropertyStats(data, selectedProperty);
  return {
    title: "Block model",
    subtitle: data.length + " blocks · " + selectedProperty,
    blocks: { data, selectedProperty, stats },
  };
}

function assayOptions(file, property, holes, allHoles) {
  const standardize = createColumnStandardizer({ from_m: "from", to_m: "to" });
  const intervalField = (name) =>
    ["hole_id", "from", "to"].includes(
      Object.keys(standardize({ [name]: true }))[0],
    );
  const { data, meta } = parseCsv(
    decode(file),
    assayCsvLimit,
    (name) => name === property || intervalField(name),
  );
  if (
    !meta.fields.includes(property) ||
    intervalField(property) ||
    property === "__HAS_ASSAY__"
  )
    throw Error("Choose the exact numeric grade header in the assay CSV.");

  const traces = new Map(
    withMeasuredDepths(holes).map((h) => [h.id.toLowerCase(), h]),
  );
  // A filter must not hide a second trace with the same case-insensitive ID.
  for (const { id } of allHoles) {
    const match = traces.get(id.toLowerCase());
    if (match && match.id !== id)
      throw Error("Assay colouring needs distinct hole IDs, ignoring case.");
  }
  const rows = [];
  for (const raw of data) {
    const value = sceneNumber(raw[property]);
    if (value == null || String(value).trim() === "") continue;
    const row = standardize(raw);
    if (!String(row.hole_id ?? "").trim())
      throw Error("Each assay needs a hole ID.");
    const id = String(row.hole_id).trim().toLowerCase();
    if (!traces.has(id)) continue;
    const from = sceneNumber(row.from);
    const to = sceneNumber(row.to);
    if (![from, to, value].every(Number.isFinite) || from < 0 || to <= from)
      throw Error("Use numeric grades and valid from and to depths in metres.");
    rows.push({ hole_id: id, from, to, value });
  }

  // Only values on the displayed traces should contribute to Baselode's colour scale.
  const intervals = new Map();
  for (const { holeId, points } of parseAssayHolesFromRows(rows)) {
    const hole = traces.get(holeId);
    if (hole.points.some((p, i) => i && p.md < hole.points[i - 1].md))
      throw Error(
        "Order the trace by increasing measured depth before colouring.",
      );
    const visible = clip(points, hole.points[0].md, hole.points.at(-1).md);
    if (visible.length)
      intervals.set(
        hole.id,
        visible.map(({ from, to, value }) => ({ from, to, value })),
      );
  }
  if (!intervals.size)
    throw Error(
      "No numeric assays match these drillhole IDs and measured depths.",
    );
  return {
    selectedAssayVariable: property,
    assayIntervalsByHole: Object.fromEntries(intervals),
  };
}

function hasTrace({ points }) {
  const first = points[0];
  return points.some(
    (p) => p.x !== first.x || p.y !== first.y || p.z !== first.z,
  );
}

function sceneDrillholes(files, options) {
  const { assayProperty } = options;
  if (assayProperty && files.length < 2)
    throw Error("Attach an assay CSV alongside the drillhole files.");
  const { rows, collarCount, skippedRows } = traceRows(
    assayProperty ? files.slice(0, -1) : files,
  );
  const traces = parseDrillholesFromRows(rows).holes;
  const selected = options.holes
    ? traces.filter((h) => options.holes.includes(h.id))
    : traces;
  const holes = selected.filter(hasTrace);
  if (options.holes?.some((id) => !holes.some((h) => h.id === id)))
    throw Error(
      "Check the requested hole IDs. Each needs a usable trace with two distinct points.",
    );
  if (!holes.length || (!collarCount && holes.length !== selected.length))
    throw Error(
      "Each hole needs at least two different trace points. For collars, attach a survey with depth, azimuth, and dip.",
    );
  const labels = [holes.length === 1 ? "1 hole" : holes.length + " holes"];
  const drillholes = { holes };
  if (assayProperty) {
    drillholes.options = assayOptions(
      files.at(-1),
      assayProperty,
      holes,
      traces,
    );
    labels.push(assayProperty);
  }
  if (skippedRows)
    labels.push(
      skippedRows === 1
        ? "1 incomplete survey row skipped"
        : skippedRows + " incomplete survey rows skipped",
    );
  if (!options.holes && collarCount > holes.length) {
    const omitted = collarCount - holes.length;
    labels.push(omitted === 1 ? "1 hole omitted" : omitted + " holes omitted");
  }
  return { title: "Drillhole scene", subtitle: labels.join(" · "), drillholes };
}

export function sceneProps(files, options = {}) {
  const scene = options.blockProperty
    ? sceneBlocks(files, options)
    : sceneDrillholes(files, options);
  return getBaselodeToolUiSchemaContract("3d-scene").schema.parse({
    ...scene,
    id: "chat-3d",
    stripLogs: [],
    rasterOverlays: [],
    controlMode: options.controlMode,
    camera: { fitToBounds: true },
  });
}

const maxCells = rasterLimit.displayCells;
function checkDimensions(width, height, bands) {
  if (
    ![width, height, bands].every((n) => Number.isSafeInteger(n) && n > 0) ||
    bands > rasterLimit.bands ||
    width * height * bands > rasterLimit.cells ||
    Math.max(width, height) > rasterLimit.side
  )
    throw Error(`Use a raster with up to ${rasterDimensions}.`);
}
function textRaster(bytes) {
  const text = decode(bytes).trim();
  if (/^DatasetHeader\s+Begin/i.test(text))
    throw Error("Attach the ER Mapper data file alongside the .ers header.");
  let payload;
  if (/^[{\[]/.test(text)) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw Error("Check the JSON raster format.");
    }
    payload = Array.isArray(parsed)
      ? { data: parsed }
      : (parsed.raster ?? parsed);
  } else {
    const grid = Papa.parse(text, {
      header: false,
      delimiter: ",",
      dynamicTyping: true,
      skipEmptyLines: true,
    });
    if (
      grid.errors.length ||
      grid.data.some((row) =>
        row.some((cell) => cell !== null && !Number.isFinite(cell)),
      )
    )
      throw Error(
        "Use a rectangular grid CSV with no headers, coordinates, or labels.",
      );
    payload = { data: grid.data };
  }
  const cells = payload.data;
  if (!Array.isArray(cells) || !Array.isArray(cells[0]))
    throw Error("Use a Baselode raster with a rectangular data grid.");
  const bands = Array.isArray(cells[0][0]) ? cells : [cells];
  checkDimensions(bands[0][0]?.length, bands[0].length, bands.length);
  const r = createGeophysicsRaster(payload);

  return decimateGeophysicsRaster(r, maxCells);
}
async function readRaster(files) {
  if (files.length === 2) {
    const header = decode(files[0]);
    const info = parseErsHeader(header).RasterInfo;
    checkDimensions(
      Number(info?.NrOfCellsPerLine),
      Number(info?.NrOfLines),
      Number(info?.NrOfBands ?? 1),
    );
    return readErs(header, files[1], { maxCells });
  }
  const bytes = files[0];
  if (
    bytes[0] === bytes[1] &&
    [73, 77].includes(bytes[0]) &&
    (bytes[2] === 0 || bytes[3] === 0)
  ) {
    // Inspect metadata before decoding compressed imagery. Only ever pass bytes.
    const { fromArrayBuffer } = await import("geotiff");
    const buffer =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : bytes.slice().buffer;
    const image = await (await fromArrayBuffer(buffer)).getImage();
    checkDimensions(
      image.getWidth(),
      image.getHeight(),
      image.getSamplesPerPixel(),
    );
    return loadGeoTiff(bytes, { maxCells });
  }
  return textRaster(bytes);
}
export async function rasterProps(files, options = {}) {
  const raster = await readRaster(files);
  const band = options.band ?? 1;
  geophysicsRasterRange(raster, band);
  const units = raster.metadata?.units;
  const unit = Array.isArray(units) ? units[band - 1] : units;
  const parsed = getBaselodeToolUiSchemaContract(
    "geophysics-raster",
  ).schema.safeParse({
    ...options,
    id: "chat-raster",
    raster,
    band,
    showControls: true,
    units: options.units ?? (typeof unit === "string" ? unit : undefined),
  });
  if (!parsed.success)
    throw Error("Check the raster band, units, and display options.");
  return parsed.data;
}
