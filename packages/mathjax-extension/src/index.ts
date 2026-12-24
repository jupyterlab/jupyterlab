// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * @packageDocumentation
 * @module mathjax-extension
 */

import type {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';

import { ILatexTypesetter } from '@jupyterlab/rendermime';

import type { IRenderMime } from '@jupyterlab/rendermime';

import { ITranslator, nullTranslator } from '@jupyterlab/translation';

import type { MathDocument } from '@mathjax/src/mjs/core/MathDocument.js';

namespace CommandIDs {
  /**
   * Copy raw LaTeX to clipboard.
   */
  export const copy = 'mathjax:clipboard';
  /**
   * Scale MathJax elements.
   */
  export const scale = 'mathjax:scale';
}

namespace CommandArgs {
  export type scale = {
    scale: number;
  };
}

/**
 * The MathJax Typesetter.
 */
export class MathJaxTypesetter implements ILatexTypesetter {
  /**
   * Construct a new MathJax typesetter.
   *
   * @param options - Options describing how math is recognized in the source
   *   text (see {@link MathJaxTypesetter.IOptions}).
   */
  constructor(options: MathJaxTypesetter.IOptions = {}) {
    this.mathParseOptions = {
      dollarInlineMath: options.dollarInlineMath ?? true
    };
  }

  /**
   * The options describing how math is recognized in the source text.
   *
   * Exposed so that the Markdown pre-processor (`removeMath`) and this
   * typesetter agree on whether a single `$` introduces inline math.
   */
  readonly mathParseOptions: IRenderMime.ILatexTypesetter.IMathParseOptions;

  /**
   * Create a new MathJax typesetter with the given parse options.
   *
   * Options which are not given are inherited from this typesetter; this
   * typesetter is left unchanged. The underlying MathDocument is shared with
   * any other typesetter using the same options, so this is cheap to call.
   *
   * @param options - The parse options to apply.
   */
  withParseOptions(
    options: IRenderMime.ILatexTypesetter.IMathParseOptions
  ): MathJaxTypesetter {
    return new MathJaxTypesetter(
      Private.mergeParseOptions(this.mathParseOptions, options)
    );
  }

  protected async _ensureInitialized() {
    if (!this._initialized) {
      this._mathDocument = await Private.ensureMathDocument(
        this.mathParseOptions.dollarInlineMath === false
          ? Private.INLINE_MATH_WITHOUT_DOLLAR
          : Private.DEFAULT_INLINE_MATH
      );
      this._initialized = true;
    }
  }

  /**
   * Get an instance of the MathDocument object.
   */
  async mathDocument(): Promise<MathDocument<any, any, any>> {
    await this._ensureInitialized();
    return this._mathDocument;
  }

  /**
   * Typeset the math in a node.
   */
  async typeset(node: HTMLElement): Promise<void> {
    try {
      await this._ensureInitialized();
    } catch (e) {
      console.error(e);
      return;
    }

    // MathJax measures the surrounding font while rendering, so rendering
    // a node without a layout box bakes in the fallback size.
    if (!(await Private.waitUntilVisible(node))) {
      // The node was detached while waiting to become visible (e.g. an
      // offscreen cell removed by notebook windowing). Skip this render
      // rather than bake in the fallback size: the TeX is still in the
      // node, and attaching it again re-typesets it through
      // `onAfterAttach`.
      return;
    }

    await this._mathDocument.whenReady(async () => {
      this._mathDocument.options.elements = [node];
      // Keep only the most recently rendered math items; sources for earlier
      // expressions are retained separately for the copy command.
      this._mathDocument.clear();
      try {
        await this._mathDocument.renderPromise();
        Private.recordTexSources(this._mathDocument);
        Private.hardenAnchorLinks(node);
      } finally {
        delete this._mathDocument.options.elements;
      }
    });
  }

  protected _initialized: boolean = false;
  protected _mathDocument: MathDocument<any, any, any>;
}

/**
 * A namespace for `MathJaxTypesetter` statics.
 */
export namespace MathJaxTypesetter {
  // Extends the provider-agnostic math-parsing options; MathJax-specific
  // options can be added here later in backward-compatible fashion.
  /**
   * Options for constructing a {@link MathJaxTypesetter}.
   */
  export interface IOptions
    extends IRenderMime.ILatexTypesetter.IMathParseOptions {}
}

/**
 * The MathJax extension.
 */
const mathJaxPlugin: JupyterFrontEndPlugin<ILatexTypesetter> = {
  id: '@jupyterlab/mathjax-extension:plugin',
  description: 'Provides the LaTeX mathematical expression interpreter.',
  provides: ILatexTypesetter,
  optional: [ITranslator],
  activate: (app: JupyterFrontEnd, translator: ITranslator | null) => {
    const trans = (translator ?? nullTranslator).load('jupyterlab');
    const typesetter = new MathJaxTypesetter();

    app.commands.addCommand(CommandIDs.copy, {
      execute: async () => {
        // Find the math expression the context menu was opened on; this works
        // across all typesetter instances (e.g. ones configured with
        // different delimiters). The fallback below copies the expression
        // that any typesetter rendered last, because all typesetters share
        // one output jax.
        const root = app.contextMenuHitTest(node =>
          node.classList.contains('MathJax')
        );
        const tex = root ? Private.getTexSource(root) : undefined;
        if (tex !== undefined) {
          await navigator.clipboard.writeText(tex);
          return;
        }
        const md = await typesetter.mathDocument();
        const oJax: any = md.outputJax;
        await navigator.clipboard.writeText(oJax.math.math);
      },
      label: trans.__('MathJax Copy Latex'),
      describedBy: {
        args: {
          type: 'object',
          properties: {}
        }
      }
    });

    app.commands.addCommand(CommandIDs.scale, {
      execute: async (args: CommandArgs.scale) => {
        const scale = args['scale'] || 1.0;
        // Scale all documents so that every typesetter instance (e.g. ones
        // configured with different delimiters) is affected alike; remember
        // the scale so that documents created later inherit it too.
        Private.setScale(scale);
        for (const md of await Private.getMathDocuments()) {
          await md.whenReady(async () => {
            md.outputJax.options.scale = scale;
            await md.rerenderPromise();
            Private.recordTexSources(md);

            for (const math of md.math) {
              const root = math.typesetRoot as HTMLElement | null;
              if (root) {
                Private.hardenAnchorLinks(root);
              }
            }
          });
        }
      },
      label: args =>
        trans.__('Mathjax Scale ') +
        (args['scale'] ? `x${args['scale']}` : trans.__('Reset')),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            scale: {
              type: 'number',
              description: trans.__('The scale factor for MathJax rendering')
            }
          }
        }
      }
    });

    return typesetter;
  },
  autoStart: true
};

export default mathJaxPlugin;

/**
 * A namespace for module-private functionality.
 */
namespace Private {
  /**
   * The default delimiters for inline math.
   */
  export const DEFAULT_INLINE_MATH: [string, string][] = [
    ['$', '$'],
    ['\\(', '\\)']
  ];

  /**
   * Merge parse options, where an `undefined` value in `overrides` means
   * "keep the current value" rather than "reset to the default".
   */
  export function mergeParseOptions(
    base: IRenderMime.ILatexTypesetter.IMathParseOptions,
    overrides: IRenderMime.ILatexTypesetter.IMathParseOptions
  ): IRenderMime.ILatexTypesetter.IMathParseOptions {
    const merged: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(overrides)) {
      if (value !== undefined) {
        merged[key] = value;
      }
    }
    return merged as IRenderMime.ILatexTypesetter.IMathParseOptions;
  }

  /**
   * The inline math delimiters with the single `$` pair removed, so that `$`
   * is rendered literally.
   */
  export const INLINE_MATH_WITHOUT_DOLLAR: [string, string][] = [
    ['\\(', '\\)']
  ];

  /**
   * Load the MathJax modules and register the document handler.
   *
   * The heavy dynamic imports and the (global, one-time) handler registration
   * are shared across all typesetters; only the per-instance document is built
   * separately in {@link createMathDocument}. The returned bundle's type is
   * inferred so no MathJax types need to be imported explicitly.
   */
  async function loadModules() {
    const [
      { mathjax },
      { CHTML },
      { TeX },
      { MathJaxTexFont },
      { TEX_PACKAGES },
      { SafeHandler },
      { HTMLHandler },
      { browserAdaptor },
      { AssistiveMmlHandler },
      { MathJaxMhchemFontExtension }
    ] = await Promise.all([
      import('@mathjax/src/mjs/mathjax.js'),
      import('@mathjax/src/mjs/output/chtml.js'),
      import('@mathjax/src/mjs/input/tex.js'),
      import('@mathjax/mathjax-tex-font/mjs/chtml.js'),
      import('./tex'),
      import('@mathjax/src/mjs/ui/safe/SafeHandler.js'),
      import('@mathjax/src/mjs/handlers/html/HTMLHandler.js'),
      import('@mathjax/src/mjs/adaptors/browserAdaptor.js'),
      import('@mathjax/src/mjs/a11y/assistive-mml.js'),
      import('@mathjax/mathjax-mhchem-font-extension/mjs/chtml.js')
    ]);

    mathjax.handlers.register(
      AssistiveMmlHandler(SafeHandler(new HTMLHandler(browserAdaptor())))
    );

    class LocalFont extends MathJaxTexFont {
      static addFontURLs(): void {
        // Font faces are bundled through fonts.css.
      }

      /**
       * The TeX font gives 1.198em as the `\big` size of 13 delimiters, such
       * as `(`, `[` and `{`. That is below the 1.2em that `\big` asks for, so
       * `\big(` draws the `\Big(` glyph.
       *
       * Works around https://github.com/mathjax/MathJax/issues/3622. Drop this
       * method and its test when migrating to MathJax 4.2.
       */
      static fixBigDelimiters(): void {
        for (const delimiter of Object.values(this.defaultDelimiters)) {
          const sizes = 'sizes' in delimiter ? delimiter.sizes : undefined;
          if (sizes?.[1] === 1.198) {
            sizes[1] = 1.2;
          }
        }
      }
    }
    // The mhchem arrows and bonds are in a separate font extension.
    LocalFont.addExtension(MathJaxMhchemFontExtension);
    LocalFont.fixBigDelimiters();

    // Share the output jax so delimiter configurations use the same stylesheet.
    const chtml = new CHTML({ fontData: new LocalFont() });
    if (_scale !== null) {
      chtml.options.scale = _scale;
    }

    return { mathjax, chtml, TeX, TEX_PACKAGES };
  }

  let _loading: ReturnType<typeof loadModules> | null = null;

  /**
   * Ensure the MathJax modules are loaded exactly once per page.
   */
  export function ensureMathModules(): ReturnType<typeof loadModules> {
    if (!_loading) {
      _loading = loadModules();
    }
    return _loading;
  }

  const _documents = new Map<string, Promise<MathDocument<any, any, any>>>();

  /**
   * Get (or lazily create) the MathDocument for the given inline delimiters.
   *
   * Building a MathDocument costs on the order of ~5 ms and retains memory for
   * the lifetime of the page. Caching one document per distinct delimiter
   * configuration keeps that bounded, so constructing many typesetters with
   * the same configuration (for example one per markdown cell across a large
   * notebook) reuses a single document instead of multiplying the time and
   * memory cost.
   */
  export function ensureMathDocument(
    inlineMath: [string, string][]
  ): Promise<MathDocument<any, any, any>> {
    const key = JSON.stringify(inlineMath);
    let document = _documents.get(key);
    if (!document) {
      document = createMathDocument(inlineMath);
      _documents.set(key, document);
    }
    return document;
  }

  /**
   * Get all MathDocuments created so far, so that document-wide commands
   * (e.g. scaling) can operate across every delimiter configuration in use.
   */
  export function getMathDocuments(): Promise<MathDocument<any, any, any>[]> {
    return Promise.all(_documents.values());
  }

  let _scale: number | null = null;

  /**
   * Remember the requested scale factor, so that MathDocuments created later
   * (e.g. on first use of a typesetter with a different delimiter
   * configuration) start at the user's chosen scale rather than the default.
   */
  export function setScale(scale: number): void {
    _scale = scale;
  }

  const _texSourceByRoot = new WeakMap<Element, string>();

  /**
   * Record the TeX source of each math expression typeset by `document`,
   * keyed by its rendered container element.
   *
   * A MathDocument only retains the math items from its most recent
   * `render()` call (each `typeset()` starts with `clear()`), so the source
   * of earlier expressions must be captured here for the copy command to
   * find the expression that was actually clicked. Unlike retaining the math
   * items themselves, this only keeps the source string, and the `WeakMap`
   * lets it be reclaimed as soon as the rendered node is garbage-collected.
   */
  export function recordTexSources(
    document: MathDocument<any, any, any>
  ): void {
    for (const item of document.math) {
      if (item.typesetRoot) {
        _texSourceByRoot.set(item.typesetRoot, item.math);
      }
    }
  }

  /**
   * Get the TeX source of the math expression rendered in `root`
   * (a `mjx-container` element), if known.
   */
  export function getTexSource(root: Element): string | undefined {
    return _texSourceByRoot.get(root);
  }

  /**
   * Build a MathDocument configured with the given inline delimiters.
   */
  async function createMathDocument(
    inlineMath: [string, string][]
  ): Promise<MathDocument<any, any, any>> {
    const { mathjax, chtml, TeX, TEX_PACKAGES } = await ensureMathModules();

    const tex = new TeX({
      packages: TEX_PACKAGES,
      inlineMath,
      displayMath: [
        ['$$', '$$'],
        ['\\[', '\\]']
      ],
      processEscapes: true,
      processEnvironments: true
    });

    return mathjax.document(window.document, {
      InputJax: tex,
      OutputJax: chtml
    });
  }

  /**
   * Utility function to harden anchor links in a given element
   */
  export function hardenAnchorLinks(element: HTMLElement): void {
    const anchors = element.querySelectorAll<HTMLAnchorElement>('.MathJax a');
    anchors.forEach(anchor => {
      // Add rel="noopener" if not already present
      const existingRel = anchor.rel || '';
      const relValues = existingRel.split(/\s+/).filter(v => v.length > 0);

      if (!relValues.includes('noopener')) {
        relValues.push('noopener');
      }

      anchor.rel = relValues.join(' ');

      // Add target="_blank" if not already present
      if (anchor.target !== '_blank') {
        anchor.target = '_blank';
      }
    });
  }

  /**
   * Whether `node` is hidden in a way that leaves MathJax without a
   * measurable font size: every way Lumino hides a widget, checked on
   * the node and its ancestors.
   */
  function isHidden(node: HTMLElement): boolean {
    let element: HTMLElement | null = node;
    while (element) {
      if (element.classList.contains('lm-mod-hidden')) {
        return true;
      }
      const style = window.getComputedStyle(element);
      if (
        style.display === 'none' ||
        style.getPropertyValue('content-visibility') === 'hidden' ||
        element.style.contentVisibility === 'hidden' ||
        hasZeroScale(element.style.transform) ||
        hasZeroScale(style.transform)
      ) {
        return true;
      }
      element = element.parentElement;
    }
    return false;
  }

  /**
   * Whether a `transform` value scales the element to zero size in both
   * the X and Y directions, leaving it without a measurable layout box.
   *
   * Computed transforms are `matrix(...)` or `matrix3d(...)`; the inline
   * `scale(...)`/`scale3d(...)` forms are checked too, as the computed
   * value is not available everywhere (e.g. jsdom). Only the arguments
   * are parsed, so the `3` in `matrix3d` is not mistaken for a value.
   */
  function hasZeroScale(transform: string): boolean {
    for (const match of transform.matchAll(/([a-zA-Z0-9]+)\(([^)]*)\)/g)) {
      const values = match[2].split(',').map(value => parseFloat(value));
      switch (match[1]) {
        case 'matrix':
          // matrix(a, b, c, d, e, f): a, b, c and d are the XY block.
          if (values.slice(0, 4).every(value => value === 0)) {
            return true;
          }
          break;
        case 'matrix3d':
          // Column-major; indices 0, 1, 4 and 5 are the XY block. All
          // four must be zero: a 90 degree rotation zeroes only the
          // diagonal, and the element is still measurable.
          if ([0, 1, 4, 5].every(index => values[index] === 0)) {
            return true;
          }
          break;
        case 'scale':
          if (values[0] === 0 && (values[1] ?? values[0]) === 0) {
            return true;
          }
          break;
        case 'scale3d':
          if (values[0] === 0 && values[1] === 0) {
            return true;
          }
          break;
      }
    }
    return false;
  }

  /**
   * Wait until `node` is no longer hidden (see {@link isHidden}).
   *
   * Resolves to whether the node should be typeset: `true` once it is
   * visible, `false` if it is detached while waiting, in which case the
   * caller must skip rendering it without a layout box.
   *
   * The `IntersectionObserver` reports the node once it is laid out again;
   * the `MutationObserver` reports the style and class changes which show
   * it, including when it is still outside the viewport, and the removal
   * of the node or an ancestor from the document. A node which is not
   * attached yet is typeset immediately: it has no layout box either
   * way, and attaching it re-typesets it through `onAfterAttach`.
   */
  export function waitUntilVisible(node: HTMLElement): Promise<boolean> {
    if (
      typeof IntersectionObserver === 'undefined' &&
      typeof MutationObserver === 'undefined'
    ) {
      return Promise.resolve(true);
    }
    if (!node.isConnected || !isHidden(node)) {
      return Promise.resolve(true);
    }
    return new Promise<boolean>(resolve => {
      let settled = false;
      let intersectionObserver: IntersectionObserver | undefined;
      let mutationObserver: MutationObserver | undefined;
      const check = () => {
        if (!settled && (!node.isConnected || !isHidden(node))) {
          settled = true;
          intersectionObserver?.disconnect();
          mutationObserver?.disconnect();
          resolve(node.isConnected);
        }
      };
      if (typeof IntersectionObserver !== 'undefined') {
        intersectionObserver = new IntersectionObserver(check, {
          threshold: 0
        });
        intersectionObserver.observe(node);
      }
      if (typeof MutationObserver !== 'undefined') {
        mutationObserver = new MutationObserver(check);
        let element: HTMLElement | null = node;
        while (element) {
          mutationObserver.observe(element, {
            attributes: true,
            attributeFilter: ['style', 'class'],
            childList: true
          });
          element = element.parentElement;
        }
      }
      check();
    });
  }
}
