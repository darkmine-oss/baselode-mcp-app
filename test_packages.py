# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

"""Check the packaged interfaces without testing Baselode's rendering."""

import json
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from plugin_metadata import COPY, ROOT


class PluginPackages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.work = Path(tmp.name)
        for name, args in [("inline", ["https://example.org/mcp"]), ("claude", [])]:
            subprocess.run(
                [sys.executable, ROOT / f"package-{name}.py", *args, "--output", f"{name}.zip"],
                cwd=cls.work, check=True, stdout=subprocess.DEVNULL,
            )

    def test_shared_listing_and_host_specific_attachment_notice(self):
        with ZipFile(self.work / "inline.zip") as chat, ZipFile(self.work / "claude.zip") as preview:
            listing = json.loads(chat.read("plugin.json"))
            interface = listing["extensions"]["com.openai"]["interface"]
            claude = json.loads(preview.read(".claude-plugin/plugin.json"))
            notice = COPY["chatgpt"]["attachments"].format(privacy_url="https://example.org/privacy")
            self.assertEqual(interface["shortDescription"], COPY["shortDescription"])
            self.assertEqual(interface["longDescription"], listing["description"])
            self.assertIn(notice, listing["description"])
            self.assertEqual(listing["description"].replace(notice + "\n\n", ""), claude["description"])
            self.assertIn(COPY["overview"], claude["description"])
            self.assertIn(COPY["shortDescription"], preview.read("README.md").decode())
            skill = preview.read("skills/baselode/SKILL.md").decode()
            self.assertIn(json.dumps(COPY["overview"], ensure_ascii=False)[1:-1], skill)
            self.assertNotIn("mcpServers", claude)
            self.assertFalse(any(name.endswith("mcp.json") for name in preview.namelist()))

    def test_preview_handles_script_endings_and_decoder_characters(self):
        with ZipFile(self.work / "claude.zip") as preview:
            preview.extractall(self.work)
        label = "Cu </script> & \ufffd"
        (self.work / "sample.csv").write_text(f"id,grade\n{label},1\n", encoding="utf-8")
        subprocess.run(
            ["node", "skills/baselode/scripts/render.cjs", "box-plot", "--file", "sample.csv",
             "--options", '{"prop":"grade","groupBy":"id"}', "--output", "view.html"],
            cwd=self.work, check=True, stdout=subprocess.DEVNULL,
        )
        page = (self.work / "view.html").read_text(encoding="utf-8")
        head, body = page.split("</head>", 1)
        self.assertNotRegex(head, r"(script-src|default-src|sha256-)")
        self.assertIn("connect-src 'none'", head)
        self.assertNotIn("\ufffd", page)
        data = body.split('id="baselode-view">', 1)[1].split("</script>", 1)[0]
        self.assertEqual(json.loads(data)["props"]["rows"][0]["id"], label)
