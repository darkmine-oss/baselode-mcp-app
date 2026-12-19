/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const plotDefinitions = [
  ["scatter-plot", "Scatter plot", ["xProp", "yProp", "colorBy", "log"]],
  ["histogram-plot", "Histogram", ["prop", "groupBy", "bins", "log"]],
  ["box-plot", "Box plot", ["prop", "groupBy", "showOutliers", "log"]],
  [
    "violin-plot",
    "Violin plot",
    ["prop", "groupBy", "showBox", "showMeanLine", "log"],
  ],
  ["ternary-plot", "Ternary plot", ["aProp", "bProp", "cProp", "colorBy"]],
];

export const plotColumnKeys = [
  "prop",
  "groupBy",
  "colorBy",
  "xProp",
  "yProp",
  "aProp",
  "bProp",
  "cProp",
];
