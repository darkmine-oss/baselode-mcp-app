/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createRoot } from "react-dom/client";
import { View, applyTemplate } from "../View.jsx";
import { followTheme } from "../theme.js";

const { kind, props } = JSON.parse(
  document.getElementById("baselode-view").textContent,
);
followTheme(null, window, applyTemplate);
createRoot(document.getElementById("root")).render(
  <View kind={kind} props={props} />,
);
