/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { memo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@modelcontextprotocol/ext-apps";
import { getBaselodeToolUiContract } from "baselode/tool-ui/contracts.js";
import { BaselodeToolUiThemeProvider } from "baselode/tool-ui/hostTheme.js";
import { BlockScene } from "./BlockScene.jsx";
import { blockContext, updateContext } from "./model-context.js";
import "baselode/tool-ui/style.css";
import { stripLog, plotProps } from "./adapter.js";
import { plotColumnKeys } from "./plots.js";
import { sceneProps, rasterProps } from "./spatial.js";
import { decode, downloadInputs } from "./attachment.js";
import { followTheme } from "./theme.js";
import { createDisplay, displayModes } from "./display.js";
import { DisplayFrame } from "./DisplayFrame.jsx";
import magnetics from "./magnetics.json";

const root = createRoot(document.getElementById("root"));
let display;
let template = "baselode";
const listeners = new Set();
function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function applyTemplate(next) {
  template = next;
  if (document.documentElement)
    document.documentElement.style.colorScheme =
      next === "baselode-dark" ? "dark" : "light";
  listeners.forEach((fn) => fn());
}
const View = memo(function View({ kind, props, height }) {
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

function prepare(options, files) {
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
    return getBaselodeToolUiContract(kind).schema.parse({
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
function show(options, props, app, source, current) {
  const kind = options.kind ?? "strip-log";
  const state = { source, kind, status: "data_loaded" };
  const sync = async (selection) => {
    if (current !== revision) return;
    try {
      await updateContext(app, { ...state, ...selection });
      return true;
    } catch {
      return false;
    }
  };
  if (kind === "strip-log") {
    state.hole = props.hole.id;
    state.tracks = props.tracks.map((t) => t.property);
    state.range = props.defaultDepthRange;
    props.onTrackChange = (track) => {
      const index = Number(track.id);
      if (index >= 0 && index < state.tracks.length) {
        state.tracks[index] = track.property;
        sync();
      }
    };
    props.onDepthRangeChange = ({ depthRange }) => {
      state.range = depthRange;
      sync();
    };
  } else if (kind === "3d-scene" && props.blocks) {
    const { selectedProperty } = props.blocks;
    props.onBlockSelectionChange = (block) =>
      sync(blockContext(selectedProperty, block));
  } else if (kind === "3d-scene" && options.assayProperty) {
    state.assayProperty = options.assayProperty;
  } else if (kind === "geophysics-raster") {
    state.band = props.band ?? 1;
  } else if (kind !== "3d-scene") {
    for (const key of plotColumnKeys) if (props[key]) state[key] = props[key];
  }
  // BlockScene also reports the initial empty selection when mounted.
  if (!props.onBlockSelectionChange) sync();
  const view = (height) => <View kind={kind} props={props} height={height} />;
  root.render(
    display ? (
      <DisplayFrame key={current} display={display}>
        {view}
      </DisplayFrame>
    ) : (
      view()
    ),
  );
}

let revision = 0;
async function openResult(result, app) {
  const current = ++revision;
  const attachment = result._meta?.attachment;
  const options = attachment?.options ?? result._meta?.demo;
  if (!options || result.isError) {
    updateContext(app, { status: "file_not_loaded" }).catch(() => {});
    root.render(result.content?.[0]?.text ?? "Refresh Baselode and try again.");
    return;
  }
  const source = attachment ? "attachment" : "demo";
  if (attachment) {
    if (current > 1)
      updateContext(app, { source, status: "loading" }).catch(() => {});
    root.render("Opening attachment…");
  }
  try {
    const files = attachment
      ? await downloadInputs(attachment, window.openai)
      : undefined;
    if (current !== revision) return;
    const props = await prepare(options, files);
    if (current === revision) show(options, props, app, source, current);
  } catch (error) {
    if (current !== revision) return;
    updateContext(app, { source, status: "file_not_loaded" }).catch(() => {});
    const message =
      error?.name === "ZodError"
        ? "Check the file structure and view settings."
        : error.message;
    root.render(
      <p role="alert">
        {message}{" "}
        {attachment
          ? "Check the attachment and ask Baselode to try again."
          : ""}
      </p>,
    );
  }
}
if (window.parent === window) {
  followTheme(null, window, applyTemplate);
  const kind = window.location?.hash.slice(1);
  const options =
    kind === "3d-scene" || kind === "geophysics-raster" ? { kind } : {};
  void openResult({ _meta: { demo: options } });
} else {
  const app = new App(
    { name: "Baselode", version: "1.1.0" },
    { availableDisplayModes: displayModes },
  );
  display = createDisplay(app, window);
  const syncTheme = followTheme(app, window, applyTemplate);
  app.ontoolresult = (result) => openResult(result, app);
  app
    .connect()
    .then(() => {
      syncTheme();
      display.sync();
    })
    .catch(() => root.render("Unable to connect to ChatGPT."));
}
