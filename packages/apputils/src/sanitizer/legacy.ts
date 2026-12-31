// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import sanitize from 'sanitize-html';
import type { IAllowlist } from './allowlist';

/**
 * Convert an allowlist to sanitize-html options.
 *
 * The options hold copies of the allowlist arrays, so that sanitize-html never
 * gets the shared ones. `onDeprecatedClassName` gets each deprecated class name
 * of an element as it is sanitized.
 */
export function toLegacyOptions(
  allowlist: IAllowlist,
  onDeprecatedClassName: (name: string) => void = () => undefined
): sanitize.IOptions {
  const { transforms } = allowlist;
  return {
    allowedTags: [...allowlist.elements],
    allowedAttributes: {
      '*': [...allowlist.globalAttributes],
      ...Private.copyValues(allowlist.elementAttributes)
    },
    allowedClasses: {
      '*': [...allowlist.classNames]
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
      '*': (tagName: string, attribs: sanitize.Attributes) => {
        // Replace "id" attribute by "data-jupyter-id" if "id" is not allowed.
        if (transforms.renameIdToDataJupyterId && attribs.id !== undefined) {
          attribs['data-jupyter-id'] = attribs.id;
          delete attribs.id;
        }
        if (attribs.class !== undefined) {
          for (const name of attribs.class.split(/\s+/)) {
            if (allowlist.deprecatedClassNames.includes(name)) {
              onDeprecatedClassName(name);
            }
          }
        }
        return {
          tagName,
          attribs: {
            ...attribs
          }
        };
      }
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
 * Parse sanitized HTML to nodes of the page document.
 */
export function toFragment(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  const fragment = document.createDocumentFragment();
  fragment.appendChild(template.content);
  return fragment;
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
