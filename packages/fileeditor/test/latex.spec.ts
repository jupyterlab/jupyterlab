// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IDocumentWidget } from '@jupyterlab/docregistry';
import type { FileEditor } from '@jupyterlab/fileeditor';
import { LaTeXTableOfContentsModel } from '@jupyterlab/fileeditor';

describe('LaTeXTableOfContentsModel', () => {
  describe('#getHeadings()', () => {
    it('should include the short title of a section with an optional argument', async () => {
      const widget = {
        content: {
          model: {
            sharedModel: {
              getSource: () =>
                '\\section{Introduction}\n\\section[Methods]{Detailed experimental methods}\n\\section{Conclusion}'
            }
          }
        }
      } as unknown as IDocumentWidget<FileEditor>;
      const model = new LaTeXTableOfContentsModel(widget);
      try {
        model.isActive = true;
        await model.refresh();
        expect(model.headings.map(heading => heading.text)).toEqual([
          'Introduction',
          'Methods',
          'Conclusion'
        ]);
      } finally {
        model.dispose();
      }
    });
  });
});
