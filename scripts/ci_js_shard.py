"""List the packages that one shard of the Linux JS Tests workflow tests."""
# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import json
import sys
from pathlib import Path

PACKAGES = Path(__file__).parent.parent / "packages"

# Seconds that the tests of a package take on CI, for the packages that take
# longer than DEFAULT_SECONDS. The summary of each JS job lists the durations.
SECONDS = {
    "services": 305,
    "notebook": 160,
    "debugger": 140,
    "apputils": 60,
    "docmanager": 45,
    "outputarea": 45,
    "cells": 35,
    "filebrowser": 35,
    "metadataform": 35,
    "application": 30,
}
DEFAULT_SECONDS = 18


def shards(count: int) -> list[list[str]]:
    """Split the packages that have tests into shards of similar duration."""
    names = sorted(
        path.parent.name
        for path in PACKAGES.glob("*/package.json")
        if "test:cov" in json.loads(path.read_text()).get("scripts", {})
    )
    if not names:
        sys.exit("No packages found for testing")

    result: list[list[str]] = [[] for _ in range(count)]
    totals = [0] * count
    # Longest first, each into the shard that is the shortest so far
    for name in sorted(names, key=lambda name: -SECONDS.get(name, DEFAULT_SECONDS)):
        shortest = totals.index(min(totals))
        result[shortest].append(name)
        totals[shortest] += SECONDS.get(name, DEFAULT_SECONDS)
    return result


if __name__ == "__main__":
    shard, count = int(sys.argv[1]), int(sys.argv[2])
    sys.stdout.write(" ".join(shards(count)[shard - 1]) + "\n")
