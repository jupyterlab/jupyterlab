// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
import type { ISessionContext } from '@jupyterlab/apputils';
import { Dialog, Printing, showDialog } from '@jupyterlab/apputils';
import type { IMarkdownCellModel } from '@jupyterlab/cells';
import { isMarkdownCellModel } from '@jupyterlab/cells';
import type { IChangedArgs } from '@jupyterlab/coreutils';
import { PageConfig } from '@jupyterlab/coreutils';
import type { DocumentRegistry } from '@jupyterlab/docregistry';
import { DocumentWidget } from '@jupyterlab/docregistry';
import type * as nbformat from '@jupyterlab/nbformat';
import type { Kernel, KernelMessage, Session } from '@jupyterlab/services';
import type { ITranslator } from '@jupyterlab/translation';
import type { IMapChange } from '@jupyter/ydoc';
import { JSONExt, Token } from '@lumino/coreutils';
import { Debouncer } from '@lumino/polling';
import type { INotebookModel } from './model';
import type { StaticNotebook } from './widget';
import { Notebook } from './widget';
import type { Message } from '@lumino/messaging';

/**
 * The class name added to notebook panels.
 */
const NOTEBOOK_PANEL_CLASS = 'jp-NotebookPanel';

const NOTEBOOK_PANEL_TOOLBAR_CLASS = 'jp-NotebookPanel-toolbar';

const NOTEBOOK_PANEL_NOTEBOOK_CLASS = 'jp-NotebookPanel-notebook';

/**
 * How long to wait after an edit before restoring missing attachments.
 */
const RESTORE_ATTACHMENTS_DELAY = 300;

/**
 * A widget that hosts a notebook toolbar and content area.
 *
 * #### Notes
 * The widget keeps the document metadata in sync with the current
 * kernel on the context.
 */
export class NotebookPanel extends DocumentWidget<Notebook, INotebookModel> {
  /**
   * Construct a new notebook panel.
   */
  constructor(options: DocumentWidget.IOptions<Notebook, INotebookModel>) {
    super(options);

    // Set up CSS classes
    this.addClass(NOTEBOOK_PANEL_CLASS);
    this.toolbar.addClass(NOTEBOOK_PANEL_TOOLBAR_CLASS);
    this.content.addClass(NOTEBOOK_PANEL_NOTEBOOK_CLASS);

    // Set up things related to the context
    this.content.model = this.context.model;
    this.context.model.stateChanged.connect(
      this._onNotebookModelStateChanged,
      this
    );
    this._updateViewOnly();
    this.context.sessionContext.kernelChanged.connect(
      this._onKernelChanged,
      this
    );
    this.context.sessionContext.statusChanged.connect(
      this._onSessionStatusChanged,
      this
    );
    this.context.sessionContext.kernelPreferenceChanged.connect(
      this._onKernelPreferenceChanged,
      this
    );
    // Apply the `kernel_lock` metadata to the kernel preference once it is available.
    void this.context.ready.then(() => {
      if (this.isDisposed) {
        return;
      }
      this._updateKernelLockPreference();
      this.model?.metadataChanged.connect(this._onModelMetadataChanged, this);
    });

    // this.content.fullyRendered.connect(this._onFullyRendered, this);
    this.context.saveState.connect(this._onSave, this);
    this._attachmentsRestorer = new Debouncer(() => {
      const model = this.model;
      if (!this.isDisposed && model && !model.isDisposed && !model.readOnly) {
        Private.restoreMissingAttachments(model);
      }
    }, RESTORE_ATTACHMENTS_DELAY);
    this.context.model.contentChanged.connect(this._onContentChanged, this);
    void this.revealed.then(() => {
      if (this.isDisposed) {
        // this widget has already been disposed, bail
        return;
      }

      // Set the document edit mode on initial open if it looks like a new document.
      if (this.content.widgets.length === 1) {
        const cellModel = this.content.widgets[0].model;
        if (
          cellModel.type === 'code' &&
          cellModel.sharedModel.getSource() === ''
        ) {
          this.content.mode = 'edit';
        }
      }
    });
  }

  /**
   * Handle a change to the document model state.
   */
  private _onNotebookModelStateChanged(
    sender: INotebookModel,
    args: IChangedArgs<unknown>
  ): void {
    if (args.name === 'readOnly') {
      this._updateViewOnly();
    }
  }

  /**
   * Sync the content's view-only state from the document model and the
   * notebook config.
   */
  private _updateViewOnly(): void {
    this.content.viewOnly =
      this.context.model.readOnly &&
      this.content.notebookConfig.openReadOnlyInViewOnlyMode === true;
  }

  /**
   * Handle a change to the notebook content.
   */
  private _onContentChanged(): void {
    void this._attachmentsRestorer.invoke();
  }

  /**
   * Handle a change to the document registry save state.
   *
   * @param sender The document registry context
   * @param state The document registry save state
   */
  private _onSave(
    sender: DocumentRegistry.Context,
    state: DocumentRegistry.SaveState
  ): void {
    if (state === 'started' && this.model) {
      const unresolved = Private.restoreMissingAttachments(this.model);
      // Find markdown cells
      for (const cell of this.model.cells) {
        if (isMarkdownCellModel(cell)) {
          for (const key of cell.attachments.keys) {
            if (
              !cell.sharedModel.getSource().includes(key) &&
              !unresolved.has(key)
            ) {
              cell.attachments.remove(key);
            }
          }
        }
      }
    }
  }

  /**
   * The session context used by the panel.
   */
  get sessionContext(): ISessionContext {
    return this.context.sessionContext;
  }

  /**
   * The model for the widget.
   */
  get model(): INotebookModel | null {
    return this.content.model;
  }

  /**
   * Whether the notebook is displayed in view-only mode.
   */
  get viewOnly(): boolean {
    return this.content.viewOnly;
  }

  /**
   * Update the options for the current notebook panel.
   *
   * @param config new options to set
   */
  setConfig(config: NotebookPanel.IConfig): void {
    this.content.editorConfig = config.editorConfig;
    this.content.notebookConfig = config.notebookConfig;
    this._updateViewOnly();
    // Update kernel shutdown behavior
    const kernelPreference = this.context.sessionContext.kernelPreference;
    this.context.sessionContext.kernelPreference = {
      ...kernelPreference,
      shutdownOnDispose: config.kernelShutdown,
      autoStartDefault: config.autoStartDefault
    };
  }

  /**
   * Set URI fragment identifier.
   */
  setFragment(fragment: string): void {
    void this.context.ready.then(() => {
      void this.content.setFragment(fragment);
    });
  }

  /**
   * Dispose of the resources used by the widget.
   */
  dispose(): void {
    this._attachmentsRestorer.dispose();
    this.content.dispose();
    super.dispose();
  }

  /**
   * Prints the notebook by converting to HTML with nbconvert.
   */
  [Printing.symbol]() {
    return async (): Promise<void> => {
      // Save before generating HTML
      if (this.context.model.dirty && !this.context.model.readOnly) {
        await this.context.save();
      }

      await Printing.printURL(
        PageConfig.getNBConvertURL({
          format: 'html',
          download: false,
          path: this.context.path
        })
      );
    };
  }

  /**
   * A message handler invoked on a 'before-hide' message.
   */
  protected onBeforeHide(msg: Message): void {
    super.onBeforeHide(msg);
    // Inform the windowed list that the notebook is gonna be hidden
    this.content.isParentHidden = true;
  }

  /**
   * A message handler invoked on a 'before-show' message.
   */
  protected onBeforeShow(msg: Message): void {
    // Inform the windowed list that the notebook is gonna be shown
    // Use onBeforeShow instead of onAfterShow to take into account
    // resizing (like sidebars got expanded before switching to the notebook tab)
    this.content.isParentHidden = false;
    super.onBeforeShow(msg);
  }

  /**
   * Handle a change in the kernel by updating the document metadata.
   */
  private _onKernelChanged(
    sender: ISessionContext,
    args: Session.ISessionConnection.IKernelChangedArgs
  ): void {
    if (!this.model || !args.newValue) {
      return;
    }
    const { newValue } = args;
    void newValue.info.then(info => {
      if (
        this.model &&
        this.context.sessionContext.session?.kernel === newValue
      ) {
        this._updateLanguage(info.language_info);
      }
    });
    void this._updateSpec(newValue);
  }

  private _onSessionStatusChanged(
    sender: ISessionContext,
    status: Kernel.Status
  ) {
    // If the status is autorestarting, and we aren't already in a series of
    // autorestarts, show the dialog.
    if (status === 'autorestarting' && !this._autorestarting) {
      // The kernel died and the server is restarting it. We notify the user so
      // they know why their kernel state is gone.
      void showDialog({
        title: this._trans.__('Kernel Restarting'),
        body: this._trans.__(
          'The kernel for %1 appears to have died. It will restart automatically.',
          this.sessionContext.session?.path
        ),
        buttons: [Dialog.okButton({ label: this._trans.__('Ok') })]
      });
      this._autorestarting = true;
    } else if (status === 'restarting') {
      // Another autorestart attempt will first change the status to
      // restarting, then to autorestarting again, so we don't reset the
      // autorestarting status if the status is 'restarting'.
      /* no-op */
    } else {
      this._autorestarting = false;
    }
  }

  /**
   * Update the kernel language.
   */
  private _updateLanguage(language: KernelMessage.ILanguageInfo): void {
    this.model!.setMetadata('language_info', language);
  }

  /**
   * Update the kernel spec.
   */
  private async _updateSpec(kernel: Kernel.IKernelConnection): Promise<void> {
    const spec = await kernel.spec;
    if (this.isDisposed) {
      return;
    }
    const oldSpec = this.model!.getMetadata(
      'kernelspec'
    ) as nbformat.IKernelspecMetadata;
    const preserved = oldSpec?.name === kernel.name ? oldSpec : undefined;
    this.model!.setMetadata('kernelspec', {
      name: kernel.name,
      display_name:
        spec?.display_name ?? preserved?.display_name ?? kernel.name,
      language: spec?.language ?? preserved?.language
    });
  }

  /**
   * Propagate the `kernel_lock` metadata into the kernel preference.
   */
  private _updateKernelLockPreference(): void {
    const model = this.model;
    if (!model) {
      return;
    }
    const locked = model.getMetadata('kernel_lock') === true;
    let preference = {
      ...this.context.sessionContext.kernelPreference,
      locked
    };
    // Keep the preferred kernel in sync with the locked kernelspec.
    if (locked && model.defaultKernelName) {
      preference = {
        ...preference,
        name: model.defaultKernelName,
        language: model.defaultKernelLanguage
      };
    }
    this.context.sessionContext.kernelPreference = preference;
  }

  /**
   * Handle a change to the notebook metadata by propagating the `kernel_lock`
   * and `kernelspec` fields into the kernel preference.
   */
  private _onModelMetadataChanged(
    sender: INotebookModel,
    change: IMapChange
  ): void {
    if (change.key === 'kernel_lock' || change.key === 'kernelspec') {
      this._updateKernelLockPreference();
    }
  }

  /**
   * Handle a change to the kernel preference by persisting the lock state into
   * the notebook metadata.
   */
  private _onKernelPreferenceChanged(
    sender: ISessionContext,
    args: IChangedArgs<ISessionContext.IKernelPreference>
  ): void {
    const { locked } = args.newValue;
    // A loading context and some extensions write a preference without `locked`.
    if (typeof locked !== 'boolean') {
      return;
    }
    const model = this.model;
    if (!model) {
      return;
    }
    const wasLocked = model.getMetadata('kernel_lock') === true;
    if (locked && !wasLocked) {
      model.setMetadata('kernel_lock', true);
    } else if (!locked && wasLocked) {
      model.deleteMetadata('kernel_lock');
    }
  }

  /**
   * Whether we are currently in a series of autorestarts we have already
   * notified the user about.
   */
  private _autorestarting = false;
  private _attachmentsRestorer: Debouncer;
  translator: ITranslator;
}

/**
 * A namespace for `NotebookPanel` statics.
 */
export namespace NotebookPanel {
  /**
   * Notebook config interface for NotebookPanel
   */
  export interface IConfig {
    /**
     * Whether to automatically start the preferred kernel
     */
    autoStartDefault: boolean;
    /**
     * A config object for cell editors
     */
    editorConfig: StaticNotebook.IEditorConfig;
    /**
     * A config object for notebook widget
     */
    notebookConfig: StaticNotebook.INotebookConfig;
    /**
     * Whether to shut down the kernel when closing the panel or not
     */
    kernelShutdown: boolean;
  }

  /**
   * A content factory interface for NotebookPanel.
   */
  export interface IContentFactory extends Notebook.IContentFactory {
    /**
     * Create a new content area for the panel.
     */
    createNotebook(options: Notebook.IOptions): Notebook;
  }

  /**
   * The default implementation of an `IContentFactory`.
   */
  export class ContentFactory
    extends Notebook.ContentFactory
    implements IContentFactory
  {
    /**
     * Create a new content area for the panel.
     */
    createNotebook(options: Notebook.IOptions): Notebook {
      return new Notebook(options);
    }
  }

  /**
   * The notebook renderer token.
   */
  export const IContentFactory = new Token<IContentFactory>(
    '@jupyterlab/notebook:IContentFactory',
    `A factory object that creates new notebooks.
    Use this if you want to create and host notebooks in your own UI elements.`
  );
}

/**
 * A namespace for module-private helpers.
 */
namespace Private {
  /**
   * Give markdown cells the attachments their source refers to but they lack,
   * when the notebook holds a single version of that attachment.
   *
   * Returns the names held with different data by several cells: the right
   * one can't be told apart, so none of them should be removed.
   */
  export function restoreMissingAttachments(
    model: INotebookModel
  ): Set<string> {
    const cells = Array.from(model.cells).filter(isMarkdownCellModel);
    const names = new Set<string>();
    for (const cell of cells) {
      cell.attachments.keys.forEach(key => names.add(key));
    }
    const missing: Array<[IMarkdownCellModel, string]> = [];
    for (const cell of cells) {
      const source = cell.sharedModel.getSource();
      if (!source.includes('attachment:')) {
        continue;
      }
      for (const key of names) {
        if (
          !cell.attachments.has(key) &&
          source.includes(`attachment:${key}`)
        ) {
          missing.push([cell, key]);
        }
      }
    }
    const unresolved = new Set<string>();
    for (const [cell, key] of missing) {
      const versions: nbformat.IMimeBundle[] = [];
      for (const other of cells) {
        const data = other.attachments.get(key)?.toJSON();
        if (data && !versions.some(known => JSONExt.deepEqual(known, data))) {
          versions.push(data);
        }
      }
      if (versions.length === 1) {
        cell.attachments.set(key, versions[0]);
      } else {
        unresolved.add(key);
      }
    }
    return unresolved;
  }
}
