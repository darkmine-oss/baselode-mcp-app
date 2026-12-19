/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  readRequestBody,
  requestBodyTooLargeMessage,
} from "@modelcontextprotocol/sdk/server/requestBody.js";
import { isJsonContentType } from "@modelcontextprotocol/sdk/shared/mediaType.js";

export const maxRequestBytes = 65536;

function error(status, code, message) {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code, message } },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(status === 429 || status === 503 ? { "Retry-After": "60" } : {}),
      },
    },
  );
}

// Keep raw IPs and client identifiers out of the counter keys. The prefix
// separates a client-supplied subject from the network fallback.
async function check(binding, identity) {
  try {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("baselode:" + identity),
    );
    const key = btoa(String.fromCharCode(...new Uint8Array(digest)));
    const { success } = await binding.limit({ key });
    if (success === true) return;
    if (success === false)
      return error(429, -32000, "Too many requests. Try again in one minute.");
  } catch {
    // A missing or unavailable binding must not expose an unlimited endpoint.
  }
  return error(
    503,
    -32000,
    "Baselode is temporarily unavailable. Try again in one minute.",
  );
}

export async function limitMcp(request, env) {
  // Apply this guard even if the caller supplies a different subject each time.
  const network =
    "ip:" + (request.headers.get("CF-Connecting-IP") || "unknown");
  const refused = await check(env?.MCP_REQUESTS, network);
  if (refused) return refused;
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!isJsonContentType(request.headers.get("Content-Type")))
    return error(415, -32000, "Content-Type must be application/json.");

  // Read once using the SDK's streaming size check. The transport receives
  // this same parsed message, including any widget-only file references.
  let message;
  try {
    const body = await readRequestBody(request, maxRequestBytes);
    if (body.tooLarge)
      return error(413, -32000, requestBodyTooLargeMessage(maxRequestBytes));
    message = JSON.parse(body.text);
  } catch {
    return error(400, -32700, "Parse error: Invalid JSON");
  }
  // Streamable HTTP carries one message per POST. Do not let batch arrays
  // count as a single request while dispatching multiple tool calls.
  if (Array.isArray(message))
    return error(400, -32600, "Send one MCP message per request.");

  if (message?.method === "tools/call") {
    const subject = message.params?._meta?.["openai/subject"];
    const identity =
      typeof subject === "string" && subject.length <= 256 && subject.trim()
        ? "subject:" + subject.trim()
        : network;
    const limited = await check(env?.MCP_TOOL_CALLS, identity);
    if (limited) return limited;
  }
  return { parsedBody: message };
}
