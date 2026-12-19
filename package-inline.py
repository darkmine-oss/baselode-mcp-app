# Copyright (C) 2026 Darkmine Pty Ltd

"""Build a remote MCP plugin archive for a specified HTTPS endpoint."""
import argparse
from pathlib import Path
import json
from urllib.parse import urlsplit
from zipfile import ZipFile, ZIP_DEFLATED

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("url")
parser.add_argument("--output", default="baselode-inline.zip")
args = parser.parse_args()
url = urlsplit(args.url)
if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment or url.path != "/mcp":
    parser.error("Use the public HTTPS MCP URL ending in /mcp without credentials, query or fragment.")
root = Path(__file__).resolve().parent
package = json.loads((root / "package.json").read_text(encoding="utf-8"))
logo = "assets/baselode.png"
description = (
    "Explore 3D drillholes and block models, geophysics rasters, strip logs, "
    "scatter plots, histograms, box plots, violin plots, and ternary plots. "
    "Baselode Plugin uses the ChatGPT MCP Apps Architecture. "
    f"Read how attachments work at https://{url.netloc}/data-use\n\n"
    "Licensed under the GNU GPL v3 or later (GPLv3+). "
    f"View the source at {package['repository']}"
)
manifest = {
    "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    "name": "baselode",
    "version": package["version"],
    "author": {"name": package["author"], "url": package["homepage"]},
    "homepage": package["homepage"],
    "repository": package["repository"],
    "license": package["license"],
    "extensions": {
        "com.openai": {
            "interface": {
                "displayName": "Baselode",
                "developerName": package["author"],
                "websiteURL": package["homepage"],
                "logo": f"./{logo}",
                "composerIcon": f"./{logo}",
                "shortDescription": "Geoscience data visualisation",
                "longDescription": description,
                "category": "Data & Analytics",
            }
        }
    },
    "description": description,
}
connection = {
    "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    "mcpServers": {"baselode": {
        "type": "streamable-http",
        "url": args.url,
        # OpenAI's submission format extends the base Agent Plugins transport.
        "extensions": {"com.openai": {"auth": {"type": "none"}}},
    }},
}
with ZipFile(args.output, "w", ZIP_DEFLATED) as archive:
    for name, value in [("plugin.json", manifest), ("mcp.json", connection)]:
        archive.writestr(name, json.dumps(value, indent=2))
    archive.write(root / logo, logo)
