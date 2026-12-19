/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { checkSpatial, checkPlots } from "./plot-checks.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const endpoint = new URL(process.argv[2] || "http://127.0.0.1:8787/mcp");
const client = new Client({ name: "baselode-probe", version: "1.0.0" });
let count = 0;
const send = async (url, options) => {
  const res = await fetch(url, options);
  console.log(
    ++count,
    options.method,
    typeof options.body === "string" ? JSON.parse(options.body).method : "",
    res.status,
  );
  return res;
};
try {
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, { fetch: send }),
  );
  const info = client.getServerVersion();
  assert.equal(info.websiteUrl, "https://darkmine.ai");
  assert.equal(info.icons[0].src, endpoint.origin + "/baselode.png");
  const logo = await fetch(info.icons[0].src);
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get("content-type"), "image/png");
  assert.deepEqual(
    Buffer.from(await logo.arrayBuffer()),
    readFileSync(new URL("./assets/baselode.png", import.meta.url)),
  );
  console.log("Verified the Baselode logo and website", info.websiteUrl);
  const { tools } = await client.listTools();
  const [tool] = tools;
  assert.equal(tools.length, 8);
  for (const t of tools) {
    assert.equal(t._meta.ui.resourceUri, tool._meta.ui.resourceUri);
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    assert.equal(t.annotations.destructiveHint, false, t.name);
    assert.equal(t.annotations.openWorldHint, false, t.name);
    for (const name of t._meta["openai/fileParams"]) {
      const field = t.inputSchema.properties[name];
      assert.deepEqual([...field.required].sort(), ["download_url", "file_id"]);
      for (const key of ["download_url", "file_id", "file_name", "mime_type"])
        assert.equal(field.properties[key].type, "string", t.name + "." + name);
    }
  }
  assert.equal(tool.name, "show_strip_log");
  assert.deepEqual(tool._meta["openai/fileParams"], ["file"]);
  const result = await client.callTool({
    name: tool.name,
    arguments: { source: "demo", hole: "DDH001" },
  });
  assert.equal(result._meta.demo.hole, "DDH001");
  const [widget] = (
    await client.readResource({ uri: tool._meta.ui.resourceUri })
  ).contents;
  assert.equal(widget.mimeType, "text/html;profile=mcp-app");
  const { resources } = await client.listResources();
  const advertised = resources.find((r) => r.uri === tool._meta.ui.resourceUri);
  for (const entry of [advertised, widget]) {
    assert.deepEqual(entry._meta.ui.availableDisplayModes, [
      "inline",
      "fullscreen",
    ]);
    assert.equal(entry._meta.ui.preferredDisplayMode, "inline");
  }
  assert.equal(widget._meta.ui.domain, endpoint.origin);
  assert.deepEqual(widget._meta.ui.csp.resourceDomains, [endpoint.origin]);
  const assets = [
    ...widget.text.matchAll(
      /(?:src|href)="([^"]+)" integrity="sha384-([^"]+)"/g,
    ),
  ];
  assert.equal(assets.length, 2);
  for (const [, url, digest] of assets) {
    assert.equal(new URL(url).origin, endpoint.origin);
    const asset = await fetch(url);
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get("access-control-allow-origin"), "*");
    const bytes = await asset.arrayBuffer();
    assert.equal(
      createHash("sha384").update(new Uint8Array(bytes)).digest("base64"),
      digest,
    );
    console.log(
      "Static asset verified",
      new URL(url).pathname,
      bytes.byteLength,
      "bytes",
    );
  }
  console.log(
    "Widget verified:",
    Buffer.byteLength(widget.text),
    "bytes. Requests through first read:",
    count,
  );
  const attachment = await client.callTool({
    name: tool.name,
    arguments: {
      source: "attachment",
      hole: "TEST042",
      file: {
        file_id: "test",
        download_url: "https://files.oaiusercontent.com/synthetic",
      },
    },
  });
  assert.equal(attachment._meta.attachment.fileId, "test");
  assert.equal(
    attachment._meta.attachment.downloadUrl,
    "https://files.oaiusercontent.com/synthetic",
  );
  assert.ok(
    !JSON.stringify([
      attachment.content,
      attachment.structuredContent,
    ]).includes("oaiusercontent"),
  );
  console.log("Synthetic attachment reference verified.");
  await checkPlots(client, tools);
  await checkSpatial(client, tools);
  console.log(
    "Five analytics tools, 3D and geophysics verified for demos and attachment references.",
  );
} finally {
  await client.close();
}
