/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { memo, useSyncExternalStore } from "react";
import { getBaselodeToolUiContract } from "baselode/tool-ui/contracts.js";
import { BaselodeToolUiThemeProvider } from "baselode/tool-ui/hostTheme.js";
import { BlockScene } from "./BlockScene.jsx";
import "baselode/tool-ui/style.css";

let template = "baselode";
const listeners = new Set();
function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function applyTemplate(next) {
  template = next;
  if (document.documentElement)
    document.documentElement.style.colorScheme =
      next === "baselode-dark" ? "dark" : "light";
  listeners.forEach((fn) => fn());
}
export const View = memo(function View({ kind, props, height }) {
  if (height !== undefined) props = { ...props, height };
  const current = useSyncExternalStore(
    subscribe,
    () => template,
    () => template,
  );
  const { Component } = getBaselodeToolUiContract(kind);
  return (
    <BaselodeToolUiThemeProvider
      theme={current === "baselode-dark" ? "dark" : "light"}
    >
      {kind === "3d-scene" && props.blocks ? (
        <BlockScene Component={Component} {...props} />
      ) : (
        <Component {...props} />
      )}
    </BaselodeToolUiThemeProvider>
  );
});
