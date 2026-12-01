"""List the jobs of the Linux JS Tests workflow: one for each package with tests, or a few groups of them."""
# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import json
import sys
from pathlib import Path

PACKAGES = Path(__file__).parent.parent / "packages"

# A repository that saves runner time tests the packages in this many jobs instead of one each.
GROUPS = 5

# Seconds that the Jest tests of each package took on CI, the shorter of two runs in December
# 2026. They only balance the groups: a package missing here counts as DEFAULT_SECONDS.
SECONDS = {
    "application": 24,
    "apputils": 48,
    "apputils-extension": 15,
    "cell-toolbar": 8,
    "cells": 29,
    "codeeditor": 9,
    "codemirror": 14,
    "completer": 13,
    "console": 13,
    "coreutils": 5,
    "csvviewer": 12,
    "debugger": 132,
    "docmanager": 36,
    "docregistry": 10,
    "documentsearch": 10,
    "extensionmanager": 11,
    "filebrowser": 23,
    "fileeditor": 11,
    "help-extension": 7,
    "hub-extension": 6,
    "imageviewer": 9,
    "inspector": 7,
    "launcher": 7,
    "logconsole": 9,
    "lsp": 15,
    "mainmenu": 10,
    "markdownviewer": 6,
    "mathjax-extension": 12,
    "mermaid": 10,
    "metadataform": 32,
    "metapackage": 19,
    "nbformat": 1,
    "notebook": 164,
    "observables": 3,
    "outputarea": 40,
    "pluginmanager": 6,
    "rendermime": 10,
    "services": 314,
    "settingeditor": 12,
    "settingregistry": 4,
    "shortcuts-extension": 14,
    "statedb": 3,
    "statusbar": 6,
    "terminal": 13,
    "testing": 8,
    "toc": 10,
    "translation": 3,
    "ui-components": 18,
    "vega5-extension": 6,
    "workspaces": 6,
}
DEFAULT_SECONDS = 15
# The time a job spends on each package besides Jest, such as starting jlpm
PER_PACKAGE_SECONDS = 5


def tested() -> list[str]:
    """Return the names of the folders of the packages that have tests."""
    return sorted(
        path.parent.name
        for path in PACKAGES.glob("*/package.json")
        if "test:cov" in json.loads(path.read_text()).get("scripts", {})
    )


def groups(packages: list[str], count: int) -> list[list[str]]:
    """Split the packages into groups of about the same duration, longest packages first."""
    weight = {p: SECONDS.get(p, DEFAULT_SECONDS) + PER_PACKAGE_SECONDS for p in packages}
    result: list[list[str]] = [[] for _ in range(min(count, len(packages)))]
    totals = [0] * len(result)
    for package in sorted(packages, key=lambda p: (-weight[p], p)):
        lightest = totals.index(min(totals))
        result[lightest].append(package)
        totals[lightest] += weight[package]
    return [sorted(group) for group in result]


def jobs(grouping: str) -> list[dict[str, str]]:
    """Return the jobs, each with a name and the packages it tests."""
    packages = tested()
    if not packages:
        sys.exit(f"No package with tests in {PACKAGES}")
    if grouping == "packages":
        return [{"name": p, "packages": p} for p in packages]
    if grouping != "groups":
        sys.exit(f"Unknown grouping {grouping!r}: use 'packages' or 'groups'")
    found = groups(packages, GROUPS)
    return [{"name": f"{i}/{len(found)}", "packages": " ".join(g)} for i, g in enumerate(found, 1)]


if __name__ == "__main__":
    result = jobs(sys.argv[1])
    missing = sorted(set(tested()) - set(SECONDS))
    if missing:
        # On stderr: the workflow writes stdout to GITHUB_OUTPUT
        names = ", ".join(missing)
        sys.stderr.write(
            f"::notice title=JS tests::No duration in {Path(__file__).name} for: {names}\n"
        )
    sys.stdout.write(f"jobs={json.dumps(result)}\n")
