/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { z } from "zod";
import { plotDefinitions } from "./plots.js";
import { assayCsvLimit, csvLimits } from "./limits.js";

// The Worker and the Claude renderer resolve the same contract from their respective builds.
// Limit each view to its selectable settings. File transport belongs to the host.
export function viewSettings(getContract) {
  const fields = (kind, keys) => {
    const { schema } = getContract(kind);
    return Object.fromEntries(keys.map((key) => [key, schema.shape[key]]));
  };
  return {
    "strip-log": {
      hole: z.string().optional(),
      tracks: z.array(z.string()).min(1).max(40).optional(),
      range: z.array(z.number()).length(2).optional(),
      mapping: z.record(z.string(), z.string()).optional(),
    },
    "3d-scene": {
      ...fields("3d-scene", ["controlMode"]),
      holes: z.array(z.string().min(1)).min(1).max(500).optional(),
      blockProperty: z.string().min(1).optional(),
      assayProperty: z
        .string()
        .regex(/\S/)
        .optional()
        .describe(
          `Exact numeric grade header in assay_file (hole_id, from, to, grade). Up to ${csvLimits(assayCsvLimit)}. For the demo use Au_gpt or Cu_pct without a file.`,
        ),
    },
    "geophysics-raster": fields("geophysics-raster", [
      "band",
      "units",
      "palette",
      "reversePalette",
      "hillshade",
      "stretch",
    ]),
    ...Object.fromEntries(
      plotDefinitions.map(([kind, , keys]) => [
        kind,
        fields(kind, [...keys, "title"]),
      ]),
    ),
  };
}
