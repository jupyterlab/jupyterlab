// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { TableOfContentsWidget } from '@jupyterlab/toc';
import type { TableOfContents } from '@jupyterlab/toc';
import { framePromise } from '@jupyterlab/testing';
import { VDomModel } from '@jupyterlab/ui-components';
import { Widget } from '@lumino/widgets';

class TestModel extends VDomModel {
  activeHeading: TableOfContents.IHeading | null = null;
  documentType = 'notebook';
  headings: TableOfContents.IHeading[] = [
    { text: 'Energy $E = mc^2$', level: 1 }
  ];

  setActiveHeading(): void {
    // no-op
  }

  toggleCollapse(): void {
    // no-op
  }
}

describe('TableOfContentsWidget', () => {
  describe('#render()', () => {
    it('should typeset equations in headings', async () => {
      const typeset = jest.fn();
      const widget = new TableOfContentsWidget({
        model: new TestModel() as unknown as TableOfContents.Model,
        placeholderHeadline: 'No Headings',
        placeholderText: 'No headings',
        latexTypesetter: { typeset }
      });

      Widget.attach(widget, document.body);
      await framePromise();
      await framePromise();

      expect(typeset).toHaveBeenCalledTimes(1);
      const element = typeset.mock.calls[0][0] as HTMLElement;
      expect(element.textContent).toContain('$E = mc^2$');

      widget.dispose();
    });

    it('should typeset only the math segments of a heading', async () => {
      const typeset = jest.fn();
      const model = new TestModel();
      model.headings = [
        {
          text: 'The $HOME variable and $x = 1$ costs $5',
          level: 1,
          segments: [
            { text: 'The $HOME variable and ' },
            { text: '$x = 1$', math: true },
            { text: ' costs $5' }
          ]
        }
      ];
      const widget = new TableOfContentsWidget({
        model: model as unknown as TableOfContents.Model,
        placeholderHeadline: 'No Headings',
        placeholderText: 'No headings',
        latexTypesetter: { typeset }
      });

      Widget.attach(widget, document.body);
      await framePromise();
      await framePromise();

      expect(typeset).toHaveBeenCalledTimes(1);
      const element = typeset.mock.calls[0][0] as HTMLElement;
      expect(element.textContent).toBe('$x = 1$');
      expect(widget.node.textContent).toContain('The $HOME variable and ');
      expect(widget.node.textContent).toContain(' costs $5');

      widget.dispose();
    });

    it('should typeset math segments with the heading math options', async () => {
      const typeset = jest.fn();
      const withParseOptions = jest.fn(() => ({ typeset }));
      const model = new TestModel();
      model.headings = [
        {
          text: 'Energy $$E = mc^2$$',
          level: 1,
          segments: [
            { text: 'Energy ' },
            { text: '$$E = mc^2$$', math: true }
          ],
          mathParseOptions: { dollarInlineMath: false }
        }
      ];
      const widget = new TableOfContentsWidget({
        model: model as unknown as TableOfContents.Model,
        placeholderHeadline: 'No Headings',
        placeholderText: 'No headings',
        latexTypesetter: { typeset: jest.fn(), withParseOptions }
      });

      Widget.attach(widget, document.body);
      await framePromise();
      await framePromise();

      expect(withParseOptions).toHaveBeenCalledWith({
        dollarInlineMath: false
      });
      expect(typeset).toHaveBeenCalledTimes(1);
      const element = typeset.mock.calls[0][0] as HTMLElement;
      expect(element.textContent).toBe('$$E = mc^2$$');

      widget.dispose();
    });

    it('should not typeset headings of code documents', async () => {
      const typeset = jest.fn();
      const model = new TestModel();
      model.documentType = 'python';
      model.headings = [{ text: '$HOME and $PATH', level: 1 }];
      const widget = new TableOfContentsWidget({
        model: model as unknown as TableOfContents.Model,
        placeholderHeadline: 'No Headings',
        placeholderText: 'No headings',
        latexTypesetter: { typeset }
      });

      Widget.attach(widget, document.body);
      await framePromise();
      await framePromise();

      expect(typeset).not.toHaveBeenCalled();

      widget.dispose();
    });
  });
});
