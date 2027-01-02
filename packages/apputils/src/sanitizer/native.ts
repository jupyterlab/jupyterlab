// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import type { IAllowlist } from './allowlist';
import { type IRules, PostPass, store } from './postpass';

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

/**
 * Get the rules for the options of a call, or null if the native engine cannot
 * apply them as sanitize-html does.
 */
export function withOptions(
  allowlist: IAllowlist,
  options: IRenderMime.ISanitizerOptions
): IRules | null {
  let rules: IRules = allowlist;
  for (const [key, value] of Object.entries<unknown>({ ...options })) {
    if (key === 'allowedTags' && Private.isListOf(value, Private.isString)) {
      if (Private.UNSUPPORTED_ELEMENTS.some(name => value.includes(name))) {
        return null;
      }
      rules = { ...rules, elements: value };
    } else if (
      key === 'allowedAttributes' &&
      Private.isRecordOf(value, Private.isAttributeList)
    ) {
      const { '*': globalAttributes = [], ...elementAttributes } = value;
      rules = {
        ...rules,
        // sanitize-html allows `class` when it has a list of class names.
        globalAttributes: [...globalAttributes, 'class'],
        elementAttributes
      };
    } else if (
      key === 'allowedStyles' &&
      Private.isRecordOf(value, Private.isCssRules)
    ) {
      const { '*': cssProperties, ...elementCssProperties } = value;
      // sanitize-html does not filter the styles of the other elements, and
      // the post-pass removes all custom properties.
      if (
        !cssProperties ||
        Object.values(value).some(properties =>
          Object.keys(properties).some(name => name.startsWith('--'))
        )
      ) {
        return null;
      }
      rules = { ...rules, cssProperties, elementCssProperties };
    } else {
      return null;
    }
  }
  return rules;
}

/**
 * Sanitizes HTML with the browser Sanitizer API.
 */
export class NativeEngine {
  /**
   * Create an engine, or return null if the browser does not support it. Throws
   * if the browser rejects the configuration.
   */
  static create(
    allowlist: IAllowlist,
    onDeprecatedClassName: (name: string) => void
  ): NativeEngine | null {
    const constructor: unknown = Reflect.get(window, 'Sanitizer');
    return Private.isSanitizerConstructor(constructor) &&
      Private.hasSetHTML(Element.prototype)
      ? new NativeEngine(allowlist, onDeprecatedClassName, constructor)
      : null;
  }

  private constructor(
    allowlist: IAllowlist,
    onDeprecatedClassName: (name: string) => void,
    Sanitizer: Private.ISanitizerConstructor
  ) {
    this._allowlist = allowlist;
    this._onDeprecatedClassName = onDeprecatedClassName;
    this._Sanitizer = Sanitizer;
    this._base = this._configure(allowlist);
  }

  /**
   * Sanitize an HTML string, or return null if the options are not supported.
   */
  toFragment(
    dirty: string,
    options: IRenderMime.ISanitizerOptions = {}
  ): DocumentFragment | null {
    const configuration = this._forOptions(options);
    const host = this._inert.createElement('div');
    const sanitizer = configuration && this._forInput(configuration, dirty);
    if (!configuration || !sanitizer || !Private.hasSetHTML(host)) {
      return null;
    }
    host.setHTML(dirty, { sanitizer });
    configuration.postPass.run(host);

    const fragment = document.createDocumentFragment();
    while (host.firstChild) {
      fragment.appendChild(host.firstChild);
    }
    return fragment;
  }

  private _forOptions(
    options: IRenderMime.ISanitizerOptions
  ): Private.IConfiguration | null {
    if (Object.keys(options).length === 0) {
      return this._base;
    }
    const rules = withOptions(this._allowlist, options);
    if (!rules) {
      return null;
    }
    const key = JSON.stringify(options, (_, value: unknown) =>
      value instanceof RegExp ? String(value) : value
    );
    let configuration = this._configurations.get(key);
    if (configuration === undefined) {
      try {
        configuration = this._configure(rules);
      } catch {
        configuration = null;
      }
      store(this._configurations, key, configuration, MAX_CACHED_SANITIZERS);
    }
    return configuration;
  }

  /**
   * Get a `Sanitizer` that also unwraps the unknown elements of the input, or
   * null if it cannot. The browser would remove them with their text.
   */
  private _forInput(
    { config, known, sanitizer, derived }: Private.IConfiguration,
    dirty: string
  ): object | null {
    const names = findUnknownElements(dirty, known);
    if (!names) {
      return null;
    }
    if (names.length === 0) {
      return sanitizer;
    }
    const key = names.join(' ');
    let result = derived.get(key);
    if (!result) {
      try {
        result = new this._Sanitizer({
          ...config,
          replaceWithChildrenElements: [
            ...config.replaceWithChildrenElements,
            ...names
          ]
        });
      } catch {
        result = sanitizer;
      }
      store(derived, key, result, MAX_CACHED_SANITIZERS);
    }
    return result;
  }

  private _configure(rules: IRules): Private.IConfiguration {
    const config = toNativeConfig(rules);
    return {
      config,
      known: new Set([
        ...rules.elements,
        ...UNWRAPPED_ELEMENTS,
        ...REMOVED_ELEMENTS,
        'svg',
        'math'
      ]),
      sanitizer: new this._Sanitizer(config),
      derived: new Map(),
      postPass: new PostPass(rules, this._inert, this._onDeprecatedClassName)
    };
  }

  private _allowlist: IAllowlist;
  private _onDeprecatedClassName: (name: string) => void;
  private _Sanitizer: Private.ISanitizerConstructor;
  // Nothing loads or runs in this document.
  private _inert = document.implementation.createHTMLDocument('');
  private _base: Private.IConfiguration;
  private _configurations = new Map<string, Private.IConfiguration | null>();
}

/**
 * Find the names of unknown elements, or give null if the native engine should
 * not unwrap them. It does not decide what is safe.
 */
export function findUnknownElements(
  html: string,
  known: ReadonlySet<string>
): string[] | null {
  const names = new Set<string>();
  let depth = 0;
  for (const [, slash, tag] of html.matchAll(
    /<(\/?)([a-z][^\t\n\f\r />]*)/gi
  )) {
    // The parser lowercases only the ASCII letters.
    const name = tag.replace(/[A-Z]+/g, letters => letters.toLowerCase());
    if (known.has(name)) {
      continue;
    }
    if (slash) {
      depth = Math.max(depth - 1, 0);
      continue;
    }
    names.add(name);
    depth++;
    if (
      names.size > MAX_UNKNOWN_ELEMENTS ||
      name.length > MAX_UNKNOWN_ELEMENT_LENGTH ||
      // Chromium takes quadratic time to unwrap nested elements.
      depth > MAX_UNKNOWN_ELEMENT_DEPTH ||
      // The parser replaces NUL, so the name would not match.
      name.includes('\0')
    ) {
      return null;
    }
  }
  return Array.from(names).sort();
}

const MAX_UNKNOWN_ELEMENTS = 100;
const MAX_UNKNOWN_ELEMENT_LENGTH = 100;
const MAX_UNKNOWN_ELEMENT_DEPTH = 1000;

const MAX_CACHED_SANITIZERS = 16;

/**
 * The namespace for module private data.
 */
namespace Private {
  /**
   * The elements that `allowedTags` cannot allow: the post-pass does not see
   * the content of the first three, and `setHTML()` always removes the others.
   */
  export const UNSUPPORTED_ELEMENTS: readonly string[] = [
    'template',
    'svg',
    'math',
    'script',
    'iframe',
    'frame',
    'object',
    'embed'
  ];

  export interface ISanitizerConstructor {
    new (config: INativeConfig): object;
  }

  export interface ISetHTML {
    setHTML(html: string, options: { sanitizer: object }): void;
  }

  export interface IConfiguration {
    readonly config: INativeConfig;
    readonly known: ReadonlySet<string>;
    readonly sanitizer: object;
    readonly derived: Map<string, object>;
    readonly postPass: PostPass;
  }

  /**
   * Whether a value is the `Sanitizer` constructor. Chrome 105 to 118 have an
   * older one without `get()`, which ignores this configuration.
   */
  export function isSanitizerConstructor(
    value: unknown
  ): value is ISanitizerConstructor {
    return typeof value === 'function' && 'get' in Object(value.prototype);
  }

  export function hasSetHTML(element: Element): element is Element & ISetHTML {
    return 'setHTML' in element && typeof element.setHTML === 'function';
  }

  export function isString(value: unknown): value is string {
    return typeof value === 'string';
  }

  export function isListOf<T>(
    value: unknown,
    isItem: (item: unknown) => item is T
  ): value is T[] {
    return Array.isArray(value) && value.every(isItem);
  }

  export function isRecordOf<T>(
    value: unknown,
    isItem: (item: unknown) => item is T
  ): value is Record<string, T> {
    return (
      typeof value === 'object' &&
      value !== null &&
      Object.values(value).every(isItem)
    );
  }

  // `Sanitizer` takes wildcards as literal names, and `setHTML()` always
  // removes event handlers.
  export function isAttributeList(value: unknown): value is string[] {
    return (
      isListOf(value, isString) &&
      !value.some(name => name.includes('*') || /^on/i.test(name))
    );
  }

  export function isCssRules(
    value: unknown
  ): value is Record<string, RegExp[]> {
    return isRecordOf(value, (item): item is RegExp[] =>
      isListOf(item, (pattern): pattern is RegExp => pattern instanceof RegExp)
    );
  }
}
