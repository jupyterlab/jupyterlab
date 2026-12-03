// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

/**
 * Merge the sources into the target, in order, as lodash `merge` does for
 * JSON values.
 *
 * Objects and arrays merge key by key, and an `undefined` value does not
 * replace a value that the target already has.
 *
 * @returns the target.
 */
export function mergeJSON<T extends object>(
  target: T,
  ...sources: unknown[]
): T {
  for (const source of sources) {
    if (isMergeable(source)) {
      mergeInto(target, source);
    }
  }
  return target;
}

function isMergeable(value: unknown): value is object {
  return value !== null && typeof value === 'object';
}

function mergeInto(target: object, source: object): object {
  for (const key of Object.keys(source)) {
    // lodash skips this key too, so a source cannot replace a prototype
    if (key === '__proto__') {
      continue;
    }
    const value: unknown = Reflect.get(source, key);
    const current: unknown = Reflect.get(target, key);
    if (Array.isArray(value)) {
      const base = Array.isArray(current) ? current : [];
      Reflect.set(target, key, mergeInto(base, value));
    } else if (isMergeable(value)) {
      const base = isMergeable(current) ? current : {};
      Reflect.set(target, key, mergeInto(base, value));
    } else if (value !== undefined || !(key in target)) {
      Reflect.set(target, key, value);
    }
  }
  return target;
}
