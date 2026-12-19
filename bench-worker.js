/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The standalone CPU benchmark and transport tests run without Cloudflare.
// Keep this test double outside the deployed Worker entry point.
import worker from "./server.js";

const allow = { limit: async () => ({ success: true }) };
export default {
  fetch(request) {
    return worker.fetch(request, {
      MCP_REQUESTS: allow,
      MCP_TOOL_CALLS: allow,
    });
  },
};
