/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createRoot } from "react-dom/client";
import { View, applyTemplate } from "../View.jsx";
import { followTheme } from "../theme.js";
import { prepare, settings } from "./prepare.js";

function bytes(encoded) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded);
  const raw = atob(encoded);
  const result = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i);
  return result;
}

// The HTML is self-contained. No ChatGPT, MCP, or file-picker handoff is needed.
async function openView() {
  const input = document.getElementById("baselode-input");
  const { kind, options, demo, files } = JSON.parse(input.textContent);
  input.remove();
  const props = await prepare(
    settings(kind, options),
    demo ? undefined : files.map(bytes),
  );
  followTheme(null, window, applyTemplate);
  createRoot(document.getElementById("root")).render(
    <View kind={kind} props={props} />,
  );
}

openView().catch((error) => {
  const root = document.getElementById("root");
  root.setAttribute("role", "alert");
  root.textContent =
    error?.name === "ZodError"
      ? "Check the file structure and view settings."
      : error.message;
});
