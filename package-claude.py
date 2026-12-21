# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

"""Build the self-contained Baselode preview plugin for Claude."""

import argparse
import json
import subprocess
from pathlib import Path
from string import Template
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from plugin_metadata import COPY, PACKAGE, ROOT, description

VERSION = "0.1.3"
SOURCE = ROOT / "claude"


def template(name, **values):
    text = (SOURCE / f"{name}.in").read_text(encoding="utf-8")
    return Template(text).substitute(values)


def build(output):
    manifest = {
        "name": "baselode",
        "displayName": "Baselode",
        "version": VERSION,
        "description": description("claude"),
        "author": {"name": PACKAGE["author"], "url": PACKAGE["homepage"]},
        "homepage": PACKAGE["homepage"],
        "license": PACKAGE["license"],
    }
    readme = template(
        "README.md",
        shortDescription=COPY["shortDescription"],
        overview=COPY["overview"],
        requirements=COPY["requirements"],
        author=PACKAGE["author"],
        homepage=PACKAGE["homepage"],
        repository=PACKAGE["repository"],
    )
    # A JSON string is also a quoted YAML scalar, including colons and newlines.
    skill = template(
        "SKILL.md",
        skillDescription=json.dumps(f"{COPY['overview']} {COPY['claude']['examples']}", ensure_ascii=False),
        license=PACKAGE["license"],
    )
    with TemporaryDirectory() as tmp:
        assets = Path(tmp)
        subprocess.run(["node", "claude/build.js", assets], cwd=ROOT, check=True)
        output.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(output, "w", ZIP_DEFLATED, compresslevel=9) as archive:
            archive.writestr(".claude-plugin/plugin.json", json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
            archive.write(ROOT / "assets/baselode.png", ".claude-plugin/icon.png")
            archive.write(ROOT / "LICENSE", "LICENSE")
            archive.writestr("README.md", readme)
            archive.writestr("skills/baselode/SKILL.md", skill)
            archive.write(SOURCE / "render.cjs", "skills/baselode/scripts/render.cjs")
            for name in ("prepare.cjs", "viewer.js", "viewer.css"):
                archive.write(assets / name, f"skills/baselode/assets/{name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "outputs" / f"baselode-claude-{VERSION}.zip")
    args = parser.parse_args()
    build(args.output)
    print(args.output)
