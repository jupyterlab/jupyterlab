// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { MermaidManager } from '@jupyterlab/mermaid';

import type MermaidType from 'mermaid';
import type { MermaidConfig, ParseResult, RenderResult } from 'mermaid';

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
    const mermaid: Pick<typeof MermaidType, 'parse' | 'render'> = {
      parse: async (): Promise<ParseResult> => ({
        diagramType: 'mock-diagram',
        config: this.config
      }),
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
        return { svg: '<svg></svg>', diagramType: 'mock-diagram' };
      }
    };
    return mermaid as typeof MermaidType;
  }
}

describe('@jupyterlab/mermaid', () => {
  describe('MermaidManager.makeMermaidFigure()', () => {
    let manager: MermaidManager;

    beforeEach(() => {
      manager = new MermaidManager();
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

  describe('MermaidManager.renderSvg()', () => {
    it('should render into an inert, contained element', async () => {
      const manager = new ContainerRecordingManager();
      await manager.renderSvg('graph TD; A --> B;');

      expect(manager.connectedWhileRendering).toBe(true);
      expect(manager.inertWhileRendering).toBe(true);
      expect(manager.containWhileRendering).toBe('strict');
      expect(manager.container?.isConnected).toBe(false);
    });

    it('should remove the element when rendering fails', async () => {
      const manager = new ContainerRecordingManager();
      manager.fail = true;

      await expect(manager.renderSvg('graph TD; A --> B;')).rejects.toThrow(
        'Intentionally failed'
      );
      expect(manager.inertWhileRendering).toBe(true);
      expect(manager.container?.isConnected).toBe(false);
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
      ['a backslash in a diagram option', { flowchart: { curve: 'basis\\' } }],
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
    });

    it('should remove a style sheet with a rule for another element while rendering', async () => {
      const manager = new ContainerRecordingManager();
      manager.styleSheet = 'SCOPE .node { fill: red; } body { opacity: 0; }';

      await expect(manager.renderSvg('graph TD; A --> B;')).rejects.toThrow();
      expect(manager.styleSheetKeptWhileRendering).toBe(false);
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
    });
  });
});
