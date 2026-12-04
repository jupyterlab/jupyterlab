/* -----------------------------------------------------------------------------
| Copyright (c) Jupyter Development Team.
| Distributed under the terms of the Modified BSD License.
|----------------------------------------------------------------------------*/

import { parseSyml, stringifySyml } from '@yarnpkg/parsers';
import fs from 'fs';
import path from 'path';
import semver from 'semver';
import { parseDescriptor, yarnLockHeader } from './update-staging-lock';
import { run } from './utils';

/**
 * A locked version of an npm package and the ranges that resolve to it.
 */
interface ILockedVersion {
  key: string;
  version: string;
  ranges: string[];
}

/**
 * A range of a package and the locked version that it resolves to now.
 */
interface IRequest {
  range: string;
  current: ILockedVersion;
}

/**
 * Deduplicate the yarn.lock file in a directory.
 *
 * `yarn dedupe` gives each range the highest locked version that satisfies it.
 * After it, `keepFewerVersions` removes the versions that other locked versions
 * can replace, as the `fewerHighest` strategy of yarn-berry-deduplicate does.
 */
export function deduplicate(cwd: string): void {
  const lockFile = path.join(cwd, 'yarn.lock');
  do {
    run('jlpm dedupe', { cwd });
  } while (keepFewerVersions(lockFile));
}

/**
 * Resolve the ranges of each package to as few locked versions as possible.
 *
 * For example, when `semver@7.8.5` is locked to 7.8.5 and `semver@^7.5.2`
 * to 7.8.6, both ranges get 7.8.5 and 7.8.6 leaves the lockfile.
 *
 * @returns Whether the lockfile changed.
 */
function keepFewerVersions(lockFile: string): boolean {
  const lock = parseSyml(fs.readFileSync(lockFile, 'utf-8'));
  const packages = new Map<string, ILockedVersion[]>();
  const skipped = new Set<string>();

  for (const [key, entry] of Object.entries(lock)) {
    if (key === '__metadata') {
      continue;
    }
    const resolution = parseDescriptor(entry.resolution);
    const descriptors = key.split(',').map(d => parseDescriptor(d.trim()));
    // Patches, aliases and workspaces do not have plain semver ranges.
    const isPlain =
      semver.valid(resolution.range) !== null &&
      descriptors.every(
        d => d.name === resolution.name && semver.validRange(d.range) !== null
      );
    if (!isPlain) {
      skipped.add(resolution.name);
      continue;
    }
    const versions = packages.get(resolution.name) ?? [];
    versions.push({
      key,
      version: entry.version,
      ranges: descriptors.map(d => d.range)
    });
    packages.set(resolution.name, versions);
  }

  let changed = false;
  for (const [name, versions] of packages) {
    if (versions.length < 2 || skipped.has(name)) {
      continue;
    }
    const requests: IRequest[] = versions.flatMap(current =>
      current.ranges.map(range => ({ range, current }))
    );
    const fits = (locked: ILockedVersion, request: IRequest) =>
      locked === request.current ||
      semver.satisfies(locked.version, request.range);

    // Keep the version that satisfies the most ranges, the highest on a tie.
    const count = new Map(
      versions.map(locked => [
        locked,
        requests.filter(r => semver.satisfies(locked.version, r.range)).length
      ])
    );
    const byCount = [...versions].sort(
      (a, b) =>
        count.get(b)! - count.get(a)! || semver.rcompare(a.version, b.version)
    );
    const kept = new Set(requests.map(r => byCount.find(v => fits(v, r))!));
    if (kept.size === versions.length) {
      continue;
    }

    // Give each range the highest kept version that satisfies it.
    const byVersion = [...kept].sort((a, b) =>
      semver.rcompare(a.version, b.version)
    );
    const ranges = new Map<ILockedVersion, string[]>();
    for (const request of requests) {
      const target = byVersion.find(v => fits(v, request))!;
      ranges.set(target, [...(ranges.get(target) ?? []), request.range]);
    }
    const entries = new Map(versions.map(v => [v, lock[v.key]]));
    for (const locked of versions) {
      delete lock[locked.key];
    }
    for (const [target, targetRanges] of ranges) {
      const key = [...new Set(targetRanges)]
        .sort()
        .map(range => `${name}@npm:${range}`)
        .join(', ');
      lock[key] = entries.get(target);
    }
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(lockFile, yarnLockHeader + stringifySyml(lock), {
      encoding: 'utf-8'
    });
  }
  return changed;
}

if (require.main === module) {
  deduplicate(process.cwd());
}
