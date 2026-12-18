// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IDocumentWidget } from '@jupyterlab/docregistry';
import type { FileEditor } from '@jupyterlab/fileeditor';
import { LaTeXTableOfContentsModel } from '@jupyterlab/fileeditor';
import { signalToPromise } from '@jupyterlab/testing';

describe('LaTeXTableOfContentsModel', () => {
  describe('#getHeadings()', () => {
    it.each([
      ['section', 'Results'],
      ['subsection', 'Results'],
      ['subsubsection', 'Results'],
      ['section*', 'Results'],
      ['subsection*', 'Results'],
      ['subsubsection*', 'Results'],
      ['section*', String.raw`The $\mathbb{R}^n$ case`],
      ['subsubsection*', String.raw`Using \texttt{numpy} arrays`],
      ['section', String.raw`Results with \textbf{nested {groups}}`],
      ['section', String.raw`Results ending with \\`],
      ['section', String.raw`Results with \{escaped\} braces`]
    ])(
      'should exclude trailing commands from %s{%s}',
      async (command, title) => {
        const widget = {
          content: {
            model: {
              sharedModel: {
                getSource: () => `\\${command}{${title}}\\label{sec:results}`
              }
            }
          }
        } as unknown as IDocumentWidget<FileEditor>;
        const model = new LaTeXTableOfContentsModel(widget);
        try {
          const changed = signalToPromise(model.headingsChanged);
          model.isActive = true;
          await changed;
          expect(model.headings).toHaveLength(1);
          expect(model.headings[0].text).toBe(title);
        } finally {
          model.dispose();
        }
      }
    );
  });
});
