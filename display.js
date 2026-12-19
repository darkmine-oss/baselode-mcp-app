/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The resource and the older MCP initialize handshake advertise the same modes.
export const displayModes = ["inline", "fullscreen"];

// The host owns presentation. A request can be denied or resolved to a
// different mode, and the host can change modes independently of the button.
export function createDisplay(app, win) {
  const listeners = new Set();
  let context = { displayMode: "inline" },
    snapshot,
    pending,
    timer;
  const nextMode = () =>
    context.displayMode === "fullscreen" ? "inline" : "fullscreen";
  function requester() {
    const modes = context.availableDisplayModes;
    if (modes && !modes.includes(nextMode())) return;
    if (modes && typeof app.requestDisplayMode === "function")
      return (mode) => app.requestDisplayMode({ mode }, { timeout: 8000 });
    if (typeof win.openai?.requestDisplayMode === "function")
      return (mode) => win.openai.requestDisplayMode({ mode });
  }
  function publish(message = "") {
    snapshot = {
      fullscreen: context.displayMode === "fullscreen",
      enabled: !!requester(),
      pending: !!pending,
      insets: context.safeAreaInsets,
      message,
    };
    listeners.forEach((fn) => fn());
  }
  function settle(message) {
    clearTimeout(timer);
    pending = undefined;
    publish(message);
  }
  function update(data = {}) {
    const previous = context.displayMode;
    context = { ...context, ...data };
    if (context.displayMode !== previous || (pending && !requester())) settle();
    else publish(snapshot?.message);
  }
  function globals(data) {
    if (!data) return;
    const patch = {};
    if (data.displayMode) patch.displayMode = data.displayMode;
    if (data.safeArea?.insets) patch.safeAreaInsets = data.safeArea.insets;
    update(patch);
  }
  globals(win.openai ?? {});
  app.addEventListener("hostcontextchanged", update);
  win.addEventListener("openai:set_globals", (e) => globals(e.detail?.globals));
  return {
    sync: () => update(app.getHostContext()),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getSnapshot: () => snapshot,
    async toggle() {
      const send = requester();
      if (!send || pending) return;
      const mode = nextMode();
      const token = Symbol();
      pending = token;
      publish();
      const fail = () => {
        if (pending === token)
          settle("ChatGPT couldn’t switch views. Try again.");
      };
      timer = setTimeout(fail, 8000);
      try {
        const response = await send(mode);
        if (pending !== token) return;
        const actual =
          response?.mode ??
          (win.openai?.displayMode === mode ? mode : undefined);
        // Some ChatGPT clients acknowledge through a globals event only.
        if (!actual) return;
        if (actual === context.displayMode) fail();
        else update({ displayMode: actual });
      } catch {
        fail();
      }
    },
  };
}

// Measure the space taken by the native controls and legends. On a narrow
// screen, each row of strip log tracks gets its own viewport.
export function viewerHeight(frame, content, viewer) {
  const tracks = viewer.querySelector(".baselode-tool-strip-log__tracks");
  // An empty first track can be shorter than the populated plots in its row.
  const plot =
    tracks?.querySelector(".baselode-tool-strip-log__plot.js-plotly-plot") ??
    viewer.querySelector(
      ".baselode-tool-strip-log__plot, .baselode-tool-3d-scene__viewport, .baselode-geophysics-raster__canvas, .baselode-tool-plot__chart",
    ) ??
    viewer.firstElementChild;
  // Keep fractional CSS pixels until the final subtraction. Rounding each
  // box can make ResizeObserver alternate between two heights at page zoom.
  const height = (element) => element.getBoundingClientRect().height;
  // A horizontal scrollbar reduces the usable height inside the frame.
  const available = Math.min(height(frame), frame.clientHeight);
  if (!plot || !available) return;
  const extraRows = tracks ? height(tracks) - height(plot.parentElement) : 0;
  const plotHeight = height(plot);
  const controls = height(content) - plotHeight - extraRows;
  const target = Math.floor(available - controls);
  // Ignore one-pixel growth at a rounding boundary. Always shrink to fit.
  const current = Math.round(plotHeight);
  return Math.max(240, target === current + 1 ? current : target);
}
