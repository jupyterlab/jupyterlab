"""List the workspace packages that the Jest tests of one package load, for `tsc -b` in its folder.

The test project of a package references its dependencies and devDependencies, but the tests and the Jest
configuration also load packages that are neither, such as @jupyterlab/testing and @jupyterlab/testutils.
"""
# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
IMPORT = re.compile(r"""(?:from|import\(?|require\(|mock\()\s*['"](@jupyterlab/[a-z0-9-]+)""")


def workspaces() -> dict[str, Path]:
    """Map the name of each workspace package that TypeScript builds to its folder."""
    folders = [*ROOT.glob("packages/*"), ROOT / "testutils"]
    out = {}
    for folder in folders:
        if (folder / "package.json").exists() and (folder / "tsconfig.json").exists():
            out[json.loads((folder / "package.json").read_text())["name"]] = folder
    return out


def projects(package: str) -> list[str]:
    """Return the folders, relative to the package, of the workspace packages that its tests import."""
    folder = ROOT / "packages" / package
    names = {"@jupyterlab/testing"}
    for path in [
        *folder.glob("test/**/*.ts"),
        *folder.glob("test/**/*.tsx"),
        folder / "jest.config.js",
    ]:
        if path.exists():
            names.update(IMPORT.findall(path.read_text()))
    found = workspaces()
    return sorted(os.path.relpath(found[name], folder) for name in names if name in found)


if __name__ == "__main__":
    sys.stdout.write(" ".join(projects(sys.argv[1])) + "\n")
