/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./server.js";

function counter(limit = Infinity) {
  const keys = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      return { success: keys.filter((item) => item === key).length <= limit };
    },
  };
}
function post(body, ip = "192.0.2.1") {
  return new Request("https://worker.example/mcp", {
    method: "POST",
    headers: {
      "CF-Connecting-IP": ip,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const call = (subject) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: {
    _meta: { "openai/subject": subject },
    name: "show_strip_log",
    arguments: { source: "demo" },
  },
});

test("The network limit rejects excess requests before reading the body", async () => {
  const env = { MCP_REQUESTS: counter(1), MCP_TOOL_CALLS: counter() };
  assert.equal((await worker.fetch(post(call("one")), env)).status, 200);
  const request = post(call("another"));
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(request.bodyUsed, false);
  assert.equal(env.MCP_TOOL_CALLS.keys.length, 1);
  assert.equal(
    (await worker.fetch(post(call("another"), "192.0.2.2"), env)).status,
    200,
  );
});

test("A tool limit follows the subject across IPs and leaves discovery available", async () => {
  const env = { MCP_REQUESTS: counter(), MCP_TOOL_CALLS: counter(1) };
  const send = (body, ip) => worker.fetch(post(body, ip), env);
  assert.equal((await send(call("example-subject"))).status, 200);
  const repeated = await send(call("example-subject"), "192.0.2.2");
  assert.equal(repeated.status, 429);
  assert.equal(repeated.headers.get("retry-after"), "60");
  assert.doesNotMatch(await repeated.text(), /example-subject|192\.0\.2/);
  assert.equal((await send(call("second-subject"))).status, 200);
  assert.equal(
    (await send({ jsonrpc: "2.0", id: 2, method: "tools/list" })).status,
    200,
  );
  assert.equal(env.MCP_TOOL_CALLS.keys.length, 3);
  assert.doesNotMatch(
    [...env.MCP_REQUESTS.keys, ...env.MCP_TOOL_CALLS.keys].join(),
    /subject|192\.0\.2/,
  );
});

test("Missing and invalid subjects share an IP fallback, regardless of client headers", async () => {
  const env = { MCP_REQUESTS: counter(), MCP_TOOL_CALLS: counter(1) };
  assert.equal((await worker.fetch(post(call()), env)).status, 200);
  for (const subject of ["  ", 123, "a".repeat(257)]) {
    const request = post(call(subject));
    request.headers.set("X-Forwarded-For", "192.0.2.9");
    assert.equal((await worker.fetch(request, env)).status, 429);
  }
  assert.equal(
    (await worker.fetch(post(call(), "192.0.2.2"), env)).status,
    200,
  );
});

test("Batches and malformed JSON never dispatch tools, and limiter errors fail closed", async () => {
  const env = { MCP_REQUESTS: counter(), MCP_TOOL_CALLS: counter() };
  for (const bad of ["{", [call("one"), call("two")]])
    assert.equal((await worker.fetch(post(bad), env)).status, 400);
  assert.equal(env.MCP_TOOL_CALLS.keys.length, 0);
  assert.equal((await worker.fetch(post(call()), {})).status, 503);
  env.MCP_TOOL_CALLS.limit = async () => {
    throw Error("private failure");
  };
  const response = await worker.fetch(post(call("private-id")), env);
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /private/);
});
