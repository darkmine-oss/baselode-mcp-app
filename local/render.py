# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

"""Package selected local files for the Baselode viewer. Requires only Python 3."""

import argparse
import base64
import json
import os
from pathlib import Path
import secrets

ASSETS = Path(__file__).resolve().parents[1] / "assets"


def encode_file(path, limit):
    if not path.is_file():
        raise ValueError("Supply a regular file from the session or local disk.")
    with path.open("rb") as source:
        data = source.read(limit + 1)
    if not data:
        raise ValueError("Supply a non-empty file.")
    if len(data) > limit:
        raise ValueError(f"The input exceeds {limit:,} bytes. Choose a smaller file.")
    return base64.b64encode(data).decode("ascii")


def inputs(args, limits):
    view = limits["views"][args.kind]
    options = json.loads(args.options)
    if not isinstance(options, dict) or options.keys() - set(view["fields"]):
        raise ValueError("Use a JSON object with settings for the requested view.")
    if args.demo and (args.survey or args.assay or args.data):
        raise ValueError("Use --demo alone for a built-in example.")
    blocks = "blockProperty" in options
    if args.data and args.kind != "geophysics-raster":
        raise ValueError("Use --data only with an ER Mapper header.")
    if (args.assay or args.survey) and (args.kind != "3d-scene" or blocks):
        raise ValueError("Use --assay and --survey with drillholes.")
    if blocks and ("assayProperty" in options or "holes" in options):
        raise ValueError("Choose a block model or drillholes for a single 3D view.")
    if not args.demo and bool(args.assay) != bool(options.get("assayProperty")):
        raise ValueError("For assay colour, supply --assay and the exact grade column in assayProperty.")

    sources = [
        (args.file, limits["blocks"] if blocks else view["bytes"]),
        (args.survey, limits["survey"]),
        (args.data, view["bytes"]),
        (args.assay, limits["assay"]),
    ]
    files = [encode_file(path, limit) for path, limit in sources if path]
    return {"kind": args.kind, "options": options, "demo": args.demo, "files": files}


def main():
    limits = json.loads((ASSETS / "inputs.json").read_text(encoding="utf-8"))
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("kind", choices=limits["views"])
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--demo", action="store_true")
    source.add_argument("--file", type=Path)
    for flag in ("--survey", "--assay", "--data"):
        parser.add_argument(flag, type=Path)
    parser.add_argument("--options", default="{}")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.suffix.lower() != ".html":
        parser.error("Choose an HTML output filename ending in .html.")
    try:
        # Never let a user label close the JSON script element or inject markup.
        payload = json.dumps(inputs(args, limits), allow_nan=False).replace("<", "\\u003c")
        template = (ASSETS / "viewer.html").read_text(encoding="utf-8")
        html = template.replace("__BASELODE_NONCE__", secrets.token_urlsafe(18))
        html = html.replace("__BASELODE_INPUT__", payload, 1)
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as out:
            out.write(html)
    except FileExistsError:
        parser.error("Choose a new HTML output filename.")
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print("Open the downloaded HTML in a browser. Baselode checks the data when the file opens.")
    if not args.demo:
        print("The HTML contains complete copies of the input files. Share only with authorised recipients.")


if __name__ == "__main__":
    main()
