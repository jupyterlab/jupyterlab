"""List the jobs of the "Integration Tests" matrix of the UI Tests workflow."""
# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import json
import sys

# browser, Playwright project, suite in the job name, shards, optional dependencies
SUITES = [
    ("chromium", "jupyterlab", "jupyterlab", 6, None),
    ("firefox", "jupyterlab-firefox", "jupyterlab", 6, None),
    ("chromium", "galata", "galata", 2, None),
    ("chromium", "documentation", "documentation", 2, "docs-screenshots"),
    ("chromium", "csp", "csp", 1, None),
    ("chromium", "memory-leak", "memory-leak", 2, None),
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
    for browser, project, suite, shards, optional_dependencies in SUITES:
        if not selected(project):
            continue
        for shard in range(1, shards + 1):
            job: dict[str, str | int] = {
                "browser": browser,
                "project": project,
                "suite": suite,
                "shard": shard,
                "shards": shards,
            }
            if optional_dependencies:
                job["optional_dependencies"] = optional_dependencies
            result.append(job)
    return result


if __name__ == "__main__":
    sys.stdout.write(f"matrix={json.dumps(jobs(sys.argv[1]))}\n")
