// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
import type MermaidType from 'mermaid';
import type { MermaidConfig } from 'mermaid';
import type MermaidElkType from '@mermaid-js/layout-elk';

import { PromiseDelegate } from '@lumino/coreutils';
import { type ISignal, Signal } from '@lumino/signaling';

import { type IChangedArgs, LruCache } from '@jupyterlab/coreutils';

import type { IThemeManager } from '@jupyterlab/apputils';

import type { IMermaidManager } from './tokens';
import {
  DETAILS_CLASS,
  MERMAID_CLASS,
  MERMAID_CODE_CLASS,
  MERMAID_DARK_THEME,
  MERMAID_DEFAULT_THEME,
  RE_DEFAULT_RENDERER,
  SUMMARY_CLASS,
  WARNING_CLASS
} from './tokens';

/**
 * The class of Markdown rendered by `@jupyterlab/rendermime`.
 */
const RENDERED_MARKDOWN_CLASS = 'jp-RenderedMarkdown';

/**
 * The prefix of the class that records the mermaid theme of a drawn diagram.
 *
 * A class, unlike a data attribute, is kept when Markdown is sanitized.
 */
const THEME_CLASS_PREFIX = 'jp-mod-mermaidTheme-';

/**
 * A mermaid diagram manager with cache.
 */
export class MermaidManager implements IMermaidManager {
  protected _diagrams: LruCache<string, HTMLElement>;
  protected _themes: IThemeManager | null;

  constructor(options: MermaidManager.IOptions = {}) {
    this._diagrams = new LruCache({ maxSize: options.maxCacheSize ?? null });
    this._svgs = new LruCache({ maxSize: options.maxCacheSize ?? null });
    this._themes = options.themes ?? null;

    // handle reacting to themes
    if (options.themes) {
      Private.initThemes(options.themes || null);
      options.themes.themeChanged.connect(this.initialize, this);
    }
  }

  /**
   * Post-process to ensure mermaid diagrams contain only valid SVG and XHTML.
   */
  static cleanMermaidSvg(svg: string): string {
    svg = svg.replace(Private.RE_VOID_ELEMENT, Private.replaceVoidElement);
    return `${Private.SVG_XML_HEADER}${svg}`;
  }

  /**
   * A signal emitted when the theme changes or mermaid is re-initialized.
   */
  get themeChanged(): ISignal<this, void> {
    return this._themeChanged;
  }

  /**
   * Whether the manager is disposed.
   */
  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Dispose of the resources held by the manager.
   */
  dispose(): void {
    if (this._isDisposed) {
      return;
    }
    this._isDisposed = true;
    this._observer?.disconnect();
    this._observer = null;
    Signal.clearData(this);
    this._diagrams.clear();
    this._svgs.clear();
  }

  /**
   * Refresh the mermaid diagrams in rendered Markdown in the document (or within the specified root element).
   *
   * `RenderedMermaid` widgets redraw themselves when `themeChanged` is emitted.
   */
  async refreshDiagrams(root?: ParentNode): Promise<void> {
    if (typeof document === 'undefined') {
      return;
    }
    const currentRefreshId = this._refreshId;
    const parent = root ?? document;
    const nodes: HTMLElement[] = [];
    if (
      parent instanceof HTMLElement &&
      parent.classList.contains(MERMAID_CLASS)
    ) {
      nodes.push(parent);
    }
    nodes.push(
      ...Array.from(
        parent.querySelectorAll<HTMLElement>(
          `.${RENDERED_MARKDOWN_CLASS} .${MERMAID_CLASS}`
        )
      )
    );

    for (const node of nodes) {
      if (this._isDisposed || this._refreshId !== currentRefreshId) {
        return;
      }
      const code = node.querySelector(`.${MERMAID_CODE_CLASS}`);
      if (!code || !code.textContent) {
        continue;
      }
      try {
        const figure = await this.renderFigure(code.textContent);
        if (this._isDisposed || this._refreshId !== currentRefreshId) {
          return;
        }
        const children = Array.from(figure.childNodes).map(child =>
          child.cloneNode(true)
        );
        node.replaceChildren(...children);
        Private.setDrawnTheme(node, Private.uiTheme());
        if (figure.classList.contains(WARNING_CLASS)) {
          node.classList.add(WARNING_CLASS);
        } else {
          node.classList.remove(WARNING_CLASS);
        }
      } catch {
        // Continue refreshing other diagrams if one fails
      }
    }
  }

  /**
   * Handle (re)-initializing mermaid based on external values.
   */
  initialize(
    sender?: IThemeManager,
    args?: IChangedArgs<string, string | null>
  ): void {
    this._diagrams.clear();
    this._svgs.clear();
    this._generation++;
    Private.initMermaid();
    // The theme manager also reloads the current theme on every change of its
    // settings, such as a font size change, which does not affect the diagrams.
    if (args && args.oldValue === args.newValue) {
      return;
    }
    this._refreshId++;
    this._themeChanged.emit();
    void this.refreshDiagrams();
    // Diagrams that are not in the document now, such as in a Markdown cell
    // in edit mode, are redrawn when they are added to it again.
    if (this._hasDrawn) {
      this._observeDocument();
    }
  }

  /**
   * Get the underlying, potentially un-initialized mermaid module.
   */
  async getMermaid(): Promise<typeof MermaidType> {
    return await Private.ensureMermaid();
  }

  /**
   * Get the version of the currently-loaded mermaid module
   */
  getMermaidVersion(): string | null {
    return Private.version();
  }

  /**
   * Get a pre-cached mermaid figure.
   *
   * This primarily exists for the needs of `marked`, which supports async node
   * visitors, but not async rendering.
   */
  getCachedFigure(text: string): HTMLElement | null {
    return this._diagrams.get(text);
  }

  /**
   * Attempt a raw rendering of mermaid to an SVG string, extracting some metadata.
   */
  async renderSvg(
    text: string,
    options: IMermaidManager.IRenderOptions = {}
  ): Promise<IMermaidManager.IRenderInfo> {
    const _mermaid = await this.getMermaid();
    await Private.ensureRenderers(text);

    const cached = this._svgs.get(
      `${options.theme ?? Private.uiTheme()}\n${text}`
    );
    if (cached) {
      return cached;
    }

    // An id that depends only on the source keeps a stored SVG the same in
    // every session, whatever the order of renders.
    const id = `jp-mermaid-${Private.hash(text)}`;
    const generation = this._generation;

    // Mermaid writes many configuration values from the diagram into its
    // style sheet without checking them. Mermaid 13 resolves the config
    // itself: `prepare` parses the text and returns the config it will render
    // with, keeping the keys that reach its style sheet for the integrator.
    const prepared = await _mermaid.prepare(text);
    if (Private.hasUnsafeConfig(prepared.config)) {
      throw new Error(Private.UNSAFE_CONFIG_MESSAGE);
    }

    // create temporary element into which to render
    const el = document.createElement('div');
    // Mermaid needs the element in the document to measure text, but the
    // diagram is untrusted: keep its content from being shown, receiving
    // input or being positioned outside this element.
    el.setAttribute('inert', '');
    el.style.contain = 'strict';
    // A style sheet in the element applies to the whole page. The observer
    // runs before the browser next draws the page or handles input.
    let hasUnscopedStyle = false;
    const observer = new MutationObserver(() => {
      for (const style of Array.from(el.querySelectorAll('style'))) {
        if (!style.sheet || !Private.isScoped(style.sheet.cssRules, `#${id}`)) {
          style.remove();
          hasUnscopedStyle = true;
        }
      }
      // Mermaid waits for the images of labels, and browsers do not load a
      // lazy image in an element without a size.
      for (const image of Array.from(el.querySelectorAll('img[loading]'))) {
        image.removeAttribute('loading');
      }
    });
    observer.observe(el, {
      childList: true,
      characterData: true,
      subtree: true
    });
    document.body.appendChild(el);
    try {
      const rendered = await Private.render(
        _mermaid,
        id,
        text,
        el,
        options.theme
      );
      if (hasUnscopedStyle) {
        throw new Private.UnscopedStyleError();
      }
      const svg = MermaidManager.cleanMermaidSvg(rendered.svg);

      const parser = new DOMParser();
      const doc = parser.parseFromString(svg, 'image/svg+xml');

      const info: IMermaidManager.IRenderInfo = { text, svg };
      const svgEl = doc.querySelector('svg');
      const { maxWidth } = svgEl?.style || {};
      info.width = maxWidth ? parseFloat(maxWidth) : null;
      const firstTitle = doc.querySelector('title');
      const firstDesc = doc.querySelector('desc');
      if (firstTitle) {
        info.accessibleTitle = firstTitle.textContent;
      }
      if (firstDesc) {
        info.accessibleDescription = firstDesc.textContent;
      }
      // `initialize()` cleared the cache during the render, which may have
      // used the configuration from before it.
      if (generation === this._generation) {
        this._svgs.set(`${rendered.theme}\n${text}`, info);
      }
      return info;
    } finally {
      observer.disconnect();
      el.remove();
    }
  }

  /**
   * Provide and cache a fully-rendered element, checking the cache first.
   */
  async renderFigure(text: string): Promise<HTMLElement> {
    // bail if already cached
    let output: HTMLElement | null = this._diagrams.get(text);

    if (output != null) {
      return output;
    }

    const generation = this._generation;

    let className = MERMAID_CLASS;

    let result: HTMLElement;

    // the element that will be returned
    output = document.createElement('div');
    output.className = className;

    try {
      const response = await this.renderSvg(text);
      result = this.makeMermaidFigure(response);
    } catch (err) {
      output.classList.add(WARNING_CLASS);
      result = await this.makeMermaidError(
        text,
        err instanceof Private.UnscopedStyleError ? err.message : ''
      );
    }

    let version = this.getMermaidVersion();

    if (version) {
      result.dataset.jpMermaidVersion = version;
    }

    output.appendChild(result);

    // The theme changed during the render: draw the diagram again in it.
    if (generation !== this._generation) {
      return this.renderFigure(text);
    }

    Private.setDrawnTheme(output, Private.uiTheme());
    this._hasDrawn = true;

    // update the cache for use when rendering synchronously
    this._diagrams.set(text, output);

    return output;
  }

  /**
   * Provide a code block with the mermaid source.
   */
  makeMermaidCode(text: string): HTMLElement {
    // append the source
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.innerText = text;
    pre.appendChild(code);
    code.className = MERMAID_CODE_CLASS;
    code.textContent = text;
    return pre;
  }

  /**
   * Get the parser message element from a failed parse.
   *
   * This shows `reason` if the text is successfully parsed.
   */
  async makeMermaidError(text: string, reason = ''): Promise<HTMLElement> {
    const _mermaid = await this.getMermaid();
    let errorMessage = reason;
    try {
      const prepared = await _mermaid.prepare(text);
      if (Private.hasUnsafeConfig(prepared.config)) {
        errorMessage = Private.UNSAFE_CONFIG_MESSAGE;
      }
    } catch (err) {
      errorMessage = `${err}`;
    }

    const result = document.createElement('details');
    result.className = DETAILS_CLASS;
    const summary = document.createElement('summary');
    summary.className = SUMMARY_CLASS;
    summary.appendChild(this.makeMermaidCode(text));
    result.appendChild(summary);

    const warning = document.createElement('pre');
    warning.innerText = errorMessage;
    result.appendChild(warning);
    return result;
  }

  /**
   * Extract extra attributes to add to a generated figure.
   */
  makeMermaidFigure(info: IMermaidManager.IRenderInfo): HTMLElement {
    const figure = document.createElement('figure');
    const img = document.createElement('img');

    figure.appendChild(img);
    img.src = `data:image/svg+xml,${encodeURIComponent(info.svg)}`;

    // add dimension information
    const { width } = info;
    if (width !== undefined && width !== null && width !== 0) {
      img.width = width;
    }

    // add accessible alt title
    if (info.accessibleTitle) {
      img.setAttribute('alt', info.accessibleTitle);
    }

    figure.appendChild(this.makeMermaidCode(info.text));

    // add accessible caption, with fallback to raw mermaid source
    if (info.accessibleDescription) {
      const caption = document.createElement('figcaption');
      caption.className = 'jp-sr-only';
      caption.textContent = info.accessibleDescription;
      figure.appendChild(caption);
    }

    return figure;
  }

  /**
   * Redraw diagrams drawn in another theme when their Markdown is added to
   * the document again.
   */
  private async _onDomChanged(records: MutationRecord[]): Promise<void> {
    if (this._isDisposed) {
      return;
    }
    const selector = Private.staleDiagramSelector(Private.uiTheme());
    const stale = new Set<HTMLElement>();
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (!(node instanceof HTMLElement)) {
          continue;
        }
        if (node.matches(selector)) {
          stale.add(node);
        }
        for (const diagram of Array.from(
          node.querySelectorAll<HTMLElement>(selector)
        )) {
          stale.add(diagram);
        }
      }
    }
    for (const diagram of stale) {
      if (this._isDisposed) {
        return;
      }
      // The diagram may have been removed again since it was added.
      if (diagram.isConnected) {
        await this.refreshDiagrams(diagram);
      }
    }
  }

  /**
   * Start redrawing diagrams drawn in another theme when their Markdown is
   * added to the document again.
   */
  private _observeDocument(): void {
    if (this._isDisposed || this._observer || typeof document === 'undefined') {
      return;
    }
    this._observer = new MutationObserver(records => {
      void this._onDomChanged(records);
    });
    this._observer.observe(document.body, { childList: true, subtree: true });
  }

  private _themeChanged = new Signal<this, void>(this);
  private _isDisposed = false;
  private _generation = 0;
  private _refreshId = 0;
  private _hasDrawn = false;
  private _observer: MutationObserver | null = null;
  private _svgs: LruCache<string, IMermaidManager.IRenderInfo>;
}

/**
 * A namespace for implementation-specific details of this mermaid manager.
 */
export namespace MermaidManager {
  /**
   * Initialization options for the mermaid manager.
   */
  export interface IOptions {
    maxCacheSize?: number | null;
    themes?: IThemeManager | null;
  }
}

/**
 * A namespace for global, private mermaid data.
 */
namespace Private {
  let _themes: IThemeManager | null = null;
  let _mermaid: typeof MermaidType | null = null;
  let _mermaidElk: typeof MermaidElkType | null = null;
  let _loading: PromiseDelegate<typeof MermaidType> | null = null;
  let _loadingElk: PromiseDelegate<typeof MermaidElkType> | null = null;
  let _rendering: Promise<unknown> = Promise.resolve();
  let _version: string | null = null;

  /**
   * Characters that can change the structure of the style sheet that Mermaid
   * writes a configuration value into. Mermaid's CSS compiler reads strings
   * and escapes differently from browsers, so quotes and backslashes count.
   */
  const UNSAFE_CONFIG_CHARS = /[{}"'\\]/;

  /**
   * Keys that Mermaid 13 keeps for the integrator alone, because it writes
   * them into its style sheet. A diagram cannot set them, so the value they
   * have in a resolved config is the one we passed, which may hold a quote.
   */
  const INTEGRATOR_ONLY_CSS_KEYS = ['fontFamily', 'altFontFamily'];

  export const UNSAFE_CONFIG_MESSAGE =
    'Values in the diagram configuration must not contain { } " \' or \\';

  /**
   * Whether a diagram configuration has a key or value with an unsafe character.
   */
  export function hasUnsafeConfig(value: unknown): boolean {
    if (typeof value === 'string') {
      return UNSAFE_CONFIG_CHARS.test(value);
    }
    if (value !== null && typeof value === 'object') {
      return Object.entries(value).some(
        ([key, item]) =>
          UNSAFE_CONFIG_CHARS.test(key) ||
          (!INTEGRATOR_ONLY_CSS_KEYS.includes(key) && hasUnsafeConfig(item))
      );
    }
    return false;
  }

  /**
   * The error for a diagram whose style sheet has a rule that is not limited
   * to the diagram.
   */
  export class UnscopedStyleError extends Error {
    constructor() {
      super('The styles of the diagram must not apply outside of the diagram');
    }
  }

  /**
   * Whether a selector starts with the ID selector `scope`, which limits it
   * to that element, its descendants and the siblings after it.
   */
  function startsWithScope(selector: string, scope: string): boolean {
    if (!selector.startsWith(scope)) {
      return false;
    }
    // `#a1` is not the start of `#a12` or `#a1\.b`
    const next = selector.charAt(scope.length);
    const isAscii = (next.codePointAt(0) ?? 0) < 128;
    return isAscii && !/[-\w\\]/.test(next);
  }

  /**
   * Whether every rule, as the browser read it, is limited to the element
   * that the ID selector `scope` matches.
   *
   * Mermaid limits its rules with a CSS compiler that reads some values
   * differently from browsers, so the text of the style sheet does not show
   * which rules the browser applies.
   */
  export function isScoped(rules: CSSRuleList, scope: string): boolean {
    return Array.from(rules).every(rule => {
      if (rule instanceof CSSStyleRule) {
        // Unread arguments of `:is()` stay in the text as written, so
        // brackets and quotes do not show which commas are nested.
        const selectors = rule.selectorText.split(',');
        if (
          !selectors.every(selector => startsWithScope(selector.trim(), scope))
        ) {
          return false;
        }
      } else if ('keyText' in rule) {
        // a step of `@keyframes`
        return true;
      } else if (!('cssRules' in rule)) {
        // a rule for the whole page, such as `@import` or `@font-face`
        return false;
      }
      const nested = (rule as CSSGroupingRule).cssRules as
        | CSSRuleList
        | undefined;
      return !nested || isScoped(nested, scope);
    });
  }

  /**
   * Cache a reference to the theme manager.
   */
  export function initThemes(themes: IThemeManager | null) {
    _themes = themes;
  }

  /**
   * Record the mermaid theme a diagram was drawn in.
   */
  export function setDrawnTheme(
    node: HTMLElement,
    theme: MermaidConfig['theme']
  ): void {
    for (const name of Array.from(node.classList)) {
      if (name.startsWith(THEME_CLASS_PREFIX)) {
        node.classList.remove(name);
      }
    }
    node.classList.add(`${THEME_CLASS_PREFIX}${theme}`);
  }

  /**
   * Get a selector of diagrams in rendered Markdown drawn in another theme.
   */
  export function staleDiagramSelector(theme: MermaidConfig['theme']): string {
    return (
      `.${RENDERED_MARKDOWN_CLASS} .${MERMAID_CLASS}` +
      `[class*="${THEME_CLASS_PREFIX}"]:not(.${THEME_CLASS_PREFIX}${theme})`
    );
  }

  /**
   * Get the version of mermaid used for rendering.
   */
  export function version(): string | null {
    return _version;
  }

  /**
   * Get the mermaid theme that follows the JupyterLab theme.
   */
  export function uiTheme(): MermaidConfig['theme'] {
    if (!_themes) {
      return MERMAID_DEFAULT_THEME;
    }
    const jpTheme = _themes.theme;
    return jpTheme && _themes.isLight(jpTheme)
      ? MERMAID_DEFAULT_THEME
      : MERMAID_DARK_THEME;
  }

  /**
   * (Re-)initialize mermaid with lab-specific theme information
   */
  export function initMermaid(
    mermaid: typeof MermaidType | null = _mermaid,
    theme: MermaidConfig['theme'] = uiTheme()
  ): boolean {
    if (!mermaid) {
      return false;
    }

    const fontFamily = window
      .getComputedStyle(document.body)
      .getPropertyValue('--jp-ui-font-family');

    mermaid.initialize({
      theme,
      fontFamily,
      // Diagrams must not set options that Mermaid inserts into its
      // style sheet as raw CSS.
      secure: ['themeCSS', 'fontFamily', 'altFontFamily'],
      securityLevel: 'strict',
      maxTextSize: 100000,
      maxEdges: 100000,
      startOnLoad: false
    });
    return true;
  }

  /**
   * Determine whether mermaid has been loaded yet.
   */
  export function getMermaid(): typeof MermaidType | null {
    return _mermaid;
  }

  /**
   * Get a 32-bit FNV-1a hash of the text, in hexadecimal.
   */
  export function hash(text: string): string {
    let value = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      value ^= text.charCodeAt(i);
      value = Math.imul(value, 0x01000193);
    }
    return (value >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * Render a diagram, in `theme` if given, and report the theme used.
   *
   * Renders run one at a time, so that a render in another theme does not
   * change the theme of a render in progress.
   */
  export function render(
    mermaid: typeof MermaidType,
    id: string,
    text: string,
    container: HTMLElement,
    theme?: MermaidConfig['theme']
  ): Promise<{ svg: string; theme: MermaidConfig['theme'] }> {
    const result = _rendering.then(async () => {
      const current = uiTheme();
      const switchTheme = theme !== undefined && theme !== current;
      if (switchTheme) {
        initMermaid(mermaid, theme);
      }
      try {
        const { svg } = await mermaid.render(id, text, container);
        return { svg, theme: theme ?? current };
      } finally {
        if (switchTheme) {
          initMermaid(mermaid);
        }
      }
    });
    _rendering = result.catch(() => undefined);
    return result;
  }

  /**
   * Ensure mermaid has been lazily loaded once, initialized, and cached.
   */
  export async function ensureMermaid(): Promise<typeof MermaidType> {
    if (_mermaid != null) {
      return _mermaid;
    }
    if (_loading) {
      return _loading.promise;
    }
    _loading = new PromiseDelegate();
    _version = (await import('mermaid/package.json')).version;
    const tmpMermaid = (_mermaid = (await import('mermaid')).default);
    initMermaid(tmpMermaid);
    _mermaid = tmpMermaid;
    _loading.resolve(_mermaid);
    return _mermaid;
  }

  /** Detect and load any renderers configured via `%init` or YAML front matter.
   *
   * The current upstream behavior appears to be last-in wins, but check all.
   */
  export async function ensureRenderers(text: string): Promise<void> {
    const promises: Promise<typeof MermaidElkType>[] = [];

    for (const match of [...text.matchAll(RE_DEFAULT_RENDERER)]) {
      // eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
      switch ((match && match[2]) || null) {
        case 'elk':
          promises.push(Private.ensureMermaidElk());
          break;
      }
    }

    if (promises.length) {
      await Promise.all(promises);
    }
  }

  /**
   * Ensure mermaid-elk has been lazily loaded once, initialized, and cached.
   */
  export async function ensureMermaidElk(): Promise<typeof MermaidElkType> {
    if (_mermaidElk != null) {
      return _mermaidElk;
    }
    if (_loadingElk) {
      return _loadingElk.promise;
    }

    _loadingElk = new PromiseDelegate();

    const _mermaid = await ensureMermaid();

    const tmpElk = (await import('@mermaid-js/layout-elk')).default;
    _mermaid.registerLayoutLoaders(tmpElk);
    _mermaidElk = tmpElk;
    _loadingElk.resolve(_mermaidElk);
    return _mermaidElk;
  }

  /**
   * A regular expression for all void elements, which may include attributes and
   * a slash.
   *
   * @see https://developer.mozilla.org/en-US/docs/Glossary/Void_element
   *
   * Of these, only `<br>` is generated by Mermaid in place of `\n`,
   * but _any_ "malformed" tag will break the SVG rendering entirely.
   */
  export const RE_VOID_ELEMENT =
    /<\s*(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)\s*([^>]*?)\s*>/gi; // eslint-disable-line regexp/no-super-linear-backtracking

  /**
   * Ensure a void element is closed with a slash, preserving any attributes.
   */
  export function replaceVoidElement(match: string, tag: string, rest: string) {
    rest = rest.trim();
    if (!rest.endsWith('/')) {
      rest = `${rest} /`;
    }
    return `<${tag} ${rest}>`;
  }

  /**
   * Named HTML entities with their decimal equivalent codes.
   *
   * @see https://www.w3.org/TR/WD-html40-970708/sgml/entities.html
   * */
  export const HTML_ENTITIES = `<!ENTITY Aacute "&#193;">
<!ENTITY aacute "&#225;">
<!ENTITY Acirc "&#194;">
<!ENTITY acirc "&#226;">
<!ENTITY acute "&#180;">
<!ENTITY AElig "&#198;">
<!ENTITY aelig "&#230;">
<!ENTITY Agrave "&#192;">
<!ENTITY agrave "&#224;">
<!ENTITY alefsym "&#8501;">
<!ENTITY Alpha "&#913;">
<!ENTITY alpha "&#945;">
<!ENTITY amp "&#38;">
<!ENTITY and "&#8869;">
<!ENTITY ang "&#8736;">
<!ENTITY Aring "&#197;">
<!ENTITY aring "&#229;">
<!ENTITY asymp "&#8776;">
<!ENTITY Atilde "&#195;">
<!ENTITY atilde "&#227;">
<!ENTITY Auml "&#196;">
<!ENTITY auml "&#228;">
<!ENTITY bdquo "&#8222;">
<!ENTITY Beta "&#914;">
<!ENTITY beta "&#946;">
<!ENTITY brvbar "&#166;">
<!ENTITY bull "&#8226;">
<!ENTITY cap "&#8745;">
<!ENTITY Ccedil "&#199;">
<!ENTITY ccedil "&#231;">
<!ENTITY cedil "&#184;">
<!ENTITY cent "&#162;">
<!ENTITY Chi "&#935;">
<!ENTITY chi "&#967;">
<!ENTITY circ "&#710;">
<!ENTITY clubs "&#9827;">
<!ENTITY cong "&#8773;">
<!ENTITY copy "&#169;">
<!ENTITY crarr "&#8629;">
<!ENTITY cup "&#8746;">
<!ENTITY curren "&#164;">
<!ENTITY dagger "&#8224;">
<!ENTITY Dagger "&#8225;">
<!ENTITY darr "&#8595;">
<!ENTITY dArr "&#8659;">
<!ENTITY deg "&#176;">
<!ENTITY Delta "&#916;">
<!ENTITY delta "&#948;">
<!ENTITY diams "&#9830;">
<!ENTITY divide "&#247;">
<!ENTITY Eacute "&#201;">
<!ENTITY eacute "&#233;">
<!ENTITY Ecirc "&#202;">
<!ENTITY ecirc "&#234;">
<!ENTITY Egrave "&#200;">
<!ENTITY egrave "&#232;">
<!ENTITY empty "&#8709;">
<!ENTITY emsp "&#8195;">
<!ENTITY ensp "&#8194;">
<!ENTITY epsilon "&#949;">
<!ENTITY Epsilon "&#917;">
<!ENTITY equiv "&#8801;">
<!ENTITY Eta "&#919;">
<!ENTITY eta "&#951;">
<!ENTITY ETH "&#208;">
<!ENTITY eth "&#240;">
<!ENTITY Euml "&#203;">
<!ENTITY euml "&#235;">
<!ENTITY exist "&#8707;">
<!ENTITY fnof "&#402;">
<!ENTITY forall "&#8704;">
<!ENTITY frac12 "&#189;">
<!ENTITY frac14 "&#188;">
<!ENTITY frac34 "&#190;">
<!ENTITY frasl "&#8260;">
<!ENTITY Gamma "&#915;">
<!ENTITY gamma "&#947;">
<!ENTITY ge "&#8805;">
<!ENTITY gt "&#62;">
<!ENTITY harr "&#8596;">
<!ENTITY hArr "&#8660;">
<!ENTITY hearts "&#9829;">
<!ENTITY hellip "&#8230;">
<!ENTITY Iacute "&#205;">
<!ENTITY iacute "&#237;">
<!ENTITY Icirc "&#206;">
<!ENTITY icirc "&#238;">
<!ENTITY iexcl "&#161;">
<!ENTITY Igrave "&#204;">
<!ENTITY igrave "&#236;">
<!ENTITY image "&#8465;">
<!ENTITY infin "&#8734;">
<!ENTITY int "&#8747;">
<!ENTITY Iota "&#921;">
<!ENTITY iota "&#953;">
<!ENTITY iquest "&#191;">
<!ENTITY isin "&#8712;">
<!ENTITY Iuml "&#207;">
<!ENTITY iuml "&#239;">
<!ENTITY Kappa "&#922;">
<!ENTITY kappa "&#954;">
<!ENTITY Lambda "&#923;">
<!ENTITY lambda "&#955;">
<!ENTITY lang "&#9001;">
<!ENTITY laquo "&#171;">
<!ENTITY larr "&#8592;">
<!ENTITY lArr "&#8656;">
<!ENTITY lceil "&#8968;">
<!ENTITY ldquo "&#8220;">
<!ENTITY le "&#8804;">
<!ENTITY lfloor "&#8970;">
<!ENTITY lowast "&#8727;">
<!ENTITY loz "&#9674;">
<!ENTITY lrm "&#8206;">
<!ENTITY lsaquo "&#8249;">
<!ENTITY lsquo "&#8216;">
<!ENTITY lt "&#60;">
<!ENTITY macr "&#175;">
<!ENTITY mdash "&#8212;">
<!ENTITY micro "&#181;">
<!ENTITY middot "&#183;">
<!ENTITY minus "&#8722;">
<!ENTITY Mu "&#924;">
<!ENTITY mu "&#956;">
<!ENTITY nabla "&#8711;">
<!ENTITY nbsp "&#160;">
<!ENTITY ndash "&#8211;">
<!ENTITY ne "&#8800;">
<!ENTITY ni "&#8715;">
<!ENTITY not "&#172;">
<!ENTITY notin "&#8713;">
<!ENTITY nsub "&#8836;">
<!ENTITY Ntilde "&#209;">
<!ENTITY ntilde "&#241;">
<!ENTITY Nu "&#925;">
<!ENTITY nu "&#957;">
<!ENTITY Oacute "&#211;">
<!ENTITY oacute "&#243;">
<!ENTITY Ocirc "&#212;">
<!ENTITY ocirc "&#244;">
<!ENTITY OElig "&#338;">
<!ENTITY oelig "&#339;">
<!ENTITY Ograve "&#210;">
<!ENTITY ograve "&#242;">
<!ENTITY oline "&#8254;">
<!ENTITY Omega "&#937;">
<!ENTITY omega "&#969;">
<!ENTITY Omicron "&#927;">
<!ENTITY omicron "&#959;">
<!ENTITY oplus "&#8853;">
<!ENTITY or "&#8870;">
<!ENTITY ordf "&#170;">
<!ENTITY ordm "&#186;">
<!ENTITY Oslash "&#216;">
<!ENTITY oslash "&#248;">
<!ENTITY Otilde "&#213;">
<!ENTITY otilde "&#245;">
<!ENTITY otimes "&#8855;">
<!ENTITY Ouml "&#214;">
<!ENTITY ouml "&#246;">
<!ENTITY para "&#182;">
<!ENTITY part "&#8706;">
<!ENTITY permil "&#8240;">
<!ENTITY perp "&#8869;">
<!ENTITY Phi "&#934;">
<!ENTITY phi "&#966;">
<!ENTITY Pi "&#928;">
<!ENTITY pi "&#960;">
<!ENTITY piv "&#982;">
<!ENTITY plusmn "&#177;">
<!ENTITY pound "&#163;">
<!ENTITY prime "&#8242;">
<!ENTITY Prime "&#8243;">
<!ENTITY prod "&#8719;">
<!ENTITY prop "&#8733;">
<!ENTITY Psi "&#936;">
<!ENTITY psi "&#968;">
<!ENTITY quot "&#34;">
<!ENTITY radic "&#8730;">
<!ENTITY rang "&#9002;">
<!ENTITY raquo "&#187;">
<!ENTITY rarr "&#8594;">
<!ENTITY rArr "&#8658;">
<!ENTITY rceil "&#8969;">
<!ENTITY rdquo "&#8221;">
<!ENTITY real "&#8476;">
<!ENTITY reg "&#174;">
<!ENTITY rfloor "&#8971;">
<!ENTITY Rho "&#929;">
<!ENTITY rho "&#961;">
<!ENTITY rlm "&#8207;">
<!ENTITY rsaquo "&#8250;">
<!ENTITY rsquo "&#8217;">
<!ENTITY sbquo "&#8218;">
<!ENTITY Scaron "&#352;">
<!ENTITY scaron "&#353;">
<!ENTITY sdot "&#8901;">
<!ENTITY sect "&#167;">
<!ENTITY shy "&#173;">
<!ENTITY Sigma "&#931;">
<!ENTITY sigma "&#963;">
<!ENTITY sigmaf "&#962;">
<!ENTITY sim "&#8764;">
<!ENTITY spades "&#9824;">
<!ENTITY sub "&#8834;">
<!ENTITY sube "&#8838;">
<!ENTITY sum "&#8721;">
<!ENTITY sup "&#8835;">
<!ENTITY sup1 "&#185;">
<!ENTITY sup2 "&#178;">
<!ENTITY sup3 "&#179;">
<!ENTITY supe "&#8839;">
<!ENTITY szlig "&#223;">
<!ENTITY Tau "&#932;">
<!ENTITY tau "&#964;">
<!ENTITY there4 "&#8756;">
<!ENTITY Theta "&#920;">
<!ENTITY theta "&#952;">
<!ENTITY thetasym "&#977;">
<!ENTITY thinsp "&#8201;">
<!ENTITY THORN "&#222;">
<!ENTITY thorn "&#254;">
<!ENTITY tilde "&#732;">
<!ENTITY times "&#215;">
<!ENTITY trade "&#8482;">
<!ENTITY Uacute "&#218;">
<!ENTITY uacute "&#250;">
<!ENTITY uarr "&#8593;">
<!ENTITY uArr "&#8657;">
<!ENTITY Ucirc "&#219;">
<!ENTITY ucirc "&#251;">
<!ENTITY Ugrave "&#217;">
<!ENTITY ugrave "&#249;">
<!ENTITY uml "&#168;">
<!ENTITY upsih "&#978;">
<!ENTITY Upsilon "&#933;">
<!ENTITY upsilon "&#965;">
<!ENTITY Uuml "&#220;">
<!ENTITY uuml "&#252;">
<!ENTITY weierp "&#8472;">
<!ENTITY Xi "&#926;">
<!ENTITY xi "&#958;">
<!ENTITY Yacute "&#221;">
<!ENTITY yacute "&#253;">
<!ENTITY yen "&#165;">
<!ENTITY Yuml "&#376;">
<!ENTITY yuml "&#255;">
<!ENTITY Zeta "&#918;">
<!ENTITY zeta "&#950;">
<!ENTITY zwj "&#8205;">
<!ENTITY zwnj "&#8204;">`.replace(/\n/g, ' ');

  /**
   * A reasonably strict xml declaration.
   */
  const XML_DECL = '<?xml version="1.0" standalone="no"?>';

  /**
   * The beginning of the XML doctype declaration.
   */
  const DOCTYPE_START = `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [`;

  /**
   * The end of the XML docype declaration.
   */
  const DOCTYPE_END = ']>';

  /**
   * A full header for an SVG XML document.
   */
  export const SVG_XML_HEADER = `${XML_DECL}
    ${DOCTYPE_START}${HTML_ENTITIES}${DOCTYPE_END}`;
}
