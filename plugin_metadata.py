# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

"""Compose the two plugin listings from the same text at package time."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
COPY = json.loads((ROOT / "plugin-descriptions.json").read_text(encoding="utf-8"))


def description(host, *, privacy_url=None):
    sections = [COPY["overview"], COPY["requirements"]]
    host_copy = COPY[host]
    if "attachments" in host_copy:
        if not privacy_url:
            raise ValueError(f"Missing privacy URL for {host}")
        sections.append(host_copy["attachments"].format(privacy_url=privacy_url))
    sections.append(COPY["licence"].format(repository=PACKAGE["repository"]))
    return "\n\n".join(sections)
