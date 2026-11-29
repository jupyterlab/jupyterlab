"""List the jobs of the "Linux" matrix of the Linux Tests workflow."""
# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import json
import sys

OLDEST_PYTHON = "3.11"
NEWEST_PYTHON = "3.15"

GROUPS = [
    "integrity",
    "integrity2",
    "integrity3",
    "release_test",
    "docs",
    "usage",
    "usage2",
    "splice_source",
    "python",
    "interop",
    "nonode",
    "lint",
]
# The other groups run on the newest Python only
OLDEST_PYTHON_GROUPS = ["python", "interop"]
# The base setup action reads `node-version`
EXTRA = {
    "release_test": {"upload-output": True, "node-version": "26.x"},
    "lint": {"cache-path": "./.eslintcache\n./.prettiercache\n./.stylelintcache\n"},
}
# These groups check how JupyterLab is built, packaged and released, so a
# repository that saves runner time runs them only when asked to
PACKAGING = ["integrity2", "integrity3", "release_test", "splice_source", "nonode"]
SELECTIONS = {
    "all": lambda group: True,
    "no-packaging": lambda group: group not in PACKAGING,
    "packaging": lambda group: group in PACKAGING,
}


def jobs(selection: str) -> list[dict[str, str | bool]]:
    """Return the matrix entries of the selected jobs."""
    selected = SELECTIONS[selection]
    result: list[dict[str, str | bool]] = []
    for group in GROUPS:
        if not selected(group):
            continue
        versions = [NEWEST_PYTHON]
        if group in OLDEST_PYTHON_GROUPS:
            versions.insert(0, OLDEST_PYTHON)
        result.extend(
            {"group": group, "python-version": version, **EXTRA.get(group, {})}
            for version in versions
        )
    return result


if __name__ == "__main__":
    sys.stdout.write(f"matrix={json.dumps(jobs(sys.argv[1]))}\n")
