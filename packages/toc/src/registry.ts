// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { ToolbarRegistry } from '@jupyterlab/apputils';
import type { IDisposable } from '@lumino/disposable';
import { DisposableDelegate } from '@lumino/disposable';
import type { Widget } from '@lumino/widgets';
import type { ITableOfContentsRegistry, TableOfContents } from './tokens';

/**
 * Class for registering table of contents generators.
 */
export class TableOfContentsRegistry implements ITableOfContentsRegistry {
  /**
   * Finds a table of contents model for a widget.
   *
   * ## Notes
   *
   * -   If unable to find a table of contents model, the method return `undefined`.
   *
   * @param widget - widget
   * @param configuration - Default model configuration
   * @returns Table of contents model
   */
  getModel(
    widget: Widget,
    configuration?: TableOfContents.IConfig
  ): TableOfContents.Model | undefined {
    for (const generator of this._generators.values()) {
      if (generator.isApplicable(widget)) {
        return generator.createNew(widget, configuration);
      }
    }
  }

  /**
   * Get the toolbar items for a widget.
   *
   * @param widget - widget
   * @returns List of toolbar items
   */
  getToolbarItems(widget: Widget): ToolbarRegistry.IToolbarItem[] | undefined {
    for (const generator of this._generators.values()) {
      if (generator.isApplicable(widget)) {
        if (generator.getToolbarItems) {
          return generator.getToolbarItems(widget);
        }
        break;
      }
    }
  }

  /**
   * Adds a table of contents generator to the registry.
   *
   * @param generator - table of contents generator
   */
  add<
    W extends Widget = Widget,
    H extends TableOfContents.IHeading = TableOfContents.IHeading
  >(generator: TableOfContents.IFactory<W, H>): IDisposable {
    const id = this._idCounter++;
    // `createNew` is only called on widgets that pass `isApplicable`.
    this._generators.set(id, generator as unknown as TableOfContents.IFactory);

    return new DisposableDelegate(() => {
      this._generators.delete(id);
    });
  }

  private _generators = new Map<number, TableOfContents.IFactory>();
  private _idCounter = 0;
}
