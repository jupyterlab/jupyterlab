// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Sanitizer } from '@jupyterlab/apputils';
import {
  MERMAID_CLASS,
  MERMAID_CODE_CLASS,
  MERMAID_DARK_THEME,
  MERMAID_DEFAULT_THEME,
  MermaidManager
} from '@jupyterlab/mermaid';

import { PromiseDelegate } from '@lumino/coreutils';

import type MermaidType from 'mermaid';
import type {
  MermaidConfig,
  ParseResult,
  Prepared,
  RenderResult
} from 'mermaid';

import { MockMermaidManager, MockThemeManager } from './utils';

// Stands in for the mermaid module that `MermaidManager.getMermaid()` loads.
jest.mock('mermaid', () => ({
  __esModule: true,
  default: {
    initialize: jest.fn(),
    prepare: jest.fn()
  }
}));

/**
 * Create rendered Markdown that shows a figure, sanitized as in a Markdown cell.
 */
function renderedMarkdown(figure: HTMLElement): HTMLElement {
  const markdown = document.createElement('div');
  markdown.className = 'jp-RenderedMarkdown';
  markdown.innerHTML = new Sanitizer().sanitize(figure.outerHTML);
  return markdown;
}

/**
 * A manager whose mermaid parses the given diagram configuration and records
 * the state of the element it renders into.
 */
class ContainerRecordingManager extends MermaidManager {
  config: MermaidConfig = {};
  container: HTMLElement | null = null;
  inertWhileRendering = false;
  containWhileRendering = '';
  connectedWhileRendering = false;
  fail = false;
  /**
   * The style sheet that mermaid adds to the element, in which `SCOPE`
   * stands for the ID selector of the diagram.
   */
  styleSheet = '';
  styleSheetKeptWhileRendering = false;

  async getMermaid(): Promise<typeof MermaidType> {
    const mermaid = {
      prepare: async (): Promise<Prepared> =>
        ({
          diagramType: 'mock-diagram',
          config: this.config,
          parse: {},
          warnings: []
        }) as unknown as Prepared,
      parse: async (): Promise<ParseResult> =>
        ({
          diagramType: 'mock-diagram',
          config: this.config
        }) as unknown as ParseResult,
      render: async (
        id: string,
        text: string,
        container: HTMLElement
      ): Promise<RenderResult> => {
        this.container = container;
        this.inertWhileRendering = container.hasAttribute('inert');
        this.containWhileRendering = container.style.contain;
        this.connectedWhileRendering = container.isConnected;
        if (this.fail) {
          throw new Error('Intentionally failed');
        }
        if (this.styleSheet) {
          const style = document.createElement('style');
          style.textContent = this.styleSheet.replace(/SCOPE/g, `#${id}`);
          container.appendChild(style);
          // Mermaid draws the diagram after it has added the style sheet.
          await Promise.resolve();
          this.styleSheetKeptWhileRendering = style.isConnected;
        }
        return {
          svg: '<svg></svg>',
          diagramType: 'mock-diagram',
          width: 0,
          height: 0,
          warnings: []
        };
      }
    };
    return mermaid as unknown as typeof MermaidType;
  }
}

describe('@jupyterlab/mermaid', () => {
  describe('MermaidManager', () => {
    describe('#constructor()', () => {
      it('should react to themeManager themeChanged', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        let emitted = false;
        manager.themeChanged.connect(() => {
          emitted = true;
        });

        await themes.setTheme('JupyterLab Dark');
        expect(emitted).toBe(true);
        manager.dispose();
      });

      it('should configure mermaid with the dark theme for a dark JupyterLab theme', async () => {
        const themes = new MockThemeManager();
        const manager = new MermaidManager({
          themes: themes.asThemeManager()
        });
        const mermaid = await manager.getMermaid();

        await themes.setTheme('JupyterLab Dark');
        expect(mermaid.initialize).toHaveBeenLastCalledWith(
          expect.objectContaining({ theme: MERMAID_DARK_THEME })
        );
        manager.dispose();
      });

      it('should not emit themeChanged when the theme manager reloads the same theme', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        let emitted = false;
        manager.themeChanged.connect(() => {
          emitted = true;
        });

        // The theme manager reloads the current theme on a font size change.
        await themes.setTheme('JupyterLab Light');
        expect(emitted).toBe(false);
        manager.dispose();
      });
    });

    describe('#initialize()', () => {
      it('should emit themeChanged signal on initialize', () => {
        const manager = new MermaidManager();
        let emitted = false;
        manager.themeChanged.connect(() => {
          emitted = true;
        });
        manager.initialize();
        expect(emitted).toBe(true);
        manager.dispose();
      });

      it('should clear cached diagrams', async () => {
        const manager = new MockMermaidManager();
        const text = 'graph TD; A --> B;';
        await manager.renderFigure(text);
        expect(manager.getCachedFigure(text)).not.toBeNull();

        manager.initialize();
        expect(manager.getCachedFigure(text)).toBeNull();
        manager.dispose();
      });

      it('should redraw a diagram in the new theme when its Markdown is added to the document again', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        // Not in the document, as in a Markdown cell in edit mode.
        const markdown = renderedMarkdown(
          await manager.renderFigure('graph TD; A --> B;')
        );
        // The cell that shows the Markdown again is in the document.
        const cell = document.createElement('div');
        document.body.appendChild(cell);

        try {
          await themes.setTheme('JupyterLab Dark');
          cell.appendChild(markdown);
          await new Promise(resolve => setTimeout(resolve, 0));

          expect(decodeURIComponent(markdown.innerHTML)).toContain(
            'data-theme="dark"'
          );
        } finally {
          cell.remove();
          manager.dispose();
        }
      });

      it('should not redraw a diagram drawn in the current theme when its Markdown is added to the document', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        const text = 'graph TD; A --> B;';
        await manager.renderFigure(text);
        await themes.setTheme('JupyterLab Dark');
        const markdown = renderedMarkdown(await manager.renderFigure(text));
        const renderSpy = jest.spyOn(manager, 'renderFigure');

        try {
          document.body.appendChild(markdown);
          await new Promise(resolve => setTimeout(resolve, 0));

          expect(renderSpy).not.toHaveBeenCalled();
        } finally {
          markdown.remove();
          manager.dispose();
        }
      });
    });

    describe('#refreshDiagrams()', () => {
      it('should refresh markdown-rendered diagrams in the DOM', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });

        // Render initial figure (light theme)
        const text = 'graph TD; A --> B;';
        const initialFigure = await manager.renderFigure(text);

        // Create a markdown container imitating a MarkdownCell or MarkdownViewer
        const container = document.createElement('div');
        container.className = 'jp-RenderedMarkdown';
        const diagramEl = document.createElement('div');
        diagramEl.className = MERMAID_CLASS;
        diagramEl.replaceChildren(
          ...Array.from(initialFigure.childNodes).map(c => c.cloneNode(true))
        );
        container.appendChild(diagramEl);
        document.body.appendChild(container);

        try {
          expect(decodeURIComponent(diagramEl.innerHTML)).toContain(
            'data-theme="default"'
          );

          // Switch theme to dark, and let the refresh it starts finish
          await themes.setTheme('JupyterLab Dark');
          await new Promise(resolve => setTimeout(resolve, 0));

          expect(decodeURIComponent(diagramEl.innerHTML)).toContain(
            'data-theme="dark"'
          );
        } finally {
          container.remove();
          manager.dispose();
        }
      });

      it('should not redraw diagrams outside rendered Markdown', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        const figure = await manager.renderFigure('graph TD; A --> B;');

        // The node of a `RenderedMermaid` widget, which redraws itself
        const node = document.createElement('div');
        node.className = MERMAID_CLASS;
        node.replaceChildren(
          ...Array.from(figure.childNodes).map(c => c.cloneNode(true))
        );
        document.body.appendChild(node);

        try {
          await themes.setTheme('JupyterLab Dark');
          await new Promise(resolve => setTimeout(resolve, 0));

          expect(decodeURIComponent(node.innerHTML)).toContain(
            'data-theme="default"'
          );
        } finally {
          node.remove();
          manager.dispose();
        }
      });

      it('should preserve accessible attributes and code after refresh', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });

        const text = 'graph TD; A --> B;';
        const figure = await manager.renderFigure(text);

        const markdown = document.createElement('div');
        markdown.className = 'jp-RenderedMarkdown';
        const container = document.createElement('div');
        container.className = MERMAID_CLASS;
        container.replaceChildren(
          ...Array.from(figure.childNodes).map(c => c.cloneNode(true))
        );
        markdown.appendChild(container);
        document.body.appendChild(markdown);

        try {
          await themes.setTheme('JupyterLab Dark');
          await new Promise(resolve => setTimeout(resolve, 0));

          const code = container.querySelector(`.${MERMAID_CODE_CLASS}`);
          expect(code).not.toBeNull();
          expect(code?.textContent).toBe(text);
          expect(decodeURIComponent(container.innerHTML)).toContain(
            'data-theme="dark"'
          );
        } finally {
          markdown.remove();
          manager.dispose();
        }
      });

      it('should redraw a refreshed diagram in the next theme when its Markdown is added to the document again', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        const markdown = renderedMarkdown(
          await manager.renderFigure('graph TD; A --> B;')
        );
        document.body.appendChild(markdown);

        try {
          await themes.setTheme('JupyterLab Dark');
          await new Promise(resolve => setTimeout(resolve, 0));
          markdown.remove();
          await themes.setTheme('JupyterLab Light');
          document.body.appendChild(markdown);
          await new Promise(resolve => setTimeout(resolve, 0));

          expect(decodeURIComponent(markdown.innerHTML)).toContain(
            'data-theme="default"'
          );
        } finally {
          markdown.remove();
          manager.dispose();
        }
      });

      it('should not interpret HTML meta-characters in diagram source as HTML elements', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });

        const maliciousText =
          'graph TD; A["<img src=x onerror=alert(1)>"] --> B;';
        const initialFigure = await manager.renderFigure(maliciousText);

        const markdown = document.createElement('div');
        markdown.className = 'jp-RenderedMarkdown';
        const container = document.createElement('div');
        container.className = MERMAID_CLASS;
        container.replaceChildren(
          ...Array.from(initialFigure.childNodes).map(c => c.cloneNode(true))
        );
        markdown.appendChild(container);
        document.body.appendChild(markdown);

        try {
          await themes.setTheme('JupyterLab Dark');
          await manager.refreshDiagrams();

          const code = container.querySelector(`.${MERMAID_CODE_CLASS}`);
          expect(code).not.toBeNull();
          expect(code?.textContent).toBe(maliciousText);

          const imgElements = container.querySelectorAll('img');
          for (const img of imgElements) {
            expect(img.getAttribute('onerror')).toBeNull();
          }
        } finally {
          markdown.remove();
          manager.dispose();
        }
      });
    });

    describe('#renderFigure()', () => {
      it('should draw in the new theme when the theme changes during the render', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        const gate = new PromiseDelegate<void>();
        manager.mockMermaid.nextRenderGate = gate.promise;
        const text = 'graph TD; A --> B;';

        const rendering = manager.renderFigure(text);
        await new Promise(resolve => setTimeout(resolve, 0));
        await themes.setTheme('JupyterLab Dark');
        gate.resolve();
        const figure = await rendering;

        expect(decodeURIComponent(figure.innerHTML)).toContain(
          'data-theme="dark"'
        );
        manager.dispose();
      });
    });

    describe('#renderSvg()', () => {
      it('should render into an inert, contained element', async () => {
        const manager = new ContainerRecordingManager();
        await manager.renderSvg('graph TD; A --> B;');

        expect(manager.connectedWhileRendering).toBe(true);
        expect(manager.inertWhileRendering).toBe(true);
        expect(manager.containWhileRendering).toBe('strict');
        expect(manager.container?.isConnected).toBe(false);
        manager.dispose();
      });

      it('should remove the element when rendering fails', async () => {
        const manager = new ContainerRecordingManager();
        manager.fail = true;

        await expect(manager.renderSvg('graph TD; A --> B;')).rejects.toThrow(
          'Intentionally failed'
        );
        expect(manager.inertWhileRendering).toBe(true);
        expect(manager.container?.isConnected).toBe(false);
        manager.dispose();
      });

      it.each([
        [
          'a brace in a nested theme variable',
          { themeVariables: { radar: { axisColor: 'red}' } } }
        ],
        ['a brace in the look', { look: 'classic{' }],
        ['a double quote in the theme', { theme: 'base"' }],
        [
          'a single quote in a theme variable',
          { themeVariables: { lineColor: "red'" } }
        ],
        [
          'a backslash in a diagram option',
          { flowchart: { curve: 'basis\\' } }
        ],
        ['a brace in a key', { themeVariables: { 'a{': 'red' } }]
      ] as [string, MermaidConfig][])(
        'should not render a diagram with %s',
        async (_, config) => {
          const manager = new ContainerRecordingManager();
          manager.config = config;

          await expect(manager.renderSvg('graph TD; A --> B;')).rejects.toThrow(
            'must not contain'
          );
          expect(manager.container).toBeNull();
          manager.dispose();
        }
      );

      it('should render a diagram whose configuration has no unsafe characters', async () => {
        const manager = new ContainerRecordingManager();
        manager.config = {
          theme: 'redux-color',
          look: 'handDrawn',
          themeVariables: {
            primaryColor: '#0a0b0c',
            radar: { axisColor: 'rgb(1, 2, 3)' }
          },
          gantt: { axisFormat: '%Y-%m-%d', tickInterval: '1week' }
        };

        await manager.renderSvg('graph TD; A --> B;');
        expect(manager.container).not.toBeNull();
        manager.dispose();
      });

      it.each([
        ['a rule for another element', 'body { opacity: 0; }'],
        [
          'a rule for the diagram and another element',
          'SCOPE .node, span { opacity: 0; }'
        ],
        ['a rule for an element with a longer ID', 'SCOPE0 { opacity: 0; }'],
        [
          'a rule for another element after a selector that browsers keep as written',
          'SCOPE :is(& ]), body { opacity: 0; }'
        ],
        [
          'a rule for another element in a media query',
          '@media all { span { opacity: 0; } }'
        ],
        ['a font face', '@font-face { font-family: serif; }']
      ])('should not render a diagram with %s', async (_, styleSheet) => {
        const manager = new ContainerRecordingManager();
        manager.styleSheet = styleSheet;

        await expect(manager.renderSvg('graph TD; A --> B;')).rejects.toThrow(
          'must not apply outside'
        );
        manager.dispose();
      });

      it('should remove a style sheet with a rule for another element while rendering', async () => {
        const manager = new ContainerRecordingManager();
        manager.styleSheet = 'SCOPE .node { fill: red; } body { opacity: 0; }';

        await expect(manager.renderSvg('graph TD; A --> B;')).rejects.toThrow();
        expect(manager.styleSheetKeptWhileRendering).toBe(false);
        manager.dispose();
      });

      it('should render a diagram whose style sheet is limited to the diagram', async () => {
        const manager = new ContainerRecordingManager();
        manager.styleSheet = [
          'SCOPE { fill: red; }',
          'SCOPE .node, SCOPE .label:not(.a), SCOPE [id$="-arrowhead"] path { fill: red; }',
          '@keyframes dash { from { opacity: 0; } to { opacity: 1; } }',
          '@media all { SCOPE .node { fill: red; } }'
        ].join('\n');

        await manager.renderSvg('graph TD; A --> B;');
        expect(manager.styleSheetKeptWhileRendering).toBe(true);
        manager.dispose();
      });

      it('should render with the theme given in the options', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        await themes.setTheme('JupyterLab Dark');

        const info = await manager.renderSvg('graph TD; A --> B;', {
          theme: MERMAID_DEFAULT_THEME
        });
        expect(info.svg).toContain('data-theme="default"');
        manager.dispose();
      });

      it('should render with the theme of the user interface after a render with another theme', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        await themes.setTheme('JupyterLab Dark');
        await manager.renderSvg('graph TD; A --> B;', {
          theme: MERMAID_DEFAULT_THEME
        });

        const info = await manager.renderSvg('graph TD; C --> D;');
        expect(info.svg).toContain('data-theme="dark"');
        manager.dispose();
      });

      it('should render the same SVG for the same source every time', async () => {
        const manager = new MockMermaidManager();
        const text = 'graph TD; A --> B;';
        const first = await manager.renderSvg(text);
        await manager.renderSvg('graph TD; C --> D;');
        // Clears the cached renders
        manager.initialize();

        // A stored SVG that changed with the render order would mark the
        // notebook as modified.
        const second = await manager.renderSvg(text);
        expect(second.svg).toBe(first.svg);
        manager.dispose();
      });
    });

    describe('#makeMermaidFigure()', () => {
      let manager: MermaidManager;

      beforeEach(() => {
        manager = new MermaidManager();
      });

      afterEach(() => {
        manager.dispose();
      });

      it('should add a screen-reader caption for accessible descriptions', () => {
        const figure = manager.makeMermaidFigure({
          text: 'graph TD; A --> B;',
          svg: '<svg></svg>',
          accessibleDescription: 'This diagram has one edge from A to B.'
        });

        const caption = figure.querySelector('figcaption');

        expect(caption).not.toBeNull();
        expect(caption?.textContent).toBe(
          'This diagram has one edge from A to B.'
        );
        expect(caption?.className).toBe('jp-sr-only');
      });

      it('should not add a caption when accessible description is unavailable', () => {
        const figure = manager.makeMermaidFigure({
          text: 'graph TD; A --> B;',
          svg: '<svg></svg>'
        });

        expect(figure.querySelector('figcaption')).toBeNull();
      });
    });

    describe('#dispose()', () => {
      it('should dispose manager and disconnect receivers', () => {
        const manager = new MermaidManager();
        let emitted = false;
        manager.themeChanged.connect(() => {
          emitted = true;
        });

        expect(manager.isDisposed).toBe(false);
        manager.dispose();
        expect(manager.isDisposed).toBe(true);

        manager.initialize();
        expect(emitted).toBe(false);
      });

      it('should not redraw a diagram when its Markdown is added to the document after disposal', async () => {
        const themes = new MockThemeManager();
        const manager = new MockMermaidManager({
          themes: themes.asThemeManager()
        });
        const markdown = renderedMarkdown(
          await manager.renderFigure('graph TD; A --> B;')
        );
        await themes.setTheme('JupyterLab Dark');
        manager.dispose();

        try {
          document.body.appendChild(markdown);
          await new Promise(resolve => setTimeout(resolve, 0));

          expect(decodeURIComponent(markdown.innerHTML)).toContain(
            'data-theme="default"'
          );
        } finally {
          markdown.remove();
        }
      });
    });
  });
});
