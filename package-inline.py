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
parser.add_argument("--recording-url", help="Reviewer-accessible HTTPS walkthrough, if available")
args = parser.parse_args()


def public_https(address):
    try:
        value = urlsplit(address)
        return (
            value.scheme == "https"
            and value.hostname
            and value.username is None
            and value.password is None
            and (value.port is None or value.port > 0)
            and not any(c.isspace() for c in address)
        )
    except ValueError:
        return False


if not public_https(args.url):
    parser.error("Use an HTTPS URL without embedded credentials.")
url = urlsplit(args.url)
if url.query or url.fragment or url.path != "/mcp":
    parser.error("Use the public HTTPS MCP URL ending in /mcp without credentials, query, or fragment.")
origin = f"https://{url.netloc}"
root = Path(__file__).resolve().parent
package = json.loads((root / "package.json").read_text(encoding="utf-8"))
logo = "assets/baselode.png"
description = (
    "Explore 3D drillholes and block models, geophysics rasters, strip logs, "
    "scatter plots, histograms, box plots, violin plots, and ternary plots. "
    "Geoscientists can attach CSVs or raster files, colour drillholes by assay grade, "
    "and inspect individual blocks. When you select a block, the Baselode viewer widget "
    "shares the block’s coordinates, dimensions, and attributes with ChatGPT. "
    "The widget does not send this data to the Baselode MCP Server. "
    "3D views require WebGL 2. File limits vary by view.\n\n"
    "Baselode Plugin uses the ChatGPT MCP Apps Architecture. "
    f"Read how attachments work at {origin}/privacy\n\n"
    "Licensed under the GNU GPL v3 or later (GPLv3+). "
    f"View the source at {package['repository']}"
)
cases = json.loads((root / "review-cases.json").read_text(encoding="utf-8"))
for group in cases.values():
    for case in group:
        if "file_attachment_urls" in case:
            case["file_attachment_urls"] = [
                f"{origin}/examples/{name}" for name in case["file_attachment_urls"]
            ]
review = {"test_cases": cases, "commerce": False}
if args.recording_url:
    if not public_https(args.recording_url):
        parser.error("Use an HTTPS recording URL without embedded credentials.")
    review["demo_recording_url"] = args.recording_url

manifest = {
    "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    "name": "baselode",
    "version": package["version"],
    "author": {"name": package["author"], "url": package["homepage"]},
    "homepage": package["homepage"],
    "repository": package["repository"],
    "license": package["license"],
    "keywords": ["geoscience", "drillholes", "assays", "strip logs", "block models", "geophysics"],
    "extensions": {
        "com.openai": {
            "interface": {
                "displayName": "Baselode",
                "developerName": package["author"],
                "websiteURL": package["homepage"],
                "supportURL": f"{origin}/support",
                "privacyPolicyURL": f"{origin}/privacy",
                "termsOfServiceURL": f"{origin}/terms",
                "defaultPrompt": [
                    "Show the built-in drillhole demo in 3D coloured by gold grade (Au_gpt).",
                    "Make a strip log for DDH001 using the built-in lithology and assay example.",
                    "Show the built-in magnetic raster with hillshade.",
                ],
                "logo": f"./{logo}",
                "composerIcon": f"./{logo}",
                "shortDescription": "Geoscience data visualisation",
                "longDescription": description,
                "category": "Data & Analytics",
            },
            "review": review,
            "publication": {
                "release_notes": (
                    f"Baselode {package['version']}. Initial directory release for geoscience data visualisation. "
                    "Explore strip logs, 3D drillholes coloured by assay, selectable block models, "
                    "geophysical rasters, and five interactive plots. Includes synthetic examples "
                    "and support for uploaded files."
                )
            },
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
