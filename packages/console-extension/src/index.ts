// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
/**
 * @packageDocumentation
 * @module console-extension
 */

import type {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import { ILabStatus, ILayoutRestorer } from '@jupyterlab/application';
import type { ISessionContext } from '@jupyterlab/apputils';
import {
  createToolbarFactory,
  Dialog,
  ICommandPalette,
  IKernelStatusModel,
  InputDialog,
  ISanitizer,
  ISessionContextDialogs,
  IToolbarWidgetRegistry,
  Sanitizer,
  SemanticCommand,
  SessionContextDialogs,
  setToolbar,
  showDialog,
  showErrorMessage,
  Toolbar,
  WidgetTracker
} from '@jupyterlab/apputils';
import type { CodeEditor } from '@jupyterlab/codeeditor';
import { IEditorServices, IPositionModel } from '@jupyterlab/codeeditor';
import { ICompletionProviderManager } from '@jupyterlab/completer';
import {
  CodeConsole,
  ConsolePanel,
  IConsoleCellExecutor,
  IConsoleTracker
} from '@jupyterlab/console';
import {
  IDefaultFileBrowser,
  IFileBrowserFactory
} from '@jupyterlab/filebrowser';
import { ILauncher } from '@jupyterlab/launcher';
import { IMainMenu } from '@jupyterlab/mainmenu';
import { IPageHandler } from '@jupyterlab/outputarea';
import type { IRenderMime } from '@jupyterlab/rendermime';
import { IRenderMimeRegistry } from '@jupyterlab/rendermime';
import { ISettingRegistry } from '@jupyterlab/settingregistry';
import { ITranslator, nullTranslator } from '@jupyterlab/translation';
import {
  clearIcon,
  consoleIcon,
  dockBottomIcon,
  dockLeftIcon,
  dockRightIcon,
  dockTopIcon,
  dotsIcon,
  IFormRendererRegistry,
  redoIcon,
  refreshIcon,
  runIcon,
  ToolbarButton,
  undoIcon
} from '@jupyterlab/ui-components';
import { find } from '@lumino/algorithm';
import type {
  JSONObject,
  ReadonlyJSONValue,
  ReadonlyPartialJSONObject
} from '@lumino/coreutils';
import { JSONExt, UUID } from '@lumino/coreutils';
import { DisposableSet } from '@lumino/disposable';
import type { DockLayout, Widget } from '@lumino/widgets';
import { Menu } from '@lumino/widgets';
import foreign from './foreign';
import { cellExecutor } from './cellexecutor';

/**
 * The command IDs used by the console plugin.
 */
namespace CommandIDs {
  export const autoClosingBrackets = 'console:toggle-autoclosing-brackets';

  export const create = 'console:create';

  export const clear = 'console:clear';

  export const runUnforced = 'console:run-unforced';

  export const runForced = 'console:run-forced';

  export const linebreak = 'console:linebreak';

  export const interrupt = 'console:interrupt-kernel';

  export const restart = 'console:restart-kernel';

  export const closeAndShutdown = 'console:close-and-shutdown';

  export const open = 'console:open';

  export const inject = 'console:inject';

  export const changeKernel = 'console:change-kernel';

  export const getKernel = 'console:get-kernel';

  export const interactionMode = 'console:interaction-mode';

  export const redo = 'console:redo';

  export const rename = 'console:rename';

  export const replaceSelection = 'console:replace-selection';

  export const shutdown = 'console:shutdown';

  export const undo = 'console:undo';

  export const invokeCompleter = 'completer:invoke-console';

  export const selectCompleter = 'completer:select-console';
}

/**
 * The console widget tracker provider.
 */
const tracker: JupyterFrontEndPlugin<IConsoleTracker> = {
  id: '@jupyterlab/console-extension:tracker',
  description: 'Provides the console widget tracker.',
  provides: IConsoleTracker,
  requires: [
    ConsolePanel.IContentFactory,
    IEditorServices,
    IConsoleCellExecutor,
    IRenderMimeRegistry,
    ISettingRegistry
  ],
  optional: [
    ILayoutRestorer,
    IDefaultFileBrowser,
    IFileBrowserFactory,
    IMainMenu,
    ICommandPalette,
    ILauncher,
    ILabStatus,
    ISessionContextDialogs,
    IPageHandler,
    IFormRendererRegistry,
    ITranslator,
    ISessionContextDialogs,
    IToolbarWidgetRegistry
  ],
  activate: activateConsole,
  autoStart: true
};

/**
 * The console widget content factory.
 */
const factory: JupyterFrontEndPlugin<ConsolePanel.IContentFactory> = {
  id: '@jupyterlab/console-extension:factory',
  description: 'Provides the console widget content factory.',
  provides: ConsolePanel.IContentFactory,
  requires: [IEditorServices],
  autoStart: true,
  activate: (app: JupyterFrontEnd, editorServices: IEditorServices) => {
    const editorFactory = editorServices.factoryService.newInlineEditor;
    return new ConsolePanel.ContentFactory({ editorFactory });
  }
};

/**
 * Kernel status indicator.
 */
const kernelStatus: JupyterFrontEndPlugin<void> = {
  id: '@jupyterlab/console-extension:kernel-status',
  description: 'Adds the console to the kernel status indicator model.',
  autoStart: true,
  requires: [IConsoleTracker, IKernelStatusModel],
  activate: (
    app: JupyterFrontEnd,
    tracker: IConsoleTracker,
    kernelStatus: IKernelStatusModel
  ) => {
    const provider = (widget: Widget | null) => {
      let session: ISessionContext | null = null;

      if (widget && tracker.has(widget)) {
        return (widget as ConsolePanel).sessionContext;
      }

      return session;
    };

    kernelStatus.addSessionProvider(provider);
  }
};

/**
 * Cursor position.
 */
const lineColStatus: JupyterFrontEndPlugin<void> = {
  id: '@jupyterlab/console-extension:cursor-position',
  description: 'Adds the console to the code editor cursor position model.',
  autoStart: true,
  requires: [IConsoleTracker, IPositionModel],
  activate: (
    app: JupyterFrontEnd,
    tracker: IConsoleTracker,
    positionModel: IPositionModel
  ) => {
    let previousWidget: ConsolePanel | null = null;

    const provider = async (widget: Widget | null) => {
      let editor: CodeEditor.IEditor | null = null;
      if (widget !== previousWidget) {
        previousWidget?.console.promptCellCreated.disconnect(
          positionModel.update
        );

        previousWidget = null;
        if (widget && tracker.has(widget)) {
          (widget as ConsolePanel).console.promptCellCreated.connect(
            positionModel.update
          );
          const promptCell = (widget as ConsolePanel).console.promptCell;
          editor = null;
          if (promptCell) {
            await promptCell.ready;
            editor = promptCell.editor;
          }
          previousWidget = widget as ConsolePanel;
        }
      } else if (widget) {
        const promptCell = (widget as ConsolePanel).console.promptCell;
        editor = null;
        if (promptCell) {
          await promptCell.ready;
          editor = promptCell.editor;
        }
      }
      return editor;
    };

    positionModel.addEditorProvider(provider);
  }
};

const completerPlugin: JupyterFrontEndPlugin<void> = {
  id: '@jupyterlab/console-extension:completer',
  description: 'Adds completion to the console.',
  autoStart: true,
  requires: [IConsoleTracker],
  optional: [ICompletionProviderManager, ITranslator, ISanitizer],
  activate: activateConsoleCompleterService
};

/**
 * Export the plugins as the default.
 */
const plugins: JupyterFrontEndPlugin<unknown>[] = [
  factory,
  tracker,
  foreign,
  kernelStatus,
  lineColStatus,
  completerPlugin,
  cellExecutor
];
export default plugins;

/**
 * Activate the console extension.
 */
async function activateConsole(
  app: JupyterFrontEnd,
  contentFactory: ConsolePanel.IContentFactory,
  editorServices: IEditorServices,
  executor: IConsoleCellExecutor,
  rendermime: IRenderMimeRegistry,
  settingRegistry: ISettingRegistry,
  restorer: ILayoutRestorer | null,
  filebrowser: IDefaultFileBrowser | null,
  filebrowserFactory: IFileBrowserFactory | null,
  mainMenu: IMainMenu | null,
  palette: ICommandPalette | null,
  launcher: ILauncher | null,
  status: ILabStatus | null,
  sessionDialogs_: ISessionContextDialogs | null,
  pageHandler: IPageHandler | null,
  formRegistry: IFormRendererRegistry | null,
  translator_: ITranslator | null,
  sessionContextDialogs: ISessionContextDialogs | null,
  toolbarRegistry: IToolbarWidgetRegistry | null
): Promise<IConsoleTracker> {
  const translator = translator_ ?? nullTranslator;
  const trans = translator.load('jupyterlab');
  const manager = app.serviceManager;
  const { commands, shell } = app;
  const category = trans.__('Console');
  const sessionDialogs =
    sessionDialogs_ ?? new SessionContextDialogs({ translator });

  const pluginId = '@jupyterlab/console-extension:tracker';
  const promptCellPositions: CodeConsole.PromptCellPosition[] = [
    'top',
    'bottom',
    'left',
    'right'
  ];

  // Instantiate the toolbar factory for console panel at plugin activation time
  // since the plugin defines toolbar items and "jupyter.lab.toolbars" is set to true.
  let toolbarFactory: ReturnType<typeof createToolbarFactory> | undefined;
  if (toolbarRegistry) {
    const factory = 'ConsolePanel';
    toolbarFactory = createToolbarFactory(
      toolbarRegistry,
      settingRegistry,
      factory,
      pluginId,
      translator
    );

    if (sessionContextDialogs) {
      toolbarRegistry.addFactory<ConsolePanel>(factory, 'kernelName', panel =>
        Toolbar.createKernelNameItem(
          panel.sessionContext,
          sessionContextDialogs,
          translator
        )
      );
    }

    toolbarRegistry.addFactory<ConsolePanel>(factory, 'kernelStatus', panel => {
      const sessionContext = panel.sessionContext;
      // TODO: update use of deprecated APIs, without having to depend on @jupyterlab/notebook
      const indicator = Toolbar.createKernelStatusItem(sessionContext);
      return indicator;
    });

    const promptMenu = new Menu({ commands });
    promptMenu.addClass('jp-CodeConsolePromptMenu');
    promptCellPositions.forEach(position => {
      promptMenu.addItem({ command: `console:prompt-to-${position}` });
    });

    toolbarRegistry.addFactory<ConsolePanel>(
      factory,
      'promptPosition',
      panel => {
        const button = new ToolbarButton({
          tooltip: trans.__('Change Console Prompt Position'),
          icon: dotsIcon,
          onClick: () => {
            const right = button.node.getBoundingClientRect().right;
            const bottom = button.node.getBoundingClientRect().bottom;
            promptMenu.open(right, bottom, { horizontalAlignment: 'right' });
          }
        });
        return button;
      }
    );
  }

  // Create a widget tracker for all console panels.
  const tracker = new WidgetTracker<ConsolePanel>({
    namespace: 'console'
  });

  // The restoration ids of the consoles that share their path with another
  // console (for example several consoles of one notebook): the path alone
  // can't name them in the restored state.
  const restoreIds = new WeakMap<ConsolePanel, string>();
  // The consoles that are being created and are not in the tracker yet.
  const pending = new Set<ConsolePanel>();

  // Handle state restoration.
  if (restorer) {
    void restorer.restore(tracker, {
      command: CommandIDs.create,
      args: widget => {
        const { path, name, kernelPreference } = widget.console.sessionContext;
        const restoreId = restoreIds.get(widget);
        return {
          path,
          name,
          kernelPreference: { ...kernelPreference },
          ...(restoreId ? { restoreId } : {})
        };
      },
      name: widget => {
        const path = widget.console.sessionContext.path ?? UUID.uuid4();
        const restoreId = restoreIds.get(widget);
        return restoreId ? `${path}:${restoreId}` : path;
      },
      when: manager.ready
    });
  }

  // Add a launcher item if the launcher is available.
  if (launcher) {
    void manager.ready.then(() => {
      let disposables: DisposableSet | null = null;
      const onSpecsChanged = () => {
        if (disposables) {
          disposables.dispose();
          disposables = null;
        }
        const specs = manager.kernelspecs.specs;
        if (!specs) {
          return;
        }
        disposables = new DisposableSet();
        for (const name in specs.kernelspecs) {
          const rank = name === specs.default ? 0 : Infinity;
          const spec = specs.kernelspecs[name]!;
          const kernelIconUrl =
            spec.resources['logo-svg'] || spec.resources['logo-64x64'];
          disposables.add(
            launcher.add({
              command: CommandIDs.create,
              args: { isLauncher: true, kernelPreference: { name } },
              category: trans.__('Console'),
              rank,
              kernelIconUrl,
              metadata: {
                kernel: JSONExt.deepCopy(
                  spec.metadata || {}
                ) as ReadonlyJSONValue
              }
            })
          );
        }
      };
      onSpecsChanged();
      manager.kernelspecs.specsChanged.connect(onSpecsChanged);
    });
  }

  /**
   * The options used to create a widget.
   */
  interface ICreateOptions extends Partial<ConsolePanel.IOptions> {
    /**
     * Whether to activate the widget.  Defaults to `true`.
     */
    activate?: boolean;

    /**
     * The reference widget id for the insert location.
     *
     * The default is `null`.
     */
    ref?: string | null;

    /**
     * The tab insert mode.
     *
     * An insert mode is used to specify how a widget should be added
     * to the main area relative to a reference widget.
     */
    insertMode?: DockLayout.InsertMode;

    /**
     * Type of widget to open
     *
     * #### Notes
     * This is the key used to load user layout customization.
     * Its typical value is: a factory name or the widget id (if singleton)
     */
    type?: string;

    /**
     * Whether to create a subshell or main shell for this console
     */
    subshell?: boolean;

    /**
     * The id that names the console in the restored state, with its path.
     *
     * #### Notes
     * When none is given, a console gets a new id if another console named by
     * its path alone has the same path.
     */
    restoreId?: string;
  }

  /**
   * Create a console for a given path.
   */
  async function createConsole(options: ICreateOptions): Promise<ConsolePanel> {
    await manager.ready;

    const panel = new ConsolePanel({
      manager,
      contentFactory,
      mimeTypeService: editorServices.mimeTypeService,
      rendermime,
      sessionDialogs,
      executor,
      pageHandler: pageHandler ?? undefined,
      translator,
      setBusy: (status && (() => status.setBusy())) ?? undefined,
      ...(options as Partial<ConsolePanel.IOptions>)
    });
    panel.title.dataset = {
      type: 'console-title',
      ...panel.title.dataset
    };

    // Several consoles can share a path, so a console gets an id to tell it
    // apart in the restored state when another console is named by the same
    // path. The first console of a path keeps the name it had before ids.
    const path = panel.sessionContext.path;
    const isNamedByPath = (other: ConsolePanel) =>
      !restoreIds.has(other) && other.sessionContext.path === path;
    const restoreId =
      options.restoreId ??
      (tracker.find(isNamedByPath) || [...pending].some(isNamedByPath)
        ? UUID.uuid4()
        : null);
    if (restoreId) {
      restoreIds.set(panel, restoreId);
    }
    pending.add(panel);
    try {
      if (toolbarFactory) {
        setToolbar(panel, toolbarFactory);
      }

      const interactionMode: string = (
        await settingRegistry.get(
          '@jupyterlab/console-extension:tracker',
          'interactionMode'
        )
      ).composite as string;
      panel.console.node.dataset.jpInteractionMode = interactionMode;

      // Add the console panel to the tracker. We want the panel to show up
      // before any kernel selection dialog, so we do not await
      // panel.session.ready;
      await tracker.add(panel);
    } finally {
      pending.delete(panel);
    }
    panel.sessionContext.propertyChanged.connect(() => {
      void tracker.save(panel);
    });

    if (options.subshell) {
      panel.sessionContext.kernelChanged.connect(async () => {
        if (!panel.sessionContext.isDisposed) {
          panel.sessionContext.ready
            .then(async () => {
              if (panel.sessionContext.session === null) {
                console.error('Cannot create subshell without session');
              } else if (panel.sessionContext.session.kernel === null) {
                console.error('Cannot create subshell without kernel');
              } else {
                const { kernel } = panel.sessionContext.session;
                // Ensure kernel has received kernel_info.
                await kernel.info;
                const replyMsg = await kernel.requestCreateSubshell({}).done;
                kernel.subshellId = replyMsg.content.subshell_id;
              }
            })
            .catch(reason => {
              console.error(
                'Failed to initialize SessionContext or create new subshell.',
                reason
              );
            });
        }
      });
    }

    shell.add(panel, 'main', {
      ref: options.ref,
      mode: options.insertMode,
      activate: options.activate !== false,
      type: options.type ?? 'Console'
    });
    return panel;
  }

  let clearCellsOnExecute: boolean;
  let clearCodeContentOnExecute: boolean;
  let hideCodeInput: boolean;
  let interactionMode: string;
  let promptCellConfig: JSONObject = {};
  let promptCellPosition: CodeConsole.PromptCellPosition;
  let appliedPromptCellPosition: CodeConsole.PromptCellPosition | undefined;
  let showBanner: boolean;

  /**
   * Update settings for one console or all consoles.
   *
   * @param panel Optional - single console to update.
   */
  async function updateSettings(panel?: ConsolePanel) {
    clearCellsOnExecute = (
      await settingRegistry.get(pluginId, 'clearCellsOnExecute')
    ).composite as boolean;
    clearCodeContentOnExecute = (
      await settingRegistry.get(pluginId, 'clearCodeContentOnExecute')
    ).composite as boolean;
    hideCodeInput = (await settingRegistry.get(pluginId, 'hideCodeInput'))
      .composite as boolean;
    interactionMode = (await settingRegistry.get(pluginId, 'interactionMode'))
      .composite as string;
    promptCellConfig = (await settingRegistry.get(pluginId, 'promptCellConfig'))
      .composite as JSONObject;
    promptCellPosition = (
      await settingRegistry.get(pluginId, 'promptCellPosition')
    ).composite as CodeConsole.PromptCellPosition;
    showBanner = (await settingRegistry.get(pluginId, 'showBanner'))
      .composite as boolean;

    const setWidgetOptions = (widget: ConsolePanel, setPosition: boolean) => {
      widget.console.node.dataset.jpInteractionMode = interactionMode;
      // Update future promptCells - merge with defaults to preserve tabFocusable: false for output cells
      // But prompt cells will have tabFocusable: true set explicitly in newPromptCell()
      widget.console.editorConfig = {
        ...CodeConsole.defaultEditorConfig,
        ...promptCellConfig
      };
      // Update promptCell already on screen - ensure it's tabbable (input should be accessible)
      widget.console.promptCell?.editor?.setOptions({
        ...CodeConsole.defaultEditorConfig,
        ...promptCellConfig,
        tabFocusable: true
      });
      // Set other config options
      widget.console.setConfig({
        clearCellsOnExecute,
        clearCodeContentOnExecute,
        hideCodeInput,
        promptCellPosition: setPosition ? promptCellPosition : undefined,
        showBanner
      });
    };

    if (panel) {
      setWidgetOptions(panel, true);
    } else {
      // Keep the position picked for a console with the "Prompt to ..."
      // commands until the Prompt Cell Position setting itself changes.
      const positionChanged = promptCellPosition !== appliedPromptCellPosition;
      appliedPromptCellPosition = promptCellPosition;
      tracker.forEach(widget => setWidgetOptions(widget, positionChanged));
    }
  }

  settingRegistry.pluginChanged.connect((sender, plugin) => {
    if (plugin === pluginId) {
      void updateSettings();
    }
  });
  await updateSettings();

  if (formRegistry) {
    const CMRenderer = formRegistry.getRenderer(
      '@jupyterlab/codemirror-extension:plugin.defaultConfig'
    );
    if (CMRenderer) {
      formRegistry.addRenderer(
        '@jupyterlab/console-extension:tracker.promptCellConfig',
        CMRenderer
      );
    }
  }

  // Apply settings when a console is created.
  tracker.widgetAdded.connect((sender, panel) => {
    void updateSettings(panel);
  });

  commands.addCommand(CommandIDs.autoClosingBrackets, {
    execute: async args => {
      promptCellConfig.autoClosingBrackets = !!(
        args['force'] ?? !promptCellConfig.autoClosingBrackets
      );
      await settingRegistry.set(pluginId, 'promptCellConfig', promptCellConfig);
    },
    label: trans.__('Auto Close Brackets for Code Console Prompt'),
    isToggled: () => promptCellConfig.autoClosingBrackets as boolean,
    describedBy: {
      args: {
        type: 'object',
        properties: {
          force: {
            type: 'boolean',
            description: trans.__('Whether to force the toggle state')
          }
        }
      }
    }
  });

  /**
   * Whether there is an active console.
   */
  function isEnabled(): boolean {
    return (
      tracker.currentWidget !== null &&
      (tracker.currentWidget === shell.currentWidget ||
        tracker.currentWidget.node.contains(document.activeElement))
    );
  }

  /**
   * The options used to open a console.
   */
  interface IOpenOptions extends Partial<ConsolePanel.IOptions> {
    /**
     * Whether to activate the console.  Defaults to `true`.
     */
    activate?: boolean;
  }

  commands.addCommand(CommandIDs.open, {
    label: trans.__('Open a console for the provided `path`.'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: trans.__('The path of the session to open')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the console widget')
          }
        },
        required: ['path']
      }
    },
    execute: (args: IOpenOptions) => {
      const path = args['path'];
      const widget = tracker.find(value => {
        return value.console.sessionContext.session?.path === path;
      });
      if (widget) {
        if (args.activate !== false) {
          shell.activateById(widget.id);
        }
        return widget;
      } else {
        return manager.ready.then(() => {
          const model = find(manager.sessions.running(), item => {
            return item.path === path;
          });
          if (model) {
            return createConsole(args);
          }
          return Promise.reject(`No running kernel session for path: ${path}`);
        });
      }
    }
  });

  commands.addCommand(CommandIDs.create, {
    label: args => {
      if (args['isPalette']) {
        return trans.__('New Console');
      } else if (args['isLauncher'] && args['kernelPreference']) {
        const kernelPreference = args[
          'kernelPreference'
        ] as ISessionContext.IKernelPreference;
        // TODO: Lumino command functions should probably be allowed to return undefined?
        return (
          manager.kernelspecs?.specs?.kernelspecs[kernelPreference.name || '']
            ?.display_name ?? ''
        );
      }
      return trans.__('Console');
    },
    icon: args => (args['isPalette'] ? undefined : consoleIcon),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          isPalette: {
            type: 'boolean',
            description: trans.__(
              'Whether the command is executed from the palette'
            )
          },
          isLauncher: {
            type: 'boolean',
            description: trans.__(
              'Whether the command is executed from the launcher'
            )
          },
          kernelPreference: {
            type: 'object',
            description: trans.__(
              'The kernel preference for the console. Preferences are considered in the order `id`, `name`, `language`. If no matching kernels can be found and `autoStartDefault` is `true`, then the default kernel for the server is preferred.'
            ),
            properties: {
              id: {
                type: 'string',
                description: trans.__('The id of an existing kernel')
              },
              name: {
                type: 'string',
                description: trans.__('The name of the kernel')
              },
              language: {
                type: 'string',
                description: trans.__('The preferred kernel language')
              },
              shouldStart: {
                type: 'boolean',
                description: trans.__(
                  'A kernel should be started automatically (default `true`)'
                )
              },
              canStart: {
                type: 'boolean',
                description: trans.__(
                  'A kernel can be started (default `true`)'
                )
              },
              shutdownOnDispose: {
                type: 'boolean',
                description: trans.__(
                  'Shut down the session when session context is disposed (default `false`)'
                )
              },
              autoStartDefault: {
                type: 'boolean',
                description: trans.__(
                  'Automatically start the default kernel if no other matching kernel is found (default `false`)'
                )
              },
              skipKernelRestartDialog: {
                type: 'boolean',
                description: trans.__(
                  'Skip showing the kernel restart dialog if checked (default `false`)'
                )
              }
            }
          },
          basePath: {
            type: 'string',
            description: trans.__('The base path for the console')
          },
          cwd: {
            type: 'string',
            description: trans.__('The current working directory')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          },
          ref: {
            type: 'string',
            description: trans.__(
              'The reference widget id for the insert location'
            )
          },
          insertMode: {
            type: 'string',
            description: trans.__('The tab insert mode')
          },
          restoreId: {
            type: 'string',
            description: trans.__(
              'The id that names the console in the restored state, with its path'
            )
          }
        }
      }
    },
    execute: args => {
      const currentBrowser =
        filebrowserFactory?.tracker.currentWidget ?? filebrowser;
      const basePath =
        ((args['basePath'] as string) ||
          (args['cwd'] as string) ||
          currentBrowser?.model.path) ??
        '';
      return createConsole({ basePath, ...args });
    }
  });

  // Get the current widget and activate unless the args specify otherwise.
  function getCurrent(args: ReadonlyPartialJSONObject): ConsolePanel | null {
    const widget = args[SemanticCommand.WIDGET]
      ? (tracker.find(panel => panel.id === args[SemanticCommand.WIDGET]) ??
        null)
      : tracker.currentWidget;
    const activate = args['activate'] !== false;
    if (activate && widget) {
      shell.activateById(widget.id);
    }
    return widget;
  }

  // Get the console panel associated with the most recent context menu event.
  function contextMenuConsole(): ConsolePanel | null {
    const test = (node: HTMLElement) => !!node.dataset.id;
    const node = app.contextMenuHitTest(test);
    if (!node) {
      return null;
    }
    return tracker.find(panel => panel.id === node.dataset.id) ?? null;
  }

  /**
   * Create commands to change the position of the prompt cell.
   */
  const iconMap = {
    top: dockTopIcon,
    bottom: dockBottomIcon,
    right: dockRightIcon,
    left: dockLeftIcon
  };
  // Spelled out rather than built from `position` so that the labels are
  // picked up by the translation string extractor.
  const labelMap = {
    top: trans.__('Prompt to top'),
    bottom: trans.__('Prompt to bottom'),
    right: trans.__('Prompt to right'),
    left: trans.__('Prompt to left')
  };
  promptCellPositions.forEach((position: CodeConsole.PromptCellPosition) => {
    const command = `console:prompt-to-${position}`;
    commands.addCommand(command, {
      execute: args => {
        const current = getCurrent(args);
        if (!current) {
          return;
        }
        current.console.setConfig({ promptCellPosition: position });
      },
      isEnabled: () =>
        !!tracker.currentWidget && tracker.currentWidget.isVisible,
      label: labelMap[position],
      icon: args => (args['isPalette'] ? undefined : iconMap[position]),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            activate: {
              type: 'boolean',
              description: trans.__('Whether to activate the widget')
            },
            isPalette: {
              type: 'boolean',
              description: trans.__(
                'Whether the command is executed from palette'
              )
            }
          }
        }
      }
    });

    if (palette) {
      palette.addItem({
        command,
        category,
        args: { isPalette: true }
      });
    }
  });

  /**
   * Add undo command
   */
  commands.addCommand(CommandIDs.undo, {
    execute: args => {
      const current = getCurrent(args);

      if (!current) {
        return;
      }

      const editor = current.console.promptCell?.editor;
      if (!editor) {
        return;
      }
      editor.undo();
    },
    isEnabled: args => {
      if (!isEnabled()) {
        return false;
      }

      const editor = getCurrent(args)?.console?.promptCell?.editor;

      if (!editor) {
        return false;
      }

      return editor.model.sharedModel.canUndo();
    },
    icon: undoIcon.bindprops({ stylesheet: 'menuItem' }),
    label: trans.__('Undo'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    }
  });

  /**
   * Add redo command
   */
  commands.addCommand(CommandIDs.redo, {
    execute: args => {
      const current = getCurrent(args);

      if (!current) {
        return;
      }

      const editor = current.console.promptCell?.editor;
      if (!editor) {
        return;
      }
      editor.redo();
    },
    isEnabled: args => {
      if (!isEnabled()) {
        return false;
      }

      const editor = getCurrent(args)?.console?.promptCell?.editor;

      if (!editor) {
        return false;
      }

      return editor.model.sharedModel.canRedo();
    },
    icon: redoIcon.bindprops({ stylesheet: 'menuItem' }),
    label: trans.__('Redo'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    }
  });

  commands.addCommand(CommandIDs.clear, {
    label: trans.__('Clear Console Cells'),
    icon: args => (args.toolbar ? clearIcon : undefined),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          toolbar: {
            type: 'boolean',
            description: trans.__('Whether executed from toolbar')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      current.console.clear();
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.runUnforced, {
    label: trans.__('Run Cell (unforced)'),
    icon: args => (args.toolbar ? runIcon : undefined),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          toolbar: {
            type: 'boolean',
            description: trans.__('Whether executed from toolbar')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      return current.console.execute();
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.runForced, {
    label: trans.__('Run Cell (forced)'),
    icon: args => (args.toolbar ? runIcon : undefined),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          toolbar: {
            type: 'boolean',
            description: trans.__('Whether executed from toolbar')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      return current.console.execute(true);
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.linebreak, {
    label: trans.__('Insert Line Break'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      current.console.insertLinebreak();
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.replaceSelection, {
    label: args => {
      const text = args['text'];
      return typeof text === 'string' && text
        ? trans.__('Replace Selection in Console with "%1"', text)
        : trans.__('Replace Selection in Console');
    },
    describedBy: {
      args: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: trans.__('The text to replace the selection with')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      const text: string = (args['text'] as string) || '';
      current.console.replaceSelection(text);
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.interrupt, {
    label: trans.__('Interrupt Kernel'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      const kernel = current.console.sessionContext.session?.kernel;
      if (kernel) {
        return kernel.interrupt();
      }
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.restart, {
    label: trans.__('Restart Kernel…'),
    icon: args => (args.toolbar ? refreshIcon : undefined),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          toolbar: {
            type: 'boolean',
            description: trans.__('Whether executed from toolbar')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      return sessionDialogs.restart(current.console.sessionContext);
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.shutdown, {
    label: trans.__('Shut Down'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }

      return current.console.sessionContext.shutdown();
    }
  });

  commands.addCommand(CommandIDs.closeAndShutdown, {
    label: trans.__('Close and Shut Down…'),
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      return showDialog({
        title: trans.__('Shut down the console?'),
        body: trans.__(
          'Are you sure you want to close "%1"?',
          current.title.label
        ),
        buttons: [
          Dialog.cancelButton({
            ariaLabel: trans.__('Cancel console Shut Down')
          }),
          Dialog.warnButton({
            ariaLabel: trans.__('Confirm console Shut Down')
          })
        ]
      }).then(result => {
        if (result.button.accept) {
          return commands
            .execute(CommandIDs.shutdown, { activate: false })
            .then(() => {
              current.dispose();
              return true;
            });
        } else {
          return false;
        }
      });
    },
    isEnabled,
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    }
  });

  commands.addCommand(CommandIDs.rename, {
    label: trans.__('Rename Console…'),
    execute: async args => {
      const current = contextMenuConsole() ?? getCurrent(args);
      const session = current?.console.sessionContext.session;
      if (!session) {
        return;
      }
      const result = await InputDialog.getText({
        title: trans.__('Rename Console'),
        okLabel: trans.__('Rename'),
        text: session.name,
        required: true
      });
      if (session.isDisposed || !result.button.accept || !result.value) {
        return;
      }
      try {
        await session.setName(result.value);
      } catch (error) {
        void showErrorMessage(
          trans.__('Rename Error'),
          error instanceof Error ? error : String(error)
        );
      }
    },
    isEnabled: () => contextMenuConsole() !== null || isEnabled(),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    }
  });

  commands.addCommand(CommandIDs.inject, {
    label: trans.__('Inject some code in a console.'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: trans.__('The path of the console session')
          },
          code: {
            type: 'string',
            description: trans.__('The code to inject')
          },
          metadata: {
            type: 'object',
            description: trans.__('The metadata for the code')
          },
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        },
        required: ['path', 'code']
      }
    },
    execute: async args => {
      const path = args['path'];
      const widget = tracker.find(widget => {
        const sessionContext = widget.console.sessionContext;
        return (
          sessionContext.path === path || sessionContext.session?.path === path
        );
      });
      if (!widget) {
        return;
      }
      if (args['activate'] !== false) {
        shell.activateById(widget.id);
      }
      const sessionContext = widget.console.sessionContext;
      if (sessionContext.hasNoKernel) {
        return;
      }
      await sessionContext.ready;
      if (widget.isDisposed || widget.console.isDisposed) {
        return;
      }
      if (!sessionContext.session?.kernel) {
        return;
      }
      return widget.console.inject(
        args['code'] as string,
        args['metadata'] as JSONObject
      );
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.changeKernel, {
    label: trans.__('Change Kernel…'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent(args);
      if (!current) {
        return;
      }
      return sessionDialogs.selectKernel(current.console.sessionContext);
    },
    isEnabled
  });

  commands.addCommand(CommandIDs.getKernel, {
    label: trans.__('Get Kernel'),
    describedBy: {
      args: {
        type: 'object',
        properties: {
          activate: {
            type: 'boolean',
            description: trans.__('Whether to activate the widget')
          }
        }
      }
    },
    execute: args => {
      const current = getCurrent({ activate: false, ...args });
      if (!current) {
        return;
      }
      return current.sessionContext.session?.kernel;
    },
    isEnabled
  });

  // All commands with isEnabled defined directly or in a semantic commands

  const skip = [CommandIDs.create];
  const notify = () => {
    Object.values(CommandIDs)
      .filter(id => !skip.includes(id))
      .forEach(id => app.commands.notifyCommandChanged(id));
  };
  tracker.currentChanged.connect(notify);
  shell.currentChanged?.connect(notify);

  if (palette) {
    // Add command palette items
    [
      CommandIDs.create,
      CommandIDs.linebreak,
      CommandIDs.clear,
      CommandIDs.runUnforced,
      CommandIDs.runForced,
      CommandIDs.restart,
      CommandIDs.interrupt,
      CommandIDs.changeKernel,
      CommandIDs.closeAndShutdown
    ].forEach(command => {
      palette.addItem({ command, category, args: { isPalette: true } });
    });
  }

  if (mainMenu) {
    // Add a close and shutdown command to the file menu.
    mainMenu.fileMenu.closeAndCleaners.add({
      id: CommandIDs.closeAndShutdown,
      isEnabled
    });

    // Add a kernel user to the Kernel menu
    mainMenu.kernelMenu.kernelUsers.changeKernel.add({
      id: CommandIDs.changeKernel,
      isEnabled
    });
    mainMenu.kernelMenu.kernelUsers.clearWidget.add({
      id: CommandIDs.clear,
      isEnabled
    });
    mainMenu.kernelMenu.kernelUsers.interruptKernel.add({
      id: CommandIDs.interrupt,
      isEnabled
    });
    mainMenu.kernelMenu.kernelUsers.restartKernel.add({
      id: CommandIDs.restart,
      isEnabled
    });
    mainMenu.kernelMenu.kernelUsers.shutdownKernel.add({
      id: CommandIDs.shutdown,
      isEnabled
    });

    // Add a code runner to the Run menu.
    mainMenu.runMenu.codeRunners.run.add({
      id: CommandIDs.runForced,
      isEnabled
    });

    // Add a clearer to the edit menu
    mainMenu.editMenu.clearers.clearCurrent.add({
      id: CommandIDs.clear,
      isEnabled
    });

    // Add undo/redo hooks to the edit menu.
    mainMenu.editMenu.undoers.redo.add({
      id: CommandIDs.redo,
      isEnabled
    });
    mainMenu.editMenu.undoers.undo.add({
      id: CommandIDs.undo,
      isEnabled
    });

    // Add kernel information to the application help menu.
    mainMenu.helpMenu.getKernel.add({
      id: CommandIDs.getKernel,
      isEnabled
    });
  }

  // For backwards compatibility and clarity, we explicitly label the run
  // keystroke with the actual effected change, rather than the generic
  // "notebook" or "terminal" interaction mode. When this interaction mode
  // affects more than just the run keystroke, we can make this menu title more
  // generic.
  const runShortcutTitles: { [index: string]: string } = {
    notebook: trans.__('Execute with Shift+Enter'),
    terminal: trans.__('Execute with Enter')
  };

  // Add the execute keystroke setting submenu.
  commands.addCommand(CommandIDs.interactionMode, {
    label: args =>
      runShortcutTitles[args['interactionMode'] as string] ??
      trans.__('Set the console interaction mode.'),
    execute: async args => {
      const key = 'keyMap';
      try {
        await settingRegistry.set(
          pluginId,
          'interactionMode',
          args['interactionMode'] as string
        );
      } catch (reason) {
        console.error(
          `Failed to set ${pluginId}:${key} - ${
            reason instanceof Error ? reason.message : String(reason)
          }`
        );
      }
    },
    isToggled: args => args['interactionMode'] === interactionMode,
    describedBy: {
      args: {
        type: 'object',
        properties: {
          interactionMode: {
            type: 'string',
            enum: ['notebook', 'terminal'],
            description: trans.__('The interaction mode for the console')
          }
        }
      }
    }
  });

  return tracker;
}

/**
 * Activate the completer service for console.
 */
function activateConsoleCompleterService(
  app: JupyterFrontEnd,
  consoles: IConsoleTracker,
  manager: ICompletionProviderManager | null,
  translator: ITranslator | null,
  appSanitizer: IRenderMime.ISanitizer | null
): void {
  if (!manager) {
    return;
  }

  const trans = (translator ?? nullTranslator).load('jupyterlab');
  const sanitizer = appSanitizer ?? new Sanitizer();

  app.commands.addCommand(CommandIDs.invokeCompleter, {
    label: trans.__('Display the completion helper.'),
    execute: () => {
      const id = consoles.currentWidget && consoles.currentWidget.id;

      if (id) {
        return manager.invoke(id);
      }
    },
    describedBy: {
      args: {
        type: 'object',
        properties: {}
      }
    }
  });

  app.commands.addCommand(CommandIDs.selectCompleter, {
    label: trans.__('Select the completion suggestion.'),
    execute: () => {
      const id = consoles.currentWidget && consoles.currentWidget.id;

      if (id) {
        return manager.select(id);
      }
    },
    describedBy: {
      args: {
        type: 'object',
        properties: {}
      }
    }
  });

  app.commands.addKeyBinding({
    command: CommandIDs.selectCompleter,
    keys: ['Enter'],
    selector: '.jp-ConsolePanel .jp-mod-completer-active'
  });
  const updateCompleter = async (
    _: IConsoleTracker | undefined,
    consolePanel: ConsolePanel
  ) => {
    const completerContext = {
      editor: consolePanel.console.promptCell?.editor ?? null,
      session: consolePanel.console.sessionContext.session,
      widget: consolePanel
    };
    await manager.updateCompleter(completerContext);
    consolePanel.console.promptCellCreated.connect((codeConsole, cell) => {
      const newContext = {
        editor: cell.editor,
        session: codeConsole.sessionContext.session,
        widget: consolePanel,
        sanitizer: sanitizer
      };
      manager.updateCompleter(newContext).catch(console.error);
    });
    consolePanel.console.sessionContext.sessionChanged.connect(() => {
      const newContext = {
        editor: consolePanel.console.promptCell?.editor ?? null,
        session: consolePanel.console.sessionContext.session,
        widget: consolePanel,
        sanitizer: sanitizer
      };
      manager.updateCompleter(newContext).catch(console.error);
    });
  };
  consoles.widgetAdded.connect(updateCompleter);
  manager.activeProvidersChanged.connect(() => {
    consoles.forEach(consoleWidget => {
      updateCompleter(undefined, consoleWidget).catch(e => console.error(e));
    });
  });
}
