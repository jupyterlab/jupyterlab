// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { INotebookModel, NotebookPanel } from '@jupyterlab/notebook';
import { NotebookSearchProvider } from '@jupyterlab/notebook';
import type { Context } from '@jupyterlab/docregistry';
import { NBTestUtils } from '@jupyterlab/notebook/lib/testutils';
import type { CodeEditor } from '@jupyterlab/codeeditor';
import { framePromise, signalToPromise } from '@jupyterlab/testing';
import * as utils from './utils';
import type { IReplaceOptions } from '@jupyterlab/documentsearch';
import {
  SearchDocumentModel,
  SearchDocumentView
} from '@jupyterlab/documentsearch';
import type { CodeCell, CodeCellModel, MarkdownCell } from '@jupyterlab/cells';
import { CellSearchProvider } from '@jupyterlab/cells';
import { Widget } from '@lumino/widgets';

/**
 * To avoid relying on ydoc passing the selections via server
 * (this test runs without a server for efficiency) we also set
 * selections on the model directly.
 */
async function setSelections(
  editor: CodeEditor.IEditor,
  selections: CodeEditor.ITextSelection[]
) {
  const promise = signalToPromise(editor.model.selections.changed);
  editor.setSelections(selections);
  editor.model.selections.set('main-selection', selections);
  await promise;
}

/**
 * Run the handler debounced on the notebook mode change. The debouncer
 * arms its timer one microtask after the mode changed.
 */
async function runDebouncedHandler() {
  await Promise.resolve();
  jest.advanceTimersByTime(0);
}

/**
 * Wait until the view shows the current state of its model.
 */
async function rendered(view: SearchDocumentView): Promise<void> {
  await framePromise();
  await view.renderPromise;
  await framePromise();
}

/**
 * Make a search that keeps checking cells throw instead of hanging: the loop
 * only awaits resolved promises, so the jest timeout cannot fire.
 */
function limitReadOnlyChecks(limit = 100): jest.SpyInstance {
  const isReadOnlyProvider = CellSearchProvider.prototype.isReadOnlyProvider;
  let calls = 0;
  return jest
    .spyOn(CellSearchProvider.prototype, 'isReadOnlyProvider')
    .mockImplementation(function (this: CellSearchProvider) {
      calls += 1;
      if (calls > limit) {
        throw new Error(`Checked ${limit} cells without finishing the search`);
      }
      return isReadOnlyProvider.call(this);
    });
}

class TestProvider extends NotebookSearchProvider {
  get cellChangeHandled(): Promise<void> {
    // ensure `_delayedActiveCellChangeHandler` fired
    jest.advanceTimersByTime(0);
    // ensure `_delayedActiveCellChangeHandler` has completed
    return this.delayedActiveCellChangeHandlerReady;
  }
}

jest.useFakeTimers();

describe('@jupyterlab/notebook', () => {
  describe('NotebookSearchProvider', () => {
    let context: Context<INotebookModel>;
    let panel: NotebookPanel;
    let provider: TestProvider;

    beforeEach(async () => {
      context = await NBTestUtils.createMockContext(false);
      panel = utils.createNotebookPanel(context);
      provider = new TestProvider(panel);
      panel.model!.sharedModel.insertCells(0, [
        { cell_type: 'markdown', source: 'test1 test2' },
        { cell_type: 'code', source: 'test3' }
      ]);
    });

    afterEach(() => {
      context.dispose();
    });

    describe('#matchesCount', () => {
      it('should return number of matches', async () => {
        await provider.startQuery(/test/, undefined);
        expect(provider.matchesCount).toBe(3);
      });

      it('should return number of matches in selected lines', async () => {
        panel.model!.sharedModel.deleteCellRange(0, 2);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1\ntest2\ntest3\ntest4\ntest5' }
        ]);
        panel.content.activeCellIndex = 0;
        panel.content.mode = 'edit';

        await provider.startQuery(/test/, { selection: true });
        expect(provider.matchesCount).toBe(5);
        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 1, column: 0 },
            end: { line: 2, column: 6 }
          }
        ]);
        expect(provider.matchesCount).toBe(3);
        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 1, column: 0 },
            end: { line: 1, column: 6 }
          }
        ]);
        expect(provider.matchesCount).toBe(2);
        await provider.endQuery();
      });
    });

    describe('#filtersChanged', () => {
      beforeEach(() => {
        panel.model!.sharedModel.deleteCellRange(0, 2);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test' },
          { cell_type: 'code', source: 'test' },
          { cell_type: 'code', source: 'test' }
        ]);
        panel.content.activeCellIndex = 0;
        panel.content.mode = 'command';
        // The handlers run on 0 ms timers and the tests wait for frames
        jest.useRealTimers();
      });

      afterEach(() => {
        jest.useFakeTimers();
      });

      it.each([0, 1, 2])(
        'should notify with the current match after collapsing selection to cell %i',
        async cellIndex => {
          await provider.startQuery(/test/, { selection: true });
          const selected = signalToPromise(provider.filtersChanged);
          panel.content.extendContiguousSelectionTo(2);
          await selected;
          await framePromise();
          expect(provider.matchesCount).toBe(3);

          const observed: { current: number | null; count: number | null }[] =
            [];
          provider.filtersChanged.connect(() => {
            observed.push({
              current: provider.currentMatchIndex,
              count: provider.matchesCount
            });
          });

          // Prompt clicks collapse the selection before changing the active cell.
          const collapsed = signalToPromise(provider.filtersChanged);
          panel.content.deselectAll();
          panel.content.activeCellIndex = cellIndex;
          await collapsed;
          await framePromise();

          expect(provider.currentMatchIndex).toBe(0);
          expect(observed.at(-1)).toEqual({ current: 0, count: 1 });
          expect(await provider.replaceCurrentMatch('replaced')).toBe(true);
          expect(
            panel.model!.cells.get(cellIndex).sharedModel.getSource()
          ).toBe('replaced');
          await provider.endQuery();
        }
      );

      it.each([0, 1, 2])(
        'should notify with the current match after the editor of cell %i takes focus',
        async cellIndex => {
          await provider.startQuery(/test/, { selection: true });
          const selected = signalToPromise(provider.filtersChanged);
          panel.content.extendContiguousSelectionTo(2);
          await selected;
          await framePromise();

          const observed: { current: number | null; count: number | null }[] =
            [];
          provider.filtersChanged.connect(() => {
            observed.push({
              current: provider.currentMatchIndex,
              count: provider.matchesCount
            });
          });

          // Focus in an editor activates its cell, then edit mode deselects
          // the selected cells one by one.
          const collapsed = signalToPromise(provider.filtersChanged);
          panel.content.activeCellIndex = cellIndex;
          panel.content.mode = 'edit';
          await collapsed;
          await framePromise();

          expect(provider.currentMatchIndex).toBe(0);
          expect(observed.at(-1)).toEqual({ current: 0, count: 1 });
          expect(await provider.replaceCurrentMatch('replaced')).toBe(true);
          expect(
            panel.model!.cells.get(cellIndex).sharedModel.getSource()
          ).toBe('replaced');
          await provider.endQuery();
        }
      );

      it('should notify with the current match after extending a line selection to cells', async () => {
        panel.model!.cells.get(0).sharedModel.setSource('abc\ntest');
        panel.model!.cells.get(1).sharedModel.setSource('');
        panel.content.mode = 'edit';
        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 0, column: 0 },
            end: { line: 0, column: 3 }
          }
        ]);
        await provider.startQuery(/test/, { selection: true });
        expect(provider.matchesCount).toBe(0);

        const observed: { current: number | null; count: number | null }[] = [];
        provider.filtersChanged.connect(() => {
          observed.push({
            current: provider.currentMatchIndex,
            count: provider.matchesCount
          });
        });

        // Shift-click on the prompt of the empty cell below
        const extended = signalToPromise(provider.filtersChanged);
        panel.content.mode = 'command';
        panel.content.extendContiguousSelectionTo(1);
        await extended;
        await framePromise();

        expect(provider.currentMatchIndex).toBe(0);
        expect(observed.at(-1)).toEqual({ current: 0, count: 1 });
        expect(await provider.replaceCurrentMatch('replaced')).toBe(true);
        expect(panel.model!.cells.get(0).sharedModel.getSource()).toBe(
          'abc\nreplaced'
        );
        await provider.endQuery();
      });
    });

    describe('#isReadOnly', () => {
      it('should be true in view-only mode', () => {
        panel.content.notebookConfig = {
          ...panel.content.notebookConfig,
          openReadOnlyInViewOnlyMode: true
        };
        context.model.readOnly = true;
        expect(provider.isReadOnly).toBe(true);
      });

      it('should be false for a read-only model outside view-only mode', () => {
        panel.content.notebookConfig = {
          ...panel.content.notebookConfig,
          openReadOnlyInViewOnlyMode: false
        };
        context.model.readOnly = true;
        expect(provider.isReadOnly).toBe(false);
      });
    });

    describe('#replaceableMatchesCount', () => {
      it('should count only matches which can be replaced', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1 test2' },
          { cell_type: 'code', source: 'test3', metadata: { editable: false } },
          { cell_type: 'code', source: 'x = 1' }
        ]);
        (panel.model!.cells.get(2) as CodeCellModel).outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['test4']
        });
        await provider.startQuery(/test\d/, { output: true });
        expect(provider.matchesCount).toBe(4);
        expect(provider.replaceableMatchesCount).toBe(2);
        await provider.endQuery();
      });
    });

    describe('#startQuery()', () => {
      it('should start from the first match of a cell below the active cell', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: '' },
          { cell_type: 'code', source: "print('test')" }
        ]);
        // The cursor of the cell stays after the text typed last
        panel.content.widgets[1].editor!.setCursorPosition({
          line: 0,
          column: 13
        });
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.endQuery();
      });
    });

    describe('#highlightNext()', () => {
      afterEach(() => {
        if (panel.isAttached) {
          Widget.detach(panel);
        }
        jest.useFakeTimers();
      });

      it('should not mark an escaped link for a match in a link destination', async () => {
        // A Markdown cell renders only in the document, on a real timer
        jest.useRealTimers();
        Widget.attach(panel, document.body);
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'markdown',
            source:
              'Get the [Paper [PDF]](https://example.com/paper.pdf). Write \\[name\\](file.pdf) to show the syntax.'
          }
        ]);
        const cell = panel.content.widgets[0] as MarkdownCell;
        while (!cell.renderer.node.textContent) {
          await framePromise();
        }
        await provider.startQuery(/pdf/i, undefined);

        // The second match is in the URL, which the rendered text hides
        await provider.highlightNext();
        expect(
          cell.renderer.node.querySelector('.jp-current-match')
        ).toBeNull();
      });

      it('should not mark a bracket in the link text for a match in the bracket that opens the link', async () => {
        // A Markdown cell renders only in the document, on a real timer
        jest.useRealTimers();
        Widget.attach(panel, document.body);
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'markdown',
            source: 'See [[1]](https://example.com/paper) for details.'
          }
        ]);
        const cell = panel.content.widgets[0] as MarkdownCell;
        while (!cell.renderer.node.textContent) {
          await framePromise();
        }

        // The first match is the bracket of the link, which the rendered
        // text hides
        await provider.startQuery(/\[/, undefined);
        expect(
          cell.renderer.node.querySelector('.jp-current-match')
        ).toBeNull();
      });

      it('should highlight next match', async () => {
        await provider.startQuery(/test/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(1);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(2);
        await provider.endQuery();
      });

      it('should loop back to first match', async () => {
        panel.content.activeCellIndex = 1;
        await provider.startQuery(/test/, undefined);
        expect(panel.content.activeCellIndex).toBe(1);
        expect(provider.currentMatchIndex).toBe(2);
        await provider.highlightNext();
        expect(panel.content.activeCellIndex).toBe(0);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.endQuery();
      });

      it('should loop back to first match when limited to single cell', async () => {
        panel.content.activeCellIndex = 0;
        panel.content.mode = 'command';
        await provider.startQuery(/test/, { selection: true });
        expect(panel.content.activeCellIndex).toBe(0);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(1);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(0);
        expect(panel.content.activeCellIndex).toBe(0);
        await provider.endQuery();
      });

      it('should loop back to first match in selected lines', async () => {
        panel.model!.sharedModel.deleteCellRange(0, 2);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1\ntest2\ntest3\ntest4\ntest5' }
        ]);
        panel.content.activeCellIndex = 0;
        panel.content.mode = 'edit';

        await provider.startQuery(/test/, { selection: true });
        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 1, column: 0 },
            end: { line: 2, column: 6 }
          }
        ]);
        expect(panel.content.activeCellIndex).toBe(0);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(1);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(2);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(0);
        await provider.endQuery();
      });

      it('should do nothing if there are no cells', async () => {
        await provider.startQuery(/test/, undefined);
        for (let _ of panel.model!.sharedModel.cells) {
          panel.model!.sharedModel.deleteCell(0);
        }
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(null);
        await provider.endQuery();
      });

      it('should flag all matches as read-only when cells are non-editable', async () => {
        panel.model!.sharedModel.deleteCellRange(
          0,
          panel.model!.sharedModel.cells.length
        );

        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'markdown',
            source: 'test1',
            metadata: { editable: false }
          },
          {
            cell_type: 'code',
            source: 'test2',
            metadata: { editable: false }
          }
        ]);

        panel.content.activeCellIndex = 0;
        panel.content.mode = 'edit';

        await provider.startQuery(/test/, {});

        expect(provider.currentMatchIndex).toBe(0);

        let match = await provider.highlightNext();
        expect(match?.readOnly).toBe(true);

        match = await provider.highlightNext();
        expect(match?.readOnly).toBe(true);

        // Loop back
        match = await provider.highlightNext();
        expect(match?.readOnly).toBe(true);

        await provider.endQuery();
      });
    });

    describe('#highlightPrevious()', () => {
      let readOnlyChecks: jest.SpyInstance;

      beforeEach(() => {
        readOnlyChecks = limitReadOnlyChecks();
      });

      afterEach(() => {
        readOnlyChecks.mockRestore();
      });

      it('should highlight previous match', async () => {
        panel.content.activeCellIndex = 1;
        await provider.startQuery(/tes/, undefined);
        expect(provider.currentMatchIndex).toBe(2);
        expect(panel.content.activeCellIndex).toBe(1);
        await provider.highlightPrevious();
        expect(panel.content.activeCellIndex).toBe(0);
        expect(provider.currentMatchIndex).toBe(1);
        await provider.highlightPrevious();
        expect(panel.content.activeCellIndex).toBe(0);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.endQuery();
      });

      it('should loop back to last match', async () => {
        await provider.startQuery(/test/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.highlightPrevious();
        expect(provider.currentMatchIndex).toBe(2);
        await provider.endQuery();
      });

      it('should go to previous cell if there is no current match in active cell', async () => {
        await provider.startQuery(/test/, undefined);
        await provider.highlightNext();
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(2);
        expect(panel.content.activeCellIndex).toBe(1);
        await provider.highlightPrevious();
        expect(panel.content.activeCellIndex).toBe(0);
        await provider.endQuery();
      });

      it('should skip read-only cells with `skipReadOnly`', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' },
          { cell_type: 'code', source: 'test2', metadata: { editable: false } },
          { cell_type: 'code', source: 'test3' }
        ]);
        panel.content.activeCellIndex = 2;
        await provider.startQuery(/test\d/, undefined);
        expect(provider.currentMatchIndex).toBe(2);

        await provider.highlightPrevious(true, { skipReadOnly: true });
        expect(panel.content.activeCellIndex).toBe(0);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.endQuery();
      });

      it('should skip output matches with `skipReadOnly`', async () => {
        const codeCell = panel.model!.cells.get(1) as CodeCellModel;
        codeCell.outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['test4 test5']
        });
        panel.content.activeCellIndex = 1;
        await provider.startQuery(/test\d/, { output: true });
        await provider.highlightNext();
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(4);
        expect(provider.getCurrentMatch()?.readOnly).toBe(true);

        await provider.highlightPrevious(true, { skipReadOnly: true });
        expect(provider.currentMatchIndex).toBe(2);
        expect(provider.getCurrentMatch()?.readOnly).toBe(false);
        const outputArea = (panel.content.widgets[1] as CodeCell).outputArea;
        expect(outputArea.node.querySelector('.jp-current-match')).toBeNull();
        await provider.endQuery();
      });
    });

    describe('#getCurrentMatch()', () => {
      it('should return the current match with its read-only flag', async () => {
        panel.model!.cells.get(1).setMetadata('editable', false);
        await provider.startQuery(/test\d/, undefined);
        expect(provider.getCurrentMatch()).toMatchObject({
          text: 'test1',
          readOnly: false
        });
        await provider.highlightNext();
        await provider.highlightNext();
        expect(provider.getCurrentMatch()).toMatchObject({
          text: 'test3',
          readOnly: true
        });
        await provider.endQuery();
      });

      it('should not fail after the cell with the current match is deleted', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' },
          { cell_type: 'code', source: 'test2' }
        ]);
        panel.content.activeCellIndex = 1;
        await provider.startQuery(/test\d/, undefined);
        expect(provider.getCurrentMatch()?.text).toBe('test2');
        panel.model!.sharedModel.deleteCell(1);
        expect(provider.getCurrentMatch()).toBeUndefined();
        await provider.endQuery();
      });

      it('should flag matches in a read-only raw cell', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'raw', source: 'test1', metadata: { editable: false } },
          { cell_type: 'raw', source: 'test2' }
        ]);
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, undefined);
        expect(provider.getCurrentMatch()).toMatchObject({
          text: 'test1',
          readOnly: true
        });
        const match = await provider.highlightNext();
        expect(match).toMatchObject({ text: 'test2', readOnly: false });
        await provider.endQuery();
      });

      it('should update replace availability when the selected cell changes', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'x = 1' },
          { cell_type: 'code', source: 'test2' }
        ]);
        (panel.model!.cells.get(0) as CodeCellModel).outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['test1']
        });
        panel.content.mode = 'command';
        panel.content.activeCellIndex = 0;
        await provider.cellChangeHandled;
        const model = new SearchDocumentModel(provider, 0);
        await provider.startQuery(/test\d/, { output: true, selection: true });
        await model.highlightNext();
        expect(provider.getCurrentMatch()?.text).toBe('test1');
        expect(model.replaceEnabled).toBe(false);

        panel.content.activeCellIndex = 1;
        await provider.cellChangeHandled;
        expect(provider.getCurrentMatch()?.text).toBe('test2');
        expect(model.replaceEnabled).toBe(true);

        panel.content.activeCellIndex = 0;
        await provider.cellChangeHandled;
        expect(provider.getCurrentMatch()?.text).toBe('test1');
        expect(model.replaceEnabled).toBe(false);
        model.dispose();
        await provider.endQuery();
      });
    });

    describe('#searchOnCellOutputs', () => {
      it('should highlight all matches in code and output cells, and cycle through them correctly', async () => {
        const codeCell = panel.model!.cells.get(1) as CodeCellModel;
        codeCell.setMetadata('editable', false);
        codeCell.sharedModel.setSource('print("code1 code2")');
        codeCell.outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['code1 code2']
        });

        await provider.startQuery(/code/, { output: true });
        expect(provider.matchesCount).toBe(4); // 2 in code + 2 in output
        expect(provider.currentMatchIndex).toBe(0);

        for (let i = 1; i < 4; i++) {
          const match = await provider.highlightNext();
          expect(provider.currentMatchIndex).toBe(i);
          expect(match?.readOnly).toBeTruthy();
        }

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(0);

        for (let i = 3; i > 0; i--) {
          const match = await provider.highlightPrevious();
          expect(provider.currentMatchIndex).toBe(i);
          expect(match?.readOnly).toBeTruthy();
        }

        await provider.endQuery();
      });

      it('should handle no matches gracefully', async () => {
        const codeCell = panel.model!.cells.get(1) as CodeCellModel;
        codeCell.sharedModel.setSource('code1 code2');
        codeCell.outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['code3 code4']
        });

        await provider.startQuery(/notfound/, { output: true });
        expect(provider.matchesCount).toBe(0);
        expect(provider.currentMatchIndex).toBe(null);

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(null);

        await provider.endQuery();
      });

      it('should find matches only in outputs', async () => {
        const codeCell = panel.model!.cells.get(1) as CodeCellModel;
        codeCell.sharedModel.setSource('xyz xyz');
        codeCell.outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['code']
        });

        await provider.startQuery(/code/, { output: true });
        expect(provider.matchesCount).toBe(1);
        expect(provider.currentMatchIndex).toBe(0);

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(0);

        await provider.highlightPrevious();
        expect(provider.currentMatchIndex).toBe(0);

        await provider.endQuery();
      });

      it('should highlight matches across multiple code and markdown cells including their outputs', async () => {
        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'code',
            source: 'print("cell0 line1")\nprint("cell0 line2")'
          },
          {
            cell_type: 'code',
            source: 'print("cell1 line1")\nprint("cell1 line2")',
            metadata: { editable: false }
          },
          {
            cell_type: 'markdown',
            source: 'This is cell2 line1\nThis is cell2 line2'
          }
        ]);

        const c0 = panel.model!.cells.get(0) as CodeCellModel;
        c0.outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['cell0 line1\ncell0 line2']
        });

        const c1 = panel.model!.cells.get(1) as CodeCellModel;
        c1.outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['cell1 line1\ncell1 line2']
        });

        await provider.startQuery(/cell.? line.?/, { output: true });
        expect(provider.matchesCount).toBe(10); // 4 in codeCell + 4 in codeCellOutput + 2 in markdownCell
        expect(provider.currentMatchIndex).toBe(0);

        // First cell
        for (let i = 1; i < 2; i++) {
          const match = await provider.highlightNext();
          expect(provider.currentMatchIndex).toBe(i);
          expect(match?.readOnly).toBeFalsy();
        }

        //First cell output
        for (let i = 2; i < 4; i++) {
          const match = await provider.highlightNext();
          expect(provider.currentMatchIndex).toBe(i);
          expect(match?.readOnly).toBeTruthy();
        }

        //Second cell and its output
        for (let i = 4; i < 8; i++) {
          const match = await provider.highlightNext();
          expect(provider.currentMatchIndex).toBe(i);
          expect(match?.readOnly).toBeTruthy();
        }

        //Markdown cell
        for (let i = 8; i < 10; i++) {
          const match = await provider.highlightNext();
          expect(provider.currentMatchIndex).toBe(i);
          expect(match?.readOnly).toBeFalsy();
        }

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(0);

        for (let i = 9; i >= 0; i--) {
          await provider.highlightPrevious();
          expect(provider.currentMatchIndex).toBe(i);
        }
        await provider.endQuery();
      });

      it('should handle empty code cells and outputs', async () => {
        const codeCell = panel.model!.cells.get(1) as CodeCellModel;
        codeCell.sharedModel.setSource('');
        codeCell.outputs.clear();

        await provider.startQuery(/anything/, { output: true });
        expect(provider.matchesCount).toBe(0);
        expect(provider.currentMatchIndex).toBe(null);

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(null);

        await provider.endQuery();
      });

      it('should highlight output matches past the end of the cell source', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' }
        ]);
        (panel.model!.cells.get(0) as CodeCellModel).outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['test2 test3']
        });
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, { output: true });
        expect(provider.currentMatchIndex).toBe(0);

        await provider.highlightNext();
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(2);
        expect(provider.getCurrentMatch()).toMatchObject({
          text: 'test3',
          position: 6
        });

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(0);
        await provider.highlightPrevious();
        expect(provider.currentMatchIndex).toBe(2);
        await provider.endQuery();
      });
    });

    describe('#replaceCurrentMatch()', () => {
      let readOnlyChecks: jest.SpyInstance;

      beforeEach(() => {
        readOnlyChecks = limitReadOnlyChecks();
      });

      afterEach(() => {
        readOnlyChecks.mockRestore();
        if (panel.isAttached) {
          Widget.detach(panel);
        }
        jest.useFakeTimers();
      });

      it('should replace with a shorter text and highlight next', async () => {
        await provider.startQuery(/test\d/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        let replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(true);
        const source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('bar test2');
        expect(provider.currentMatchIndex).toBe(0);
      });

      it('should start in the middle of a code cell, replace, and highlight next', async () => {
        panel.model!.sharedModel.deleteCellRange(0, 2);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1 test2 test3' }
        ]);
        panel.content.activeCellIndex = 0;
        await provider.cellChangeHandled;
        panel.content.mode = 'edit';

        // Pick the spot before the second element.
        await panel.content.activeCell!.editor!.setCursorPosition({
          line: 0,
          column: 'test1 '.length
        });

        await provider.startQuery(/test\d/, { selection: true });

        expect(provider.currentMatchIndex).toBe(1);
        let replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(true);
        const source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1 bar test3');
        expect(provider.currentMatchIndex).toBe(1);
      });

      it('should substitute groups in regular expressions', async () => {
        await provider.startQuery(/test(\d)/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(1);
        let replaced = await provider.replaceCurrentMatch(
          '$1st_bar (was $&)',
          false,
          { regularExpression: true }
        );
        expect(replaced).toBe(true);
        const source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1 2st_bar (was test2)');
      });

      it('should not substitute if regular expression toggle is off', async () => {
        await provider.startQuery(/test(\d)/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        let replaced = await provider.replaceCurrentMatch(
          '$1st_bar (was $&)',
          false,
          { regularExpression: false }
        );
        expect(replaced).toBe(true);
        const source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('$1st_bar (was $&) test2');
      });

      it('should replace with a longer text and highlight next', async () => {
        await provider.startQuery(/test\d/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        let replaced = await provider.replaceCurrentMatch('rabarbar');
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('rabarbar test2');
        expect(provider.currentMatchIndex).toBe(0);

        replaced = await provider.replaceCurrentMatch('rabarbar');
        expect(replaced).toBe(true);
        source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('rabarbar rabarbar');
        expect(provider.currentMatchIndex).toBe(0);

        replaced = await provider.replaceCurrentMatch('rabarbar');
        expect(replaced).toBe(true);
        source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('rabarbar');
        expect(provider.currentMatchIndex).toBe(null);
      });

      it('should not replace the current match in a read-only cell', async () => {
        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'markdown',
            source: 'test1',
            metadata: { editable: false }
          },
          { cell_type: 'code', source: 'test2', metadata: { editable: false } }
        ]);

        await provider.startQuery(/test\d/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        let replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(false);
        const source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1');

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(1);
        replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(false);
        const source1 = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source1).toBe('test2');

        await provider.highlightNext();
        expect(provider.currentMatchIndex).toBe(2);
        replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(true);
        const source2 = panel.model!.cells.get(2).sharedModel.getSource();
        expect(source2).toBe('bar test2');
      });

      it('should not freeze when cycling replace with a read-only last cell', async () => {
        // Setup: clear default cells and add editable cell + readonly cell
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1 test2' },
          {
            cell_type: 'code',
            source: 'test3',
            metadata: { editable: false }
          }
        ]);

        await provider.startQuery(/test\d/, undefined);
        expect(provider.matchesCount).toBe(3);
        expect(provider.currentMatchIndex).toBe(0);

        // Replace first match in editable cell
        let replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(true);
        expect(provider.currentMatchIndex).toBe(0);

        // Replace second match in editable cell - this should not hang
        // even though the next cell is readonly and looping is enabled
        replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(true);

        // The readonly cell's source should be unchanged
        const readonlySource = panel
          .model!.cells.get(1)
          .sharedModel.getSource();
        expect(readonlySource).toBe('test3');
      });

      it('should not freeze when the only match left is in a read-only cell above', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1', metadata: { editable: false } },
          { cell_type: 'code', source: 'test2' }
        ]);
        panel.content.activeCellIndex = 1;
        await provider.startQuery(/test\d/, undefined);
        expect(provider.currentMatchIndex).toBe(1);

        const replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(true);
        expect(provider.currentMatchIndex).toBe(null);
        const source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1');
      });

      it('should not skip a match when a read-only Markdown cell is active', async () => {
        panel.content.notebookConfig = {
          ...panel.content.notebookConfig,
          showEditorForReadOnlyMarkdown: false
        };
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'markdown',
            source: 'notes',
            metadata: { editable: false }
          },
          { cell_type: 'code', source: 'test1 test2 test3' }
        ]);
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, undefined);
        expect(provider.getCurrentMatch()?.text).toBe('test1');

        await provider.replaceCurrentMatch('bar');
        expect(provider.getCurrentMatch()?.text).toBe('test2');
      });

      it('should move to the first match of the next Markdown cell', async () => {
        // A Markdown cell renders only in the document, on a real timer
        jest.useRealTimers();
        Widget.attach(panel, document.body);
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' },
          { cell_type: 'markdown', source: 'test2 test3' }
        ]);
        const markdownCell = panel.content.widgets[1] as MarkdownCell;
        while (!markdownCell.renderer.node.textContent) {
          await framePromise();
        }
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, undefined);
        expect(provider.getCurrentMatch()?.text).toBe('test1');

        await provider.replaceCurrentMatch('bar');
        expect(provider.getCurrentMatch()?.text).toBe('test2');
      });

      it('should not freeze when replacing after only read-only matches are left', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' },
          { cell_type: 'code', source: 'test2', metadata: { editable: false } }
        ]);
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, undefined);
        await provider.replaceAllMatches('bar');

        const replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(false);
        const source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('test2');
      });

      it('should move past read-only cells to the next match', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' },
          { cell_type: 'code', source: 'test2', metadata: { editable: false } },
          { cell_type: 'code', source: 'test3' }
        ]);
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, undefined);

        await provider.replaceCurrentMatch('bar');
        expect(panel.content.activeCellIndex).toBe(2);
        expect(provider.currentMatchIndex).toBe(1);
        expect(provider.getCurrentMatch()?.readOnly).toBe(false);
      });

      it('should move past output matches to the next match', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' },
          { cell_type: 'code', source: 'x = 1' },
          { cell_type: 'code', source: 'test3' }
        ]);
        (panel.model!.cells.get(1) as CodeCellModel).outputs.add({
          name: 'stdout',
          output_type: 'stream',
          text: ['test2']
        });
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, { output: true });
        expect(provider.matchesCount).toBe(3);

        await provider.replaceCurrentMatch('bar');
        expect(panel.content.activeCellIndex).toBe(2);
        expect(provider.currentMatchIndex).toBe(1);
        expect(provider.getCurrentMatch()?.readOnly).toBe(false);
      });

      it('should not wrap to the first cell when looping is disabled', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1' },
          { cell_type: 'code', source: 'test2' },
          { cell_type: 'code', source: 'test3', metadata: { editable: false } }
        ]);
        panel.content.activeCellIndex = 1;
        await provider.startQuery(/test\d/, undefined);
        expect(provider.currentMatchIndex).toBe(1);

        await provider.replaceCurrentMatch('bar', false);
        expect(provider.currentMatchIndex).toBe(null);
        expect(panel.content.activeCellIndex).toBe(1);
      });

      it('should not replace the current match in a read-only raw cell', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'raw', source: 'test1', metadata: { editable: false } }
        ]);
        panel.content.activeCellIndex = 0;
        await provider.startQuery(/test\d/, undefined);

        const replaced = await provider.replaceCurrentMatch('bar');
        expect(replaced).toBe(false);
        const source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1');
      });

      it('should not unrender an active markdown cell when replacing a match in another cell', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'markdown', source: 'active markdown cell' },
          { cell_type: 'code', source: 'target match' }
        ]);
        const mdCell = panel.content.widgets[0] as MarkdownCell;
        mdCell.rendered = true;
        panel.content.activeCellIndex = 0;
        await provider.cellChangeHandled;

        await provider.startQuery(/target/, undefined);
        expect(provider.currentMatchIndex).toBe(0);
        expect(mdCell.rendered).toBe(true);

        const replaced = await provider.replaceCurrentMatch('replaced');
        expect(replaced).toBe(true);
        expect(mdCell.rendered).toBe(true);
      });
    });

    describe('#replaceAllMatches()', () => {
      it('should replace all occurrences across cells', async () => {
        await provider.startQuery(/test\d/, undefined);
        await provider.highlightNext();
        const replaced = await provider.replaceAllMatches('test0');
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test0 test0');
        source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('test0');
        expect(provider.currentMatchIndex).toBe(null);
      });

      it('should only replace within first cell', async () => {
        await provider.startQuery(/test/, { selection: true });
        panel.content.mode = 'command';
        panel.content.activeCellIndex = 0;
        await provider.cellChangeHandled;
        expect(provider.currentMatchIndex).toBe(0);
        const replaced = await provider.replaceAllMatches('bar');
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('bar1 bar2');
        source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('test3');
        await provider.endQuery();
      });

      it('should only replace within second cell', async () => {
        await provider.startQuery(/test/, { selection: true });
        panel.content.mode = 'command';
        panel.content.activeCellIndex = 1;
        await provider.cellChangeHandled;
        const replaced = await provider.replaceAllMatches('bar');
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1 test2');
        source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('bar3');
        await provider.endQuery();
      });

      it('should only replace within selected lines', async () => {
        panel.model!.sharedModel.deleteCellRange(0, 2);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1\ntest2\ntest3\ntest4\ntest5' }
        ]);
        panel.content.activeCellIndex = 0;
        panel.content.mode = 'edit';

        await provider.startQuery(/test/, { selection: true });
        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 1, column: 0 },
            end: { line: 2, column: 6 }
          }
        ]);
        const replaced = await provider.replaceAllMatches('bar');
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1\nbar2\nbar3\nbar4\ntest5');
        await provider.endQuery();
      });

      it('should not replace all matches in read-only cells', async () => {
        panel.model!.sharedModel.insertCells(2, [
          {
            cell_type: 'markdown',
            source: 'test1 test2',
            metadata: { editable: false }
          },
          {
            cell_type: 'code',
            source: 'test1 test2 test3',
            metadata: { editable: false }
          }
        ]);
        await provider.startQuery(/test\d/, undefined);
        await provider.highlightNext();
        const replaced = await provider.replaceAllMatches('test0');
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test0 test0');
        source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('test0');
        source = panel.model!.cells.get(2).sharedModel.getSource();
        expect(source).toBe('test1 test2');
        source = panel.model!.cells.get(3).sharedModel.getSource();
        expect(source).toBe('test1 test2 test3');
        expect(provider.currentMatchIndex).toBe(null);
      });

      it('should not replace all matches in a read-only raw cell', async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'raw',
            source: 'test1 test2',
            metadata: { editable: false }
          },
          { cell_type: 'raw', source: 'test3' }
        ]);
        await provider.startQuery(/test\d/, undefined);

        const replaced = await provider.replaceAllMatches('bar');
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('test1 test2');
        source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('bar');
      });

      it('should replace all matches using regex', async () => {
        panel.model!.sharedModel.insertCells(0, [
          {
            cell_type: 'markdown',
            source: 'a=123',
            metadata: { editable: true }
          },
          {
            cell_type: 'code',
            source: 'a=123\nb=234'
          }
        ]);
        const replaceOptions: IReplaceOptions = {
          regularExpression: true
        };

        await provider.startQuery(/(\d+)/, undefined);
        await provider.highlightNext();
        const replaced = await provider.replaceAllMatches(
          '$1+1',
          replaceOptions
        );
        expect(replaced).toBe(true);
        let source = panel.model!.cells.get(0).sharedModel.getSource();
        expect(source).toBe('a=123+1');
        source = panel.model!.cells.get(1).sharedModel.getSource();
        expect(source).toBe('a=123+1\nb=234+1');
        expect(provider.currentMatchIndex).toBe(null);
      });
    });

    describe('#getFilters()', () => {
      let overlay: HTMLDivElement;
      let searchInput: HTMLTextAreaElement;

      beforeEach(() => {
        // Stand-in for the search overlay which takes focus on Ctrl+F.
        overlay = document.createElement('div');
        overlay.className = 'jp-DocumentSearch-overlay';
        searchInput = document.createElement('textarea');
        overlay.appendChild(searchInput);
        document.body.appendChild(overlay);

        panel.model!.sharedModel.deleteCellRange(0, 2);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1\ntest2\ntest3' }
        ]);
      });

      afterEach(() => {
        overlay.remove();
      });

      async function selectFirstLine() {
        panel.content.activeCellIndex = 0;
        panel.content.mode = 'edit';
        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 0, column: 0 },
            end: { line: 0, column: 5 }
          }
        ]);
      }

      it('should keep line selection when search overlay takes focus', async () => {
        await selectFirstLine();
        expect(provider.getFilters().selection.title).toContain('Line');

        // The handler deferred on entering the edit mode has not run yet;
        // switching to command mode now must not reset the filter to cell
        // mode once the timers run.
        searchInput.focus();
        panel.content.mode = 'command';
        await runDebouncedHandler();

        expect(provider.getFilters().selection.title).toContain('Line');
        expect(provider.getSelectionState()).toBe('single');
      });

      it('should switch to cell selection when leaving edit mode', async () => {
        await provider.startQuery(/test/, { selection: true });
        await selectFirstLine();
        await runDebouncedHandler();
        expect(provider.getFilters().selection.title).toContain('Line');

        // Focus stays in the notebook, so this is a user leaving the edit mode.
        panel.content.mode = 'command';
        await runDebouncedHandler();

        expect(provider.getFilters().selection.title).toContain('Cell');
        await provider.endQuery();
      });

      it('should report the correct selected-cell count when provider is created with two cells already selected', () => {
        // Arrange: put the notebook in command mode and select both cells
        // before the search provider is instantiated, mimicking the
        // user workflow: Shift+Up selects cells → Ctrl+F opens search.
        panel.content.mode = 'command';
        panel.content.activeCellIndex = 1;
        panel.content.select(panel.content.widgets[0]);
        panel.content.select(panel.content.widgets[1]);

        // Act: create a fresh provider now that the selection is in place.
        const freshProvider = new NotebookSearchProvider(panel);
        const filters = freshProvider.getFilters();

        // Assert: both cells must be counted immediately, with no signal needed.
        expect(filters['selection'].title).toBe('Search in 2 Selected Cells');

        freshProvider.dispose();
      });
    });

    describe('#getSelectionState()', () => {
      it('should reflect cell selection state in command mode', async () => {
        panel.content.mode = 'command';
        panel.content.activeCellIndex = 0;
        let state = provider.getSelectionState();
        // Currently it is impossible to select a single cell (a cell is always
        // active; while this can be seen as always having a selected cell, this
        // is not deemed useful for this feature).
        expect(state).toBe('none');
        panel.content.select(panel.content.widgets[0]);
        await signalToPromise(provider.filtersChanged);
        panel.content.select(panel.content.widgets[1]);
        await signalToPromise(provider.filtersChanged);
        state = provider.getSelectionState();
        expect(state).toBe('multiple');
      });

      it('should reflect line selection state in edit mode', async () => {
        panel.model!.sharedModel.deleteCellRange(0, 2);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1\ntest2\ntest3\ntest4\ntest5' }
        ]);
        panel.content.activeCellIndex = 0;
        panel.content.mode = 'edit';
        let state = provider.getSelectionState();
        expect(state).toBe('none');

        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 1, column: 0 },
            end: { line: 2, column: 6 }
          }
        ]);
        state = provider.getSelectionState();
        expect(state).toBe('multiple');

        await setSelections(panel.content.activeCell!.editor!, [
          {
            uuid: 'main-selection',
            start: { line: 1, column: 0 },
            end: { line: 1, column: 5 }
          }
        ]);
        state = provider.getSelectionState();
        expect(state).toBe('single');
      });
    });

    describe('#stateChanged', () => {
      let model: SearchDocumentModel;
      let view: SearchDocumentView;

      /**
       * Whether the Replace and Replace All buttons are disabled.
       */
      const disabledButtons = () =>
        Array.from(
          view.node.querySelectorAll<HTMLButtonElement>(
            '.jp-DocumentSearch-replace-button-wrapper'
          ),
          button => button.disabled
        );

      beforeEach(async () => {
        panel.model!.sharedModel.deleteCellRange(0, panel.model!.cells.length);
        panel.model!.sharedModel.insertCells(0, [
          { cell_type: 'code', source: 'test1 test2' }
        ]);
        // The search box debounces the search and renders on timers
        jest.useRealTimers();
        model = new SearchDocumentModel(provider, 0);
        view = new SearchDocumentView(model);
        Widget.attach(view, document.body);
        view.showReplace();
        model.searchExpression = 'test';
        await signalToPromise(model.stateChanged);
        await rendered(view);
      });

      afterEach(() => {
        view.dispose();
        model.dispose();
        jest.useFakeTimers();
      });

      it('should update the replace buttons when a cell becomes read-only or editable', async () => {
        const cell = panel.model!.cells.get(0);
        expect(disabledButtons()).toEqual([false, false]);

        cell.setMetadata('editable', false);
        await signalToPromise(model.stateChanged);
        await rendered(view);
        expect(disabledButtons()).toEqual([true, true]);

        cell.deleteMetadata('editable');
        await signalToPromise(model.stateChanged);
        await rendered(view);
        expect(disabledButtons()).toEqual([false, false]);
      });
    });
  });
});
