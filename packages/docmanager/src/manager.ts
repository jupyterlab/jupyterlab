// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { ISessionContext } from '@jupyterlab/apputils';
import { SessionContextDialogs } from '@jupyterlab/apputils';
import type { IChangedArgs } from '@jupyterlab/coreutils';
import { PathExt } from '@jupyterlab/coreutils';
import type {
  DocumentRegistry,
  IDocumentWidget
} from '@jupyterlab/docregistry';
import { Context } from '@jupyterlab/docregistry';
import type { IUrlResolverFactory } from '@jupyterlab/rendermime';

import type { Contents, Kernel, ServiceManager } from '@jupyterlab/services';
import type { ITranslator } from '@jupyterlab/translation';
import { nullTranslator } from '@jupyterlab/translation';
import { ArrayExt, find } from '@lumino/algorithm';
import { UUID } from '@lumino/coreutils';
import type { IDisposable } from '@lumino/disposable';
import { AttachedProperty } from '@lumino/properties';
import type { ISignal } from '@lumino/signaling';
import { Signal } from '@lumino/signaling';
import type { Widget } from '@lumino/widgets';
import { SaveHandler } from './savehandler';
import type {
  IDocumentManager,
  IDocumentManagerDialogs,
  IDocumentManagerStateChange,
  IDocumentWidgetOpener,
  IRecentsManager
} from './tokens';
import { DocumentWidgetManager } from './widgetmanager';
import { DocumentManagerDialogs } from './dialogs';

/**
 * The document manager.
 *
 * #### Notes
 * The document manager is used to register model and widget creators,
 * and the file browser uses the document manager to create widgets. The
 * document manager maintains a context for each path and model type that is
 * open, and a list of widgets for each context. The document manager is in
 * control of the proper closing and disposal of the widgets and contexts.
 */
export class DocumentManager implements IDocumentManager {
  /**
   * Construct a new document manager.
   */
  constructor(options: DocumentManager.IOptions) {
    this.translator = options.translator || nullTranslator;
    this.registry = options.registry;
    this.services = options.manager;
    this._docManagerDialogs =
      options.docManagerDialogs ??
      new DocumentManagerDialogs({ translator: this.translator });
    this._dialogs =
      options.sessionDialogs ??
      new SessionContextDialogs({ translator: options.translator });
    this._isConnectedCallback = options.isConnectedCallback || (() => true);

    this._opener = options.opener;
    this._when = options.when || options.manager.ready;

    const widgetManager = new DocumentWidgetManager({
      registry: this.registry,
      translator: this.translator,
      recentsManager: options.recentsManager,
      dialogs: this._docManagerDialogs
    });
    widgetManager.activateRequested.connect(this._onActivateRequested, this);
    widgetManager.stateChanged.connect(this._onWidgetStateChanged, this);
    this._widgetManager = widgetManager;
    this._setBusy = options.setBusy;
    this._urlResolverFactory = options.urlResolverFactory;
  }

  /**
   * The registry used by the manager.
   */
  readonly registry: DocumentRegistry;

  /**
   * The service manager used by the manager.
   */
  readonly services: ServiceManager.IManager;

  /**
   * A signal emitted when one of the documents is activated.
   */
  get activateRequested(): ISignal<this, string> {
    return this._activateRequested;
  }

  /**
   * Whether to autosave documents.
   */
  get autosave(): boolean {
    return this._autosave;
  }

  set autosave(value: boolean) {
    if (this._autosave !== value) {
      const oldValue = this._autosave;
      this._autosave = value;

      // For each existing context, start/stop the autosave handler as needed.
      this._contexts.forEach(context => {
        const handler = Private.saveHandlerProperty.get(context);
        if (!handler) {
          return;
        }
        if (value === true && !handler.isActive) {
          handler.start();
        } else if (value === false && handler.isActive) {
          handler.stop();
        }
      });
      this._stateChanged.emit({
        name: 'autosave',
        oldValue,
        newValue: value
      });
    }
  }

  /**
   * Determines the time interval for autosave in seconds.
   */
  get autosaveInterval(): number {
    return this._autosaveInterval;
  }

  set autosaveInterval(value: number) {
    if (this._autosaveInterval !== value) {
      const oldValue = this._autosaveInterval;
      this._autosaveInterval = value;

      // For each existing context, set the save interval as needed.
      this._contexts.forEach(context => {
        const handler = Private.saveHandlerProperty.get(context);
        if (!handler) {
          return;
        }
        handler.saveInterval = value || 120;
      });
      this._stateChanged.emit({
        name: 'autosaveInterval',
        oldValue,
        newValue: value
      });
    }
  }

  /**
   * Whether to ask confirmation to close a tab or not.
   */
  get confirmClosingDocument(): boolean {
    return this._widgetManager.confirmClosingDocument;
  }
  set confirmClosingDocument(value: boolean) {
    if (this._widgetManager.confirmClosingDocument !== value) {
      const oldValue = this._widgetManager.confirmClosingDocument;
      this._widgetManager.confirmClosingDocument = value;
      this._stateChanged.emit({
        name: 'confirmClosingDocument',
        oldValue,
        newValue: value
      });
    }
  }

  /**
   * Defines max acceptable difference, in milliseconds, between last modified timestamps on disk and client
   */
  get lastModifiedCheckMargin(): number {
    return this._lastModifiedCheckMargin;
  }

  set lastModifiedCheckMargin(value: number) {
    if (this._lastModifiedCheckMargin !== value) {
      const oldValue = this._lastModifiedCheckMargin;
      this._lastModifiedCheckMargin = value;

      // For each existing context, update the margin value.
      this._contexts.forEach(context => {
        context.lastModifiedCheckMargin = value;
      });
      this._stateChanged.emit({
        name: 'lastModifiedCheckMargin',
        oldValue,
        newValue: value
      });
    }
  }

  /**
   * Whether to ask the user to rename untitled file on first manual save.
   */
  get renameUntitledFileOnSave(): boolean {
    return this._renameUntitledFileOnSave;
  }

  set renameUntitledFileOnSave(value: boolean) {
    if (this._renameUntitledFileOnSave !== value) {
      const oldValue = this._renameUntitledFileOnSave;
      this._renameUntitledFileOnSave = value;
      this._stateChanged.emit({
        name: 'renameUntitledFileOnSave',
        oldValue,
        newValue: value
      });
    }
  }

  /**
   * Signal triggered when an attribute changes.
   */
  get stateChanged(): ISignal<IDocumentManager, IDocumentManagerStateChange> {
    return this._stateChanged;
  }

  /**
   * Get whether the document manager has been disposed.
   */
  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Dispose of the resources held by the document manager.
   */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this._isDisposed = true;

    // Clear any listeners for our signals.
    Signal.clearData(this);

    // Close all the widgets for our contexts and dispose the widget manager.
    this._contexts.forEach(context => {
      return this._widgetManager.closeWidgets(context);
    });
    this._widgetManager.dispose();

    // Clear the context list.
    this._contexts.length = 0;
  }

  /**
   * Clone a widget.
   *
   * @param widget - The source widget.
   *
   * @returns A new widget or `undefined`.
   *
   * #### Notes
   *  Uses the same widget factory and context as the source, or returns
   *  `undefined` if the source widget is not managed by this manager.
   */
  cloneWidget(widget: Widget): IDocumentWidget | undefined {
    return this._widgetManager.cloneWidget(widget);
  }

  /**
   * Close all of the open documents.
   *
   * @returns A promise resolving when the widgets are closed.
   */
  closeAll(): Promise<void> {
    return Promise.all(
      this._contexts.map(context => this._widgetManager.closeWidgets(context))
    ).then(() => undefined);
  }

  /**
   * Close the widgets associated with a given path.
   *
   * @param path - The target path.
   *
   * @returns A promise resolving when the widgets are closed.
   */
  closeFile(path: string): Promise<void> {
    const close = this._contextsForPath(path).map(c =>
      this._widgetManager.closeWidgets(c)
    );
    return Promise.all(close).then(x => undefined);
  }

  /**
   * Get the document context for a widget.
   *
   * @param widget - The widget of interest.
   *
   * @returns The context associated with the widget, or `undefined` if no such
   * context exists.
   */
  contextForWidget(widget: Widget): DocumentRegistry.Context | undefined {
    return this._widgetManager.contextForWidget(widget);
  }

  /**
   * Copy a file.
   *
   * @param fromFile - The full path of the original file.
   *
   * @param toDir - The full path to the target directory.
   *
   * @returns A promise which resolves to the contents of the file.
   */
  copy(fromFile: string, toDir: string): Promise<Contents.IModel> {
    return this.services.contents.copy(fromFile, toDir);
  }

  /**
   * Create a new file and return the widget used to view it.
   *
   * @param path - The file path to create.
   *
   * @param widgetName - The name of the widget factory to use. 'default' will use the default widget.
   *
   * @param kernel - An optional kernel name/id to override the default.
   *
   * @returns The created widget, or `undefined`.
   *
   * #### Notes
   * This function will return `undefined` if a valid widget factory
   * cannot be found.
   */
  createNew(
    path: string,
    widgetName = 'default',
    kernel?: Partial<Kernel.IModel>
  ): Widget | undefined {
    return this._createOrOpenDocument('create', path, widgetName, kernel);
  }

  /**
   * Delete a file.
   *
   * @param path - The full path to the file to be deleted.
   *
   * @returns A promise which resolves when the file is deleted.
   *
   * #### Notes
   * If there is a running session associated with the file and no other
   * sessions are using the kernel, the session will be shut down.
   */
  deleteFile(path: string): Promise<void> {
    return this.services.sessions
      .stopIfNeeded(path)
      .then(() => {
        return this.services.contents.delete(path);
      })
      .then(() => {
        this._contextsForPath(path).forEach(context =>
          this._widgetManager.deleteWidgets(context)
        );
        return Promise.resolve(void 0);
      });
  }

  /**
   * Duplicate a file.
   *
   * @param path - The full path to the file to be duplicated.
   *
   * @returns A promise which resolves when the file is duplicated.
   */
  duplicate(path: string): Promise<Contents.IModel> {
    const basePath = PathExt.dirname(path);
    return this.services.contents.copy(path, basePath);
  }

  /**
   * See if a widget already exists for the given path and widget name.
   *
   * @param path - The file path to use.
   *
   * @param widgetName - The name of the widget factory to use. 'default' will use the default widget.
   * `null` will look for a widget of the preferred factories first, then for a widget of any factory.
   *
   * @returns The found widget, or `undefined`.
   *
   * #### Notes
   * This can be used to find an existing widget instead of opening
   * a new widget.
   */
  findWidget(
    path: string,
    widgetName: string | null = 'default'
  ): IDocumentWidget | undefined {
    const newPath = PathExt.normalize(path);
    let widgetNames = [widgetName];
    if (widgetName === 'default') {
      const factory = this.registry.defaultWidgetFactory(newPath);
      if (!factory) {
        return undefined;
      }
      widgetNames = [factory.name];
    } else if (widgetName === null) {
      widgetNames = this.registry
        .preferredWidgetFactories(newPath)
        .map(f => f.name);
    }

    for (const context of this._contextsForPath(newPath)) {
      for (const widgetName of widgetNames) {
        if (widgetName !== null) {
          const widget = this._widgetManager.findWidget(context, widgetName);
          if (widget) {
            return widget;
          }
        }
      }
    }

    if (widgetName === null) {
      for (const context of this._contextsForPath(newPath)) {
        const widget = this._widgetManager.findWidget(context, null);
        if (widget) {
          return widget;
        }
      }
    }

    return undefined;
  }

  /**
   * Create a new untitled file.
   *
   * @param options - The file content creation options.
   */
  newUntitled(options: Contents.ICreateOptions): Promise<Contents.IModel> {
    if (options.type === 'file') {
      options.ext = options.ext || '.txt';
    }
    return this.services.contents.newUntitled(options);
  }

  /**
   * Open a file and return the widget used to view it.
   *
   * @param path - The file path to open.
   *
   * @param widgetName - The name of the widget factory to use. 'default' will use the default widget.
   *
   * @param kernel - An optional kernel name/id to override the default.
   *
   * @returns The created widget, or `undefined`.
   *
   * #### Notes
   * This function will return `undefined` if a valid widget factory
   * cannot be found.
   */
  open(
    path: string,
    widgetName = 'default',
    kernel?: Partial<Kernel.IModel>,
    options?: DocumentRegistry.IOpenOptions,
    kernelPreference?: ISessionContext.IKernelPreference
  ): IDocumentWidget | undefined {
    return this._createOrOpenDocument(
      'open',
      path,
      widgetName,
      kernel,
      options,
      kernelPreference
    );
  }

  /**
   * Load a fresh context and replace the views of the original context.
   */
  async replaceDocument(
    widget: Widget,
    options?: DocumentRegistry.IOpenOptions
  ): Promise<IDocumentWidget> {
    const widgets = this._widgetManager;
    const original = widgets.contextForWidget(widget);
    const widgetFactory = widgets.factoryForWidget(widget);
    const factory =
      original instanceof Context
        ? this.registry.getModelFactory(original.factoryName)
        : undefined;
    if (
      this.isDisposed ||
      widget.isDisposed ||
      !(original instanceof Context) ||
      !widgetFactory ||
      !factory
    ) {
      throw new Error('Only a managed document widget can be replaced.');
    }
    if (this._replacements.has(original)) {
      throw new Error('This document is already being replaced.');
    }

    this._replacements.add(original);
    const path = original.path;
    const replacements = new Map<Widget, IDocumentWidget>();
    let context: Private.IContext | undefined;
    try {
      context = this._createContext(
        path,
        factory,
        original.sessionContext.kernelPreference,
        widgetFactory.contentProviderId,
        false
      );
      await this._when;
      await context.initialize(false);
      if (this.isDisposed || widget.isDisposed || original.path !== path) {
        throw new Error(
          'The original document changed while its replacement was loading.'
        );
      }
      for (const source of widgets.widgetsForContext(original)) {
        const sourceFactory = widgets.factoryForWidget(source);
        if (sourceFactory) {
          replacements.set(
            source,
            widgets.createWidget(sourceFactory, context)
          );
        }
      }
      const replacement = replacements.get(widget);
      if (!replacement) {
        throw new Error('The original document widget is no longer available.');
      }

      this._contexts.push(context);
      for (const [source, target] of replacements) {
        this._opener.open(target, {
          type: widgets.factoryForWidget(source)?.name,
          mode: 'tab-after',
          ref: source.id,
          activate: source === widget,
          ...(source === widget ? options : undefined)
        });
      }
      for (const source of widgets.widgetsForContext(original)) {
        source.dispose();
      }
      return replacement;
    } catch (error) {
      for (const replacement of replacements.values()) {
        replacement.dispose();
      }
      context?.dispose();
      throw error;
    } finally {
      this._replacements.delete(original);
    }
  }

  /**
   * Open a file and return the widget used to view it.
   * Reveals an already existing editor.
   *
   * @param path - The file path to open.
   *
   * @param widgetName - The name of the widget factory to use. 'default' will use the default widget.
   * If not given, reveals the widget found by `findWidget(path, null)`, or opens the default widget
   * when there is none.
   *
   * @param kernel - An optional kernel name/id to override the default.
   *
   * @returns The created widget, or `undefined`.
   *
   * #### Notes
   * This function will return `undefined` if a valid widget factory
   * cannot be found.
   */
  openOrReveal(
    path: string,
    widgetName: string | null = null,
    kernel?: Partial<Kernel.IModel>,
    options?: DocumentRegistry.IOpenOptions,
    kernelPreference?: ISessionContext.IKernelPreference
  ): IDocumentWidget | undefined {
    const widget = this.findWidget(path, widgetName);
    if (widget) {
      this._opener.open(widget, {
        type: widgetName || 'default',
        ...options
      });
      return widget;
    }
    return this.open(
      path,
      widgetName || 'default',
      kernel,
      options ?? {},
      kernelPreference
    );
  }

  /**
   * Overwrite a file.
   *
   * @param oldPath - The full path to the original file.
   *
   * @param newPath - The full path to the new file.
   *
   * @returns A promise containing the new file contents model.
   */
  async overwrite(oldPath: string, newPath: string): Promise<Contents.IModel> {
    // Cleanly overwrite the file by moving it, making sure the original does
    // not exist, and then renaming to the new path.
    const tempPath = `${newPath}.${UUID.uuid4()}`;

    await this.rename(oldPath, tempPath);

    try {
      await this.deleteFile(newPath);
      return await this.rename(tempPath, newPath);
    } catch (error) {
      // Move the file back, so that it does not stay under the temporary name.
      await this.rename(tempPath, oldPath);
      throw error;
    }
  }

  /**
   * Rename a file or directory.
   *
   * @param oldPath - The full path to the original file.
   *
   * @param newPath - The full path to the new file.
   *
   * @returns A promise containing the new file contents model.  The promise
   * will reject if the newPath already exists.  Use [[overwrite]] to overwrite
   * a file.
   */
  rename(oldPath: string, newPath: string): Promise<Contents.IModel> {
    return this.services.contents.rename(oldPath, newPath);
  }

  /**
   * Find a context for a given path and factory name.
   */
  private _findContext(
    path: string,
    factoryName: string
  ): Private.IContext | undefined {
    const normalizedPath = this.services.contents.normalize(path);
    return find(this._contexts, context => {
      return (
        context.path === normalizedPath && context.factoryName === factoryName
      );
    });
  }

  /**
   * Get the contexts for a given path.
   *
   * #### Notes
   * There may be more than one context for a given path if the path is open
   * with multiple model factories (for example, a notebook can be open with a
   * notebook model factory and a text model factory).
   */
  private _contextsForPath(path: string): Private.IContext[] {
    const normalizedPath = this.services.contents.normalize(path);
    return this._contexts.filter(context => context.path === normalizedPath);
  }

  /**
   * Create a context from a path and a model factory.
   */
  private _createContext(
    path: string,
    factory: DocumentRegistry.ModelFactory,
    kernelPreference?: ISessionContext.IKernelPreference,
    contentProviderId?: string,
    register = true
  ): Private.IContext {
    // TODO: Make it impossible to open two different contexts for the same
    // path. Or at least prompt the closing of all widgets associated with the
    // old context before opening the new context. This will make things much
    // more consistent for the users, at the cost of some confusion about what
    // models are and why sometimes they cannot open the same file in different
    // widgets that have different models.

    // Allow options to be passed when adding a sibling.
    const adopter = (
      widget: IDocumentWidget,
      options?: DocumentRegistry.IOpenOptions
    ) => {
      this._widgetManager.adoptWidget(context, widget);
      // TODO should we pass the type for layout customization
      this._opener.open(widget, options);
    };
    const context = new Context({
      opener: adopter,
      manager: this.services,
      factory,
      path,
      kernelPreference,
      setBusy: this._setBusy,
      sessionDialogs: this._dialogs,
      lastModifiedCheckMargin: this._lastModifiedCheckMargin,
      translator: this.translator,
      contentProviderId,
      urlResolverFactory: this._urlResolverFactory
    });
    const handler = new SaveHandler({
      context,
      isConnectedCallback: this._isConnectedCallback,
      saveInterval: this.autosaveInterval
    });
    Private.saveHandlerProperty.set(context, handler);
    void context.ready.then(() => {
      if (this.autosave) {
        handler.start();
      }
    });
    context.disposed.connect(this._onContextDisposed, this);
    if (register) {
      this._contexts.push(context);
    }
    return context;
  }

  /**
   * Handle a context disposal.
   */
  private _onContextDisposed(context: Private.IContext): void {
    ArrayExt.removeFirstOf(this._contexts, context);
  }

  /**
   * Get the widget factory for a given widget name.
   */
  private _widgetFactoryFor(
    path: string,
    widgetName: string
  ): DocumentRegistry.WidgetFactory | undefined {
    const { registry } = this;
    if (widgetName === 'default') {
      const factory = registry.defaultWidgetFactory(path);
      if (!factory) {
        return undefined;
      }
      widgetName = factory.name;
    }
    return registry.getWidgetFactory(widgetName);
  }

  /**
   * Creates a new document, or loads one from disk, depending on the `which` argument.
   * If `which==='create'`, then it creates a new document. If `which==='open'`,
   * then it loads the document from disk.
   *
   * The two cases differ in how the document context is handled, but the creation
   * of the widget and launching of the kernel are identical.
   */
  private _createOrOpenDocument(
    which: 'open' | 'create',
    path: string,
    widgetName = 'default',
    kernel?: Partial<Kernel.IModel>,
    options?: DocumentRegistry.IOpenOptions,
    kernelPreference?: ISessionContext.IKernelPreference
  ): IDocumentWidget | undefined {
    const widgetFactory = this._widgetFactoryFor(path, widgetName);
    if (!widgetFactory) {
      return undefined;
    }
    const modelName = widgetFactory.modelName || 'text';
    const factory = this.registry.getModelFactory(modelName);
    if (!factory) {
      return undefined;
    }

    // Handle the kernel preference.
    const preference = {
      ...this.registry.getKernelPreference(path, widgetFactory.name, kernel),
      ...kernelPreference
    };

    let context: Private.IContext | null;
    let ready: Promise<void> = Promise.resolve(undefined);

    // Handle the load-from-disk case
    if (which === 'open') {
      // Use an existing context if available.
      context = this._findContext(path, factory.name) || null;
      if (!context) {
        context = this._createContext(
          path,
          factory,
          preference,
          widgetFactory.contentProviderId
        );
        // Populate the model, either from disk or a
        // model backend.
        ready = this._when.then(() => context!.initialize(false));
      }
    } else if (which === 'create') {
      context = this._createContext(
        path,
        factory,
        preference,
        widgetFactory.contentProviderId
      );
      // Immediately save the contents to disk.
      ready = this._when.then(() => context!.initialize(true));
    } else {
      throw new Error(`Invalid argument 'which': ${which}`);
    }

    const widget = this._widgetManager.createWidget(widgetFactory, context);
    this._opener.open(widget, { type: widgetFactory.name, ...options });

    // If the initial opening of the context fails, dispose of the widget.
    ready.catch(err => {
      console.error(
        `Failed to initialize the context with '${factory.name}' for ${path}`,
        err
      );
      widget.close();
    });

    return widget;
  }

  /**
   * Handle an activateRequested signal from the widget manager.
   */
  private _onActivateRequested(
    sender: DocumentWidgetManager,
    args: string
  ): void {
    this._activateRequested.emit(args);
  }

  protected _onWidgetStateChanged(
    sender: DocumentWidgetManager,
    args: IChangedArgs<boolean, boolean, 'confirmClosingDocument'>
  ): void {
    if (args.name === 'confirmClosingDocument') {
      this._stateChanged.emit(args);
    }
  }

  protected translator: ITranslator;
  private _activateRequested = new Signal<this, string>(this);
  private _contexts: Private.IContext[] = [];
  private _replacements = new WeakSet<Private.IContext>();
  private _opener: IDocumentWidgetOpener;
  private _widgetManager: DocumentWidgetManager;
  private _isDisposed = false;
  private _autosave = true;
  private _autosaveInterval = 120;
  private _lastModifiedCheckMargin = 500;
  private _renameUntitledFileOnSave = true;
  private _when: Promise<void>;
  private _setBusy: (() => IDisposable) | undefined;
  private _urlResolverFactory?: IUrlResolverFactory;
  private _dialogs: ISessionContext.IDialogs;
  private _isConnectedCallback: () => boolean;
  private _stateChanged = new Signal<
    IDocumentManager,
    IDocumentManagerStateChange
  >(this);
  private _docManagerDialogs: IDocumentManagerDialogs;
}

/**
 * A namespace for document manager statics.
 */
export namespace DocumentManager {
  /**
   * The options used to initialize a document manager.
   */
  export interface IOptions {
    /**
     * A document registry instance.
     */
    registry: DocumentRegistry;

    /**
     * A service manager instance.
     */
    manager: ServiceManager.IManager;

    /**
     * A widget opener for sibling widgets.
     */
    opener: IDocumentWidgetOpener;

    /**
     * A promise for when to start using the manager.
     */
    when?: Promise<void>;

    /**
     * A function called when a kernel is busy.
     */
    setBusy?: () => IDisposable;

    /**
     * The provider for session dialogs.
     */
    sessionDialogs?: ISessionContext.IDialogs;

    /**
     * The provider for document manager dialogs.
     */
    docManagerDialogs?: IDocumentManagerDialogs;

    /**
     * The application language translator.
     */
    translator?: ITranslator;

    /**
     * Autosaving should be paused while this callback function returns `false`.
     * By default, it always returns `true`.
     */
    isConnectedCallback?: () => boolean;

    /**
     * The manager for recent documents.
     */
    recentsManager?: IRecentsManager;

    /**
     * A factory for the URL resolver.
     */
    urlResolverFactory?: IUrlResolverFactory;
  }
}

/**
 * A namespace for private data.
 */
namespace Private {
  /**
   * An attached property for a context save handler.
   */
  export const saveHandlerProperty = new AttachedProperty<
    DocumentRegistry.Context,
    SaveHandler | undefined
  >({
    name: 'saveHandler',
    create: () => undefined
  });

  /**
   * A type alias for a standard context.
   *
   * #### Notes
   * We define this as an interface of a specific implementation so that we can
   * use the implementation-specific functions.
   */
  export interface IContext extends Context<DocumentRegistry.IModel> {
    /* no op */
  }
}
