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


def jobs(skip_firefox: bool) -> list[dict[str, str | int]]:
    """Return the matrix entries, without the Firefox jobs if asked."""
    result: list[dict[str, str | int]] = []
    for browser, project, suite, shards, optional_dependencies in SUITES:
        # Firefox repeats the tests of Chromium without comparing snapshots
        if skip_firefox and browser == "firefox":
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
    # The argument is "true" for a draft pull request in a repository that saves runner time
    skip_firefox = len(sys.argv) > 1 and sys.argv[1] == "true"
    sys.stdout.write(f"matrix={json.dumps(jobs(skip_firefox))}\n")
