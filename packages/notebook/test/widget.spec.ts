// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { CommandLinker, Printing } from '@jupyterlab/apputils';
import type { Cell, ICodeCellModel } from '@jupyterlab/cells';
import {
  CodeCell,
  CodeCellModel,
  MarkdownCell,
  MarkdownCellModel,
  RawCell,
  RawCellModel
} from '@jupyterlab/cells';
import type { INotebookModel } from '@jupyterlab/notebook';
import {
  Notebook,
  NotebookActions,
  NotebookModel,
  NotebookPanel,
  StaticNotebook
} from '@jupyterlab/notebook';
import {
  dismissDialog,
  framePromise,
  JupyterServer,
  signalToPromise,
  sleep
} from '@jupyterlab/testing';
import { CommandRegistry } from '@lumino/commands';
import { PromiseDelegate } from '@lumino/coreutils';
import type { Message } from '@lumino/messaging';
import { MessageLoop } from '@lumino/messaging';
import { Widget } from '@lumino/widgets';
import { generate, simulate } from 'simulate-event';
import * as utils from './utils';
import type { CodeMirrorEditor } from '@jupyterlab/codemirror';
import type {
  IMarkdownHeadingToken,
  IMarkdownParser
} from '@jupyterlab/rendermime';
import { yUndoManagerFacet } from '@jupyterlab/codemirror/lib/extensions/yundomanager';

const server = new JupyterServer();

beforeAll(async () => {
  await server.start();
}, 30000);

afterAll(async () => {
  await server.shutdown();
});

const contentFactory = utils.createNotebookFactory();
const editorConfig = utils.defaultEditorConfig;
const rendermime = utils.defaultRenderMime();
const notebookConfig: StaticNotebook.INotebookConfig = {
  ...StaticNotebook.defaultNotebookConfig,
  windowingMode: 'none'
};

const options: Notebook.IOptions = {
  rendermime,
  contentFactory,
  mimeTypeService: utils.mimeTypeService,
  editorConfig,
  notebookConfig
};

const getMarkdownHeading = (
  content: string
): { level: number; text: string } | null => {
  let level = 0;
  while (level < content.length && level < 6 && content[level] === '#') {
    level++;
  }
  if (level === 0 || ![' ', '\t'].includes(content[level])) {
    return null;
  }
  return { level, text: content.slice(level).trim() };
};
const headingParser: IMarkdownParser = {
  render: async (content: string) => {
    const heading = getMarkdownHeading(content);
    if (!heading) {
      return content;
    }
    return `<h${heading.level}>${heading.text}</h${heading.level}>`;
  },
  getHeadingTokens: async (
    content: string
  ): Promise<IMarkdownHeadingToken[]> => {
    return content
      .split('\n')
      .map((line, lineNumber) => ({ line: lineNumber, raw: line }))
      .filter(token => getMarkdownHeading(token.raw) !== null);
  }
};

function createWidget(): LogStaticNotebook {
  const model = new NotebookModel();
  const widget = new LogStaticNotebook(options);
  widget.model = model;
  return widget;
}

class LogStaticNotebook extends StaticNotebook {
  methods: string[] = [];

  protected onUpdateRequest(msg: Message): void {
    super.onUpdateRequest(msg);
    this.methods.push('onUpdateRequest');
  }

  protected onModelChanged(
    oldValue: INotebookModel,
    newValue: INotebookModel
  ): void {
    super.onModelChanged(oldValue, newValue);
    this.methods.push('onModelChanged');
  }

  protected onMetadataChanged(model: any, args: any): void {
    super.onMetadataChanged(model, args);
    this.methods.push('onMetadataChanged');
  }

  protected onCellInserted(index: number, cell: Cell): void {
    super.onCellInserted(index, cell);
    this.methods.push('onCellInserted');
  }

  protected onCellRemoved(index: number, cell: Cell): void {
    super.onCellRemoved(index, cell);
    this.methods.push('onCellRemoved');
  }
}

class LogNotebook extends Notebook {
  events: string[] = [];

  methods: string[] = [];

  handleEvent(event: Event): void {
    this.events.push(event.type);
    super.handleEvent(event);
  }

  protected onAfterAttach(msg: Message): void {
    super.onAfterAttach(msg);
    this.methods.push('onAfterAttach');
  }

  protected onBeforeDetach(msg: Message): void {
    super.onBeforeDetach(msg);
    this.methods.push('onBeforeDetach');
  }

  protected onActivateRequest(msg: Message): void {
    super.onActivateRequest(msg);
    this.methods.push('onActivateRequest');
  }

  protected onUpdateRequest(msg: Message): void {
    super.onUpdateRequest(msg);
    this.methods.push('onUpdateRequest');
  }

  protected onCellInserted(index: number, cell: Cell): void {
    super.onCellInserted(index, cell);
    this.methods.push('onCellInserted');
  }

  protected onCellRemoved(index: number, cell: Cell): void {
    super.onCellRemoved(index, cell);
    this.methods.push('onCellRemoved');
  }
}

class ViewOnlyNotebookFactory extends NotebookPanel.ContentFactory {
  override createCodeCell(options: CodeCell.IOptions): CodeCell {
    const cell = super.createCodeCell(options);
    cell.syncEditable = false;
    cell.readOnly = true;
    return cell;
  }
}

function createActiveWidget(): LogNotebook {
  const model = new NotebookModel();
  const widget = new LogNotebook(options);
  widget.model = model;
  return widget;
}

function selected(nb: Notebook): number[] {
  const selected: number[] = [];
  const cells = nb.widgets;
  for (let i = 0; i < cells.length; i++) {
    if (nb.isSelected(cells[i])) {
      selected.push(i);
    }
  }
  return selected;
}

describe('@jupyter/notebook', () => {
  describe('StaticNotebook', () => {
    describe('#constructor()', () => {
      it('should create a notebook widget', () => {
        const widget = new StaticNotebook(options);
        expect(widget).toBeInstanceOf(StaticNotebook);
      });

      it('should add the `jp-Notebook` class', () => {
        const widget = new StaticNotebook(options);
        expect(widget.hasClass('jp-Notebook')).toBe(true);
      });

      it('should accept an optional render', () => {
        const widget = new StaticNotebook(options);
        expect(widget.contentFactory).toBe(contentFactory);
      });

      it('should accept an optional editor config', () => {
        const widget = new StaticNotebook(options);
        expect(widget.editorConfig).toBe(editorConfig);
      });
    });

    describe('#modelChanged', () => {
      it('should be emitted when the model changes', () => {
        const widget = new StaticNotebook(options);
        const model = new NotebookModel();
        let called = false;
        widget.modelChanged.connect((sender, args) => {
          expect(sender).toBe(widget);
          expect(args).toBeUndefined();
          called = true;
        });
        widget.model = model;
        expect(called).toBe(true);
      });
    });

    describe('#modelContentChanged', () => {
      it('should be emitted when a cell is added', () => {
        const widget = new StaticNotebook(options);
        widget.model = new NotebookModel();
        let called = false;
        widget.modelContentChanged.connect(() => {
          called = true;
        });
        widget.model!.sharedModel.insertCell(0, { cell_type: 'code' });
        expect(called).toBe(true);
      });

      it('should be emitted when metadata is set', () => {
        const widget = new StaticNotebook(options);
        widget.model = new NotebookModel();
        let called = false;
        widget.modelContentChanged.connect(() => {
          called = true;
        });
        widget.model!.setMetadata('foo', 1);
        expect(called).toBe(true);
      });
    });

    describe('#model', () => {
      it('should get the model for the widget', () => {
        const widget = new StaticNotebook(options);
        expect(widget.model).toBeNull();
      });

      it('should set the model for the widget', () => {
        const widget = new StaticNotebook(options);
        const model = new NotebookModel();
        widget.model = model;
        expect(widget.model).toBe(model);
      });

      it('should emit the `modelChanged` signal', () => {
        const widget = new StaticNotebook(options);
        const model = new NotebookModel();
        widget.model = model;
        let called = false;
        widget.modelChanged.connect(() => {
          called = true;
        });
        widget.model = new NotebookModel();
        expect(called).toBe(true);
      });

      it('should be a no-op if the value does not change', () => {
        const widget = new StaticNotebook(options);
        const model = new NotebookModel();
        widget.model = model;
        let called = false;
        widget.modelChanged.connect(() => {
          called = true;
        });
        widget.model = model;
        expect(called).toBe(false);
      });

      it('should add the model cells to the layout', () => {
        const widget = new LogStaticNotebook(options);
        const model = new NotebookModel();
        model.fromJSON(utils.DEFAULT_CONTENT);
        widget.model = model;
        expect(widget.widgets.length).toBe(model.cells.length);
      });

      it('should add a default cell if the notebook model is empty', () => {
        const widget = new LogStaticNotebook(options);
        const model1 = new NotebookModel();
        expect(model1.cells.length).toBe(0);

        widget.model = model1;
        expect(model1.cells.length).toBe(1);
        expect(model1.cells.get(0).type).toBe('code');

        widget.notebookConfig = {
          ...widget.notebookConfig,
          defaultCell: 'markdown'
        };
        const model2 = new NotebookModel({
          defaultCell: 'markdown'
        });
        expect(model2.cells.length).toBe(0);

        widget.model = model2;
        expect(model2.cells.length).toBe(1);
        expect(model2.cells.get(0).type).toBe('markdown');
      });

      it('should set the mime types of the cell widgets', () => {
        const widget = new LogStaticNotebook(options);
        const model = new NotebookModel();
        const value = { name: 'python', codemirror_mode: 'python' };
        model.setMetadata('language_info', value);
        widget.model = model;
        const child = widget.widgets[0];
        expect(child.model.mimeType).toBe('text/x-python');
      });

      it('should preserve custom read-only code cell settings from content factory', () => {
        const viewOnlyFactory = new ViewOnlyNotebookFactory({
          editorFactory: utils.editorFactory
        });
        const widget = new Notebook({
          ...options,
          contentFactory: viewOnlyFactory
        });
        widget.model = new NotebookModel();

        const child = widget.widgets[0] as CodeCell;
        expect(child.syncEditable).toBe(false);
        expect(child.readOnly).toBe(true);
      });

      it('should treat a markdown-only notebook as untrusted for command linker', async () => {
        let called = false;
        const command = 'notebook:test-command-link-md-only';
        const commands = new CommandRegistry();
        const linker = new CommandLinker({ commands });
        const disposable = commands.addCommand(command, {
          execute: () => {
            called = true;
          }
        });
        const model = new NotebookModel();
        model.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '[run](notebook.ipynb)',
          metadata: { trusted: true } // not validated by the server
        });
        const widget = new StaticNotebook({
          ...options,
          rendermime: rendermime.clone({
            markdownParser: {
              render: async () => '<a href="notebook.ipynb">run</a>'
            },
            resolver: {
              resolveUrl: async (url: string) => url,
              getDownloadUrl: async (url: string) => url,
              isLocal: () => true
            },
            linkHandler: {
              handleLink: (node: HTMLElement, path: string, id?: string) => {
                linker.connectNode(node, command, { path, id });
              }
            },
            trustHandler: {
              markTrusted: (node: HTMLElement) => {
                linker.markTrusted(node);
              },
              unmarkTrusted: (node: HTMLElement) => {
                linker.unmarkTrusted(node);
              }
            }
          })
        });

        try {
          widget.model = model;
          Widget.attach(widget, document.body);
          await framePromise();

          const anchor = widget.node.querySelector('a') as HTMLAnchorElement;
          expect(anchor).toBeTruthy();

          simulate(anchor, 'click');
          await Promise.resolve();
          await Promise.resolve();

          expect(called).toBe(false);
        } finally {
          await dismissDialog();
          widget.dispose();
          linker.dispose();
          disposable.dispose();
        }
      });

      it('should not execute command-linked rendered markdown in an untrusted notebook', async () => {
        let called = false;
        const command = 'notebook:test-command-link-untrusted';
        const commands = new CommandRegistry();
        const linker = new CommandLinker({ commands });
        const disposable = commands.addCommand(command, {
          execute: () => {
            called = true;
          }
        });
        const model = new NotebookModel();
        model.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '[run](notebook.ipynb)'
        });
        model.sharedModel.insertCell(1, {
          cell_type: 'code',
          source: ''
        });
        // code cell is NOT trusted
        const widget = new StaticNotebook({
          ...options,
          rendermime: rendermime.clone({
            markdownParser: {
              render: async () => '<a href="notebook.ipynb">run</a>'
            },
            resolver: {
              resolveUrl: async (url: string) => url,
              getDownloadUrl: async (url: string) => url,
              isLocal: () => true
            },
            linkHandler: {
              handleLink: (node: HTMLElement, path: string, id?: string) => {
                linker.connectNode(node, command, { path, id });
              }
            },
            trustHandler: {
              markTrusted: (node: HTMLElement) => {
                linker.markTrusted(node);
              },
              unmarkTrusted: (node: HTMLElement) => {
                linker.unmarkTrusted(node);
              }
            }
          })
        });

        try {
          widget.model = model;
          Widget.attach(widget, document.body);
          await framePromise();

          const anchor = widget.node.querySelector('a') as HTMLAnchorElement;
          expect(anchor).toBeTruthy();

          simulate(anchor, 'click');
          await Promise.resolve();
          await Promise.resolve();

          expect(called).toBe(false);
        } finally {
          await dismissDialog();
          widget.dispose();
          linker.dispose();
          disposable.dispose();
        }
      });

      it('should not execute command-linked rendered markdown if only code cells are trusted', async () => {
        let called = false;
        const command = 'notebook:test-command-link-code-trusted';
        const commands = new CommandRegistry();
        const linker = new CommandLinker({ commands });
        const disposable = commands.addCommand(command, {
          execute: () => {
            called = true;
          }
        });
        const model = new NotebookModel();
        model.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '[run](notebook.ipynb)',
          metadata: { trusted: true } // not validated by the server
        });
        model.sharedModel.insertCell(1, {
          cell_type: 'code',
          source: ''
        });
        // a code cell without outputs gets trusted without user consent
        (model.cells.get(1) as ICodeCellModel).clearExecution();
        expect(model.cells.get(1).trusted).toBe(true);
        const widget = new StaticNotebook({
          ...options,
          rendermime: rendermime.clone({
            markdownParser: {
              render: async () => '<a href="notebook.ipynb">run</a>'
            },
            resolver: {
              resolveUrl: async (url: string) => url,
              getDownloadUrl: async (url: string) => url,
              isLocal: () => true
            },
            linkHandler: {
              handleLink: (node: HTMLElement, path: string, id?: string) => {
                linker.connectNode(node, command, { path, id });
              }
            },
            trustHandler: {
              markTrusted: (node: HTMLElement) => {
                linker.markTrusted(node);
              },
              unmarkTrusted: (node: HTMLElement) => {
                linker.unmarkTrusted(node);
              }
            }
          })
        });

        try {
          widget.model = model;
          Widget.attach(widget, document.body);
          await framePromise();

          const anchor = widget.node.querySelector('a') as HTMLAnchorElement;
          expect(anchor).toBeTruthy();

          simulate(anchor, 'click');
          await Promise.resolve();
          await Promise.resolve();

          expect(called).toBe(false);
        } finally {
          await dismissDialog();
          widget.dispose();
          linker.dispose();
          disposable.dispose();
        }
      });

      it('should execute command-linked rendered markdown in a trusted notebook', async () => {
        let called = false;
        const command = 'notebook:test-command-link-trusted';
        const commands = new CommandRegistry();
        const linker = new CommandLinker({ commands });
        const disposable = commands.addCommand(command, {
          execute: () => {
            called = true;
          }
        });
        const model = new NotebookModel();
        model.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '[run](notebook.ipynb)'
        });
        model.sharedModel.insertCell(1, {
          cell_type: 'code',
          source: ''
        });
        model.cells.get(1).trusted = true;
        const widget = new StaticNotebook({
          ...options,
          rendermime: rendermime.clone({
            markdownParser: {
              render: async () => '<a href="notebook.ipynb">run</a>'
            },
            resolver: {
              resolveUrl: async (url: string) => url,
              getDownloadUrl: async (url: string) => url,
              isLocal: () => true
            },
            linkHandler: {
              handleLink: (node: HTMLElement, path: string, id?: string) => {
                linker.connectNode(node, command, { path, id });
              }
            },
            trustHandler: {
              markTrusted: (node: HTMLElement) => {
                linker.markTrusted(node);
              },
              unmarkTrusted: (node: HTMLElement) => {
                linker.unmarkTrusted(node);
              }
            }
          })
        });

        try {
          widget.model = model;
          // the user trusts the notebook → all cells are trusted
          for (const cell of model.cells) {
            cell.trusted = true;
          }
          Widget.attach(widget, document.body);
          await framePromise();

          const anchor = widget.node.querySelector('a') as HTMLAnchorElement;
          expect(anchor).toBeTruthy();

          simulate(anchor, 'click');
          await Promise.resolve();
          await Promise.resolve();

          expect(called).toBe(true);
        } finally {
          await dismissDialog();
          widget.dispose();
          linker.dispose();
          disposable.dispose();
        }
      });

      it('should execute command-linked rendered markdown in a markdown-only notebook the user trusted', async () => {
        let called = false;
        const command = 'notebook:test-command-link-trusted-markdown-only';
        const commands = new CommandRegistry();
        const linker = new CommandLinker({ commands });
        const disposable = commands.addCommand(command, {
          execute: () => {
            called = true;
          }
        });
        const model = new NotebookModel();
        model.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '[run](notebook.ipynb)'
        });
        const widget = new StaticNotebook({
          ...options,
          rendermime: rendermime.clone({
            markdownParser: {
              render: async () => '<a href="notebook.ipynb">run</a>'
            },
            resolver: {
              resolveUrl: async (url: string) => url,
              getDownloadUrl: async (url: string) => url,
              isLocal: () => true
            },
            linkHandler: {
              handleLink: (node: HTMLElement, path: string, id?: string) => {
                linker.connectNode(node, command, { path, id });
              }
            },
            trustHandler: {
              markTrusted: (node: HTMLElement) => {
                linker.markTrusted(node);
              },
              unmarkTrusted: (node: HTMLElement) => {
                linker.unmarkTrusted(node);
              }
            }
          })
        });

        try {
          widget.model = model;
          model.cells.get(0).trusted = true;
          Widget.attach(widget, document.body);
          await framePromise();

          const anchor = widget.node.querySelector('a') as HTMLAnchorElement;
          expect(anchor).toBeTruthy();

          simulate(anchor, 'click');
          await Promise.resolve();
          await Promise.resolve();

          expect(called).toBe(true);
        } finally {
          await dismissDialog();
          widget.dispose();
          linker.dispose();
          disposable.dispose();
        }
      });

      describe('`cells.changed` signal', () => {
        let widget: LogStaticNotebook;

        beforeEach(() => {
          widget = createWidget();
          widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        });

        afterEach(() => {
          widget.dispose();
        });

        it('should handle changes to the model cell list', async () => {
          widget = createWidget();
          widget.model!.sharedModel.insertCell(
            widget.model!.sharedModel.cells.length,
            { cell_type: 'code' }
          );
          await framePromise();
          expect(widget.widgets.length).toBe(2);
        });

        it('should handle a remove', () => {
          const cell = widget.model!.cells.get(1);
          const child = widget.widgets[1];
          widget.model!.sharedModel.deleteCell(1);
          expect(cell.isDisposed).toBe(true);
          expect(child.isDisposed).toBe(true);
        });

        it('should handle an add', () => {
          widget.model!.sharedModel.insertCell(0, { cell_type: 'code' });
          expect(widget.widgets.length).toBe(widget.model!.cells.length);
          const child = widget.widgets[0];
          expect(child.hasClass('jp-Notebook-cell')).toBe(true);
        });

        it('should initially render markdown cells with content', () => {
          widget.model!.sharedModel.insertCells(0, [
            { cell_type: 'markdown', source: '# Hello' },
            { cell_type: 'markdown' }
          ]);
          expect(widget.widgets.length).toBe(widget.model!.cells.length);
          const child1 = widget.widgets[0] as MarkdownCell;
          const child2 = widget.widgets[1] as MarkdownCell;
          expect(child1.rendered).toBe(true);
          expect(child2.rendered).toBe(false);
        });

        it('should handle a move', () => {
          const child = widget.widgets[1];
          widget.model!.sharedModel.moveCell(1, 2);
          expect(widget.widgets[2].id).toBe(child.id);
        });

        it('should handle a clear', () => {
          widget.model!.sharedModel.insertCell(0, { cell_type: 'code' });
          widget.model!.sharedModel.deleteCellRange(
            0,
            widget.model!.sharedModel.cells.length
          );
          expect(widget.widgets.length).toBe(0);
        });
      });
    });

    describe('#rendermime', () => {
      it('should be the rendermime instance used by the widget', () => {
        const widget = new StaticNotebook(options);
        expect(widget.rendermime).toBe(rendermime);
      });
    });

    describe('#contentFactory', () => {
      it('should be the cell widget contentFactory used by the widget', () => {
        const widget = new StaticNotebook(options);
        expect(widget.contentFactory).toBeInstanceOf(
          StaticNotebook.ContentFactory
        );
      });
    });

    describe('#editorConfig', () => {
      it('should be the cell widget contentFactory used by the widget', () => {
        const widget = new StaticNotebook(options);
        expect(widget.editorConfig).toBe(options.editorConfig);
      });

      it('should be settable', () => {
        const widget = createWidget();
        expect(widget.widgets[0].editor!.getOption('autoClosingBrackets')).toBe(
          false
        );
        const newConfig = {
          raw: editorConfig.raw,
          markdown: editorConfig.markdown,
          code: {
            ...editorConfig.code,
            autoClosingBrackets: true
          }
        };
        widget.editorConfig = newConfig;
        expect(widget.widgets[0].editor!.getOption('autoClosingBrackets')).toBe(
          true
        );
      });
    });

    describe('#codeMimetype', () => {
      it('should get the mime type for code cells', () => {
        const widget = new StaticNotebook(options);
        expect(widget.codeMimetype).toBe('text/plain');
      });

      it('should be set from language metadata', () => {
        const widget = new LogStaticNotebook(options);
        const model = new NotebookModel();
        const value = { name: 'python', codemirror_mode: 'python' };
        model.setMetadata('language_info', value);
        widget.model = model;
        expect(widget.codeMimetype).toBe('text/x-python');
      });
    });

    describe('#widgets', () => {
      it('should get the child widget at a specified index', () => {
        const widget = createWidget();
        const child = widget.widgets[0];
        expect(child).toBeInstanceOf(CodeCell);
      });

      it('should return `undefined` if out of range', () => {
        const widget = createWidget();
        const child = widget.widgets[1];
        expect(child).toBeUndefined();
      });

      it('should get the number of child widgets', () => {
        const widget = createWidget();
        expect(widget.widgets.length).toBe(1);
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        expect(widget.widgets.length).toBe(utils.DEFAULT_CONTENT.cells.length);
      });
    });

    describe('#dispose()', () => {
      it('should dispose of the resources held by the widget', () => {
        const widget = createWidget();
        widget.dispose();
        expect(widget.isDisposed).toBe(true);
      });

      it('should be safe to call multiple times', () => {
        const widget = createWidget();
        widget.dispose();
        widget.dispose();
        expect(widget.isDisposed).toBe(true);
      });
    });

    describe('#moveCell()', () => {
      it('should refresh hidden cells after moving a collapsed heading down', async () => {
        const widget = new LogStaticNotebook({
          ...options,
          rendermime: rendermime.clone({ markdownParser: headingParser })
        });
        widget.model = new NotebookModel();
        widget.model!.fromJSON({
          cells: [
            {
              cell_type: 'markdown',
              source: '# Title',
              metadata: {}
            },
            {
              cell_type: 'markdown',
              source: '## First section',
              metadata: {}
            },
            {
              cell_type: 'code',
              source: 'first = 1',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'second = 2',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'markdown',
              source: '## Second section',
              metadata: {}
            }
          ],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });

        const firstHeading = widget.widgets[1] as MarkdownCell;
        await Promise.all(
          widget.widgets
            .filter(
              (cell): cell is MarkdownCell => cell instanceof MarkdownCell
            )
            .map(cell => cell.getHeadings())
        );
        NotebookActions.setHeadingCollapse(firstHeading, true, widget);

        expect(widget.widgets[2].isHidden).toBe(true);
        expect(widget.widgets[3].isHidden).toBe(true);

        widget.moveCell(1, 3);

        expect(
          widget.widgets.map(cell => cell.model.sharedModel.getSource())
        ).toEqual([
          '# Title',
          'first = 1',
          'second = 2',
          '## First section',
          '## Second section'
        ]);
        expect(widget.widgets[1].isHidden).toBe(false);
        expect(widget.widgets[2].isHidden).toBe(false);
        expect(widget.widgets[3].isHidden).toBe(false);
        expect((widget.widgets[3] as MarkdownCell).headingCollapsed).toBe(true);
      });

      it('should preserve isDirty state after moving a code cell', () => {
        const widget = createWidget();
        widget.model!.sharedModel.insertCells(0, [
          { cell_type: 'code' },
          { cell_type: 'code' }
        ]);
        (widget.widgets[0].model as CodeCellModel).isDirty = true;
        widget.moveCell(0, 1);
        expect((widget.widgets[1].model as CodeCellModel).isDirty).toBe(true);
      });

      it('should preserve isDirty state after moving multiple code cells', () => {
        const widget = createWidget();
        widget.model!.sharedModel.insertCells(0, [
          { cell_type: 'code' },
          { cell_type: 'code' },
          { cell_type: 'code' },
          { cell_type: 'code' },
          { cell_type: 'code' }
        ]);
        (widget.widgets[0].model as CodeCellModel).isDirty = true;
        (widget.widgets[2].model as CodeCellModel).isDirty = true;
        widget.moveCell(0, 4, 3);
        expect((widget.widgets[2].model as CodeCellModel).isDirty).toBe(true);
        expect((widget.widgets[3].model as CodeCellModel).isDirty).toBe(false);
        expect((widget.widgets[4].model as CodeCellModel).isDirty).toBe(true);
      });
    });

    describe('#onModelChanged()', () => {
      it('should be called when the model changes', () => {
        const widget = new LogStaticNotebook(options);
        widget.model = new NotebookModel();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onModelChanged'])
        );
      });

      it('should not be called if the model does not change', () => {
        const widget = createWidget();
        widget.methods = [];
        // eslint-disable-next-line no-self-assign
        widget.model = widget.model;
        expect(widget.methods).toEqual(
          expect.not.arrayContaining(['onModelChanged'])
        );
      });
    });

    describe('#onMetadataChanged()', () => {
      it('should be called when the metadata on the notebook changes', () => {
        const widget = createWidget();
        widget.model!.setMetadata('foo', 1);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onMetadataChanged'])
        );
      });

      it('should update the `codeMimetype`', () => {
        const widget = createWidget();
        const value = { name: 'python', codemirror_mode: 'python' };
        widget.model!.setMetadata('language_info', value);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onMetadataChanged'])
        );
        expect(widget.codeMimetype).toBe('text/x-python');
      });

      it('should update the cell widget mimetype', () => {
        const widget = createWidget();
        const value = { name: 'python', mimetype: 'text/x-python' };
        widget.model!.setMetadata('language_info', value);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onMetadataChanged'])
        );
        const child = widget.widgets[0];
        expect(child.model.mimeType).toBe('text/x-python');
      });
    });

    describe('#onCellInserted()', () => {
      it('should be called when a cell is inserted', () => {
        const widget = createWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onCellInserted'])
        );
      });
    });

    describe('#onCellRemoved()', () => {
      it('should be called when a cell is removed', () => {
        const widget = createWidget();
        widget.model!.sharedModel.deleteCell(0);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onCellRemoved'])
        );
      });
    });

    describe('#[Printing.symbol]()', () => {
      const createNotebook = (windowingMode: 'defer' | 'full') => {
        const widget = new StaticNotebook({
          ...options,
          notebookConfig: { ...notebookConfig, windowingMode }
        });
        widget.model = new NotebookModel();
        widget.model.sharedModel.insertCells(
          0,
          Array.from({ length: 50 }, (_, i) => ({
            cell_type: 'code',
            source: `x = ${i}`
          }))
        );
        Widget.attach(widget, document.body);
        return widget;
      };

      afterEach(() => {
        jest.restoreAllMocks();
      });

      it.each(['defer', 'full'] as const)(
        'should print every cell of a notebook in %s windowing mode',
        async windowingMode => {
          const widget = createNotebook(windowingMode);
          let renderedCells = 0;
          const print = jest.spyOn(window, 'print').mockImplementation(() => {
            renderedCells = widget.widgets.filter(
              cell => !cell.isPlaceholder() && widget.node.contains(cell.node)
            ).length;
            window.dispatchEvent(new Event('afterprint'));
          });

          const printNotebook = Printing.getPrintFunction(widget);
          expect(printNotebook).not.toBeNull();
          await printNotebook?.();

          expect(print).toHaveBeenCalledTimes(1);
          expect(renderedCells).toBe(widget.widgets.length);
          widget.dispose();
        }
      );

      it('should wait for math before printing and remove static source afterwards', async () => {
        const started = new PromiseDelegate<void>();
        const finished = new PromiseDelegate<void>();
        const typeset = jest.fn(async () => {
          started.resolve();
          await finished.promise;
        });
        const registry = rendermime.clone({ latexTypesetter: { typeset } });
        const widget = new StaticNotebook({ ...options, rendermime: registry });
        widget.model = new NotebookModel();
        widget.model.sharedModel.insertCells(0, [
          { cell_type: 'markdown', source: '$x$' },
          { cell_type: 'code', source: 'x = 1' }
        ]);
        Widget.attach(widget, document.body);
        const print = jest.spyOn(window, 'print').mockImplementation(() => {
          expect(widget.node.querySelector('.jp-PrintCode')?.textContent).toBe(
            'x = 1'
          );
          window.dispatchEvent(new Event('afterprint'));
        });
        const pending = Printing.getPrintFunction(widget)?.();
        await started.promise;
        expect(print).not.toHaveBeenCalled();
        finished.resolve();
        await pending;
        expect(print).toHaveBeenCalledTimes(1);
        expect(widget.node.querySelector('.jp-PrintCode')).toBeNull();
        widget.dispose();
      });

      it('should restore the notebook when preparing math fails', async () => {
        const registry = rendermime.clone({
          latexTypesetter: {
            typeset: async () => {
              throw new Error('Typesetting failed');
            }
          }
        });
        const widget = new StaticNotebook({
          ...options,
          rendermime: registry,
          notebookConfig: { ...notebookConfig, windowingMode: 'full' }
        });
        widget.model = new NotebookModel();
        widget.model.sharedModel.insertCells(0, [
          { cell_type: 'markdown', source: '$x$' },
          { cell_type: 'code', source: 'x = 1' }
        ]);
        Widget.attach(widget, document.body);
        await expect(Printing.getPrintFunction(widget)?.()).rejects.toThrow(
          'Typesetting failed'
        );
        expect(widget.viewportNode.style.position).toBe('absolute');
        expect(widget.node.querySelector('.jp-PrintCode')).toBeNull();
        widget.dispose();
      });

      it('should typeset only rendered outputs before printing', async () => {
        const typeset = jest.fn(async (node: HTMLElement) => {
          expect(node.querySelector('.cm-editor')).toBeNull();
        });
        const registry = rendermime.clone({ latexTypesetter: { typeset } });
        const widget = new StaticNotebook({ ...options, rendermime: registry });
        widget.model = new NotebookModel();
        widget.model.sharedModel.insertCells(0, [
          { cell_type: 'markdown', source: '$x$' },
          { cell_type: 'code', source: 'price = "$5 and $6"' }
        ]);
        Widget.attach(widget, document.body);
        jest.spyOn(window, 'print').mockImplementation(() => {
          window.dispatchEvent(new Event('afterprint'));
        });

        await Printing.getPrintFunction(widget)?.();

        expect(typeset).toHaveBeenCalled();
        for (const [node] of typeset.mock.calls) {
          expect(node.classList).toContain('jp-RenderedMarkdown');
        }
        widget.dispose();
      });

      it('should wait for output views before printing', async () => {
        const started = new PromiseDelegate<void>();
        const finished = new PromiseDelegate<void>();
        const registry = rendermime.clone();
        registry.addFactory(
          {
            safe: true,
            mimeTypes: ['application/test-widget'],
            createRenderer: () => {
              const renderer = new Widget();
              return Object.assign(renderer, {
                renderModel: async () => {
                  started.resolve();
                  await finished.promise;
                  renderer.node.textContent = 'Widget ready';
                }
              });
            }
          },
          0
        );
        const widget = new StaticNotebook({ ...options, rendermime: registry });
        widget.model = new NotebookModel();
        widget.model.sharedModel.insertCells(0, [
          {
            cell_type: 'code',
            source: '',
            outputs: [
              {
                output_type: 'display_data',
                metadata: {},
                data: { 'application/test-widget': {} }
              }
            ]
          }
        ]);
        Widget.attach(widget, document.body);
        const print = jest.spyOn(window, 'print').mockImplementation(() => {
          expect(widget.node.textContent).toContain('Widget ready');
          window.dispatchEvent(new Event('afterprint'));
        });
        const pending = Printing.getPrintFunction(widget)?.();
        await started.promise;
        expect(print).not.toHaveBeenCalled();
        finished.resolve();
        await pending;
        expect(print).toHaveBeenCalledTimes(1);
        widget.dispose();
      });

      it('should print once when requested again while printing', async () => {
        const widget = createNotebook('full');
        const print = jest.spyOn(window, 'print').mockImplementation(() => {
          window.dispatchEvent(new Event('afterprint'));
        });

        const printNotebook = Printing.getPrintFunction(widget);
        await Promise.all([printNotebook?.(), printNotebook?.()]);

        expect(print).toHaveBeenCalledTimes(1);
        expect(widget.viewportNode.style.position).toBe('absolute');

        await printNotebook?.();
        expect(print).toHaveBeenCalledTimes(2);
        widget.dispose();
      });

      it('should print the complete source of an unrendered markdown cell', async () => {
        const source = Array.from({ length: 300 }, (_, i) => `Line ${i}`).join(
          '\n'
        );
        const widget = new StaticNotebook(options);
        widget.model = new NotebookModel();
        widget.model.sharedModel.insertCells(0, [
          { cell_type: 'markdown', source }
        ]);
        Widget.attach(widget, document.body);
        (widget.widgets[0] as MarkdownCell).rendered = false;
        let printed: string | null | undefined;
        jest.spyOn(window, 'print').mockImplementation(() => {
          printed = widget.node.querySelector('.jp-PrintCode')?.textContent;
          window.dispatchEvent(new Event('afterprint'));
        });

        await Printing.getPrintFunction(widget)?.();

        expect(printed).toBe(source);
        widget.dispose();
      });

      it('should restore windowing after printing', async () => {
        const widget = createNotebook('full');
        expect(widget.viewportNode.style.position).toBe('absolute');
        let positionWhilePrinting = '';
        jest.spyOn(window, 'print').mockImplementation(() => {
          positionWhilePrinting = widget.viewportNode.style.position;
          window.dispatchEvent(new Event('afterprint'));
        });

        await Printing.getPrintFunction(widget)?.();

        expect(positionWhilePrinting).toBe('relative');
        expect(widget.viewportNode.style.position).toBe('absolute');
        widget.dispose();
      });
    });

    describe('.ContentFactory', () => {
      describe('#constructor', () => {
        it('should create a new ContentFactory', () => {
          const editorFactory = utils.editorFactory;
          const factory = new StaticNotebook.ContentFactory({ editorFactory });
          expect(factory).toBeInstanceOf(StaticNotebook.ContentFactory);
        });
      });

      describe('#createCodeCell({})', () => {
        it('should create a `CodeCell`', () => {
          const contentFactory = new StaticNotebook.ContentFactory({
            editorFactory: utils.editorFactory
          });
          const model = new CodeCellModel();
          const codeOptions = { model, rendermime, contentFactory };
          const widget = contentFactory.createCodeCell(codeOptions);
          expect(widget).toBeInstanceOf(CodeCell);
        });
      });

      describe('#createMarkdownCell({})', () => {
        it('should create a `MarkdownCell`', () => {
          const contentFactory = new StaticNotebook.ContentFactory({
            editorFactory: utils.editorFactory
          });
          const model = new MarkdownCellModel();
          const mdOptions = { model, rendermime, contentFactory };
          const widget = contentFactory.createMarkdownCell(mdOptions);
          expect(widget).toBeInstanceOf(MarkdownCell);
        });
      });

      describe('#createRawCell()', () => {
        it('should create a `RawCell`', () => {
          const contentFactory = new StaticNotebook.ContentFactory({
            editorFactory: utils.editorFactory
          });
          const model = new RawCellModel();
          const rawOptions = { model, contentFactory };
          const widget = contentFactory.createRawCell(rawOptions);
          expect(widget).toBeInstanceOf(RawCell);
        });
      });
    });
  });

  describe('Notebook', () => {
    describe('#stateChanged', () => {
      it('should be emitted when the state of the notebook changes', () => {
        const widget = createActiveWidget();
        let called = false;
        widget.stateChanged.connect((sender, args) => {
          expect(sender).toBe(widget);
          expect(args.name).toBe('mode');
          expect(args.oldValue).toBe('command');
          expect(args.newValue).toBe('edit');
          called = true;
        });
        widget.mode = 'edit';
        expect(called).toBe(true);
      });
    });

    describe('#activeCellChanged', () => {
      it('should be emitted when the active cell changes', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        let called = false;
        widget.activeCellChanged.connect((sender, args) => {
          expect(sender).toBe(widget);
          expect(args).toBe(widget.activeCell);
          called = true;
        });
        widget.activeCellIndex++;
        expect(called).toBe(true);
      });

      it('should not be emitted when the active cell does not change', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        let called = false;
        widget.activeCellChanged.connect(() => {
          called = true;
        });
        // eslint-disable-next-line no-self-assign
        widget.activeCellIndex = widget.activeCellIndex;
        expect(called).toBe(false);
      });
    });

    describe('#selectionChanged', () => {
      it('should be emitted when the selection changes', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        let called = false;
        widget.selectionChanged.connect((sender, args) => {
          expect(sender).toBe(widget);
          expect(args).toBeUndefined();
          called = true;
        });
        widget.select(widget.widgets[1]);
        expect(called).toBe(true);
      });

      it('should not be emitted when the selection does not change', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        let called = false;
        widget.select(widget.widgets[1]);
        widget.selectionChanged.connect(() => {
          called = true;
        });
        widget.select(widget.widgets[1]);
        expect(called).toBe(false);
      });
    });

    describe('#mode', () => {
      it('should get the interactivity mode of the notebook', () => {
        const widget = createActiveWidget();
        expect(widget.mode).toBe('command');
      });

      it('should set the interactivity mode of the notebook', () => {
        const widget = createActiveWidget();
        widget.mode = 'edit';
        expect(widget.mode).toBe('edit');
      });

      it('should not steal focus from outside the notebook when setting mode', async () => {
        const widget = createActiveWidget();
        const input = document.createElement('input');
        document.body.appendChild(input);
        Widget.attach(widget, document.body);
        try {
          await framePromise();

          input.focus();
          expect(document.activeElement).toBe(input);
          expect(widget.node.contains(input)).toBe(false);
          widget.mode = 'edit';
          expect(document.activeElement).toBe(input);
          await framePromise();

          expect(widget.mode).toBe('edit');
          expect(document.activeElement).toBe(input);
        } finally {
          widget.dispose();
          input.remove();
        }
      });

      it('should emit the `stateChanged` signal', () => {
        const widget = createActiveWidget();
        let called = false;
        widget.stateChanged.connect((sender, args) => {
          expect(sender).toBe(widget);
          expect(args.name).toBe('mode');
          expect(args.oldValue).toBe('command');
          expect(args.newValue).toBe('edit');
          called = true;
        });
        widget.mode = 'edit';
        expect(called).toBe(true);
      });

      it('should be a no-op if the value does not change', () => {
        const widget = createActiveWidget();
        let called = false;
        widget.stateChanged.connect(() => {
          called = true;
        });
        widget.mode = 'command';
        expect(called).toBe(false);
      });

      it('should post an update request', async () => {
        const widget = createActiveWidget();
        widget.mode = 'edit';
        await framePromise();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onUpdateRequest'])
        );
      });

      it('should deselect all cells if switching to edit mode', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        Widget.attach(widget, document.body);
        await framePromise();
        widget.extendContiguousSelectionTo(widget.widgets.length - 1);
        const selectedRange = Array.from(Array(widget.widgets.length).keys());
        expect(selected(widget)).toEqual(selectedRange);
        widget.mode = 'edit';
        expect(selected(widget)).toEqual([]);
        widget.dispose();
      });

      it('should unrender a markdown cell when switching to edit mode', () => {
        const widget = createActiveWidget();
        Widget.attach(widget, document.body);
        MessageLoop.sendMessage(widget, Widget.Msg.ActivateRequest);
        widget.model!.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '# Hello'
        }); // Should be rendered with content.
        const child = widget.widgets[0] as MarkdownCell;
        expect(child.rendered).toBe(true);
        widget.activeCellIndex = 0;
        widget.mode = 'edit';
        expect(child.rendered).toBe(false);
      });
    });

    describe('#activeCellIndex', () => {
      it('should get the active cell index of the notebook', () => {
        const widget = createActiveWidget();
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should set the active cell index of the notebook', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.activeCellIndex = 1;
        expect(widget.activeCellIndex).toBe(1);
      });

      it('should clamp the index to the bounds of the notebook cells', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.activeCellIndex = -2;
        expect(widget.activeCellIndex).toBe(0);
        widget.activeCellIndex = 100;
        expect(widget.activeCellIndex).toBe(widget.model!.cells.length - 1);
      });

      it('should emit the `stateChanged` signal', () => {
        const widget = createActiveWidget();
        let called = false;
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.stateChanged.connect((sender, args) => {
          expect(sender).toBe(widget);
          expect(args.name).toBe('activeCellIndex');
          expect(args.oldValue).toBe(0);
          expect(args.newValue).toBe(1);
          called = true;
        });
        widget.activeCellIndex = 1;
        expect(called).toBe(true);
      });

      it('should be a no-op if the value does not change', () => {
        const widget = createActiveWidget();
        let called = false;
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.stateChanged.connect(() => {
          called = true;
        });
        widget.activeCellIndex = 0;
        expect(called).toBe(false);
      });

      it('should post an update request', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        await framePromise();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onUpdateRequest'])
        );
        widget.activeCellIndex = 1;
      });

      it('should update the active cell if necessary', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.activeCellIndex = 1;
        expect(widget.activeCell).toBe(widget.widgets[1]);
      });

      it('should render a markdown cell when moving active cells if autoRenderMarkdownCells is true', () => {
        const widget = createActiveWidget();
        Widget.attach(widget, document.body);
        MessageLoop.sendMessage(widget, Widget.Msg.ActivateRequest);
        widget.model!.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '# Hello'
        }); // Should be rendered with content.
        const child = widget.widgets[0] as MarkdownCell;
        expect(child.rendered).toBe(true);
        widget.activeCellIndex = 0;
        widget.mode = 'edit';
        expect(child.rendered).toBe(false);

        // Turn on rendering of markdown cells when exiting
        widget.notebookConfig = {
          ...widget.notebookConfig,
          autoRenderMarkdownCells: true
        };

        // Exiting should trigger rendering of the old cell
        widget.activeCellIndex = 1;
        expect(child.rendered).toBe(true);
      });
    });

    describe('#activeCell', () => {
      it('should get the active cell widget', () => {
        const widget = createActiveWidget();
        expect(widget.activeCell).toBe(widget.widgets[0]);
      });

      it('should stay the same when a cell above it is replaced', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.activeCellIndex = 3;
        const id = widget.activeCell!.model.id;
        const sharedModel = widget.model!.sharedModel;
        const cell = sharedModel.getCell(1).toJSON();
        sharedModel.transact(() => {
          sharedModel.deleteCell(1);
          sharedModel.insertCell(1, cell);
        });
        expect(widget.activeCellIndex).toBe(3);
        expect(widget.activeCell!.model.id).toBe(id);
      });
    });

    describe('#headingCollapsedChanged', () => {
      it('should ignore stale async heading collapse callbacks', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON({
          cells: [
            {
              cell_type: 'markdown',
              source: '# Heading 1',
              metadata: {}
            },
            {
              cell_type: 'code',
              source: 'print("hello")',
              metadata: {},
              outputs: [],
              execution_count: null
            }
          ],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });

        const heading = widget.widgets[0] as MarkdownCell;
        const child = widget.widgets[1];

        // Ensure heading metadata is parsed before controlling callback timing.
        await heading.getHeadings();

        let resolvePending: (() => void) | null = null;
        const pending = new Promise<void>(resolve => {
          resolvePending = resolve;
        });
        const getHeadingsSpy = jest
          .spyOn(heading, 'getHeadings')
          .mockImplementationOnce(async () => {
            await pending;
            return [];
          });

        heading.headingCollapsed = true;
        heading.headingCollapsed = false;

        resolvePending!();
        await framePromise();
        await framePromise();

        expect(heading.headingCollapsed).toBe(false);
        expect(child.isHidden).toBe(false);
        getHeadingsSpy.mockRestore();
      });
    });

    describe('#select()', () => {
      it('should select a cell widget', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        const cell = widget.widgets[0];
        widget.select(cell);
        expect(widget.isSelected(cell)).toBe(true);
      });

      it('should allow multiple widgets to be selected', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.widgets.forEach(cell => {
          widget.select(cell);
        });
        const expectSelected = Array.from(Array(widget.widgets.length).keys());
        expect(selected(widget)).toEqual(expectSelected);
      });
    });

    describe('#deselect()', () => {
      it('should deselect a cell', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        for (let i = 0; i < widget.widgets.length; i++) {
          const cell = widget.widgets[i];
          widget.select(cell);
          expect(widget.isSelected(cell)).toBe(true);
          widget.deselect(cell);
          expect(widget.isSelected(cell)).toBe(false);
        }
      });

      it('should const the active cell be deselected', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        const cell = widget.activeCell!;
        widget.select(cell);
        expect(widget.isSelected(cell)).toBe(true);
        widget.deselect(cell);
        expect(widget.isSelected(cell)).toBe(false);
      });
    });

    describe('#setFragment()', () => {
      const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
      const OriginalResizeObserver = window.ResizeObserver;
      let scrollIntoView: jest.Mock;
      let resizeCallbacks: ResizeObserverCallback[];

      beforeEach(() => {
        scrollIntoView = jest.fn();
        HTMLElement.prototype.scrollIntoView = scrollIntoView;
        resizeCallbacks = [];
        window.ResizeObserver = class extends OriginalResizeObserver {
          constructor(callback: ResizeObserverCallback) {
            super(callback);
            resizeCallbacks.push(callback);
          }
        };
      });

      afterEach(() => {
        HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
        window.ResizeObserver = OriginalResizeObserver;
      });

      // Report a size change of the notebook content, as the browser would.
      const reportContentResize = () => {
        resizeCallbacks
          .filter(callback => callback.name.includes('_onAreaResize'))
          .forEach(callback => callback([], {} as ResizeObserver));
      };

      const markdown = (source: string) => ({
        cell_type: 'markdown',
        metadata: {},
        source
      });
      const content = {
        ...utils.DEFAULT_CONTENT,
        cells: [
          markdown('# Top'),
          ...Array.from({ length: 12 }, (_, i) => markdown(`Filler ${i}`)),
          markdown('## Target section\n\nThe requested section.')
        ]
      };

      // Render the first line only, so that the target gets a heading id
      // matching the link.
      const firstLineParser: IMarkdownParser = {
        ...headingParser,
        render: (source: string) => headingParser.render(source.split('\n')[0])
      };

      const createNotebook = (
        windowingMode: 'defer' | 'full' | 'none',
        markdownParser: IMarkdownParser = firstLineParser
      ) => {
        const widget = new LogNotebook({
          ...options,
          rendermime: rendermime.clone({ markdownParser }),
          notebookConfig: { ...notebookConfig, windowingMode }
        });
        widget.model = new NotebookModel();
        Widget.attach(widget, document.body);
        widget.model!.fromJSON(content);
        const target = widget.widgets[widget.widgets.length - 1];
        return { widget, target, link: `#cell-id=${target.model.id}` };
      };

      // A notebook whose target stays unrendered until `rendering` is resolved.
      // Heading ids are computed from single lines, which are not held back.
      const createWaitingNotebook = () => {
        const rendering = new PromiseDelegate<void>();
        const notebook = createNotebook('none', {
          ...firstLineParser,
          render: async (source: string) => {
            if (source.includes('\n')) {
              await rendering.promise;
            }
            return firstLineParser.render(source);
          }
        });
        jest.spyOn(notebook.widget, 'scrollToItem').mockResolvedValue();
        return { ...notebook, rendering };
      };

      // Compare identities: a diff of DOM nodes is too large to print.
      const scrolledOnlyTo = (element: Element | null) =>
        scrollIntoView.mock.contexts.length === 1 &&
        scrollIntoView.mock.contexts[0] === element;

      // Keep a cell from becoming ready until the returned delegate resolves.
      const holdCellReady = (cell: Cell) => {
        const ready = new PromiseDelegate<void>();
        jest.spyOn(cell, 'ready', 'get').mockReturnValue(ready.promise);
        return ready;
      };

      // Follow a link in full windowing mode to a cell that background
      // rendering has already rendered and detached, with scrolling mocked.
      const followDetachedTarget = async () => {
        const { widget, target, link } = createNotebook('full');
        widget.model!.sharedModel.insertCell(widget.widgets.length, {
          cell_type: 'markdown',
          source: 'After the target'
        });
        for (
          let frame = 0;
          frame < 50 && (target.isPlaceholder() || target.node.isConnected);
          frame++
        ) {
          await framePromise();
        }
        expect(target.node.isConnected).toBe(false);
        const scrollToItem = jest
          .spyOn(widget, 'scrollToItem')
          .mockResolvedValue();
        await widget.setFragment(link);
        scrollToItem.mockClear();
        return { widget, target, scrollToItem };
      };

      it('should keep a markdown target rendered when in edit mode', async () => {
        const widget = createActiveWidget();
        Widget.attach(widget, document.body);
        widget.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'a = 1' },
          { cell_type: 'markdown', source: '# Target' }
        ]);
        const target = widget.widgets[1] as MarkdownCell;
        target.inViewport = true;
        widget.activeCellIndex = 0;
        widget.mode = 'edit';
        expect(target.rendered).toBe(true);

        await widget.setFragment(`#cell-id=${target.model.id}`);

        expect(widget.activeCell).toBe(target);
        expect(target.rendered).toBe(true);
        widget.dispose();
      });

      it('should clear the selection', async () => {
        const { widget, link } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        widget.activeCellIndex = 0;
        widget.extendContiguousSelectionTo(2);
        expect(selected(widget)).toEqual([0, 1, 2]);

        await widget.setFragment(link);

        expect(selected(widget)).toEqual([]);
        widget.dispose();
      });

      it.each(['defer', 'none'] as const)(
        'should scroll to a heading of a notebook that was just loaded (%s windowing)',
        async mode => {
          const { widget, target } = createNotebook(mode);
          jest.spyOn(widget, 'scrollToItem').mockResolvedValue();

          await widget.setFragment('#Target-section');

          // The heading only exists once the target has been rendered.
          const heading = target.node.querySelector('h2');
          expect(heading).not.toBeNull();
          expect(scrolledOnlyTo(heading)).toBe(true);
          widget.dispose();
        }
      );

      it('should wait for the target to be rendered', async () => {
        const { widget, target, link, rendering } = createWaitingNotebook();

        const navigation = widget.setFragment(link);
        await framePromise();
        expect(scrollIntoView).not.toHaveBeenCalled();

        rendering.resolve();
        await navigation;
        expect(scrolledOnlyTo(target.node)).toBe(true);
        widget.dispose();
      });

      it('should still scroll if the scroll request was replaced', async () => {
        const { widget, target, link } = createNotebook('none');
        jest
          .spyOn(widget, 'scrollToItem')
          .mockRejectedValue(
            new Error('Scrolling to a new item is requested.')
          );

        await widget.setFragment(link);

        expect(scrolledOnlyTo(target.node)).toBe(true);
        widget.dispose();
      });

      it('should scroll to a heading rendered after following the link', async () => {
        const { widget, target, rendering } = createWaitingNotebook();

        const navigation = widget.setFragment('#Target-section');
        await framePromise();
        expect(target.node.querySelector('h2')).toBeNull();
        rendering.resolve();
        await navigation;

        const heading = target.node.querySelector('h2');
        expect(heading).not.toBeNull();
        expect(scrolledOnlyTo(heading)).toBe(true);
        widget.dispose();
      });

      it('should scroll to a heading in a code cell output', async () => {
        const { widget } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        widget.model!.sharedModel.insertCell(widget.widgets.length, {
          cell_type: 'code',
          source: 'show()',
          outputs: [
            {
              output_type: 'display_data',
              data: { 'text/markdown': '## Output section' },
              metadata: {}
            }
          ]
        });
        const cell = widget.widgets[widget.widgets.length - 1];

        await widget.setFragment('#heading=Output-section');

        const heading = cell.node.querySelector('h2');
        expect(heading).not.toBeNull();
        expect(scrolledOnlyTo(heading)).toBe(true);
        widget.dispose();
      });

      it('should scroll to an element with an unprefixed id', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation();
        const { widget } = createNotebook('none');
        widget.model!.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source:
            '<p data-jupyter-id="id">Other</p><p data-jupyter-id="custom=id">Anchor</p>'
        });
        const cell = widget.widgets[0];
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        await cell.ready;
        MessageLoop.sendMessage(cell, Widget.Msg.UpdateRequest);
        while (!cell.node.querySelector('p[data-jupyter-id]')) {
          await framePromise();
        }

        await widget.setFragment('#custom=id');

        const anchor = cell.node.querySelector('[data-jupyter-id="custom=id"]');
        expect(anchor).not.toBeNull();
        expect(scrolledOnlyTo(anchor)).toBe(true);
        warn.mockRestore();
        widget.dispose();
      });

      it('should scroll to a heading with an equals sign of a notebook that was just loaded', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation();
        const { widget } = createNotebook('defer');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        widget.model!.sharedModel.insertCell(widget.widgets.length, {
          cell_type: 'markdown',
          source: '## Case k = 2'
        });
        const cell = widget.widgets[widget.widgets.length - 1];

        await widget.setFragment('#Case-k-=-2');

        const heading = cell.node.querySelector('h2');
        expect(heading).not.toBeNull();
        expect(scrolledOnlyTo(heading)).toBe(true);
        warn.mockRestore();
        widget.dispose();
      });

      it('should wait for the cells above the target', async () => {
        const { widget, target, link } = createNotebook('none');
        const scrollToItem = jest
          .spyOn(widget, 'scrollToItem')
          .mockResolvedValue();
        const ready = holdCellReady(widget.widgets[0]);

        const navigation = widget.setFragment(link);
        await framePromise();
        expect(scrollToItem).not.toHaveBeenCalled();

        ready.resolve();
        await navigation;
        expect(scrollToItem).toHaveBeenCalledTimes(1);
        expect(scrolledOnlyTo(target.node)).toBe(true);
        widget.dispose();
      });

      it('should stay on the cell found first', async () => {
        const { widget, target, rendering } = createWaitingNotebook();
        widget.model!.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: '<p data-jupyter-id="Target-section">Other</p>'
        });
        const other = widget.widgets[0];

        const navigation = widget.setFragment('#Target-section');
        await other.ready;
        MessageLoop.sendMessage(other, Widget.Msg.UpdateRequest);
        while (!other.node.querySelector('p[data-jupyter-id]')) {
          await framePromise();
        }
        rendering.resolve();
        await navigation;

        expect(scrolledOnlyTo(target.node.querySelector('h2'))).toBe(true);
        widget.dispose();
      });

      it('should not wait for a cell above that is deleted', async () => {
        const { widget, target, link } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        holdCellReady(widget.widgets[0]);

        const navigation = widget.setFragment(link);
        await framePromise();
        widget.model!.sharedModel.deleteCell(0);
        await navigation;

        expect(scrolledOnlyTo(target.node)).toBe(true);
        widget.dispose();
      });

      it.each(['wheel', 'touchmove', 'pointerdown', 'keydown'])(
        'should not scroll after a %s event in the notebook',
        async type => {
          const { widget, link, rendering } = createWaitingNotebook();

          const navigation = widget.setFragment(link);
          await framePromise();
          widget.node.dispatchEvent(new Event(type));
          rendering.resolve();
          await navigation;

          expect(scrollIntoView).not.toHaveBeenCalled();
          widget.dispose();
        }
      );

      it('should scroll after a lone modifier key in the notebook', async () => {
        const { widget, target, link, rendering } = createWaitingNotebook();

        const navigation = widget.setFragment(link);
        await framePromise();
        widget.node.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Control' })
        );
        rendering.resolve();
        await navigation;

        expect(scrolledOnlyTo(target.node)).toBe(true);
        widget.dispose();
      });

      it('should not activate the target if the user moved on', async () => {
        const { widget, link } = createNotebook('none');
        widget.activeCellIndex = 0;

        const navigation = widget.setFragment(link);
        widget.node.dispatchEvent(new Event('wheel'));
        await navigation;

        expect(widget.activeCellIndex).toBe(0);
        widget.dispose();
      });

      it('should not activate the target if the user moved on while waiting', async () => {
        const { widget, link } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        widget.activeCellIndex = 2;
        const ready = holdCellReady(widget.widgets[0]);

        const navigation = widget.setFragment(link);
        await framePromise();
        widget.node.dispatchEvent(new Event('wheel'));
        ready.resolve();
        await navigation;

        expect(widget.activeCellIndex).toBe(2);
        widget.dispose();
      });

      it('should not activate the target if another cell is activated while waiting', async () => {
        const { widget, link } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        const ready = holdCellReady(widget.widgets[0]);

        const navigation = widget.setFragment(link);
        await framePromise();
        // As the table of contents does, with no input in the notebook.
        widget.activeCellIndex = 2;
        ready.resolve();
        await navigation;

        expect(widget.activeCellIndex).toBe(2);
        widget.dispose();
      });

      it('should only follow the latest link', async () => {
        const { widget, rendering } = createWaitingNotebook();
        const other = widget.widgets[1];

        // The heading takes longer to find than the cell of the second link.
        const first = widget.setFragment('#Target-section');
        const second = widget.setFragment(`#cell-id=${other.model.id}`);
        rendering.resolve();
        await Promise.all([first, second]);

        expect(widget.activeCellIndex).toBe(1);
        expect(scrolledOnlyTo(other.node)).toBe(true);
        widget.dispose();
      });

      it('should not scroll if another cell was activated', async () => {
        const { widget, link, rendering } = createWaitingNotebook();

        const navigation = widget.setFragment(link);
        await framePromise();
        widget.activeCellIndex = 0;
        rendering.resolve();
        await navigation;

        expect(widget.activeCellIndex).toBe(0);
        expect(scrollIntoView).not.toHaveBeenCalled();
        widget.dispose();
      });

      it('should stop if a target that is not ready is deleted', async () => {
        const { widget, target, link } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        holdCellReady(target);

        const navigation = widget.setFragment(link);
        await framePromise();
        widget.model!.sharedModel.deleteCell(widget.widgets.length - 1);

        await expect(navigation).resolves.toBeUndefined();
        expect(scrollIntoView).not.toHaveBeenCalled();
        widget.dispose();
      });

      it('should keep the active cell if the target is deleted while searching', async () => {
        const { widget, target } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        widget.activeCellIndex = 2;
        const headings = await target.getHeadings();
        const parsing = new PromiseDelegate<Cell.IHeading[]>();
        const getHeadings = jest
          .spyOn(target, 'getHeadings')
          .mockReturnValue(parsing.promise);

        const navigation = widget.setFragment('#heading=Target-section');
        await framePromise();
        expect(getHeadings).toHaveBeenCalled();
        expect(widget.activeCellIndex).toBe(2);
        widget.model!.sharedModel.deleteCell(widget.widgets.length - 1);
        parsing.resolve(headings);
        await navigation;

        expect(widget.activeCellIndex).toBe(2);
        expect(scrollIntoView).not.toHaveBeenCalled();
        widget.dispose();
      });

      it('should stop if the target is deleted', async () => {
        const { widget, link, rendering } = createWaitingNotebook();

        const navigation = widget.setFragment(link);
        await framePromise();
        widget.model!.sharedModel.deleteCell(widget.widgets.length - 1);
        rendering.resolve();

        await expect(navigation).resolves.toBeUndefined();
        expect(scrollIntoView).not.toHaveBeenCalled();
        widget.dispose();
      });

      it('should stop if the notebook is disposed right away', async () => {
        const { widget, link } = createNotebook('none');

        const navigation = widget.setFragment(link);
        widget.dispose();

        await expect(navigation).resolves.toBeUndefined();
        expect(scrollIntoView).not.toHaveBeenCalled();
      });

      it('should stop if the notebook is disposed', async () => {
        const { widget, link } = createNotebook('none');
        jest.spyOn(widget, 'scrollToItem').mockResolvedValue();
        holdCellReady(widget.widgets[0]);

        const navigation = widget.setFragment(link);
        await framePromise();
        widget.dispose();

        await expect(navigation).resolves.toBeUndefined();
        expect(scrollIntoView).not.toHaveBeenCalled();
      });

      it('should attach a detached target at its index after a cell is inserted above', async () => {
        const { widget, target, scrollToItem } = await followDetachedTarget();

        widget.model!.sharedModel.insertCell(0, {
          cell_type: 'markdown',
          source: 'Inserted'
        });
        reportContentResize();

        expect(scrollToItem).toHaveBeenCalledWith(
          widget.widgets.indexOf(target),
          'start',
          0
        );
        widget.dispose();
      });

      it('should not attach another cell after a detached target is deleted', async () => {
        const { widget, target, scrollToItem } = await followDetachedTarget();

        widget.model!.sharedModel.deleteCell(widget.widgets.indexOf(target));
        reportContentResize();

        expect(scrollToItem).not.toHaveBeenCalled();
        widget.dispose();
      });
    });

    describe('#isSelected()', () => {
      it('should get whether the cell is selected', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.select(widget.widgets[0]);
        widget.select(widget.widgets[2]);
        expect(selected(widget)).toEqual([0, 2]);
      });

      it('reports selection whether or not cell is active', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        expect(selected(widget)).toEqual([]);
        widget.select(widget.activeCell!);
        expect(selected(widget)).toEqual([widget.activeCellIndex]);
      });
    });

    describe('#deselectAll()', () => {
      it('should deselect all cells', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.select(widget.widgets[0]);
        widget.select(widget.widgets[2]);
        widget.select(widget.widgets[3]);
        widget.select(widget.widgets[4]);
        expect(selected(widget)).toEqual([0, 2, 3, 4]);
        widget.deselectAll();
        expect(selected(widget)).toEqual([]);
      });

      it('should not auto-select children when activating a collapsed heading', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: '',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: '',
              metadata: {},
              outputs: [],
              execution_count: null
            }
          ],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });

        const heading = widget.widgets[0] as MarkdownCell;
        heading.numberChildNodes = 2;
        heading.headingCollapsed = true;

        // Activate the heading
        widget.activeCellIndex = 0;

        // Children should not be selected just from activation
        expect(selected(widget)).toEqual([]);
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should include children when explicitly selecting a collapsed heading', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: '',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: '',
              metadata: {},
              outputs: [],
              execution_count: null
            }
          ],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });

        const heading = widget.widgets[0] as MarkdownCell;
        heading.numberChildNodes = 2;
        heading.headingCollapsed = true;

        // Explicitly select the heading
        widget.select(heading);

        // Children should be selected when explicitly selecting the heading
        expect(selected(widget)).toEqual([0, 1, 2]);
      });

      it('should clear all selections without side effects on deselectAll', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: '',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: '',
              metadata: {},
              outputs: [],
              execution_count: null
            }
          ],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });

        const heading = widget.widgets[0] as MarkdownCell;
        heading.numberChildNodes = 2;
        heading.headingCollapsed = true;

        widget.activeCellIndex = 0;
        widget.select(widget.widgets[2]);

        // All selections should be cleared
        widget.deselectAll();
        expect(selected(widget)).toEqual([]);
        expect(widget.activeCellIndex).toBe(0);
      });
    });

    describe('#extendContiguousSelectionTo()', () => {
      // Test a permutation for extending a selection.
      const checkSelection = (
        widget: Notebook,
        anchor: number,
        head: number,
        index: number,
        select = true
      ) => {
        if (!select && anchor !== head) {
          throw new Error('anchor must equal head if select is false');
        }

        // Set up the test by pre-selecting appropriate cells if select is true.
        if (select) {
          for (
            let i = Math.min(anchor, head);
            i <= Math.max(anchor, head);
            i++
          ) {
            widget.select(widget.widgets[i]);
          }
        }

        // Set the active cell to indicate the head of the selection.
        widget.activeCellIndex = head;

        // Set up a selection event listener.
        let selectionChanged = 0;
        const countSelectionChanged = (sender: Notebook, args: void) => {
          selectionChanged += 1;
        };
        widget.selectionChanged.connect(countSelectionChanged);

        // Check the contiguous selection.
        let selection = widget.getContiguousSelection();
        if (select) {
          expect(selection.anchor).toBe(anchor);
          expect(selection.head).toBe(head);
        } else {
          expect(selection.anchor).toBeNull();
          expect(selection.head).toBeNull();
        }

        // Extend the selection.
        widget.extendContiguousSelectionTo(index);

        // Clip index to fall within the cell index range.
        index = Math.max(0, Math.min(widget.widgets.length - 1, index));

        // Check the active cell is now at the index.
        expect(widget.activeCellIndex).toBe(index);

        // Check the contiguous selection.
        selection = widget.getContiguousSelection();

        // Check the selection changed signal was emitted once if necessary.
        if (head === index) {
          if (index === anchor && select) {
            // we should have collapsed the single cell selection
            expect(selectionChanged).toBe(1);
          } else {
            expect(selectionChanged).toBe(0);
          }
        } else {
          expect(selectionChanged).toBe(1);
        }

        if (anchor !== index) {
          expect(selection.anchor).toBe(anchor);
          expect(selection.head).toBe(index);
        } else {
          // If the anchor and index are the same, the selection is collapsed.
          expect(selection.anchor).toBe(null);
          expect(selection.head).toBe(null);
        }

        // Clean up widget
        widget.selectionChanged.disconnect(countSelectionChanged);
        widget.activeCellIndex = 0;
        widget.deselectAll();
      };

      // Lists are of the form [anchor, head, index].
      const permutations = [
        // Anchor, head, and index are distinct
        [1, 3, 5],
        [1, 5, 3],
        [3, 1, 5],
        [3, 5, 1],
        [5, 1, 3],
        [5, 3, 1],

        // Two of anchor, head, and index are equal
        [1, 3, 3],
        [3, 1, 3],
        [3, 3, 1],

        // Anchor, head, and index all equal
        [3, 3, 3]
      ];

      it('should work in each permutation of anchor, head, and index', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        expect(() => {
          permutations.forEach(p => {
            checkSelection(widget, p[0], p[1], p[2]);
          });
        }).not.toThrow();
      });

      it('should work when we only have an active cell, with no existing selection', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        expect(() => {
          permutations.forEach(p => {
            if (p[0] === p[1]) {
              checkSelection(widget, p[0], p[1], p[2], false);
            }
          });
        }).not.toThrow();
      });

      it('should clip when the index is greater than the last index', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        expect(() => {
          permutations.forEach(p => {
            checkSelection(widget, p[0], p[1], Number.MAX_SAFE_INTEGER);
          });
        }).not.toThrow();
      });

      it('should clip when the index is greater than the last index with no existing selection', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        expect(() => {
          permutations.forEach(p => {
            if (p[0] === p[1]) {
              checkSelection(
                widget,
                p[0],
                p[1],
                Number.MAX_SAFE_INTEGER,
                false
              );
            }
          });
        }).not.toThrow();
      });

      it('should clip when the index is less than 0', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        expect(() => {
          permutations.forEach(p => {
            checkSelection(widget, p[0], p[1], -10);
          });
        }).not.toThrow();
      });

      it('should clip when the index is less than 0 with no existing selection', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        expect(() => {
          permutations.forEach(p => {
            if (p[0] === p[1]) {
              checkSelection(widget, p[0], p[1], -10, false);
            }
          });
        }).not.toThrow();
      });

      it('handles the case of no cells', () => {
        const widget = createActiveWidget();
        widget.model!.sharedModel.deleteCellRange(
          0,
          widget.model!.sharedModel.cells.length
        );
        expect(widget.widgets.length).toBe(0);

        // Set up a selection event listener.
        let selectionChanged = 0;
        widget.selectionChanged.connect((sender, args) => {
          selectionChanged += 1;
        });

        widget.extendContiguousSelectionTo(3);

        expect(widget.activeCellIndex).toBe(-1);
        expect(selectionChanged).toBe(0);
      });
    });

    describe('#getContiguousSelection()', () => {
      it('throws an error when the selection is not contiguous', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        widget.select(widget.widgets[1]);
        widget.select(widget.widgets[3]);
        widget.activeCellIndex = 3;

        expect(() => widget.getContiguousSelection()).toThrow(
          /Selection not contiguous/
        );
      });

      it('throws an error if the active cell is not at an endpoint', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        widget.select(widget.widgets[1]);
        widget.select(widget.widgets[2]);
        widget.select(widget.widgets[3]);

        // Check if active cell is outside selection.
        widget.activeCellIndex = 0;
        expect(() => widget.getContiguousSelection()).toThrow(
          /Active cell not at endpoint of selection/
        );

        // Check if active cell is inside selection.
        widget.activeCellIndex = 2;
        expect(() => widget.getContiguousSelection()).toThrow(
          /Active cell not at endpoint of selection/
        );
      });

      it('returns null values if there is no selection', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        const selection = widget.getContiguousSelection();
        expect(selection).toEqual({ head: null, anchor: null });
      });

      it('handles the case of no cells', () => {
        const widget = createActiveWidget();
        widget.model!.sharedModel.deleteCellRange(
          0,
          widget.model!.sharedModel.cells.length
        );
        expect(widget.widgets.length).toBe(0);

        const selection = widget.getContiguousSelection();
        expect(selection).toEqual({ head: null, anchor: null });
      });

      it('works if head is before the anchor', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        widget.select(widget.widgets[1]);
        widget.select(widget.widgets[2]);
        widget.select(widget.widgets[3]);
        widget.activeCellIndex = 1;

        const selection = widget.getContiguousSelection();
        expect(selection).toEqual({ head: 1, anchor: 3 });
      });

      it('works if head is after the anchor', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        widget.select(widget.widgets[1]);
        widget.select(widget.widgets[2]);
        widget.select(widget.widgets[3]);
        widget.activeCellIndex = 3;

        const selection = widget.getContiguousSelection();
        expect(selection).toEqual({ head: 3, anchor: 1 });
      });

      it('works if head and anchor are the same', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);

        widget.select(widget.widgets[3]);
        widget.activeCellIndex = 3;

        const selection = widget.getContiguousSelection();
        expect(selection).toEqual({ head: 3, anchor: 3 });
      });
    });

    describe('#handleEvent()', () => {
      let widget: LogNotebook;

      beforeEach(async () => {
        widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        Widget.attach(widget, document.body);
        await framePromise();
      });

      afterEach(() => {
        widget.dispose();
        // The selection is shared by the whole document, so it must be reset
        // even when an assertion above threw.
        window.getSelection()?.removeAllRanges();
      });

      describe('mousedown', () => {
        it('should set the active cell index', () => {
          const child = widget.widgets[1];
          simulate(child.node, 'mousedown');
          expect(widget.events).toEqual(expect.arrayContaining(['mousedown']));
          expect(widget.isSelected(widget.widgets[0])).toBe(false);
          expect(widget.activeCellIndex).toBe(1);
        });

        it('should be a no-op if not not a cell', () => {
          simulate(widget.node, 'mousedown');
          expect(widget.events).toEqual(expect.arrayContaining(['mousedown']));
          expect(widget.activeCellIndex).toBe(0);
        });

        it('should preserve "command" mode if in a markdown cell', async () => {
          widget.model!.sharedModel.insertCell(0, {
            cell_type: 'markdown',
            source: '# Hello'
          });
          const child = widget.widgets[0] as MarkdownCell;
          if (!child.inViewport) {
            await signalToPromise(child.inViewportChanged);
          }
          expect(child.rendered).toBe(true);
          simulate(child.node, 'mousedown');
          expect(child.rendered).toBe(true);
          expect(widget.activeCell).toBe(child);
        });

        it('should extend selection if invoked with shift', () => {
          widget.activeCellIndex = 3;

          // shift click no-op
          simulate(widget.widgets[3].node, 'mousedown', { shiftKey: true });
          expect(widget.activeCellIndex).toBe(3);
          expect(selected(widget)).toEqual([]);
          // test that selecting mode handler does not prevent default
          // if no cells were selected; in the selecting mode we listen
          // to the `mouseup` event to stop selecting when the mouse button gets
          // released; this event gets default prevented as handled by the notebook.
          const mouseUpEvent = new MouseEvent('mouseup', {
            bubbles: true,
            cancelable: true
          });
          widget.widgets[3].node.dispatchEvent(mouseUpEvent);
          expect(mouseUpEvent.defaultPrevented).toBe(false);

          // shift click below
          simulate(widget.widgets[4].node, 'mousedown', { shiftKey: true });
          expect(widget.activeCellIndex).toBe(4);
          expect(selected(widget)).toEqual([3, 4]);

          // shift click above
          simulate(widget.widgets[1].node, 'mousedown', { shiftKey: true });
          expect(widget.activeCellIndex).toBe(1);
          expect(selected(widget)).toEqual([1, 2, 3]);

          // shift click expand
          simulate(widget.widgets[0].node, 'mousedown', { shiftKey: true });
          expect(widget.activeCellIndex).toBe(0);
          expect(selected(widget)).toEqual([0, 1, 2, 3]);

          // shift click contract
          simulate(widget.widgets[2].node, 'mousedown', { shiftKey: true });
          expect(widget.activeCellIndex).toBe(2);
          expect(selected(widget)).toEqual([2, 3]);

          // shift click deselect
          simulate(widget.widgets[3].node, 'mousedown', { shiftKey: true });
          expect(widget.activeCellIndex).toBe(3);
          expect(selected(widget)).toEqual([]);

          // shift click select by dragging from active cell
          expect(widget.activeCellIndex).toBe(3);
          simulate(widget.widgets[3].node, 'mousedown', { shiftKey: true });
          expect(widget.activeCellIndex).toBe(3);
          simulate(widget.widgets[4].node, 'mousemove', { shiftKey: true });
          expect(selected(widget)).toEqual([3, 4]);
          // test that selecting mode mouse up handler prevents default;
          // in selecting mode we listen to the `mouseup` event to stop
          // selecting when the mouse button gets released
          const blockedMouseUpEvent = new MouseEvent('mouseup', {
            bubbles: true,
            cancelable: true
          });
          widget.widgets[4].node.dispatchEvent(blockedMouseUpEvent);
          expect(blockedMouseUpEvent.defaultPrevented).toBe(true);
        });

        it('should allow shift-click selection within a single output', () => {
          const codeCellIndex = 3;
          widget.activeCellIndex = codeCellIndex;

          // Set a selection in the active cell outputs.
          const output = (widget.activeCell as CodeCell).outputArea.node;
          const selection = window.getSelection()!;
          selection.selectAllChildren(output);
          // Guard the fixture: without output text there is nothing to extend.
          expect(selection.toString()).not.toBe('');

          // Shift click within the same output should preserve browser text
          // selection, which is what `defaultPrevented` being false means here.
          const mouseDownEvent = new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            shiftKey: true
          });
          output.dispatchEvent(mouseDownEvent);
          expect(mouseDownEvent.defaultPrevented).toBe(false);
          expect(widget.activeCellIndex).toBe(codeCellIndex);
          expect(selected(widget)).toEqual([]);
        });

        it('should allow shift-click selection across two outputs', () => {
          const codeCellIndex = 3;
          widget.activeCellIndex = codeCellIndex;

          // Set a selection in the active cell outputs.
          const output = (widget.activeCell as CodeCell).outputArea.node;
          const selection = window.getSelection()!;
          selection.selectAllChildren(output);
          // Guard the fixture: without output text there is nothing to extend.
          expect(selection.toString()).not.toBe('');

          // Shift click in the output of another cell should preserve browser
          // text selection, which is what `defaultPrevented` being false means.
          const otherOutput = (widget.widgets[codeCellIndex + 2] as CodeCell)
            .outputArea.node;
          const mouseDownEvent = new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            shiftKey: true
          });
          otherOutput.dispatchEvent(mouseDownEvent);
          expect(mouseDownEvent.defaultPrevented).toBe(false);
          expect(widget.activeCellIndex).toBe(codeCellIndex);
          expect(selected(widget)).toEqual([]);
        });

        it('should extend cell selection when shift-clicking outside selected output', () => {
          const codeCellIndex = 3;
          widget.activeCellIndex = codeCellIndex;

          // Set a selection in the active cell outputs.
          const selection = window.getSelection()!;
          selection.selectAllChildren(
            (widget.activeCell as CodeCell).outputArea.node
          );

          // Shift click below, which should extend cell selection.
          simulate(widget.widgets[codeCellIndex + 2].node, 'mousedown', {
            shiftKey: true
          });
          expect(widget.activeCellIndex).toBe(codeCellIndex + 2);
          expect(selected(widget)).toEqual([
            codeCellIndex,
            codeCellIndex + 1,
            codeCellIndex + 2
          ]);
        });

        it('should leave a markdown cell rendered', async () => {
          widget.model!.sharedModel.insertCells(0, [
            { cell_type: 'code' },
            { cell_type: 'markdown', source: '# Hello' }
          ]);
          const codeChild = widget.widgets[0];
          const mdChild = widget.widgets[1] as MarkdownCell;
          if (!codeChild.inViewport) {
            await signalToPromise(codeChild.inViewportChanged);
          }
          if (!mdChild.inViewport) {
            await signalToPromise(mdChild.inViewportChanged);
          }
          widget.select(codeChild);
          widget.select(mdChild);
          widget.activeCellIndex = 0;
          expect(mdChild.rendered).toBe(true);
          simulate(codeChild.editorWidget!.node, 'mousedown');
          simulate(codeChild.editorWidget!.node, 'focusin');
          expect(mdChild.rendered).toBe(true);
          expect(widget.activeCell).toBe(codeChild);
          expect(widget.mode).toBe('edit');
        });

        it('should remove selection and switch to command mode', async () => {
          widget.model!.sharedModel.insertCells(0, [
            { cell_type: 'code' },
            { cell_type: 'markdown', source: '# Hello' }
          ]);
          const codeChild = widget.widgets[0];
          const mdChild = widget.widgets[1] as MarkdownCell;
          if (!codeChild.inViewport) {
            await signalToPromise(codeChild.inViewportChanged);
          }
          if (!mdChild.inViewport) {
            await signalToPromise(mdChild.inViewportChanged);
          }
          widget.select(codeChild);
          widget.select(mdChild);
          widget.activeCellIndex = 0;
          simulate(codeChild.editorWidget!.node, 'mousedown');
          simulate(codeChild.editorWidget!.node, 'focusin');
          expect(widget.mode).toBe('edit');
          simulate(codeChild.editorWidget!.node, 'mousedown', { button: 2 });
          expect(widget.isSelected(mdChild)).toBe(false);
          expect(widget.mode).toBe('command');
        });

        it('should have no effect on shift right click', () => {
          widget.model!.sharedModel.insertCells(0, [
            { cell_type: 'code' },
            { cell_type: 'markdown', source: '# Hello' }
          ]);
          const codeChild = widget.widgets[0];
          const mdChild = widget.widgets[1] as MarkdownCell;
          widget.select(codeChild);
          widget.select(mdChild);
          widget.activeCellIndex = 0;
          simulate(codeChild.editorWidget!.node, 'mousedown', {
            shiftKey: true,
            button: 2
          });
          expect(widget.isSelected(mdChild)).toBe(true);
          expect(widget.mode).toBe('command');
        });
      });

      describe('dblclick', () => {
        it('should unrender a markdown cell', async () => {
          widget.model!.sharedModel.insertCell(0, {
            cell_type: 'markdown',
            source: '# Hello'
          });
          const child = widget.widgets[0] as MarkdownCell;
          if (!child.inViewport) {
            await signalToPromise(child.inViewportChanged);
          }
          expect(child.rendered).toBe(true);
          expect(widget.mode).toBe('command');
          simulate(child.node, 'dblclick');
          expect(widget.mode).toBe('command');
          expect(child.rendered).toBe(false);
        });
      });

      describe('focusin', () => {
        it('should change to edit mode if a child cell takes focus', () => {
          const child = widget.widgets[0];
          simulate(child.editorWidget!.node, 'focusin');
          expect(widget.events).toEqual(expect.arrayContaining(['focusin']));
          expect(widget.mode).toBe('edit');
        });

        it('should change to command mode if the widget takes focus', () => {
          const child = widget.widgets[0];
          simulate(child.editorWidget!.node, 'focusin');
          expect(widget.events).toEqual(expect.arrayContaining(['focusin']));
          expect(widget.mode).toBe('edit');
          widget.events = [];
          simulate(widget.node, 'focusin');
          expect(widget.events).toEqual(expect.arrayContaining(['focusin']));
          expect(widget.mode).toBe('command');
        });

        it('should not unrender previously active markdown cell', async () => {
          widget.model!.sharedModel.insertCell(0, {
            cell_type: 'markdown',
            source: '# Hello'
          });
          const mdCell = widget.widgets[0] as MarkdownCell;
          if (!mdCell.inViewport) {
            await signalToPromise(mdCell.inViewportChanged);
          }
          widget.activeCellIndex = 0;
          expect(mdCell.rendered).toBe(true);
          const cellToActivate = widget.widgets[1];
          expect(widget.mode).toBe('command');
          simulate(cellToActivate.editorWidget!.node, 'focusin');
          expect(widget.mode).toBe('edit');
          expect(mdCell.rendered).toBe(true);
        });
      });

      describe('focusout', () => {
        it('should switch to command mode', async () => {
          simulate(widget.node, 'focusin');
          widget.mode = 'edit';
          const event = generate('focusout');
          (event as any).relatedTarget = document.body;
          widget.node.dispatchEvent(event);
          expect(widget.mode).toBe('command');
          MessageLoop.sendMessage(widget, Widget.Msg.ActivateRequest);
          // Wait for the activeCell to be focused
          await framePromise();
          expect(widget.mode).toBe('command');
          expect(widget.activeCell!.editor!.hasFocus()).toBe(false);
        });

        it('should set command mode', () => {
          simulate(widget.node, 'focusin');
          widget.mode = 'edit';
          const evt = generate('focusout');
          (evt as any).relatedTarget = widget.activeCell!.node;
          widget.node.dispatchEvent(evt);
          expect(widget.mode).toBe('command');
        });
      });
    });

    describe('#onAfterAttach()', () => {
      it('should add event listeners', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        Widget.attach(widget, document.body);
        const child = widget.widgets[0];
        await framePromise();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onAfterAttach'])
        );
        simulate(widget.node, 'mousedown');
        expect(widget.events).toEqual(expect.arrayContaining(['mousedown']));
        simulate(widget.node, 'dblclick');
        expect(widget.events).toEqual(expect.arrayContaining(['dblclick']));
        simulate(child.node, 'focusin');
        expect(widget.events).toEqual(expect.arrayContaining(['focusin']));
        widget.dispose();
      });

      it('should post an update request', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        Widget.attach(widget, document.body);
        await framePromise();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onAfterAttach'])
        );
        await framePromise();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onUpdateRequest'])
        );
        widget.dispose();
      });
    });

    describe('#onBeforeDetach()', () => {
      it('should remove event listeners', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        Widget.attach(widget, document.body);
        const child = widget.widgets[0];
        await framePromise();
        Widget.detach(widget);
        expect(widget.methods).toContain('onBeforeDetach');
        widget.events = [];
        simulate(widget.node, 'mousedown');
        expect(widget.events).not.toContain('mousedown');
        simulate(widget.node, 'dblclick');
        expect(widget.events).not.toContain('dblclick');
        simulate(child.node, 'focusin');
        expect(widget.events).not.toContain('focusin');
        widget.dispose();
      });
    });

    describe('#onActivateRequest()', () => {
      it('should focus the node after an update', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        Widget.attach(widget, document.body);
        await framePromise();
        MessageLoop.sendMessage(widget, Widget.Msg.ActivateRequest);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onActivateRequest'])
        );
        await framePromise();
        expect(document.activeElement).toBe(widget.activeCell!.node);
        widget.dispose();
      });
    });

    describe('#onUpdateRequest()', () => {
      let widget: LogNotebook;

      beforeEach(async () => {
        widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        Widget.attach(widget, document.body);
        await framePromise();
      });

      afterEach(() => {
        widget.dispose();
      });

      it('should apply the command class if in command mode', () => {
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onUpdateRequest'])
        );
        expect(widget.hasClass('jp-mod-commandMode')).toBe(true);
      });

      it('should apply the edit class if in edit mode', async () => {
        widget.mode = 'edit';
        await framePromise();
        expect(widget.hasClass('jp-mod-editMode')).toBe(true);
      });

      it('should add the active class to the active widget', () => {
        const cell = widget.widgets[widget.activeCellIndex];
        expect(cell.hasClass('jp-mod-active')).toBe(true);
      });

      it('should set the selected class on the selected widgets', async () => {
        widget.select(widget.widgets[1]);
        await framePromise();
        for (let i = 0; i < 2; i++) {
          const cell = widget.widgets[i];
          expect(cell.hasClass('jp-mod-selected')).toBe(true);
        }
      });

      it('should add the multi select class if there is more than one widget', async () => {
        widget.select(widget.widgets[1]);
        expect(widget.hasClass('jp-mod-multSelected')).toBe(false);
        await framePromise();
        expect(widget.hasClass('jp-mod-multSelected')).toBe(false);
      });
    });

    describe('#onCellInserted()', () => {
      it('should post an `update-request', async () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onCellInserted'])
        );
        await framePromise();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onUpdateRequest'])
        );
      });

      it('should update the active cell if necessary', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        expect(widget.activeCell).toBe(widget.widgets[0]);
      });

      it('should keep the currently active cell active', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.activeCellIndex = 1;
        widget.model!.sharedModel.insertCell(0, { cell_type: 'code' });
        expect(widget.activeCell).toBe(widget.widgets[2]);
      });

      it.each(['full', 'defer', 'none'])(
        'should connect undoManager to the cell editor in %s windowing mode',
        async mode => {
          const widget = createActiveWidget();
          widget.notebookConfig = {
            ...widget.notebookConfig,
            windowingMode: mode as 'full' | 'defer' | 'none'
          };
          Widget.attach(widget, document.body);
          widget.model!.sharedModel.insertCell(0, { cell_type: 'code' });
          const child = widget.widgets[0];
          await child.ready;
          const editor = child.editorWidget!.editor as CodeMirrorEditor;
          const conf = editor.editor.state.facet(yUndoManagerFacet);
          expect(conf.undoManager).toBeTruthy();
        }
      );

      it('should not keep the height a cell measured while hidden once it is shown in full windowing mode', async () => {
        const idleCallbacks: IdleRequestCallback[] = [];
        const requestIdleCallback = jest
          .spyOn(window, 'requestIdleCallback')
          .mockImplementation(callback => {
            idleCallbacks.push(callback);
            return idleCallbacks.length;
          });
        const widget = createActiveWidget();
        try {
          widget.notebookConfig = {
            ...widget.notebookConfig,
            windowingMode: 'full'
          };
          widget.model!.fromJSON(utils.DEFAULT_CONTENT);
          Widget.attach(widget, document.body);
          // The cells under a collapsed heading are hidden
          const last = widget.widgets.length - 1;
          const hidden = widget.widgets.slice(1);
          hidden.forEach(cell => cell.setHidden(true));
          // Render every cell once, as the idle callbacks do after a notebook opens
          while (idleCallbacks.length) {
            for (const callback of idleCallbacks.splice(0)) {
              callback({ didTimeout: false, timeRemaining: () => 50 });
            }
            await framePromise();
          }
          hidden.forEach(cell => cell.setHidden(false));
          expect(widget['viewModel'].estimateWidgetSize(last)).toBeGreaterThan(
            0
          );
        } finally {
          widget.dispose();
          requestIdleCallback.mockRestore();
        }
      });

      it('should not give a hidden cell the height it measured while hidden in content visibility mode', async () => {
        const idleCallbacks: IdleRequestCallback[] = [];
        const requestIdleCallback = jest
          .spyOn(window, 'requestIdleCallback')
          .mockImplementation(callback => {
            idleCallbacks.push(callback);
            return idleCallbacks.length;
          });
        const widget = createActiveWidget();
        try {
          widget.notebookConfig = {
            ...widget.notebookConfig,
            windowingMode: 'contentVisibility'
          };
          widget.model!.fromJSON(utils.DEFAULT_CONTENT);
          Widget.attach(widget, document.body);
          // The cells under a collapsed heading are hidden
          const last = widget.widgets[widget.widgets.length - 1];
          widget.widgets.slice(1).forEach(cell => cell.setHidden(true));
          // Render every cell once, as the idle callbacks do after a notebook opens
          while (idleCallbacks.length) {
            for (const callback of idleCallbacks.splice(0)) {
              callback({ didTimeout: false, timeRemaining: () => 50 });
            }
            await framePromise();
          }
          expect(last.node.style.containIntrinsicSize).not.toBe('auto 0px');
        } finally {
          widget.dispose();
          requestIdleCallback.mockRestore();
        }
      });

      it('should size the cells of an expanded section that are out of view in full windowing mode', async () => {
        const markdownParser: IMarkdownParser = {
          render: async (content: string) =>
            content.startsWith('# ') ? `<h1>${content.slice(2)}</h1>` : content,
          getHeadingTokens: async (
            content: string
          ): Promise<IMarkdownHeadingToken[]> =>
            content.startsWith('# ') ? [{ line: 0, raw: content }] : []
        };
        const widget = new Notebook({
          ...options,
          rendermime: rendermime.clone({ markdownParser }),
          notebookConfig: { ...notebookConfig, windowingMode: 'full' }
        });
        widget.model = new NotebookModel();
        widget.model.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Section', metadata: {} },
            ...Array.from({ length: 3 }, (_, n) => ({
              cell_type: 'code',
              source: `# cell ${n + 1}`,
              metadata: {},
              outputs: [],
              execution_count: null
            }))
          ],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });
        const heading = widget.widgets[0] as MarkdownCell;
        await heading.getHeadings();
        NotebookActions.setHeadingCollapse(heading, true, widget);
        // The windowed list measures the hidden cells it renders at 0 px
        widget['viewModel'].setWidgetSize(
          [1, 2, 3].map(index => ({ index, size: 0 }))
        );

        heading.headingCollapsed = false;
        await heading.getHeadings();

        expect(widget.widgets[3].isHidden).toBe(false);
        expect(widget['viewModel'].getSpan(3, 3)[1]).toBe(39); // 1 line * 17 + 22
        widget.dispose();
      });

      it('should keep a cell visible when an idle callback runs between its type change and the next frame in full windowing mode', async () => {
        const idleCallbacks: IdleRequestCallback[] = [];
        const requestIdleCallback = jest
          .spyOn(window, 'requestIdleCallback')
          .mockImplementation(callback => {
            idleCallbacks.push(callback);
            return idleCallbacks.length;
          });
        const runIdleCallbacks = () => {
          for (const callback of idleCallbacks.splice(0)) {
            callback({ didTimeout: false, timeRemaining: () => 50 });
          }
        };
        const widget = createActiveWidget();
        try {
          widget.notebookConfig = {
            ...widget.notebookConfig,
            windowingMode: 'full'
          };
          widget.model!.fromJSON(utils.DEFAULT_CONTENT);
          Widget.attach(widget, document.body);
          // Render every cell once, as the idle callbacks do after a notebook opens
          while (idleCallbacks.length) {
            runIdleCallbacks();
            await framePromise();
          }
          widget.activeCellIndex = 0;
          const type = widget.widgets[0].model.type;
          NotebookActions.changeCellType(
            widget,
            type === 'markdown' ? 'code' : 'markdown'
          );
          // Let the message loop request the next frame, then run the idle callback
          await Promise.resolve();
          runIdleCallbacks();
          await framePromise();
          await framePromise();
          expect(widget.widgets[0].node.style.opacity).not.toBe('0');
        } finally {
          widget.dispose();
          requestIdleCallback.mockRestore();
        }
      });

      describe('`edgeRequested` signal', () => {
        it('should activate the previous cell if top is requested', async () => {
          const widget = createActiveWidget();
          widget.model!.fromJSON(utils.DEFAULT_CONTENT);
          widget.activeCellIndex = 1;
          // Wait for the cell to be ready and the signal listener to be set
          await sleep();
          const child = widget.widgets[widget.activeCellIndex];
          (child.editor!.edgeRequested as any).emit('top');
          expect(widget.activeCellIndex).toBe(0);
        });

        it('should activate the next cell if bottom is requested', async () => {
          const widget = createActiveWidget();
          widget.model!.fromJSON(utils.DEFAULT_CONTENT);
          // Wait for the cell to be ready and the signal listener to be set
          await sleep();
          const child = widget.widgets[widget.activeCellIndex];
          (child.editor!.edgeRequested as any).emit('bottom');
          expect(widget.activeCellIndex).toBe(1);
        });
      });
    });

    describe('#onCellRemoved()', () => {
      it('should post an `update-request', async () => {
        const widget = createActiveWidget();
        widget.model!.sharedModel.deleteCell(0);
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onCellRemoved'])
        );
        await framePromise();
        expect(widget.methods).toEqual(
          expect.arrayContaining(['onUpdateRequest'])
        );
      });

      it('should update the active cell if necessary', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.model!.sharedModel.deleteCell(0);
        expect(widget.activeCell).toBe(widget.widgets[0]);
      });

      it('should keep the currently active cell active', () => {
        const widget = createActiveWidget();
        widget.model!.fromJSON(utils.DEFAULT_CONTENT);
        widget.activeCellIndex = 2;
        widget.model!.sharedModel.deleteCell(1);
        expect(widget.activeCell).toBe(widget.widgets[1]);
      });
    });
  });
});
