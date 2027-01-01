// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Dialog, showDialog, showErrorMessage } from '@jupyterlab/apputils';
import type { DocumentRegistry } from '@jupyterlab/docregistry';
import { PathExt } from '@jupyterlab/coreutils';
import type { Contents } from '@jupyterlab/services';
import type { ITranslator, TranslationBundle } from '@jupyterlab/translation';
import { nullTranslator } from '@jupyterlab/translation';
import type { JSONObject } from '@lumino/coreutils';
import { Widget } from '@lumino/widgets';
import type { IDocumentManager, IDocumentManagerDialogs } from './';

/**
 * The class name added to file dialogs.
 */
const FILE_DIALOG_CLASS = 'jp-FileDialog';

/**
 * The class name added for the new name label in the rename dialog
 */
const RENAME_NEW_NAME_TITLE_CLASS = 'jp-new-name-title';

/**
 * A stripped-down interface for a file container.
 */
export interface IFileContainer extends JSONObject {
  /**
   * The list of item names in the current working directory.
   */
  items: string[];
  /**
   * The current working directory of the file container.
   */
  path: string;
}

/**
 * Namespace for DocumentManagerDialogs.
 */
export namespace DocumentManagerDialogs {
  export interface IOptions {
    translator?: ITranslator;
  }
}

/**
 * Default implementation of IDocumentManagerDialogs.
 */
export class DocumentManagerDialogs implements IDocumentManagerDialogs {
  constructor(options: DocumentManagerDialogs.IOptions = {}) {
    this._translator = options.translator || nullTranslator;
  }

  /**
   * Show a dialog to rename a file.
   */
  async rename(context: DocumentRegistry.Context): Promise<void | null> {
    const trans = this._translator.load('jupyterlab');
    const localPath = context.localPath.split('/');
    const fileName = localPath.pop() || context.localPath;
    const handler = new RenameHandler(fileName, this._translator);

    const result = await showDialog({
      title: trans.__('Rename File'),
      body: handler,
      buttons: [
        Dialog.cancelButton(),
        Dialog.okButton({
          label: trans.__('Rename'),
          ariaLabel: trans.__('Rename File')
        })
      ],
      focusNodeSelector: 'input'
    });

    if (!result.button.accept) {
      return null;
    }

    const newPath = result.value;

    if (!newPath || newPath === fileName) {
      return null;
    }

    if (!isValidFileName(newPath)) {
      void showErrorMessage(
        trans.__('Rename Error'),
        Error(
          trans.__(
            '"%1" is not a valid name for a file. Names must have nonzero length, and cannot include "/", "\\", or ":"',
            result.value
          )
        )
      );
      return null;
    }
    return context.rename(newPath);
  }

  /**
   * Show a dialog asking whether to close a document.
   */
  async confirmClose(
    options: IDocumentManagerDialogs.ConfirmClose.IOptions
  ): Promise<IDocumentManagerDialogs.ConfirmClose.IResult> {
    const trans = this._translator.load('jupyterlab');
    const { fileName, isDirty } = options;

    const buttons = [
      Dialog.cancelButton(),
      Dialog.okButton({
        label: isDirty ? trans.__('Close and save') : trans.__('Close'),
        ariaLabel: isDirty
          ? trans.__('Close and save Document')
          : trans.__('Close Document')
      })
    ];
    if (isDirty) {
      buttons.splice(
        1,
        0,
        Dialog.warnButton({
          label: trans.__('Close without saving'),
          ariaLabel: trans.__('Close Document without saving')
        })
      );
    }

    const confirm = await showDialog({
      title: trans.__('Confirmation'),
      body: trans.__('Please confirm you want to close "%1".', fileName),
      checkbox: isDirty
        ? null
        : {
            label: trans.__('Do not ask me again.'),
            caption: trans.__(
              'If checked, no confirmation to close a document will be asked in the future.'
            )
          },
      buttons
    });

    const shouldClose = confirm.button.accept;
    const ignoreSave = isDirty ? confirm.button.displayType === 'warn' : true;
    const doNotAskAgain = confirm.isChecked === true;

    return { shouldClose, ignoreSave, doNotAskAgain };
  }

  /**
   * Show a dialog asking whether to save before closing a dirty document.
   */
  async saveBeforeClose(
    options: IDocumentManagerDialogs.SaveBeforeClose.IOptions
  ): Promise<IDocumentManagerDialogs.SaveBeforeClose.IResult> {
    const trans = this._translator.load('jupyterlab');
    const { fileName, writable } = options;

    const saveLabel = writable ? trans.__('Save') : trans.__('Save as');

    const result = await showDialog({
      title: trans.__('Save your work'),
      body: trans.__('Save changes in "%1" before closing?', fileName),
      buttons: [
        Dialog.cancelButton(),
        Dialog.warnButton({
          label: trans.__('Discard'),
          ariaLabel: trans.__('Discard changes to file')
        }),
        Dialog.okButton({ label: saveLabel })
      ]
    });

    const shouldClose = result.button.accept;
    const ignoreSave = result.button.displayType === 'warn';

    return { shouldClose, ignoreSave };
  }

  private _translator: ITranslator;
}
/**
 * Rename a file with a dialog.
 *
 * @deprecated You should use {@link DocumentManagerDialogs.rename}
 */
export function renameDialog(
  manager: IDocumentManager,
  context: DocumentRegistry.Context,
  translator?: ITranslator,
  dialogs?: IDocumentManagerDialogs
): Promise<void | null> {
  if (dialogs) {
    return dialogs.rename(context);
  }
  const newDialogs = new DocumentManagerDialogs({ translator: translator });
  return newDialogs.rename(context);
}

/**
 * shouldOverwriteOrRename funtion Widget, contruct html code ui for this function.
 */
class RenameConflictDialogBody extends Widget {
  readonly inputNode: HTMLInputElement;
  readonly statusNode: HTMLElement;

  constructor(oldName: string, newName: string, translator: TranslationBundle) {
    super({ node: document.createElement('div') });

    this.addClass('jp-RenameConflictDialog');

    const currentLabel = document.createElement('label');
    currentLabel.textContent = translator.__('Current filename');

    const currentName = document.createElement('div');
    currentName.textContent = oldName;

    const newLabel = document.createElement('label');
    newLabel.textContent = translator.__('New filename');

    this.inputNode = document.createElement('input');
    this.inputNode.type = 'text';
    this.inputNode.value = newName;
    this.inputNode.className = 'jp-mod-styled';

    this.statusNode = document.createElement('div');
    this.statusNode.className = 'jp-RenameConflictDialog-status';

    this.node.append(
      currentLabel,
      currentName,
      newLabel,
      this.inputNode,
      this.statusNode
    );
  }

  getValue(): string {
    return this.inputNode.value.trim();
  }
}
/**
 * Rename a file, asking for confirmation if it is overwriting another.
 */
export function renameFile(
  manager: IDocumentManager,
  oldPath: string,
  newPath: string
): Promise<Contents.IModel | null> {
  return manager.rename(oldPath, newPath).catch(async error => {
    if (error?.response?.status !== 409) {
      throw error;
    }

    // Do not allow overwriting directories.
    const existing = await manager.services.contents
      .get(newPath, { content: false })
      .catch(() => null);

    if (existing?.type === 'directory') {
      throw error;
    }

    // Open the rename/overwrite dialog.
    return shouldOverwriteOrRename(manager, oldPath, newPath);
  });
}
/**
 * Ask the user whether to overwrite a file Or rename.
 */
export function shouldOverwriteOrRename(
  manager: IDocumentManager,
  oldPath: string,
  newPath: string,
  translator: ITranslator = nullTranslator
): Promise<Contents.IModel | null> {
  const trans = translator.load('jupyterlab');

  const oldName = PathExt.basename(oldPath);
  const newName = PathExt.basename(newPath);

  const body = new RenameConflictDialogBody(oldName, newName, trans);

  const renameButton = Dialog.okButton({
    label: trans.__('Rename'),
    ariaLabel: trans.__('Rename File')
  });

  const overwriteButton = Dialog.warnButton({
    label: trans.__('Overwrite'),
    ariaLabel: trans.__('Overwrite Existing File')
  });

  const dialog = new Dialog({
    title: trans.__('Rename file'),
    body,
    buttons: [Dialog.cancelButton(), renameButton, overwriteButton],
    focusNodeSelector: 'input',
    defaultButton: 1,
    hasClose: false
  });

  const answer = Private.overwritePrompts.then(async () => {
    const resultPromise = dialog.launch();

    await dialog.ready;

    const buttons = dialog.node.querySelectorAll<HTMLButtonElement>('button');

    const renameNode = buttons[1];
    const overwriteNode = buttons[2];

    let requestId = 0;

    const updateState = async (): Promise<void> => {
      const currentRequest = ++requestId;
      const name = body.getValue();

      // Invalid or unchanged names cannot be submitted.
      if (!isValidFileName(name) || name === oldName) {
        renameNode.disabled = true;
        overwriteNode.disabled = true;

        body.statusNode.textContent = trans.__('Enter a valid new filename.');

        return;
      }

      const destination = PathExt.join(PathExt.dirname(oldPath), name);

      try {
        const item = await manager.services.contents.get(destination, {
          content: false
        });

        // Ignore an outdated asynchronous response.
        if (currentRequest !== requestId) {
          return;
        }

        if (item.type === 'directory') {
          renameNode.disabled = true;
          overwriteNode.disabled = true;

          body.statusNode.textContent = trans.__(
            'A directory with this name already exists.'
          );

          return;
        }

        // Existing file: only Overwrite is enabled.
        renameNode.disabled = true;
        overwriteNode.disabled = false;

        body.statusNode.textContent = trans.__(
          'A file with this name already exists.'
        );
      } catch (error) {
        if (currentRequest !== requestId) {
          return;
        }

        const statusCode = (error as { response?: { status?: number } })
          ?.response?.status;

        if (statusCode === 404) {
          // New filename: only Rename is enabled.
          renameNode.disabled = false;
          overwriteNode.disabled = true;

          body.statusNode.textContent = trans.__('This filename is available.');
        } else {
          renameNode.disabled = true;
          overwriteNode.disabled = true;

          body.statusNode.textContent = trans.__(
            'Unable to check whether this filename exists.'
          );
        }
      }
    };

    body.inputNode.addEventListener('input', () => {
      void updateState();
    });

    // Initial state: check the conflicting filename.
    await updateState();

    const result = await resultPromise;

    if (!result.button.accept || !result.value) {
      return null;
    }

    const finalName = result.value.trim();

    if (!isValidFileName(finalName) || finalName === oldName) {
      return null;
    }

    const finalPath = PathExt.join(PathExt.dirname(oldPath), finalName);

    if (result.button.label === overwriteButton.label) {
      // Verify the destination again before replacing it.
      const latest = await manager.services.contents.get(finalPath, {
        content: false
      });

      if (latest.type === 'directory') {
        throw new Error(trans.__('Cannot overwrite a directory.'));
      }

      return manager.overwrite(oldPath, finalPath);
    }

    // Rename selected.
    return manager.rename(oldPath, finalPath);
  });

  // Keep the existing overwrite-dialog queue working.
  Private.overwritePrompts = answer.then(
    () => true,
    () => false
  );

  return answer;
}
/**
 * Ask the user whether to overwrite an existing file during upload.
 */
export function shouldOverwriteUpload(
  path: string,
  translator?: ITranslator
): Promise<boolean> {
  translator = translator || nullTranslator;
  const trans = translator.load('jupyterlab');

  const options = {
    title: trans.__('Overwrite file?'),
    body: trans.__('"%1" already exists, overwrite?', path),
    buttons: [
      Dialog.cancelButton(),
      Dialog.warnButton({
        label: trans.__('Overwrite'),
        ariaLabel: trans.__('Overwrite Existing File')
      })
    ],
    skipQueue: true
  };
  // The dialog skips the launch queue, so show one prompt at a time here.
  const answer = Private.overwritePrompts
    .then(() => showDialog(options))
    .then(result => result.button.accept);
  Private.overwritePrompts = answer.catch(() => false);
  return answer;
}

/**
 * Test whether a name is a valid file name
 *
 * Disallows "/", "\", and ":" in file names, as well as names with zero length.
 */
export function isValidFileName(name: string): boolean {
  const validNameExp = /[/\\:]/;
  return name.length > 0 && !validNameExp.test(name);
}

/**
 * A widget used to rename a file.
 */
class RenameHandler extends Widget {
  /**
   * Construct a new "rename" dialog.
   */
  constructor(oldPath: string, translator?: ITranslator) {
    super({ node: Private.createRenameNode(oldPath, translator) });
    this.addClass(FILE_DIALOG_CLASS);
    const ext = PathExt.extname(oldPath);
    const value = (this.inputNode.value = PathExt.basename(oldPath));
    this.inputNode.setSelectionRange(0, value.length - ext.length);
  }

  /**
   * Get the input text node.
   */
  get inputNode(): HTMLInputElement {
    return this.node.getElementsByTagName('input')[0] as HTMLInputElement;
  }

  /**
   * Get the value of the widget.
   */
  getValue(): string {
    return this.inputNode.value;
  }
}

/**
 * A namespace for private data.
 */
namespace Private {
  /**
   * The answer to the last overwrite prompt, which the next prompt waits for.
   */
  export let overwritePrompts: Promise<boolean> = Promise.resolve(true);

  /**
   * Create the node for a rename handler.
   */
  export function createRenameNode(
    oldPath: string,
    translator?: ITranslator
  ): HTMLElement {
    translator = translator || nullTranslator;
    const trans = translator.load('jupyterlab');

    const body = document.createElement('div');
    const existingLabel = document.createElement('label');
    existingLabel.textContent = trans.__('File Path');
    const existingPath = document.createElement('span');
    existingPath.textContent = oldPath;

    const nameTitle = document.createElement('label');
    nameTitle.textContent = trans.__('New Name');
    nameTitle.className = RENAME_NEW_NAME_TITLE_CLASS;
    const name = document.createElement('input');

    body.appendChild(existingLabel);
    body.appendChild(existingPath);
    body.appendChild(nameTitle);
    body.appendChild(name);
    return body;
  }
}
