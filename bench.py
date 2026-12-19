# Copyright (C) 2026 Darkmine Pty Ltd

"""Measure local workerd process CPU, including local HTTP I/O."""
import http.client
import json
from pathlib import Path
import subprocess
import time

def cpu(pid):
    # POSIX ps reports cumulative user + system CPU in [[hh:]mm:]ss[.ff].
    parts = subprocess.check_output(["ps", "-p", str(pid), "-o", "time="], text=True).strip().split(":")
    return 1000 * sum(float(value) * 60**i for i, value in enumerate(reversed(parts)))

def measure(server):
    uri = subprocess.check_output(["node","--input-type=module","-e","import {uri} from './resource.js';console.log(uri)"], text=True).strip()
    conn = http.client.HTTPConnection("127.0.0.1", 18790, timeout=10)
    for _ in range(100):
        if server.poll() is not None:
            raise RuntimeError("workerd exited")
        try:
            conn.connect()
            break
        except ConnectionRefusedError:
            time.sleep(0.05)
    for method, params, count in [
        ("initialize",dict(protocolVersion="2025-11-25",capabilities={},clientInfo=dict(name="benchmark",version="1")),250),
        ("notifications/initialized",{},250),
        ("tools/list",{},250),
        ("tools/call",dict(name="show_strip_log",arguments=dict(source="attachment",file=dict(file_id="test",download_url="https://files.oaiusercontent.com/test"),hole="TEST042")),250),
        ("resources/read",dict(uri=uri),250),
    ]:
        req = dict(jsonrpc="2.0",method=method,params=params)
        if not method.startswith("notifications/"):
            req["id"]=1
        payload = json.dumps(req)
        def send():
            conn.request("POST", "/mcp", payload, {"Content-Type":"application/json","Accept":"application/json, text/event-stream"})
            response = conn.getresponse()
            body = response.read()
            assert response.status == (200 if "id" in req else 202), (response.status, body[:200])
            return body
        data=send()
        if data:
            assert "result" in json.loads(data),data[:200]
        start = cpu(server.pid)
        for _ in range(count):
            send()
        print(f"{method:28} {count:4} calls  {(cpu(server.pid)-start)/count:.2f} ms mean process CPU   {len(data):,} bytes",flush=True)
    conn.close()

if __name__=="__main__":
    server = subprocess.Popen(["node_modules/.bin/workerd","serve","bench.capnp"])
    try:
        measure(server)
    finally:
        server.terminate()
        server.wait(timeout=10)
