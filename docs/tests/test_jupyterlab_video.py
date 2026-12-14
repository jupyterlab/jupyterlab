# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

"""Build a MyST page against a mocked screencast manifest."""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import requests
from sphinx.testing.util import SphinxTestApp


class VideoTests(TestCase):
    def build(
        self,
        clips: dict | None = None,
        error: Exception | None = None,
        root: str = "https://example.org/casts",
    ) -> tuple[str, str]:
        source = Path(self.enterContext(TemporaryDirectory()))
        extensions = Path(__file__).resolve().parents[1] / "source" / "_ext"
        (source / "conf.py").write_text(
            f"import sys\nsys.path.insert(0, {str(extensions)!r})\n"
            "extensions = ['myst_parser', 'jupyterlab_video']\n"
            f"jupyterlab_screencasts = {root!r}\n"
            "jupyterlab_screencast_version = '4.8'\n"
        )
        (source / "index.md").write_text("# Files\n\n```{jupyterlab-video} open-file\n```\n")

        with patch("requests.get", side_effect=error) as get:
            get.return_value.url = "https://cdn.example.org/project/versions/4.8.json"
            get.return_value.json.return_value = {"version": "4.8", "clips": clips or {}}
            app = SphinxTestApp(srcdir=source)
            self.addCleanup(app.cleanup)
            app.build()
        if root:
            get.assert_called_once_with(f"{root}/versions/4.8.json", timeout=15)
        else:
            get.assert_not_called()
        return (app.outdir / "index.html").read_text(), app.warning.getvalue()

    def test_redirected_manifest_reuses_older_recording(self) -> None:
        html, warnings = self.build({"open-file": {"path": "media/4.7/open-file", "title": "Open"}})
        self.assertEqual(warnings, "")
        src = "https://cdn.example.org/project/media/4.7/open-file/open-file"
        self.assertIn(f'src="{src}.mp4"', html)
        self.assertIn(f'poster="{src}.png"', html)
        self.assertIn(f'src="{src}.vtt"', html)

    def test_unavailable_manifest(self) -> None:
        html, warnings = self.build(error=requests.Timeout("unreachable"))
        self.assertIn("Cannot load screencast manifest", warnings)
        self.assertNotIn("<video ", html)

    def test_disabled(self) -> None:
        html, warnings = self.build(root="")
        self.assertEqual(warnings, "")
        self.assertNotIn("<video ", html)

    def test_unknown_clip(self) -> None:
        html, warnings = self.build({})
        self.assertIn("Unknown screencast: open-file", warnings)
        self.assertNotIn("<video ", html)
