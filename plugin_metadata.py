# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

"""Compose the plugin listings from the same text at package time."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
COPY = json.loads((ROOT / "plugin-descriptions.json").read_text(encoding="utf-8"))


def description(notice):
    licence = COPY["licence"].format(repository=PACKAGE["repository"])
    return "\n\n".join([COPY["overview"], COPY["requirements"], notice, licence])
