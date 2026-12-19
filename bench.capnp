# Copyright (C) 2026 Darkmine Pty Ltd

using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "baselode", worker = (
      compatibilityDate = "2026-12-01",
      modules = [
        (name = "bench-worker.js", esModule = embed "bench-worker.js"),
        (name = "server.js", esModule = embed "dist/worker/server.js")
      ]
    ))
  ],
  sockets = [(name = "http", address = "127.0.0.1:18790", http = (), service = "baselode")]
);
