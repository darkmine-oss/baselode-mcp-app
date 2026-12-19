/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { displayModes } from "./display.js";
import { js, css, version } from "./dist/manifest.js";
export const displayMeta = {
  availableDisplayModes: displayModes,
  preferredDisplayMode: "inline",
};
export const uri = "ui://baselode/tool-ui-" + version + ".html";
export function widgetHtml(origin) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${origin}/${css.name}" integrity="${css.integrity}" crossorigin="anonymous">
<div id="root"></div><script src="${origin}/${js.name}" integrity="${js.integrity}" crossorigin="anonymous"></script>`;
}
export function resource(origin, requestedUri = uri) {
  return {
    contents: [
      {
        uri: requestedUri,
        mimeType: "text/html;profile=mcp-app",
        text: widgetHtml(origin),
        _meta: {
          ui: {
            domain: origin,
            csp: {
              connectDomains: [
                "https://*.oaiusercontent.com",
                "https://oaiusercontent.com",
                "https://chatgpt.com",
              ],
              resourceDomains: [origin],
            },
            prefersBorder: true,
            ...displayMeta,
          },
        },
      },
    ],
  };
}
