# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

"""Build Baselode Local for ChatGPT, Claude, or both hosts."""

import argparse
import json
import subprocess
from html import escape
from pathlib import Path
from string import Template
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from plugin_metadata import COPY, PACKAGE, ROOT, description

VERSION = "0.2.0"
ID = "baselode-local"
LOCAL = COPY["local"]
SOURCE = ROOT / "local"
SKILL = f"skills/{ID}"
HOSTS = {
    "chatgpt": {
        "host": "ChatGPT",
        "command": "python3 scripts/render.py",
        "runtime": "Python 3 and the standard library",
        "install": "In ChatGPT on the web, open Plugins and choose Add ZIP file where available. Use a chat with Python file processing enabled.",
        "delivery": (
            "Return the generated HTML as a downloadable file link. Tell the user to download the file and "
            "open it in a browser. Data validation and rendering happen when the file opens. Never claim "
            "the view has rendered based on file creation. For user data, explain that the HTML contains "
            "the complete input files, including rows and columns outside the view."
        ),
    },
    "claude": {
        "host": "Claude",
        "command": "node scripts/render.cjs",
        "runtime": "Node.js 18 or newer",
        "install": "In Claude, choose Plugins → Add → Upload plugin. Enable code execution and file creation.",
        "delivery": (
            "Present the complete generated HTML as an interactive HTML artifact in Claude when available. "
            "Use the generated file directly and preserve its scripts. Also keep it available for download. "
            "If the preview cannot run JavaScript, suggest downloading it and opening it in a browser. "
            "For user data, explain that the file embeds view data and can include additional columns."
        ),
    },
}


def template(name, **values):
    text = (SOURCE / f"{name}.in").read_text(encoding="utf-8")
    return Template(text).substitute(values)


def manifest(host):
    listing = description(LOCAL[host])
    meta = {
        "name": ID,
        "version": VERSION,
        "description": listing,
        "author": {"name": PACKAGE["author"], "url": PACKAGE["homepage"]},
        "homepage": PACKAGE["homepage"],
        "license": PACKAGE["license"],
    }
    if host == "claude":
        return {**meta, "displayName": LOCAL["displayName"]}
    return {
        "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
        **meta,
        "repository": PACKAGE["repository"],
        "extensions": {"com.openai": {"interface": {
            "displayName": LOCAL["displayName"],
            "developerName": PACKAGE["author"],
            "websiteURL": PACKAGE["homepage"],
            "shortDescription": COPY["shortDescription"],
            "longDescription": listing,
            "defaultPrompt": [LOCAL["prompt"]],
            "category": "Data & Analytics",
            "logo": "./assets/baselode.png",
            "composerIcon": "./assets/baselode.png",
        }}},
    }


def build(host, output):
    config = HOSTS[host]
    chatgpt = host == "chatgpt"
    entry = "plugin.json" if chatgpt else ".claude-plugin/plugin.json"
    icon = "assets/baselode.png" if chatgpt else ".claude-plugin/icon.png"
    command = config["command"]
    readme = template(
        "README.md",
        host=config["host"],
        displayName=LOCAL["displayName"],
        shortDescription=COPY["shortDescription"],
        overview=COPY["overview"],
        requirements=COPY["requirements"],
        notice=LOCAL[host],
        install=config["install"],
        prompt=LOCAL["prompt"],
        author=PACKAGE["author"],
        homepage=PACKAGE["homepage"],
        repository=PACKAGE["repository"],
        runtime=config["runtime"],
        localCommand=command.replace("scripts/", f"{SKILL}/scripts/"),
    )
    summary = f"{LOCAL['displayName']} for {config['host']}. {COPY['overview']} {LOCAL['examples']}"
    skill = template(
        "SKILL.md",
        id=ID,
        displayName=LOCAL["displayName"],
        skillDescription=json.dumps(summary, ensure_ascii=False),
        license=PACKAGE["license"],
        command=command,
        runtime=config["runtime"],
        delivery=config["delivery"],
    )
    with TemporaryDirectory() as tmp:
        assets = Path(tmp)
        subprocess.run(["node", "local/build.js", host, assets], cwd=ROOT, check=True)
        output.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(output, "w", ZIP_DEFLATED, compresslevel=9) as archive:
            archive.writestr(entry, json.dumps(manifest(host), indent=2, ensure_ascii=False) + "\n")
            archive.write(ROOT / "assets/baselode.png", icon)
            archive.write(ROOT / "LICENSE", "LICENSE")
            archive.writestr("README.md", readme)
            archive.writestr(f"{SKILL}/SKILL.md", skill)
            if chatgpt:
                ui = template(
                    "agents.yaml",
                    displayName=json.dumps(LOCAL["displayName"]),
                    shortDescription=json.dumps(COPY["shortDescription"]),
                    prompt=json.dumps(f"Use ${ID}. {LOCAL['prompt']}"),
                )
                page = template(
                    "viewer.html",
                    displayName=escape(LOCAL["displayName"]),
                    javascript=(assets / "chatgpt.js").read_text(encoding="utf-8"),
                    css=(assets / "chatgpt.css").read_text(encoding="utf-8"),
                )
                archive.writestr(f"{SKILL}/agents/openai.yaml", ui)
                archive.write(SOURCE / "render.py", f"{SKILL}/scripts/render.py")
                archive.write(assets / "inputs.json", f"{SKILL}/assets/inputs.json")
                archive.writestr(f"{SKILL}/assets/viewer.html", page)
            else:
                renderer = template("render.cjs", displayName=escape(LOCAL["displayName"]))
                archive.writestr(f"{SKILL}/scripts/render.cjs", renderer)
                for name in ("prepare.cjs", "viewer.js", "viewer.css"):
                    archive.write(assets / name, f"{SKILL}/assets/{name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", choices=HOSTS, nargs="?")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output and not args.host:
        parser.error("Choose one host when using --output.")
    for target in [args.host] if args.host else HOSTS:
        path = args.output or ROOT / "outputs" / f"{ID}-{target}-{VERSION}.zip"
        build(target, path)
        print(path)
