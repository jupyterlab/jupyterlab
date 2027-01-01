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
      } as unknown as TableOfContents.IOptions);

      Widget.attach(widget, document.body);
      await framePromise();
      await framePromise();

      expect(typeset).toHaveBeenCalledTimes(1);
      const element = typeset.mock.calls[0][0] as HTMLElement;
      expect(element.textContent).toContain('$E = mc^2$');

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
      } as unknown as TableOfContents.IOptions);

      Widget.attach(widget, document.body);
      await framePromise();
      await framePromise();

      expect(typeset).not.toHaveBeenCalled();

      widget.dispose();
    });
  });
});
