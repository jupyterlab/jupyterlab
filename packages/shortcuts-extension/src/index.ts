// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * @packageDocumentation
 * @module shortcuts-extension
 */

import type {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import type { CodeEditor } from '@jupyterlab/codeeditor';
import { IEditorServices } from '@jupyterlab/codeeditor';
import { ISettingRegistry, SettingRegistry } from '@jupyterlab/settingregistry';
import { ITranslator, nullTranslator } from '@jupyterlab/translation';
import type { IFormRenderer } from '@jupyterlab/ui-components';
import { IFormRendererRegistry } from '@jupyterlab/ui-components';
import { CommandRegistry } from '@lumino/commands';
import type {
  PartialJSONValue,
  ReadonlyPartialJSONObject,
  ReadonlyPartialJSONValue
} from '@lumino/coreutils';
import { JSONExt } from '@lumino/coreutils';
import type { IDisposable } from '@lumino/disposable';
import { DisposableSet } from '@lumino/disposable';
import { Platform } from '@lumino/domutils';
import type { ISignal } from '@lumino/signaling';
import { Signal } from '@lumino/signaling';
import React from 'react';

import type { IShortcutsSettingsLayout, IShortcutUI } from './types';
import { CommandIDs } from './types';

const SHORTCUT_PLUGIN_ID = '@jupyterlab/shortcuts-extension:shortcuts';

type ShortcutRendererProps = {
  external: IShortcutUI.IExternalBundle;
};

const ShortcutRenderer = React.lazy(async () => {
  const { renderShortCut } = await import('./renderer');
  return {
    default: (props: ShortcutRendererProps): React.ReactElement =>
      renderShortCut(props)
  };
});

function getExternalForJupyterLab(
  settingRegistry: ISettingRegistry,
  app: JupyterFrontEnd,
  translator: ITranslator,
  actionRequested: ISignal<unknown, IShortcutUI.ActionRequest>,
  editorFactory?: CodeEditor.Factory
): IShortcutUI.IExternalBundle {
  return {
    translator,
    getSettings: () =>
      settingRegistry.load(SHORTCUT_PLUGIN_ID, true) as Promise<
        ISettingRegistry.ISettings<IShortcutsSettingsLayout>
      >,
    commandRegistry: app.commands,
    actionRequested,
    editorFactory
  };
}

/**
 * The default shortcuts extension.
 *
 * #### Notes
 * Shortcut values are stored in the setting system. The default values for each
 * shortcut are preset in the settings schema file of this extension.
 * Additionally, each shortcut can be individually set by the end user by
 * modifying its setting (either in the text editor or by modifying its
 * underlying JSON schema file).
 *
 * When setting shortcut selectors, there are two concepts to consider:
 * specificity and matchability. These two interact in sometimes
 * counterintuitive ways. Keyboard events are triggered from an element and
 * they propagate up the DOM until they reach the `documentElement` (`<body>`).
 *
 * When a registered shortcut sequence is fired, the shortcut manager checks
 * the node that fired the event and each of its ancestors until a node matches
 * one or more registered selectors. The *first* matching selector in the
 * chain of ancestors will invoke the shortcut handler and the traversal will
 * end at that point. If a node matches more than one selector, the handler for
 * whichever selector is more *specific* fires.
 * @see https://www.w3.org/TR/css3-selectors/#specificity
 *
 * The practical consequence of this is that a very broadly matching selector,
 * e.g. `'*'` or `'div'` may match and therefore invoke a handler *before* a
 * more specific selector. The most common pitfall is to use the universal
 * (`'*'`) selector. For almost any use case where a global keyboard shortcut is
 * required, using the `'body'` selector is more appropriate.
 */
const shortcuts: JupyterFrontEndPlugin<void> = {
  id: SHORTCUT_PLUGIN_ID,
  description: 'Adds the keyboard shortcuts editor.',
  requires: [ISettingRegistry],
  optional: [ITranslator, IFormRendererRegistry, IEditorServices],
  activate: async (
    app: JupyterFrontEnd,
    registry: ISettingRegistry,
    translator: ITranslator | null,
    editorRegistry: IFormRendererRegistry | null,
    editorServices: IEditorServices | null
  ) => {
    const translator_ = translator ?? nullTranslator;
    const trans = translator_.load('jupyterlab');
    const { commands } = app;
    let canonical: ISettingRegistry.ISchema | null;
    // Stores initial value of the shortcuts `default` value,
    // which reflects the `overrides.json` contents.
    let cannonicalOverrides: PartialJSONValue | undefined;
    let loaded: { [name: string]: ISettingRegistry.IShortcut[] } = {};

    if (editorRegistry) {
      const actionRequested = new Signal<unknown, IShortcutUI.ActionRequest>(
        {}
      );
      const isKeybindingNode = (node: HTMLElement) =>
        node.dataset['shortcut'] !== undefined;

      app.commands.addCommand(CommandIDs.editBinding, {
        label: trans.__('Edit Keybinding'),
        caption: trans.__('Edit existing keybinding'),
        describedBy: {
          args: {
            type: 'object',
            properties: {}
          }
        },
        execute: () => {
          const node = app.contextMenuHitTest(isKeybindingNode);
          const keybinding = node?.dataset['keybinding'];
          const shortcutId = node?.dataset['shortcut'];
          if (!shortcutId || !keybinding) {
            return console.log('Missing shortcut id/keybinding information');
          }
          actionRequested.emit({
            request: 'edit-keybinding',
            keybinding: parseInt(keybinding, 10),
            shortcutId
          });
        }
      });

      app.commands.addCommand(CommandIDs.deleteBinding, {
        label: trans.__('Delete Keybinding'),
        caption: trans.__('Delete chosen keybinding'),
        describedBy: {
          args: {
            type: 'object',
            properties: {}
          }
        },
        execute: () => {
          const node = app.contextMenuHitTest(isKeybindingNode);
          const keybinding = node?.dataset['keybinding'];
          const shortcutId = node?.dataset['shortcut'];
          if (!shortcutId || !keybinding) {
            return console.log('Missing shortcut id/keybinding information');
          }
          actionRequested.emit({
            request: 'delete-keybinding',
            keybinding: parseInt(keybinding, 10),
            shortcutId
          });
        }
      });

      app.commands.addCommand(CommandIDs.addBinding, {
        label: trans.__('Add Keybinding'),
        caption: trans.__('Add new keybinding for existing shortcut target'),
        describedBy: {
          args: {
            type: 'object',
            properties: {}
          }
        },
        execute: () => {
          const node = app.contextMenuHitTest(isKeybindingNode);
          const shortcutId = node?.dataset['shortcut'];
          if (!shortcutId) {
            return console.log('Missing shortcut id to add keybinding to');
          }
          actionRequested.emit({
            request: 'add-keybinding',
            shortcutId
          });
        }
      });

      commands.addCommand(CommandIDs.toggleSelectors, {
        label: trans.__('Toggle Selectors'),
        caption: trans.__('Toggle command selectors'),
        describedBy: {
          args: {
            type: 'object',
            properties: {}
          }
        },
        execute: () => {
          actionRequested.emit({
            request: 'toggle-selectors'
          });
        }
      });

      commands.addCommand(CommandIDs.resetAll, {
        label: trans.__('Reset All'),
        caption: trans.__('Reset all shortcuts'),
        describedBy: {
          args: {
            type: 'object',
            properties: {}
          }
        },
        execute: () => {
          actionRequested.emit({
            request: 'reset-all'
          });
        }
      });

      const editorFactory: CodeEditor.Factory | undefined = editorServices
        ? options => editorServices.factoryService.newInlineEditor(options)
        : undefined;

      const component: IFormRenderer = {
        fieldRenderer: (props: any) => {
          return React.createElement(
            React.Suspense,
            { fallback: null },
            React.createElement(ShortcutRenderer, {
              external: getExternalForJupyterLab(
                registry,
                app,
                translator_,
                actionRequested,
                editorFactory
              )
            })
          );
        }
      };
      editorRegistry.addRenderer(`${shortcuts.id}.shortcuts`, component);
    }

    /**
     * Populate the plugin's schema defaults.
     */
    function populate(schema: ISettingRegistry.ISchema) {
      const commands = app.commands.listCommands().join('\n');
      if (!cannonicalOverrides) {
        cannonicalOverrides = JSONExt.deepCopy(
          schema.properties!.shortcuts.default!
        );
      }
      loaded = {};
      schema.properties!.shortcuts.default = Object.keys(registry.plugins)
        .map(plugin => {
          const shortcuts =
            registry.plugins[plugin]!.schema['jupyter.lab.shortcuts'] || [];
          loaded[plugin] = shortcuts;
          return shortcuts;
        })
        .concat([cannonicalOverrides as any[]])
        .reduce((acc, val) => {
          if (Platform.IS_MAC) {
            return acc.concat(val);
          } else {
            // If platform is not MacOS, remove all shortcuts containing Cmd
            // as they will be modified; e.g. `Cmd A` becomes `A`
            return acc.concat(
              val.filter(
                shortcut =>
                  !shortcut.keys.some(key => {
                    const { cmd } = CommandRegistry.parseKeystroke(key);
                    return cmd;
                  })
              )
            );
          }
        }, []) // flatten one level
        .sort((a, b) => a.command.localeCompare(b.command));

      schema.properties!.shortcuts.description = trans.__(
        `Note: To disable a system default shortcut,
copy it to User Preferences and add the
"disabled" key, for example:
{
    "command": "application:activate-next-tab",
    "keys": [
        "Ctrl Shift ]"
    ],
    "selector": "body",
    "disabled": true
}

List of commands followed by keyboard shortcuts:
%1

List of keyboard shortcuts:`,
        commands
      );
    }

    let needsReload = false;

    const reloadShortcuts = async () => {
      // Empty the default values to avoid shortcut collisions.
      canonical = null;
      const shortcutsPlugin = registry.plugins[shortcuts.id];
      if (!shortcutsPlugin) {
        needsReload = true;
        return;
      }
      needsReload = false;
      const schema = shortcutsPlugin.schema;
      if (schema.properties?.shortcuts) {
        schema.properties.shortcuts.default = cannonicalOverrides;
      }

      // Reload the settings.
      await registry.load(shortcuts.id, true);
    };

    registry.pluginChanged.connect(async (_, plugin) => {
      if (plugin !== shortcuts.id) {
        const pluginData = registry.plugins[plugin];
        const oldShortcuts = loaded[plugin];
        if (!pluginData && oldShortcuts === undefined) {
          return;
        }
        // If the plugin changed its shortcuts, reload everything.
        const newShortcuts = pluginData?.schema['jupyter.lab.shortcuts'] || [];
        if (
          oldShortcuts === undefined ||
          !JSONExt.deepEqual(oldShortcuts, newShortcuts)
        ) {
          await reloadShortcuts();
        }
      }
    });

    // Transform the plugin object to return different schema than the default.
    registry.transform(shortcuts.id, {
      compose: plugin => {
        // Only override the canonical schema the first time.
        if (!canonical) {
          canonical = JSONExt.deepCopy(plugin.schema);
          populate(canonical);
        }

        const defaults = canonical.properties?.shortcuts?.default ?? [];
        // Migrate before reconciling, so that a stored shortcut that disables
        // a default still matches it. The shortcuts editor matches the user
        // shortcuts with the composite ones, so it gets the migrated ones too.
        const user = {
          shortcuts: Private.migrateSelectors(
            (plugin.data.user.shortcuts ?? []) as ISettingRegistry.IShortcut[]
          )
        };
        const composite = {
          shortcuts: SettingRegistry.reconcileShortcuts(
            Private.migrateSelectors(defaults as ISettingRegistry.IShortcut[]),
            user.shortcuts
          )
        };

        plugin.data = { composite, user };

        return plugin;
      },
      fetch: plugin => {
        // Only override the canonical schema the first time.
        if (!canonical) {
          canonical = JSONExt.deepCopy(plugin.schema);
          populate(canonical);
          needsReload = false;
        }

        return {
          data: plugin.data,
          id: plugin.id,
          raw: plugin.raw,
          schema: canonical,
          version: plugin.version
        };
      }
    });

    try {
      // Repopulate the canonical variable after the setting registry has
      // preloaded all initial plugins.
      canonical = null;

      const settings = await registry.load(shortcuts.id);

      if (needsReload) {
        await reloadShortcuts();
      }

      Private.loadShortcuts(commands, settings.composite);
      settings.changed.connect(() => {
        Private.loadShortcuts(commands, settings.composite);
      });
    } catch (error) {
      console.error(`Loading ${shortcuts.id} failed.`, error);
    }
  },
  autoStart: true
};

/**
 * Export the shortcut plugin as default.
 */
export default shortcuts;

/**
 * A namespace for private module data.
 */
namespace Private {
  /**
   * The internal collection of currently loaded shortcuts.
   */
  let disposables: IDisposable;

  /**
   * Selectors that changed for the shortcuts of some commands.
   */
  const MOVED_SELECTORS = [
    {
      old: '.jp-Activity',
      new: '.jp-LabShell',
      commands: ['application:close', 'filemenu:close-and-cleanup']
    }
  ];

  /**
   * Migrate the shortcuts stored with a selector that changed for their command.
   */
  export function migrateSelectors(
    shortcuts: ISettingRegistry.IShortcut[]
  ): ISettingRegistry.IShortcut[] {
    return shortcuts.map(shortcut => {
      const change = MOVED_SELECTORS.find(
        ({ old, commands }) =>
          shortcut.selector === old && commands.includes(shortcut.command)
      );
      return change ? { ...shortcut, selector: change.new } : shortcut;
    });
  }

  /**
   * Load the keyboard shortcuts from settings.
   */
  export function loadShortcuts(
    commands: CommandRegistry,
    composite: ReadonlyPartialJSONObject | undefined
  ): void {
    const shortcuts = (composite?.shortcuts ??
      []) as ISettingRegistry.IShortcut[];

    if (disposables) {
      disposables.dispose();
    }
    disposables = shortcuts.reduce((acc, val): DisposableSet => {
      const options = normalizeOptions(val);

      if (options) {
        acc.add(commands.addKeyBinding(options));
      }

      return acc;
    }, new DisposableSet());
  }

  /**
   * Normalize potential keyboard shortcut options.
   */
  function normalizeOptions(
    value:
      | ReadonlyPartialJSONValue
      | Partial<CommandRegistry.IKeyBindingOptions>
  ): CommandRegistry.IKeyBindingOptions | undefined {
    if (!value || typeof value !== 'object') {
      return undefined;
    }

    const { isArray } = Array;
    const valid =
      'command' in value &&
      'keys' in value &&
      'selector' in value &&
      isArray((value as Partial<CommandRegistry.IKeyBindingOptions>).keys);

    return valid ? (value as CommandRegistry.IKeyBindingOptions) : undefined;
  }
}
