// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IAllowlist } from './allowlist';

/**
 * The part of the browser `SanitizerConfig` dictionary that JupyterLab uses.
 */
export interface INativeConfig {
  readonly elements: readonly {
    readonly name: string;
    readonly attributes: readonly string[];
  }[];
  readonly attributes: readonly string[];
  readonly replaceWithChildrenElements: readonly string[];
  readonly processingInstructions: readonly string[];
  readonly comments: boolean;
  readonly dataAttributes: boolean;
}

/**
 * The elements that are removed with their content when they are not allowed.
 * sanitize-html also drops the text of the first five.
 */
export const REMOVED_ELEMENTS: readonly string[] = [
  'script',
  'style',
  'textarea',
  'option',
  'xmp',
  'embed',
  'frame',
  'iframe',
  'object',
  'template',
  // The constructor of the browser `Sanitizer` throws when asked to unwrap
  // `html`, and the parser never creates these three inside another element.
  'html',
  'head',
  'body'
];

/**
 * The other elements of the HTML specification, with the obsolete ones. They
 * are replaced with their children when they are not allowed.
 */
export const UNWRAPPED_ELEMENTS: readonly string[] = [
  'a',
  'abbr',
  'acronym',
  'address',
  'applet',
  'area',
  'article',
  'aside',
  'audio',
  'b',
  'base',
  'basefont',
  'bdi',
  'bdo',
  'bgsound',
  'big',
  'blink',
  'blockquote',
  'br',
  'button',
  'canvas',
  'caption',
  'center',
  'cite',
  'code',
  'col',
  'colgroup',
  'data',
  'datalist',
  'dd',
  'del',
  'details',
  'dfn',
  'dialog',
  'dir',
  'div',
  'dl',
  'dt',
  'em',
  'fieldset',
  'figcaption',
  'figure',
  'font',
  'footer',
  'form',
  'frameset',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'i',
  'img',
  'input',
  'ins',
  'isindex',
  'kbd',
  'keygen',
  'label',
  'legend',
  'li',
  'link',
  'listing',
  'main',
  'map',
  'mark',
  'marquee',
  'menu',
  'menuitem',
  'meta',
  'meter',
  'multicol',
  'nav',
  'nextid',
  'nobr',
  'noembed',
  'noframes',
  'noscript',
  'ol',
  'optgroup',
  'output',
  'p',
  'param',
  'picture',
  'plaintext',
  'pre',
  'progress',
  'q',
  'rb',
  'rp',
  'rt',
  'rtc',
  'ruby',
  's',
  'samp',
  'search',
  'section',
  'select',
  'slot',
  'small',
  'source',
  'spacer',
  'span',
  'strike',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'time',
  'title',
  'tr',
  'track',
  'tt',
  'u',
  'ul',
  'var',
  'video',
  'wbr'
];

/**
 * Convert an allowlist to a configuration of the browser `Sanitizer`. It lets
 * through `id`, `class`, `style` and URLs, which the post-pass must filter.
 */
export function toNativeConfig(allowlist: IAllowlist): INativeConfig {
  const { elementAttributes } = allowlist;
  const elements = new Set(allowlist.elements);
  const globalAttributes = new Set(allowlist.globalAttributes);
  if (allowlist.transforms.renameIdToDataJupyterId) {
    globalAttributes.add('id');
  }
  return {
    // The constructor throws on repeated names, also between the two lists.
    elements: Array.from(elements, name => ({
      name,
      attributes: Array.from(
        new Set(
          Object.prototype.hasOwnProperty.call(elementAttributes, name)
            ? elementAttributes[name]
            : []
        )
      ).filter(attribute => !globalAttributes.has(attribute))
    })),
    attributes: Array.from(globalAttributes),
    replaceWithChildrenElements: UNWRAPPED_ELEMENTS.filter(
      name => !elements.has(name)
    ),
    processingInstructions: [],
    comments: false,
    dataAttributes: false
  };
}
