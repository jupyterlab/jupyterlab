// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
/* eslint-disable @typescript-eslint/no-explicit-any */

import type {
  ISessionContext,
  ISessionContextDialogs
} from '@jupyterlab/apputils';
import {
  Clipboard,
  Dialog,
  showDialog,
  SystemClipboard
} from '@jupyterlab/apputils';
import type { Cell, ICellModel, ICodeCellModel } from '@jupyterlab/cells';
import {
  CodeCell,
  CodeCellModel,
  isMarkdownCellModel,
  isRawCellModel,
  MarkdownCell
} from '@jupyterlab/cells';
import { Notification } from '@jupyterlab/apputils';
import { signalToPromise } from '@jupyterlab/coreutils';
import * as nbformat from '@jupyterlab/nbformat';
import type { Kernel, KernelMessage } from '@jupyterlab/services';
import type { ISharedAttachmentsCell } from '@jupyter/ydoc';
import type { YNotebook } from '@jupyter/ydoc';
import type { ITranslator, TranslationBundle } from '@jupyterlab/translation';
import { nullTranslator } from '@jupyterlab/translation';
import { ArrayExt, every, findIndex } from '@lumino/algorithm';
import type { JSONObject } from '@lumino/coreutils';
import { JSONExt } from '@lumino/coreutils';
import type { ISignal } from '@lumino/signaling';
import { Signal } from '@lumino/signaling';
import * as React from 'react';
import { runCell as defaultRunCell } from './cellexecutor';
import type { INotebookModel } from './model';
import type { Notebook, StaticNotebook } from './widget';
import type { NotebookWindowedLayout } from './windowing';
import type { INotebookCellExecutor } from './tokens';
import { setUserTrust } from './usertrust';

/**
 * The mimetype used for Jupyter cell data.
 */
const JUPYTER_CELL_MIME = 'application/vnd.jupyter.cells';

export class KernelError extends Error {
  /**
   * Exception name
   */
  readonly errorName: string;
  /**
   * Exception value
   */
  readonly errorValue: string;
  /**
   * Traceback
   */
  readonly traceback: string[];

  /**
   * Construct the kernel error.
   */
  constructor(content: KernelMessage.IExecuteReplyMsg['content']) {
    const errorContent = content as KernelMessage.IReplyErrorContent;
    const errorName = errorContent.ename;
    const errorValue = errorContent.evalue;
    super(`KernelReplyNotOK: ${errorName} ${errorValue}`);

    this.errorName = errorName;
    this.errorValue = errorValue;
    this.traceback = errorContent.traceback;
    Object.setPrototypeOf(this, KernelError.prototype);
  }
}

/**
 * A collection of actions that run against notebooks.
 *
 * #### Notes
 * All of the actions are a no-op if there is no model on the notebook.
 * The actions set the widget `mode` to `'command'` unless otherwise specified.
 * The actions will preserve the selection on the notebook widget unless
 * otherwise specified.
 */
export class NotebookActions {
  /**
   * A signal that emits whenever a cell completes execution.
   */
  static get executed(): ISignal<
    any,
    {
      notebook: Notebook;
      cell: Cell;
      success: boolean;
      error?: KernelError | null;
    }
  > {
    return Private.executed;
  }

  /**
   * A signal that emits whenever a cell execution is scheduled.
   */
  static get executionScheduled(): ISignal<
    any,
    { notebook: Notebook; cell: Cell }
  > {
    return Private.executionScheduled;
  }

  /**
   * A signal that emits when one notebook's cells are all executed.
   */
  static get selectionExecuted(): ISignal<
    any,
    { notebook: Notebook; lastCell: Cell }
  > {
    return Private.selectionExecuted;
  }

  /**
   * A signal that emits when a cell's output is cleared.
   */
  static get outputCleared(): ISignal<any, { notebook: Notebook; cell: Cell }> {
    return Private.outputCleared;
  }

  /**
   * A private constructor for the `NotebookActions` class.
   *
   * #### Notes
   * This class can never be instantiated. Its static member `executed` will be
   * merged with the `NotebookActions` namespace. The reason it exists as a
   * standalone class is because at run time, the `Private.executed` variable
   * does not yet exist, so it needs to be referenced via a getter.
   */
  private constructor() {
    // Intentionally empty.
  }
}

/**
 * A namespace for `NotebookActions` static methods.
 */
export namespace NotebookActions {
  const READ_ONLY_ACTION_AUTO_CLOSE = 5000;

  function notifySplitReadOnlyAction(translator?: ITranslator): void {
    const trans = (translator ?? nullTranslator).load('jupyterlab');
    Notification.error(trans.__('The cell is read-only and cannot be split.'), {
      autoClose: READ_ONLY_ACTION_AUTO_CLOSE
    });
  }

  function notifyMergeReadOnlyAction(translator?: ITranslator): void {
    const trans = (translator ?? nullTranslator).load('jupyterlab');
    Notification.error(
      trans.__('The cell is read-only and cannot be merged.'),
      {
        autoClose: READ_ONLY_ACTION_AUTO_CLOSE
      }
    );
  }

  /**
   * Split the active cell into two or more cells.
   *
   * @param notebook The target notebook widget.
   *
   * @param translator - Application translator.
   *
   * #### Notes
   * It will preserve the existing mode.
   * The last cell will be activated if no selection is found.
   * If text was selected, the cell containing the selection will
   * be activated.
   * The existing selection will be cleared.
   * The activated cell will have focus and the cursor will
   * remain in the initial position.
   * The leading whitespace in the second cell will be removed.
   * If there is no content, two empty cells will be created.
   * Both cells will have the same type as the original cell.
   * This action can be undone.
   * The original cell is preserved to maintain kernel connections.
   */
  export function splitCell(
    notebook: Notebook,
    translator?: ITranslator
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    if (notebook.activeCell.model.getMetadata('editable') === false) {
      notifySplitReadOnlyAction(translator);
      return;
    }

    const state = Private.getState(notebook);
    // We force the notebook back in edit mode as splitting a cell
    // requires using the cursor position within a cell (aka it was recently in edit mode)
    // However the focus may be stolen if the action is triggered
    // from the menu entry; switching the notebook in command mode.
    notebook.mode = 'edit';

    notebook.deselectAll();

    const nbModel = notebook.model;
    const index = notebook.activeCellIndex;
    const child = notebook.widgets[index];
    const editor = child.editor;
    if (!editor) {
      // TODO
      return;
    }
    const selections = editor.getSelections();
    const orig = child.model.sharedModel.getSource();

    const offsets = [0];

    let start: number = -1;
    let end: number = -1;
    for (let i = 0; i < selections.length; i++) {
      // append start and end to handle selections
      // cursors will have same start and end
      start = editor.getOffsetAt(selections[i].start);
      end = editor.getOffsetAt(selections[i].end);
      if (start < end) {
        offsets.push(start);
        offsets.push(end);
      } else if (end < start) {
        offsets.push(end);
        offsets.push(start);
      } else {
        offsets.push(start);
      }
    }

    offsets.push(orig.length);

    const { cell_type, metadata } = child.model.sharedModel.toJSON();
    const baseMetadata = JSON.parse(JSON.stringify(metadata ?? {}));

    // If execution metadata is present but missing execute_reply (i.e., it is in running state),
    // remove execution metadata entirely for new cells
    if (
      cell_type === 'code' &&
      baseMetadata.execution &&
      baseMetadata.execution['iopub.execute_input'] &&
      !baseMetadata.execution['shell.execute_reply']
    ) {
      delete baseMetadata.execution;
    }

    // Create new cells for all content pieces EXCEPT the last one
    // The last piece will remain in the original cell to preserve kernel connection
    const newCells = offsets.slice(0, -2).map((offset, offsetIdx) => ({
      cell_type,
      metadata: JSON.parse(JSON.stringify(baseMetadata)),
      source: orig
        .slice(offset, offsets[offsetIdx + 1])
        .replace(/^\n+/, '')
        .replace(/\n+$/, ''),
      outputs: undefined
    }));

    // Prepare the content for the original cell (last piece)
    const lastPieceStart = offsets[offsets.length - 2];
    const lastPieceEnd = offsets[offsets.length - 1];
    const lastPieceContent = orig
      .slice(lastPieceStart, lastPieceEnd)
      .replace(/^\n+/, '')
      .replace(/\n+$/, '');

    nbModel.sharedModel.transact(() => {
      // Insert new cells above the current cell (if any)
      if (newCells.length > 0) {
        nbModel.sharedModel.insertCells(index, newCells);
      }

      // Update the original cell with the last piece of content
      child.model.sharedModel.setSource(lastPieceContent);
      // Mark cell as dirty if it is running
      if (child.model instanceof CodeCellModel) {
        const codeCellModel = child.model as CodeCellModel;
        if (codeCellModel.executionState === 'running') {
          codeCellModel.isDirty = true;
        }
      }
    });

    // If there was a selection, activate the cell containing the selection
    let targetCellIndex: number;

    if (start !== end) {
      // Find which piece contains the selection
      let selectionPieceIndex = 0;
      for (let i = 0; i < offsets.length - 1; i++) {
        if (start >= offsets[i] && start < offsets[i + 1]) {
          selectionPieceIndex = i;
          break;
        }
      }
      targetCellIndex = index + selectionPieceIndex;
    } else {
      // No selection, activate the original cell (now at the end)
      targetCellIndex = index + newCells.length;
    }

    notebook.activeCellIndex = targetCellIndex;
    notebook
      .scrollToItem(notebook.activeCellIndex)
      .then(() => {
        notebook.activeCell?.editor!.focus();
      })
      .catch(reason => {
        // no-op
      });

    void Private.handleState(notebook, state);
  }

  /**
   * Merge the selected cells.
   *
   * @param notebook - The target notebook widget.
   *
   * @param mergeAbove - If only one cell is selected, indicates whether to merge it
   *    with the cell above (true) or below (false, default).
   *
   * @param addExtraLine - Whether to add an extra newline between merged cell contents
   *    (true, default) or use only a single newline (false).
   *
   * @param translator - Application translator.
   *
   * #### Notes
   * The widget mode will be preserved.
   * If only one cell is selected and `mergeAbove` is true, the above cell will be selected.
   * If only one cell is selected and `mergeAbove` is false, the below cell will be selected.
   * If the active cell is a code cell, its outputs will be cleared.
   * This action can be undone.
   * The final cell will have the same type as the active cell.
   * If the active cell is a markdown cell, it will be unrendered.
   */
  export function mergeCells(
    notebook: Notebook,
    mergeAbove: boolean = false,
    addExtraLine: boolean = true,
    translator?: ITranslator
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);
    const toMerge: string[] = [];
    const toDelete: number[] = [];
    const model = notebook.model;
    const cells = model.cells;
    const primary = notebook.activeCell;
    const active = notebook.activeCellIndex;
    const toMergeIndexes: number[] = [];
    let hasReadOnlyCell = false;

    // Get the cells to merge.
    notebook.widgets.forEach((child, index) => {
      if (notebook.isSelectedOrActive(child)) {
        if (child.model.getMetadata('editable') === false) {
          hasReadOnlyCell = true;
          return;
        }
        toMergeIndexes.push(index);
        if (index !== active) {
          toDelete.push(index);
        }
      }
    });

    if (hasReadOnlyCell) {
      notifyMergeReadOnlyAction(translator);
      return;
    }

    // Check for only a single cell selected.
    if (toMergeIndexes.length === 1) {
      // Merge with the cell above when mergeAbove is true
      if (mergeAbove === true) {
        // Bail if it is the first cell.
        if (active === 0) {
          return;
        }
        if (
          notebook.widgets[active - 1].model.getMetadata('editable') === false
        ) {
          notifyMergeReadOnlyAction(translator);
          return;
        }
        // Otherwise merge with the previous cell.
        toMergeIndexes.unshift(active - 1);
        toDelete.push(active - 1);
      } else if (mergeAbove === false) {
        // Bail if it is the last cell.
        if (active === cells.length - 1) {
          return;
        }
        if (
          notebook.widgets[active + 1].model.getMetadata('editable') === false
        ) {
          notifyMergeReadOnlyAction(translator);
          return;
        }
        // Otherwise merge with the next cell.
        toMergeIndexes.push(active + 1);
        toDelete.push(active + 1);
      }
    }

    notebook.deselectAll();

    const primaryModel = primary.model.sharedModel;
    const { cell_type, metadata } = primaryModel.toJSON();
    if (primaryModel.cell_type === 'code') {
      // We can trust this cell because the outputs will be removed.
      metadata.trusted = true;
    }
    const attachments: nbformat.IAttachments = {};
    for (const index of toMergeIndexes) {
      const cellModel = cells.get(index);
      let source = cellModel.sharedModel.getSource();
      // Collect attachments if the cell is a markdown cell or a raw cell
      if (isRawCellModel(cellModel) || isMarkdownCellModel(cellModel)) {
        for (const key of cellModel.attachments.keys) {
          const bundle = cellModel.attachments.get(key)!.toJSON();
          const existing = attachments[key];
          if (existing === undefined) {
            attachments[key] = bundle;
          } else if (!JSONExt.deepEqual(existing, bundle)) {
            // Another cell already uses this name for a different attachment,
            // so give this one a new name and point its links at it.
            const newKey = Private.uniqueAttachmentKey(key, attachments);
            attachments[newKey] = bundle;
            source = Private.renameAttachmentReferences(source, key, newKey);
          }
        }
      }
      toMerge.push(source);
    }

    const newModel = {
      cell_type,
      metadata,
      source: toMerge.join(addExtraLine ? '\n\n' : '\n'),
      attachments:
        primaryModel.cell_type === 'markdown' ||
        primaryModel.cell_type === 'raw'
          ? attachments
          : undefined
    };

    // Detach kernel futures from cells about to be deleted so OutputArea.dispose()
    // does not terminate them - they stay live in kernel._futures for reconnection
    // after undo. Handlers are cleared by detachFuture() so the future no
    // longer holds references to the (soon-to-be-disposed) output area.
    const storedExecutions: Private.IStoredCellExecution[] = [];
    [active, ...toDelete].forEach(index => {
      const cell = notebook.widgets[index];
      if (!(cell instanceof CodeCell)) {
        return;
      }
      const stored = Private.captureExecution(cell);
      if (stored) {
        storedExecutions.push(stored);
      }
    });

    // Make the changes while preserving history.
    model.sharedModel.transact(() => {
      model.sharedModel.deleteCell(active);
      model.sharedModel.insertCell(active, newModel);
      toDelete
        .sort((a, b) => b - a)
        .forEach(index => {
          model.sharedModel.deleteCell(index);
        });
    });

    // Store execution context in the undo stack item so undo() can restore state.
    if (storedExecutions.length > 0) {
      const undoManager = (model.sharedModel as YNotebook).undoManager;
      const lastItem = undoManager.undoStack[undoManager.undoStack.length - 1];
      lastItem?.meta.set(Private.CELL_EXECUTION_META_KEY, storedExecutions);
      lastItem?.meta.set(Private.CELL_EXECUTION_SOURCE_META_KEY, 'merge');
    }

    // If the original cell is a markdown cell, make sure
    // the new cell is unrendered.
    if (primary instanceof MarkdownCell) {
      (notebook.activeCell as MarkdownCell).rendered = false;
    }

    void Private.handleState(notebook, state);
  }

  /**
   * Delete the selected cells.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The cell after the last selected cell will be activated.
   * It will add a code cell if all cells are deleted.
   * This action can be undone.
   */
  export function deleteCells(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    Private.deleteCells(notebook);
    void Private.handleState(notebook, state, true);
  }

  /**
   * Insert a new code cell above the active cell or in index 0 if the notebook is empty.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget mode will be preserved.
   * This action can be undone.
   * The existing selection will be cleared.
   * The new cell will the active cell.
   */
  export function insertAbove(notebook: Notebook): void {
    if (!notebook.model) {
      return;
    }

    const state = Private.getState(notebook);
    const model = notebook.model;

    const newIndex = notebook.activeCell ? notebook.activeCellIndex : 0;
    model.sharedModel.insertCell(newIndex, {
      cell_type: notebook.notebookConfig.defaultCell,
      metadata:
        notebook.notebookConfig.defaultCell === 'code'
          ? {
              // This is an empty cell created by user, thus is trusted
              trusted: true
            }
          : {}
    });
    // Make the newly inserted cell active.
    notebook.activeCellIndex = newIndex;

    notebook.deselectAll();
    void Private.handleState(notebook, state, true);
  }

  /**
   * Insert a new code cell below the active cell or in index 0 if the notebook is empty.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget mode will be preserved.
   * This action can be undone.
   * The existing selection will be cleared.
   * The new cell will be the active cell.
   */
  export function insertBelow(notebook: Notebook): void {
    if (!notebook.model) {
      return;
    }

    const state = Private.getState(notebook);
    const model = notebook.model;

    const newIndex = notebook.activeCell ? notebook.activeCellIndex + 1 : 0;
    model.sharedModel.insertCell(newIndex, {
      cell_type: notebook.notebookConfig.defaultCell,
      metadata:
        notebook.notebookConfig.defaultCell === 'code'
          ? {
              // This is an empty cell created by user, thus is trusted
              trusted: true
            }
          : {}
    });
    // Make the newly inserted cell active.
    notebook.activeCellIndex = newIndex;

    notebook.deselectAll();
    void Private.handleState(notebook, state, true);
  }

  function move(notebook: Notebook, shift: number): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    const firstIndex = notebook.widgets.findIndex(w =>
      notebook.isSelectedOrActive(w)
    );
    let lastIndex = notebook.widgets
      .slice(firstIndex + 1)
      .findIndex(w => !notebook.isSelectedOrActive(w));

    if (lastIndex >= 0) {
      lastIndex += firstIndex + 1;
    } else {
      lastIndex = notebook.model.cells.length;
    }

    const toIndex = shift > 0 ? lastIndex : firstIndex + shift;
    moveCells(notebook, firstIndex, toIndex, lastIndex - firstIndex);

    void Private.handleState(notebook, state, true);
  }

  /**
   * Move cells while preserving in-flight kernel futures.
   *
   * The underlying `jupyter-ydoc` `moveCells` implementation currently
   * serializes cells to JSON and recreates them via a delete + insert
   * transaction, which disposes any active kernel futures attached to the
   * old widgets. This wrapper detaches futures before the move and
   * reattaches them to the new widgets afterwards, and stores them in the
   * undo stack so that undoing the move also restores execution state.
   *
   * @param notebook - The target notebook.
   * @param from - Index of the first cell to move.
   * @param to - Target index (as passed to `notebook.moveCell`).
   * @param n - Number of cells to move.
   */
  export function moveCells(
    notebook: Notebook,
    from: number,
    to: number,
    n = 1
  ): void {
    if (!notebook.model) {
      return;
    }

    // Mirror `Notebook.moveCell`'s bounding/no-op logic so that we do not
    // capture futures or touch the undo stack when the move won't happen.
    // Otherwise we could attach execution metadata to an unrelated previous
    // undo item, corrupting subsequent undo behavior.
    const boundedTo = Math.min(
      notebook.model.cells.length - 1,
      Math.max(0, to)
    );
    if (boundedTo === from) {
      return;
    }

    // moveCells serializes cells to JSON and recreates widgets (delete+insert),
    // which would dispose any in-flight futures. Capture them first.
    const storedExecutions: Private.IStoredCellExecution[] = [];
    notebook.widgets.slice(from, from + n).forEach(child => {
      if (!(child instanceof CodeCell)) {
        return;
      }
      const stored = Private.captureExecution(child);
      if (stored) {
        storedExecutions.push(stored);
      }
    });

    notebook.moveCell(from, to, n);

    // Immediately reconnect futures to the newly created widgets.
    for (const stored of storedExecutions) {
      Private.restoreExecution(notebook, stored);
    }

    // Store in the undo stack so that undoing the move can also restore state.
    if (storedExecutions.length > 0) {
      const undoManager = (notebook.model.sharedModel as YNotebook).undoManager;
      const lastItem = undoManager.undoStack[undoManager.undoStack.length - 1];
      lastItem?.meta.set(Private.CELL_EXECUTION_META_KEY, storedExecutions);
      lastItem?.meta.set(Private.CELL_EXECUTION_SOURCE_META_KEY, 'move');
    }
  }

  /**
   * Move the selected cell(s) down.
   *
   * @param notebook = The target notebook widget.
   */
  export function moveDown(notebook: Notebook): void {
    move(notebook, 1);
  }

  /**
   * Move the selected cell(s) up.
   *
   * @param notebook - The target notebook widget.
   */
  export function moveUp(notebook: Notebook): void {
    move(notebook, -1);
  }

  /**
   * Change the selected cell type(s).
   *
   * @param notebook - The target notebook widget.
   * @param value - The target cell type.
   * @param translator - The application translator.
   *
   * #### Notes
   * It should preserve the widget mode.
   * This action can be undone.
   * The existing selection will be cleared.
   * Any cells converted to markdown will be unrendered.
   */
  export function changeCellType(
    notebook: Notebook,
    value: nbformat.CellType,
    translator?: ITranslator
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    Private.changeCellType(notebook, value, { translator });
    void Private.handleState(notebook, state);
  }

  /**
   * Run the selected cell(s).
   *
   * @param notebook - The target notebook widget.
   * @param sessionContext - The client session object.
   * @param sessionDialogs - The session dialogs.
   * @param translator - The application translator.
   *
   * #### Notes
   * The last selected cell will be activated, but not scrolled into view.
   * The existing selection will be cleared.
   * An execution error will prevent the remaining code cells from executing.
   * All markdown cells will be rendered.
   */
  export function run(
    notebook: Notebook,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    if (!notebook.model || !notebook.activeCell) {
      return Promise.resolve(false);
    }

    const state = Private.getState(notebook);
    const promise = Private.runSelected(
      notebook,
      sessionContext,
      sessionDialogs,
      translator
    );

    void Private.handleRunState(notebook, state);
    return promise;
  }

  /**
   * Run specified cells.
   *
   * @param notebook - The target notebook widget.
   * @param cells - The cells to run.
   * @param sessionContext - The client session object.
   * @param sessionDialogs - The session dialogs.
   * @param translator - The application translator.
   *
   * #### Notes
   * The existing selection will be preserved.
   * The mode will be changed to command.
   * An execution error will prevent the remaining code cells from executing.
   * All markdown cells will be rendered.
   */
  export function runCells(
    notebook: Notebook,
    cells: readonly Cell[],
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    if (!notebook.model) {
      return Promise.resolve(false);
    }

    const state = Private.getState(notebook);
    const promise = Private.runCells(
      notebook,
      cells,
      sessionContext,
      sessionDialogs,
      translator
    );

    void Private.handleRunState(notebook, state);
    return promise;
  }

  /**
   * Run the selected cell(s) and advance to the next cell.
   *
   * @param notebook - The target notebook widget.
   * @param sessionContext - The client session object.
   * @param sessionDialogs - The session dialogs.
   * @param translator - The application translator.
   *
   * #### Notes
   * The existing selection will be cleared.
   * The cell after the last selected cell will be activated and scrolled into view.
   * An execution error will prevent the remaining code cells from executing.
   * All markdown cells will be rendered.
   * If the last selected cell is the last cell, a new code cell
   * will be created in `'edit'` mode.  The new cell creation can be undone.
   */
  export async function runAndAdvance(
    notebook: Notebook,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    if (!notebook.model || !notebook.activeCell) {
      return Promise.resolve(false);
    }

    const state = Private.getState(notebook);
    const promise = Private.runSelected(
      notebook,
      sessionContext,
      sessionDialogs,
      translator
    );
    const model = notebook.model;

    if (notebook.activeCellIndex === notebook.widgets.length - 1) {
      // Do not use push here, as we want an widget insertion
      // to make sure no placeholder widget is rendered.
      model.sharedModel.insertCell(notebook.widgets.length, {
        cell_type: notebook.notebookConfig.defaultCell,
        metadata:
          notebook.notebookConfig.defaultCell === 'code'
            ? {
                // This is an empty cell created by user, thus is trusted
                trusted: true
              }
            : {}
      });
      notebook.activeCellIndex++;
      if (notebook.activeCell?.inViewport === false) {
        await signalToPromise(notebook.activeCell.inViewportChanged, 200).catch(
          () => {
            // no-op
          }
        );
      }
      notebook.mode = 'edit';
    } else {
      notebook.activeCellIndex++;
    }

    // If a cell is outside of viewport and scrolling is needed, the `smart`
    // logic in `handleRunState` will choose appropriate alignment, except
    // for the case of a small cell less than one viewport away for which it
    // would use the `auto` heuristic, for which we set the preferred alignment
    // to `center` as in most cases there will be space below and above a cell
    // that is smaller than (or approximately equal to) the viewport size.
    void Private.handleRunState(notebook, state, 'center');
    return promise;
  }

  /**
   * Run the selected cell(s) and insert a new code cell.
   *
   * @param notebook - The target notebook widget.
   * @param sessionContext - The client session object.
   * @param sessionDialogs - The session dialogs.
   * @param translator - The application translator.
   *
   * #### Notes
   * An execution error will prevent the remaining code cells from executing.
   * All markdown cells will be rendered.
   * The widget mode will be set to `'edit'` after running.
   * The existing selection will be cleared.
   * The cell insert can be undone.
   * The new cell will be scrolled into view.
   */
  export async function runAndInsert(
    notebook: Notebook,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    if (!notebook.model || !notebook.activeCell) {
      return Promise.resolve(false);
    }

    const state = Private.getState(notebook);
    const promise = Private.runSelected(
      notebook,
      sessionContext,
      sessionDialogs,
      translator
    );
    const model = notebook.model;
    model.sharedModel.insertCell(notebook.activeCellIndex + 1, {
      cell_type: notebook.notebookConfig.defaultCell,
      metadata:
        notebook.notebookConfig.defaultCell === 'code'
          ? {
              // This is an empty cell created by user, thus is trusted
              trusted: true
            }
          : {}
    });
    notebook.activeCellIndex++;
    if (notebook.activeCell?.inViewport === false) {
      await signalToPromise(notebook.activeCell.inViewportChanged, 200).catch(
        () => {
          // no-op
        }
      );
    }
    notebook.mode = 'edit';
    void Private.handleRunState(notebook, state, 'center');
    return promise;
  }

  /**
   * Run all of the cells in the notebook.
   *
   * @param notebook - The target notebook widget.
   * @param sessionContext - The client session object.
   * @param sessionDialogs - The session dialogs.
   * @param translator - The application translator.
   *
   * #### Notes
   * The existing selection will be cleared.
   * An execution error will prevent the remaining code cells from executing.
   * All markdown cells will be rendered.
   * The last cell in the notebook will be activated and scrolled into view.
   */
  export function runAll(
    notebook: Notebook,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    if (!notebook.model || !notebook.activeCell) {
      return Promise.resolve(false);
    }

    const state = Private.getState(notebook);
    const lastIndex = notebook.widgets.length;

    const promise = Private.runCells(
      notebook,
      notebook.widgets,
      sessionContext,
      sessionDialogs,
      translator
    );

    notebook.activeCellIndex = lastIndex;
    notebook.deselectAll();

    void Private.handleRunState(notebook, state);
    return promise;
  }

  export function renderAllMarkdown(notebook: Notebook): Promise<boolean> {
    if (!notebook.model || !notebook.activeCell) {
      return Promise.resolve(false);
    }
    const previousIndex = notebook.activeCellIndex;
    const state = Private.getState(notebook);
    notebook.widgets.forEach((child, index) => {
      if (child.model.type === 'markdown') {
        notebook.select(child);
        // This is to make sure that the activeCell
        // does not get executed
        notebook.activeCellIndex = index;
      }
    });
    if (notebook.activeCell.model.type !== 'markdown') {
      return Promise.resolve(true);
    }
    const promise = Private.runSelected(notebook);
    notebook.activeCellIndex = previousIndex;
    void Private.handleRunState(notebook, state);
    return promise;
  }

  /**
   * Run all of the cells before the currently active cell (exclusive).
   *
   * @param notebook - The target notebook widget.
   * @param sessionContext - The client session object.
   * @param sessionDialogs - The session dialogs.
   * @param translator - The application translator.
   *
   * #### Notes
   * The existing selection will be cleared.
   * An execution error will prevent the remaining code cells from executing.
   * All markdown cells will be rendered.
   * The currently active cell will remain selected.
   */
  export function runAllAbove(
    notebook: Notebook,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    const { activeCell, activeCellIndex, model } = notebook;

    if (!model || !activeCell || activeCellIndex < 1) {
      return Promise.resolve(false);
    }

    const state = Private.getState(notebook);

    const promise = Private.runCells(
      notebook,
      notebook.widgets.slice(0, notebook.activeCellIndex),
      sessionContext,
      sessionDialogs,
      translator
    );

    notebook.deselectAll();

    void Private.handleRunState(notebook, state);
    return promise;
  }

  /**
   * Run all of the cells after the currently active cell (inclusive).
   *
   * @param notebook - The target notebook widget.
   * @param sessionContext - The client session object.
   * @param sessionDialogs - The session dialogs.
   * @param translator - The application translator.
   *
   * #### Notes
   * The existing selection will be cleared.
   * An execution error will prevent the remaining code cells from executing.
   * All markdown cells will be rendered.
   * The last cell in the notebook will be activated and scrolled into view.
   */
  export function runAllBelow(
    notebook: Notebook,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    if (!notebook.model || !notebook.activeCell) {
      return Promise.resolve(false);
    }

    const state = Private.getState(notebook);
    const lastIndex = notebook.widgets.length;

    const promise = Private.runCells(
      notebook,
      notebook.widgets.slice(notebook.activeCellIndex),
      sessionContext,
      sessionDialogs,
      translator
    );

    notebook.activeCellIndex = lastIndex;
    notebook.deselectAll();

    void Private.handleRunState(notebook, state);
    return promise;
  }

  /**
   * Replaces the selection in the active cell of the notebook.
   *
   * @param notebook - The target notebook widget.
   * @param text - The text to replace the selection.
   */
  export function replaceSelection(notebook: Notebook, text: string): void {
    const cell = notebook.activeCell;
    if (!notebook.model || !cell?.editor || cell.readOnly) {
      return;
    }
    cell.editor.replaceSelection?.(text);
  }

  /**
   * Select the above the active cell.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget mode will be preserved.
   * This is a no-op if the first cell is the active cell.
   * This will skip any collapsed cells.
   * The existing selection will be cleared.
   */
  export function selectAbove(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    const footer = (notebook.layout as NotebookWindowedLayout).footer;
    if (footer && document.activeElement === footer.node) {
      footer.node.blur();
      notebook.mode = 'command';
      return;
    }

    if (notebook.activeCellIndex === 0) {
      return;
    }

    let possibleNextCellIndex = notebook.activeCellIndex - 1;

    // find first non hidden cell above current cell
    while (possibleNextCellIndex >= 0) {
      const possibleNextCell = notebook.widgets[possibleNextCellIndex];
      if (!possibleNextCell.inputHidden && !possibleNextCell.isHidden) {
        break;
      }
      possibleNextCellIndex -= 1;
    }

    const state = Private.getState(notebook);
    notebook.activeCellIndex = possibleNextCellIndex;
    notebook.deselectAll();
    void Private.handleState(notebook, state, true);
  }

  /**
   * Select the cell below the active cell.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget mode will be preserved.
   * This is a no-op if the last cell is the active cell.
   * This will skip any collapsed cells.
   * The existing selection will be cleared.
   */
  export function selectBelow(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    let maxCellIndex = notebook.widgets.length - 1;

    // Find last non-hidden cell
    while (
      notebook.widgets[maxCellIndex].isHidden ||
      notebook.widgets[maxCellIndex].inputHidden
    ) {
      maxCellIndex -= 1;
    }

    if (notebook.activeCellIndex === maxCellIndex) {
      const footer = (notebook.layout as NotebookWindowedLayout).footer;
      footer?.node.focus();
      return;
    }

    let possibleNextCellIndex = notebook.activeCellIndex + 1;

    // find first non hidden cell below current cell
    while (possibleNextCellIndex < maxCellIndex) {
      let possibleNextCell = notebook.widgets[possibleNextCellIndex];
      if (!possibleNextCell.inputHidden && !possibleNextCell.isHidden) {
        break;
      }
      possibleNextCellIndex += 1;
    }

    const state = Private.getState(notebook);
    notebook.activeCellIndex = possibleNextCellIndex;
    notebook.deselectAll();
    void Private.handleState(notebook, state, true);
  }

  /** Insert new heading of same level above active cell.
   *
   * @param notebook - The target notebook widget
   */
  export async function insertSameLevelHeadingAbove(
    notebook: Notebook
  ): Promise<void> {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    let headingLevel = Private.Headings.determineHeadingLevel(
      notebook.activeCell,
      notebook
    );
    if (headingLevel == -1) {
      await Private.Headings.insertHeadingAboveCellIndex(0, 1, notebook);
    } else {
      await Private.Headings.insertHeadingAboveCellIndex(
        notebook.activeCellIndex!,
        headingLevel,
        notebook
      );
    }
  }

  /** Insert new heading of same level at end of current section.
   *
   * @param notebook - The target notebook widget
   */
  export async function insertSameLevelHeadingBelow(
    notebook: Notebook
  ): Promise<void> {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    let headingLevel = Private.Headings.determineHeadingLevel(
      notebook.activeCell,
      notebook
    );
    headingLevel = headingLevel > -1 ? headingLevel : 1;
    let cellIdxOfHeadingBelow =
      Private.Headings.findLowerEqualLevelHeadingBelow(
        notebook.activeCell,
        notebook,
        true
      ) as number;
    await Private.Headings.insertHeadingAboveCellIndex(
      cellIdxOfHeadingBelow == -1
        ? notebook.model.cells.length
        : cellIdxOfHeadingBelow,
      headingLevel,
      notebook
    );
  }

  /**
   * Select the heading above the active cell or, if already at heading, collapse it.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget mode will be preserved.
   * This is a no-op if the active cell is the topmost heading in collapsed state
   * The existing selection will be cleared.
   */
  export function selectHeadingAboveOrCollapseHeading(
    notebook: Notebook
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    const state = Private.getState(notebook);
    let hInfoActiveCell = getHeadingInfo(notebook.activeCell);
    // either collapse or find the right heading to jump to
    if (hInfoActiveCell.isHeading && !hInfoActiveCell.collapsed) {
      setHeadingCollapse(notebook.activeCell, true, notebook);
    } else {
      let targetHeadingCellIdx =
        Private.Headings.findLowerEqualLevelParentHeadingAbove(
          notebook.activeCell,
          notebook,
          true
        ) as number;
      if (targetHeadingCellIdx > -1) {
        notebook.activeCellIndex = targetHeadingCellIdx;
      }
    }
    // clear selection and handle state
    notebook.deselectAll();
    void Private.handleState(notebook, state, true);
  }

  /**
   * Select the heading below the active cell or, if already at heading, expand it.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget mode will be preserved.
   * This is a no-op if the active cell is the last heading in expanded state
   * The existing selection will be cleared.
   */
  export function selectHeadingBelowOrExpandHeading(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    const state = Private.getState(notebook);
    let hInfo = getHeadingInfo(notebook.activeCell);
    if (hInfo.isHeading && hInfo.collapsed) {
      setHeadingCollapse(notebook.activeCell, false, notebook);
    } else {
      let targetHeadingCellIdx = Private.Headings.findHeadingBelow(
        notebook.activeCell,
        notebook,
        true // return index of heading cell
      ) as number;
      if (targetHeadingCellIdx > -1) {
        notebook.activeCellIndex = targetHeadingCellIdx;
      }
    }
    notebook.deselectAll();
    void Private.handleState(notebook, state, true);
  }

  /**
   * Extend the selection to the cell above.
   *
   * @param notebook - The target notebook widget.
   * @param toTop - If true, denotes selection to extend to the top.
   *
   * #### Notes
   * This is a no-op if the first cell is the active cell.
   * The new cell will be activated.
   */
  export function extendSelectionAbove(
    notebook: Notebook,
    toTop: boolean = false
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    // Do not wrap around.
    if (notebook.activeCellIndex === 0) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.mode = 'command';
    // Check if toTop is true, if yes, selection is made to the top.
    if (toTop) {
      notebook.extendContiguousSelectionTo(0);
    } else {
      notebook.extendContiguousSelectionTo(notebook.activeCellIndex - 1);
    }
    void Private.handleState(notebook, state, true);
  }

  /**
   * Extend the selection to the cell below.
   *
   * @param notebook - The target notebook widget.
   * @param toBottom - If true, denotes selection to extend to the bottom.
   *
   * #### Notes
   * This is a no-op if the last cell is the active cell.
   * The new cell will be activated.
   */
  export function extendSelectionBelow(
    notebook: Notebook,
    toBottom: boolean = false
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    // Do not wrap around.
    if (notebook.activeCellIndex === notebook.widgets.length - 1) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.mode = 'command';
    // Check if toBottom is true, if yes selection is made to the bottom.
    if (toBottom) {
      notebook.extendContiguousSelectionTo(notebook.widgets.length - 1);
    } else {
      notebook.extendContiguousSelectionTo(notebook.activeCellIndex + 1);
    }
    void Private.handleState(notebook, state, true);
  }

  /**
   * Select all of the cells of the notebook.
   *
   * @param notebook - the target notebook widget.
   */
  export function selectAll(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    notebook.widgets.forEach(child => {
      notebook.select(child);
    });
  }

  /**
   * Deselect all of the cells of the notebook.
   *
   * @param notebook - the target notebook widget.
   */
  export function deselectAll(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }
    notebook.deselectAll();
  }

  /**
   * Copy the selected cell(s) data to a clipboard.
   *
   * @param notebook - The target notebook widget.
   * @param options - Optional. Set `preserveMetadata: true` to keep the metadata of copied cells.
   */
  export function copy(
    notebook: Notebook,
    options?: { preserveMetadata?: boolean }
  ): void {
    Private.copyOrCut(notebook, false, options?.preserveMetadata);
  }

  /**
   * Copy the selected cell(s) data to the system clipboard.
   *
   * @param notebook - The target notebook widget.
   * @param options - Optional. Set `preserveMetadata: true` to keep the metadata of copied cells.
   */
  export async function copyToSystemClipboard(
    notebook: Notebook,
    options?: { preserveMetadata?: boolean }
  ): Promise<void> {
    await Private.copyOrCutToSystemClipboard(
      notebook,
      false,
      options?.preserveMetadata
    );
  }

  /**
   * Cut the selected cell data to a clipboard.
   *
   * @param notebook - The target notebook widget.
   * @param options - Optional. Set `preserveMetadata: true` to keep the metadata of copied cells.
   *
   * #### Notes
   * This action can be undone.
   * A new code cell is added if all cells are cut.
   */
  export function cut(
    notebook: Notebook,
    options?: { preserveMetadata?: boolean }
  ): void {
    Private.copyOrCut(notebook, true, options?.preserveMetadata);
  }

  /**
   * Cut the selected cell data to the system clipboard.
   *
   * @param notebook - The target notebook widget.
   * @param options - Optional. Set `preserveMetadata: true` to keep the metadata of copied cells.
   *
   * #### Notes
   * This action can be undone.
   * A new code cell is added if all cells are cut.
   */
  export async function cutToSystemClipboard(
    notebook: Notebook,
    options?: { preserveMetadata?: boolean }
  ): Promise<void> {
    await Private.copyOrCutToSystemClipboard(
      notebook,
      true,
      options?.preserveMetadata
    );
  }

  /**
   * Paste cells from the application clipboard.
   *
   * @param notebook - The target notebook widget.
   *
   * @param mode - the mode of adding cells:
   *   'below' (default) adds cells below the active cell,
   *   'belowSelected' adds cells below all selected cells,
   *   'above' adds cells above the active cell, and
   *   'replace' removes the currently selected cells and adds cells in their place.
   *
   * @param options - Optional. Set `stripOutputs: true` to paste code cells without their outputs.
   *
   * #### Notes
   * The last pasted cell becomes the active cell.
   * This is a no-op if there is no cell data on the clipboard.
   * This action can be undone.
   */
  export function paste(
    notebook: Notebook,
    mode: 'below' | 'belowSelected' | 'above' | 'replace' = 'below',
    options?: { stripOutputs?: boolean }
  ): void {
    const clipboard = Clipboard.getInstance();

    if (!clipboard.hasData(JUPYTER_CELL_MIME)) {
      return;
    }

    let values = clipboard.getData(JUPYTER_CELL_MIME) as nbformat.IBaseCell[];
    if (options?.stripOutputs) {
      values = Private.stripCodeCellOutputs(values);
    }

    addCells(notebook, mode, values, true);
    void focusActiveCell(notebook);
  }

  /**
   * Paste cells from the system clipboard.
   *
   * @param notebook - The target notebook widget.
   *
   * @param mode - the mode of adding cells:
   *   'below' (default) adds cells below the active cell,
   *   'belowSelected' adds cells below all selected cells,
   *   'above' adds cells above the active cell, and
   *   'replace' removes the currently selected cells and adds cells in their place.
   *
   * @param options - Optional. Set `stripOutputs: true` to paste code cells without their outputs.
   *
   * #### Notes
   * The last pasted cell becomes the active cell.
   * This is a no-op if there is no cell data on the clipboard.
   * This action can be undone.
   */
  export async function pasteFromSystemClipboard(
    notebook: Notebook,
    mode: 'below' | 'belowSelected' | 'above' | 'replace' = 'below',
    options?: { stripOutputs?: boolean }
  ): Promise<void> {
    const clipboard = SystemClipboard.getInstance();

    const stored = await clipboard.getData(JUPYTER_CELL_MIME);
    if (stored === null || stored === undefined) {
      return;
    }

    const storedCells = stored as nbformat.IBaseCell[];
    const isLocal = clipboard.matchesLastWrite(JUPYTER_CELL_MIME, stored);
    let values = isLocal
      ? (JSONExt.deepCopy(storedCells) as nbformat.IBaseCell[])
      : Private.untrustSystemClipboardCells(storedCells);
    let interactionValues = storedCells;
    if (options?.stripOutputs) {
      values = Private.stripCodeCellOutputs(values);
      interactionValues = Private.stripCodeCellOutputs(storedCells);
    }

    if (!isLocal && notebook.model) {
      setUserTrust(notebook.model.sharedModel, false);
    }
    addCells(notebook, mode, values, true, interactionValues);
    void focusActiveCell(notebook);
  }

  /**
   * Duplicate selected cells in the notebook without using the application clipboard.
   *
   * @param notebook - The target notebook widget.
   *
   * @param mode - the mode of adding cells:
   *   'below' (default) adds cells below the active cell,
   *   'belowSelected' adds cells below all selected cells,
   *   'above' adds cells above the active cell, and
   *   'replace' removes the currently selected cells and adds cells in their place.
   *
   * @param options - Optional. Set `preserveMetadata: true` to keep the metadata of duplicated cells.
   *
   * #### Notes
   * The copy of the last visible cell becomes the active cell.
   * This is a no-op if there is no cell data on the clipboard.
   * This action can be undone.
   */
  export function duplicate(
    notebook: Notebook,
    mode: 'below' | 'belowSelected' | 'above' | 'replace' = 'below',
    options?: { preserveMetadata?: boolean }
  ): void {
    const cells = Private.selectedCellWidgets(notebook);

    if (cells.length === 0) {
      return;
    }

    // Copies of hidden cells are hidden too, so activate the last visible copy.
    addCells(
      notebook,
      mode,
      Private.cellsToJSON(cells, options?.preserveMetadata),
      false, // Cells not from the clipboard
      undefined,
      ArrayExt.findLastIndex(cells, cell => !cell.isHidden)
    );
  }

  /**
   * Adds cells to the notebook.
   *
   * @param notebook - The target notebook widget.
   *
   * @param mode - the mode of adding cells:
   *   'below' (default) adds cells below the active cell,
   *   'belowSelected' adds cells below all selected cells,
   *   'above' adds cells above the active cell, and
   *   'replace' removes the currently selected cells and adds cells in their place.
   *
   * @param values — The cells to add to the notebook.
   *
   * @param cellsFromClipboard — True if the cells were sourced from the clipboard.
   *
   * @param clipboardInteractionValues — The cells to use for clipboard signal comparison.
   *
   * @param activeIndex - The index in `values` of the cell to activate.
   *
   * #### Notes
   * The last added cell becomes the active cell, unless `activeIndex` is given.
   * This is a no-op if values is an empty array.
   * This action can be undone.
   */

  function addCells(
    notebook: Notebook,
    mode: 'below' | 'belowSelected' | 'above' | 'replace' = 'below',
    values: nbformat.IBaseCell[],
    cellsFromClipboard: boolean = false,
    clipboardInteractionValues: nbformat.IBaseCell[] = values,
    activeIndex: number = values.length - 1
  ): void {
    if (!notebook.model || !notebook.activeCell || values.length === 0) {
      return;
    }

    const state = Private.getState(notebook);
    const model = notebook.model;

    notebook.mode = 'command';

    let index = 0;

    model.sharedModel.transact(() => {
      // Set the starting index of the paste operation depending upon the mode.
      switch (mode) {
        case 'below':
          index = notebook.activeCellIndex + 1;
          // If the active cell is a collapsed markdown heading with children,
          // insert after all the children, not just after the heading.
          {
            const activeCell = notebook.activeCell;
            if (
              activeCell instanceof MarkdownCell &&
              activeCell.headingCollapsed &&
              activeCell.numberChildNodes > 0
            ) {
              index =
                notebook.activeCellIndex + activeCell.numberChildNodes + 1;
            }
          }
          break;
        case 'belowSelected':
          notebook.widgets.forEach((child, childIndex) => {
            if (notebook.isSelectedOrActive(child)) {
              index = childIndex + 1;
            }
          });
          // If the last selected cell is a collapsed markdown heading with children,
          // insert after all the children, not just after the heading.
          {
            const lastSelectedIndex = index - 1;
            if (
              lastSelectedIndex >= 0 &&
              lastSelectedIndex < notebook.widgets.length
            ) {
              const widget = notebook.widgets[lastSelectedIndex];
              if (
                widget instanceof MarkdownCell &&
                widget.headingCollapsed &&
                widget.numberChildNodes > 0
              ) {
                index = lastSelectedIndex + widget.numberChildNodes + 1;
              }
            }
          }
          break;
        case 'above':
          index = notebook.activeCellIndex;
          break;
        case 'replace': {
          // Find the cells to delete.
          const toDelete: number[] = [];

          notebook.widgets.forEach((child, index) => {
            const deletable =
              (child.model.sharedModel.getMetadata(
                'deletable'
              ) as unknown as boolean) !== false;

            if (notebook.isSelectedOrActive(child) && deletable) {
              toDelete.push(index);
            }
          });

          index = toDelete[0] ?? notebook.activeCellIndex;

          // If cells are not deletable, we may not have anything to delete.
          if (toDelete.length > 0) {
            // Delete the cells as one undo event.
            toDelete.reverse().forEach(i => {
              model.sharedModel.deleteCell(i);
            });
          }
          break;
        }
        default:
          break;
      }

      model.sharedModel.insertCells(
        index,
        values.map(cell => {
          cell.id =
            cell.cell_type === 'code' &&
            notebook.lastClipboardInteraction === 'cut' &&
            typeof cell.id === 'string'
              ? cell.id
              : undefined;
          return cell;
        })
      );
    });

    notebook.activeCellIndex = index + activeIndex;
    notebook.deselectAll();
    if (cellsFromClipboard) {
      notebook.recordCellClipboardInteraction(
        'paste',
        clipboardInteractionValues
      );
    }
    void Private.handleState(notebook, state, true);
  }

  /**
   * Undo a cell action.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * This is a no-op if there are no cell actions to undo.
   */
  export function undo(notebook: Notebook): void {
    if (!notebook.model) {
      return;
    }

    const state = Private.getState(notebook);
    const restoreActiveCell = Private.rememberActiveCell(notebook, state);
    const trans = notebook.translator.load('jupyterlab');
    notebook.mode = 'command';

    const undoManager = (notebook.model.sharedModel as YNotebook).undoManager;

    // For cells that will be MOVED by the undo (i.e. they still exist in the
    // notebook at their current position), pre-capture their futures now before
    // sharedModel.undo() destroys those widgets. This prevents OutputArea.dispose()
    // from cancelling the future during the Y.js delete+insert that implements the move.
    const topItem = undoManager.undoStack[undoManager.undoStack.length - 1];
    const pendingExecutions = topItem?.meta.get(
      Private.CELL_EXECUTION_META_KEY
    ) as Private.IStoredCellExecution[] | undefined;
    const preCaptured = new Map<string, Private.IStoredCellExecution>();
    pendingExecutions?.forEach(stored => {
      const cell = notebook.widgets.find(w => w.model.id === stored.cellId);
      if (!(cell instanceof CodeCell)) {
        return; // cell was deleted (not moved) — handled via stored future below
      }
      // Cell still present → move undo. Fresh capture protects the future.
      const fresh = Private.captureExecution(cell) ?? {
        ...stored,
        isDone: () => true,
        buffered: []
      };
      // The undo will roll the outputs back to their state at the time of
      // the move; snapshot the current outputs so anything received since
      // then can be re-applied after the undo.
      fresh.outputs = cell.model.outputs.toJSON();
      preCaptured.set(stored.cellId, fresh);
    });

    // Capture execution context from the stack item being popped.
    let storedExecutions: Private.IStoredCellExecution[] | undefined;
    let executionCaptureSource: Private.IExecutionCaptureSource | undefined;
    const onStackItemPopped = ({
      stackItem
    }: {
      stackItem: { meta: Map<unknown, unknown> };
    }) => {
      storedExecutions = stackItem.meta.get(Private.CELL_EXECUTION_META_KEY) as
        | Private.IStoredCellExecution[]
        | undefined;
      executionCaptureSource = stackItem.meta.get(
        Private.CELL_EXECUTION_SOURCE_META_KEY
      ) as Private.IExecutionCaptureSource | undefined;
    };
    undoManager.on('stack-item-popped', onStackItemPopped);
    notebook.model.sharedModel.undo();
    undoManager.off('stack-item-popped', onStackItemPopped);
    if (storedExecutions) {
      const redoItem = undoManager.redoStack[undoManager.redoStack.length - 1];
      redoItem?.meta.set(Private.CELL_EXECUTION_META_KEY, storedExecutions);
      if (executionCaptureSource) {
        redoItem?.meta.set(
          Private.CELL_EXECUTION_SOURCE_META_KEY,
          executionCaptureSource
        );
      }
    }

    // Restore execution state on resurrected/moved cell widgets.
    // For move-undo: use freshly pre-captured data (stored data is stale).
    // For delete-undo: stored data has the futures captured at deletion time.
    storedExecutions?.forEach(stored => {
      const execution = preCaptured.get(stored.cellId) ?? stored;
      if (execution.isDone() && executionCaptureSource === 'delete') {
        Private.restoreFinishedDeleteExecution(notebook, execution, trans);
      } else {
        Private.restoreExecution(notebook, execution);
      }
    });

    const activeCellMoved = restoreActiveCell();
    notebook.deselectAll();
    void Private.handleState(notebook, state, activeCellMoved);
  }

  /**
   * Redo a cell action.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * This is a no-op if there are no cell actions to redo.
   */
  export function redo(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);
    const restoreActiveCell = Private.rememberActiveCell(notebook, state);
    const redoExecutions = Private.captureRedoExecutions(notebook);
    const undoManager = (notebook.model.sharedModel as YNotebook).undoManager;
    const redoItem = undoManager.redoStack[undoManager.redoStack.length - 1];
    const executionCaptureSource = redoItem?.meta.get(
      Private.CELL_EXECUTION_SOURCE_META_KEY
    );

    notebook.mode = 'command';
    notebook.model.sharedModel.redo();
    if (redoExecutions) {
      if (executionCaptureSource === 'move') {
        redoExecutions.forEach(execution => {
          Private.restoreExecution(notebook, execution);
        });
      }
      const undoItem = undoManager.undoStack[undoManager.undoStack.length - 1];
      undoItem?.meta.set(Private.CELL_EXECUTION_META_KEY, redoExecutions);
      undoItem?.meta.set(
        Private.CELL_EXECUTION_SOURCE_META_KEY,
        executionCaptureSource
      );
    }
    const activeCellMoved = restoreActiveCell();
    notebook.deselectAll();
    void Private.handleState(notebook, state, activeCellMoved);
  }

  /**
   * Toggle the line number of all cells.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The original state is based on the state of the active cell.
   * The `mode` of the widget will be preserved.
   */
  export function toggleAllLineNumbers(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);
    const config = notebook.editorConfig;
    const lineNumbers = !(
      config.code.lineNumbers &&
      config.markdown.lineNumbers &&
      config.raw.lineNumbers
    );
    const newConfig = {
      code: { ...config.code, lineNumbers },
      markdown: { ...config.markdown, lineNumbers },
      raw: { ...config.raw, lineNumbers }
    };

    notebook.editorConfig = newConfig;
    void Private.handleState(notebook, state);
  }

  /**
   * Clear the code outputs of the selected cells.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget `mode` will be preserved.
   */
  export function clearOutputs(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);
    let index = -1;
    for (const cell of notebook.model.cells) {
      const child = notebook.widgets[++index];

      if (notebook.isSelectedOrActive(child) && cell.type === 'code') {
        cell.sharedModel.transact(() => {
          (cell as ICodeCellModel).clearExecution();
          (child as CodeCell).outputHidden = false;
        }, false);
        Private.outputCleared.emit({ notebook, cell: child });
      }
    }
    void Private.handleState(notebook, state, true);
  }

  /**
   * Clear all the code outputs on the widget.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The widget `mode` will be preserved.
   */
  export function clearAllOutputs(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);
    let index = -1;
    for (const cell of notebook.model.cells) {
      const child = notebook.widgets[++index];

      if (cell.type === 'code') {
        cell.sharedModel.transact(() => {
          (cell as ICodeCellModel).clearExecution();
          (child as CodeCell).outputHidden = false;
        }, false);
        Private.outputCleared.emit({ notebook, cell: child });
      }
    }
    void Private.handleState(notebook, state, true);
  }

  /**
   * Hide the code on selected code cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function hideCode(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (notebook.isSelectedOrActive(cell) && cell.model.type === 'code') {
        cell.inputHidden = true;
      }
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Show the code on selected code cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function showCode(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (notebook.isSelectedOrActive(cell) && cell.model.type === 'code') {
        cell.inputHidden = false;
      }
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Hide the code on all code cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function hideAllCode(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (cell.model.type === 'code') {
        cell.inputHidden = true;
      }
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Show the code on all code cells.
   *
   * @param notebook The target notebook widget.
   */
  export function showAllCode(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (cell.model.type === 'code') {
        cell.inputHidden = false;
      }
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Hide the output on selected code cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function hideOutput(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (notebook.isSelectedOrActive(cell) && cell.model.type === 'code') {
        (cell as CodeCell).outputHidden = true;
      }
    });
    void Private.handleState(notebook, state, true);
  }

  /**
   * Show the output on selected code cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function showOutput(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (notebook.isSelectedOrActive(cell) && cell.model.type === 'code') {
        (cell as CodeCell).outputHidden = false;
      }
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Toggle output visibility on selected code cells.
   * If at least one output is visible, all outputs are hidden.
   * If no outputs are visible, all outputs are made visible.
   *
   * @param notebook - The target notebook widget.
   */
  export function toggleOutput(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    for (const cell of notebook.widgets) {
      if (notebook.isSelectedOrActive(cell) && cell.model.type === 'code') {
        if ((cell as CodeCell).outputHidden === false) {
          // We found at least one visible output; hide outputs for this cell
          return hideOutput(notebook);
        }
      }
    }

    // We found no selected cells or no selected cells with visible output;
    // show outputs for selected cells
    return showOutput(notebook);
  }

  /**
   * Hide the output on all code cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function hideAllOutputs(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (cell.model.type === 'code') {
        (cell as CodeCell).outputHidden = true;
      }
    });
    void Private.handleState(notebook, state, true);
  }

  /**
   * Render side-by-side.
   *
   * @param notebook - The target notebook widget.
   */
  export function renderSideBySide(notebook: Notebook): void {
    notebook.renderingLayout = 'side-by-side';
  }

  /**
   * Render not side-by-side.
   *
   * @param notebook - The target notebook widget.
   */
  export function renderDefault(notebook: Notebook): void {
    notebook.renderingLayout = 'default';
  }

  /**
   * Show the output on all code cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function showAllOutputs(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (cell.model.type === 'code') {
        (cell as CodeCell).outputHidden = false;
      }
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Enable output scrolling for all selected cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function enableOutputScrolling(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (notebook.isSelectedOrActive(cell) && cell.model.type === 'code') {
        (cell as CodeCell).outputsScrolled = true;
      }
    });
    void Private.handleState(notebook, state, true);
  }

  /**
   * Disable output scrolling for all selected cells.
   *
   * @param notebook - The target notebook widget.
   */
  export function disableOutputScrolling(notebook: Notebook): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    notebook.widgets.forEach(cell => {
      if (notebook.isSelectedOrActive(cell) && cell.model.type === 'code') {
        (cell as CodeCell).outputsScrolled = false;
      }
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Go to the last cell that is run or current if it is running.
   *
   * Note: This requires execution timing to be toggled on or this will have
   * no effect.
   *
   * @param notebook - The target notebook widget.
   */
  export function selectLastRunCell(notebook: Notebook): void {
    let latestTime: Date | null = null;
    let latestCellIdx: number | null = null;
    notebook.widgets.forEach((cell, cellIndx) => {
      if (cell.model.type === 'code') {
        const execution = cell.model.getMetadata('execution');
        if (
          execution &&
          JSONExt.isObject(execution) &&
          execution['iopub.status.busy'] !== undefined
        ) {
          // The busy status is used as soon as a request is received:
          // https://jupyter-client.readthedocs.io/en/stable/messaging.html
          const timestamp = execution['iopub.status.busy']!.toString();
          if (timestamp) {
            const startTime = new Date(timestamp);
            if (!latestTime || startTime >= latestTime) {
              latestTime = startTime;
              latestCellIdx = cellIndx;
            }
          }
        }
      }
    });
    if (latestCellIdx !== null) {
      notebook.activeCellIndex = latestCellIdx;
    }
  }

  /**
   * Select the last modified cell and pop it from the back stack
   *
   * @param notebook - The target notebook widget.
   */
  export async function selectLastModifiedCell(
    notebook: Notebook
  ): Promise<void> {
    const cell = notebook.popLastModifiedCell();
    if (cell && cell !== notebook.activeCell && !cell.isDisposed) {
      notebook.activeCellIndex = notebook.widgets.indexOf(cell);
      await notebook.scrollToCell(cell);
    }
  }

  /**
   * Select the next modified cell and pop it from the forward stack
   *
   * @param notebook - The target notebook widget.
   */
  export async function selectNextModifiedCell(
    notebook: Notebook
  ): Promise<void> {
    const cell = notebook.popNextModifiedCell();
    if (cell && cell !== notebook.activeCell && !cell.isDisposed) {
      notebook.activeCellIndex = notebook.widgets.indexOf(cell);
      await notebook.scrollToCell(cell);
    }
  }

  /**
   * Set the markdown header level.
   *
   * @param notebook - The target notebook widget.
   * @param level - The header level.
   * @param translator - The application translator.
   *
   * #### Notes
   * All selected cells will be switched to markdown.
   * The level will be clamped between 1 and 6.
   * If there is an existing header, it will be replaced.
   * There will always be one blank space after the header.
   * The cells will be unrendered.
   */
  export function setMarkdownHeader(
    notebook: Notebook,
    level: number,
    translator?: ITranslator
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = Private.getState(notebook);

    level = Math.min(Math.max(level, 1), 6);
    Private.changeCellType(notebook, 'markdown', {
      translator,
      headingLevel: level
    });
    void Private.handleState(notebook, state);
  }

  /**
   * Collapse all cells in given notebook.
   *
   * @param notebook - The target notebook widget.
   */
  export function collapseAllHeadings(notebook: Notebook): any {
    const state = Private.getState(notebook);
    for (const cell of notebook.widgets) {
      if (NotebookActions.getHeadingInfo(cell).isHeading) {
        NotebookActions.setHeadingCollapse(cell, true, notebook);
        NotebookActions.setCellCollapse(cell, true);
      }
    }
    notebook.activeCellIndex = 0;
    void Private.handleState(notebook, state, true);
  }

  /**
   * Un-collapse all cells in given notebook.
   *
   * @param notebook - The target notebook widget.
   */
  export function expandAllHeadings(notebook: Notebook): any {
    for (const cell of notebook.widgets) {
      if (NotebookActions.getHeadingInfo(cell).isHeading) {
        NotebookActions.setHeadingCollapse(cell, false, notebook);
        // similar to collapseAll.
        NotebookActions.setCellCollapse(cell, false);
      }
    }
  }

  function findNearestParentHeader(
    cell: Cell,
    notebook: Notebook
  ): Cell | undefined {
    const index = findIndex(
      notebook.widgets,
      (possibleCell: Cell, index: number) => {
        return cell.model.id === possibleCell.model.id;
      }
    );
    if (index === -1) {
      return;
    }
    // Finds the nearest header above the given cell. If the cell is a header itself, it does not return itself;
    // this can be checked directly by calling functions.
    if (index >= notebook.widgets.length) {
      return;
    }
    let childHeaderInfo = getHeadingInfo(notebook.widgets[index]);
    for (let cellN = index - 1; cellN >= 0; cellN--) {
      if (cellN < notebook.widgets.length) {
        let hInfo = getHeadingInfo(notebook.widgets[cellN]);
        if (
          hInfo.isHeading &&
          hInfo.headingLevel < childHeaderInfo.headingLevel
        ) {
          return notebook.widgets[cellN];
        }
      }
    }
    // else no parent header found.
    return;
  }

  /**
   * Finds the "parent" heading of the given cell and expands.
   * Used for the case that a cell becomes active that is within a collapsed heading.
   * @param cell - "Child" cell that has become the active cell
   * @param notebook - The target notebook widget.
   */
  export function expandParent(cell: Cell, notebook: Notebook): void {
    let nearestParentCell = findNearestParentHeader(cell, notebook);
    if (!nearestParentCell) {
      return;
    }
    if (
      !getHeadingInfo(nearestParentCell).collapsed &&
      !nearestParentCell.isHidden
    ) {
      return;
    }
    if (nearestParentCell.isHidden) {
      expandParent(nearestParentCell, notebook);
    }
    if (getHeadingInfo(nearestParentCell).collapsed) {
      setHeadingCollapse(nearestParentCell, false, notebook);
    }
  }

  /**
   * Finds the next heading that isn't a child of the given markdown heading.
   * @param cell - "Child" cell that has become the active cell
   * @param notebook - The target notebook widget.
   */
  export function findNextParentHeading(
    cell: Cell,
    notebook: Notebook
  ): number {
    let index = findIndex(
      notebook.widgets,
      (possibleCell: Cell, index: number) => {
        return cell.model.id === possibleCell.model.id;
      }
    );
    if (index === -1) {
      return -1;
    }
    let childHeaderInfo = getHeadingInfo(cell);
    for (index = index + 1; index < notebook.widgets.length; index++) {
      let hInfo = getHeadingInfo(notebook.widgets[index]);
      if (
        hInfo.isHeading &&
        hInfo.headingLevel <= childHeaderInfo.headingLevel
      ) {
        return index;
      }
    }
    // else no parent header found. return the index of the last cell
    return notebook.widgets.length;
  }

  /**
   * Set the given cell and ** all "child" cells **
   * to the given collapse / expand if cell is
   * a markdown header.
   *
   * @param cell - The cell
   * @param collapsing - Whether to collapse or expand the cell
   * @param notebook - The target notebook widget.
   */
  export function setHeadingCollapse(
    cell: Cell,
    collapsing: boolean,
    notebook: StaticNotebook
  ): number {
    const which = findIndex(
      notebook.widgets,
      (possibleCell: Cell, index: number) => {
        return cell.model.id === possibleCell.model.id;
      }
    );
    if (which === -1) {
      return -1;
    }
    if (!notebook.widgets.length) {
      return which + 1;
    }
    let selectedHeadingInfo = NotebookActions.getHeadingInfo(cell);
    if (
      cell.isHidden ||
      !(cell instanceof MarkdownCell) ||
      !selectedHeadingInfo.isHeading
    ) {
      // otherwise collapsing and uncollapsing already hidden stuff can
      // cause some funny looking bugs.
      return which + 1;
    }
    let localCollapsed = false;
    let localCollapsedLevel = 0;
    // iterate through all cells after the active cell.
    let cellNum;
    for (cellNum = which + 1; cellNum < notebook.widgets.length; cellNum++) {
      let subCell = notebook.widgets[cellNum];
      let subCellHeadingInfo = NotebookActions.getHeadingInfo(subCell);
      const isHeadingResolved = (subCell as unknown as MarkdownCell)
        .headingsResolved;

      // Defer until subCell's asynchronous heading parsing is complete
      if (subCellHeadingInfo.headingLevel === -1 && !isHeadingResolved) {
        requestAnimationFrame(() => {
          // A later call may have set the other state in the meantime.
          if (cell.headingCollapsed === collapsing) {
            setHeadingCollapse(cell, collapsing, notebook);
          }
        });
        break;
      }

      if (
        subCellHeadingInfo.isHeading &&
        subCellHeadingInfo.headingLevel <= selectedHeadingInfo.headingLevel
      ) {
        // then reached an equivalent or higher heading level than the
        // original the end of the collapse.
        cellNum -= 1;
        break;
      }
      if (
        localCollapsed &&
        subCellHeadingInfo.isHeading &&
        subCellHeadingInfo.headingLevel <= localCollapsedLevel
      ) {
        // then reached the end of the local collapsed, so unset NotebookActions.
        localCollapsed = false;
      }

      if (collapsing || localCollapsed) {
        // then no extra handling is needed for further locally collapsed
        // headings.
        subCell.setHidden(true);
        continue;
      }

      if (subCellHeadingInfo.collapsed && subCellHeadingInfo.isHeading) {
        localCollapsed = true;
        localCollapsedLevel = subCellHeadingInfo.headingLevel;
        // but don't collapse the locally collapsed heading, so continue to
        // expand the heading. This will get noticed in the next round.
      }
      subCell.setHidden(false);
    }
    if (cellNum === notebook.widgets.length) {
      cell.numberChildNodes = cellNum - which - 1;
    } else {
      cell.numberChildNodes = cellNum - which;
    }
    NotebookActions.setCellCollapse(cell, collapsing);
    return cellNum + 1;
  }

  /**
   * Toggles the collapse state of the active cell of the given notebook
   * and ** all of its "child" cells ** if the cell is a heading.
   *
   * @param notebook - The target notebook widget.
   */
  export function toggleCurrentHeadingCollapse(notebook: Notebook): any {
    if (!notebook.activeCell || notebook.activeCellIndex === undefined) {
      return;
    }
    let headingInfo = NotebookActions.getHeadingInfo(notebook.activeCell);
    if (headingInfo.isHeading) {
      // Then toggle!
      NotebookActions.setHeadingCollapse(
        notebook.activeCell,
        !headingInfo.collapsed,
        notebook
      );
    }
    notebook.scrollToItem(notebook.activeCellIndex).catch(reason => {
      // no-op
    });
  }

  /**
   * If cell is a markdown heading, sets the headingCollapsed field,
   * and otherwise hides the cell.
   *
   * @param cell - The cell to collapse / expand
   * @param collapsing - Whether to collapse or expand the given cell
   */
  export function setCellCollapse(cell: Cell, collapsing: boolean): any {
    if (cell instanceof MarkdownCell) {
      cell.headingCollapsed = collapsing;
    } else {
      cell.setHidden(collapsing);
    }
  }

  /**
   * If given cell is a markdown heading, returns the heading level.
   * If given cell is not markdown, returns 7 (there are only 6 levels of markdown headings)
   *
   * @param cell - The target cell widget.
   */
  export function getHeadingInfo(cell: Cell): {
    isHeading: boolean;
    headingLevel: number;
    collapsed?: boolean;
  } {
    if (!(cell instanceof MarkdownCell)) {
      return { isHeading: false, headingLevel: 7 };
    }
    let level = cell.headingInfo.level;
    let collapsed = cell.headingCollapsed;
    return { isHeading: level > 0, headingLevel: level, collapsed: collapsed };
  }

  /**
   * Trust the notebook after prompting the user.
   *
   * @param notebook - The target notebook widget.
   * @param translator - The application translator.
   *
   * @returns a promise that resolves when the transaction is finished.
   *
   * #### Notes
   * No dialog will be presented if the notebook is already trusted.
   */
  export function trust(
    notebook: Notebook,
    translator?: ITranslator
  ): Promise<{ trusted: boolean }> {
    translator = translator || nullTranslator;
    const trans = translator.load('jupyterlab');

    if (!notebook.model) {
      return Promise.resolve({ trusted: false });
    }
    // Do nothing if already trusted.

    const model = notebook.model;
    const trusted = every(
      model.cells,
      cell => cell.trusted || !Private.isTrustedWithNotebook(model, cell)
    );
    // FIXME
    const trustMessage = (
      <p>
        {trans.__(
          'A trusted Jupyter notebook may execute hidden malicious code when you open it.'
        )}
        <br />
        {trans.__(
          'Selecting "Trust" will re-render this notebook in a trusted state.'
        )}
        <br />
        {trans.__('For more information, see')}{' '}
        <a
          href="https://jupyter-server.readthedocs.io/en/stable/operators/security.html"
          target="_blank"
          rel="noopener noreferrer"
        >
          {trans.__('the Jupyter security documentation')}
        </a>
        .
      </p>
    );

    if (trusted) {
      // Set before the dialog: a reload while it is open resets the trust.
      if (!model.collaborative) {
        setUserTrust(model.sharedModel, true);
      }
      return showDialog({
        body: trans.__('Notebook is already trusted'),
        buttons: [Dialog.okButton()]
      }).then(() => ({ trusted: true }));
    }

    return showDialog({
      body: trustMessage,
      title: trans.__('Trust this notebook?'),
      buttons: [
        Dialog.cancelButton(),
        Dialog.warnButton({
          label: trans.__('Trust'),
          ariaLabel: trans.__('Confirm Trusting this notebook')
        })
      ] // FIXME?
    }).then(result => {
      if (result.button.accept) {
        if (notebook.model) {
          if (!notebook.model.collaborative) {
            setUserTrust(notebook.model.sharedModel, true);
          }
          for (const cell of notebook.model.cells) {
            if (Private.isTrustedWithNotebook(notebook.model, cell)) {
              cell.trusted = true;
            }
          }
        }
        return { trusted: true };
      }
      return { trusted: false };
    });
  }

  /**
   * If the notebook has an active cell, focus it.
   *
   * @param notebook The target notebook widget
   * @param options Optional options to change the behavior of this function
   * @param options.waitUntilReady If true, do not call focus until activeCell.ready is resolved
   * @param options.preventScroll If true, do not scroll the active cell into view
   *
   * @returns a promise that resolves when focus has been called on the active
   * cell's node.
   *
   * #### Notes
   * By default, waits until after the active cell has been attached unless
   * called with { waitUntilReady: false }
   */
  export async function focusActiveCell(
    notebook: Notebook,
    options: {
      waitUntilReady?: boolean;
      preventScroll?: boolean;
    } = { waitUntilReady: true, preventScroll: false }
  ): Promise<void> {
    const { activeCell } = notebook;
    const { waitUntilReady, preventScroll } = options;
    if (!activeCell) {
      return;
    }
    if (waitUntilReady) {
      await activeCell.ready;
    }
    if (notebook.isDisposed || activeCell.isDisposed) {
      return;
    }
    activeCell.node.focus({
      preventScroll
    });
  }

  /*
   * Access last notebook history.
   *
   * @param notebook - The target notebook widget.
   */
  export async function accessPreviousHistory(
    notebook: Notebook
  ): Promise<void> {
    if (!notebook.notebookConfig.accessKernelHistory) {
      return;
    }
    const activeCell = notebook.activeCell;
    if (activeCell) {
      if (notebook.kernelHistory) {
        const previousHistory = await notebook.kernelHistory.back(activeCell);
        notebook.kernelHistory.updateEditor(activeCell, previousHistory);
      }
    }
  }

  /**
   * Access next notebook history.
   *
   * @param notebook - The target notebook widget.
   */
  export async function accessNextHistory(notebook: Notebook): Promise<void> {
    if (!notebook.notebookConfig.accessKernelHistory) {
      return;
    }
    const activeCell = notebook.activeCell;
    if (activeCell) {
      if (notebook.kernelHistory) {
        const nextHistory = await notebook.kernelHistory.forward(activeCell);
        notebook.kernelHistory.updateEditor(activeCell, nextHistory);
      }
    }
  }
}

/**
 * Set the notebook cell executor and the related signals.
 */
export function setCellExecutor(executor: INotebookCellExecutor): void {
  if (Private.executor) {
    throw new Error('Cell executor can only be set once.');
  }
  Private.executor = executor;
}

/**
 * A namespace for private data.
 */
namespace Private {
  /**
   * Find a name for an attachment that is not already used.
   */
  export function uniqueAttachmentKey(
    key: string,
    attachments: nbformat.IAttachments
  ): string {
    const dot = key.lastIndexOf('.');
    const stem = dot > 0 ? key.slice(0, dot) : key;
    const extension = dot > 0 ? key.slice(dot) : '';
    let counter = 1;
    let candidate = `${stem}-${counter}${extension}`;
    while (candidate in attachments) {
      counter += 1;
      candidate = `${stem}-${counter}${extension}`;
    }
    return candidate;
  }

  /**
   * Point the `attachment:` links in a cell source at a renamed attachment.
   */
  export function renameAttachmentReferences(
    source: string,
    oldKey: string,
    newKey: string
  ): string {
    return source.replace(
      /attachment:([^\s)"'<>]*)/g,
      (match, target: string) => {
        if (target === oldKey) {
          return `attachment:${newKey}`;
        }
        try {
          if (decodeURIComponent(target) === oldKey) {
            return `attachment:${encodeURIComponent(newKey)}`;
          }
        } catch {
          // Malformed percent-encoding, the plain comparison above is enough.
        }
        return match;
      }
    );
  }

  /**
   * Whether trusting a notebook trusts one of its cells.
   *
   * Other users can change a collaborative notebook at any time, so trusting
   * it does not trust its Markdown and raw cells.
   */
  export function isTrustedWithNotebook(
    notebook: INotebookModel,
    cell: ICellModel
  ): boolean {
    return !notebook.collaborative || cell.type === 'code';
  }

  /** Key used to store cell execution state in Y.js undo stack item metadata. */
  export const CELL_EXECUTION_META_KEY = Symbol('cellExecutionState');
  /** Key used to store the action kind that captured execution context. */
  export const CELL_EXECUTION_SOURCE_META_KEY = Symbol('cellExecutionSource');
  export const NEW_OUTPUTS_NOTIFICATION_AUTO_CLOSE = 10000;

  export type IExecutionCaptureSource =
    | 'delete'
    | 'merge'
    | 'change-cell-type'
    | 'move';

  /**
   * A kernel message that arrived while the future was detached, tagged with
   * its channel so it can be dispatched to the right handler on replay.
   */
  export type IBufferedMessage =
    | { channel: 'iopub'; msg: KernelMessage.IIOPubMessage }
    | { channel: 'stdin'; msg: KernelMessage.IStdinMessage }
    | { channel: 'reply'; msg: KernelMessage.IExecuteReplyMsg };

  export interface IStoredCellExecution {
    cellId: string;
    future: Kernel.IShellFuture<
      KernelMessage.IExecuteRequestMsg,
      KernelMessage.IExecuteReplyMsg
    >;
    isDone: () => boolean;
    /** When the execution stopped without a reply, as on a kernel restart. */
    failedAt: () => string | undefined;
    /**
     * Kernel messages (IOPub, stdin and reply) that arrived while the future
     * was detached, in arrival order, so they can be replayed on reattach.
     */
    buffered: IBufferedMessage[];
    /**
     * Snapshot of the cell outputs to restore after an undo.
     *
     * The Y.js undo of a move (a delete + insert transaction) resurrects the
     * cell as it was when the move happened, rolling back any output received
     * since. Re-applying this snapshot after the undo prevents that loss.
     */
    outputs: nbformat.IOutput[];
    /** Display id targets from the output area when execution was detached. */
    displayIdMap: ReadonlyMap<string, readonly number[]>;
    /** Whether newer outputs are waiting for the user to accept them. */
    pendingOutputs?: boolean;
    /** Execution timing metadata to restore after an undo, like `outputs`. */
    timing?: JSONObject;
    /** Whether the execution was still running when it was captured. */
    wasRunning: boolean;
    /**
     * Whether the execution had ended when it was captured, known from the
     * next microtask on; clearing the outputs of a running cell makes it idle.
     */
    hadEnded: () => boolean;
    /**
     * The prompt number when it was captured: final for an execution that
     * had ended, even if its outputs were cleared since its reply.
     */
    executionCount: nbformat.ExecutionCount;
  }

  const pendingOutputExecutions = new WeakMap<CodeCell, IStoredCellExecution>();

  function isOutputChangingIOPubMessage(
    msg: KernelMessage.IIOPubMessage
  ): boolean {
    // eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
    switch (msg.header.msg_type) {
      case 'execute_result':
      case 'display_data':
      case 'stream':
      case 'error':
      case 'clear_output':
      case 'update_display_data':
        return true;
      default:
        return false;
    }
  }

  /**
   * The original execute() call targeted a previous cell widget instance, so it
   * may not update executionCount/executionState or record the timing on the
   * resurrected one.
   */
  export function syncExecutionStateWithFuture(
    cell: CodeCell,
    storedExecution: IStoredCellExecution,
    recordTiming: boolean
  ): void {
    const { future, wasRunning, hadEnded, executionCount } = storedExecution;
    if (!wasRunning && cell.model.executionCount !== executionCount) {
      // A cell that was not running keeps the prompt it had then, also
      // after an undo that rolled it back.
      cell.model.executionCount = executionCount;
    }
    void future.done.then(
      reply => {
        if (!cell.isDisposed) {
          // For an execution that had not ended, the future is authoritative
          // for the prompt number; a snapshot taken before completion would
          // be stale (still null). Setting a non-null execution count also
          // flips the state back to 'idle'.
          if (!hadEnded()) {
            cell.model.executionCount = reply.content.execution_count;
          }
          cell.model.executionState = 'idle';
          if (recordTiming) {
            const started = reply.metadata.started as string | undefined;
            addTiming(cell, {
              ...(started ? { 'shell.execute_reply.started': started } : {}),
              'shell.execute_reply':
                reply.header.date || new Date().toISOString()
            });
          }
        }
      },
      () => {
        // Like `CodeCell.execute`, skip a cell that runs a newer request.
        if (
          !cell.isDisposed &&
          (!cell.outputArea.future || cell.outputArea.future === future)
        ) {
          cell.model.executionState = 'idle';
          const recorded = cell.model.getMetadata('execution') as
            | JSONObject
            | undefined;
          // A failure recorded before this restore keeps its time.
          if (
            recordTiming &&
            future.isDisposed &&
            !recorded?.['execution_failed']
          ) {
            // Record the time when the cell execution was aborted
            const timing: JSONObject = {};
            timing['execution_failed'] =
              storedExecution.failedAt() ?? new Date().toISOString();
            addTiming(cell, timing);
          }
        }
      }
    );
  }

  /**
   * Restore the timing of a detached execution on the cell that holds it now,
   * and record its IOPub timing there from now on, because the original
   * execute() call records it on the model of the previous cell widget.
   */
  function restoreTiming(
    cell: CodeCell,
    storedExecution: IStoredCellExecution
  ): void {
    const { future, isDone, buffered, timing } = storedExecution;
    // An undo or redo of a move can restore the timing of an earlier execution.
    if (timing) {
      cell.model.setMetadata('execution', timing);
    } else {
      cell.model.deleteMetadata('execution');
    }
    for (const buf of buffered) {
      if (buf.channel === 'iopub') {
        addIOPubTiming(cell, buf.msg);
      }
    }
    if (isDone() || future.isDisposed) {
      return;
    }
    const hook = (msg: KernelMessage.IIOPubMessage) => {
      if (!cell.isDisposed) {
        addIOPubTiming(cell, msg);
      }
      return true;
    };
    future.registerMessageHook(hook);
    cell.disposed.connect(() => future.removeMessageHook(hook));
  }

  /**
   * Record the time of a status or execute input message like
   * `CodeCell.execute` does.
   */
  function addIOPubTiming(
    cell: CodeCell,
    msg: KernelMessage.IIOPubMessage
  ): void {
    let label: string;
    // eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
    switch (msg.header.msg_type) {
      case 'status':
        label = `status.${
          (msg as KernelMessage.IStatusMsg).content.execution_state
        }`;
        break;
      case 'execute_input':
        label = 'execute_input';
        break;
      default:
        return;
    }
    // The date was added in version 5.1 of the messaging protocol.
    addTiming(cell, {
      [`iopub.${label}`]: msg.header.date || new Date().toISOString()
    });
  }

  function addTiming(cell: CodeCell, timing: JSONObject): void {
    cell.model.setMetadata('execution', {
      ...(cell.model.getMetadata('execution') as JSONObject | undefined),
      ...timing
    });
  }

  /**
   * Detach the kernel future from a code cell, buffering any messages that
   * arrive while it is detached so they can be replayed on reattach.
   *
   * `detachFuture` clears the IOPub, stdin and reply handlers, so all three
   * channels are buffered here; otherwise a message arriving during the
   * detached window (e.g. an `input()` request on stdin) would be dropped.
   *
   * Returns null if the cell has no active future.
   */
  export function captureExecution(
    cell: CodeCell
  ): IStoredCellExecution | null {
    const pending = pendingOutputExecutions.get(cell);
    if (pending && !cell.outputArea.future) {
      pending.outputs = cell.model.outputs.toJSON();
      pending.displayIdMap = cell.outputArea.displayIdMap;
      pending.timing = cell.model.getMetadata('execution');
      pending.wasRunning = cell.model.executionState === 'running';
      // Outputs wait for the user only once the execution has ended.
      pending.hadEnded = () => true;
      pending.executionCount = cell.model.executionCount;
      return pending;
    }
    const future = cell.outputArea.detachFuture();
    if (!future) {
      return null;
    }
    const displayIdMap = cell.outputArea.displayIdMap;
    const outputs = cell.model.outputs.toJSON();
    let done = false;
    let failedAt: string | undefined;
    void future.done.then(
      () => {
        done = true;
      },
      () => {
        done = true;
        failedAt = new Date().toISOString();
      }
    );
    // Runs after the callbacks above when `done` had already settled.
    let hadEnded = false;
    void Promise.resolve().then(() => {
      hadEnded = done;
    });
    const buffered: IBufferedMessage[] = [];
    future.onIOPub = msg => {
      buffered.push({ channel: 'iopub', msg });
    };
    future.onStdin = msg => {
      buffered.push({ channel: 'stdin', msg });
    };
    future.onReply = msg => {
      buffered.push({ channel: 'reply', msg });
    };
    return {
      cellId: cell.model.id,
      outputs,
      future,
      isDone: () => done,
      failedAt: () => failedAt,
      buffered,
      displayIdMap,
      timing: cell.model.getMetadata('execution'),
      wasRunning: cell.model.executionState === 'running',
      hadEnded: () => hadEnded,
      executionCount: cell.model.executionCount
    };
  }

  /**
   * Recapture cell execution before redoing a deletion or move.
   */
  export function captureRedoExecutions(
    notebook: Notebook
  ): IStoredCellExecution[] | null {
    if (!notebook.model) {
      return null;
    }
    const undoManager = (notebook.model.sharedModel as YNotebook).undoManager;
    const stackItem = undoManager.redoStack[undoManager.redoStack.length - 1];
    const source = stackItem?.meta.get(CELL_EXECUTION_SOURCE_META_KEY);
    if (source !== 'delete' && source !== 'move') {
      return null;
    }
    const storedExecutions = stackItem.meta.get(CELL_EXECUTION_META_KEY) as
      | IStoredCellExecution[]
      | undefined;
    const recapturedExecutions: IStoredCellExecution[] = [];
    storedExecutions?.forEach(({ cellId }) => {
      const cell = notebook.widgets.find(w => w.model.id === cellId);
      if (!(cell instanceof CodeCell)) {
        return;
      }
      const recaptured = captureExecution(cell);
      if (recaptured) {
        recapturedExecutions.push(recaptured);
      }
    });
    return recapturedExecutions.length === 0 ? null : recapturedExecutions;
  }

  /**
   * Reconnect a captured execution to the cell widget that now holds the model.
   *
   * Handles both the "still running" and "already finished" cases.
   */
  export function restoreExecution(
    notebook: Notebook,
    storedExecution: IStoredCellExecution
  ): void {
    if (storedExecution.pendingOutputs) {
      restoreFinishedDeleteExecution(
        notebook,
        storedExecution,
        notebook.translator.load('jupyterlab')
      );
      return;
    }
    const { cellId, future, isDone, buffered, outputs, displayIdMap } =
      storedExecution;
    const cell = notebook.widgets.find(w => w.model.id === cellId);
    if (!(cell instanceof CodeCell)) {
      return;
    }
    if (outputs && !JSONExt.deepEqual(outputs, cell.model.outputs.toJSON())) {
      // Re-apply the output snapshot taken just before the undo: the Y.js
      // undo rolled the outputs back to their state at the time of the
      // undone action. Going through the output area model keeps the
      // in-memory model and the shared model in sync (output changes are
      // not tracked by the undo manager, so this does not pollute history).
      cell.model.outputs.fromJSON(outputs);
    }
    // Like `CodeCell.execute`, use the `recordTiming` value sent with the request.
    const recordTiming = !!future.msg.metadata.recordTiming;
    // Reattach the future (without clearing existing outputs) and replay any
    // messages buffered while it was detached, in arrival order. This is done
    // whether or not the execution has already finished, so that final outputs
    // (or a pending stdin request) that arrived while detached are not lost
    // (e.g. if the kernel completed in the brief window during the undo).
    if (recordTiming) {
      restoreTiming(cell, storedExecution);
    }
    cell.outputArea.reattachFuture(future, displayIdMap);
    for (const buf of buffered) {
      switch (buf.channel) {
        case 'iopub':
          void future.onIOPub(buf.msg);
          break;
        case 'stdin':
          void future.onStdin(buf.msg);
          break;
        case 'reply':
          void future.onReply(buf.msg);
          break;
      }
    }
    buffered.length = 0;
    if (isDone()) {
      // The execution already finished (e.g. it completed or was interrupted
      // during the undo). The resurrected cell may carry a stale 'running'
      // state from its restored snapshot, so reset it synchronously rather
      // than relying solely on the asynchronous `future.done` handler below.
      cell.model.executionState = 'idle';
    } else {
      // Restore the running state on the recreated cell widget.
      cell.model.executionState = 'running';
    }
    syncExecutionStateWithFuture(
      cell,
      storedExecution,
      // The restored timing of an execution that had ended is final.
      recordTiming && storedExecution.wasRunning
    );
  }

  /**
   * Restore a finished deleted cell without applying newer output by default.
   */
  export function restoreFinishedDeleteExecution(
    notebook: Notebook,
    storedExecution: IStoredCellExecution,
    trans: TranslationBundle
  ): void {
    const { cellId, future } = storedExecution;
    const cell = notebook.widgets.find(w => w.model.id === cellId);
    if (!(cell instanceof CodeCell)) {
      return;
    }
    if (
      !JSONExt.deepEqual(storedExecution.outputs, cell.model.outputs.toJSON())
    ) {
      cell.model.outputs.fromJSON(storedExecution.outputs);
    }
    cell.outputArea.displayIdMap = storedExecution.displayIdMap;
    cell.model.executionState = 'idle';
    const recordTiming = !!future.msg.metadata.recordTiming;
    if (recordTiming) {
      restoreTiming(cell, storedExecution);
    }
    syncExecutionStateWithFuture(
      cell,
      storedExecution,
      // The restored timing of an execution that had ended is final.
      recordTiming && storedExecution.wasRunning
    );
    const hasOutputChanges = storedExecution.buffered.some(
      buffered =>
        buffered.channel === 'iopub' &&
        isOutputChangingIOPubMessage(buffered.msg)
    );
    storedExecution.pendingOutputs = hasOutputChanges;
    if (!hasOutputChanges) {
      restoreExecution(notebook, storedExecution);
      return;
    }

    pendingOutputExecutions.set(cell, storedExecution);
    const model = cell.model;
    let notificationId = '';
    const dismiss = () => {
      cell.disposed.disconnect(dismiss);
      model.stateChanged.disconnect(onStateChanged);
      Notification.manager.changed.disconnect(onNotificationChanged);
      pendingOutputExecutions.delete(cell);
      if (notificationId) {
        Notification.dismiss(notificationId);
      }
    };
    const onStateChanged = () => {
      if (model.executionState === 'running') {
        dismiss();
        storedExecution.pendingOutputs = false;
        storedExecution.buffered.length = 0;
        future.dispose();
      }
    };
    // A toast that times out stays in the notification center, so only closing
    // the notification keeps the restored output and reconnects the future.
    const onNotificationChanged = (
      _: unknown,
      change: Notification.IChange
    ) => {
      if (
        change.type !== 'removed' ||
        change.notification.id !== notificationId
      ) {
        return;
      }
      const restore = canRestore();
      dismiss();
      if (restore) {
        storedExecution.pendingOutputs = false;
        storedExecution.buffered.length = 0;
        cell.outputArea.reattachFuture(future);
      }
    };
    const canRestore = () =>
      !cell.isDisposed &&
      pendingOutputExecutions.get(cell) === storedExecution &&
      (!cell.outputArea.future || cell.outputArea.future === future);
    cell.disposed.connect(dismiss);
    model.stateChanged.connect(onStateChanged);
    notificationId = Notification.info(
      trans.__('A restored cell has newer outputs available.'),
      {
        autoClose: NEW_OUTPUTS_NOTIFICATION_AUTO_CLOSE,
        actions: [
          {
            label: trans.__('Show new outputs'),
            displayType: 'accent',
            callback: () => {
              const restore = canRestore();
              dismiss();
              if (restore) {
                storedExecution.pendingOutputs = false;
                // The timing recorded since the undo is newer than the copy.
                storedExecution.timing = model.getMetadata('execution');
                restoreExecution(notebook, storedExecution);
              }
            }
          }
        ]
      }
    );
    Notification.manager.changed.connect(onNotificationChanged);
  }

  /**
   * Notebook cell executor
   */
  // eslint-disable-next-line no-unassigned-vars
  export let executor: INotebookCellExecutor;

  /**
   * A signal that emits whenever a cell completes execution.
   */
  export const executed = new Signal<
    any,
    {
      notebook: Notebook;
      cell: Cell;
      success: boolean;
      error?: KernelError | null;
    }
  >({});

  /**
   * A signal that emits whenever a cell execution is scheduled.
   */
  export const executionScheduled = new Signal<
    any,
    { notebook: Notebook; cell: Cell }
  >({});

  /**
   * A signal that emits when one notebook's cells are all executed.
   */
  export const selectionExecuted = new Signal<
    any,
    { notebook: Notebook; lastCell: Cell }
  >({});

  /**
   * A signal that emits when one notebook's cells are all executed.
   */
  export const outputCleared = new Signal<
    any,
    { notebook: Notebook; cell: Cell }
  >({});

  /**
   * The interface for a widget state.
   */
  export interface IState {
    /**
     * Whether the widget had focus.
     */
    wasFocused: boolean;

    /**
     * The active cell id before the action.
     *
     * We cannot rely on the Cell widget or model as it may be
     * discarded by action such as move.
     */
    activeCellId: string | null;
  }

  /**
   * Get the state of a widget before running an action.
   */
  export function getState(notebook: Notebook): IState {
    return {
      wasFocused: notebook.node.contains(document.activeElement),
      activeCellId: notebook.activeCell?.model.id ?? null
    };
  }

  /**
   * Remember the active cell before an undo or redo. The returned function
   * activates that cell again if the undo or redo replaced it with a new
   * widget, and returns whether the cell moved.
   */
  export function rememberActiveCell(
    notebook: Notebook,
    state: IState
  ): () => boolean {
    const { activeCell, activeCellIndex } = notebook;
    const { activeCellId } = state;
    // Two cells share an id when a cut cell is pasted after undoing the cut
    const isIdShared = notebook.widgets.some(
      cell => cell !== activeCell && cell.model.id === activeCellId
    );
    return () => {
      if (isIdShared || notebook.activeCell?.model.id === activeCellId) {
        return false;
      }
      const index = notebook.widgets.findIndex(
        cell => cell.model.id === activeCellId
      );
      if (index === -1) {
        return false;
      }
      notebook.activeCellIndex = index;
      return index !== activeCellIndex;
    };
  }

  /**
   * Handle the state of a widget after running an action.
   */
  export async function handleState(
    notebook: Notebook,
    state: IState,
    scrollIfNeeded = false
  ): Promise<void> {
    const { activeCell, activeCellIndex } = notebook;
    if (scrollIfNeeded && activeCell) {
      await notebook
        .scrollToItem(
          activeCellIndex,
          'auto',
          0,
          getActiveCellAlignmentPreference(notebook)
        )
        .catch(reason => {
          // no-op
        });
    }
    if (state.wasFocused || notebook.mode === 'edit') {
      notebook.activate();
    }
  }

  /**
   * Get the alignment preference used when scrolling to the active cell.
   *
   * Cells taller than the viewport are aligned to their start so that
   * navigation does not land at the end of long outputs; other cells
   * keep the default `auto` heuristic which minimizes viewport shift.
   */
  function getActiveCellAlignmentPreference(
    notebook: Notebook
  ): 'start' | undefined {
    const viewportHeight = notebook.outerNode.clientHeight;
    const activeCellHeight =
      notebook.activeCell?.node.getBoundingClientRect().height ?? 0;
    return viewportHeight > 0 && activeCellHeight > viewportHeight
      ? 'start'
      : undefined;
  }

  /**
   * Handle the state of a widget after running a run action.
   */
  export async function handleRunState(
    notebook: Notebook,
    state: IState,
    alignPreference?: 'start' | 'end' | 'center' | 'top-center'
  ): Promise<void> {
    const { activeCell, activeCellIndex } = notebook;

    if (activeCell) {
      await notebook
        .scrollToItem(activeCellIndex, 'smart', 0, alignPreference)
        .catch(reason => {
          // no-op
        });
    }
    if (state.wasFocused || notebook.mode === 'edit') {
      notebook.activate();
    }
  }

  /**
   * Run the selected cells.
   *
   * @param notebook Notebook
   * @param cells Cells to run
   * @param sessionContext Notebook session context
   * @param sessionDialogs Session dialogs
   * @param translator Application translator
   */
  export function runCells(
    notebook: Notebook,
    cells: readonly Cell[],
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    const lastCell = cells[cells.length - 1];
    notebook.mode = 'command';

    let skippedCodeCells = false;
    const options: INotebookCellExecutor.IRunCellOptions[] = [];
    for (const cell of cells) {
      if (
        cell.model.type === 'code' &&
        notebook.notebookConfig.enableKernelInitNotification &&
        sessionContext &&
        sessionContext.kernelDisplayStatus === 'initializing' &&
        !skippedCodeCells
      ) {
        skippedCodeCells = true;
        translator = translator || nullTranslator;
        const trans = translator.load('jupyterlab');
        Notification.emit(
          trans.__(
            "Kernel '%1' for '%2' is still initializing. You can run code cells when the kernel has initialized.",
            sessionContext.kernelDisplayName,
            sessionContext.path
          ),
          'warning',
          { autoClose: false }
        );
        continue;
      }
      if (
        cell.model.type === 'code' &&
        notebook.notebookConfig.enableKernelInitNotification &&
        skippedCodeCells
      ) {
        continue;
      }
      options.push(
        cellOptions(notebook, cell, sessionContext, sessionDialogs, translator)
      );
    }
    return executeCells(options)
      .then(success => {
        if (notebook.isDisposed) {
          return false;
        }
        selectionExecuted.emit({
          notebook,
          lastCell
        });
        // Post an update request.
        notebook.update();

        return success && !skippedCodeCells;
      })
      .catch(reason => {
        if (reason.message.startsWith('KernelReplyNotOK')) {
          cells.map(cell => {
            // Remove '*' prompt from cells that didn't execute
            if (
              cell.model.type === 'code' &&
              (cell as CodeCell).model.executionCount == null
            ) {
              (cell.model as ICodeCellModel).executionState = 'idle';
            }
          });
        } else {
          throw reason;
        }

        selectionExecuted.emit({
          notebook,
          lastCell
        });

        notebook.update();

        return false;
      });
  }

  /**
   * Run the selected cells.
   *
   * @param notebook Notebook
   * @param sessionContext Notebook session context
   * @param sessionDialogs Session dialogs
   * @param translator Application translator
   */
  export function runSelected(
    notebook: Notebook,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): Promise<boolean> {
    notebook.mode = 'command';

    let lastIndex = notebook.activeCellIndex;
    const selected = notebook.widgets.filter((child, index) => {
      const active = notebook.isSelectedOrActive(child);

      if (active) {
        lastIndex = index;
      }

      return active;
    });

    notebook.activeCellIndex = lastIndex;
    notebook.deselectAll();

    return runCells(
      notebook,
      selected,
      sessionContext,
      sessionDialogs,
      translator
    );
  }

  /**
   * Build execution options for a cell.
   */
  function cellOptions(
    notebook: Notebook,
    cell: Cell,
    sessionContext?: ISessionContext,
    sessionDialogs?: ISessionContextDialogs,
    translator?: ITranslator
  ): INotebookCellExecutor.IRunCellOptions {
    return {
      cell,
      notebook: notebook.model!,
      notebookConfig: notebook.notebookConfig,
      onCellExecuted: args => {
        executed.emit({ notebook, ...args });
      },
      onCellExecutionScheduled: args => {
        executionScheduled.emit({ notebook, ...args });
      },
      sessionContext,
      sessionDialogs,
      translator
    };
  }

  async function executeCell(
    options: INotebookCellExecutor.IRunCellOptions
  ): Promise<boolean> {
    if (!executor) {
      console.warn(
        'Requesting cell execution without any cell executor defined. Falling back to default execution.'
      );
    }
    return executor ? executor.runCell(options) : defaultRunCell(options);
  }

  async function executeCells(
    options: readonly INotebookCellExecutor.IRunCellOptions[]
  ): Promise<boolean> {
    if (options.length && executor?.runCells) {
      return executor.runCells(options);
    }
    const results = await Promise.all(
      options.map(option => executeCell(option))
    );
    return results.every(result => result);
  }

  /**
   * Return a deep copy of cells with code cell outputs and execution_count cleared.
   *
   * @param cells - The cells to process.
   * @returns New cell objects.
   */
  export function stripCodeCellOutputs(
    cells: nbformat.IBaseCell[]
  ): nbformat.IBaseCell[] {
    return cells.map(cell => {
      const copy = JSONExt.deepCopy(cell) as nbformat.ICell;
      if (copy && nbformat.isCode(copy)) {
        copy.outputs = [];
        copy.execution_count = null;
      }
      return copy;
    });
  }

  /**
   * Return a deep copy of cells with trust removed for system clipboard paste.
   *
   * System clipboard data is plain text and has no authenticated JupyterLab
   * provenance, so it must not confer trusted-output authority.
   *
   * @param cells - The cells to process.
   * @returns New cell objects.
   */
  export function untrustSystemClipboardCells(
    cells: nbformat.IBaseCell[]
  ): nbformat.IBaseCell[] {
    return cells.map(cell => {
      const copy = JSONExt.deepCopy(cell) as nbformat.ICell;
      copy.metadata =
        copy.metadata && JSONExt.isObject(copy.metadata) ? copy.metadata : {};

      if (nbformat.isCode(copy)) {
        copy.metadata.trusted = false;
      } else {
        delete copy.metadata.trusted;
      }
      return copy;
    });
  }

  /**
   * Get the selected cell(s) without affecting the clipboard.
   *
   * @param notebook - The target notebook widget.
   * @param preserveMetadata - Whether to preserve cell metadata in the returned cells.
   *
   * @returns A list of 0 or more selected cells
   */
  export function selectedCells(
    notebook: Notebook,
    preserveMetadata: boolean = false
  ): nbformat.ICell[] {
    return cellsToJSON(selectedCellWidgets(notebook), preserveMetadata);
  }

  /**
   * Get the selected or active cell widgets, with the hidden cells of the
   * collapsed headings among them.
   */
  export function selectedCellWidgets(notebook: Notebook): Cell[] {
    const cellsToInclude = new Set<Cell>();

    // Collect all selected/active cells and expand collapsed sections
    for (let i = 0; i < notebook.widgets.length; i++) {
      const cell = notebook.widgets[i];
      if (notebook.isSelectedOrActive(cell)) {
        cellsToInclude.add(cell);

        // If this is a collapsed markdown cell, add all its children
        if (
          cell instanceof MarkdownCell &&
          cell.headingCollapsed &&
          cell.numberChildNodes > 0
        ) {
          for (let j = i + 1; j <= i + cell.numberChildNodes; j++) {
            if (notebook.widgets[j]) {
              cellsToInclude.add(notebook.widgets[j]);
            }
          }
        }
      }
    }

    return Array.from(cellsToInclude);
  }

  /**
   * Convert cell widgets to cell data.
   *
   * @param cells - The cell widgets.
   * @param preserveMetadata - Whether to preserve the `deletable` metadata.
   */
  export function cellsToJSON(
    cells: Cell[],
    preserveMetadata: boolean = false
  ): nbformat.ICell[] {
    return cells
      .map(cell => cell.model.toJSON())
      .map(cellJSON => {
        if (
          !preserveMetadata &&
          (cellJSON.metadata as JSONObject).deletable !== undefined
        ) {
          delete (cellJSON.metadata as JSONObject).deletable;
        }
        return cellJSON;
      });
  }

  /**
   * Copy or cut the selected cell data to the application clipboard.
   *
   * @param notebook - The target notebook widget.
   *
   * @param cut - True if the cells should be cut, false if they should be copied.
   *
   * @param preserveMetadata - Whether to preserve cell metadata in the copied cells.
   */
  export function copyOrCut(
    notebook: Notebook,
    cut: boolean,
    preserveMetadata: boolean = false
  ): void {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = getState(notebook);
    const clipboard = Clipboard.getInstance();

    notebook.mode = 'command';
    clipboard.clear();

    const data = Private.selectedCells(notebook, preserveMetadata);

    clipboard.setData(JUPYTER_CELL_MIME, data);
    if (cut) {
      deleteCells(notebook);
    } else {
      notebook.deselectAll();
    }
    if (cut) {
      notebook.recordCellClipboardInteraction('cut', data);
    } else {
      notebook.recordCellClipboardInteraction('copy', data);
    }
    void handleState(notebook, state);
  }

  /**
   * Copy or cut the selected cell data to the system clipboard.
   *
   * @param notebook - The target notebook widget.
   *
   * @param cut - True if the cells should be cut, false if they should be copied.
   *
   * @param preserveMetadata - Whether to preserve cell metadata in the copied cells.
   */
  export async function copyOrCutToSystemClipboard(
    notebook: Notebook,
    cut: boolean,
    preserveMetadata: boolean = false
  ): Promise<void> {
    if (!notebook.model || !notebook.activeCell) {
      return;
    }

    const state = getState(notebook);
    const clipboard = SystemClipboard.getInstance();

    notebook.mode = 'command';
    clipboard.clear();

    const data = Private.selectedCells(notebook, preserveMetadata);

    await clipboard.setData(JUPYTER_CELL_MIME, data);
    if (cut) {
      deleteCells(notebook);
    } else {
      notebook.deselectAll();
    }
    if (cut) {
      notebook.recordCellClipboardInteraction('cut', data);
    } else {
      notebook.recordCellClipboardInteraction('copy', data);
    }
    void handleState(notebook, state);
  }

  /**
   * Change the selected cell type(s).
   *
   * @param notebook - The target notebook widget.
   *
   * @param value - The target cell type.
   *
   * #### Notes
   * It should preserve the widget mode.
   * This action can be undone.
   * The existing selection will be cleared.
   * Any cells converted to markdown will be unrendered.
   */
  export function changeCellType(
    notebook: Notebook,
    value: nbformat.CellType,
    options?: {
      translator?: ITranslator;
      headingLevel?: number;
    }
  ): void {
    const { translator, headingLevel } = options ?? {};
    const notebookSharedModel = notebook.model!.sharedModel;
    notebook.widgets.forEach((child, index) => {
      if (!notebook.isSelectedOrActive(child)) {
        return;
      }
      if (
        child.model.type === 'code' &&
        (child as CodeCell).outputArea.pendingInput
      ) {
        const trans = (translator ?? nullTranslator).load('jupyterlab');
        // Do not permit changing cell type when input is pending
        void showDialog({
          title: trans.__('Cell type not changed due to pending input'),
          body: trans.__(
            'The cell type has not been changed to avoid kernel deadlock as this cell has pending input! Submit your pending input and try again.'
          ),
          buttons: [Dialog.okButton()]
        });
        return;
      }
      if (child.model.getMetadata('editable') == false) {
        const trans = (translator ?? nullTranslator).load('jupyterlab');
        // Do not permit changing cell type when the cell is readonly
        void showDialog({
          title: trans.__('Cell is read-only'),
          body: trans.__('The cell is read-only, its type cannot be changed!'),
          buttons: [Dialog.okButton()]
        });
        return;
      }
      if (child.model.type !== value) {
        const raw = child.model.toJSON();
        let newSource = raw.source as string;
        if (headingLevel !== undefined) {
          newSource = Private.setMarkdownHeader(newSource, headingLevel);
        }
        // Detach future before the transaction so dispose() does not cancel it.
        const storedExecution =
          child instanceof CodeCell
            ? Private.captureExecution(child)
            : undefined;
        notebookSharedModel.transact(() => {
          notebookSharedModel.deleteCell(index);
          if (value === 'code') {
            // After change of type outputs are deleted so cell can be trusted.
            raw.metadata.trusted = true;
          } else {
            // Otherwise clear the metadata as trusted is only "valid" on code
            // cells (since other cell types cannot have outputs).
            raw.metadata.trusted = undefined;
          }
          const newCell = notebookSharedModel.insertCell(index, {
            id: raw.id,
            cell_type: value,
            source: newSource,
            metadata: raw.metadata
          });
          if (raw.attachments && ['markdown', 'raw'].includes(value)) {
            (newCell as ISharedAttachmentsCell).attachments =
              raw.attachments as nbformat.IAttachments;
          }
        });
        if (storedExecution) {
          const undoManager = (notebookSharedModel as YNotebook).undoManager;
          const lastItem =
            undoManager.undoStack[undoManager.undoStack.length - 1];
          lastItem?.meta.set(Private.CELL_EXECUTION_META_KEY, [
            storedExecution
          ]);
          lastItem?.meta.set(
            Private.CELL_EXECUTION_SOURCE_META_KEY,
            'change-cell-type'
          );
        }
      } else if (value === 'markdown' && headingLevel !== undefined) {
        notebookSharedModel.transact(() => {
          child.model.sharedModel.setSource(
            Private.setMarkdownHeader(
              child.model.sharedModel.getSource(),
              headingLevel
            )
          );
        });
      }
      if (value === 'markdown') {
        // Fetch the new widget and unrender it.
        child = notebook.widgets[index];
        (child as MarkdownCell).rendered = false;
      }
    });
    notebook.deselectAll();
  }

  /**
   * Delete the selected cells.
   *
   * @param notebook - The target notebook widget.
   *
   * #### Notes
   * The cell after the last selected cell will be activated.
   * If the last cell is deleted, then the previous one will be activated.
   * It will add a code cell if all cells are deleted.
   * This action can be undone.
   */
  export function deleteCells(notebook: Notebook): void {
    const model = notebook.model!;
    const sharedModel = model.sharedModel;
    const toDelete: number[] = [];
    const cellsToDeleteSet = new Set<number>();

    notebook.mode = 'command';

    // Find the cells to delete, expanding collapsed sections.
    notebook.widgets.forEach((child, index) => {
      const deletable = child.model.getMetadata('deletable') !== false;

      if (notebook.isSelectedOrActive(child) && deletable) {
        cellsToDeleteSet.add(index);
        notebook.model?.deletedCells.push(child.model.id);

        // If this is a collapsed markdown cell, mark all its children for deletion
        if (
          child instanceof MarkdownCell &&
          child.headingCollapsed &&
          child.numberChildNodes > 0
        ) {
          for (let j = index + 1; j <= index + child.numberChildNodes; j++) {
            if (notebook.widgets[j]) {
              const childDeletable =
                notebook.widgets[j].model.getMetadata('deletable') !== false;
              if (childDeletable) {
                cellsToDeleteSet.add(j);
                notebook.model?.deletedCells.push(notebook.widgets[j].model.id);
              }
            }
          }
        }
      }
    });

    toDelete.push(...Array.from(cellsToDeleteSet).sort((a, b) => a - b));

    // If cells are not deletable, we may not have anything to delete.
    if (toDelete.length > 0) {
      // Detach futures before the transaction so dispose() does not cancel them.
      const storedExecutions: Private.IStoredCellExecution[] = [];
      toDelete.forEach(index => {
        const cell = notebook.widgets[index];
        if (!(cell instanceof CodeCell)) {
          return;
        }
        const stored = Private.captureExecution(cell);
        if (stored) {
          storedExecutions.push(stored);
        }
      });

      // Delete the cells as one undo event.
      sharedModel.transact(() => {
        // Delete cells in reverse order to maintain the correct indices.
        toDelete.reverse().forEach(index => {
          sharedModel.deleteCell(index);
        });

        // Add a new cell if the notebook is empty. This is done
        // within the compound operation to make the deletion of
        // a notebook's last cell undoable.
        if (sharedModel.cells.length == toDelete.length) {
          sharedModel.insertCell(0, {
            cell_type: notebook.notebookConfig.defaultCell,
            metadata:
              notebook.notebookConfig.defaultCell === 'code'
                ? {
                    // This is an empty cell created in empty notebook, thus is trusted
                    trusted: true
                  }
                : {}
          });
        }
      });
      if (storedExecutions.length > 0) {
        const undoManager = (sharedModel as YNotebook).undoManager;
        const lastItem =
          undoManager.undoStack[undoManager.undoStack.length - 1];
        lastItem?.meta.set(Private.CELL_EXECUTION_META_KEY, storedExecutions);
        lastItem?.meta.set(Private.CELL_EXECUTION_SOURCE_META_KEY, 'delete');
      }
      // Select the *first* interior cell not deleted or the cell
      // *after* the last selected cell.
      // Note: The activeCellIndex is clamped to the available cells,
      // so if the last cell is deleted the previous cell will be activated.
      // The *first* index is the index of the last cell in the initial
      // toDelete list due to the `reverse` operation above.
      notebook.activeCellIndex = toDelete[0] - toDelete.length + 1;
    }

    // Deselect any remaining, undeletable cells. Do this even if we don't
    // delete anything so that users are aware *something* happened.
    notebook.deselectAll();
  }

  /**
   * Set the markdown header level of a cell source.
   */
  export function setMarkdownHeader(source: string, level: number): string {
    // Remove existing header or leading white space.
    const regex = /^#+\s*|^\s*/;
    const newHeader = Array(level + 1).join('#') + ' ';
    const matches = regex.exec(source);

    if (matches) {
      source = source.slice(matches[0].length);
    }
    return newHeader + source;
  }

  /** Functionality related to collapsible headings */
  export namespace Headings {
    /** Find the heading that is parent to cell.
     *
     * @param childCell - The cell that is child to the sought heading
     * @param notebook - The target notebook widget
     * @param includeChildCell [default=false] - if set to true and childCell is a heading itself, the childCell will be returned
     * @param returnIndex [default=false] - if set to true, the cell index is returned rather than the cell object.
     *
     * @returns the (index | Cell object) of the parent heading or (-1 | null) if there is no parent heading.
     */
    export function findParentHeading(
      childCell: Cell,
      notebook: Notebook,
      includeChildCell = false,
      returnIndex = false
    ): number | Cell | null {
      let cellIdx =
        notebook.widgets.indexOf(childCell) - (includeChildCell ? 1 : 0);
      while (cellIdx >= 0) {
        let headingInfo = NotebookActions.getHeadingInfo(
          notebook.widgets[cellIdx]
        );
        if (headingInfo.isHeading) {
          return returnIndex ? cellIdx : notebook.widgets[cellIdx];
        }
        cellIdx--;
      }
      return returnIndex ? -1 : null;
    }

    /** Find heading above with leq level than baseCell heading level.
     *
     * @param baseCell - cell relative to which so search
     * @param notebook - target notebook widget
     * @param returnIndex [default=false] - if set to true, the cell index is returned rather than the cell object.
     *
     * @returns the (index | Cell object) of the found heading or (-1 | null) if no heading found.
     */
    export function findLowerEqualLevelParentHeadingAbove(
      baseCell: Cell,
      notebook: Notebook,
      returnIndex = false
    ): number | Cell | null {
      let baseHeadingLevel = Private.Headings.determineHeadingLevel(
        baseCell,
        notebook
      );
      if (baseHeadingLevel == -1) {
        baseHeadingLevel = 1; // if no heading level can be determined, assume we're on level 1
      }

      // find the heading above with heading level <= baseHeadingLevel and return its index
      let cellIdx = notebook.widgets.indexOf(baseCell) - 1;
      while (cellIdx >= 0) {
        let cell = notebook.widgets[cellIdx];
        let headingInfo = NotebookActions.getHeadingInfo(cell);
        if (
          headingInfo.isHeading &&
          headingInfo.headingLevel <= baseHeadingLevel
        ) {
          return returnIndex ? cellIdx : cell;
        }
        cellIdx--;
      }
      return returnIndex ? -1 : null; // no heading found
    }

    /** Find next heading with equal or lower level.
     *
     * @param baseCell - cell relative to which so search
     * @param notebook - target notebook widget
     * @param returnIndex [default=false] - if set to true, the cell index is returned rather than the cell object.
     *
     * @returns the (index | Cell object) of the found heading or (-1 | null) if no heading found.
     */
    export function findLowerEqualLevelHeadingBelow(
      baseCell: Cell,
      notebook: Notebook,
      returnIndex = false
    ): number | Cell | null {
      let baseHeadingLevel = Private.Headings.determineHeadingLevel(
        baseCell,
        notebook
      );
      if (baseHeadingLevel == -1) {
        baseHeadingLevel = 1; // if no heading level can be determined, assume we're on level 1
      }
      let cellIdx = notebook.widgets.indexOf(baseCell) + 1;
      while (cellIdx < notebook.widgets.length) {
        let cell = notebook.widgets[cellIdx];
        let headingInfo = NotebookActions.getHeadingInfo(cell);
        if (
          headingInfo.isHeading &&
          headingInfo.headingLevel <= baseHeadingLevel
        ) {
          return returnIndex ? cellIdx : cell;
        }
        cellIdx++;
      }
      return returnIndex ? -1 : null;
    }

    /** Find next heading.
     *
     * @param baseCell - cell relative to which so search
     * @param notebook - target notebook widget
     * @param returnIndex [default=false] - if set to true, the cell index is returned rather than the cell object.
     *
     * @returns the (index | Cell object) of the found heading or (-1 | null) if no heading found.
     */
    export function findHeadingBelow(
      baseCell: Cell,
      notebook: Notebook,
      returnIndex = false
    ): number | Cell | null {
      let cellIdx = notebook.widgets.indexOf(baseCell) + 1;
      while (cellIdx < notebook.widgets.length) {
        let cell = notebook.widgets[cellIdx];
        let headingInfo = NotebookActions.getHeadingInfo(cell);
        if (headingInfo.isHeading) {
          return returnIndex ? cellIdx : cell;
        }
        cellIdx++;
      }
      return returnIndex ? -1 : null;
    }

    /** Determine the heading level of a cell.
     *
     * @param baseCell - The cell of which the heading level shall be determined
     * @param notebook - The target notebook widget
     *
     * @returns the heading level or -1 if there is no parent heading
     *
     * #### Notes
     * If the baseCell is a heading itself, the heading level of baseCell is returned.
     * If the baseCell is not a heading itself, the level of the parent heading is returned.
     * If there is no parent heading, -1 is returned.
     */
    export function determineHeadingLevel(
      baseCell: Cell,
      notebook: Notebook
    ): number {
      let headingInfoBaseCell = NotebookActions.getHeadingInfo(baseCell);
      // fill baseHeadingLevel or return null if there is no heading at or above baseCell
      if (headingInfoBaseCell.isHeading) {
        return headingInfoBaseCell.headingLevel;
      } else {
        let parentHeading = findParentHeading(
          baseCell,
          notebook,
          true
        ) as Cell | null;
        if (parentHeading == null) {
          return -1;
        }
        return NotebookActions.getHeadingInfo(parentHeading).headingLevel;
      }
    }

    /** Insert a new heading cell at given position.
     *
     * @param cellIndex - where to insert
     * @param headingLevel - level of the new heading
     * @param notebook - target notebook
     *
     * #### Notes
     * Enters edit mode after insert.
     */
    export async function insertHeadingAboveCellIndex(
      cellIndex: number,
      headingLevel: number,
      notebook: Notebook
    ): Promise<void> {
      headingLevel = Math.min(Math.max(headingLevel, 1), 6);
      const state = Private.getState(notebook);
      const model = notebook.model!;
      const sharedModel = model!.sharedModel;
      sharedModel.insertCell(cellIndex, {
        cell_type: 'markdown',
        source: '#'.repeat(headingLevel) + ' '
      });
      notebook.activeCellIndex = cellIndex;
      if (notebook.activeCell?.inViewport === false) {
        await signalToPromise(notebook.activeCell.inViewportChanged, 200).catch(
          () => {
            // no-op
          }
        );
      }
      notebook.deselectAll();

      void Private.handleState(notebook, state, true);
      notebook.mode = 'edit';
      notebook.widgets[cellIndex].setHidden(false);
    }
  }
}
