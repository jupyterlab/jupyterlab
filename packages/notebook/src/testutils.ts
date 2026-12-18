// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
/* eslint-disable @typescript-eslint/no-explicit-any */

import type { ISessionContext } from '@jupyterlab/apputils';
import {
  Clipboard,
  Sanitizer,
  SessionContextDialogs,
  SystemClipboard
} from '@jupyterlab/apputils';
import { Cell, CodeCellModel } from '@jupyterlab/cells';
import type { IEditorServices } from '@jupyterlab/codeeditor';
import { CodeEditorWrapper } from '@jupyterlab/codeeditor';
import {
  CodeMirrorEditorFactory,
  CodeMirrorMimeTypeService,
  EditorExtensionRegistry,
  EditorLanguageRegistry,
  ybinding
} from '@jupyterlab/codemirror';
import type { DocumentRegistry } from '@jupyterlab/docregistry';
import { Context } from '@jupyterlab/docregistry';
import type { INotebookContent } from '@jupyterlab/nbformat';
import type {
  IMarkdownHeadingToken,
  IMarkdownParser,
  IRenderMime
} from '@jupyterlab/rendermime';
import {
  removeMath,
  RenderMimeRegistry,
  standardRendererFactories
} from '@jupyterlab/rendermime';
import {
  DEFAULT_OUTPUTS as TEST_OUTPUTS,
  defaultRenderMime as testRenderMime
} from '@jupyterlab/rendermime/lib/testutils';
import { ServiceManager } from '@jupyterlab/services';
import { ServiceManagerMock } from '@jupyterlab/services/lib/testutils';
import { UUID } from '@lumino/coreutils';
import type { Marked, Tokens } from 'marked';
import * as defaultContent from './default.json';
import type { INotebookModel } from './model';
import { NotebookModel } from './model';
import { NotebookModelFactory } from './modelfactory';
import { NotebookPanel } from './panel';
import { Notebook, StaticNotebook } from './widget';
import { NotebookHistory } from './history';
import { NotebookWidgetFactory } from './widgetfactory';

export const DEFAULT_CONTENT: INotebookContent = defaultContent;

/**
 * Create and initialize context for a notebook.
 */
export async function initNotebookContext(
  options: {
    path?: string;
    manager?: ServiceManager.IManager;
    startKernel?: boolean;
  } = {}
): Promise<Context<INotebookModel>> {
  const factory = Private.notebookFactory;
  const manager = options.manager || Private.getManager();
  const path = options.path || UUID.uuid4() + '.ipynb';
  console.debug(
    'Initializing notebook context for',
    path,
    'kernel:',
    options.startKernel
  );

  const startKernel =
    options.startKernel === undefined ? false : options.startKernel;
  await manager.ready;

  const context = new Context({
    sessionDialogs: new SessionContextDialogs(),
    manager,
    factory,
    path,
    kernelPreference: {
      shouldStart: startKernel,
      canStart: startKernel,
      shutdownOnDispose: true,
      name: manager.kernelspecs.specs?.default
    }
  });
  await context.initialize(true);

  if (startKernel) {
    await context.sessionContext.initialize();
    await context.sessionContext.session?.kernel?.info;
  }

  return context;
}

/**
 * The default notebook content.
 */

export namespace NBTestUtils {
  export const DEFAULT_OUTPUTS = TEST_OUTPUTS;

  export const defaultEditorConfig = { ...StaticNotebook.defaultEditorConfig };

  const editorServices: IEditorServices = (function () {
    const languages = new EditorLanguageRegistry();
    EditorLanguageRegistry.getDefaultLanguages()
      .filter(lang => ['Python'].includes(lang.name))
      .forEach(lang => {
        languages.addLanguage(lang);
      });
    const extensions = new EditorExtensionRegistry();
    EditorExtensionRegistry.getDefaultExtensions()
      .filter(ext => ['autoClosingBrackets'].includes(ext.name))
      .forEach(ext => {
        extensions.addExtension(ext);
      });
    extensions.addExtension({
      name: 'binding',
      factory: ({ model }) =>
        EditorExtensionRegistry.createImmutableExtension(
          ybinding({
            ytext: (model.sharedModel as any).ysource,
            undoManager: (model.sharedModel as any).undoManager ?? undefined
          })
        )
    });
    const factoryService = new CodeMirrorEditorFactory({
      languages,
      extensions
    });
    const mimeTypeService = new CodeMirrorMimeTypeService(languages);
    return {
      factoryService,
      mimeTypeService
    };
  })();

  export const editorFactory =
    editorServices.factoryService.newInlineEditor.bind(
      editorServices.factoryService
    );

  export const mimeTypeService = editorServices.mimeTypeService;

  /**
   * Get a copy of the default rendermime instance.
   */
  export function defaultRenderMime(): RenderMimeRegistry {
    return testRenderMime();
  }

  export const clipboard = Clipboard.getInstance();

  export const systemClipboard = SystemClipboard.getInstance();

  /**
   * Create a base cell content factory.
   */
  export function createBaseCellFactory(): Cell.IContentFactory {
    return new Cell.ContentFactory({ editorFactory });
  }

  /**
   * Create a new code cell content factory.
   */
  export function createCodeCellFactory(): Cell.IContentFactory {
    return new Cell.ContentFactory({ editorFactory });
  }

  /**
   * Create a cell editor widget.
   */
  export function createCellEditor(model?: CodeCellModel): CodeEditorWrapper {
    return new CodeEditorWrapper({
      model: model ?? new CodeCellModel(),
      factory: editorFactory
    });
  }

  /**
   * Create a default notebook content factory.
   */
  export function createNotebookFactory(): Notebook.IContentFactory {
    return new Notebook.ContentFactory({ editorFactory });
  }

  /**
   * Create a default notebook panel content factory.
   */
  export function createNotebookPanelFactory(): NotebookPanel.IContentFactory {
    return new NotebookPanel.ContentFactory({ editorFactory });
  }

  /**
   * Create a notebook widget.
   */
  export function createNotebook(sessionContext?: ISessionContext): Notebook {
    const parser = Private.createMarkdownParser();
    let history = sessionContext
      ? {
          kernelHistory: new NotebookHistory({ sessionContext: sessionContext })
        }
      : {};
    // Render textual outputs synchronously in tests: the incremental
    // (animation-frame based) pipeline bails out immediately for hosts that
    // are not attached to the document, which is the norm in unit tests that
    // never call `Widget.attach`.
    const sanitizer = new Sanitizer();
    sanitizer.setIncrementalAutolink(false);
    return new Notebook({
      rendermime: new RenderMimeRegistry({
        markdownParser: parser,
        initialFactories: standardRendererFactories,
        sanitizer
      }),
      contentFactory: createNotebookFactory(),
      mimeTypeService,
      notebookConfig: {
        ...StaticNotebook.defaultNotebookConfig,
        windowingMode: 'none'
      },
      ...history
    });
  }

  /**
   * Create a notebook panel widget.
   */
  export function createNotebookPanel(
    context: Context<INotebookModel>
  ): NotebookPanel {
    return new NotebookPanel({
      content: createNotebook(context.sessionContext),
      context
    });
  }

  /**
   * Populate a notebook with default content.
   */
  export function populateNotebook(notebook: Notebook): void {
    const model = new NotebookModel();
    model.fromJSON(DEFAULT_CONTENT);
    notebook.model = model;
  }

  export function createNotebookWidgetFactory(
    toolbarFactory?: (widget: NotebookPanel) => DocumentRegistry.IToolbarItem[]
  ): NotebookWidgetFactory {
    return new NotebookWidgetFactory({
      name: 'notebook',
      fileTypes: ['notebook'],
      rendermime: defaultRenderMime(),
      toolbarFactory,
      contentFactory: createNotebookPanelFactory(),
      mimeTypeService: mimeTypeService,
      editorConfig: defaultEditorConfig
    });
  }

  /**
   * Create a context for a file.
   */
  export async function createMockContext(
    startKernel = false
  ): Promise<Context<INotebookModel>> {
    const path = UUID.uuid4() + '.txt';
    const manager = new ServiceManagerMock();
    const factory = new NotebookModelFactory({});

    const context = new Context({
      sessionDialogs: new SessionContextDialogs(),
      manager,
      factory,
      path,
      kernelPreference: {
        shouldStart: startKernel,
        canStart: startKernel,
        autoStartDefault: startKernel
      }
    });
    await context.initialize(true);
    await context.sessionContext.initialize();
    return context;
  }
}

/**
 * A namespace for private data.
 */
namespace Private {
  let manager: ServiceManager;

  export const notebookFactory = new NotebookModelFactory();

  /**
   * Get or create the service manager singleton.
   */
  export function getManager(): ServiceManager {
    if (!manager) {
      manager = new ServiceManager({ standby: 'never' });
    }
    return manager;
  }

  /**
   * Create a Markdown parser that gives the output of the markedparser
   * extension when no languages are registered.
   *
   * #### Notes
   * Importing the extension would make every package that depends on this
   * one install Mermaid.
   */
  export function createMarkdownParser(): IMarkdownParser {
    let marked: Promise<Marked> | null = null;
    const load = () =>
      (marked ??= import('marked').then(
        ({ Marked }) =>
          new Marked({
            async: true,
            gfm: true,
            renderer: { code: renderCode }
          })
      ));
    return {
      render: async (source: string): Promise<string> =>
        (await load()).parse(source),
      getHeadingTokens: async (
        source: string,
        mathParseOptions?: IRenderMime.ILatexTypesetter.IMathParseOptions
      ): Promise<IMarkdownHeadingToken[]> =>
        getHeadingTokens(await load(), source, mathParseOptions)
    };
  }

  /**
   * Render a code block with a language as the extension does for a language
   * that it cannot highlight.
   */
  function renderCode({ text, lang }: Tokens.Code): string | false {
    if (!lang) {
      return false;
    }
    const code = document.createElement('code');
    code.textContent = text;
    return `<pre><code class="language-${lang}">${code.innerHTML}</code></pre>`;
  }

  /**
   * Find the headings of Markdown source as the extension does.
   */
  function getHeadingTokens(
    marked: Marked,
    source: string,
    mathParseOptions?: IRenderMime.ILatexTypesetter.IMathParseOptions
  ): IMarkdownHeadingToken[] {
    // Single `$` math over several lines is often dollar amounts, so the lexer
    // reads it as text.
    const { text, math } = removeMath(source, mathParseOptions);
    const headings: IMarkdownHeadingToken[] = [];
    let line = 0;
    for (const token of marked.lexer(restoreMath(text, math, spansLines))) {
      const raw = restoreMath(token.raw, math);
      if (
        token.type === 'heading' ||
        (token.type === 'html' && isHeadingTag(token.raw)) ||
        (token.type === 'paragraph' &&
          token.tokens?.some(t => t.type === 'html' && isHeadingTag(t.raw)))
      ) {
        headings.push({ raw, line });
      }
      line += raw.split('\n').length - 1;
    }
    return headings;
  }

  function isHeadingTag(raw: string): boolean {
    return /^<h[1-6]\b[^>]*>/i.test(raw);
  }

  function spansLines(math: string): boolean {
    return /^\$[^$]/.test(math) && math.includes('\n');
  }

  /**
   * Put back the math source hidden by `removeMath` that `filter` accepts,
   * undoing the HTML escaping it applies.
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
