/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { getBaselodeToolUiSchemaContract } from "baselode/tool-ui/contractCore.js";
import { stripLog, plotProps } from "./adapter.js";
import { sceneProps, rasterProps } from "./spatial.js";
import { decode } from "./attachment.js";
import magnetics from "./magnetics.json";

// Both hosts use the same data adapters and explicit examples.
export function prepare(options, files) {
  const kind = options.kind ?? "strip-log";
  if (kind === "3d-scene")
    return sceneProps(
      files ?? [
        new TextEncoder().encode(
          options.blockProperty ? BLOCKS_CSV : TRACE_CSV,
        ),
        ...(options.assayProperty ? [new TextEncoder().encode(DEMO_CSV)] : []),
      ],
      options,
    );
  if (kind === "geophysics-raster") {
    if (files) return rasterProps(files, options);
    return getBaselodeToolUiSchemaContract(kind).schema.parse({
      id: "chat-raster-demo",
      title: "Synthetic magnetic anomaly",
      raster: magnetics.raster,
      units: "nT",
      showControls: true,
      ...magnetics.view,
      ...options,
    });
  }
  const csv = files
    ? decode(files[0])
    : kind === "strip-log"
      ? DEMO_CSV
      : PLOT_CSV;
  return kind === "strip-log"
    ? stripLog(csv, options)
    : plotProps(csv, options);
}
