// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import sanitize from 'sanitize-html';
import type { IAllowlist } from './allowlist';

/**
 * Convert an allowlist to sanitize-html options.
 *
 * The options hold copies of the allowlist arrays, so that sanitize-html never
 * gets the shared ones.
 */
export function toLegacyOptions(allowlist: IAllowlist): sanitize.IOptions {
  const { transforms } = allowlist;
  return {
    allowedTags: [...allowlist.elements],
    allowedAttributes: {
      '*': [...allowlist.globalAttributes],
      ...Private.copyValues(allowlist.elementAttributes)
    },
    allowedStyles: {
      '*': Private.copyValues(allowlist.cssProperties)
    },
    transformTags: {
      // Set the "rel" attribute for <a> tags to "nofollow".
      a: sanitize.simpleTransform('a', { rel: transforms.anchorRel }),
      // Set the "disabled" attribute for <input> tags.
      ...(transforms.disableInputs
        ? { input: sanitize.simpleTransform('input', { disabled: 'disabled' }) }
        : {}),
      // Replace "id" attribute by "data-jupyter-id" if "id" is not allowed.
      ...(transforms.renameIdToDataJupyterId
        ? {
            '*': function (tagName: string, attribs: sanitize.Attributes) {
              if (attribs.id !== undefined) {
                attribs['data-jupyter-id'] = attribs.id;
                delete attribs.id;
              }
              return {
                tagName,
                attribs: {
                  ...attribs
                }
              };
            }
          }
        : {})
    },
    allowedSchemes: [...allowlist.allowedSchemes],
    allowedSchemesByTag: Private.mapValues(
      allowlist.extraSchemesByElement,
      extra => [...allowlist.allowedSchemes, ...extra]
    ),
    allowedSchemesAppliedToAttributes: [...allowlist.urlAttributes]
  };
}

/**
 * The namespace for module private data.
 */
namespace Private {
  /**
   * Map the values of a record, keeping its key order.
   */
  export function mapValues<T, U>(
    record: Readonly<Record<string, T>>,
    fn: (value: T) => U
  ): Record<string, U> {
    const result: Record<string, U> = {};
    for (const [key, value] of Object.entries(record)) {
      result[key] = fn(value);
    }
    return result;
  }

  /**
   * Copy the arrays of a record.
   */
  export function copyValues<T>(
    record: Readonly<Record<string, readonly T[]>>
  ): Record<string, T[]> {
    return mapValues(record, values => [...values]);
  }
}
