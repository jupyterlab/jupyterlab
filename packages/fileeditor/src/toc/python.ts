// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

/*eslint no-invalid-regexp: ["error", { "allowConstructorFlags": ["d"] }]*/

import type {
  DocumentRegistry,
  IDocumentWidget
} from '@jupyterlab/docregistry';
import type { TableOfContents } from '@jupyterlab/toc';
import { TableOfContentsModel } from '@jupyterlab/toc';
import type { Widget } from '@lumino/widgets';
import type { FileEditor } from '../widget';
import type { IEditorHeading } from './factory';
import { EditorTableOfContentsFactory } from './factory';

type RegExpExecArrayWithIndices = RegExpExecArray & {
  indices: [number, number][];
};

/**
 * Regular expression to create the outline
 */
// TypeScript accepts the `d` flag in a literal only for an ES2022 target.
// eslint-disable-next-line prefer-regex-literals
const KEYWORDS = new RegExp('^\\s*(class |def |async def |from |import )', 'd');

/**
 * Table of content model for Python files.
 */
export class PythonTableOfContentsModel extends TableOfContentsModel<
  IEditorHeading,
  IDocumentWidget<FileEditor, DocumentRegistry.IModel>
> {
  /**
   * Type of document supported by the model.
   *
   * #### Notes
   * A `data-document-type` attribute with this value will be set
   * on the tree view `.jp-TableOfContents-content[data-document-type="..."]`
   */
  get documentType(): string {
    return 'python';
  }

  /**
   * Produce the headings for a document.
   *
   * @returns The list of new headings or `null` if nothing needs to be updated.
   */
  protected async getHeadings(): Promise<IEditorHeading[] | null> {
    if (!this.isActive) {
      return Promise.resolve(null);
    }

    const { pythonLanguage } = await import('@codemirror/lang-python');

    // Split the text into lines:
    const source = this.widget.content.model.sharedModel.getSource();
    const lines = source.split('\n');
    const tree = pythonLanguage.parser.parse(source);

    // Iterate over the lines to get the heading level and text for each line:
    let headings = new Array<IEditorHeading>();
    let processingImports = false;

    let indent = 1;

    let lineIdx = -1;
    let offset = 0;
    for (const line of lines) {
      lineIdx++;
      const lineOffset = offset;
      offset += line.length + 1;
      const hasKeyword = KEYWORDS.exec(line);
      if (hasKeyword) {
        // Index 0 contains the spaces, index 1 is the keyword group
        const [start] = (hasKeyword as RegExpExecArrayWithIndices).indices[1];
        const node = tree.resolveInner(lineOffset + start, 1);
        if (node.name === 'String' || node.name === 'FormatString') {
          continue;
        }
        if (indent === 1 && start > 0) {
          indent = start;
        }

        const isImport = ['from ', 'import '].includes(hasKeyword[1]);
        if (isImport && processingImports) {
          continue;
        }
        processingImports = isImport;

        const level = 1 + start / indent;

        if (level > this.configuration.maximalDepth) {
          continue;
        }

        headings.push({
          text: line.slice(start),
          level,
          line: lineIdx
        });
      }
    }

    return Promise.resolve(headings);
  }
}

/**
 * Table of content model factory for Python files.
 */
export class PythonTableOfContentsFactory extends EditorTableOfContentsFactory {
  /**
   * Whether the factory can handle the widget or not.
   *
   * @param widget - widget
   * @returns boolean indicating a ToC can be generated
   */
  isApplicable(widget: Widget): boolean {
    const isApplicable = super.isApplicable(widget);

    if (isApplicable && Private.isFileEditorWidget(widget)) {
      let mime = widget.content.model.mimeType;
      return Boolean(
        mime &&
        (mime === 'application/x-python-code' || mime === 'text/x-python')
      );
    }
    return false;
  }

  /**
   * Create a new table of contents model for the widget
   *
   * @param widget - widget
   * @param configuration - Table of contents configuration
   * @returns The table of contents model
   */
  protected _createNew(
    widget: IDocumentWidget<FileEditor>,
    configuration?: TableOfContents.IConfig
  ): PythonTableOfContentsModel {
    return new PythonTableOfContentsModel(widget, configuration);
  }
}

namespace Private {
  export function isFileEditorWidget(
    widget: Widget
  ): widget is IDocumentWidget<FileEditor, DocumentRegistry.IModel> {
    return 'content' in widget;
  }
}
