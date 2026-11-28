"""List the packages that one shard of the Linux JS Tests workflow tests."""
# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import json
import sys
from pathlib import Path

PACKAGES = Path(__file__).parent.parent / "packages"

# The tests of each shard take about 5 minutes. The grouping follows the median
# durations in 48 CI runs with one job for each package, in November 2026:
# services 304 s, notebook 161 s, debugger 140 s, apputils 58 s, outputarea 46 s,
# docmanager 45 s, and 37 s or less for each of the other packages.
SHARDS = [
    ["services"],
    [
        "console",
        "documentsearch",
        "hub-extension",
        "logconsole",
        "mathjax-extension",
        "notebook",
        "observables",
        "settingregistry",
        "terminal",
        "ui-components",
    ],
    [
        "cell-toolbar",
        "completer",
        "debugger",
        "docregistry",
        "help-extension",
        "launcher",
        "markdownviewer",
        "nbformat",
        "settingeditor",
        "statusbar",
        "translation",
        "vega5-extension",
    ],
    [
        "apputils",
        "apputils-extension",
        "cells",
        "codeeditor",
        "coreutils",
        "extensionmanager",
        "imageviewer",
        "lsp",
        "mermaid",
        "metadataform",
        "pluginmanager",
        "shortcuts-extension",
        "testing",
        "workspaces",
    ],
    [
        "application",
        "codemirror",
        "csvviewer",
        "docmanager",
        "filebrowser",
        "fileeditor",
        "inspector",
        "mainmenu",
        "metapackage",
        "outputarea",
        "rendermime",
        "statedb",
        "toc",
    ],
]


def shard(number: int, count: int) -> list[str]:
    """Return the packages of a shard, if the shards hold each package that has tests once."""
    if count != len(SHARDS) or not 1 <= number <= count:
        sys.exit(f"There is no shard {number} of {count}: SHARDS has {len(SHARDS)} shards")
    tested = sorted(
        path.parent.name
        for path in PACKAGES.glob("*/package.json")
        if "test:cov" in json.loads(path.read_text()).get("scripts", {})
    )
    assigned = sorted(name for names in SHARDS for name in names)
    if assigned != tested:
        missing = sorted(set(tested) - set(assigned))
        unexpected = sorted(
            {name for name in assigned if assigned.count(name) > 1 or name not in tested}
        )
        sys.exit(
            f"Update SHARDS in {Path(__file__).name}: packages with tests in no shard: {missing};"
            f" packages without tests or in several shards: {unexpected}"
        )
    return SHARDS[number - 1]


if __name__ == "__main__":
    sys.stdout.write(" ".join(shard(int(sys.argv[1]), int(sys.argv[2]))) + "\n")
