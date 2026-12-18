/* -----------------------------------------------------------------------------
| Copyright (c) Jupyter Development Team.
| Distributed under the terms of the Modified BSD License.
|----------------------------------------------------------------------------*/
/**
 * @packageDocumentation
 * @module markedparser-extension
 */

import { PromiseDelegate } from '@lumino/coreutils';

import type {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import { LruCache } from '@jupyterlab/coreutils';
import { IEditorLanguageRegistry } from '@jupyterlab/codemirror';
import { IMarkdownParser, removeMath } from '@jupyterlab/rendermime';
import type {
  IMarkdownBlockToken,
  IMarkdownHeadingToken,
  IRenderMime
} from '@jupyterlab/rendermime';
import { IMermaidMarkdown } from '@jupyterlab/mermaid';

import type {
  marked,
  MarkedExtension,
  MarkedOptions,
  Renderer,
  Token,
  Tokens
} from 'marked';

// highlight cache key separator
const FENCE = '```~~~';

const HEADING_TAG_REGEX = /^<h[1-6]\b[^>]*>/i;

/**
 * An interface for fenced code block renderers.
 */
export interface IFencedBlockRenderer {
  languages: string[];
  rank: number;
  walk: (text: string) => Promise<void>;
  render: (text: string) => string | null;
}

/**
 * Options
 */
export interface IRenderOptions {
  /** handlers for fenced code blocks */
  blocks?: IFencedBlockRenderer[];
}

/**
 * Create a markdown parser
 *
 * @param languages Editor languages
 * @returns Markdown parser
 */
export function createMarkdownParser(
  languages: IEditorLanguageRegistry,
  options?: IRenderOptions
) {
  return {
    render: (content: string): Promise<string> => {
      return Private.render(content, languages, options);
    },
    getHeadingTokens: (
      content: string,
      mathParseOptions?: IRenderMime.ILatexTypesetter.IMathParseOptions
    ): Promise<IMarkdownHeadingToken[]> => {
      return Private.getHeadingTokens(content, options, mathParseOptions);
    },
    getBlockTokens: (
      content: string,
      mathParseOptions?: IRenderMime.ILatexTypesetter.IMathParseOptions
    ): Promise<IMarkdownBlockToken[]> => {
      return Private.getBlockTokens(content, options, mathParseOptions);
    }
  };
}

/**
 * The markdown parser plugin.
 */
const plugin: JupyterFrontEndPlugin<IMarkdownParser> = {
  id: '@jupyterlab/markedparser-extension:plugin',
  description: 'Provides the Markdown parser.',
  autoStart: true,
  provides: IMarkdownParser,
  requires: [IEditorLanguageRegistry],
  optional: [IMermaidMarkdown],
  activate: (
    app: JupyterFrontEnd,
    languages: IEditorLanguageRegistry,
    mermaidMarkdown: IMermaidMarkdown | null
  ) => {
    return createMarkdownParser(languages, {
      blocks: mermaidMarkdown ? [mermaidMarkdown] : []
    });
  }
};

/**
 * Export the plugin as default.
 */
export default plugin;

/**
 * A namespace for private marked functions
 */
namespace Private {
  let _initializing: PromiseDelegate<typeof marked> | null = null;
  let _marked: typeof marked | null = null;
  let _blocks: IFencedBlockRenderer[] = [];
  let _languages: IEditorLanguageRegistry | null = null;
  let _markedOptions: MarkedOptions = {};
  let _highlights = new LruCache<string, string>();

  export async function render(
    content: string,
    languages: IEditorLanguageRegistry,
    options?: IRenderOptions
  ): Promise<string> {
    _languages = languages;
    if (!_marked) {
      _marked = await initializeMarked(options);
    }
    return _marked(content, _markedOptions);
  }

  /**
   * Load marked lazily and exactly once.
   */
  export async function initializeMarked(
    options?: IRenderOptions
  ): Promise<typeof marked> {
    if (_marked) {
      return _marked;
    }

    if (_initializing) {
      return await _initializing.promise;
    }

    // order blocks by `rank`
    _blocks = options?.blocks || [];
    _blocks = _blocks.sort(
      (a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)
    );

    _initializing = new PromiseDelegate();

    // load marked lazily, and exactly once
    const [{ marked, Renderer }, plugins] = await Promise.all([
      import('marked'),
      loadMarkedPlugins()
    ]);

    // use load marked plugins
    for (const plugin of plugins) {
      marked.use(plugin);
    }

    // finish marked configuration
    _markedOptions = {
      // use the explicit async paradigm for `walkTokens`
      async: true,
      // enable all built-in GitHub-flavored Markdown opinions
      gfm: true,
      // asynchronously prepare for any special tokens, like highlighting and mermaid
      walkTokens,
      // use custom renderer
      renderer: makeRenderer(Renderer)
    };

    // complete initialization
    _marked = marked;
    _initializing.resolve(_marked);
    return _marked;
  }

  /**
   * Load and use marked plugins.
   */
  async function loadMarkedPlugins(): Promise<MarkedExtension[]> {
    // use loaded marked plugins
    return Promise.all([
      (async () => (await import('marked-gfm-heading-id')).gfmHeadingId())()
    ]);
  }

  /**
   * Build a custom marked renderer.
   */
  function makeRenderer(Renderer_: typeof Renderer): Renderer {
    const renderer = new Renderer_();
    const originalCode = renderer.code;

    renderer.code = token => {
      const { text, lang } = token;
      // handle block renderers
      for (const block of _blocks) {
        if (lang && block.languages.includes(lang)) {
          const rendered = block.render(text);
          if (rendered != null) {
            return rendered;
          }
        }
      }

      // handle known highlighting
      const key = `${lang}${FENCE}${text}${FENCE}`;
      const highlight = _highlights.get(key);
      if (highlight != null) {
        return highlight;
      }

      // fall back to calling with the renderer as `this`
      return originalCode.call(renderer, token);
    };

    return renderer;
  }

  /**
   * Apply and cache syntax highlighting for code blocks.
   */
  async function highlight(token: Tokens.Code): Promise<void> {
    const { lang, text } = token;
    if (!lang || !_languages) {
      // no language(s), no highlight
      return;
    }
    const key = `${lang}${FENCE}${text}${FENCE}`;
    if (_highlights.get(key)) {
      // already cached, don't make another DOM element
      return;
    }
    const el = document.createElement('div');
    try {
      await _languages.highlight(text, _languages.findBest(lang), el);
      const html = `<pre><code class="language-${lang}">${el.innerHTML}</code></pre>`;
      _highlights.set(key, html);
    } catch (err) {
      console.error(`Failed to highlight ${lang} code`, err);
    } finally {
      el.remove();
    }
  }

  /**
   * After parsing, lazily load and render or highlight code blocks
   */
  async function walkTokens(token: Token): Promise<void> {
    switch (token.type) {
      case 'code':
        if (token.lang) {
          for (const block of _blocks) {
            if (block.languages.includes(token.lang)) {
              await block.walk(token.text);
              return;
            }
          }
        }
        await highlight(token as Tokens.Code);
    }
  }

  /**
   * Extract heading metadata from markdown source.
   */
  export async function getHeadingTokens(
    content: string,
    options?: IRenderOptions,
    mathParseOptions?: IRenderMime.ILatexTypesetter.IMathParseOptions
  ): Promise<IMarkdownHeadingToken[]> {
    if (!_marked) {
      _marked = await initializeMarked(options);
    }
    const headings = new Array<IMarkdownHeadingToken>();
    // Hide math from the lexer, as `renderMarkdown` does, but not single `$`
    // math that spans lines: those `$` are often dollar amounts, and the
    // editor shows any heading on those lines.
    const { text, math } = removeMath(content, mathParseOptions);
    const tokens = _marked.lexer(restoreMath(text, math, spansLines));

    // Extract heading tokens and compute line numbers
    // Include three token types that may contain headings:
    // - heading: Standard markdown headings (# Title)
    // - html: Standalone HTML heading blocks (<h1>Title</h1>)
    // - paragraph: Only paragraphs with nested HTML tokens (inline html tags) that might contain embedded headings (<span><h1>Title</h1></span>)
    let currentLine = 0;
    for (const token of tokens) {
      const raw = restoreMath(token.raw, math);
      if (
        token.type === 'heading' ||
        (token.type === 'html' && containsHeadingTag(token.raw)) ||
        (token.type === 'paragraph' && containsInlineHeading(token))
      ) {
        headings.push({
          raw,
          line: currentLine
        });
      }
      currentLine += raw.split('\n').length - 1;
    }

    return headings;
  }

  /**
   * Extract top-level block metadata from markdown source.
   */
  export async function getBlockTokens(
    content: string,
    options?: IRenderOptions,
    mathParseOptions?: IRenderMime.ILatexTypesetter.IMathParseOptions
  ): Promise<IMarkdownBlockToken[]> {
    if (!_marked) {
      _marked = await initializeMarked(options);
    }
    const blocks = new Array<IMarkdownBlockToken>();
    // Hide all math from the lexer, as `renderMarkdown` does, so that the
    // blocks match the rendered elements.
    const { text, math } = removeMath(content, mathParseOptions);
    let currentLine = 0;
    for (const token of _marked.lexer(text)) {
      const raw = restoreMath(token.raw, math);
      blocks.push({
        type: token.type,
        raw,
        line: currentLine
      });
      currentLine += raw.split('\n').length - 1;
    }
    return blocks;
  }

  function containsHeadingTag(raw: string) {
    return HEADING_TAG_REGEX.test(raw);
  }

  function containsInlineHeading(token: Tokens.Generic): boolean {
    if (!token.tokens) return false;

    return token.tokens.some(
      (t: Tokens.Generic) => t.type === 'html' && containsHeadingTag(t.raw)
    );
  }

  /**
   * Whether math in single `$` spans more than one line.
   */
  function spansLines(math: string): boolean {
    return /^\$[^$]/.test(math) && math.includes('\n');
  }

  /**
   * Put back the math source hidden by `removeMath` that `filter` accepts,
   * undoing the HTML escaping it applies, so that the result matches the
   * Markdown source.
   */
  function restoreMath(
    text: string,
    math: string[],
    filter: (source: string) => boolean = () => true
  ): string {
    const placeholder = /@@(\d+)@@/g;
    let restored = '';
    let end = 0;
    let match: RegExpExecArray | null;
    while ((match = placeholder.exec(text)) !== null) {
      const source: string | undefined = math[Number(match[1])];
      if (source === undefined) {
        // Text such as `@@1` right before a placeholder forms a `@@n@@` that
        // has no math: look for the placeholder from the next character.
        placeholder.lastIndex = match.index + 1;
      } else if (filter(source)) {
        restored +=
          text.slice(end, match.index) +
          source
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&');
        end = placeholder.lastIndex;
      }
    }
    return restored + text.slice(end);
  }
}
