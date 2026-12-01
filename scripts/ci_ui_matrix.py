"""List the jobs of the "Integration Tests" matrix of the UI Tests workflow."""
# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import json
import sys
from dataclasses import dataclass


@dataclass(frozen=True, kw_only=True)
class Suite:
    """A Playwright project and the jobs that run it."""

    project: str
    # Name of the suite in the job name
    suite: str
    shards: int
    browser: str = "chromium"
    optional_dependencies: str | None = None


SUITES = [
    Suite(project="jupyterlab", suite="jupyterlab", shards=6),
    Suite(project="jupyterlab-firefox", suite="jupyterlab", shards=6, browser="firefox"),
    Suite(project="galata", suite="galata", shards=2),
    Suite(
        project="documentation",
        suite="documentation",
        shards=2,
        optional_dependencies="docs-screenshots",
    ),
    Suite(project="csp", suite="csp", shards=1),
    Suite(project="memory-leak", suite="memory-leak", shards=2),
]

# A repository that saves runner time runs the main jobs for a pull request, and
# the others only when asked to. Firefox repeats the tests of Chromium without
# comparing snapshots, and the other projects rarely fail on their own.
MAIN_PROJECTS = ["jupyterlab", "documentation"]
SELECTIONS = {
    "all": lambda project: True,
    "main": lambda project: project in MAIN_PROJECTS,
    "skipped": lambda project: project not in MAIN_PROJECTS,
}


def jobs(selection: str) -> list[dict[str, str | int]]:
    """Return the matrix entries of the selected jobs."""
    selected = SELECTIONS[selection]
    result: list[dict[str, str | int]] = []
    for suite in SUITES:
        if not selected(suite.project):
            continue
        for shard in range(1, suite.shards + 1):
            job: dict[str, str | int] = {
                "browser": suite.browser,
                "project": suite.project,
                "suite": suite.suite,
                "shard": shard,
                "shards": suite.shards,
            }
            if suite.optional_dependencies:
                job["optional_dependencies"] = suite.optional_dependencies
            result.append(job)
    return result


if __name__ == "__main__":
    sys.stdout.write(f"matrix={json.dumps(jobs(sys.argv[1]))}\n")
