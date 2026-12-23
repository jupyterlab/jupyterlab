# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

"""Embed hosted recordings by name using one manifest per HTML build."""

import re
from html import escape
from urllib.parse import urljoin

import requests
from docutils import nodes
from sphinx.application import Sphinx
from sphinx.locale import _
from sphinx.util import logging
from sphinx.util.docutils import SphinxDirective

LOGGER = logging.getLogger(__name__)


def load_manifest(app: Sphinx) -> None:
    app.env.jupyterlab_videos = None
    root = app.config.jupyterlab_screencasts.rstrip("/")
    if not root or app.builder.format != "html":
        return

    version = app.config.jupyterlab_screencast_version
    try:
        response = requests.get(f"{root}/versions/{version}.json", timeout=15)
        response.raise_for_status()
        data = response.json()
        if data["version"] != version or not isinstance(data["clips"], dict):
            msg = f"Expected a screencast collection for {version}"
            raise ValueError(msg)
        # Pages may redirect to a custom domain without CORS headers on the redirect.
        app.env.jupyterlab_videos = urljoin(response.url, "../"), data["clips"]
        app.add_js_file("js/screencasts.js")
    except (requests.RequestException, KeyError, TypeError, ValueError) as error:
        LOGGER.warning("Cannot load screencast manifest: %s", error)


class JupyterLabVideo(SphinxDirective):
    """Render a player linked to the recording selected by the manifest."""

    required_arguments = 1

    def run(self) -> list[nodes.Node]:
        if self.env.jupyterlab_videos is None:
            return []
        root, clips = self.env.jupyterlab_videos
        name = self.arguments[0]
        clip = clips.get(name)
        if not isinstance(clip, dict) or not re.fullmatch(r"[a-z0-9-]+", name):
            msg = f"Unknown screencast: {name}"
            raise self.warning(msg)

        # Unchanged recordings can come from an earlier JupyterLab series.
        path, title = clip.get("path"), clip.get("title")
        if not isinstance(path, str) or not re.fullmatch(rf"media/\d+\.\d+/{name}", path):
            msg = f"Invalid recording path for {name}"
            raise self.warning(msg)
        if not isinstance(title, str) or not title.strip():
            msg = f"Missing title for {name}"
            raise self.warning(msg)
        src = escape(f"{root}{path}/{name}")
        title = escape(title)
        markup = f"""<figure class="jp-screencast" id="cast-{name}">
<video controls playsinline preload="none" crossorigin="anonymous" aria-label="{title}"
       poster="{src}.png" src="{src}.mp4">
<track kind="captions" label="English" srclang="en" src="{src}.vtt">
<a href="{src}.mp4">{title}</a>
</video>
<figcaption><strong>{title}</strong>
<details hidden><summary>{escape(_("Steps"))}</summary></details></figcaption>
</figure>"""
        return [nodes.raw("", markup, format="html")]


def setup(app: Sphinx) -> dict:
    app.add_config_value("jupyterlab_screencasts", "", "env")
    app.add_config_value("jupyterlab_screencast_version", "", "env")
    app.add_directive("jupyterlab-video", JupyterLabVideo)
    app.connect("builder-inited", load_manifest)
    return {"parallel_read_safe": True, "parallel_write_safe": True}
