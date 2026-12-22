// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import {
  type ISessionContext,
  Notification,
  type SessionContext
} from '@jupyterlab/apputils';
import { createSessionContext } from '@jupyterlab/apputils/lib/testutils';
import type { ICodeCellModel } from '@jupyterlab/cells';
import { Cell, CodeCell, MarkdownCell, RawCell } from '@jupyterlab/cells';
import type { CodeEditor } from '@jupyterlab/codeeditor';
import type {
  CellType,
  IAttachments,
  ICell,
  ICodeCell,
  IDisplayData,
  IExecuteResult,
  IMimeBundle
} from '@jupyterlab/nbformat';
import {
  type INotebookCellExecutor,
  KernelError,
  Notebook,
  NotebookActions,
  NotebookModel,
  runCell,
  setCellExecutor,
  StaticNotebook
} from '@jupyterlab/notebook';
import type { Stdin } from '@jupyterlab/outputarea';
import type { IRenderMimeRegistry } from '@jupyterlab/rendermime';
import type { Kernel } from '@jupyterlab/services';
import { KernelMessage } from '@jupyterlab/services';
import type { IExecutionState, ISharedCodeCell } from '@jupyter/ydoc';
import type { YNotebook } from '@jupyter/ydoc';
import {
  acceptDialog,
  dismissDialog,
  framePromise,
  JupyterServer,
  signalToPromise,
  sleep,
  waitForDialog
} from '@jupyterlab/testing';
import type { JSONArray, JSONObject, MimeData } from '@lumino/coreutils';
import { UUID } from '@lumino/coreutils';
import * as utils from './utils';
import uncoalescedOp from './uncoalesced_op.json';

declare global {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  interface Window {
    __clipboardTrustPoc?: number;
  }
}

const ERROR_INPUT = 'a = foo';
const READ_ONLY_SPLIT_ERROR = 'The cell is read-only and cannot be split.';
const READ_ONLY_MERGE_ERROR = 'The cell is read-only and cannot be merged.';
const READ_ONLY_NOTIFICATION_AUTO_CLOSE = 5000;

const JUPYTER_CELL_MIME = 'application/vnd.jupyter.cells';
const STDOUT_TYPE = 'application/vnd.jupyter.stdout';
const SCRIPTED_HTML =
  '<pre><script>window.__clipboardTrustPoc=1;</script></pre>';

type ScriptedHTMLOutputType = 'display_data' | 'execute_result';

function createScriptedHTMLCodeCell(
  outputType: ScriptedHTMLOutputType,
  trusted: boolean
): ICodeCell {
  const output: IDisplayData | IExecuteResult =
    outputType === 'display_data'
      ? {
          output_type: outputType,
          data: { 'text/html': SCRIPTED_HTML },
          metadata: {}
        }
      : {
          output_type: outputType,
          execution_count: 7,
          data: { 'text/html': SCRIPTED_HTML },
          metadata: {}
        };

  return {
    cell_type: 'code',
    execution_count: 7,
    metadata: { trusted },
    outputs: [output],
    source: ''
  };
}

function setExternalSystemClipboardData(mime: string, data: unknown): void {
  const clipboard = utils.systemClipboard as typeof utils.systemClipboard & {
    fallback: MimeData;
  };
  clipboard.clear();
  clipboard.fallback.setData(mime, data);
}

const server = new JupyterServer();

function withNotificationError(action: () => void, message: string): void {
  const notificationError = jest
    .spyOn(Notification, 'error')
    .mockImplementation(() => '');
  try {
    action();
    expect(notificationError).toHaveBeenCalledTimes(1);
    expect(notificationError).toHaveBeenCalledWith(message, {
      autoClose: READ_ONLY_NOTIFICATION_AUTO_CLOSE
    });
  } finally {
    notificationError.mockRestore();
  }
}

function waitForExecutionState(cell: CodeCell, state: IExecutionState) {
  return new Promise<void>(resolve => {
    cell.model.sharedModel.changed.connect((_, change) => {
      if (change.executionStateChange?.newValue === state) {
        resolve();
      }
    });
  });
}

function createResolvedFuture(
  executionCount = 1,
  metadata: JSONObject = {}
): Kernel.IShellFuture<
  KernelMessage.IExecuteRequestMsg,
  KernelMessage.IExecuteReplyMsg
> {
  const done = Promise.resolve(
    KernelMessage.createMessage<KernelMessage.IExecuteReplyMsg>({
      channel: 'shell',
      msgType: 'execute_reply',
      session: UUID.uuid4(),
      content: {
        status: 'ok',
        execution_count: executionCount,
        user_expressions: {},
        payload: []
      }
    })
  );
  return {
    done,
    msg: { metadata },
    onIOPub: () => undefined,
    onReply: () => undefined,
    onStdin: () => undefined,
    dispose: () => undefined
  } as unknown as Kernel.IShellFuture<
    KernelMessage.IExecuteRequestMsg,
    KernelMessage.IExecuteReplyMsg
  >;
}

function createPendingFuture(): {
  future: Kernel.IShellFuture<
    KernelMessage.IExecuteRequestMsg,
    KernelMessage.IExecuteReplyMsg
  >;
  resolve: (executionCount?: number) => void;
} {
  let resolveDone: (msg: KernelMessage.IExecuteReplyMsg) => void = () => {
    return;
  };
  const done = new Promise<KernelMessage.IExecuteReplyMsg>(resolve => {
    resolveDone = resolve;
  });
  const future = {
    done,
    msg: { metadata: {} },
    onIOPub: () => undefined,
    onReply: () => undefined,
    onStdin: () => undefined,
    dispose: () => undefined
  } as unknown as Kernel.IShellFuture<
    KernelMessage.IExecuteRequestMsg,
    KernelMessage.IExecuteReplyMsg
  >;
  return {
    future,
    resolve: (executionCount = 1) => {
      resolveDone(
        KernelMessage.createMessage<KernelMessage.IExecuteReplyMsg>({
          channel: 'shell',
          msgType: 'execute_reply',
          session: UUID.uuid4(),
          content: {
            status: 'ok',
            execution_count: executionCount,
            user_expressions: {},
            payload: []
          }
        })
      );
    }
  };
}

function createStreamMessage(text: string): KernelMessage.IStreamMsg {
  return KernelMessage.createMessage<KernelMessage.IStreamMsg>({
    channel: 'iopub',
    msgType: 'stream',
    session: UUID.uuid4(),
    content: {
      name: 'stdout',
      text
    }
  });
}

function createClearOutputMessage(wait = true): KernelMessage.IClearOutputMsg {
  return KernelMessage.createMessage<KernelMessage.IClearOutputMsg>({
    channel: 'iopub',
    msgType: 'clear_output',
    session: UUID.uuid4(),
    content: {
      wait
    }
  });
}

/**
 * Poll until the first stream output of a cell reaches at least `minLength`
 * characters, returning the stream text from the output model.
 *
 * #### Notes
 * After a move or undo the cell is reconstructed and its initial output models
 * are created during `OutputAreaModel` construction, before `list.changed` is
 * connected. As a result, in-place stream growth updates the output model data
 * but does not emit `OutputAreaModel.changed`, so waiting on that signal is
 * unreliable. Polling the output model is deterministic for these cases.
 */
async function waitForStreamOutput(
  cell: CodeCell,
  minLength: number
): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const text =
      (cell.outputArea.model.get(0)?.data[STDOUT_TYPE] as string) ?? '';
    if (text.length >= minLength) {
      return text;
    }
    await sleep(100);
  }
  throw new Error('Timed out waiting for stream output');
}

/**
 * The timing that ipykernel reports when `recordTiming` is on.
 */
const EXECUTION_TIMING_KEYS = [
  'iopub.execute_input',
  'iopub.status.busy',
  'iopub.status.idle',
  'shell.execute_reply',
  'shell.execute_reply.started'
];

function getTiming(cell: CodeCell): JSONObject {
  return (cell.model.getMetadata('execution') ?? {}) as JSONObject;
}

/**
 * Wait up to 10 seconds for a timing key.
 */
async function waitForTiming(cell: CodeCell, key: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (getTiming(cell)[key]) {
      return;
    }
    await sleep(100);
  }
}

beforeAll(async () => {
  await server.start();
}, 30000);

afterAll(async () => {
  await server.shutdown();
});

describe('@jupyterlab/notebook', () => {
  let rendermime: IRenderMimeRegistry;

  describe('NotebookActions', () => {
    let widget: Notebook;
    let sessionContext: ISessionContext;
    let ipySessionContext: ISessionContext;

    beforeAll(async function () {
      rendermime = utils.defaultRenderMime();

      async function createContext(options?: Partial<SessionContext.IOptions>) {
        const context = await createSessionContext(options);
        await context.initialize();
        await context.session?.kernel?.info;
        return context;
      }
      [sessionContext, ipySessionContext] = await Promise.all([
        createContext(),
        createContext({ kernelPreference: { name: 'ipython' } })
      ]);
    }, 30000);

    beforeEach(() => {
      widget = new Notebook({
        rendermime,
        contentFactory: utils.createNotebookFactory(),
        mimeTypeService: utils.mimeTypeService,
        notebookConfig: {
          ...StaticNotebook.defaultNotebookConfig,
          windowingMode: 'none'
        }
      });
      const model = new NotebookModel();
      model.fromJSON(utils.DEFAULT_CONTENT);
      widget.model = model;
      model.sharedModel.clearUndoHistory();

      widget.activeCellIndex = 0;
    });

    function createDOMRect(height: number): DOMRect {
      return {
        x: 0,
        y: 0,
        width: 0,
        height,
        top: 0,
        right: 0,
        bottom: height,
        left: 0,
        toJSON: () => ''
      } as DOMRect;
    }

    function mockViewportHeight(height: number) {
      jest
        .spyOn(widget.outerNode, 'clientHeight', 'get')
        .mockReturnValue(height);
    }

    function mockCellHeight(cell: Cell, height: number) {
      jest
        .spyOn(cell.node, 'getBoundingClientRect')
        .mockReturnValue(createDOMRect(height));
    }

    function mockScrollToItem() {
      return jest.spyOn(widget, 'scrollToItem').mockResolvedValue(undefined);
    }

    afterEach(() => {
      jest.restoreAllMocks();
      widget.model?.dispose();
      widget.dispose();
      utils.clipboard.clear();
      utils.systemClipboard.clear();
      delete window.__clipboardTrustPoc;
    });

    afterAll(async () => {
      await Promise.all([
        sessionContext.shutdown(),
        ipySessionContext.shutdown()
      ]);
    });

    describe('#executed', () => {
      it('should emit when Markdown and code cells are run', async () => {
        const cell = widget.activeCell as CodeCell;
        const next = widget.widgets[1] as MarkdownCell;
        let emitted = 0;
        let failed = 0;
        widget.select(next);
        cell.model.outputs.clear();
        next.rendered = false;
        NotebookActions.executed.connect((_, args) => {
          const { success } = args;
          emitted += 1;
          if (!success) {
            failed += 1;
          }
        });

        await NotebookActions.run(widget, sessionContext);
        expect(emitted).toBe(2);
        expect(failed).toBe(0);
        expect(next.rendered).toBe(true);
      });

      it('should emit an error for a cell execution failure.', async () => {
        let emitted = 0;
        let failed = 0;
        let cellError: KernelError | null | undefined = null;
        NotebookActions.executed.connect((_, args) => {
          const { success, error } = args;
          emitted += 1;
          if (!success) {
            failed += 1;
            cellError = error;
          }
        });
        widget.model!.sharedModel.insertCell(widget.widgets.length, {
          cell_type: 'code',
          source: ERROR_INPUT
        });
        widget.select(widget.widgets[widget.widgets.length - 1]);
        const result = await NotebookActions.run(widget, ipySessionContext);
        expect(result).toBe(false);
        expect(emitted).toBe(2);
        expect(failed).toBe(1);
        expect(cellError).toBeInstanceOf(KernelError);
        expect(cellError!.errorName).toBe('NameError');
        expect(cellError!.errorValue).toBe("name 'foo' is not defined");
        expect(cellError!.traceback).not.toBeNull();
      });
    });

    describe('#executionScheduled', () => {
      it('should emit only when code cell execution is scheduled', async () => {
        const cell = widget.activeCell as CodeCell;
        const next = widget.widgets[1] as MarkdownCell;
        let emitted = 0;
        widget.activeCell!.model.sharedModel.setSource("print('hello')");
        widget.select(next);
        cell.model.outputs.clear();
        next.rendered = false;
        NotebookActions.executionScheduled.connect(() => {
          emitted += 1;
        });

        await NotebookActions.run(widget, sessionContext);
        expect(emitted).toBe(1);
        expect(next.rendered).toBe(true);
      });
    });

    describe('#splitCell()', () => {
      it('should split the active cell into two cells', () => {
        const cell = widget.activeCell!;
        const source = 'thisisasamplestringwithnospaces';
        cell.model.sharedModel.setSource(source);
        const index = widget.activeCellIndex;
        const editor = cell.editor as CodeEditor.IEditor;
        editor.setCursorPosition(editor.getPositionAt(10)!);
        NotebookActions.splitCell(widget);
        const cells = widget.model!.cells;
        const newSource =
          cells.get(index).sharedModel.getSource() +
          cells.get(index + 1).sharedModel.getSource();
        expect(newSource).toBe(source);
      });

      it('should preserve leading white space in the second cell', () => {
        const cell = widget.activeCell!;
        const source = 'this\n\n   is a test';
        cell.model.sharedModel.setSource(source);
        const editor = cell.editor as CodeEditor.IEditor;
        editor.setCursorPosition(editor.getPositionAt(4)!);
        NotebookActions.splitCell(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '   is a test'
        );
      });

      it('should preserve all outputs in the second cell', async () => {
        const cell = widget.activeCell as CodeCell;
        // Produce two outputs (note, first will be `text/plain`,
        // while second will be `application/vnd.jupyter.stdout`,
        // which guarantees these will not be merged).
        const index = widget.activeCellIndex;
        const source = 'print(1)\ndisplay(2)';
        cell.model.sharedModel.setSource(source);

        // Should populate outputs
        await NotebookActions.run(widget, ipySessionContext);
        expect(cell.model.outputs).toHaveLength(2);

        // Split cell
        const editor = cell.editor as CodeEditor.IEditor;
        editor.setCursorPosition(editor.getPositionAt(9)!);
        NotebookActions.splitCell(widget);

        // The output should now be only in the second cell
        const cells = widget.model!.cells;
        const first = cells.get(index) as ICodeCellModel;
        const second = cells.get(index + 1) as ICodeCellModel;
        expect(first.outputs).toHaveLength(0);
        expect(second.outputs).toHaveLength(2);
      });

      it('should clear the existing selection', () => {
        for (const child of widget.widgets) {
          widget.select(child);
        }
        NotebookActions.splitCell(widget);
        for (let i = 0; i < widget.widgets.length; i++) {
          if (i === widget.activeCellIndex) {
            continue;
          }
          expect(widget.isSelected(widget.widgets[i])).toBe(false);
        }
      });

      it('should activate the second cell', () => {
        NotebookActions.splitCell(widget);
        expect(widget.activeCellIndex).toBe(1);
      });

      it('should preserve the types of each cell', () => {
        NotebookActions.changeCellType(widget, 'markdown');
        NotebookActions.splitCell(widget);
        expect(widget.activeCell).toBeInstanceOf(MarkdownCell);
        const prev = widget.widgets[0];
        expect(prev).toBeInstanceOf(MarkdownCell);
      });

      it('should create two empty cells if there is no content', () => {
        widget.activeCell!.model.sharedModel.setSource('');
        NotebookActions.splitCell(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe('');
        const prev = widget.widgets[0];
        expect(prev.model.sharedModel.getSource()).toBe('');
      });

      it('should be a no-op if the active cell is not editable', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const count = widget.widgets.length;
        withNotificationError(() => {
          widget.activeCell!.model.setMetadata('editable', false);
          NotebookActions.splitCell(widget);
          expect(widget.widgets.length).toBe(count);
          expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
        }, READ_ONLY_SPLIT_ERROR);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.splitCell(widget);
        expect(widget.activeCell).toBeNull();
      });

      it('should switch the widget mode to edit', () => {
        NotebookActions.splitCell(widget);
        expect(widget.mode).toBe('edit');
        widget.mode = 'edit';
        NotebookActions.splitCell(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should be undo-able', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const count = widget.widgets.length;
        NotebookActions.splitCell(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
        const cell = widget.widgets[0];
        expect(cell.model.sharedModel.getSource()).toBe(source);
      });

      it('should preserve original cell identity in the last cell after split', () => {
        const cell = widget.activeCell!;
        const originalCellCount = widget.model!.cells.length;
        const originalCellId = cell.model.id;
        const source = 'line1\nline2\nline3';
        cell.model.sharedModel.setSource(source);
        const index = widget.activeCellIndex;
        const editor = cell.editor as CodeEditor.IEditor;
        editor.setCursorPosition(editor.getPositionAt(12)!);
        NotebookActions.splitCell(widget);
        const cells = widget.model!.cells;
        expect(cells.length).toBe(originalCellCount + 1);
        const firstCell = cells.get(index);
        const secondCell = cells.get(index + 1);
        expect(secondCell.id).toBe(originalCellId);
        expect(firstCell.id).not.toBe(originalCellId);
      });
    });

    it('should clear execution metadata when splitting a running cell', () => {
      const cell = widget.activeCell as CodeCell;
      // Simulate a running cell with only iopub.status.busy and iopub.execute_input
      const busyTime = '2000-01-01T00:00:00.000Z';
      const inputTime = '2000-01-01T00:00:01.000Z';
      cell.model.setMetadata('execution', {
        'iopub.status.busy': busyTime,
        'iopub.execute_input': inputTime
      });
      cell.model.sharedModel.setSource('line1\nline2');
      const editor = cell.editor as CodeEditor.IEditor;
      editor.setCursorPosition(editor.getPositionAt(6)!);
      NotebookActions.splitCell(widget);

      // After split, both cells should have execution metadata cleared if reply is not present
      const firstCell = widget.model!.cells.get(0);
      const execMeta = firstCell.getMetadata('execution') as any;
      expect(execMeta).toBeUndefined();

      const secondCell = widget.model!.cells.get(1);
      const secondExecMeta = secondCell.getMetadata('execution') as any;
      expect(secondExecMeta['iopub.status.busy']).toEqual(busyTime);
      expect(secondExecMeta['iopub.execute_input']).toEqual(inputTime);
    });

    it('should not clear or remove execution metadata when splitting an executed cell', () => {
      const cell = widget.activeCell as CodeCell;
      // Simulate a fully executed cell
      const busyTime = '2000-01-01T00:00:00.000Z';
      const inputTime = '2000-01-01T00:00:01.000Z';
      const replyTime = '2000-01-01T00:00:02.000Z';
      const execMeta = {
        'iopub.status.busy': busyTime,
        'iopub.execute_input': inputTime,
        'shell.execute_reply': replyTime
      };
      cell.model.setMetadata('execution', execMeta);
      cell.model.sharedModel.setSource('line1\nline2');
      const editor = cell.editor as CodeEditor.IEditor;
      editor.setCursorPosition(editor.getPositionAt(6)!);
      NotebookActions.splitCell(widget);

      // After split, both cells should have the full execution metadata
      const firstCell = widget.model!.cells.get(0);
      const firstExecMeta = firstCell.getMetadata('execution') as any;
      expect(firstExecMeta).toEqual(execMeta);

      const secondCell = widget.model!.cells.get(1);
      const secondExecMeta = secondCell.getMetadata('execution') as any;
      expect(secondExecMeta).toEqual(execMeta);
    });

    describe('#mergeCells', () => {
      it('should merge the selected cells', () => {
        let source = widget.activeCell!.model.sharedModel.getSource() + '\n\n';
        let next = widget.widgets[1];
        widget.select(next);
        source += next.model.sharedModel.getSource() + '\n\n';
        next = widget.widgets[2];
        widget.select(next);
        source += next.model.sharedModel.getSource();
        const count = widget.widgets.length;
        NotebookActions.mergeCells(widget);
        expect(widget.widgets.length).toBe(count - 2);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.mergeCells(widget);
        expect(widget.activeCell).toBeNull();
      });

      it('should select the next cell if there is only one cell selected', () => {
        let source = widget.activeCell!.model.sharedModel.getSource() + '\n\n';
        const next = widget.widgets[1];
        source += next.model.sharedModel.getSource();
        NotebookActions.mergeCells(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
      });

      it('should be a no-op if the active cell is not editable', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const count = widget.widgets.length;
        withNotificationError(() => {
          widget.activeCell!.model.setMetadata('editable', false);
          NotebookActions.mergeCells(widget);
          expect(widget.widgets.length).toBe(count);
          expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
        }, READ_ONLY_MERGE_ERROR);
      });

      it('should select the previous cell if there is only one cell selected and mergeAbove is true', () => {
        widget.activeCellIndex = 1;
        let source = widget.activeCell!.model.sharedModel.getSource();
        const previous = widget.widgets[0];
        source = previous.model.sharedModel.getSource() + '\n\n' + source;
        NotebookActions.mergeCells(widget, true);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
      });

      it('should do nothing if first cell selected and mergeAbove is true', () => {
        let source = widget.activeCell!.model.sharedModel.getSource();
        const cellNumber = widget.widgets.length;
        NotebookActions.mergeCells(widget, true);
        expect(widget.widgets.length).toBe(cellNumber);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
      });

      it('should be a no-op if any merged cell is not editable', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const cellNumber = widget.widgets.length;
        withNotificationError(() => {
          widget.widgets[1].model.setMetadata('editable', false);
          NotebookActions.mergeCells(widget);
          expect(widget.widgets.length).toBe(cellNumber);
          expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
        }, READ_ONLY_MERGE_ERROR);
      });

      it('should be a no-op if a selected cell is not editable', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const cellNumber = widget.widgets.length;
        withNotificationError(() => {
          const cell = widget.widgets[2];
          cell.model.setMetadata('editable', false);
          widget.select(cell);
          NotebookActions.mergeCells(widget);
          expect(widget.widgets.length).toBe(cellNumber);
          expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
        }, READ_ONLY_MERGE_ERROR);
      });

      it('should be a no-op when mergeAbove is true and previous cell is not editable', () => {
        widget.activeCellIndex = 1;
        const source = widget.activeCell!.model.sharedModel.getSource();
        const cellNumber = widget.widgets.length;
        withNotificationError(() => {
          widget.widgets[0].model.setMetadata('editable', false);
          NotebookActions.mergeCells(widget, true);
          expect(widget.widgets.length).toBe(cellNumber);
          expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
        }, READ_ONLY_MERGE_ERROR);
      });

      it('should clear the outputs of a code cell', () => {
        NotebookActions.mergeCells(widget);
        const cell = widget.activeCell as CodeCell;
        expect(cell.model.outputs.length).toBe(0);
      });

      it('should mark cell as trusted as cells without output are trusted', () => {
        NotebookActions.mergeCells(widget);
        const cell = widget.activeCell as CodeCell;
        expect(cell.model.trusted).toBe(true);
      });

      it('should preserve the widget mode', () => {
        widget.mode = 'edit';
        NotebookActions.mergeCells(widget);
        expect(widget.mode).toBe('edit');
        widget.mode = 'command';
        NotebookActions.mergeCells(widget);
        expect(widget.mode).toBe('command');
      });

      it('should be undo-able', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const count = widget.widgets.length;
        NotebookActions.mergeCells(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
        const cell = widget.widgets[0];
        expect(cell.model.sharedModel.getSource()).toBe(source);
      });

      it('should unrender a markdown cell', () => {
        NotebookActions.changeCellType(widget, 'markdown');
        let cell = widget.activeCell as MarkdownCell;
        cell.rendered = true;
        NotebookActions.mergeCells(widget);
        cell = widget.activeCell as MarkdownCell;
        expect(cell.rendered).toBe(false);
        expect(widget.mode).toBe('command');
      });

      it('should preserve the cell type of the active cell', () => {
        NotebookActions.changeCellType(widget, 'raw');
        NotebookActions.mergeCells(widget);
        expect(widget.activeCell).toBeInstanceOf(RawCell);
        expect(widget.mode).toBe('command');
      });

      it.each(['raw', 'markdown'] as CellType[])(
        'should merge attachments if the last selected cell is a %s cell',
        type => {
          for (let i = 0; i < 2; i++) {
            NotebookActions.changeCellType(widget, type);
            const markdownCell = widget.widgets[i] as MarkdownCell;
            const attachment: IMimeBundle = { 'text/plain': 'test' };
            markdownCell.model.attachments.set(UUID.uuid4(), attachment);
            widget.select(markdownCell);
          }
          NotebookActions.mergeCells(widget);
          const model = (widget.activeCell as MarkdownCell).model;
          expect(model.attachments.length).toBe(2);
        }
      );

      it('should drop attachments if the last selected cell is a code cell', () => {
        NotebookActions.changeCellType(widget, 'markdown');
        const markdownCell = widget.activeCell as MarkdownCell;
        const attachment: IMimeBundle = { 'text/plain': 'test' };
        markdownCell.model.attachments.set(UUID.uuid4(), attachment);

        const codeCell = widget.widgets[1];
        widget.select(codeCell);
        NotebookActions.changeCellType(widget, 'code');
        NotebookActions.deselectAll(widget);

        widget.select(markdownCell);
        widget.select(codeCell);

        NotebookActions.mergeCells(widget);

        const model = widget.activeCell!.model.toJSON();
        expect(model.cell_type).toEqual('code');
        expect(model.attachments).toBeUndefined();
      });

      const pngA =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const pngB =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

      function loadMarkdownCells(
        cells: Array<{ source: string; attachments?: IAttachments }>
      ): void {
        widget.model!.fromJSON({
          cells: cells.map(cell => ({
            cell_type: 'markdown',
            metadata: {},
            source: cell.source,
            ...(cell.attachments ? { attachments: cell.attachments } : {})
          })),
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });
      }

      function mergedAttachments(): IAttachments {
        const json = widget.activeCell!.model.toJSON();
        return (json.attachments ?? {}) as IAttachments;
      }

      it('should keep attachments of the cell below when only one cell is selected', () => {
        loadMarkdownCells([
          { source: 'first' },
          {
            source: '![b](attachment:b.png)',
            attachments: { 'b.png': { 'image/png': pngB } }
          }
        ]);
        widget.activeCellIndex = 0;
        NotebookActions.mergeCells(widget);
        expect(widget.widgets.length).toBe(1);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          'first\n\n![b](attachment:b.png)'
        );
        expect(mergedAttachments()).toEqual({ 'b.png': { 'image/png': pngB } });
      });

      it('should keep attachments of the cell above when only one cell is selected', () => {
        loadMarkdownCells([
          {
            source: '![a](attachment:a.png)',
            attachments: { 'a.png': { 'image/png': pngA } }
          },
          { source: 'second' }
        ]);
        widget.activeCellIndex = 1;
        NotebookActions.mergeCells(widget, true);
        expect(widget.widgets.length).toBe(1);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '![a](attachment:a.png)\n\nsecond'
        );
        expect(mergedAttachments()).toEqual({ 'a.png': { 'image/png': pngA } });
      });

      it.each([false, true])(
        'should keep attachments from both cells when merging with a neighbor (mergeAbove: %s)',
        mergeAbove => {
          loadMarkdownCells([
            {
              source: '![a](attachment:a.png)',
              attachments: { 'a.png': { 'image/png': pngA } }
            },
            {
              source: '![b](attachment:b.png)',
              attachments: { 'b.png': { 'image/png': pngB } }
            }
          ]);
          widget.activeCellIndex = mergeAbove ? 1 : 0;
          NotebookActions.mergeCells(widget, mergeAbove);
          expect(widget.widgets.length).toBe(1);
          expect(mergedAttachments()).toEqual({
            'a.png': { 'image/png': pngA },
            'b.png': { 'image/png': pngB }
          });
        }
      );

      it('should rename a clashing attachment and update its link when merging with the cell below', () => {
        loadMarkdownCells([
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngA } }
          },
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngB } }
          }
        ]);
        widget.activeCellIndex = 0;
        NotebookActions.mergeCells(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '![sample](attachment:sample.png)\n\n![sample](attachment:sample-1.png)'
        );
        expect(mergedAttachments()).toEqual({
          'sample.png': { 'image/png': pngA },
          'sample-1.png': { 'image/png': pngB }
        });
      });

      it('should rename a clashing attachment from the active cell when merging with the cell above', () => {
        loadMarkdownCells([
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngA } }
          },
          {
            source: '<img src="attachment:sample.png">',
            attachments: { 'sample.png': { 'image/png': pngB } }
          }
        ]);
        widget.activeCellIndex = 1;
        NotebookActions.mergeCells(widget, true);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '![sample](attachment:sample.png)\n\n<img src="attachment:sample-1.png">'
        );
        expect(mergedAttachments()).toEqual({
          'sample.png': { 'image/png': pngA },
          'sample-1.png': { 'image/png': pngB }
        });
      });

      it('should rename clashing attachments when merging selected cells', () => {
        loadMarkdownCells([
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngA } }
          },
          { source: 'middle' },
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngB } }
          }
        ]);
        widget.activeCellIndex = 0;
        widget.select(widget.widgets[1]);
        widget.select(widget.widgets[2]);
        NotebookActions.mergeCells(widget);
        expect(widget.widgets.length).toBe(1);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '![sample](attachment:sample.png)\n\nmiddle\n\n![sample](attachment:sample-1.png)'
        );
        expect(mergedAttachments()).toEqual({
          'sample.png': { 'image/png': pngA },
          'sample-1.png': { 'image/png': pngB }
        });
      });

      it('should keep one copy when merged cells share an attachment with the same data', () => {
        loadMarkdownCells([
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngA } }
          },
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngA } }
          }
        ]);
        widget.activeCellIndex = 0;
        NotebookActions.mergeCells(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '![sample](attachment:sample.png)\n\n![sample](attachment:sample.png)'
        );
        expect(mergedAttachments()).toEqual({
          'sample.png': { 'image/png': pngA }
        });
      });

      it('should not rename links to other attachments that start with the clashing name', () => {
        loadMarkdownCells([
          {
            source: '![sample](attachment:sample.png)',
            attachments: { 'sample.png': { 'image/png': pngA } }
          },
          {
            source:
              '![sample](attachment:sample.png) ![other](attachment:sample.png.bak)',
            attachments: {
              'sample.png': { 'image/png': pngB },
              'sample.png.bak': { 'image/png': pngA }
            }
          }
        ]);
        widget.activeCellIndex = 0;
        NotebookActions.mergeCells(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '![sample](attachment:sample.png)\n\n![sample](attachment:sample-1.png) ![other](attachment:sample.png.bak)'
        );
        expect(mergedAttachments()).toEqual({
          'sample.png': { 'image/png': pngA },
          'sample-1.png': { 'image/png': pngB },
          'sample.png.bak': { 'image/png': pngA }
        });
      });

      it('should merge cells with double newline when addExtraLine is true (default)', () => {
        const firstCell = widget.activeCell!;
        const firstSource = firstCell.model.sharedModel.getSource();
        const secondCell = widget.widgets[1];
        const secondSource = secondCell.model.sharedModel.getSource();
        widget.select(secondCell);

        NotebookActions.mergeCells(widget, false, true);

        const expectedSource = firstSource + '\n\n' + secondSource;
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          expectedSource
        );
      });

      it('should merge cells with single newline when addExtraLine is false', () => {
        const firstCell = widget.activeCell!;
        const firstSource = firstCell.model.sharedModel.getSource();
        const secondCell = widget.widgets[1];
        const secondSource = secondCell.model.sharedModel.getSource();
        widget.select(secondCell);

        NotebookActions.mergeCells(widget, false, false);

        const expectedSource = firstSource + '\n' + secondSource;
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          expectedSource
        );
      });
    });

    describe('#deleteCells()', () => {
      it('should delete the selected cells', () => {
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.widgets.length;
        NotebookActions.deleteCells(widget);
        expect(widget.widgets.length).toBe(count - 2);
      });

      it('should increment deletedCells model when cells deleted', () => {
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.model!.deletedCells.length;
        NotebookActions.deleteCells(widget);
        expect(widget.model!.deletedCells.length).toBe(count + 2);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.deleteCells(widget);
        expect(widget.activeCell).toBeNull();
      });

      it('should switch to command mode', () => {
        widget.mode = 'edit';
        NotebookActions.deleteCells(widget);
        expect(widget.mode).toBe('command');
      });

      it('should prefer scrolling to the start when the next active cell is taller than the viewport', () => {
        widget.activeCellIndex = 1;
        mockViewportHeight(200);
        mockCellHeight(widget.widgets[2], 400);
        const scrollSpy = mockScrollToItem();

        NotebookActions.deleteCells(widget);

        expect(scrollSpy).toHaveBeenCalledWith(1, 'auto', 0, 'start');
      });

      it('should activate the cell after the last selected cell', () => {
        widget.activeCellIndex = 4;
        const prev = widget.widgets[2];
        widget.select(prev);
        NotebookActions.deleteCells(widget);
        expect(widget.activeCellIndex).toBe(3);
      });

      it('should select the previous cell if the last cell is deleted', () => {
        widget.select(widget.widgets[widget.widgets.length - 1]);
        NotebookActions.deleteCells(widget);
        expect(widget.activeCellIndex).toBe(widget.widgets.length - 1);
      });

      it('should add a code cell if all cells are deleted', async () => {
        for (let i = 0; i < widget.widgets.length; i++) {
          widget.select(widget.widgets[i]);
        }
        NotebookActions.deleteCells(widget);
        await sleep();
        expect(widget.widgets.length).toBe(1);
        expect(widget.activeCell).toBeInstanceOf(CodeCell);
      });

      it('should be undo-able', () => {
        const next = widget.widgets[1];
        widget.select(next);
        const source = widget.activeCell!.model.sharedModel.getSource();
        const count = widget.widgets.length;
        NotebookActions.deleteCells(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
        const cell = widget.widgets[0];
        expect(cell.model.sharedModel.getSource()).toBe(source);
      });

      it('should be undo-able if all the cells are deleted', () => {
        for (let i = 0; i < widget.widgets.length; i++) {
          widget.select(widget.widgets[i]);
        }
        const count = widget.widgets.length;
        const source = widget.widgets[1].model.sharedModel.getSource();
        NotebookActions.deleteCells(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
        expect(widget.widgets[1].model.sharedModel.getSource()).toBe(source);
      });
    });

    describe('Collapsed heading operations', () => {
      it('copy should include children of selected collapsed heading', () => {
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: 'code1',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'code2',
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
        NotebookActions.copy(widget);

        const data = utils.clipboard.getData(JUPYTER_CELL_MIME);
        expect(data.length).toBe(3); // heading + 2 children
      });

      it('cut should include children of selected collapsed heading', () => {
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: 'code1',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'code2',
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

        const initialCount = widget.widgets.length;

        // Explicitly select the heading
        widget.select(heading);
        NotebookActions.cut(widget);

        // Should have deleted heading + 2 children + added 1 new cell
        expect(widget.widgets.length).toBe(initialCount - 2);
      });

      it('delete should include children of active collapsed heading', () => {
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: 'code1',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'code2',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'code3',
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

        const initialCount = widget.widgets.length;

        widget.activeCellIndex = 0;
        NotebookActions.deleteCells(widget);

        // Should have deleted heading + 2 children only
        expect(widget.widgets.length).toBe(initialCount - 3);
      });

      it('activating collapsed heading should not select children', () => {
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: 'code1',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'code2',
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

        // Children should NOT be selected from activation alone
        expect(widget.isSelected(widget.widgets[1])).toBe(false);
        expect(widget.isSelected(widget.widgets[2])).toBe(false);

        // But active cell should be the heading
        expect(widget.activeCell).toBe(heading);
      });

      it('toggling collapse should not change explicit selection', () => {
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            {
              cell_type: 'code',
              source: 'code1',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'code2',
              metadata: {},
              outputs: [],
              execution_count: null
            },
            {
              cell_type: 'code',
              source: 'code3',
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

        // Select only code3
        widget.select(widget.widgets[3]);
        const initialSelectedCount = widget.selectedCells.length;

        // Toggle collapse
        heading.headingCollapsed = true;

        // Selection should remain unchanged
        expect(widget.selectedCells.length).toBe(initialSelectedCount);
        expect(widget.isSelected(widget.widgets[3])).toBe(true);
      });
    });

    describe('#setHeadingCollapse()', () => {
      it('should not collapse a heading again after it was expanded', async () => {
        widget.model!.fromJSON({
          cells: [
            { cell_type: 'markdown', source: '# Heading', metadata: {} },
            { cell_type: 'markdown', source: 'Text', metadata: {} }
          ],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 5
        });
        const [heading, child] = widget.widgets as MarkdownCell[];
        jest
          .spyOn(heading, 'headingInfo', 'get')
          .mockReturnValue({ text: 'Heading', level: 1 });
        // The child has no parsed headings yet, so the collapse is retried.
        NotebookActions.setHeadingCollapse(heading, true, widget);
        jest.spyOn(child, 'headingsResolved', 'get').mockReturnValue(true);
        NotebookActions.setHeadingCollapse(heading, false, widget);

        await framePromise();

        expect(heading.headingCollapsed).toBe(false);
        expect(child.isHidden).toBe(false);
      });
    });

    describe('#insertAbove()', () => {
      it('should insert a code cell above the active cell', () => {
        const count = widget.widgets.length;
        NotebookActions.insertAbove(widget);
        expect(widget.activeCellIndex).toBe(0);
        expect(widget.widgets.length).toBe(count + 1);
        expect(widget.activeCell).toBeInstanceOf(CodeCell);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.insertAbove(widget);
        expect(widget.activeCell).toBeNull();
      });

      it('widget mode should be preserved', () => {
        NotebookActions.insertAbove(widget);
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.insertAbove(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should be undo-able', () => {
        const count = widget.widgets.length;
        NotebookActions.insertAbove(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
      });

      it('should clear the existing selection', () => {
        for (let i = 0; i < widget.widgets.length; i++) {
          widget.select(widget.widgets[i]);
        }
        NotebookActions.insertAbove(widget);
        for (let i = 0; i < widget.widgets.length; i++) {
          if (i === widget.activeCellIndex) {
            continue;
          }
          expect(widget.isSelected(widget.widgets[i])).toBe(false);
        }
      });

      it('should be the new active cell', () => {
        NotebookActions.insertAbove(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe('');
      });

      it('should mark inserted code cell as trusted', () => {
        NotebookActions.insertAbove(widget);
        expect(widget.activeCell!.model.trusted).toBe(true);
      });
    });

    describe('#insertBelow()', () => {
      it('should insert a code cell below the active cell', () => {
        const count = widget.widgets.length;
        NotebookActions.insertBelow(widget);
        expect(widget.activeCellIndex).toBe(1);
        expect(widget.widgets.length).toBe(count + 1);
        expect(widget.activeCell).toBeInstanceOf(CodeCell);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.insertBelow(widget);
        expect(widget.activeCell).toBeNull();
      });

      it('should widget mode should be preserved', () => {
        NotebookActions.insertBelow(widget);
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.insertBelow(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should be undo-able', () => {
        const count = widget.widgets.length;
        NotebookActions.insertBelow(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
      });

      it('should clear the existing selection', () => {
        for (let i = 0; i < widget.widgets.length; i++) {
          widget.select(widget.widgets[i]);
        }
        NotebookActions.insertBelow(widget);
        for (let i = 0; i < widget.widgets.length; i++) {
          if (i === widget.activeCellIndex) {
            continue;
          }
          expect(widget.isSelected(widget.widgets[i])).toBe(false);
        }
      });

      it('should be the new active cell', () => {
        NotebookActions.insertBelow(widget);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe('');
      });

      it('should mark inserted code cell as trusted', () => {
        NotebookActions.insertBelow(widget);
        expect(widget.activeCell!.model.trusted).toBe(true);
      });
    });

    describe('#changeCellType()', () => {
      it('should change the selected cell type(s)', () => {
        let next = widget.widgets[1];
        widget.select(next);
        NotebookActions.changeCellType(widget, 'raw');
        expect(widget.activeCell).toBeInstanceOf(RawCell);
        next = widget.widgets[widget.activeCellIndex + 1];
        expect(next).toBeInstanceOf(RawCell);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.changeCellType(widget, 'code');
        expect(widget.activeCell).toBeNull();
      });

      it('should preserve the cell id', () => {
        const original = widget.activeCell?.model.id || null;
        NotebookActions.changeCellType(widget, 'code');
        expect(widget.activeCell?.model.id).toBe(original);
        NotebookActions.changeCellType(widget, 'raw');
        expect(widget.activeCell?.model.id).toBe(original);
      });

      it('should preserve the widget mode', () => {
        NotebookActions.changeCellType(widget, 'code');
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.changeCellType(widget, 'raw');
        expect(widget.mode).toBe('edit');
      });

      it('should be undo-able', () => {
        NotebookActions.changeCellType(widget, 'raw');
        NotebookActions.undo(widget);
        const cell = widget.widgets[0];
        expect(cell).toBeInstanceOf(CodeCell);
      });

      it('should clear the existing selection', () => {
        for (let i = 0; i < widget.widgets.length; i++) {
          widget.select(widget.widgets[i]);
        }
        NotebookActions.changeCellType(widget, 'raw');
        for (let i = 0; i < widget.widgets.length; i++) {
          if (i === widget.activeCellIndex) {
            continue;
          }
          expect(widget.isSelected(widget.widgets[i])).toBe(false);
        }
      });

      it('should unrender markdown cells', () => {
        NotebookActions.changeCellType(widget, 'markdown');
        const cell = widget.activeCell as MarkdownCell;
        expect(cell.rendered).toBe(false);
      });

      it('should mark code cell as trusted', () => {
        // Switch to markdown and then to code as otherwise this is no-op.
        NotebookActions.changeCellType(widget, 'markdown');
        NotebookActions.changeCellType(widget, 'code');
        const cell = widget.activeCell as CodeCell;
        expect(cell.model.trusted).toBe(true);
      });

      it('should clear trust metadata if switching away from code cell', () => {
        widget.activeCell!.model.trusted = true;
        NotebookActions.changeCellType(widget, 'markdown');
        const cell = widget.activeCell as MarkdownCell;
        expect(cell.model.metadata.trusted).toBe(undefined);
      });

      it('should not change cell type away from code cell when input is pending', async () => {
        let cell = widget.activeCell as CodeCell;
        expect(widget.activeCell).toBeInstanceOf(CodeCell);

        const inputRequested = signalToPromise(cell.outputArea.inputRequested);

        // Execute input request
        cell.model.sharedModel.setSource('input()');
        // Do not wait for completion yet: it will not complete until input is submitted
        const donePromise = NotebookActions.run(widget, sessionContext);
        // Wait for the input being requested from kernel
        const stdin = (await inputRequested)[1];

        // Try to change cell type
        NotebookActions.changeCellType(widget, 'raw');
        // Cell type should stay unchanged.
        expect(widget.activeCell).toBeInstanceOf(CodeCell);

        // Should show a dialog informing user why cell type could not be changed
        await waitForDialog();
        await acceptDialog();

        // Submit the input
        (stdin as Stdin).handleEvent(
          new KeyboardEvent('keydown', { key: 'Enter' })
        );
        await donePromise;

        // Try to change cell type again, it should work now
        NotebookActions.changeCellType(widget, 'raw');
        expect(widget.activeCell).toBeInstanceOf(RawCell);
      });

      it('should not change cell type when the cell is not editable', async () => {
        NotebookActions.changeCellType(widget, 'markdown');
        let cell = widget.activeCell as MarkdownCell;
        expect(widget.activeCell).toBeInstanceOf(MarkdownCell);
        cell.model.setMetadata('editable', false);

        // Try to change cell type
        NotebookActions.changeCellType(widget, 'raw');
        // Cell type should stay unchanged.
        expect(widget.activeCell).toBeInstanceOf(MarkdownCell);

        // Should show a dialog informing user why cell type could not be changed
        await waitForDialog();
        await acceptDialog();
      });
    });

    describe('#run()', () => {
      it('should run the selected cells', async () => {
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        const next = widget.widgets[1] as MarkdownCell;
        widget.select(next);
        const cell = widget.activeCell as CodeCell;
        cell.model.outputs.clear();
        next.rendered = false;
        const result = await NotebookActions.run(widget, sessionContext);
        expect(result).toBe(true);
        expect(cell.model.outputs.length).toBeGreaterThan(0);
        expect(next.rendered).toBe(true);
        expect(emitted).toBe(1);
      });

      it('should delete deletedCells metadata when cell run', () => {
        const cell = widget.activeCell as CodeCell;
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        cell.model.outputs.clear();
        return NotebookActions.run(widget, sessionContext).then(result => {
          expect(result).toBe(true);
          expect(widget.model!.deletedCells.length).toBe(0);
          expect(emitted).toBe(1);
        });
      });

      it('should be a no-op if there is no model', async () => {
        widget.model = null;
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        const result = await NotebookActions.run(widget, sessionContext);
        expect(result).toBe(false);
        expect(emitted).toBe(0);
      });

      it('should activate the last selected cell', async () => {
        const other = widget.widgets[2];
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        widget.select(other);
        other.model.sharedModel.setSource('a = 1');
        const result = await NotebookActions.run(widget, sessionContext);
        expect(result).toBe(true);
        expect(widget.activeCell).toBe(other);
        expect(emitted).toBe(1);
      });

      it('should clear the selection', async () => {
        const next = widget.widgets[1];
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        widget.select(next);
        const result = await NotebookActions.run(widget, sessionContext);
        expect(result).toBe(true);
        expect(widget.isSelected(widget.widgets[0])).toBe(false);
        expect(emitted).toBe(1);
      });

      it('should change to command mode', async () => {
        widget.mode = 'edit';
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        const result = await NotebookActions.run(widget, sessionContext);
        expect(result).toBe(true);
        expect(widget.mode).toBe('command');
        expect(emitted).toBe(1);
      });

      it('should handle no session', async () => {
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        const result = await NotebookActions.run(
          widget,
          {
            isTerminating: false,
            pendingInput: false,
            hasNoKernel: true,
            kernelPreference: { autoStartDefault: false },
            startKernel: () => Promise.resolve(true)
          } as ISessionContext,
          { selectKernel: () => Promise.resolve() } as any
        );
        expect(result).toBe(true);
        const cell = widget.activeCell as CodeCell;
        expect(cell.model.executionCount).toBe(null);
        expect(emitted).toBe(1);
      });

      it('should stop executing code cells on an error', async () => {
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        widget.model!.sharedModel.insertCell(2, {
          cell_type: 'code',
          source: ERROR_INPUT
        });
        widget.select(widget.widgets[2]);
        const cell = widget.model!.sharedModel.insertCell(
          widget.widgets.length,
          { cell_type: 'code' }
        ) as ISharedCodeCell;
        widget.select(widget.widgets[widget.widgets.length - 1]);
        const result = await NotebookActions.run(widget, ipySessionContext);
        await sleep(400);
        expect(result).toBe(false);
        expect(cell.execution_count).toBeNull();
        expect(emitted).toBe(1);
      });

      it('should render all markdown cells on an error', async () => {
        let emitted = 0;
        NotebookActions.selectionExecuted.connect(() => {
          emitted += 1;
        });
        widget.model!.sharedModel.insertCell(widget.widgets.length, {
          cell_type: 'markdown'
        });
        const child = widget.widgets[widget.widgets.length - 1] as MarkdownCell;
        child.rendered = false;
        widget.select(child);
        widget.activeCell!.model.sharedModel.setSource(ERROR_INPUT);
        const result = await NotebookActions.run(widget, ipySessionContext);
        // Markdown rendering is asynchronous, but the cell
        // provides no way to hook into that. Sleep here
        // to make sure it finishes.
        await sleep(400);
        expect(result).toBe(false);
        expect(child.rendered).toBe(true);
        expect(emitted).toBe(1);
      });
    });

    describe('#runAndAdvance()', () => {
      it('should run the selected cells', async () => {
        const next = widget.widgets[1] as MarkdownCell;
        widget.select(next);
        const cell = widget.activeCell as CodeCell;
        cell.model.outputs.clear();
        next.rendered = false;
        const result = await NotebookActions.runAndAdvance(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(cell.model.outputs.length).toBeGreaterThan(0);
        expect(next.rendered).toBe(true);
      });

      it('should be a no-op if there is no model', async () => {
        widget.model = null;
        const result = await NotebookActions.runAndAdvance(
          widget,
          sessionContext
        );
        expect(result).toBe(false);
      });

      it('should clear the existing selection', async () => {
        const next = widget.widgets[3];
        widget.select(next);
        const result = await NotebookActions.runAndAdvance(
          widget,
          ipySessionContext
        );
        expect(result).toBe(false);
        expect(widget.isSelected(widget.widgets[0])).toBe(false);
      });

      it('should change to command mode', async () => {
        widget.mode = 'edit';
        const result = await NotebookActions.runAndAdvance(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(widget.mode).toBe('command');
      });

      it('should activate the cell after the last selected cell', async () => {
        const next = widget.widgets[3] as MarkdownCell;
        widget.select(next);
        const result = await NotebookActions.runAndAdvance(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(widget.activeCellIndex).toBe(4);
      });

      it('should create a new code cell in edit mode if necessary', async () => {
        const count = widget.widgets.length;
        widget.activeCellIndex = count - 1;
        const result = await NotebookActions.runAndAdvance(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(widget.widgets.length).toBe(count + 1);
        expect(widget.activeCell).toBeInstanceOf(CodeCell);
        expect(widget.activeCell!.model.trusted).toBe(true);
        expect(widget.mode).toBe('edit');
      });

      it('should allow an undo of the new cell', async () => {
        const count = widget.widgets.length;
        widget.activeCellIndex = count - 1;
        const result = await NotebookActions.runAndAdvance(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
      });

      it('should stop executing code cells on an error', async () => {
        widget.activeCell!.model.sharedModel.setSource(ERROR_INPUT);
        const cell = widget.model!.sharedModel.insertCell(
          widget.widgets.length,
          { cell_type: 'code' }
        ) as ISharedCodeCell;
        widget.select(widget.widgets[widget.widgets.length - 1]);
        const result = await NotebookActions.runAndAdvance(
          widget,
          ipySessionContext
        );
        expect(result).toBe(false);
        expect(cell.execution_count).toBeNull();
      });

      it('should render all markdown cells on an error', async () => {
        widget.activeCell!.model.sharedModel.setSource(ERROR_INPUT);
        const cell = widget.widgets[1] as MarkdownCell;
        cell.rendered = false;
        widget.select(cell);
        const result = await NotebookActions.runAndAdvance(
          widget,
          ipySessionContext
        );
        // Markdown rendering is asynchronous, but the cell
        // provides no way to hook into that. Sleep here
        // to make sure it finishes.
        await sleep(400);
        expect(result).toBe(false);
        expect(cell.rendered).toBe(true);
        expect(widget.activeCellIndex).toBe(2);
      });
    });

    describe('#runAndInsert()', () => {
      it('should run the selected cells', async () => {
        const next = widget.widgets[1] as MarkdownCell;
        widget.select(next);
        const cell = widget.activeCell as CodeCell;
        cell.model.outputs.clear();
        next.rendered = false;
        const result = await NotebookActions.runAndInsert(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(cell.model.outputs.length).toBeGreaterThan(0);
        expect(next.rendered).toBe(true);
      });

      it('should be a no-op if there is no model', async () => {
        widget.model = null;
        const result = await NotebookActions.runAndInsert(
          widget,
          sessionContext
        );
        expect(result).toBe(false);
      });

      it('should clear the existing selection', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        const result = await NotebookActions.runAndInsert(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(widget.isSelected(widget.widgets[0])).toBe(false);
      });

      it('should insert a new code cell in edit mode after the last selected cell', async () => {
        const next = widget.widgets[2];
        widget.select(next);
        next.model.sharedModel.setSource('a = 1');
        const count = widget.widgets.length;
        const result = await NotebookActions.runAndInsert(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(widget.activeCell).toBeInstanceOf(CodeCell);
        expect(widget.activeCell!.model.trusted).toBe(true);
        expect(widget.mode).toBe('edit');
        expect(widget.widgets.length).toBe(count + 1);
      });

      it('should allow an undo of the cell insert', async () => {
        const next = widget.widgets[2];
        widget.select(next);
        next.model.sharedModel.setSource('a = 1');
        const count = widget.widgets.length;
        const result = await NotebookActions.runAndInsert(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
      });

      it('should stop executing code cells on an error', async () => {
        widget.activeCell!.model.sharedModel.setSource(ERROR_INPUT);
        const cell = widget.model!.sharedModel.insertCell(
          widget.widgets.length,
          { cell_type: 'code' }
        ) as ISharedCodeCell;
        widget.select(widget.widgets[widget.widgets.length - 1]);
        const result = await NotebookActions.runAndInsert(
          widget,
          ipySessionContext
        );
        await sleep(400);
        expect(result).toBe(false);
        expect(cell.execution_count).toBeNull();
      });

      it('should render all markdown cells on an error', async () => {
        widget.activeCell!.model.sharedModel.setSource(ERROR_INPUT);
        const cell = widget.widgets[1] as MarkdownCell;
        cell.rendered = false;
        widget.select(cell);
        const result = await NotebookActions.runAndInsert(
          widget,
          ipySessionContext
        );
        // Markdown rendering is asynchronous, but the cell
        // provides no way to hook into that. Sleep here
        // to make sure it finishes.
        await sleep(500);
        expect(result).toBe(false);
        expect(cell.rendered).toBe(true);
        expect(widget.activeCellIndex).toBe(2);
      });
    });

    describe('#runCells()', () => {
      // The executor can be set only once per module.
      const executor: INotebookCellExecutor = { runCell };

      beforeAll(() => {
        setCellExecutor(executor);
      });

      beforeEach(() => {
        // Make sure all cells have valid code.
        widget.widgets[2].model.sharedModel.setSource('a = 1');
      });

      afterEach(() => {
        executor.runCells = undefined;
        executor.runCell = runCell;
      });

      it('should submit the selection in one call to a batch executor', async () => {
        const batch = jest.fn().mockResolvedValue(true);
        const individual = jest.fn().mockResolvedValue(true);
        executor.runCell = individual;
        executor.runCells = batch;
        const cells = widget.widgets.slice(1, 4);
        await expect(
          NotebookActions.runCells(widget, cells, sessionContext)
        ).resolves.toBe(true);
        expect(batch).toHaveBeenCalledTimes(1);
        expect(batch).toHaveBeenCalledWith(
          cells.map(cell => expect.objectContaining({ cell }))
        );
        expect(individual).not.toHaveBeenCalled();
      });

      it('should return false when the batch executor returns false', async () => {
        executor.runCells = jest.fn().mockResolvedValue(false);
        await expect(
          NotebookActions.runCells(widget, [widget.widgets[0]], sessionContext)
        ).resolves.toBe(false);
      });

      it('should propagate a batch executor rejection', async () => {
        const error = new Error('Batch failed');
        executor.runCells = jest.fn().mockRejectedValue(error);
        await expect(
          NotebookActions.runCells(widget, [widget.widgets[0]], sessionContext)
        ).rejects.toBe(error);
      });

      it('should skip code cells while the kernel initializes', async () => {
        widget.notebookConfig.enableKernelInitNotification = true;
        jest
          .spyOn(sessionContext, 'kernelDisplayStatus', 'get')
          .mockReturnValue('initializing');
        const notify = jest.spyOn(Notification, 'emit').mockReturnValue('');
        const batch = jest.fn().mockResolvedValue(true);
        executor.runCells = batch;
        await expect(
          NotebookActions.runCells(
            widget,
            [widget.widgets[0], widget.widgets[1], widget.widgets[3]],
            sessionContext
          )
        ).resolves.toBe(false);
        expect(batch).toHaveBeenCalledWith([
          expect.objectContaining({ cell: widget.widgets[1] })
        ]);
        expect(notify).toHaveBeenCalledTimes(1);
      });

      it('should reject when a batch executor throws', async () => {
        executor.runCells = () => {
          throw new Error('Batch failed');
        };
        let result: Promise<boolean> | undefined;
        expect(() => {
          result = NotebookActions.runCells(
            widget,
            [widget.widgets[2]],
            sessionContext
          );
        }).not.toThrow();
        await expect(result).rejects.toThrow('Batch failed');
      });

      it('should change to command mode', async () => {
        widget.mode = 'edit';
        const result = await NotebookActions.runCells(
          widget,
          [widget.widgets[2]],
          sessionContext
        );
        expect(result).toBe(true);
        expect(widget.mode).toBe('command');
      });

      it('should preserve the existing selection', async () => {
        const next = widget.widgets[2];
        widget.select(next);
        const result = await NotebookActions.runCells(
          widget,
          [widget.widgets[1]],
          sessionContext
        );
        expect(result).toBe(true);
        expect(widget.isSelected(widget.widgets[2])).toBe(true);
      });

      it('should run the selected cells', async () => {
        let emitted = 0;
        let notebook: Notebook | null = null;
        let lastCell: Cell | null = null;
        NotebookActions.selectionExecuted.connect(async (_, args) => {
          notebook = args.notebook;
          lastCell = args.lastCell;
          emitted += 1;
        });
        const result = await NotebookActions.runCells(
          widget,
          [widget.widgets[1], widget.widgets[2]],
          sessionContext
        );
        expect(result).toBe(true);
        expect(emitted).toBe(1);
        expect(notebook).toBeInstanceOf(Notebook);
        expect(lastCell).toBeInstanceOf(Cell);
      });
    });

    describe('#runAll()', () => {
      beforeEach(() => {
        // Make sure all cells have valid code.
        widget.widgets[2].model.sharedModel.setSource('a = 1');
      });

      it('should preserve success when a cell is added during execution', async () => {
        const result = NotebookActions.runAll(widget, sessionContext);
        widget.model!.sharedModel.insertCell(widget.widgets.length, {
          cell_type: 'code'
        });
        await expect(result).resolves.toBe(true);
      });

      it('should run all of the cells in the notebook', async () => {
        const next = widget.widgets[1] as MarkdownCell;
        const cell = widget.activeCell as CodeCell;
        cell.model.outputs.clear();
        next.rendered = false;
        const result = await NotebookActions.runAll(widget, sessionContext);
        expect(result).toBe(true);
        expect(cell.model.outputs.length).toBeGreaterThan(0);
        expect(next.rendered).toBe(true);
      });

      it('should be a no-op if there is no model', async () => {
        widget.model = null;
        const result = await NotebookActions.runAll(widget, sessionContext);
        expect(result).toBe(false);
      });

      it('should change to command mode', async () => {
        widget.mode = 'edit';
        const result = await NotebookActions.runAll(widget, sessionContext);
        expect(result).toBe(true);
        expect(widget.mode).toBe('command');
      });

      it('should clear the existing selection', async () => {
        const next = widget.widgets[2];
        widget.select(next);
        const result = await NotebookActions.runAll(widget, sessionContext);
        expect(result).toBe(true);
        expect(widget.isSelected(widget.widgets[2])).toBe(false);
      });

      it('should activate the last cell', async () => {
        await NotebookActions.runAll(widget, sessionContext);
        expect(widget.activeCellIndex).toBe(widget.widgets.length - 1);
      });

      it('should stop executing code cells on an error', async () => {
        widget.activeCell!.model.sharedModel.setSource(ERROR_INPUT);
        const cell = widget.model!.sharedModel.insertCell(
          widget.widgets.length,
          { cell_type: 'code' }
        ) as ISharedCodeCell;
        widget.select(widget.widgets[widget.widgets.length - 1]);
        const result = await NotebookActions.runAll(widget, ipySessionContext);
        expect(result).toBe(false);
        expect(cell.execution_count).toBeNull();
        expect(widget.activeCellIndex).toBe(widget.widgets.length - 1);
      });

      it('should render all markdown cells on an error', async () => {
        widget.activeCell!.model.sharedModel.setSource(ERROR_INPUT);
        const cell = widget.widgets[1] as MarkdownCell;
        cell.rendered = false;
        const result = await NotebookActions.runAll(widget, ipySessionContext);
        // Markdown rendering is asynchronous, but the cell
        // provides no way to hook into that. Sleep here
        // to make sure it finishes.
        await sleep(400);
        expect(result).toBe(false);
        expect(cell.rendered).toBe(true);
      });
    });

    describe('#runAllBelow()', () => {
      it('should run all selected cell and all below', async () => {
        const next = widget.widgets[1] as MarkdownCell;
        const cell = widget.activeCell as CodeCell;
        cell.model.outputs.clear();
        next.rendered = false;
        const result = await NotebookActions.runAllBelow(
          widget,
          sessionContext
        );
        expect(result).toBe(true);
        expect(cell.model.outputs.length).toBeGreaterThan(0);
        expect(next.rendered).toBe(true);
      });

      it('should activate the last cell', async () => {
        await NotebookActions.runAllBelow(widget, sessionContext);
        expect(widget.activeCellIndex).toBe(widget.widgets.length - 1);
      });
    });

    describe('#replaceSelection()', () => {
      it.each(['<- ', '%>% '])(
        'should replace the selection with %s in an editable cell',
        text => {
          const cell = widget.activeCell!;
          cell.model.sharedModel.setSource('x');
          cell.editor!.setSelection({
            start: { line: 0, column: 0 },
            end: { line: 0, column: 1 }
          });

          NotebookActions.replaceSelection(widget, text);

          expect(cell.model.sharedModel.getSource()).toBe(text);
        }
      );

      it.each(['<- ', '%>% '])(
        'should not insert %s into a read-only cell',
        text => {
          const cell = widget.activeCell!;
          cell.model.sharedModel.setSource('x');
          cell.model.setMetadata('editable', false);
          expect(cell.readOnly).toBe(true);

          NotebookActions.replaceSelection(widget, text);

          expect(cell.model.sharedModel.getSource()).toBe('x');
        }
      );

      it('should respect a read-only view without editable metadata', () => {
        const cell = widget.activeCell!;
        cell.model.sharedModel.setSource('x');
        cell.syncEditable = false;
        cell.readOnly = true;
        expect(cell.model.getMetadata('editable')).toBeUndefined();

        NotebookActions.replaceSelection(widget, '<- ');

        expect(cell.model.sharedModel.getSource()).toBe('x');
      });
    });

    describe('#selectAbove()', () => {
      it('should select the cell above the active cell', () => {
        widget.activeCellIndex = 1;
        NotebookActions.selectAbove(widget);
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should prefer scrolling to the start when moving up into a cell taller than the viewport', () => {
        widget.activeCellIndex = 2;
        mockViewportHeight(200);
        mockCellHeight(widget.widgets[1], 400);
        const scrollSpy = mockScrollToItem();

        NotebookActions.selectAbove(widget);

        expect(scrollSpy).toHaveBeenCalledWith(1, 'auto', 0, 'start');
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.selectAbove(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should not wrap around to the bottom', () => {
        NotebookActions.selectAbove(widget);
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should preserve the mode', () => {
        widget.activeCellIndex = 2;
        NotebookActions.selectAbove(widget);
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.selectAbove(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should skip collapsed cells in edit mode', () => {
        widget.activeCellIndex = 3;
        widget.mode = 'edit';
        widget.widgets[1].inputHidden = true;
        widget.widgets[2].inputHidden = true;
        widget.widgets[3].inputHidden = false;
        NotebookActions.selectAbove(widget);
        expect(widget.activeCellIndex).toBe(0);
      });
    });

    describe('#selectBelow()', () => {
      it('should select the cell below the active cell', () => {
        NotebookActions.selectBelow(widget);
        expect(widget.activeCellIndex).toBe(1);
      });

      it('should keep the auto alignment heuristic when moving down into a cell smaller than the viewport', () => {
        mockViewportHeight(400);
        mockCellHeight(widget.widgets[1], 200);
        const scrollSpy = mockScrollToItem();

        NotebookActions.selectBelow(widget);

        expect(scrollSpy).toHaveBeenCalledWith(1, 'auto', 0, undefined);
      });

      it('should prefer scrolling to the start when moving down into a cell taller than the viewport', () => {
        mockViewportHeight(200);
        mockCellHeight(widget.widgets[1], 400);
        const scrollSpy = mockScrollToItem();

        NotebookActions.selectBelow(widget);

        expect(scrollSpy).toHaveBeenCalledWith(1, 'auto', 0, 'start');
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.selectBelow(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should not wrap around to the top', () => {
        widget.activeCellIndex = widget.widgets.length - 1;
        NotebookActions.selectBelow(widget);
        expect(widget.activeCellIndex).not.toBe(0);
      });

      it('should preserve the mode', () => {
        widget.activeCellIndex = 2;
        NotebookActions.selectBelow(widget);
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.selectBelow(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should not change if in edit mode and no non-collapsed cells below', () => {
        widget.activeCellIndex = widget.widgets.length - 2;
        widget.mode = 'edit';
        widget.widgets[widget.widgets.length - 1].inputHidden = true;
        NotebookActions.selectBelow(widget);
        expect(widget.activeCellIndex).toBe(widget.widgets.length - 2);
      });
    });

    describe('#extendSelectionAbove()', () => {
      it('should extend the selection to the cell above', () => {
        widget.activeCellIndex = 1;
        NotebookActions.extendSelectionAbove(widget);
        expect(widget.isSelected(widget.widgets[0])).toBe(true);
      });

      it('should extend the selection to the topmost cell', () => {
        widget.activeCellIndex = 1;
        NotebookActions.extendSelectionAbove(widget, true);
        for (let i = widget.activeCellIndex; i >= 0; i--) {
          expect(widget.isSelected(widget.widgets[i])).toBe(true);
        }
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.extendSelectionAbove(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should change to command mode if there is a selection', () => {
        widget.mode = 'edit';
        widget.activeCellIndex = 1;
        NotebookActions.extendSelectionAbove(widget);
        expect(widget.mode).toBe('command');
      });

      it('should not wrap around to the bottom', () => {
        widget.mode = 'edit';
        NotebookActions.extendSelectionAbove(widget);
        expect(widget.activeCellIndex).toBe(0);
        const last = widget.widgets[widget.widgets.length - 1];
        expect(widget.isSelected(last)).toBe(false);
        expect(widget.mode).toBe('edit');
      });

      it('should deselect the current cell if the cell above is selected', () => {
        NotebookActions.extendSelectionBelow(widget);
        NotebookActions.extendSelectionBelow(widget);
        const cell = widget.activeCell!;
        NotebookActions.extendSelectionAbove(widget);
        expect(widget.isSelected(cell)).toBe(false);
      });

      it('should select only the first cell if we move from the second to first', () => {
        NotebookActions.extendSelectionBelow(widget);
        const cell = widget.activeCell!;
        NotebookActions.extendSelectionAbove(widget);
        expect(widget.isSelected(cell)).toBe(false);
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should activate the cell', () => {
        widget.activeCellIndex = 1;
        NotebookActions.extendSelectionAbove(widget);
        expect(widget.activeCellIndex).toBe(0);
      });
    });

    describe('#extendSelectionBelow()', () => {
      it('should extend the selection to the cell below', () => {
        NotebookActions.extendSelectionBelow(widget);
        expect(widget.isSelected(widget.widgets[0])).toBe(true);
        expect(widget.isSelected(widget.widgets[1])).toBe(true);
      });

      it('should extend the selection the bottom-most cell', () => {
        NotebookActions.extendSelectionBelow(widget, true);
        for (let i = widget.activeCellIndex; i < widget.widgets.length; i++) {
          expect(widget.isSelected(widget.widgets[i])).toBe(true);
        }
      });
      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.extendSelectionBelow(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should change to command mode if there is a selection', () => {
        widget.mode = 'edit';
        NotebookActions.extendSelectionBelow(widget);
        expect(widget.mode).toBe('command');
      });

      it('should not wrap around to the top', () => {
        const last = widget.widgets.length - 1;
        widget.activeCellIndex = last;
        widget.mode = 'edit';
        NotebookActions.extendSelectionBelow(widget);
        expect(widget.activeCellIndex).toBe(last);
        expect(widget.isSelected(widget.widgets[0])).toBe(false);
        expect(widget.mode).toBe('edit');
      });

      it('should deselect the current cell if the cell below is selected', () => {
        const last = widget.widgets.length - 1;
        widget.activeCellIndex = last;
        NotebookActions.extendSelectionAbove(widget);
        NotebookActions.extendSelectionAbove(widget);
        const current = widget.activeCell!;
        NotebookActions.extendSelectionBelow(widget);
        expect(widget.isSelected(current)).toBe(false);
      });

      it('should select only the last cell if we move from the second last to last', () => {
        const last = widget.widgets.length - 1;
        widget.activeCellIndex = last;
        NotebookActions.extendSelectionAbove(widget);
        const current = widget.activeCell!;
        NotebookActions.extendSelectionBelow(widget);
        expect(widget.isSelected(current)).toBe(false);
        expect(widget.activeCellIndex).toBe(last);
      });

      it('should activate the cell', () => {
        NotebookActions.extendSelectionBelow(widget);
        expect(widget.activeCellIndex).toBe(1);
      });
    });

    describe('#moveUp()', () => {
      it('should move the selected cells up', () => {
        widget.activeCellIndex = 2;
        NotebookActions.extendSelectionAbove(widget);
        NotebookActions.moveUp(widget);
        expect(widget.isSelected(widget.widgets[0])).toBe(true);
        expect(widget.isSelected(widget.widgets[1])).toBe(true);
        expect(widget.isSelected(widget.widgets[2])).toBe(false);
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should move the last cell up', () => {
        const lastIndex = widget.model!.cells.length - 1;
        widget.activeCellIndex = lastIndex;
        NotebookActions.moveUp(widget);
        expect(widget.activeCellIndex).toBe(lastIndex - 1);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.moveUp(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should not wrap around to the bottom', () => {
        expect(widget.activeCellIndex).toBe(0);
        NotebookActions.moveUp(widget);
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should be undo-able', () => {
        widget.activeCellIndex++;
        const source = widget.activeCell!.model.sharedModel.getSource();
        NotebookActions.moveUp(widget);
        expect(widget.model!.cells.get(0).sharedModel.getSource()).toBe(source);
        NotebookActions.undo(widget);
        expect(widget.model!.cells.get(1).sharedModel.getSource()).toBe(source);
      });
    });

    describe('#moveDown()', () => {
      it('should move the selected cells down', () => {
        NotebookActions.extendSelectionBelow(widget);
        NotebookActions.moveDown(widget);
        expect(widget.isSelected(widget.widgets[0])).toBe(false);
        expect(widget.isSelected(widget.widgets[1])).toBe(true);
        expect(widget.isSelected(widget.widgets[2])).toBe(true);
        expect(widget.activeCellIndex).toBe(2);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.moveUp(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should not wrap around to the top', () => {
        widget.activeCellIndex = widget.widgets.length - 1;
        NotebookActions.moveDown(widget);
        expect(widget.activeCellIndex).toBe(widget.widgets.length - 1);
      });

      it('should be undo-able', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        NotebookActions.moveDown(widget);
        expect(widget.model!.cells.get(1).sharedModel.getSource()).toBe(source);
        NotebookActions.undo(widget);
        expect(widget.model!.cells.get(0).sharedModel.getSource()).toBe(source);
      });

      it('should preserve execution state and output for a running cell', async () => {
        const finalOutput = '0\n1\n2\n3\n4\n';
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        const cellId = cell.model.id;
        cell.model.sharedModel.setSource(
          'import time\nfor i in range(5):\n    print(i)\n    time.sleep(1)'
        );

        const executionStarted = waitForExecutionState(cell, 'running');
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionStarted;

        // Wait for at least one output to arrive before moving.
        await signalToPromise(cell.outputArea.model.changed);

        // Wait for one more print to go to buffer - reproduces an issue where
        // content streamed while the cell was being moved would be lost.
        await sleep(1500);

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        expect(cellAfterMove.model.id).toBe(cellId);

        // Cell should still be running with partial output.
        const output = cellAfterMove.outputArea.model.get(0);
        expect(finalOutput.startsWith(output.data[STDOUT_TYPE] as string)).toBe(
          true
        );
        expect(output.data[STDOUT_TYPE]).not.toBe(finalOutput);
        expect(cellAfterMove.model.executionState).toBe('running');
        expect(cellAfterMove.model.executionCount).toBe(null);

        // Wait for execution to complete.
        const inIdleState = waitForExecutionState(cellAfterMove, 'idle');
        await Promise.all([inIdleState, executionCompleted]);
        expect(output.data[STDOUT_TYPE]).toBe(finalOutput);
        expect(cellAfterMove.model.executionState).toBe('idle');
        expect(cellAfterMove.model.executionCount).not.toBe(null);
      }, 20000);

      it('should keep the prompt of a moved cell whose outputs were cleared', async () => {
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('1 + 1');
        await NotebookActions.run(widget, ipySessionContext);
        expect(cell.model.executionCount).not.toBe(null);

        NotebookActions.clearOutputs(widget);
        expect(cell.model.executionCount).toBe(null);
        NotebookActions.moveDown(widget);
        // The reply of the request that ended before the move is in hand.
        await sleep(10);

        const cellAfterMove = widget.widgets[1] as CodeCell;
        expect(cellAfterMove.model.executionCount).toBe(null);
        expect(cellAfterMove.model.executionState).toBe('idle');
      }, 20000);

      it('should keep the prompt of a moved cell after all outputs were cleared', async () => {
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('1 + 1');
        await NotebookActions.run(widget, ipySessionContext);

        NotebookActions.clearAllOutputs(widget);
        widget.activeCellIndex = 0;
        NotebookActions.moveDown(widget);
        await sleep(10);

        const cellAfterMove = widget.widgets[1] as CodeCell;
        expect(cellAfterMove.model.executionCount).toBe(null);
      }, 20000);

      it('should show the count of a cell moved while it runs after its outputs were cleared', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const { future, resolve } = createPendingFuture();
        cell.outputArea.future = future;
        cell.model.executionState = 'running';

        NotebookActions.clearOutputs(widget);
        NotebookActions.moveDown(widget);
        resolve(5);
        await sleep(10);

        const cellAfterMove = widget.widgets[1] as CodeCell;
        expect(cellAfterMove.model.executionCount).toBe(5);
      });

      it('should not lose outputs received after first move when moving a second time', async () => {
        const finalOutput = '0\n1\n2\n3\n4\n';
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        const cellId = cell.model.id;
        cell.model.sharedModel.setSource(
          'import time\nfor i in range(5):\n    print(i)\n    time.sleep(1)'
        );

        const executionStarted = waitForExecutionState(cell, 'running');
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionStarted;

        // Wait for first output before first move.
        await signalToPromise(cell.outputArea.model.changed);

        NotebookActions.moveDown(widget);
        const cellAfterFirstMove = widget.widgets[1] as CodeCell;

        // Wait for another output to arrive while at the moved position.
        // (Poll rather than wait on `model.changed`, which does not fire for
        // in-place stream growth of a reconstructed cell's initial outputs.)
        const outputAfterFirstMove = await waitForStreamOutput(
          cellAfterFirstMove,
          '0\n1\n'.length
        );
        // Verify at least one extra print arrived after the first move.
        expect(outputAfterFirstMove.length).toBeGreaterThan('0\n'.length);

        // Move a second time.
        NotebookActions.moveDown(widget);
        const cellAfterSecondMove = widget.widgets[2] as CodeCell;
        expect(cellAfterSecondMove.model.id).toBe(cellId);

        // Outputs received after the first move must survive the second move.
        const output = cellAfterSecondMove.outputArea.model.get(0);
        expect(output.data[STDOUT_TYPE]).toBe(outputAfterFirstMove);

        // Wait for execution to complete.
        const inIdleState = waitForExecutionState(cellAfterSecondMove, 'idle');
        await Promise.all([inIdleState, executionCompleted]);
        expect(output.data[STDOUT_TYPE]).toBe(finalOutput);
        expect(cellAfterSecondMove.model.executionState).toBe('idle');
        expect(cellAfterSecondMove.model.executionCount).not.toBe(null);
      }, 20000);

      it('should not touch the undo stack when the move is a no-op', async () => {
        // Create a previous, unrelated undo item (a real move of a cell that
        // is not running).
        widget.activeCellIndex = 0;
        NotebookActions.moveDown(widget);

        const undoManager = (widget.model!.sharedModel as YNotebook)
          .undoManager;
        undoManager.stopCapturing();

        // Run the bottom cell so it has an in-flight execution future, which
        // would otherwise be captured and written onto the undo stack.
        const lastIndex = widget.widgets.length - 1;
        const cell = widget.widgets[lastIndex] as CodeCell;
        widget.activeCellIndex = lastIndex;
        cell.model.sharedModel.setSource('import time\ntime.sleep(2)');

        const executionStarted = waitForExecutionState(cell, 'running');
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionStarted;

        const topItem = undoManager.undoStack[undoManager.undoStack.length - 1];
        const stackLengthBefore = undoManager.undoStack.length;
        const metaSizeBefore = topItem.meta.size;

        // Moving the bottom cell "down" is a no-op: `Notebook.moveCell` returns
        // early because the bounded target equals the source index. The wrapper
        // must mirror that and avoid attaching execution metadata to the
        // unrelated previous undo item.
        widget.activeCellIndex = lastIndex;
        NotebookActions.moveDown(widget);

        expect(undoManager.undoStack.length).toBe(stackLengthBefore);
        expect(undoManager.undoStack[undoManager.undoStack.length - 1]).toBe(
          topItem
        );
        expect(topItem.meta.size).toBe(metaSizeBefore);

        // The running cell keeps its future and finishes normally.
        const inIdleState = waitForExecutionState(cell, 'idle');
        await Promise.all([inIdleState, executionCompleted]);
        expect(cell.model.executionState).toBe('idle');
        expect(cell.model.executionCount).not.toBe(null);
      }, 20000);

      it('should record the timing of a run on a cell moved while it runs', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('import time\ntime.sleep(1)');

        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(cell, 'iopub.execute_input');

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        const inIdleState = waitForExecutionState(cellAfterMove, 'idle');
        await Promise.all([inIdleState, executionCompleted]);

        expect(Object.keys(getTiming(cellAfterMove)).sort()).toEqual(
          EXECUTION_TIMING_KEYS
        );
      }, 20000);

      it('should record the timing of a run that starts after its cell moved', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const first = widget.widgets[3] as CodeCell;
        const queued = widget.widgets[4] as CodeCell;
        first.model.sharedModel.setSource('import time\ntime.sleep(1)');
        queued.model.sharedModel.setSource('1 + 1');
        widget.activeCellIndex = 3;
        widget.select(queued);

        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(first, 'iopub.execute_input');
        expect(getTiming(queued)['iopub.execute_input']).toBeUndefined();

        widget.deselectAll();
        widget.activeCellIndex = 4;
        NotebookActions.moveDown(widget);
        const queuedAfterMove = widget.widgets[5] as CodeCell;
        const inIdleState = waitForExecutionState(queuedAfterMove, 'idle');
        await Promise.all([inIdleState, executionCompleted]);

        expect(Object.keys(getTiming(queuedAfterMove)).sort()).toEqual(
          EXECUTION_TIMING_KEYS
        );
      }, 20000);

      it('should keep a moved cell running when it is run again during its execution', async () => {
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('import time\ntime.sleep(1)');

        const executionStarted = waitForExecutionState(cell, 'running');
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionStarted;

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        widget.deselectAll();
        widget.activeCellIndex = 1;
        const secondExecutionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionCompleted;
        await sleep(10);
        const stateDuringSecondExecution = cellAfterMove.model.executionState;
        await secondExecutionCompleted;

        expect(stateDuringSecondExecution).toBe('running');
      }, 20000);

      it('should not record a failure when a moved cell is run again during its execution', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('import time\ntime.sleep(1)');

        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(cell, 'iopub.execute_input');

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        widget.deselectAll();
        widget.activeCellIndex = 1;
        const secondExecutionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await Promise.all([executionCompleted, secondExecutionCompleted]);

        expect(getTiming(cellAfterMove)['execution_failed']).toBeUndefined();
      }, 20000);

      it('should not restore the timing of a cleared cell when it moves', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('1 + 1');
        await NotebookActions.run(widget, ipySessionContext);
        NotebookActions.clearOutputs(widget);

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        await sleep(10);

        expect(getTiming(cellAfterMove)).toEqual({});
      }, 20000);

      it('should keep the failure time of an execution stopped by a restart when the cell moves', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('import time\ntime.sleep(30)');

        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(cell, 'iopub.execute_input');
        await ipySessionContext.session!.kernel!.restart();
        await executionCompleted;
        const failureTime = getTiming(cell)['execution_failed'];
        expect(failureTime).toBeDefined();
        await sleep(10);

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        await sleep(10);

        expect(getTiming(cellAfterMove)['execution_failed']).toBe(failureTime);
      }, 20000);
    });

    describe('#copy()', () => {
      it('should copy the selected cells to a utils.clipboard', () => {
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.copy(widget);
        expect(utils.clipboard.hasData(JUPYTER_CELL_MIME)).toBe(true);
        const data = utils.clipboard.getData(JUPYTER_CELL_MIME);
        expect(data.length).toBe(2);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.copy(widget);
        expect(utils.clipboard.hasData(JUPYTER_CELL_MIME)).toBe(false);
      });

      it('should change to command mode', () => {
        widget.mode = 'edit';
        NotebookActions.copy(widget);
        expect(widget.mode).toBe('command');
      });

      it('should delete metadata.deletable', () => {
        const next = widget.widgets[1];
        widget.select(next);
        next.model.setMetadata('deletable', false);
        NotebookActions.copy(widget);
        const data = utils.clipboard.getData(JUPYTER_CELL_MIME) as JSONArray;
        data.map(cell => {
          expect(
            ((cell as JSONObject).metadata as JSONObject).deletable
          ).toBeUndefined();
        });
      });

      it('should preserve all cell metadata', () => {
        const next = widget.widgets[1];
        widget.select(next);
        // Set deletable to false for every cell that will be copied.
        widget.widgets
          .filter(cell => widget.isSelectedOrActive(cell))
          .forEach(cell => cell.model.setMetadata('deletable', false));
        NotebookActions.copy(widget, { preserveMetadata: true });
        const data = utils.clipboard.getData(JUPYTER_CELL_MIME) as JSONArray;
        data.map(cell => {
          expect((cell as JSONObject).metadata).toHaveProperty(
            'deletable',
            false
          );
        });
      });
    });

    describe('#copyToSystemClipboard()', () => {
      it('should copy the selected cells to a utils.systemClipboard', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        await NotebookActions.copyToSystemClipboard(widget);
        expect(await utils.systemClipboard.hasData(JUPYTER_CELL_MIME)).toBe(
          true
        );
        const data = (await utils.systemClipboard.getData(
          JUPYTER_CELL_MIME
        )) as JSONArray;
        expect(data.length).toBe(2);
      });

      it('should be a no-op if there is no model', async () => {
        widget.model = null;
        utils.systemClipboard.clear();
        await NotebookActions.copyToSystemClipboard(widget);
        expect(await utils.systemClipboard.hasData(JUPYTER_CELL_MIME)).toBe(
          false
        );
      });

      it('should change to command mode', async () => {
        widget.mode = 'edit';
        await NotebookActions.copyToSystemClipboard(widget);
        expect(widget.mode).toBe('command');
      });

      it('should delete metadata.deletable', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        next.model.setMetadata('deletable', false);
        await NotebookActions.copyToSystemClipboard(widget, {
          preserveMetadata: false
        });
        const data = (await utils.systemClipboard.getData(
          JUPYTER_CELL_MIME
        )) as JSONArray;
        data.map(cell => {
          expect(
            ((cell as JSONObject).metadata as JSONObject).deletable
          ).toBeUndefined();
        });
      });

      it('should preserve all cell metadata', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        // Set deletable to false for every cell that will be copied.
        widget.widgets
          .filter(cell => widget.isSelectedOrActive(cell))
          .forEach(cell => cell.model.setMetadata('deletable', false));
        await NotebookActions.copyToSystemClipboard(widget, {
          preserveMetadata: true
        });
        const data = (await utils.systemClipboard.getData(
          JUPYTER_CELL_MIME
        )) as JSONArray;
        data.map(cell => {
          expect((cell as JSONObject).metadata).toHaveProperty(
            'deletable',
            false
          );
        });
      });
    });

    describe('#cut()', () => {
      it('should cut the selected cells to a utils.clipboard', () => {
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.widgets.length;
        NotebookActions.cut(widget);
        expect(widget.widgets.length).toBe(count - 2);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.cut(widget);
        expect(utils.clipboard.hasData(JUPYTER_CELL_MIME)).toBe(false);
      });

      it('should change to command mode', () => {
        widget.mode = 'edit';
        NotebookActions.cut(widget);
        expect(widget.mode).toBe('command');
      });

      it('should be undo-able', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        NotebookActions.cut(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets[0].model.sharedModel.getSource()).toBe(source);
      });

      it('should add a new code cell if all cells were cut', async () => {
        for (let i = 0; i < widget.widgets.length; i++) {
          widget.select(widget.widgets[i]);
        }
        NotebookActions.cut(widget);
        await sleep();
        expect(widget.widgets.length).toBe(1);
        expect(widget.activeCell).toBeInstanceOf(CodeCell);
      });

      it('should delete metadata.deletable', () => {
        const next = widget.widgets[1];
        widget.select(next);
        next.model.setMetadata('deletable', false);
        NotebookActions.cut(widget, { preserveMetadata: false });
        const data = utils.clipboard.getData(JUPYTER_CELL_MIME) as JSONArray;
        data.map(cell => {
          expect(
            ((cell as JSONObject).metadata as JSONObject).deletable
          ).toBeUndefined();
        });
      });

      it('should preserve all cell metadata', () => {
        const next = widget.widgets[1];
        widget.select(next);
        // Set deletable to false for every cell that will be cut.
        widget.widgets
          .filter(cell => widget.isSelectedOrActive(cell))
          .forEach(cell => cell.model.setMetadata('deletable', false));
        NotebookActions.cut(widget, { preserveMetadata: true });
        const data = utils.clipboard.getData(JUPYTER_CELL_MIME) as JSONArray;
        data.map(cell => {
          expect((cell as JSONObject).metadata).toHaveProperty(
            'deletable',
            false
          );
        });
      });
    });

    describe('#cutToSystemClipboard()', () => {
      it('should cut the selected cells to a utils.systemClipboard', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.widgets.length;
        await NotebookActions.cutToSystemClipboard(widget);
        expect(widget.widgets.length).toBe(count - 2);
      });

      it('should be a no-op if there is no model', async () => {
        widget.model = null;
        utils.systemClipboard.clear();
        await NotebookActions.cutToSystemClipboard(widget);
        expect(await utils.systemClipboard.hasData(JUPYTER_CELL_MIME)).toBe(
          false
        );
      });

      it('should change to command mode', async () => {
        widget.mode = 'edit';
        await NotebookActions.cutToSystemClipboard(widget);
        expect(widget.mode).toBe('command');
      });

      it('should be undo-able', async () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        await NotebookActions.cutToSystemClipboard(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets[0].model.sharedModel.getSource()).toBe(source);
      });

      it('should add a new code cell if all cells were cut', async () => {
        for (let i = 0; i < widget.widgets.length; i++) {
          widget.select(widget.widgets[i]);
        }
        await NotebookActions.cutToSystemClipboard(widget);
        await sleep();
        expect(widget.widgets.length).toBe(1);
        expect(widget.activeCell).toBeInstanceOf(CodeCell);
      });

      it('should delete metadata.deletable', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        next.model.setMetadata('deletable', false);
        await NotebookActions.cutToSystemClipboard(widget, {
          preserveMetadata: false
        });
        const data = (await utils.systemClipboard.getData(
          JUPYTER_CELL_MIME
        )) as JSONArray;
        data.map(cell => {
          expect(
            ((cell as JSONObject).metadata as JSONObject).deletable
          ).toBeUndefined();
        });
      });

      it('should preserve all cell metadata', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        // Set deletable to false for every cell that will be cut.
        widget.widgets
          .filter(cell => widget.isSelectedOrActive(cell))
          .forEach(cell => cell.model.setMetadata('deletable', false));
        await NotebookActions.cutToSystemClipboard(widget, {
          preserveMetadata: true
        });
        const data = (await utils.systemClipboard.getData(
          JUPYTER_CELL_MIME
        )) as JSONArray;
        data.map(cell => {
          expect((cell as JSONObject).metadata).toHaveProperty(
            'deletable',
            false
          );
        });
      });
    });

    describe('#duplicate()', () => {
      it('should delete metadata.deletable', () => {
        widget.activeCellIndex = 0;
        widget.activeCell!.model.setMetadata('deletable', false);
        NotebookActions.duplicate(widget, 'below', { preserveMetadata: false });
        expect(
          widget.activeCell!.model.getMetadata('deletable')
        ).toBeUndefined();
      });

      it('should preserve all cell metadata', () => {
        widget.activeCellIndex = 0;
        widget.activeCell!.model.setMetadata('deletable', false);
        NotebookActions.duplicate(widget, 'below', { preserveMetadata: true });
        expect(widget.activeCell!.model.toJSON().metadata).toHaveProperty(
          'deletable',
          false
        );
      });

      it('should activate the last added cell when duplicating above', () => {
        widget.activeCellIndex = 1;
        NotebookActions.duplicate(widget, 'above');
        expect(widget.activeCellIndex).toBe(1);
      });

      it('should activate the last added cell when duplicating with mode replace', () => {
        widget.activeCellIndex = 1;
        widget.select(widget.widgets[2]);
        NotebookActions.duplicate(widget, 'replace');
        expect(widget.activeCellIndex).toBe(2);
      });

      it('should activate the copied heading when duplicating a collapsed heading', () => {
        const heading = widget.widgets[1] as MarkdownCell;
        heading.numberChildNodes = 2;
        heading.headingCollapsed = true;
        widget.widgets[2].setHidden(true);
        widget.widgets[3].setHidden(true);
        widget.activeCellIndex = 1;
        NotebookActions.duplicate(widget, 'below');
        // The heading and its 2 hidden children are inserted at index 4.
        expect(widget.activeCellIndex).toBe(4);
      });
    });

    describe('#paste()', () => {
      it('should paste cells from a utils.clipboard', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.widgets.length;
        NotebookActions.cut(widget);
        widget.activeCellIndex = 1;
        NotebookActions.paste(widget);
        expect(widget.widgets.length).toBe(count);
        expect(widget.widgets[2].model.sharedModel.getSource()).toBe(source);
        expect(widget.activeCellIndex).toBe(3);
      });

      it('should be a no-op if there is no model', () => {
        NotebookActions.copy(widget);
        widget.model = null;
        NotebookActions.paste(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should be a no-op if there is no cell data on the utils.clipboard', () => {
        const count = widget.widgets.length;
        NotebookActions.paste(widget);
        expect(widget.widgets.length).toBe(count);
      });

      it('should change to command mode', () => {
        widget.mode = 'edit';
        NotebookActions.cut(widget);
        NotebookActions.paste(widget);
        expect(widget.mode).toBe('command');
      });

      it('should be undo-able', () => {
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.widgets.length;
        NotebookActions.cut(widget);
        widget.activeCellIndex = 1;
        widget.model?.sharedModel.clearUndoHistory();
        NotebookActions.paste(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count - 2);
      });

      it('should paste code cells without outputs when stripOutputs is true', () => {
        const cell = widget.activeCell as CodeCell;
        cell.model.outputs.add({
          output_type: 'stream',
          name: 'stdout',
          text: ['some output']
        });
        expect(cell.model.outputs.length).toBeGreaterThan(0);
        NotebookActions.copy(widget);
        widget.activeCellIndex = 1;
        NotebookActions.paste(widget, 'below', { stripOutputs: true });
        const pastedCell = widget.widgets[2] as CodeCell;
        expect(pastedCell).toBeInstanceOf(CodeCell);
        expect(pastedCell.model.outputs.length).toBe(0);
        expect(pastedCell.model.executionCount).toBeNull();
        expect(pastedCell.model.sharedModel.getSource()).toBe(
          cell.model.sharedModel.getSource()
        );
      });

      it('should preserve trusted outputs pasted from the application clipboard', () => {
        utils.clipboard.setData(JUPYTER_CELL_MIME, [
          createScriptedHTMLCodeCell('display_data', true)
        ]);

        NotebookActions.paste(widget);

        const pastedCell = widget.widgets[1] as CodeCell;
        expect(pastedCell).toBeInstanceOf(CodeCell);
        expect(pastedCell.model.trusted).toBe(true);
        expect(pastedCell.model.outputs.get(0).trusted).toBe(true);
      });

      it('should emit a signal with cut action', async () => {
        let signals: Notebook.IPastedCells[] = [];
        widget.cellsPasted.connect(
          (_: Notebook, interaction: Notebook.IPastedCells) => {
            signals.push(interaction);
          }
        );
        await NotebookActions.cutToSystemClipboard(widget);
        widget.activeCellIndex = 1;
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(signals.length).toBe(1);
        expect(signals[0].previousInteraction).toBe('cut');
      });

      it('should emit a signal with copy action', async () => {
        let signals: Notebook.IPastedCells[] = [];
        widget.cellsPasted.connect(
          (_: Notebook, interaction: Notebook.IPastedCells) => {
            signals.push(interaction);
          }
        );
        await NotebookActions.copyToSystemClipboard(widget);
        widget.activeCellIndex = 1;
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(signals.length).toBe(1);
        expect(signals[0].previousInteraction).toBe('copy');
      });

      it('should emit a signal with the number of copied cells', async () => {
        let signals: Notebook.IPastedCells[] = [];
        widget.cellsPasted.connect(
          (_: Notebook, interaction: Notebook.IPastedCells) => {
            signals.push(interaction);
          }
        );
        const next = widget.widgets[1];
        widget.select(next);
        await NotebookActions.copyToSystemClipboard(widget);
        widget.activeCellIndex = 1;
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(signals.length).toBe(1);
        expect(signals[0].cellCount).toBe(2);
      });

      it('should emit a signal with action to null', async () => {
        let signals: Notebook.IPastedCells[] = [];
        widget.cellsPasted.connect(
          (_: Notebook, interaction: Notebook.IPastedCells) => {
            signals.push(interaction);
          }
        );

        // Create another notebook widget
        const widget2 = new Notebook({
          rendermime,
          contentFactory: utils.createNotebookFactory(),
          mimeTypeService: utils.mimeTypeService,
          notebookConfig: {
            ...StaticNotebook.defaultNotebookConfig,
            windowingMode: 'none'
          }
        });
        const model2 = new NotebookModel();
        model2.fromJSON(utils.DEFAULT_CONTENT);
        widget2.model = model2;
        model2.sharedModel.clearUndoHistory();

        widget2.activeCellIndex = 0;
        await NotebookActions.copyToSystemClipboard(widget2);
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(signals.length).toBe(1);
        expect(signals[0].cellCount).toBe(1);
        expect(signals[0].previousInteraction).toBeNull();
      });

      it('should activate the last added cell when pasting above', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        NotebookActions.copy(widget);
        widget.activeCellIndex = 1;
        NotebookActions.paste(widget, 'above');
        expect(widget.activeCellIndex).toBe(1);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
      });

      it('should activate the last added cell when pasting with mode replace', () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        NotebookActions.copy(widget);
        widget.activeCellIndex = 1;
        widget.select(widget.widgets[2]);
        NotebookActions.paste(widget, 'replace');
        expect(widget.activeCellIndex).toBe(1);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(source);
      });

      it('should activate the last added cell when pasting below a collapsed heading', () => {
        NotebookActions.copy(widget);
        const heading = widget.widgets[1] as MarkdownCell;
        heading.numberChildNodes = 2;
        heading.headingCollapsed = true;
        widget.activeCellIndex = 1;
        NotebookActions.paste(widget, 'below');
        expect(widget.activeCellIndex).toBe(4);
      });
    });

    describe('#pasteFromSystemClipboard()', () => {
      it('should paste cells from a utils.systemClipboard', async () => {
        const source = widget.activeCell!.model.sharedModel.getSource();
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.widgets.length;
        await NotebookActions.cutToSystemClipboard(widget);
        widget.activeCellIndex = 1;
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(widget.widgets.length).toBe(count);
        expect(widget.widgets[2].model.sharedModel.getSource()).toBe(source);
        expect(widget.activeCellIndex).toBe(3);
      });

      it('should be a no-op if there is no model', async () => {
        await NotebookActions.copyToSystemClipboard(widget);
        widget.model = null;
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should be a no-op if there is no cell data on the utils.systemClipboard', async () => {
        utils.systemClipboard.clear();
        const count = widget.widgets.length;
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(widget.widgets.length).toBe(count);
      });

      it('should change to command mode', async () => {
        widget.mode = 'edit';
        await NotebookActions.cutToSystemClipboard(widget);
        await NotebookActions.pasteFromSystemClipboard(widget);
        expect(widget.mode).toBe('command');
      });

      it('should be undo-able', async () => {
        const next = widget.widgets[1];
        widget.select(next);
        const count = widget.widgets.length;
        await NotebookActions.cutToSystemClipboard(widget);
        widget.activeCellIndex = 1;
        widget.model?.sharedModel.clearUndoHistory();
        await NotebookActions.pasteFromSystemClipboard(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count - 2);
      });

      it.each<ScriptedHTMLOutputType>(['display_data', 'execute_result'])(
        'should not trust %s outputs pasted from a system clipboard',
        async outputType => {
          window.__clipboardTrustPoc = 0;
          setExternalSystemClipboardData(JUPYTER_CELL_MIME, [
            createScriptedHTMLCodeCell(outputType, true)
          ]);

          await NotebookActions.pasteFromSystemClipboard(widget);
          await sleep();

          const pastedCell = widget.widgets[1] as CodeCell;
          expect(pastedCell).toBeInstanceOf(CodeCell);
          expect(pastedCell.model.trusted).toBe(false);
          expect(pastedCell.model.getMetadata('trusted')).toBe(false);
          expect(pastedCell.model.outputs.get(0).trusted).toBe(false);
          expect(
            pastedCell.node.querySelector('.jp-RenderedHTML script')
          ).toBeNull();
          expect(window.__clipboardTrustPoc).toBe(0);
        }
      );

      it('should preserve trusted outputs pasted from another local notebook', async () => {
        const widget2 = new Notebook({
          rendermime,
          contentFactory: utils.createNotebookFactory(),
          mimeTypeService: utils.mimeTypeService,
          notebookConfig: {
            ...StaticNotebook.defaultNotebookConfig,
            windowingMode: 'none'
          }
        });
        const model2 = new NotebookModel();
        model2.fromJSON({
          cells: [createScriptedHTMLCodeCell('display_data', true)],
          metadata: {},
          nbformat: 4,
          nbformat_minor: 1
        });
        widget2.model = model2;
        model2.sharedModel.clearUndoHistory();

        try {
          widget2.activeCellIndex = 0;
          await NotebookActions.copyToSystemClipboard(widget2);
          await NotebookActions.pasteFromSystemClipboard(widget);

          const pastedCell = widget.widgets[1] as CodeCell;
          expect(pastedCell).toBeInstanceOf(CodeCell);
          expect(pastedCell.model.trusted).toBe(true);
          expect(pastedCell.model.getMetadata('trusted')).toBe(true);
          expect(pastedCell.model.outputs.get(0).trusted).toBe(true);
        } finally {
          model2.dispose();
          widget2.dispose();
        }
      });

      it('should keep untrusted code cells pasted from a system clipboard untrusted', async () => {
        window.__clipboardTrustPoc = 0;
        setExternalSystemClipboardData(JUPYTER_CELL_MIME, [
          createScriptedHTMLCodeCell('display_data', false)
        ]);

        await NotebookActions.pasteFromSystemClipboard(widget);
        await sleep();

        const pastedCell = widget.widgets[1] as CodeCell;
        expect(pastedCell).toBeInstanceOf(CodeCell);
        expect(pastedCell.model.trusted).toBe(false);
        expect(pastedCell.model.getMetadata('trusted')).toBe(false);
        expect(pastedCell.model.outputs.get(0).trusted).toBe(false);
        expect(window.__clipboardTrustPoc).toBe(0);
      });

      it('should normalize trust metadata on every cell pasted from a system clipboard', async () => {
        window.__clipboardTrustPoc = 0;
        const markdownCell: ICell = {
          cell_type: 'markdown',
          metadata: { trusted: true },
          source: 'markdown'
        };
        const rawCell: ICell = {
          cell_type: 'raw',
          metadata: { trusted: true },
          source: 'raw'
        };
        setExternalSystemClipboardData(JUPYTER_CELL_MIME, [
          createScriptedHTMLCodeCell('display_data', true),
          markdownCell,
          rawCell
        ]);

        await NotebookActions.pasteFromSystemClipboard(widget);
        await sleep();

        const pastedCodeCell = widget.widgets[1] as CodeCell;
        const pastedMarkdownCell = widget.widgets[2] as MarkdownCell;
        const pastedRawCell = widget.widgets[3] as RawCell;
        expect(pastedCodeCell).toBeInstanceOf(CodeCell);
        expect(pastedCodeCell.model.trusted).toBe(false);
        expect(pastedCodeCell.model.getMetadata('trusted')).toBe(false);
        expect(pastedMarkdownCell).toBeInstanceOf(MarkdownCell);
        expect(pastedMarkdownCell.model.getMetadata('trusted')).toBeUndefined();
        expect(pastedRawCell).toBeInstanceOf(RawCell);
        expect(pastedRawCell.model.getMetadata('trusted')).toBeUndefined();
        expect(window.__clipboardTrustPoc).toBe(0);
      });

      it('should normalize missing trust metadata on code cells pasted from a system clipboard', async () => {
        const codeCell = createScriptedHTMLCodeCell(
          'display_data',
          true
        ) as Partial<ICodeCell>;
        delete codeCell.metadata;
        setExternalSystemClipboardData(JUPYTER_CELL_MIME, [
          codeCell as ICodeCell
        ]);

        await NotebookActions.pasteFromSystemClipboard(widget);

        const pastedCell = widget.widgets[1] as CodeCell;
        expect(pastedCell).toBeInstanceOf(CodeCell);
        expect(pastedCell.model.trusted).toBe(false);
        expect(pastedCell.model.getMetadata('trusted')).toBe(false);
      });

      it('should strip code outputs without preserving trust from a system clipboard', async () => {
        window.__clipboardTrustPoc = 0;
        setExternalSystemClipboardData(JUPYTER_CELL_MIME, [
          createScriptedHTMLCodeCell('execute_result', true)
        ]);

        await NotebookActions.pasteFromSystemClipboard(widget, 'below', {
          stripOutputs: true
        });

        const pastedCell = widget.widgets[1] as CodeCell;
        expect(pastedCell).toBeInstanceOf(CodeCell);
        expect(pastedCell.model.trusted).toBe(false);
        expect(pastedCell.model.getMetadata('trusted')).toBe(false);
        expect(pastedCell.model.outputs.length).toBe(0);
        expect(pastedCell.model.executionCount).toBeNull();
        expect(window.__clipboardTrustPoc).toBe(0);
      });

      it('should not trust cells pasted from a system clipboard in a trusted notebook', async () => {
        const promise = NotebookActions.trust(widget);
        await acceptDialog();
        await expect(promise).resolves.toEqual({ trusted: true });
        setExternalSystemClipboardData(JUPYTER_CELL_MIME, [
          { cell_type: 'markdown', metadata: {}, source: 'markdown' }
        ]);

        await NotebookActions.pasteFromSystemClipboard(widget);
        NotebookActions.moveDown(widget);

        const pastedCell = widget.activeCell!;
        expect(pastedCell).toBeInstanceOf(MarkdownCell);
        expect(pastedCell.model.sharedModel.getSource()).toBe('markdown');
        expect(pastedCell.model.trusted).toBe(false);
      });
    });

    describe('#undo()', () => {
      it('should keep a prompt cleared after a move when the move is undone', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const cellId = cell.model.id;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('1 + 1');
        await NotebookActions.run(widget, ipySessionContext);
        widget.deselectAll();
        widget.activeCellIndex = 0;

        NotebookActions.moveDown(widget);
        NotebookActions.clearOutputs(widget);
        expect(widget.widgets[1].model.id).toBe(cellId);
        expect((widget.widgets[1] as CodeCell).model.executionCount).toBe(null);
        NotebookActions.undo(widget);
        await sleep(10);

        const cellAfterUndo = widget.widgets[0] as CodeCell;
        expect(cellAfterUndo.model.id).toBe(cellId);
        expect(cellAfterUndo.model.executionCount).toBe(null);
      }, 20000);

      it('should keep a prompt cleared before a deletion when the deletion is undone', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const cellId = cell.model.id;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('1 + 1');
        await NotebookActions.run(widget, ipySessionContext);
        widget.deselectAll();
        widget.activeCellIndex = 0;

        NotebookActions.clearOutputs(widget);
        NotebookActions.deleteCells(widget);
        NotebookActions.undo(widget);
        await sleep(10);

        const cellAfterUndo = widget.widgets[0] as CodeCell;
        expect(cellAfterUndo.model.id).toBe(cellId);
        expect(cellAfterUndo.model.executionCount).toBe(null);
      }, 20000);

      it('should undo a cell action', () => {
        const count = widget.widgets.length;
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.deleteCells(widget);
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
      });

      it('should switch the widget to command mode', () => {
        widget.mode = 'edit';
        NotebookActions.undo(widget);
        expect(widget.mode).toBe('command');
      });

      it.each([0, 3])(
        'should keep cell %i active without scrolling when its type change is undone',
        index => {
          widget.activeCellIndex = index;
          const id = widget.activeCell!.model.id;
          NotebookActions.changeCellType(widget, 'markdown');
          const scrollSpy = mockScrollToItem();
          NotebookActions.undo(widget);
          expect(widget.activeCellIndex).toBe(index);
          expect(widget.activeCell!.model.id).toBe(id);
          expect(scrollSpy).not.toHaveBeenCalled();
        }
      );

      it('should keep a moved cell active and scroll to it when the move is undone', () => {
        widget.activeCellIndex = 3;
        const id = widget.activeCell!.model.id;
        NotebookActions.moveDown(widget);
        const scrollSpy = mockScrollToItem();
        NotebookActions.undo(widget);
        expect(widget.activeCellIndex).toBe(3);
        expect(widget.activeCell!.model.id).toBe(id);
        expect(scrollSpy).toHaveBeenCalledTimes(1);
        expect(scrollSpy.mock.calls[0][0]).toBe(3);
      });

      it('should activate the cell above when an insertion is undone', () => {
        widget.activeCellIndex = 3;
        NotebookActions.insertBelow(widget);
        NotebookActions.undo(widget);
        expect(widget.activeCellIndex).toBe(3);
      });

      it('should not activate another cell with the same id', () => {
        // A cut cell pasted after undoing the cut keeps its id
        widget.activeCellIndex = 3;
        NotebookActions.cut(widget);
        NotebookActions.undo(widget);
        widget.activeCellIndex = 5;
        NotebookActions.paste(widget, 'below');
        NotebookActions.undo(widget);
        expect(widget.activeCellIndex).toBe(5);
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.undo(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should be a no-op if there are no cell actions to undo', () => {
        const count = widget.widgets.length;
        NotebookActions.deleteCells(widget);
        widget.model!.sharedModel.clearUndoHistory();
        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count - 1);
      });

      it('should undo a merge after split', () => {
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('foo\nbar');

        const editor = cell.editor as CodeEditor.IEditor;
        editor.setCursorPosition(editor.getPositionAt(4)!); // Split after 'foo\n'
        NotebookActions.splitCell(widget);
        expect(widget.widgets[0].model.sharedModel.getSource()).toBe('foo');
        expect(widget.widgets[1].model.sharedModel.getSource()).toBe('bar');
        const count = widget.widgets.length;

        // Separate undo capture - otherwise we would need to wait 500ms
        // for timeout to prevent split and merge from being combined into a single entry
        (widget.model!.sharedModel as YNotebook).undoManager.stopCapturing();

        widget.activeCellIndex = 0;
        NotebookActions.mergeCells(widget, false, false);
        expect(widget.widgets[0].model.sharedModel.getSource()).toBe(
          'foo\nbar'
        );

        NotebookActions.undo(widget);
        expect(widget.widgets.length).toBe(count);
        expect(widget.widgets[0].model.sharedModel.getSource()).toBe('foo');
        expect(widget.widgets[1].model.sharedModel.getSource()).toBe('bar');
      });

      it.each([
        { interrupt: true, secondCellExpectedState: 'idle' as const },
        { interrupt: false, secondCellExpectedState: 'running' as const }
      ])(
        'should preserve execution state and output after undoing a merge (interrupt: $interrupt)',
        async ({
          interrupt,
          secondCellExpectedState
        }: {
          interrupt: boolean;
          secondCellExpectedState: 'idle' | 'running';
        }) => {
          const cell = widget.widgets[0] as CodeCell;
          widget.activeCellIndex = 0;
          const initialSource =
            'import time\nfor i in range(5):\n    print(i)\n    time.sleep(1)';
          cell.model.sharedModel.setSource(initialSource);

          const executionStarted = waitForExecutionState(cell, 'running');
          const executionCompleted = NotebookActions.run(
            widget,
            ipySessionContext
          );
          await executionStarted;

          // The cell is marked running before the kernel receives the request.
          await waitForStreamOutput(cell, 1);

          // Split the first cell
          const editor = cell.editor as CodeEditor.IEditor;
          widget.activeCellIndex = 0;
          editor.setCursorPosition(editor.getPositionAt(12)!); // Split after 'import time\n'
          NotebookActions.splitCell(widget);
          const firstSplitCell = widget.widgets[0] as CodeCell;
          const secondSplitCell = widget.widgets[1] as CodeCell;
          expect(firstSplitCell.model.sharedModel.getSource()).toBe(
            'import time'
          );
          expect(secondSplitCell.model.sharedModel.getSource()).toBe(
            'for i in range(5):\n    print(i)\n    time.sleep(1)'
          );
          expect(firstSplitCell.model.sharedModel.executionState).toBe('idle');
          expect(secondSplitCell.model.sharedModel.executionState).toBe(
            'running'
          );

          // Separate undo capture - otherwise we would need to wait 500ms
          // for timeout to prevent split and merge from being combined into a single entry
          (widget.model!.sharedModel as YNotebook).undoManager.stopCapturing();

          // Merge cells
          widget.activeCellIndex = 0;
          NotebookActions.mergeCells(widget, false, false);
          const mergedCell = widget.widgets[0] as CodeCell;
          expect(mergedCell.model.sharedModel.getSource()).toBe(initialSource);

          const kernel = ipySessionContext.session?.kernel;
          expect(kernel).toBeTruthy();

          if (interrupt) {
            await kernel!.interrupt();
            expect(await executionCompleted).toBe(false);
            expect(mergedCell.model.sharedModel.executionState).toBe('idle');
          }

          // Undo the merge (which splits the cells again)
          NotebookActions.undo(widget);
          const firstCellModelAfterUndo = (widget.widgets[0] as CodeCell).model
            .sharedModel;
          const secondCellModelAfterUndo = (widget.widgets[1] as CodeCell).model
            .sharedModel;
          expect(firstCellModelAfterUndo.getSource()).toBe('import time');
          expect(secondCellModelAfterUndo.getSource()).toBe(
            'for i in range(5):\n    print(i)\n    time.sleep(1)'
          );
          expect(firstCellModelAfterUndo.executionState).toBe('idle');
          expect(secondCellModelAfterUndo.executionState).toBe(
            secondCellExpectedState
          );

          if (!interrupt) {
            const secondCellAfterUndo = widget.widgets[1] as CodeCell;
            // Verify output keeps arriving in the reconnected cell.
            const previousOutput =
              (secondCellAfterUndo.outputArea.model.get(0)?.data[
                STDOUT_TYPE
              ] as string) ?? '';
            await waitForStreamOutput(
              secondCellAfterUndo,
              previousOutput.length + 1
            );
            const output = secondCellAfterUndo.outputArea.model.get(0);

            const finalOutput = '0\n1\n2\n3\n4\n';
            expect(
              finalOutput.startsWith(output.data[STDOUT_TYPE] as string)
            ).toBe(true);
            expect(output.data[STDOUT_TYPE]).not.toBe(finalOutput);
            expect(secondCellAfterUndo.model.executionState).toBe('running');
            expect(secondCellAfterUndo.model.executionCount).toBe(null);

            await executionCompleted;
            expect(output.data[STDOUT_TYPE]).toBe(finalOutput);
            expect(secondCellAfterUndo.model.executionState).toBe('idle');
            expect(secondCellAfterUndo.model.executionCount).not.toBe(null);
          }
        },
        20000
      );

      it('should preserve execution state and output after undoing a cell type change', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const finalOutput = '0\n1\n2\n3\n4\n';
        widget.activeCellIndex = 0;
        const initialSource =
          'import time\nfor i in range(5):\n    print(i)\n    time.sleep(1)';
        cell.model.sharedModel.setSource(initialSource);

        const executionStarted = waitForExecutionState(cell, 'running');
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionStarted;

        await signalToPromise(cell.outputArea.model.changed);
        const outputBefore = cell.outputArea.model.get(0);
        expect(outputBefore.data[STDOUT_TYPE]).not.toBe(finalOutput);

        NotebookActions.changeCellType(widget, 'markdown');

        // Wait for one print to go to buffer - reproduces an issue where content
        // streamed while the cell was removed would be lost.
        await sleep(1500);

        // Undo cell type change
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets[0] as CodeCell;
        expect(cellAfterUndo).toBeInstanceOf(CodeCell);

        // Right now the cell is still executing so we should not see
        // the final output just yet (only its prefix),
        // and we should not see the execution count number yet.
        const output = cellAfterUndo.outputArea.model.get(0);
        expect(finalOutput.startsWith(output.data[STDOUT_TYPE] as string)).toBe(
          true
        );
        expect(output.data[STDOUT_TYPE]).not.toBe(finalOutput);
        expect(cellAfterUndo.model.executionState).toBe('running');
        expect(cellAfterUndo.model.executionCount).toBe(null);

        // Wait for cell to complete execution
        const inIdleState = waitForExecutionState(cellAfterUndo, 'idle');
        await Promise.all([inIdleState, executionCompleted]);
        expect(output.data[STDOUT_TYPE]).toBe(finalOutput);

        expect(cellAfterUndo.model.executionState).toBe('idle');
        expect(cellAfterUndo.model.executionCount).not.toBe(null);
      }, 20000);

      it('should record execution timing on a cell deleted and restored while running', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('import time\ntime.sleep(1)');

        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(cell, 'iopub.execute_input');

        NotebookActions.deleteCells(widget);
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets[0] as CodeCell;
        const inIdleState = waitForExecutionState(cellAfterUndo, 'idle');
        await Promise.all([inIdleState, executionCompleted]);

        expect(Object.keys(getTiming(cellAfterUndo)).sort()).toEqual(
          EXECUTION_TIMING_KEYS
        );
      }, 20000);

      it('should record execution timing on a cell deleted while running and restored after it finished', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('import time\ntime.sleep(1)');

        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(cell, 'iopub.execute_input');

        NotebookActions.deleteCells(widget);
        await executionCompleted;
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets[0] as CodeCell;
        await waitForTiming(cellAfterUndo, 'shell.execute_reply');

        expect(Object.keys(getTiming(cellAfterUndo)).sort()).toEqual(
          EXECUTION_TIMING_KEYS
        );
      }, 20000);

      it('should keep execution timing on a cell moved while running and moved back after it finished', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('import time\ntime.sleep(1)');

        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(cell, 'iopub.execute_input');

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        await executionCompleted;
        await waitForTiming(cellAfterMove, 'shell.execute_reply');
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets[0] as CodeCell;

        expect(Object.keys(getTiming(cellAfterUndo)).sort()).toEqual(
          EXECUTION_TIMING_KEYS
        );
      }, 20000);

      it('should keep only the timing of the latest execution when a move is undone', async () => {
        widget.notebookConfig = {
          ...widget.notebookConfig,
          recordTiming: true
        };
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.sharedModel.setSource('1 + 1');
        await NotebookActions.run(widget, ipySessionContext);
        cell.model.sharedModel.setSource('import time\ntime.sleep(1)');
        (widget.model!.sharedModel as YNotebook).undoManager.stopCapturing();

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        await sleep(10);
        widget.deselectAll();
        widget.activeCellIndex = 1;
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await waitForTiming(cellAfterMove, 'iopub.execute_input');
        const timingBeforeUndo = getTiming(cellAfterMove);
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets[0] as CodeCell;
        const timingAfterUndo = getTiming(cellAfterUndo);
        await executionCompleted;

        expect(timingAfterUndo).toEqual(timingBeforeUndo);
      }, 20000);

      it('should keep the failure time when showing newer outputs of a restored cell', async () => {
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.setMetadata('execution', {
          'iopub.status.busy': '2026-01-01T00:00:00.000Z',
          'iopub.execute_input': '2026-01-01T00:00:00.001Z'
        });
        cell.model.executionState = 'running';
        const stoppedFuture = {
          ...createResolvedFuture(1, { recordTiming: true }),
          done: Promise.reject(new Error('Canceled future')),
          isDisposed: true
        };
        cell.outputArea.reattachFuture(stoppedFuture);

        NotebookActions.deleteCells(widget);
        void stoppedFuture.onIOPub(createStreamMessage('after'));
        await Promise.resolve();
        const notificationInfo = jest
          .spyOn(Notification, 'info')
          .mockImplementation(() => '');
        try {
          NotebookActions.undo(widget);
          const cellAfterUndo = widget.widgets[0] as CodeCell;
          await sleep(10);
          const failureTime = getTiming(cellAfterUndo)['execution_failed'];
          expect(failureTime).toBeDefined();
          await sleep(10);
          notificationInfo.mock.calls[0][1]!.actions![0].callback(
            new MouseEvent('click')
          );
          await sleep(10);

          expect(getTiming(cellAfterUndo)['execution_failed']).toBe(
            failureTime
          );
        } finally {
          notificationInfo.mockRestore();
        }
      });

      it('should record the failure time of an execution stopped while its cell was deleted', async () => {
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        cell.model.setMetadata('execution', {
          'iopub.status.busy': '2026-01-01T00:00:00.000Z',
          'iopub.execute_input': '2026-01-01T00:00:00.001Z'
        });
        cell.model.executionState = 'running';
        let stop: (reason: Error) => void = () => undefined;
        const stoppedFuture = {
          ...createResolvedFuture(1, { recordTiming: true }),
          done: new Promise<never>((_, reject) => {
            stop = reject;
          }),
          isDisposed: true
        };
        cell.outputArea.reattachFuture(stoppedFuture);

        NotebookActions.deleteCells(widget);
        stop(new Error('Canceled future'));
        await sleep(0);
        const stoppedAt = Date.now();
        await sleep(10);
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets[0] as CodeCell;
        await sleep(10);

        const failureTime = getTiming(cellAfterUndo)['execution_failed'];
        expect(Date.parse(failureTime as string)).toBeLessThanOrEqual(
          stoppedAt
        );
      });

      it.each(['type change', 'merge'])(
        'should restore finished output without a notification after undoing a %s',
        async action => {
          const initialVisibleOutput = 'before\n';
          const finalOutput = 'after\n';
          const cell = widget.widgets[0] as CodeCell;
          widget.activeCellIndex = 0;
          cell.model.outputs.clear();
          cell.model.outputs.add({
            output_type: 'stream',
            name: 'stdout',
            text: initialVisibleOutput
          });
          const future = createResolvedFuture(1);
          cell.outputArea.reattachFuture(future);
          if (action === 'merge') {
            NotebookActions.mergeCells(widget);
          } else {
            NotebookActions.changeCellType(widget, 'markdown');
          }

          // Simulate output that arrived while the cell widget was replaced.
          void future.onIOPub(createClearOutputMessage());
          void future.onIOPub(createStreamMessage(finalOutput));
          await Promise.resolve();

          const notificationInfo = jest
            .spyOn(Notification, 'info')
            .mockImplementation(() => '');
          try {
            NotebookActions.undo(widget);
            expect(notificationInfo).not.toHaveBeenCalled();

            const cellAfterUndo = widget.widgets[0] as CodeCell;
            expect(cellAfterUndo).toBeInstanceOf(CodeCell);
            expect(
              cellAfterUndo.outputArea.model.get(0).data[STDOUT_TYPE]
            ).toBe(finalOutput);
          } finally {
            notificationInfo.mockRestore();
          }
        }
      );

      it('should preserve execution state and output after undoing a cell deletion', async () => {
        const finalOutput = '0\n1\n2\n3\n4\n';
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        const cellId = cell.model.id;
        const initialSource =
          'import time\nfor i in range(5):\n    print(i)\n    time.sleep(1)';
        cell.model.sharedModel.setSource(initialSource);

        const executionStarted = waitForExecutionState(cell, 'running');
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionStarted;

        NotebookActions.deleteCells(widget);

        // Undo cell deletion and find the relevant cell
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets.find(
          w => w.model.id === cellId
        ) as CodeCell;
        expect(cellAfterUndo).toBeInstanceOf(CodeCell);

        await signalToPromise(cellAfterUndo.outputArea.model.changed);
        const output = cellAfterUndo.outputArea.model.get(0);

        // The cell should still be executing and output should not be final
        expect(finalOutput.startsWith(output.data[STDOUT_TYPE] as string)).toBe(
          true
        );
        expect(output.data[STDOUT_TYPE]).not.toBe(finalOutput);
        expect(cellAfterUndo.model.executionState).toBe('running');
        expect(cellAfterUndo.model.executionCount).toBe(null);

        // Wait for cell to complete execution
        await executionCompleted;
        // Verify outputs kept arriving even after undo reconnected the future.
        expect(output.data[STDOUT_TYPE]).toBe(finalOutput);
        expect(cellAfterUndo.model.executionState).toBe('idle');
        expect(cellAfterUndo.model.executionCount).not.toBe(null);
      }, 20000);

      it('should keep restored output and allow applying newer buffered output after undoing a cell deletion', async () => {
        const initialVisibleOutput = 'before\n';
        const finalOutput = 'after\n';
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        const cellId = cell.model.id;
        cell.model.outputs.clear();
        cell.model.outputs.add({
          output_type: 'stream',
          name: 'stdout',
          text: initialVisibleOutput
        });
        const { future, resolve } = createPendingFuture();
        cell.outputArea.reattachFuture(future);
        // Running, as an execution that has output to come is.
        cell.model.executionState = 'running';

        NotebookActions.deleteCells(widget);
        // Simulate output that arrived while the cell was deleted.
        void future.onIOPub(createClearOutputMessage());
        void future.onIOPub(createStreamMessage(finalOutput));
        resolve(2);
        await Promise.resolve();

        const notificationInfo = jest
          .spyOn(Notification, 'info')
          .mockImplementation(() => '');
        try {
          NotebookActions.undo(widget);

          const cellAfterUndo = widget.widgets.find(
            w => w.model.id === cellId
          ) as CodeCell;
          expect(cellAfterUndo).toBeInstanceOf(CodeCell);

          // Default view keeps the output as it was when the cell was deleted.
          expect(cellAfterUndo.outputArea.model.get(0).data[STDOUT_TYPE]).toBe(
            initialVisibleOutput
          );
          expect(notificationInfo).toHaveBeenCalledTimes(1);

          const showNewOutputsAction =
            notificationInfo.mock.calls[0][1]?.actions?.[0];
          expect(showNewOutputsAction?.label).toBe('Show new outputs');
          showNewOutputsAction?.callback(new MouseEvent('click'));
          await Promise.resolve();

          expect(cellAfterUndo.outputArea.model.get(0).data[STDOUT_TYPE]).toBe(
            finalOutput
          );
          expect(cellAfterUndo.model.executionCount).toBe(2);
        } finally {
          notificationInfo.mockRestore();
        }
      });

      it.each(['stream', 'display'])(
        'should reconnect a finished deleted cell for later %s output',
        async outputType => {
          const cell = widget.widgets[0] as CodeCell;
          const cellId = cell.model.id;
          const future = createResolvedFuture();
          cell.outputArea.future = future;
          const displayMessage = (update: boolean) => {
            const content = {
              data: { 'text/plain': update ? 'after' : 'before' },
              metadata: {},
              transient: { display_id: 'restored-display' }
            };
            return update
              ? KernelMessage.createMessage<KernelMessage.IUpdateDisplayDataMsg>(
                  {
                    channel: 'iopub',
                    msgType: 'update_display_data',
                    session: UUID.uuid4(),
                    content
                  }
                )
              : KernelMessage.createMessage<KernelMessage.IDisplayDataMsg>({
                  channel: 'iopub',
                  msgType: 'display_data',
                  session: UUID.uuid4(),
                  content
                });
          };
          if (outputType === 'display') {
            void future.onIOPub(displayMessage(false));
          } else {
            void future.onIOPub(createStreamMessage('before'));
          }
          NotebookActions.deleteCells(widget);
          await future.done;
          NotebookActions.undo(widget);

          const restored = widget.widgets.find(
            w => w.model.id === cellId
          ) as CodeCell;
          expect(restored.outputArea.future).toBe(future);
          void future.onIOPub(
            outputType === 'display'
              ? displayMessage(true)
              : createStreamMessage('after')
          );
          expect(
            restored.model.outputs.get(0).data[
              outputType === 'display' ? 'text/plain' : STDOUT_TYPE
            ]
          ).toBe(outputType === 'display' ? 'after' : 'beforeafter');
        }
      );

      it.each(['redo', 'delete'])(
        'should preserve pending finished output through another %s and undo',
        async action => {
          const cell = widget.widgets[0] as CodeCell;
          const cellId = cell.model.id;
          const future = createResolvedFuture();
          cell.outputArea.future = future;
          void future.onIOPub(createStreamMessage('before'));
          NotebookActions.deleteCells(widget);
          void future.onIOPub(createStreamMessage('after'));
          await future.done;

          const notificationInfo = jest
            .spyOn(Notification, 'info')
            .mockImplementation(() => '');
          try {
            NotebookActions.undo(widget);
            const oldAction = notificationInfo.mock.calls[0][1]!.actions![0];
            if (action === 'redo') {
              NotebookActions.redo(widget);
            } else {
              widget.activeCellIndex = widget.widgets.findIndex(
                w => w.model.id === cellId
              );
              NotebookActions.deleteCells(widget);
            }
            void future.onIOPub(createStreamMessage('later'));
            NotebookActions.undo(widget);
            expect(notificationInfo).toHaveBeenCalledTimes(2);
            expect(() =>
              oldAction.callback(new MouseEvent('click'))
            ).not.toThrow();

            const restored = widget.widgets.find(
              w => w.model.id === cellId
            ) as CodeCell;
            expect(restored.model.outputs.get(0).data[STDOUT_TYPE]).toBe(
              'before'
            );
            notificationInfo.mock.calls[1][1]!.actions![0].callback(
              new MouseEvent('click')
            );
            expect(restored.model.outputs.get(0).data[STDOUT_TYPE]).toBe(
              'beforeafterlater'
            );
          } finally {
            notificationInfo.mockRestore();
          }
        }
      );

      it('should dismiss a pending output notification when its cell is disposed', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const future = createResolvedFuture();
        cell.outputArea.future = future;
        NotebookActions.deleteCells(widget);
        void future.onIOPub(createStreamMessage('after'));
        await future.done;
        const notificationInfo = jest
          .spyOn(Notification, 'info')
          .mockImplementation(() => 'pending-output');
        const notificationDismiss = jest
          .spyOn(Notification, 'dismiss')
          .mockImplementation(() => undefined);
        try {
          NotebookActions.undo(widget);
          const action = notificationInfo.mock.calls[0][1]!.actions![0];
          widget.dispose();
          expect(notificationDismiss).toHaveBeenCalledWith('pending-output');
          expect(() => action.callback(new MouseEvent('click'))).not.toThrow();
        } finally {
          notificationInfo.mockRestore();
          notificationDismiss.mockRestore();
        }
      });

      it('should dispose a pending output future when the restored cell is rerun', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const cellId = cell.model.id;
        cell.model.sharedModel.setSource(
          "from IPython.display import display\nimport time\nrerun_display = display('before', display_id=True)\ntime.sleep(1)\nrerun_display.update('after')"
        );
        const execution = NotebookActions.run(widget, ipySessionContext);
        for (let i = 0; i < 100 && cell.model.outputs.length === 0; i++) {
          await sleep(20);
        }
        expect(cell.model.outputs.get(0).data['text/plain']).toBe("'before'");
        const future = cell.outputArea.future;
        NotebookActions.deleteCells(widget);
        await execution;
        await future.done;
        NotebookActions.undo(widget);
        const restored = widget.widgets.find(
          w => w.model.id === cellId
        ) as CodeCell;
        expect(restored.model.outputs.get(0).data['text/plain']).toBe(
          "'before'"
        );
        const notification = Notification.manager.notifications.find(n =>
          n.options.actions?.some(a => a.label === 'Show new outputs')
        );
        expect(notification).toBeDefined();
        const originalHandler = future.onIOPub;
        const oldHandler = jest.fn(originalHandler);
        try {
          restored.model.sharedModel.setSource("print('rerun')");
          widget.activeCellIndex = widget.widgets.indexOf(restored);
          await NotebookActions.run(widget, ipySessionContext);
          expect(future.isDisposed).toBe(true);
          expect(Notification.manager.notifications).not.toContain(
            notification
          );
          notification!.options.actions![0].callback(new MouseEvent('click'));
          expect(restored.model.outputs.get(0).data[STDOUT_TYPE]).toBe(
            'rerun\n'
          );
          future.onIOPub = oldHandler;
          await ipySessionContext.session!.kernel!.requestExecute({
            code: "rerun_display.update('later')"
          }).done;
          expect(oldHandler).not.toHaveBeenCalled();
        } finally {
          future.dispose();
        }
      });

      it('should keep newer output available after the toast closes', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const cellId = cell.model.id;
        const future = createResolvedFuture();
        cell.outputArea.future = future;
        void future.onIOPub(createStreamMessage('before'));
        NotebookActions.deleteCells(widget);
        void future.onIOPub(createStreamMessage('after'));
        await future.done;
        const notificationInfo = jest.spyOn(Notification, 'info');
        jest.useFakeTimers();
        try {
          NotebookActions.undo(widget);
          jest.advanceTimersByTime(60000);
          const notification = Notification.manager.notifications.find(
            n => n.id === notificationInfo.mock.results[0].value
          );
          expect(notification).toBeDefined();
          notification!.options.actions![0].callback(new MouseEvent('click'));
          const restored = widget.widgets.find(
            w => w.model.id === cellId
          ) as CodeCell;
          expect(restored.model.outputs.get(0).data[STDOUT_TYPE]).toBe(
            'beforeafter'
          );
        } finally {
          jest.useRealTimers();
          notificationInfo.mockRestore();
        }
      });

      it('should reconnect future output when the newer-output notification is closed', async () => {
        const cell = widget.widgets[0] as CodeCell;
        const cellId = cell.model.id;
        const future = createResolvedFuture();
        cell.outputArea.future = future;
        void future.onIOPub(createStreamMessage('before'));
        NotebookActions.deleteCells(widget);
        void future.onIOPub(createStreamMessage('after'));
        await future.done;
        const notificationInfo = jest.spyOn(Notification, 'info');
        try {
          NotebookActions.undo(widget);
          Notification.manager.dismiss(notificationInfo.mock.results[0].value);
          const restored = widget.widgets.find(
            w => w.model.id === cellId
          ) as CodeCell;
          expect(restored.outputArea.future).toBe(future);
          void future.onIOPub(createStreamMessage('later'));
          expect(restored.model.outputs.get(0).data[STDOUT_TYPE]).toBe(
            'beforelater'
          );
        } finally {
          notificationInfo.mockRestore();
        }
      });

      it.each([0, 1, 2, 3])(
        'should preserve pending output through a move and %s undo/redo actions',
        async historyActions => {
          const cell = widget.widgets[0] as CodeCell;
          const cellId = cell.model.id;
          const future = createResolvedFuture();
          cell.outputArea.future = future;
          void future.onIOPub(createStreamMessage('before'));
          NotebookActions.deleteCells(widget);
          void future.onIOPub(createClearOutputMessage());
          void future.onIOPub(createStreamMessage('after'));
          await future.done;
          const notificationInfo = jest
            .spyOn(Notification, 'info')
            .mockImplementation(() => '');
          try {
            NotebookActions.undo(widget);
            const oldAction = notificationInfo.mock.calls[0][1]!.actions![0];
            NotebookActions.moveCells(widget, 0, 2);
            for (let i = 0; i < historyActions; i++) {
              if (i % 2 === 0) {
                NotebookActions.undo(widget);
              } else {
                NotebookActions.redo(widget);
              }
            }
            const restored = widget.widgets.find(
              w => w.model.id === cellId
            ) as CodeCell;
            oldAction.callback(new MouseEvent('click'));
            expect(restored.model.outputs.get(0).data[STDOUT_TYPE]).toBe(
              'before'
            );
            expect(notificationInfo).toHaveBeenCalledTimes(historyActions + 2);
            const calls = notificationInfo.mock.calls;
            calls[calls.length - 1][1]!.actions![0].callback(
              new MouseEvent('click')
            );
            expect(restored.model.outputs.get(0).data[STDOUT_TYPE]).toBe(
              'after'
            );
            expect(restored.outputArea.future).toBe(future);
          } finally {
            notificationInfo.mockRestore();
          }
        }
      );

      it.each(['clear', 'remove'])(
        'should update pending display targets when outputs change (%s)',
        async action => {
          const cell = widget.widgets[0] as CodeCell;
          const cellId = cell.model.id;
          const future = createResolvedFuture();
          cell.outputArea.future = future;
          for (const displayId of ['first', 'second']) {
            void future.onIOPub(
              KernelMessage.createMessage<KernelMessage.IDisplayDataMsg>({
                channel: 'iopub',
                msgType: 'display_data',
                session: UUID.uuid4(),
                content: {
                  data: { 'text/plain': displayId },
                  metadata: {},
                  transient: { display_id: displayId }
                }
              })
            );
          }
          NotebookActions.deleteCells(widget);
          void future.onIOPub(createStreamMessage('after'));
          await future.done;
          const notificationInfo = jest.spyOn(Notification, 'info');
          try {
            NotebookActions.undo(widget);
            const restored = widget.widgets.find(
              w => w.model.id === cellId
            ) as CodeCell;
            if (action === 'clear') {
              widget.activeCellIndex = widget.widgets.indexOf(restored);
              NotebookActions.clearOutputs(widget);
            } else {
              restored.model.outputs.remove(0);
            }
            Notification.manager.dismiss(
              notificationInfo.mock.results[0].value
            );
            for (const displayId of ['first', 'second']) {
              void future.onIOPub(
                KernelMessage.createMessage<KernelMessage.IUpdateDisplayDataMsg>(
                  {
                    channel: 'iopub',
                    msgType: 'update_display_data',
                    session: UUID.uuid4(),
                    content: {
                      data: { 'text/plain': `${displayId} updated` },
                      metadata: {},
                      transient: { display_id: displayId }
                    }
                  }
                )
              );
            }
            expect(restored.model.outputs.length).toBe(
              action === 'clear' ? 0 : 1
            );
            expect(restored.model.outputs.get(0)?.data['text/plain']).toBe(
              action === 'clear' ? undefined : 'second updated'
            );
          } finally {
            notificationInfo.mockRestore();
          }
        }
      );

      it('should keep stream output contiguous across repeated deletion undo', async () => {
        const initialVisibleOutput = '0\n1\n2\n3\n4\n5\n';
        const firstBufferedOutput = '6\n7\n8\n9\n10\n';
        const secondBufferedOutput = '11\n12\n13\n14\n15\n16\n';
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        const cellId = cell.model.id;
        cell.model.outputs.clear();
        cell.model.outputs.add({
          output_type: 'stream',
          name: 'stdout',
          text: initialVisibleOutput
        });
        const { future, resolve } = createPendingFuture();
        cell.outputArea.reattachFuture(future);

        NotebookActions.deleteCells(widget);
        void future.onIOPub(createStreamMessage(firstBufferedOutput));
        NotebookActions.undo(widget);

        let cellAfterUndo = widget.widgets.find(
          w => w.model.id === cellId
        ) as CodeCell;
        expect(cellAfterUndo.outputArea.model.get(0).data[STDOUT_TYPE]).toBe(
          initialVisibleOutput + firstBufferedOutput
        );

        NotebookActions.redo(widget);
        void future.onIOPub(createStreamMessage(secondBufferedOutput));
        NotebookActions.undo(widget);

        cellAfterUndo = widget.widgets.find(
          w => w.model.id === cellId
        ) as CodeCell;
        expect(cellAfterUndo.outputArea.model.get(0).data[STDOUT_TYPE]).toBe(
          initialVisibleOutput + firstBufferedOutput + secondBufferedOutput
        );

        resolve(3);
        await future.done;
      });

      it('should preserve execution state and output through move undo/redo of a running cell', async () => {
        const finalOutput = '0\n1\n2\n3\n4\n';
        const cell = widget.widgets[0] as CodeCell;
        widget.activeCellIndex = 0;
        const cellId = cell.model.id;
        // A one-second cadence keeps the cell streaming well past the move and
        // the undo, so the output received after the move (the output at risk
        // of being rolled back) is deterministically present.
        cell.model.sharedModel.setSource(
          'import time\nfor i in range(5):\n    print(i)\n    time.sleep(1)'
        );

        const executionStarted = waitForExecutionState(cell, 'running');
        const executionCompleted = NotebookActions.run(
          widget,
          ipySessionContext
        );
        await executionStarted;

        // Wait for at least one output to arrive before moving.
        await waitForStreamOutput(cell, '0\n'.length);

        NotebookActions.moveDown(widget);
        const cellAfterMove = widget.widgets[1] as CodeCell;
        expect(cellAfterMove.model.id).toBe(cellId);

        // Wait until more output arrives at the moved position (the output at
        // risk of being rolled back by the undo).
        await waitForStreamOutput(cellAfterMove, '0\n1\n'.length);
        // Capture synchronously, immediately before the undo, so it matches
        // the snapshot the undo takes.
        const outputAfterMove = cellAfterMove.outputArea.model.get(0).data[
          STDOUT_TYPE
        ] as string;

        // Undo the move.
        NotebookActions.undo(widget);
        const cellAfterUndo = widget.widgets[0] as CodeCell;
        expect(cellAfterUndo.model.id).toBe(cellId);

        // All outputs accumulated up to the undo must survive it.
        expect(cellAfterUndo.outputArea.model.length).toBeGreaterThan(0);
        const output = cellAfterUndo.outputArea.model.get(0);
        expect(output.data[STDOUT_TYPE]).toBe(outputAfterMove);
        expect(cellAfterUndo.model.executionState).toBe('running');
        expect(cellAfterUndo.model.executionCount).toBe(null);

        NotebookActions.redo(widget);
        const cellAfterRedo = widget.widgets[1] as CodeCell;
        expect(cellAfterRedo.model.id).toBe(cellId);
        expect(cellAfterRedo.outputArea.model.get(0).data[STDOUT_TYPE]).toBe(
          outputAfterMove
        );
        expect(cellAfterRedo.model.executionState).toBe('running');

        // Wait for execution to complete; the final output must be intact.
        const inIdleState = waitForExecutionState(cellAfterRedo, 'idle');
        await Promise.all([inIdleState, executionCompleted]);
        expect(cellAfterRedo.outputArea.model.get(0).data[STDOUT_TYPE]).toBe(
          finalOutput
        );
        expect(cellAfterRedo.model.executionState).toBe('idle');
        expect(cellAfterRedo.model.executionCount).not.toBe(null);
      }, 20000);
    });

    describe('#redo()', () => {
      it('should redo a cell action', () => {
        const count = widget.widgets.length;
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.deleteCells(widget);
        NotebookActions.undo(widget);
        NotebookActions.redo(widget);
        expect(widget.widgets.length).toBe(count - 2);
      });

      it('should switch the widget to command mode', () => {
        NotebookActions.undo(widget);
        widget.mode = 'edit';
        NotebookActions.redo(widget);
        expect(widget.mode).toBe('command');
      });

      it('should keep a moved cell active when the move is redone', () => {
        widget.activeCellIndex = 3;
        const id = widget.activeCell!.model.id;
        NotebookActions.moveDown(widget);
        NotebookActions.undo(widget);
        widget.activeCellIndex = 3;
        NotebookActions.redo(widget);
        expect(widget.activeCellIndex).toBe(4);
        expect(widget.activeCell!.model.id).toBe(id);
      });

      it('should be a no-op if there is no model', () => {
        NotebookActions.undo(widget);
        widget.model = null;
        NotebookActions.redo(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should be a no-op if there are no cell actions to redo', () => {
        const count = widget.widgets.length;
        NotebookActions.redo(widget);
        expect(widget.widgets.length).toBe(count);
      });
    });

    describe('#toggleAllLineNumbers()', () => {
      it('should toggle line numbers on all cells', () => {
        const state = widget.activeCell!.editor!.getOption('lineNumbers');
        NotebookActions.toggleAllLineNumbers(widget);
        for (let i = 0; i < widget.widgets.length; i++) {
          const lineNumbers =
            widget.widgets[i].editor!.getOption('lineNumbers');
          expect(lineNumbers).toBe(!state);
        }
      });

      it('should be based on the state of the active cell', () => {
        const state = widget.activeCell!.editor!.getOption('lineNumbers');
        for (let i = 1; i < widget.widgets.length; i++) {
          widget.widgets[i].editor!.setOption('lineNumbers', !state);
        }
        NotebookActions.toggleAllLineNumbers(widget);
        for (let i = 0; i < widget.widgets.length; i++) {
          const lineNumbers =
            widget.widgets[i].editor!.getOption('lineNumbers');
          expect(lineNumbers).toBe(!state);
        }
      });

      it('should preserve the widget mode', () => {
        NotebookActions.toggleAllLineNumbers(widget);
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.toggleAllLineNumbers(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.toggleAllLineNumbers(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });
    });

    describe('#clearOutputs()', () => {
      it('should clear the outputs on the selected cells', () => {
        // Select the next code cell that has outputs.
        let index = 0;
        for (let i = 1; i < widget.widgets.length; i++) {
          const cell = widget.widgets[i];
          if (cell instanceof CodeCell && cell.model.outputs.length) {
            widget.select(cell);
            index = i;
            break;
          }
        }
        NotebookActions.clearOutputs(widget);
        let cell = widget.widgets[0] as CodeCell;
        expect(cell.model.outputs.length).toBe(0);
        expect(cell.model.trusted).toBe(true);
        cell = widget.widgets[index] as CodeCell;
        expect(cell.model.outputs.length).toBe(0);
        expect(cell.model.trusted).toBe(true);
      });

      it('should preserve the widget mode', () => {
        NotebookActions.clearOutputs(widget);
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.clearOutputs(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.clearOutputs(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should clear all the uncoalesced outputs', () => {
        const model = new NotebookModel();
        model.fromJSON(uncoalescedOp);
        widget.model = model;

        const cell = widget.widgets[0] as CodeCell;

        const outputsBefore = cell.model.toJSON().outputs;
        expect(Array.isArray(outputsBefore)).toBe(true);
        expect(outputsBefore.length).toBeGreaterThan(1);

        widget.select(cell);
        NotebookActions.clearOutputs(widget);

        const outputsAfter = cell.model.toJSON().outputs;
        expect(cell.model.outputs.length).toBe(0);
        expect(outputsAfter.length).toBe(0);
      });
    });

    describe('#clearAllOutputs()', () => {
      it('should clear the outputs on all cells', () => {
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.clearAllOutputs(widget);
        for (let i = 0; i < widget.widgets.length; i++) {
          const cell = widget.widgets[i];
          if (cell instanceof CodeCell) {
            // eslint-disable-next-line jest/no-conditional-expect
            expect(cell.model.outputs.length).toBe(0);
            expect(cell.model.trusted).toBe(true);
          }
        }
      });

      it('should preserve the widget mode', () => {
        NotebookActions.clearAllOutputs(widget);
        expect(widget.mode).toBe('command');
        widget.mode = 'edit';
        NotebookActions.clearAllOutputs(widget);
        expect(widget.mode).toBe('edit');
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.clearAllOutputs(widget);
        expect(widget.activeCellIndex).toBe(-1);
      });
    });

    describe('#showOutput()', () => {
      it('should hide the outputs on the selected cell', () => {
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.hideOutput(widget);
        expect((widget.activeCell as CodeCell).outputHidden).toBe(true);
      });

      it('should hide and show the outputs on the selected cell', () => {
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.hideOutput(widget);
        NotebookActions.showOutput(widget);
        expect((widget.activeCell as CodeCell).outputHidden).toBe(false);
      });

      it('should toggle the outputs from shown to hidden on the selected cell', () => {
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.toggleOutput(widget);
        expect((widget.activeCell as CodeCell).outputHidden).toBe(true);
      });

      it('should toggle the outputs twice, from shown to hidden and back, on the selected cell', () => {
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.toggleOutput(widget);
        NotebookActions.toggleOutput(widget);
        expect((widget.activeCell as CodeCell).outputHidden).toBe(false);
      });
    });

    describe('#setMarkdownHeader()', () => {
      it('should set the markdown header level of selected cells', () => {
        const next = widget.widgets[1];
        widget.select(next);
        NotebookActions.setMarkdownHeader(widget, 2);
        expect(
          widget.activeCell!.model.sharedModel.getSource().slice(0, 3)
        ).toBe('## ');
        expect(next.model.sharedModel.getSource().slice(0, 3)).toBe('## ');
      });

      it('should convert the cells to markdown type', () => {
        NotebookActions.setMarkdownHeader(widget, 2);
        expect(widget.activeCell).toBeInstanceOf(MarkdownCell);
      });

      it('should be undoable', () => {
        widget.activeCell!.model.sharedModel.setSource('# foo');
        expect(widget.activeCell!.model.type).toBe('code');
        NotebookActions.setMarkdownHeader(widget, 3);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe(
          '### foo'
        );
        expect(widget.activeCell!.model.type).toBe('markdown');
        const index = widget.activeCellIndex;
        NotebookActions.undo(widget);
        // TODO: find a way to avoid index drift on undo
        widget.activeCellIndex = index;
        expect(widget.activeCell!.model.type).toBe('code');
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe('# foo');
      });

      it('should be clamped between 1 and 6', () => {
        NotebookActions.setMarkdownHeader(widget, -1);
        expect(
          widget.activeCell!.model.sharedModel.getSource().slice(0, 2)
        ).toBe('# ');
        NotebookActions.setMarkdownHeader(widget, 10);
        expect(
          widget.activeCell!.model.sharedModel.getSource().slice(0, 7)
        ).toBe('###### ');
      });

      it('should be a no-op if there is no model', () => {
        widget.model = null;
        NotebookActions.setMarkdownHeader(widget, 1);
        expect(widget.activeCellIndex).toBe(-1);
      });

      it('should replace an existing header', () => {
        widget.activeCell!.model.sharedModel.setSource('# foo');
        NotebookActions.setMarkdownHeader(widget, 2);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe('## foo');
      });

      it('should replace leading white space', () => {
        widget.activeCell!.model.sharedModel.setSource('      foo');
        NotebookActions.setMarkdownHeader(widget, 2);
        expect(widget.activeCell!.model.sharedModel.getSource()).toBe('## foo');
      });

      it('should unrender the cells', () => {
        NotebookActions.setMarkdownHeader(widget, 1);
        expect((widget.activeCell as MarkdownCell).rendered).toBe(false);
      });
    });

    describe('#selectLastModifiedCell() and #selectNextModifiedCell()', () => {
      beforeEach(async () => {
        const model = new NotebookModel();
        widget.model = model;
        for (let i = 0; i < 3; i++) {
          model.sharedModel.insertCell(i, {
            cell_type: 'code',
            source: ''
          });
        }
      });

      function editCell(index: number, source: string) {
        widget.activeCellIndex = index;
        const cell = widget.activeCell!;
        cell.model.sharedModel.setSource(source);
      }

      it('should push on edit and select last modified cell', async () => {
        editCell(0, 'edit 1');
        editCell(1, 'edit 2');
        widget.activeCellIndex = 2;

        await NotebookActions.selectLastModifiedCell(widget);
        expect(widget.activeCellIndex).toBe(1);

        await NotebookActions.selectLastModifiedCell(widget);
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should allow forward navigation to next modified cell', async () => {
        editCell(0, 'edit 1');
        editCell(1, 'edit 2');
        widget.activeCellIndex = 2;

        await NotebookActions.selectLastModifiedCell(widget); // select 1
        await NotebookActions.selectLastModifiedCell(widget); // then 0

        await NotebookActions.selectNextModifiedCell(widget); // back to 1
        expect(widget.activeCellIndex).toBe(1);
      });

      it('should clear forward stack on new edit', async () => {
        editCell(0, 'edit 1');
        editCell(1, 'edit 2');
        widget.activeCellIndex = 2;

        await NotebookActions.selectLastModifiedCell(widget); // selects 1
        await NotebookActions.selectLastModifiedCell(widget); // selects 0

        // Make an edit while at index 0 to clear the forward stack
        editCell(0, 'edit 3');
        await NotebookActions.selectNextModifiedCell(widget);
        // Should stay at 0
        expect(widget.activeCellIndex).toBe(0);
      });

      it('should skip active cell and disposed cells', async () => {
        editCell(0, 'edit 1');
        editCell(1, 'edit 2');

        // Remove cell 1
        widget.activeCellIndex = 1;
        NotebookActions.deleteCells(widget);

        widget.activeCellIndex = 1; // Now index 1 is the cell 2
        await NotebookActions.selectLastModifiedCell(widget);
        // Should skip deleted cell 1 and select cell 0
        expect(widget.activeCellIndex).toBe(0);
      });
    });

    describe('#trust()', () => {
      it('should trust the notebook cells if the user accepts', async () => {
        const model = widget.model!;
        model.fromJSON(utils.DEFAULT_CONTENT);
        const cell = model.cells.get(0);
        expect(cell.trusted).not.toBe(true);
        const promise = NotebookActions.trust(widget);
        await acceptDialog();
        await expect(promise).resolves.toEqual({ trusted: true });
        expect(cell.trusted).toBe(true);
      });

      it('should not trust the notebook cells if the user aborts', async () => {
        const model = widget.model!;
        model.fromJSON(utils.DEFAULT_CONTENT);
        const cell = model.cells.get(0);
        expect(cell.trusted).not.toBe(true);
        const promise = NotebookActions.trust(widget);
        await dismissDialog();
        await expect(promise).resolves.toEqual({ trusted: false });
        expect(cell.trusted).not.toBe(true);
      });

      it('should be a no-op if the model is `null`', async () => {
        widget.model = null;
        await expect(NotebookActions.trust(widget)).resolves.toEqual({
          trusted: false
        });
      });

      it('should show a dialog if all cells are trusted', async () => {
        const model = widget.model!;
        model.fromJSON(utils.DEFAULT_CONTENT);
        model.fromJSON(utils.DEFAULT_CONTENT);
        for (let i = 0; i < model.cells.length; i++) {
          const cell = model.cells.get(i);
          cell.trusted = true;
        }
        const promise = NotebookActions.trust(widget);
        await acceptDialog();
        await expect(promise).resolves.toEqual({ trusted: true });
      });

      it('should trust the cells created after the user trusted the notebook', async () => {
        const model = widget.model!;
        const promise = NotebookActions.trust(widget);
        await acceptDialog();
        await expect(promise).resolves.toEqual({ trusted: true });
        // Changing the type of a cell and moving it recreate its model
        NotebookActions.insertBelow(widget);
        NotebookActions.changeCellType(widget, 'markdown');
        NotebookActions.moveUp(widget);
        expect(Array.from(model.cells).every(cell => cell.trusted)).toBe(true);
      });

      it('should trust the cells created after reporting the notebook as already trusted', async () => {
        const model = widget.model!;
        for (const cell of model.cells) {
          cell.trusted = true;
        }
        const promise = NotebookActions.trust(widget);
        await acceptDialog();
        await expect(promise).resolves.toEqual({ trusted: true });
        model.sharedModel.insertCell(0, { cell_type: 'markdown' });
        expect(model.cells.get(0).trusted).toBe(true);
      });

      it('should not trust the cells restored in a notebook the user did not trust', () => {
        const model = widget.model!;
        for (const cell of model.cells) {
          if (cell.type === 'code') {
            cell.trusted = true;
          }
        }
        widget.activeCellIndex = 1;
        expect(widget.activeCell).toBeInstanceOf(MarkdownCell);
        NotebookActions.deleteCells(widget);
        NotebookActions.undo(widget);
        expect(model.cells.get(1).type).toBe('markdown');
        expect(model.cells.get(1).trusted).toBe(false);
      });

      describe('collaborative notebook', () => {
        let model: NotebookModel;

        beforeEach(() => {
          model = new NotebookModel({ collaborationEnabled: true });
          model.fromJSON(utils.DEFAULT_CONTENT);
          widget.model = model;
        });

        it('should trust only the code cells', async () => {
          const promise = NotebookActions.trust(widget);
          await acceptDialog();
          await expect(promise).resolves.toEqual({ trusted: true });
          const cells = Array.from(model.cells);
          expect(cells.some(cell => cell.type !== 'code')).toBe(true);
          for (const cell of cells) {
            expect(cell.trusted).toBe(cell.type === 'code');
          }
        });

        it('should not trust the cells created after the user trusted the notebook', async () => {
          const promise = NotebookActions.trust(widget);
          await acceptDialog();
          await expect(promise).resolves.toEqual({ trusted: true });
          model.sharedModel.insertCell(0, { cell_type: 'markdown' });
          expect(model.cells.get(0).trusted).toBe(false);
        });

        it('should be trusted if all code cells are trusted', async () => {
          for (const cell of model.cells) {
            if (cell.type === 'code') {
              cell.trusted = true;
            }
          }
          const promise = NotebookActions.trust(widget);
          await waitForDialog();
          expect(document.querySelector('.jp-Dialog-body')!.textContent).toBe(
            'Notebook is already trusted'
          );
          await acceptDialog();
          await expect(promise).resolves.toEqual({ trusted: true });
        });
      });
    });
  });
});
