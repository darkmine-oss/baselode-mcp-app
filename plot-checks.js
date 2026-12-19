/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
const plots = {
  scatter: { xProp: "Au_gpt", yProp: "Cu_pct", colorBy: "lithology" },
  histogram: { prop: "Cu_pct", bins: 5 },
  box: { prop: "Au_gpt", groupBy: "lithology" },
  violin: { prop: "Cu_pct", groupBy: "lithology", showBox: true },
  ternary: { aProp: "Quartz", bProp: "Feldspar", cProp: "Mica" },
};
export async function checkPlots(client, tools) {
  const results = [];
  for (const [type, options] of Object.entries(plots)) {
    const name = "baselode_" + type + "_plot";
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.match(tool.description, /50,000 data rows, 40 columns, and 16 MiB/);
    assert.equal(tool._meta.ui.resourceUri, tools[0]._meta.ui.resourceUri);
    assert.deepEqual(tool._meta["openai/fileParams"], ["file"]);
    assert.ok(!tool.inputSchema.properties.rows);
    assert.ok(!tool.inputSchema.properties.template);
    const expected = { kind: type + "-plot", ...options };
    const demo = await client.callTool({
      name,
      arguments: { source: "demo", ...options },
    });
    assert.deepEqual(demo._meta.demo, expected);
    const file = {
      file_id: "test",
      download_url: "https://files.oaiusercontent.com/synthetic",
    };
    const upload = await client.callTool({
      name,
      arguments: { source: "attachment", ...options, file },
    });
    assert.deepEqual(upload._meta.attachment.options, expected);
    assert.doesNotMatch(
      JSON.stringify([upload.content, upload.structuredContent]),
      /oaiusercontent/,
    );
    results.push(expected);
  }
  return results;
}

export async function checkSpatial(client, tools) {
  const links = [];
  for (const [name, kind, slot, options] of [
    ["baselode_3d_scene", "3d-scene", "survey_file", { controlMode: "orbit" }],
    [
      "baselode_geophysics_raster",
      "geophysics-raster",
      "data_file",
      {
        band: 1,
        palette: "magnetic",
        stretch: { mode: "equalize" },
        hillshade: { enabled: true },
      },
    ],
  ]) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.equal(tool._meta.ui.resourceUri, tools[0]._meta.ui.resourceUri);
    const slots =
      kind === "3d-scene" ? ["file", slot, "assay_file"] : ["file", slot];
    assert.deepEqual(tool._meta["openai/fileParams"], slots);
    for (const key of slots) {
      const field = tool.inputSchema.properties[key];
      assert.deepEqual(Object.keys(field.properties).sort(), [
        "download_url",
        "file_id",
        "file_name",
        "mime_type",
      ]);
      assert.deepEqual(field.required.sort(), ["download_url", "file_id"]);
    }
    const call = (args) => client.callTool({ name, arguments: args });
    const demo = await call({ source: "demo", ...options });
    assert.deepEqual(demo._meta.demo, { kind, ...options });
    const ref = (id) => ({
      file_id: "private-" + id,
      download_url: "https://files.oaiusercontent.com/private-" + id,
      file_name: "private.csv",
      mime_type: "text/csv",
    });
    if (kind === "3d-scene") {
      assert.match(
        tool.description,
        /5,000 data rows, 40 columns, and 512,000 bytes/,
      );
      assert.match(tool.description, /50,000 blocks, 40 columns, and 16 MiB/);
      assert.match(
        tool.description,
        /50,000 data rows, 40 columns, and 16 MiB/,
      );
      assert.match(
        tool.inputSchema.properties.assayProperty.description,
        /50,000 data rows, 256 columns, and 16 MiB/,
      );
      const coloured = await call({
        source: "attachment",
        file: ref(1),
        survey_file: ref(2),
        assay_file: ref(3),
        assayProperty: "Cu_pct",
      });
      const { attachment } = coloured._meta;
      assert.deepEqual(attachment.options, { kind, assayProperty: "Cu_pct" });
      assert.equal(attachment.assay.fileId, ref(3).file_id);
      assert.equal(attachment.assay.downloadUrl, ref(3).download_url);
      assert.doesNotMatch(
        JSON.stringify([coloured.content, coloured.structuredContent]),
        /private|file_id|oaiusercontent/,
      );
      links.push(attachment);
      const block = await call({
        source: "attachment",
        file: ref(1),
        blockProperty: "Au_gpt",
      });
      assert.deepEqual(block._meta.attachment.options, {
        kind,
        blockProperty: "Au_gpt",
      });
      assert.equal(block._meta.attachment.downloadUrl, ref(1).download_url);
      assert.doesNotMatch(
        JSON.stringify([block.content, block.structuredContent]),
        /private|file_id|oaiusercontent/,
      );
    }
    if (kind === "geophysics-raster")
      assert.match(
        tool.description,
        /16 MiB per file, 16 bands, 16,000,000 total cells, and 16,384 cells per side/,
      );
    for (const paired of [false, true]) {
      const result = await call({
        source: "attachment",
        file: ref(1),
        ...options,
        ...(paired ? { [slot]: ref(2) } : {}),
      });
      const a = result._meta.attachment;
      assert.deepEqual(a.options, { kind, ...options });
      assert.equal(a.fileId, ref(1).file_id);
      assert.equal(a.downloadUrl, ref(1).download_url);
      assert.equal(a.companion?.fileId, paired ? ref(2).file_id : undefined);
      assert.equal(
        a.companion?.downloadUrl,
        paired ? ref(2).download_url : undefined,
      );
      assert.doesNotMatch(
        JSON.stringify([result.content, result.structuredContent]),
        /private|download_url|file_id|oaiusercontent/,
      );
      assert.doesNotMatch(JSON.stringify(result), /private\.csv/);
      if (paired) links.push(a);
    }
  }
  return links;
}
