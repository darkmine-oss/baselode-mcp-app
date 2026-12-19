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
import { validateDrillholeDb } from "baselode/data/validateDrillholeDb.js";
import { buildTraces } from "baselode/data/desurveyMethods.js";
import { standardizeColumns } from "baselode/data/keying.js";
import {
  createGeophysicsRaster,
  decimateGeophysicsRaster,
  loadGeoTiff,
  geophysicsRasterRange,
} from "baselode/data/geophysicsRaster.js";
import { readErs, parseErsHeader } from "baselode/data/ersLoader.js";
import { getBaselodeToolUiSchemaContract } from "baselode/tool-ui/contractCore.js";
import { decode } from "./attachment.js";
import { largeCsvLimit, rasterLimit, rasterDimensions } from "./limits.js";
import { parseCsv } from "./adapter.js";

function sceneRows(file) {
  return parseCsv(decode(file)).data.map((raw) => {
    const row = standardizeColumns(raw);
    if (!String(row.hole_id ?? "").trim())
      throw Error("Every row needs a hole ID.");
    row.hole_id = String(row.hole_id).trim();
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
      "Use projected easting, northing and elevation (x, y, z) for every point.",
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
    return rows.map((row) => ({ ...row, order: row.order ?? row.depth }));
  }
  const [collars, surveys] = files.map(sceneRows);
  requireLocations(collars);
  const ids = new Set(collars.map((row) => row.hole_id.toLowerCase()));
  if (ids.size !== collars.length) throw Error("Use one collar per hole.");
  if (surveys.some((r) => !ids.has(r.hole_id.toLowerCase()) || r.depth < 0))
    throw Error(
      "Check survey hole IDs and measured depths against the collars.",
    );
  const { issues } = validateDrillholeDb(
    { collar: collars, survey: surveys },
    { allowFullCircle: true },
  );
  const invalid = issues.find((i) => i.severity === "error");
  if (invalid) throw Error(invalid.message);
  return buildTraces(collars, surveys, { step: null });
}

function sceneBlocks(files, options) {
  if (files.length !== 1 || options.holes)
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
    throw Error("Choose a populated block property using its exact header.");
  const stats = calculatePropertyStats(data, selectedProperty);
  return {
    title: "Block model",
    subtitle: data.length + " blocks · " + selectedProperty,
    blocks: { data, selectedProperty, stats },
  };
}

function sceneDrillholes(files, options) {
  const traces = parseDrillholesFromRows(traceRows(files));
  const holes = options.holes
    ? traces.holes.filter((h) => options.holes.includes(h.id))
    : traces.holes;
  if (options.holes?.some((id) => !holes.some((h) => h.id === id)))
    throw Error(
      "Check the requested hole IDs against the trace or collar table.",
    );
  if (
    !holes.length ||
    holes.some(
      (h) =>
        h.points.length < 2 ||
        !h.points.some(
          (p) =>
            p.x !== h.points[0].x ||
            p.y !== h.points[0].y ||
            p.z !== h.points[0].z,
        ),
    )
  )
    throw Error(
      "Each hole needs at least two different trace points. For collars, attach the survey CSV too.",
    );
  return {
    title: "Drillhole scene",
    subtitle: holes.length === 1 ? "1 hole" : holes.length + " holes",
    drillholes: { holes },
  };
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
        "Use a rectangular grid CSV with no headers, coordinates or labels.",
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
    throw Error("Check the raster band, units and display options.");
  return parsed.data;
}
