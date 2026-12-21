/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createRoot } from "react-dom/client";
import { App } from "@modelcontextprotocol/ext-apps";
import { View, applyTemplate } from "./View.jsx";
import { blockContext, updateContext } from "./model-context.js";
import { plotColumnKeys } from "./plots.js";
import { downloadInputs } from "./attachment.js";
import { prepare } from "./prepare.js";
import { followTheme } from "./theme.js";
import { createDisplay, displayModes } from "./display.js";
import { DisplayFrame } from "./DisplayFrame.jsx";

const root = createRoot(document.getElementById("root"));
let display;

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
    props.selectionError =
      "ChatGPT couldn’t receive this selection. Include the block details in your question.";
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
