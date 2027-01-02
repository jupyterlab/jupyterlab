// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IAllowlist } from './allowlist';

export type CssRules = Readonly<Record<string, readonly RegExp[]>>;

/**
 * An allowlist whose CSS properties can differ per element.
 */
export interface IRules extends IAllowlist {
  readonly elementCssProperties?: Readonly<Record<string, CssRules>>;
}

/**
 * Applies the rules that the browser Sanitizer API cannot express. The elements
 * must belong to a document that loads and runs nothing.
 */
export class PostPass {
  constructor(
    rules: IRules,
    document: Document,
    onDeprecatedClassName: (name: string) => void = () => undefined
  ) {
    this._rules = rules;
    this._document = document;
    this._onDeprecatedClassName = onDeprecatedClassName;
  }

  /**
   * Filter the descendants of an element in place.
   */
  run(host: Element): void {
    const { classNames, transforms, urlAttributes } = this._rules;

    for (const element of host.querySelectorAll('[class]')) {
      Private.update(element, 'class', value => {
        const kept = filterClassNames(value, classNames);
        this._reportDeprecated(kept);
        return kept;
      });
    }
    for (const element of host.querySelectorAll('[style]')) {
      const filter = this._styleFilter(element);
      Private.update(element, 'style', value => filter.filter(value));
    }
    for (const attribute of urlAttributes) {
      for (const element of host.querySelectorAll(`[${attribute}]`)) {
        const schemes = this._allowedSchemes(element);
        Private.update(element, attribute, value =>
          hasDisallowedScheme(value, schemes) ? '' : value
        );
      }
    }
    if (transforms.renameIdToDataJupyterId) {
      for (const element of host.querySelectorAll('[id]')) {
        const id = Private.getAttribute.call(element, 'id') ?? '';
        Private.removeAttribute.call(element, 'id');
        this._setIfAllowed(element, 'data-jupyter-id', id);
      }
    }
    for (const element of host.querySelectorAll('a')) {
      this._setIfAllowed(element, 'rel', transforms.anchorRel);
    }
    if (transforms.disableInputs) {
      for (const element of host.querySelectorAll('input')) {
        this._setIfAllowed(element, 'disabled', 'disabled');
      }
    }
  }

  private _setIfAllowed(element: Element, name: string, value: string): void {
    const { elementAttributes, globalAttributes } = this._rules;
    if (
      globalAttributes.includes(name) ||
      Private.own(elementAttributes, Private.localName(element))?.includes(name)
    ) {
      Private.setAttribute.call(element, name, value);
    }
  }

  private _allowedSchemes(element: Element): readonly string[] {
    const { allowedSchemes, extraSchemesByElement } = this._rules;
    const extra = Private.own(
      extraSchemesByElement,
      Private.localName(element)
    );
    return extra ? [...allowedSchemes, ...extra] : allowedSchemes;
  }

  private _styleFilter(element: Element): StyleFilter {
    const { cssProperties, elementCssProperties = {} } = this._rules;
    const name = Private.localName(element);
    const specific = Private.own(elementCssProperties, name);
    const key = specific ? name : '*';
    let filter = this._styleFilters.get(key);
    if (!filter) {
      filter = new StyleFilter(
        specific ? [cssProperties, specific] : [cssProperties],
        this._document
      );
      this._styleFilters.set(key, filter);
    }
    return filter;
  }

  private _reportDeprecated(value: string): void {
    for (const name of this._rules.deprecatedClassNames) {
      if (value.includes(name) && value.split(/\s+/).includes(name)) {
        this._onDeprecatedClassName(name);
      }
    }
  }

  private _rules: IRules;
  private _document: Document;
  private _onDeprecatedClassName: (name: string) => void;
  private _styleFilters = new Map<string, StyleFilter>();
}

/**
 * Keep the allowed class names, as `filterClasses()` of sanitize-html does.
 */
export function filterClassNames(
  value: string,
  allowed: readonly (string | RegExp)[]
): string {
  return value
    .split(/\s+/)
    .filter(name =>
      allowed.some(rule =>
        typeof rule === 'string' ? rule === name : rule.test(name)
      )
    )
    .join(' ');
}

/**
 * Whether a URL has a scheme that is not allowed, as `naughtyHref()` of
 * sanitize-html: control characters, spaces and HTML comments do not hide it.
 */
export function hasDisallowedScheme(
  url: string,
  allowedSchemes: readonly string[]
): boolean {
  let cleaned = url.replace(/[^\u0021-\uffff]+/g, '');
  for (;;) {
    const start = cleaned.indexOf('<!--');
    const end = start < 0 ? -1 : cleaned.indexOf('-->', start + 4);
    if (end < 0) {
      break;
    }
    cleaned = cleaned.slice(0, start) + cleaned.slice(end + 3);
  }
  const scheme = /^([a-z][a-z0-9.\-+]*):/i.exec(cleaned)?.[1];
  return scheme !== undefined && !allowedSchemes.includes(scheme.toLowerCase());
}

/**
 * Store a value in a cache, and clear the cache first when it is full.
 *
 * Removing only the oldest entry is slow in Firefox, where each `keys()` iterator
 * that is not yet garbage collected slows down `delete()`.
 */
export function store<T>(
  cache: Map<string, T>,
  key: string,
  value: T,
  maxSize: number
): void {
  if (cache.size >= maxSize) {
    cache.clear();
  }
  cache.set(key, value);
}

const MAX_CACHED_STYLES = 1000;
const MAX_CACHED_STYLE_LENGTH = 1000;

// Browsers keep the text of values with a substitution function, so its name can
// have escapes.
const SUBSTITUTION = /(?:var|env|attr)\(|\\[^"'(\\]*\(/i;

/**
 * Filters `style` values as the browser parses them, not as text.
 */
class StyleFilter {
  constructor(rules: readonly CssRules[], document: Document) {
    this._style = document.createElement('div').style;
    this._scratch = document.createElement('div').style;
    for (const properties of rules) {
      for (const [property, patterns] of Object.entries(properties)) {
        this._addRule(property, patterns);
        if (property === 'border') {
          // `border` resets `border-image`, which is not allowed on its own.
          this._addRule('border-image', [/^none$/]);
        }
      }
    }
  }

  filter(value: string): string {
    let filtered = this._cache.get(value);
    if (filtered === undefined) {
      filtered = this._filter(value);
      if (value.length <= MAX_CACHED_STYLE_LENGTH) {
        store(this._cache, value, filtered, MAX_CACHED_STYLES);
      }
    }
    return filtered;
  }

  private _filter(value: string): string {
    const style = this._style;
    style.cssText = value;
    const accepted = new Map<Private.ICssRule, boolean>();
    const accepts = (rule: Private.ICssRule) => {
      let result = accepted.get(rule);
      if (result === undefined) {
        result = this._accepts(rule);
        accepted.set(rule, result);
      }
      return result;
    };
    // A shorthand needs all of its longhands: check all before removing any.
    const rejected = Array.from(style).filter(
      longhand => !this._rules.get(longhand)?.some(accepts)
    );
    for (const longhand of rejected) {
      style.removeProperty(longhand);
    }
    return style.cssText;
  }

  private _accepts({ property, longhands, patterns }: Private.ICssRule) {
    const style = this._style;
    const isShorthand = longhands.length > 1;
    // Chromium gives an empty value for `border: none`. The comparison below
    // rejects any other shorthand without a value.
    const value =
      style.getPropertyValue(property) || (isShorthand ? 'none' : '');
    if (
      !value ||
      SUBSTITUTION.test(value) ||
      !patterns.some(pattern => pattern.test(value))
    ) {
      return false;
    }
    if (!isShorthand) {
      return true;
    }
    // Chromium can leave a longhand out of the value, such as `grid-auto-rows`
    // out of `grid`, so check that the value stands for all of them.
    const scratch = this._scratch;
    scratch.cssText = '';
    scratch.setProperty(property, value);
    return longhands.every(longhand => {
      const kept = style.getPropertyValue(longhand);
      return kept !== '' && kept === scratch.getPropertyValue(longhand);
    });
  }

  private _addRule(property: string, patterns: readonly RegExp[]): void {
    if (property.startsWith('--')) {
      return;
    }
    const longhands = Private.longhands(property, this._scratch);
    const rule = { property, longhands, patterns };
    for (const longhand of longhands) {
      const rules = this._rules.get(longhand) ?? [];
      // Try the rule of the longhand itself first, which is the fastest one.
      this._rules.set(
        longhand,
        longhands.length > 1 ? [...rules, rule] : [rule, ...rules]
      );
    }
  }

  private _style: CSSStyleDeclaration;
  private _scratch: CSSStyleDeclaration;
  private _rules = new Map<string, Private.ICssRule[]>();
  private _cache = new Map<string, string>();
}

/**
 * The namespace for module private data.
 */
namespace Private {
  export interface ICssRule {
    readonly property: string;
    readonly longhands: readonly string[];
    readonly patterns: readonly RegExp[];
  }

  // The controls of a form can hide its `Element` members, so use the prototype.
  export const { getAttribute, removeAttribute, setAttribute } =
    Element.prototype;

  export function localName(element: Element): string {
    return Reflect.get(Element.prototype, 'localName', element);
  }

  /**
   * Update an attribute, or remove it if the new value is empty.
   */
  export function update(
    element: Element,
    name: string,
    fn: (value: string) => string
  ): void {
    const value = getAttribute.call(element, name) ?? '';
    const updated = fn(value);
    if (!updated) {
      removeAttribute.call(element, name);
    } else if (updated !== value) {
      setAttribute.call(element, name, updated);
    }
  }

  export function own<T>(
    record: Readonly<Record<string, T>>,
    key: string
  ): T | undefined {
    return Object.prototype.hasOwnProperty.call(record, key)
      ? record[key]
      : undefined;
  }

  /**
   * Get the longhands of a CSS property, or none if it is not supported.
   */
  export function longhands(
    property: string,
    scratch: CSSStyleDeclaration
  ): readonly string[] {
    let names = expanded.get(property);
    if (!names) {
      scratch.cssText = '';
      scratch.setProperty(property, 'initial');
      names = Array.from(scratch);
      expanded.set(property, names);
    }
    return names;
  }

  const expanded = new Map<string, readonly string[]>();
}
