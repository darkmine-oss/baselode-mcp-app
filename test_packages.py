# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

"""Check the packaged interfaces without testing Baselode's rendering."""

import base64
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
        builds = {
            "inline": ["package-inline.py", "https://example.org/mcp"],
            "claude": ["package-local.py", "claude"],
            "chatgpt": ["package-local.py", "chatgpt"],
        }
        for name, (script, *args) in builds.items():
            subprocess.run(
                [sys.executable, ROOT / script, *args, "--output", f"{name}.zip"],
                cwd=cls.work, check=True, stdout=subprocess.DEVNULL,
            )
            with ZipFile(cls.work / f"{name}.zip") as package:
                package.extractall(cls.work / name)

    def test_shared_listing_and_host_specific_attachment_notice(self):
        listing = json.loads((self.work / "inline/plugin.json").read_bytes())
        interface = listing["extensions"]["com.openai"]["interface"]
        notice = COPY["chatgpt"]["attachments"].format(privacy_url="https://example.org/privacy")
        self.assertEqual(interface["shortDescription"], COPY["shortDescription"])
        self.assertEqual(interface["longDescription"], listing["description"])
        self.assertIn(notice, listing["description"])
        for host, path in [("chatgpt", "plugin.json"), ("claude", ".claude-plugin/plugin.json")]:
            folder = self.work / host
            meta = json.loads((folder / path).read_bytes())
            ui = meta["extensions"]["com.openai"]["interface"] if host == "chatgpt" else meta
            self.assertEqual(ui["displayName"], COPY["local"]["displayName"])
            self.assertEqual(meta["name"], "baselode-local")
            self.assertEqual(meta["description"], listing["description"].replace(notice, COPY["local"][host]))
            self.assertIn(COPY["shortDescription"], (folder / "README.md").read_text(encoding="utf-8"))
            skill = (folder / "skills/baselode-local/SKILL.md").read_text(encoding="utf-8")
            self.assertIn(json.dumps(COPY["overview"], ensure_ascii=False)[1:-1], skill)
            self.assertNotIn("mcpServers", meta)
            self.assertFalse(list(folder.rglob("*mcp.json")))

    def test_chatgpt_download_embeds_only_supplied_inputs_and_escapes_options(self):
        folder = self.work / "chatgpt"
        content = b"id,grade\nA,1\n"
        (folder / "sample.csv").write_bytes(content)
        title = "Cu </script> & \ufffd"
        command = [
            sys.executable, "-I", "-S", "skills/baselode-local/scripts/render.py",
            "histogram-plot", "--file", "sample.csv",
            "--options", json.dumps({"title": title, "prop": "grade"}), "--output", "view.html",
        ]
        subprocess.run(command, cwd=folder, check=True, stdout=subprocess.DEVNULL)
        page = (folder / "view.html").read_text(encoding="utf-8")
        self.assertIn("connect-src data:", page)
        self.assertNotIn("__BASELODE_NONCE__", page)
        self.assertNotIn("sample.csv", page)
        payload = json.loads(page.split('id="baselode-input">', 1)[1].split("</script>", 1)[0])
        self.assertFalse(payload["demo"])
        self.assertEqual(payload["options"]["title"], title)
        self.assertEqual([base64.b64decode(file) for file in payload["files"]], [content])
        # A failed follow-up must preserve the previous file.
        result = subprocess.run(command, cwd=folder, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((folder / "view.html").read_text(encoding="utf-8"), page)

    def test_preview_handles_script_endings_and_decoder_characters(self):
        folder = self.work / "claude"
        label = "Cu </script> & \ufffd"
        (folder / "sample.csv").write_text(f"id,grade\n{label},1\n", encoding="utf-8")
        subprocess.run(
            ["node", "skills/baselode-local/scripts/render.cjs", "box-plot", "--file", "sample.csv",
             "--options", '{"prop":"grade","groupBy":"id"}', "--output", "view.html"],
            cwd=folder, check=True, stdout=subprocess.DEVNULL,
        )
        page = (folder / "view.html").read_text(encoding="utf-8")
        head, body = page.split("</head>", 1)
        self.assertNotRegex(head, r"(script-src|default-src|sha256-)")
        self.assertIn("connect-src 'none'", head)
        self.assertNotIn("\ufffd", page)
        data = body.split('id="baselode-view">', 1)[1].split("</script>", 1)[0]
        self.assertEqual(json.loads(data)["props"]["rows"][0]["id"], label)
