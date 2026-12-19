/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { checkSpatial, checkPlots } from "./plot-checks.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import productionWorker, { result } from "./server.js";
import worker from "./bench-worker.js";
import { followTheme } from "./theme.js";
import { blockContext, updateContext } from "./model-context.js";
import {
  stripLog,
  plotProps,
  sceneProps,
  rasterProps,
} from "./adapter.generated.js";
import { decode, readAttachment, downloadInputs } from "./attachment.js";
const csv = readFileSync("demo.csv", "utf8");
const tracks = ["lithology", "Au_gpt", "Cu_pct"];
test("Only the requested hole reaches the widget", async () => {
  const r = await result({ source: "demo", hole: "DDH002", tracks });
  const props = stripLog(csv, r._meta.demo);
  assert.equal(props.hole.id, "DDH002");
  assert.doesNotMatch(JSON.stringify(r), /DDH001|Basalt/);
  assert.match(JSON.stringify(props), /Dolerite/);
  assert.doesNotMatch(JSON.stringify(props), /DDH001|Basalt/);
});
test("Widget rejects untrusted, oversized, expired and inaccessible files", async () => {
  for (const url of [
    "https://127.0.0.1",
    "https://evil-oaiusercontent.com",
    "https://files.oaiusercontent.com:444/a",
    "http://files.oaiusercontent.com/",
  ]) {
    let called = false;
    await assert.rejects(
      readAttachment(
        "file-id",
        { getFileDownloadUrl: async () => ({ downloadUrl: url }) },
        async () => {
          called = true;
        },
      ),
      /unsupported download host/,
    );
    assert.equal(called, false);
  }
  const host = {
    getFileDownloadUrl: async () => ({
      downloadUrl: "https://files.oaiusercontent.com/x",
    }),
  };
  for (const response of [
    new Response("", { status: 403 }),
    new Response("x".repeat(512001)),
  ]) {
    await assert.rejects(
      readAttachment("x", host, async () => response),
      /HTTP 403|512,000 bytes/,
    );
  }
  await assert.rejects(readAttachment("x", undefined), /unavailable/);
  assert.ok((await result({ source: "attachment" })).isError);
  assert.ok(
    (await result({ source: "demo", file: { file_id: "file-id" } })).isError,
  );
});
test("Widget reads a non-demo attachment directly through host file access", async () => {
  const other =
    "hole_id,from_m,to_m,lithology,Au_gpt,Cu_pct\nTEST042,0,40,Basalt,,\nTEST042,18,20,,2.15,0.21";
  const host = {
    getFileDownloadUrl: async ({ fileId }) => {
      assert.equal(fileId, "abc");
      return { downloadUrl: "https://files.oaiusercontent.com/sample" };
    },
  };
  const input = await readAttachment("abc", host, async (url, config) => {
    assert.equal(config.credentials, "omit");
    assert.equal(config.redirect, "error");
    return new Response(other);
  });
  const props = stripLog(input, { hole: "TEST042", tracks });
  assert.equal(props.hole.id, "TEST042");
});
test("HTTP MCP handshake, resource, demo, simulated attachment and follow-up", async (t) => {
  const client = new Client({ name: "test", version: "1" });
  t.after(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://localhost/mcp"), {
      fetch: (url, options) => worker.fetch(new Request(url, options)),
    }),
  );
  const [tool] = (await client.listTools()).tools;
  assert.match(
    tool.description,
    /5,000 data rows, 40 columns, and 512,000 bytes/,
  );
  assert.deepEqual(tool._meta["openai/fileParams"], ["file"]);
  assert.deepEqual(tool.inputSchema.properties.file.required.sort(), [
    "download_url",
    "file_id",
  ]);
  const [resource] = (
    await client.readResource({ uri: tool._meta.ui.resourceUri })
  ).contents;
  assert.match(resource.mimeType, /mcp-app/);
  const { resources } = await client.listResources();
  const advertised = resources.find((r) => r.uri === tool._meta.ui.resourceUri);
  for (const entry of [advertised, resource]) {
    assert.deepEqual(entry._meta.ui.availableDisplayModes, [
      "inline",
      "fullscreen",
    ]);
    assert.equal(entry._meta.ui.preferredDisplayMode, "inline");
  }
  assert.equal(tool._meta["openai/outputTemplate"], tool._meta.ui.resourceUri);
  for (const version of [
    "strip-log-a0ba18aa43371595",
    "strip-log-524253a6a77ab90d",
    "strip-log-3cf9d5193be1a38b",
    "tool-ui-071ad9e1fad3a427",
    "tool-ui-21f2f502f5a79ca8",
    "tool-ui-2bffba6afa8cd99c",
    "tool-ui-20575bee187d07b2",
    "tool-ui-c13c7acaeb6c5161",
    "tool-ui-71c56bdfc07b705d",
    "tool-ui-3db449df5c9c8049",
    "tool-ui-7640ac2e3f87d4d3",
    "tool-ui-ba50a7a779529ce1",
  ]) {
    const uri = `ui://baselode/${version}.html`;
    const [cached] = (await client.readResource({ uri })).contents;
    assert.equal(cached.uri, uri);
    assert.equal(cached._meta.ui.domain, "https://localhost");
    assert.equal(cached.text, resource.text);
  }
  assert.equal(
    resource.text.replaceAll("https://localhost", ""),
    readFileSync("dist/assets/index.html", "utf8"),
  );
  assert.deepEqual(resource._meta.ui.csp.resourceDomains, [
    "https://localhost",
  ]);
  assert.ok(resource.text.length < 2048);
  const call = (args) => client.callTool({ name: tool.name, arguments: args });
  assert.equal(
    (await call({ source: "demo", hole: "DDH001" })).structuredContent.hole,
    "DDH001",
  );
  const args = {
    source: "attachment",
    file: {
      download_url: "https://files.oaiusercontent.com/test",
      file_id: "file-id",
    },
    hole: "DDH001",
    tracks,
  };
  const first = await call(args),
    second = await call({ ...args, range: [10, 30] });
  assert.equal(first._meta.attachment.fileId, "file-id");
  assert.equal(
    first._meta.attachment.options.hole,
    second._meta.attachment.options.hole,
  );

  assert.deepEqual(
    second.structuredContent.tracks,
    first.structuredContent.tracks,
  );

  assert.deepEqual(second.structuredContent.range, [10, 30]);
  assert.doesNotMatch(
    JSON.stringify([second.content, second.structuredContent]),
    /oaiusercontent|Basalt/,
  );
  assert.doesNotMatch(JSON.stringify(second.structuredContent), /file-id/);
  assert.deepEqual(tool._meta.securitySchemes, [{ type: "noauth" }]);
});

test("Domain verification only serves the configured single token on the challenge path", async () => {
  const url = "https://worker.example/.well-known/openai-apps-challenge";
  const get = (value, method = "GET", target = url) =>
    productionWorker.fetch(new Request(target, { method }), {
      OPENAI_APPS_CHALLENGE: value,
    });
  for (const invalid of [undefined, "", "two tokens", "trailing\n"])
    assert.equal((await get(invalid)).status, 404);
  const token = "synthetic-verification-token";
  const response = await get(token);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /^text\/plain/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(await response.text(), token);
  assert.equal(await (await get(token, "HEAD")).text(), "");
  assert.equal((await get(token, "POST")).status, 405);
  assert.equal((await get(token, "GET", url + "/other")).status, 404);
});

test("Worker enforces stateless POST, rejects oversized bodies and never serves an unknown resource", async () => {
  const url = "https://worker.example/mcp";
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  const post = (body) =>
    worker.fetch(
      new Request(url, { headers, method: "POST", body: JSON.stringify(body) }),
    );
  const get = await worker.fetch(new Request(url));
  assert.equal(get.status, 405);
  const huge = await post({ padding: "x".repeat(66000) });
  assert.equal(huge.status, 413);
  const bad = await post({
    jsonrpc: "2.0",
    id: 2,
    method: "resources/read",
    params: { uri: "ui://unknown/bad.html" },
  });
  assert.ok((await bad.json()).error);
  const descriptors = await post({
    jsonrpc: "2.0",
    id: "list",
    method: "tools/list",
    params: {},
  });
  assert.equal(descriptors.headers.get("mcp-session-id"), null);
  const [tool] = (await descriptors.json()).result.tools;
  const res = await post({
    jsonrpc: "2.0",
    id: 'read-"widget"',
    method: "resources/read",
    params: { uri: tool._meta.ui.resourceUri },
  });
  const msg = await res.json();
  assert.equal(msg.id, 'read-"widget"');
  assert.ok(JSON.stringify(msg).length < 2048);
  assert.equal(
    msg.result.contents[0]._meta.ui.domain,
    "https://worker.example",
  );
  assert.deepEqual(msg.result.contents[0]._meta.ui.csp.resourceDomains, [
    "https://worker.example",
  ]);
});

test("Automatic loading preserves selected tracks and rejects invalid input", async () => {
  const props = stripLog(
    await readAttachment(
      "id",
      null,
      async () => new Response(csv),
      "https://files.oaiusercontent.com/file",
    ),
    { hole: "DDH001", tracks, range: [10, 30] },
  );
  assert.deepEqual(props.defaultDepthRange, [10, 30]);
  assert.equal(props.tracks.length, 3);
  for (const content of [new Uint8Array([255]), "", "x".repeat(512001)]) {
    await assert.rejects(
      readAttachment(
        "id",
        null,
        async () => new Response(content),
        "https://files.oaiusercontent.com/file",
      ),
      /UTF-8|empty|512,000/,
    );
  }
});
test("Attachment errors identify the failing stage without exposing links", async () => {
  const url = "https://chatgpt.com/backend-api/estuary/content?sig=private";
  const host = { getFileDownloadUrl: async () => url };
  assert.equal(
    await readAttachment("id", host, async () => new Response(csv)),
    csv,
  );
  await assert.rejects(
    readAttachment("id", host, async () => {
      throw Error(url);
    }),
    (e) => e.message.includes("sandbox") && !e.message.includes("private"),
  );
  await assert.rejects(
    readAttachment("id", {
      getFileDownloadUrl: async () => {
        throw Error(url);
      },
    }),
    (e) =>
      e.message.includes("fresh attachment link") &&
      !e.message.includes("private"),
  );
  await assert.rejects(
    readAttachment("id", host, async () => new Response("no", { status: 403 })),
    /HTTP 403/,
  );
  await assert.rejects(
    readAttachment(
      "id",
      host,
      async () =>
        new Response("no", { headers: { "Content-Type": "text/html" } }),
    ),
    /web page/,
  );
  const r = await result({
    source: "attachment",
    file: { file_id: "id", download_url: url },
  });
  assert.equal(r.structuredContent.status, "awaiting_widget");
  assert.equal(r._meta.attachment.downloadUrl, url);
  assert.ok(
    !JSON.stringify([r.content, r.structuredContent]).includes("private"),
  );
});

test("Supplied link works even when the host cannot issue a new one", async () => {
  const url = "https://files.oaiusercontent.com/sample?sig=private";
  let calls = 0;
  const host = {
    getFileDownloadUrl: async () => {
      calls++;
      throw Error("denied");
    },
  };
  const fetcher = async (u, options) => {
    assert.equal(u.href, url);
    assert.equal(options.credentials, "omit");
    return new Response("csv");
  };
  assert.equal(await readAttachment("id", host, fetcher, url), "csv");
  await assert.rejects(
    readAttachment("id", host, fetcher, "https://example.org/file"),
    /unsupported/,
  );
  assert.equal(calls, 0);
});

test("Expired supplied link is refreshed once", async () => {
  const base = "https://files.oaiusercontent.com/";
  const seen = [];
  const host = {
    getFileDownloadUrl: async () => ({ downloadUrl: base + "fresh" }),
  };
  const fetcher = async (u) => {
    seen.push(u.pathname);
    return u.pathname === "/fresh"
      ? new Response("csv")
      : new Response("", { status: 403 });
  };
  assert.equal(await readAttachment("id", host, fetcher, base + "old"), "csv");
  assert.deepEqual(seen, ["/old", "/fresh"]);
});

test("All five analytics tools accept 50,000 rows and keep only the requested columns", async (t) => {
  const client = new Client({ name: "plot-test", version: "1" });
  t.after(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://localhost/mcp"), {
      fetch: (url, options) => worker.fetch(new Request(url, options)),
    }),
  );
  const plots = await checkPlots(client, (await client.listTools()).tools);
  const [header, first] = readFileSync("plots.csv", "utf8").split(/\r?\n/);
  const sample =
    header + "\n" + (first + "\n").repeat(49999) + '"Ore, West",2,3,10,20,70';
  const last = {
    lithology: "Ore, West",
    Au_gpt: 2,
    Cu_pct: 3,
    Quartz: 10,
    Feldspar: 20,
    Mica: 70,
  };
  assert.ok(sample.length > 512000);
  for (const options of plots) {
    const [file] = await downloadInputs(
      { options, fileId: testFile.file_id, downloadUrl: testFile.download_url },
      undefined,
      async () => new Response(sample),
    );
    const props = plotProps(decode(file), options);
    assert.equal(props.rows.length, 50000);
    assert.deepEqual(
      props.rows.at(-1),
      Object.fromEntries(
        Object.entries(last).filter(([name]) =>
          Object.values(options).includes(name),
        ),
      ),
    );
    assert.throws(() => plotProps("bad\n123", options), /Choose columns/);
  }
  const missing = await client.callTool({
    name: "baselode_scatter_plot",
    arguments: { source: "demo", xProp: "Au_gpt" },
  });
  assert.ok(missing.isError);
});
test("Host theme overrides system appearance and follows live changes", () => {
  const events = {},
    seen = [];
  const listen = (name, fn) => (events[name] = fn);
  const sync = followTheme(
    { getHostContext: () => ({ theme: "light" }), addEventListener: listen },
    {
      matchMedia: () => ({ matches: true, addEventListener: listen }),
      addEventListener: listen,
    },
    (t) => seen.push(t),
  );
  sync();
  events.change();
  events.hostcontextchanged({ theme: "dark" });
  events.hostcontextchanged({ locale: "en" });
  events["openai:set_globals"]({ detail: { globals: { theme: "light" } } });
  assert.deepEqual(seen, [
    "baselode-dark",
    "baselode",
    "baselode",
    "baselode-dark",
    "baselode-dark",
    "baselode",
  ]);
});

test("Histogram accepts a single numeric CSV column", () => {
  const props = plotProps("Au_gpt\n0\n1.2\n", {
    kind: "histogram-plot",
    prop: "Au_gpt",
  });
  assert.deepEqual(props.rows, [{ Au_gpt: 0 }, { Au_gpt: 1.2 }]);
});

const bytes = (text) => new TextEncoder().encode(text);
const traces = readFileSync("traces.csv");
const collars = readFileSync("collars.csv");
const surveys = readFileSync("surveys.csv");
test("3D adapter forwards requested hole IDs and control mode", () => {
  for (const files of [[traces], [collars, surveys]]) {
    const scene = sceneProps(files, { holes: ["DDH001"], controlMode: "fly" });
    assert.equal(scene.controlMode, "fly");
    assert.deepEqual(
      scene.drillholes.holes.map((h) => h.id),
      ["DDH001"],
    );
  }
  assert.throws(() => sceneProps([traces], { holes: ["absent"] }), /IDs/);
  assert.throws(() => sceneProps([bytes(csv)]), /easting/);
  assert.throws(
    () =>
      sceneProps([
        collars,
        bytes("hole_id,depth,azimuth,dip\nNOHOLE,50,90,-60"),
      ]),
    /survey/,
  );
});
test("Incomplete survey rows and holes without a trace do not hide valid holes", () => {
  const header = "hole_id,depth,azimuth,dip\n";
  const gaps = "DDH001,70,   ,-50\nDDH002,364,,\nDDH003,0,0,-90\n";
  const mixed = bytes(header + gaps + "DDH001,0,0,-90\nDDH001,100,0,-90\n");
  const scene = sceneProps([collars, mixed]);
  assert.deepEqual(
    scene.drillholes.holes.map((h) => h.id),
    ["DDH001"],
  );
  assert.deepEqual(
    scene.drillholes.holes[0].points.map((p) => p.md),
    [0, 100],
  );
  assert.match(scene.subtitle, /2 incomplete survey rows/);
  assert.match(scene.subtitle, /2 holes omitted/);
  assert.throws(
    () => sceneProps([collars, mixed], { holes: ["DDH002"] }),
    /usable trace/,
  );
  assert.throws(
    () => sceneProps([collars, bytes(header + "DDH002,364,,")]),
    /depth, azimuth, and dip/,
  );
  assert.throws(
    () =>
      sceneProps([
        collars,
        bytes(header + "DDH001,0,380,-60\nDDH001,25,15,-60"),
      ]),
    /Azimuth/,
  );
});

test("Signed CSV numbers reach the survey and assay inputs without coercing blanks or booleans", () => {
  const header = "hole_id,depth,azimuth,dip\n";
  const stations = bytes(
    header +
      "DDH001,0,0,-90\nDDH001,+10,+45,-65\nDDH001,20,false,-60\nDDH001,50,0,-90",
  );
  const assay = bytes("hole_id,from,to,Cu\nDDH001,+2,+15,+1.5");
  const scene = sceneProps([collars, stations, assay], { assayProperty: "Cu" });
  assert.deepEqual(
    scene.drillholes.holes[0].points.map((p) => p.md),
    [0, 10, 50],
  );
  assert.match(scene.subtitle, /1 incomplete survey row/);
  assert.deepEqual(scene.drillholes.options.assayIntervalsByHole.DDH001, [
    { from: 2, to: 15, value: 1.5 },
  ]);
  assert.throws(
    () =>
      sceneProps([traces, bytes("hole_id,from,to,Cu\nDDH001,0,5,true")], {
        assayProperty: "Cu",
      }),
    /numeric grades/,
  );
});

test("Both 3D input paths forward selected assay intervals and keep native scale defaults", () => {
  for (const files of [[traces], [collars, surveys]]) {
    const scene = sceneProps([...files, bytes(csv)], {
      assayProperty: "Cu_pct",
      holes: ["DDH001"],
    });
    assert.deepEqual(scene.drillholes.options, {
      selectedAssayVariable: "Cu_pct",
      assayIntervalsByHole: {
        DDH001: [
          { from: 10, to: 14, value: 0.02 },
          { from: 14, to: 17, value: 0.12 },
          { from: 17, to: 20, value: 0.08 },
          { from: 22, to: 25, value: 0.01 },
        ],
      },
    });
  }
  const colour = (text) =>
    sceneProps([traces, bytes(text)], { assayProperty: "Cu_PPM" }).drillholes
      .options;
  const header = "hole_id,from,to,Cu_PPM\n";
  assert.deepEqual(
    colour(
      header + "ddh001,190,210,0\nDDH001,201,210,99\nDDH002,1,2,\nOTHER,1,2,10",
    ).assayIntervalsByHole,
    { DDH001: [{ from: 190, to: 200, value: 0 }] },
  );
  assert.throws(
    () => colour("hole_id,from,to,Other\nDDH001,1,2,3"),
    /grade header/,
  );
  assert.throws(() => colour(header + "OTHER,1,2,10"), /No numeric assays/);
  assert.throws(() => colour(header + "DDH001,,2,10"), /valid from/);
});

test("Filtering by hole cannot hide an ambiguous case-insensitive assay match", () => {
  const tracesWithAliases = bytes(
    "hole_id,x,y,z,md\n" +
      "A,0,0,0,0\nA,0,0,-50,50\na,10,0,0,0\na,10,0,-50,50\n" +
      "B,20,0,0,0\nB,20,0,-50,50",
  );
  const assays = bytes("hole_id,from,to,Cu\na,0,50,99\nb,0,50,2");
  const colour = (holes) =>
    sceneProps([tracesWithAliases, assays], { assayProperty: "Cu", holes });
  for (const ids of [undefined, ["A"], ["a"]])
    assert.throws(() => colour(ids), /distinct hole IDs/);
  assert.deepEqual(colour(["B"]).drillholes.options.assayIntervalsByHole, {
    B: [{ from: 0, to: 50, value: 2 }],
  });
});

test("The larger CSV limits apply to 3D surveys and wide assay files only", async () => {
  const header = "hole_id,depth,azimuth,dip\n";
  const stations =
    header +
    Array.from({ length: 5001 }, (_, i) => "DDH001," + i + ",0,-90").join("\n");
  const wide = (count) =>
    "hole_id,from,to,Au" +
    Array.from({ length: count }, (_, i) => ",m" + i).join("") +
    "\nDDH001,0,2,1" +
    ",5".repeat(count);
  const options = { kind: "3d-scene", assayProperty: "Au" };
  const scene = sceneProps(
    [collars, bytes(stations), bytes(wide(252))],
    options,
  );
  assert.equal(scene.drillholes.holes[0].points.length, 5001);
  assert.deepEqual(scene.drillholes.options.assayIntervalsByHole.DDH001, [
    { from: 0, to: 2, value: 1 },
  ]);
  assert.throws(
    () => sceneProps([traces, bytes(wide(253))], options),
    /256 columns/,
  );
  const link = (id) => ({
    fileId: id,
    downloadUrl: "https://files.oaiusercontent.com/" + id,
  });
  const input = {
    ...link("collars"),
    companion: link("survey"),
    assay: link("assay"),
    options,
  };
  const large = new Uint8Array(512001);
  const sizes = await downloadInputs(
    input,
    undefined,
    async (url) => new Response(url.pathname === "/collars" ? collars : large),
  );
  assert.deepEqual(
    sizes.map((b) => b.length),
    [collars.length, large.length, large.length],
  );
  await assert.rejects(
    downloadInputs(input, undefined, async () => new Response(large)),
    /512,000 bytes/,
  );
});

test("Raster adapter passes the requested band, units and palette and limits uploads", async () => {
  const data = [[[1]], [[2]]];
  const metadata = { units: ["m", "nT"] };
  const props = await rasterProps([bytes(JSON.stringify({ data, metadata }))], {
    band: 2,
    palette: "magnetic",
  });
  assert.equal(props.band, 2);
  assert.equal(props.units, "nT");
  assert.equal(props.palette, "magnetic");
  await assert.rejects(rasterProps([bytes("x,y,value\n1,2,3")]), /grid CSV/);
  await assert.rejects(
    rasterProps([bytes("1,".repeat(16384) + "1")]),
    /16,384/,
  );
});
test("Spatial MCP calls hand private file references to the widget and support demos", async (t) => {
  const client = new Client({ name: "spatial-check", version: "1" });
  t.after(() => client.close());
  const original = globalThis.fetch;
  globalThis.fetch = () => {
    throw Error("Unexpected server download");
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://localhost/mcp"), {
      fetch: (url, options) => worker.fetch(new Request(url, options)),
    }),
  );
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 8);
  for (const ref of await checkSpatial(client, tools)) {
    const inputs = await downloadInputs(
      ref,
      undefined,
      async (url, settings) => {
        assert.equal(settings.credentials, "omit");
        assert.equal(settings.cache, "no-store");
        assert.equal(settings.redirect, "error");
        assert.equal(settings.referrerPolicy, "no-referrer");
        return new Response(url.pathname);
      },
    );
    assert.deepEqual(
      inputs.map((data) => new TextDecoder().decode(data)),
      ref.assay
        ? ["/private-1", "/private-2", "/private-3"]
        : ["/private-1", "/private-2"],
    );
  }
  const missing = await client.callTool({
    name: "baselode_3d_scene",
    arguments: {
      source: "attachment",
      survey_file: { file_id: "s", download_url: "private" },
    },
  });
  assert.ok(missing.isError);
  assert.doesNotMatch(JSON.stringify(missing), /private/);
  const call = (args) =>
    client.callTool({
      name: "baselode_3d_scene",
      arguments: { source: "attachment", file: testFile, ...args },
    });
  for (const args of [
    { assay_file: testFile },
    { assay_file: testFile, assayProperty: "  " },
    { assayProperty: "Cu_pct" },
    { assay_file: testFile, assayProperty: "Cu_pct", blockProperty: "Cu_pct" },
  ]) {
    const r = await call(args);
    assert.ok(r.isError);
    assert.equal(r._meta, undefined);
  }
  const exact = await call({ assay_file: testFile, assayProperty: " Au" });
  const grades = bytes("hole_id,from,to,Au, Au\nDDH001,0,1,1,99");
  const selected = sceneProps([traces, grades], exact._meta.attachment.options);
  assert.equal(
    selected.drillholes.options.assayIntervalsByHole.DDH001[0].value,
    99,
  );
  const uploaded = await call({
    assay_file: {
      ...testFile,
      file_id: "assay",
      download_url: "https://files.oaiusercontent.com/assay",
    },
    assayProperty: "Cu_pct",
  });
  const ref = uploaded._meta.attachment;
  const files = await downloadInputs(
    ref,
    undefined,
    async (url) => new Response(url.pathname === "/assay" ? csv : traces),
  );
  assert.equal(
    sceneProps(files, ref.options).drillholes.options.selectedAssayVariable,
    "Cu_pct",
  );
});
test("Block adapter requires one CSV and the exact colour property", () => {
  const sample = readFileSync("blocks.csv");
  const opts = { blockProperty: "Au_gpt" };
  const { blocks } = sceneProps([sample], opts);
  assert.equal(blocks.selectedProperty, "Au_gpt");
  assert.throws(
    () => sceneProps([sample], { blockProperty: "bad" }),
    /property/,
  );
  assert.throws(() => sceneProps([traces], opts), /sizes/);
  assert.throws(() => sceneProps([sample, surveys], opts), /single block/);
});

const blockOptions = { kind: "3d-scene", blockProperty: "Au_gpt" };
const testFile = {
  file_id: "block-ref",
  download_url: "https://files.oaiusercontent.com/blocks",
};
test("Block follow-ups replace or clear one selected row without sharing the attachment", async () => {
  const { blocks } = sceneProps([readFileSync("blocks.csv")], blockOptions);
  const [a, b] = blocks.data;
  const messages = [];
  const app = {
    getHostCapabilities: () => ({
      updateModelContext: { structuredContent: {} },
    }),
    updateModelContext: (data) => messages.push(data),
  };
  for (const row of [null, a, b, null])
    await updateContext(app, blockContext(blocks.selectedProperty, row));

  assert.deepEqual(
    messages,
    [null, a, b, null].map((selectedBlock) => ({
      structuredContent: { blockProperty: "Au_gpt", selectedBlock },
    })),
  );
});
test("Text-only hosts receive the same selection with oversized cells omitted", async () => {
  const row = { x: 0, Au_gpt: 0, Cu_pct: null, Domain: "West", active: false };
  const selection = blockContext("Au_gpt", {
    notes: "x".repeat(16384),
    ...row,
  });
  let message;
  await updateContext(
    {
      getHostCapabilities: () => ({ updateModelContext: { text: {} } }),
      updateModelContext: (data) => {
        message = data;
      },
    },
    selection,
  );
  assert.deepEqual(JSON.parse(message.content[0].text), {
    blockProperty: "Au_gpt",
    selectedBlock: row,
    omittedAttributes: 1,
  });
});
test("Block uploads preserve all 50,000 rows and reject row 50,001 instead of truncating", async () => {
  const response = await result({
    source: "attachment",
    file: testFile,
    ...blockOptions,
  });
  assert.match(
    response.content[0].text,
    /block’s coordinates, dimensions, and attributes with ChatGPT/,
  );
  const ref = response._meta.attachment;
  assert.deepEqual(ref.options, blockOptions);
  const header = "x,y,z,dx,dy,dz,Au_gpt,Domain";
  const row = (i) =>
    [
      500000 + (i % 50) * 10,
      7000000 + (Math.floor(i / 50) % 50) * 10,
      Math.floor(i / 2500) * 5,
      10,
      10,
      5,
      i,
      '"Ore, West"',
    ].join(",");
  const csv = [
    header,
    "",
    ...Array.from({ length: 50000 }, (_, i) => row(i)),
  ].join("\r\n");
  assert.ok(csv.length > 512000);
  const files = await downloadInputs(
    ref,
    undefined,
    async () => new Response(csv),
  );
  const { blocks } = sceneProps(files, ref.options);
  assert.equal(blocks.data.length, 50000);
  assert.ok(
    blocks.data.every(
      (block, i) => block.Au_gpt === i && block.Domain === "Ore, West",
    ),
  );
  assert.throws(
    () => sceneProps([bytes(csv + "\r\n" + row(50000))], ref.options),
    /50,000 data rows/,
  );
});

test("Block and plot downloads enforce 16 MiB on refreshed links and streams", async () => {
  const ref = {
    fileId: testFile.file_id,
    downloadUrl: testFile.download_url,
  };
  const chunk = new Uint8Array(1024 * 1024);
  function streamed(extra) {
    return new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < 16; i++) controller.enqueue(chunk);
          if (extra) controller.enqueue(new Uint8Array(1));
          controller.close();
        },
      }),
    );
  }
  const fresh = {
    getFileDownloadUrl: async () => testFile.download_url + "?new=1",
  };
  for (const options of [
    blockOptions,
    { kind: "histogram-plot", prop: "CU" },
  ]) {
    const input = { ...ref, options };
    const [file] = await downloadInputs(input, fresh, async (url) =>
      url.search ? streamed(false) : new Response(null, { status: 403 }),
    );
    assert.equal(file.length, 16 * 1024 * 1024);
    await assert.rejects(
      downloadInputs(input, undefined, async () => streamed(true)),
      /exceeds 16 MiB/,
    );
  }
  for (const options of [{}, { kind: "3d-scene" }, { kind: "strip-log" }]) {
    await assert.rejects(
      downloadInputs(
        { ...ref, options },
        undefined,
        async () => new Response(chunk),
      ),
      /512,000 bytes/,
    );
  }
});
test("Drillholes retain their row limit and the column limit covers the entire CSV", async () => {
  const traces = bytes("hole_id,x,y,z\n" + "BH1,50,50,50\n".repeat(5001));
  assert.throws(() => sceneProps([traces]), /5,000 data rows/);
  assert.throws(
    () => stripLog("hole_id,from_m,to_m,CU\n" + "DDH001,0,1,2\n".repeat(5001)),
    /5,000 data rows/,
  );
  const histogram = { kind: "histogram-plot", prop: "Au_gpt" };
  assert.throws(
    () => plotProps("Au_gpt\n" + "0.2\n".repeat(50001), histogram),
    /50,000 data rows/,
  );
  const model = (extra) =>
    bytes(
      "x,y,z,dx,dy,dz,Au_gpt" +
        Array.from({ length: extra }, (_, i) => ",extra" + i).join("") +
        "\n1,2,3,5,5,5,0.32" +
        ",1".repeat(extra),
    );
  assert.equal(sceneProps([model(33)], blockOptions).blocks.data.length, 1);
  assert.throws(() => sceneProps([model(34)], blockOptions), /40 columns/);
  assert.deepEqual(plotProps(decode(model(33)), histogram).rows, [
    { Au_gpt: 0.32 },
  ]);
  assert.throws(() => plotProps(decode(model(34)), histogram), /40 columns/);
  for (const invalid of [{ survey_file: testFile }, { holes: ["BH1"] }]) {
    const r = await result({
      source: "attachment",
      file: testFile,
      ...blockOptions,
      ...invalid,
    });
    assert.ok(r.isError);
    assert.equal(r._meta, undefined);
  }
});
