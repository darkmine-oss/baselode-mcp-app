/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Each update replaces the previous selection. Send just the picked row,
// never the scene props, file reference or a running list of clicks.
export function blockContext(blockProperty, block) {
  if (!block) return { blockProperty, selectedBlock: null };

  // Make room for coordinates and the colour property first. Leave oversized
  // cells intact in the popup and report any omissions to the model.
  const keys = new Set([
    "x",
    "y",
    "z",
    "dx",
    "dy",
    "dz",
    blockProperty,
    ...Object.keys(block),
  ]);
  const entries = [];
  const encoder = new TextEncoder();
  let remaining = 8192;
  let omittedAttributes = 0;
  for (const key of keys) {
    if (!Object.hasOwn(block, key)) continue;
    const value = block[key];
    if (
      (value !== null && typeof value === "object") ||
      key.length > remaining ||
      (typeof value === "string" && value.length > remaining)
    ) {
      omittedAttributes++;
      continue;
    }
    const size = encoder.encode(JSON.stringify([key, value])).length;
    if (size > remaining) {
      omittedAttributes++;
      continue;
    }
    remaining -= size;
    entries.push([key, value]);
  }
  return {
    blockProperty,
    selectedBlock: Object.fromEntries(entries),
    ...(omittedAttributes ? { omittedAttributes } : {}),
  };
}

export async function updateContext(app, state) {
  if (!app) return;
  const modes = app.getHostCapabilities()?.updateModelContext;
  // Some hosts advertise only text for ui/update-model-context.
  const context =
    modes?.text && !modes.structuredContent
      ? { content: [{ type: "text", text: JSON.stringify(state) }] }
      : { structuredContent: state };
  await app.updateModelContext(context);
}
