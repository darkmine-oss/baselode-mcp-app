/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createDisplay, displayModes, viewerHeight } from "./display.js";

const supported = {
  displayMode: "inline",
  availableDisplayModes: displayModes,
};
function setup(context, requestDisplayMode, openai) {
  const events = {};
  const addEventListener = (name, fn) => (events[name] = fn);
  const app = {
    getHostContext: () => context,
    addEventListener,
    requestDisplayMode,
  };
  const display = createDisplay(app, { addEventListener, openai });
  display.sync();
  return {
    ...display,
    state: display.getSnapshot,
    host: events.hostcontextchanged,
    globals: (globals) => events["openai:set_globals"]({ detail: { globals } }),
  };
}

test("MCP toggles inline and fullscreen, leaving final display mode to the host", async () => {
  const calls = [];
  const view = setup(supported, async (params) => {
    calls.push(params);
    return params;
  });
  assert.equal(view.state().fullscreen, false);
  assert.equal(view.state().enabled, true);
  assert.equal(calls.length, 0);
  await view.toggle();
  assert.equal(view.state().fullscreen, true);
  await view.toggle();
  assert.equal(view.state().fullscreen, false);
  assert.deepEqual(calls, [{ mode: "fullscreen" }, { mode: "inline" }]);
  view.host({
    displayMode: "fullscreen",
    safeAreaInsets: { top: 22, bottom: 80 },
  });
  view.host({ theme: "light" });
  assert.equal(view.state().fullscreen, true);
  assert.equal(view.state().insets.bottom, 80);
  view.host({ displayMode: "inline" });
  assert.equal(view.state().fullscreen, false);
  assert.equal(calls.length, 2);
});

test("ChatGPT bridge supports initial fullscreen, event-only replies and native exit", async () => {
  const calls = [];
  const view = setup({}, undefined, {
    displayMode: "fullscreen",
    requestDisplayMode: (params) => {
      calls.push(params);
    },
  });
  assert.equal(view.state().fullscreen, true);
  await view.toggle();
  assert.equal(view.state().pending, true);
  view.globals({ displayMode: "inline", safeArea: { insets: { top: 9 } } });
  assert.equal(view.state().fullscreen, false);
  assert.equal(view.state().insets.top, 9);
  assert.equal(view.state().pending, false);
  assert.deepEqual(calls, [{ mode: "inline" }]);
  view.globals({ displayMode: "fullscreen" });
  view.globals({ displayMode: "inline" });
  assert.equal(view.state().fullscreen, false);
});

test("Unavailable or explicitly unsupported fullscreen has no button or request", async () => {
  const calls = [];
  const send = (arg) => calls.push(arg);
  for (const view of [
    setup({}, send),
    setup({ availableDisplayModes: ["inline"] }, send, {
      requestDisplayMode: send,
    }),
    setup(supported),
  ]) {
    assert.equal(view.state().enabled, false);
    await view.toggle();
  }
  assert.deepEqual(calls, []);
});

test("A late reply cannot override native exit, and pending requests are not duplicated", async () => {
  const { promise, resolve } = Promise.withResolvers();
  let calls = 0;
  const view = setup(supported, () => {
    calls++;
    return promise;
  });
  const result = view.toggle();
  await view.toggle();
  assert.equal(calls, 1);
  assert.equal(view.state().pending, true);
  view.host({ displayMode: "fullscreen" });
  view.host({ displayMode: "inline" });
  resolve({ mode: "fullscreen" });
  await result;
  assert.equal(view.state().fullscreen, false);
  assert.equal(view.state().pending, false);
});

test("Refused and failed requests keep the current view usable and hide host errors", async () => {
  const replies = [
    () => ({ mode: "inline" }),
    () => {
      throw Error("private host detail");
    },
    () => ({ mode: "fullscreen" }),
  ];
  const view = setup(supported, () => replies.shift()());
  for (let i = 0; i < 2; i++) {
    await view.toggle();
    assert.equal(view.state().fullscreen, false);
    assert.equal(view.state().pending, false);
    assert.match(view.state().message, /try again/i);
    assert.doesNotMatch(view.state().message, /private/);
  }
  await view.toggle();
  assert.equal(view.state().fullscreen, true);
  assert.equal(view.state().message, "");
});

test("A missing acknowledgement times out and unlocks the button", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const view = setup({}, undefined, { requestDisplayMode: () => undefined });
  await view.toggle();
  t.mock.timers.tick(8100);
  assert.equal(view.state().pending, false);
  assert.equal(view.state().fullscreen, false);
  assert.ok(view.state().message);
});

test("fullscreen sizing settles at fractional zoom when controls change", () => {
  // Snapping each box to device pixels before rounding to CSS pixels can
  // make successive measurements alternate between fitting and overflowing.
  const box = (height) => ({
    offsetHeight: Math.round(Math.round(height * 1.2) / 1.2),
    getBoundingClientRect: () => ({ height }),
  });
  const frame = { ...box(1140), clientHeight: 1140 };
  let height = 899;
  const viewer = {
    querySelector: (selector) =>
      selector.includes("raster") ? box(height) : null,
  };
  for (const [controls, expected] of [
    [240.5, 899],
    [282.5, 857],
    [240.5, 899],
    // Tiny differences between measurements straddling an integer boundary.
    [239.9999, 899],
    [240.0001, 899],
    [239.9999, 899],
  ]) {
    for (let i = 0; i < 3; i++) {
      height = viewerHeight(frame, box(height + controls), viewer);
      assert.equal(height, expected);
    }
  }
  // Horizontal scrolling takes space inside the same outer frame.
  frame.clientHeight = 1125;
  assert.equal(viewerHeight(frame, box(height + 240.5), viewer), 884);
});
