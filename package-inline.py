# Copyright (C) 2026 Darkmine Pty Ltd

"""Build a remote MCP plugin archive for a specified HTTPS endpoint."""
import argparse
import json
from urllib.parse import urlsplit
from zipfile import ZipFile, ZIP_DEFLATED

from plugin_metadata import COPY, PACKAGE, ROOT, description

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
logo = "assets/baselode.png"
privacy_url = f"{origin}/privacy"
listing = description(COPY["chatgpt"]["attachments"].format(privacy_url=privacy_url))
cases = json.loads((ROOT / "review-cases.json").read_text(encoding="utf-8"))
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
    "version": PACKAGE["version"],
    "author": {"name": PACKAGE["author"], "url": PACKAGE["homepage"]},
    "homepage": PACKAGE["homepage"],
    "repository": PACKAGE["repository"],
    "license": PACKAGE["license"],
    "keywords": ["geoscience", "drillholes", "assays", "strip logs", "block models", "geophysics"],
    "extensions": {
        "com.openai": {
            "interface": {
                "displayName": "Baselode",
                "developerName": PACKAGE["author"],
                "websiteURL": PACKAGE["homepage"],
                "supportURL": f"{origin}/support",
                "privacyPolicyURL": privacy_url,
                "termsOfServiceURL": f"{origin}/terms",
                "defaultPrompt": [
                    "Show the built-in drillhole demo in 3D coloured by gold grade (Au_gpt).",
                    "Make a strip log for DDH001 using the built-in lithology and assay example.",
                    "Show the built-in magnetic raster with hillshade.",
                ],
                "logo": f"./{logo}",
                "composerIcon": f"./{logo}",
                "shortDescription": COPY["shortDescription"],
                "longDescription": listing,
                "category": "Data & Analytics",
            },
            "review": review,
            "publication": {
                "release_notes": COPY["chatgpt"]["releaseNotes"].format(version=PACKAGE["version"])
            },
        }
    },
    "description": listing,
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
    archive.write(ROOT / logo, logo)
