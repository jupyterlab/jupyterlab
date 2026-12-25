/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import { Dialog, showDialog } from '@jupyterlab/apputils';
import { Time } from '@jupyterlab/coreutils';
import { DocumentManager } from '@jupyterlab/docmanager';
import { DocumentRegistry } from '@jupyterlab/docregistry';
import { DocumentWidgetOpenerMock } from '@jupyterlab/docregistry/lib/testutils';
import { ServiceManagerMock } from '@jupyterlab/services/lib/testutils';
import type { IFileSystemDirectoryEntryOptions } from '@jupyterlab/testing';
import {
  acceptDialog,
  dismissDialog,
  framePromise,
  signalToPromise
} from '@jupyterlab/testing';
import { ContextMenuSvg } from '@jupyterlab/ui-components';
import { CommandRegistry } from '@lumino/commands';
import { Signal } from '@lumino/signaling';
import { Menu, Widget } from '@lumino/widgets';
import expect from 'expect';
import { simulate } from 'simulate-event';
import { DirListing, FilterFileBrowserModel } from '../src';

const ITEM_TEXT_CLASS = 'jp-DirListing-itemText';

// Returns the minimal args needed to create a new DirListing instance
const createOptionsForConstructor: () => DirListing.IOptions = () => ({
  model: new FilterFileBrowserModel({
    manager: new DocumentManager({
      registry: new DocumentRegistry(),
      opener: new DocumentWidgetOpenerMock(),
      manager: new ServiceManagerMock()
    })
  })
});

class TestDirListing extends DirListing {
  updated = new Signal<this, void>(this);
  onUpdateRequest(...args: any[]) {
    super.onUpdateRequest.apply(this, args);
    // Allows us to spy on onUpdateRequest.
    this.updated.emit();
  }
  public get allUploaded() {
    return super.allUploaded;
  }
}

function getItemTitles(dirListing: DirListing) {
  const items = Array.from(dirListing.contentNode.children) as HTMLElement[];

  return items.map(
    node => node.querySelector('.jp-DirListing-itemText span')?.textContent
  );
}

interface IContextMenuListingHarness {
  listing: TestDirListing;
  commands: CommandRegistry;
  contextMenu: ContextMenuSvg;
  nameNode: HTMLElement;
  open: () => void;
  dispose: () => void;
}

async function createContextMenuListing(): Promise<IContextMenuListingHarness> {
  const options = createOptionsForConstructor();
  await options.model.manager.newUntitled({ type: 'file' });
  await options.model.manager.newUntitled({ type: 'file' });

  const commands = new CommandRegistry();
  commands.addCommand('test:context-menu-item', {
    label: 'Test',
    execute: () => undefined
  });
  const contextMenu = new ContextMenuSvg({ commands });
  contextMenu.addItem({
    command: 'test:context-menu-item',
    selector: '.jp-DirListing'
  });

  const listing = new TestDirListing({ ...options, contextMenu });
  Widget.attach(listing, document.body);
  await signalToPromise(listing.updated);

  listing['_focusItem'](1);
  const itemNode = listing['_items'][1];
  const nameNode = listing.renderer.getNameNode(itemNode);

  const onContextMenu = (event: Event) => {
    contextMenu.open(event as MouseEvent);
  };
  document.addEventListener('contextmenu', onContextMenu);

  return {
    listing,
    commands,
    contextMenu,
    nameNode,
    open: () => {
      simulate(nameNode, 'contextmenu', { bubbles: true });
      contextMenu.menu.node.focus();
    },
    dispose: () => {
      document.removeEventListener('contextmenu', onContextMenu);
      if (contextMenu.menu.isAttached) {
        contextMenu.menu.close();
      }
      contextMenu.dispose();
      listing.dispose();
    }
  };
}

function openListingContextMenu(harness: IContextMenuListingHarness): void {
  harness.open();
}

function triggerContextMenuCommand(
  harness: IContextMenuListingHarness,
  command: string
): void {
  const index = harness.contextMenu.menu.items.findIndex(
    item => item.command === command
  );
  harness.contextMenu.menu.activeIndex = index;
  harness.contextMenu.menu.triggerActiveItem();
}

describe('filebrowser/listing', () => {
  describe('DirListing', () => {
    let dirListing: TestDirListing;

    beforeEach(async () => {
      const options = createOptionsForConstructor();

      // Start with some files instead of empty before creating the DirListing.
      // This makes it easier to test things, for example checking/unchecking
      // because after the DirListing is created, whenever a file is added, the
      // DirListing selects that file, which causes the file's checkbox to be
      // checked.
      await options.model.manager.newUntitled({ type: 'file' });
      await options.model.manager.newUntitled({ type: 'file' });
      await options.model.manager.newUntitled({ type: 'file' });
      await options.model.manager.newUntitled({ type: 'file' });

      // Create the widget and mount it to the DOM.
      dirListing = new TestDirListing(options);
      Widget.attach(dirListing, document.body);

      // Wait for the widget to update its internal DOM state before running
      // tests.
      await signalToPromise(dirListing.updated);
    });

    afterEach(() => {
      // Dispose will detach the widget
      dirListing.dispose();
    });

    it('should reflect initial conditions', () => {
      // Check initial conditions
      const selectedItems = [...dirListing.selectedItems()];
      const sortedItems = [...dirListing.sortedItems()];
      expect(selectedItems).toHaveLength(0);
      expect(sortedItems).toHaveLength(4);
    });

    describe('#constructor', () => {
      it('should return new DirListing instance', () => {
        const options = createOptionsForConstructor();
        const dirListing = new DirListing(options);
        expect(dirListing).toBeInstanceOf(DirListing);
      });
    });

    describe('#defaultRenderer', () => {
      it('should enable scrolling when dragging items', () => {
        const options = createOptionsForConstructor();
        const dirListing = new DirListing(options);
        expect(
          dirListing.node.querySelector('[data-lm-dragscroll]')
        ).toBeDefined();
      });
    });

    describe('#handleEvent()', () => {
      it('should upload a nested folder on drag', async () => {
        const dt = new DataTransfer();
        const directoryMock: IFileSystemDirectoryEntryOptions = {
          name: 'test-dir',
          files: [
            {
              name: 'empty-dir',
              files: []
            },
            {
              name: 'file.txt',
              file: {
                bits: ['content']
              }
            },
            {
              name: 'code.py',
              file: {
                bits: ['print(1)']
              }
            }
          ]
        };
        dt.setData('directory', JSON.stringify(directoryMock));
        const event = new DragEvent('drop', { dataTransfer: dt });
        const options = createOptionsForConstructor();
        const dirListing = new TestDirListing(options);
        Widget.attach(dirListing, document.body);
        dirListing.handleEvent(event);
        await signalToPromise(dirListing.allUploaded);
        const topLevel = getItemTitles(dirListing);
        expect(topLevel).toStrictEqual(['test-dir']);
        await dirListing.model.cd('test-dir');
        const testDir = getItemTitles(dirListing);
        expect(testDir).toEqual(
          expect.arrayContaining(['empty-dir', 'file.txt', 'code.py'])
        );
      });

      it('should restore focus to the listing after the context menu closes', async () => {
        const harness = await createContextMenuListing();
        try {
          openListingContextMenu(harness);
          expect(harness.contextMenu.menu.isAttached).toBe(true);

          harness.contextMenu.menu.close();

          expect(document.activeElement).not.toBe(document.body);
          expect(harness.listing.node.contains(document.activeElement)).toBe(
            true
          );
        } finally {
          harness.dispose();
        }
      });

      it('should restore focus to the listing before a context menu command runs', async () => {
        const harness = await createContextMenuListing();
        let activeAtExecute: Element | null = null;
        harness.commands.addCommand('test:capture-focus', {
          label: 'Capture',
          execute: () => {
            activeAtExecute = document.activeElement;
          }
        });
        harness.contextMenu.addItem({
          command: 'test:capture-focus',
          selector: '.jp-DirListing'
        });

        try {
          openListingContextMenu(harness);
          triggerContextMenuCommand(harness, 'test:capture-focus');

          expect(activeAtExecute).not.toBe(document.body);
          expect(harness.listing.node.contains(activeAtExecute)).toBe(true);
        } finally {
          harness.dispose();
        }
      });

      it('should keep focus on the rename editor after a context menu command', async () => {
        const harness = await createContextMenuListing();
        harness.listing['_selectItem'](1, false, true);
        harness.commands.addCommand('test:rename', {
          label: 'Rename',
          execute: () => {
            void harness.listing.rename();
          }
        });
        harness.contextMenu.addItem({
          command: 'test:rename',
          selector: '.jp-DirListing'
        });

        try {
          openListingContextMenu(harness);
          triggerContextMenuCommand(harness, 'test:rename');
          await framePromise();

          const editor = harness.listing.node.querySelector(
            '.jp-DirListing-editor'
          );
          expect(editor).not.toBeNull();
          expect(document.activeElement).toBe(editor);

          simulate(editor as HTMLElement, 'keydown', { key: 'Escape' });
          await framePromise();
          expect(harness.listing.node.contains(document.activeElement)).toBe(
            true
          );
        } finally {
          harness.dispose();
        }
      });

      it('should restore focus to the listing after a context menu dialog is canceled', async () => {
        const harness = await createContextMenuListing();
        let dialogResult: Promise<unknown> | null = null;
        harness.commands.addCommand('test:dialog', {
          label: 'Dialog',
          execute: () => {
            dialogResult = showDialog({
              title: 'Confirm',
              buttons: [Dialog.cancelButton({ label: 'Cancel' })]
            });
          }
        });
        harness.contextMenu.addItem({
          command: 'test:dialog',
          selector: '.jp-DirListing'
        });

        try {
          openListingContextMenu(harness);
          triggerContextMenuCommand(harness, 'test:dialog');

          await dismissDialog();
          expect(dialogResult).not.toBeNull();
          await dialogResult;

          expect(document.activeElement).not.toBe(document.body);
          expect(harness.listing.node.contains(document.activeElement)).toBe(
            true
          );
        } finally {
          await dismissDialog();
          harness.dispose();
        }
      });

      it('should leave focus on a widget focused by an async context menu command', async () => {
        const harness = await createContextMenuListing();
        const other = document.createElement('button');
        other.textContent = 'Other';
        document.body.appendChild(other);
        harness.commands.addCommand('test:async-focus', {
          label: 'Async',
          execute: async () => {
            await Promise.resolve();
            other.focus();
          }
        });
        harness.contextMenu.addItem({
          command: 'test:async-focus',
          selector: '.jp-DirListing'
        });

        try {
          openListingContextMenu(harness);
          triggerContextMenuCommand(harness, 'test:async-focus');
          await Promise.resolve();
          await framePromise();

          expect(document.activeElement).toBe(other);
        } finally {
          other.remove();
          await dismissDialog();
          harness.dispose();
        }
      });

      it('should restore focus after the previously focused item is re-rendered', async () => {
        const harness = await createContextMenuListing();
        try {
          openListingContextMenu(harness);
          const previous = harness.nameNode;
          const replacement = previous.cloneNode(true) as HTMLElement;
          previous.replaceWith(replacement);
          expect(previous.isConnected).toBe(false);

          harness.listing.update();
          await framePromise();
          harness.contextMenu.menu.close();

          expect(document.activeElement).not.toBe(document.body);
          expect(harness.listing.node.contains(document.activeElement)).toBe(
            true
          );
        } finally {
          harness.dispose();
        }
      });

      it('should keep the context menu open when a submenu closes', async () => {
        const harness = await createContextMenuListing();
        const submenu = new Menu({ commands: harness.commands });
        submenu.addItem({ command: 'test:context-menu-item' });
        harness.contextMenu.addItem({
          type: 'submenu',
          submenu,
          selector: '.jp-DirListing'
        });

        try {
          openListingContextMenu(harness);
          harness.contextMenu.menu.activeIndex = 1;
          harness.contextMenu.menu.triggerActiveItem();
          expect(submenu.isAttached).toBe(true);

          submenu.close();
          expect(harness.contextMenu.menu.isAttached).toBe(true);
          expect(harness.listing.node.contains(document.activeElement)).toBe(
            false
          );

          harness.contextMenu.menu.close();
          expect(harness.listing.node.contains(document.activeElement)).toBe(
            true
          );
        } finally {
          submenu.dispose();
          harness.dispose();
        }
      });
    });

    describe('#selectItemByName()', () => {
      it('should select item in the current directory by name', async () => {
        const name = [...dirListing.sortedItems()][2].name;
        expect(dirListing.isSelected(name)).toBe(false);
        await dirListing.selectItemByName(name);
        expect(dirListing.isSelected(name)).toBe(true);
      });

      it('should trigger update when selecting an item', async () => {
        const name = [...dirListing.sortedItems()][2].name;
        let updateEmitted = false;
        const listener = () => {
          updateEmitted = true;
        };
        dirListing.updated.connect(listener);
        await dirListing.selectItemByName(name);
        await framePromise();
        dirListing.updated.disconnect(listener);
        expect(updateEmitted).toBe(true);
      });

      it('should be a no-op if the item is already selected', async () => {
        const name = [...dirListing.sortedItems()][2].name;
        await dirListing.selectItemByName(name);
        let updateEmitted = false;
        const listener = () => {
          updateEmitted = true;
        };
        dirListing.updated.connect(listener);
        await dirListing.selectItemByName(name);
        await framePromise();
        dirListing.updated.disconnect(listener);
        expect(updateEmitted).toBe(false);
      });
    });

    describe('#rename', () => {
      it('should rename the selected item when the focused item is filtered out', async () => {
        const items = [...dirListing.sortedItems()];
        dirListing.selectNext();
        dirListing.selectNext();
        dirListing['_focusItem'](3);
        const refreshed = signalToPromise(dirListing.model.refreshed);
        dirListing.model.setFilter(item =>
          item.path === items[0].path || item.path === items[1].path ? {} : null
        );
        await refreshed;
        await framePromise();
        expect([...dirListing.sortedItems()]).toHaveLength(2);
        expect(dirListing['_focusIndex']).toBe(3);
        const renamed = dirListing.rename().catch((error: unknown) => error);
        const editNode = dirListing['_editNode'];
        expect(editNode.value).toBe(items[1].name);
        simulate(editNode, 'keydown', { key: 'Escape' });
        await expect(renamed).resolves.toBe(items[1].name);
        simulate(document.activeElement!, 'keydown', { key: 'ArrowUp' });
        expect([...dirListing.selectedItems()]).toEqual([items[0]]);
      });

      it('backspace during rename does not trigger goUp method', async () => {
        dirListing.selectNext();
        const newNamePromise = dirListing.rename();
        const goUpSpy = jest.spyOn(dirListing as any, 'goUp');
        const editNode = dirListing['_editNode'];
        simulate(editNode, 'keydown', {
          key: 'Backspace'
        });
        // Can input node's value be changed with simulated key events?
        editNode.value = 'new_name.txt';
        simulate(editNode, 'keydown', {
          key: 'Enter'
        });
        const newName = await newNamePromise;
        expect(newName).toBe('new_name.txt');
        expect(goUpSpy).not.toHaveBeenCalled();
      });

      it('should focus item after rename', async () => {
        dirListing.selectNext();
        const newNamePromise = dirListing.rename();
        const directoryUpdated = signalToPromise(dirListing.updated);
        const editNode = dirListing['_editNode'];
        // Give it a name that should put it at the bottom
        editNode.value = 'z.txt';
        simulate(editNode, 'keydown', {
          key: 'Enter'
        });
        await newNamePromise;
        const sortedItems = [...dirListing.sortedItems()];
        const lastIndex = sortedItems.length - 1;
        expect(sortedItems[lastIndex].name).toBe('z.txt');
        const itemNode = dirListing['_items'][lastIndex];
        await directoryUpdated;
        expect(itemNode.contains(document.activeElement)).toBe(true);
      });

      it('should keep focus on item after user presses escape key', async () => {
        dirListing.selectNext();
        const newNamePromise = dirListing.rename();
        const editNode = dirListing['_editNode'];
        simulate(editNode, 'keydown', {
          key: 'Escape'
        });
        await newNamePromise;
        const itemNode = dirListing['_items'][0];
        expect(itemNode.contains(document.activeElement)).toBe(true);
      });

      it('should keep the focus on an element focused during the rename', async () => {
        const input = document.createElement('input');
        document.body.appendChild(input);
        dirListing.selectNext();
        const newNamePromise = dirListing.rename();
        const editNode = dirListing['_editNode'];
        editNode.value = 'z.txt';
        simulate(editNode, 'keydown', {
          key: 'Enter'
        });
        input.focus();
        await newNamePromise;
        expect(document.activeElement).toBe(input);
        input.remove();
      });
    });

    describe('#copy()', () => {
      it('should make paste() copy the items after a cut', async () => {
        dirListing.selectNext();
        dirListing.cut();
        dirListing.selectNext();
        dirListing.copy();
        const renameSpy = jest.spyOn(dirListing.model.manager, 'rename');
        const copySpy = jest
          .spyOn(dirListing.model.manager, 'copy')
          .mockResolvedValue({} as any);

        await dirListing.paste();

        expect(copySpy).toHaveBeenCalledTimes(1);
        expect(renameSpy).not.toHaveBeenCalled();
      });
    });

    describe('#paste()', () => {
      // Opens a new folder, so that the cut items move when they are pasted.
      async function openNewFolder(): Promise<void> {
        const folder = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });
        await dirListing.model.cd(folder.path);
      }

      it('should paste into the selected destination directory', async () => {
        const source = [...dirListing.sortedItems()][0];

        const destination = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });

        await dirListing.selectItemByName(source.name);
        dirListing.cut();

        await dirListing.selectItemByName(destination.name);
        await dirListing.paste();

        const moved = await dirListing.model.manager.services.contents.get(
          `${destination.path}/${source.name}`
        );
        expect(moved.name).toBe(source.name);
      });

      it('should paste into the current directory when no destination directory is selected', async () => {
        const source = [...dirListing.sortedItems()][0];

        const destination = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });

        await dirListing.selectItemByName(source.name);
        dirListing.cut();

        await dirListing.model.cd(destination.path);
        await dirListing.paste();

        const moved = await dirListing.model.manager.services.contents.get(
          `${destination.path}/${source.name}`
        );
        expect(moved.name).toBe(source.name);
      });

      it('should paste into the current directory from the menu of the empty area', async () => {
        const contents = dirListing.model.manager.services.contents;
        const source = [...dirListing.sortedItems()][0];
        const destination = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });

        await dirListing.selectItemByName(source.name);
        dirListing.cut();
        await dirListing.selectItemByName(destination.name);

        // Right-click below the last item.
        simulate(dirListing.contentNode, 'mousedown', { button: 2 });
        await dirListing.paste();

        await expect(
          contents.get(`${destination.path}/${source.name}`)
        ).rejects.toBeTruthy();
        expect((await contents.get(source.path)).name).toBe(source.name);
      });

      it('should paste into the current directory after a click on the empty area', async () => {
        const contents = dirListing.model.manager.services.contents;
        const source = [...dirListing.sortedItems()][0];
        const destination = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });

        await dirListing.selectItemByName(source.name);
        dirListing.cut();
        await dirListing.selectItemByName(destination.name);

        // Click below the last item.
        simulate(dirListing.contentNode, 'mousedown');
        expect([...dirListing.selectedItems()]).toHaveLength(0);
        await dirListing.paste();

        await expect(
          contents.get(`${destination.path}/${source.name}`)
        ).rejects.toBeTruthy();
        expect((await contents.get(source.path)).name).toBe(source.name);
      });

      it('should keep the selection after a modifier click or a scrollbar press on the empty area', async () => {
        const content = dirListing.contentNode;
        const source = [...dirListing.sortedItems()][0];
        await dirListing.selectItemByName(source.name);

        simulate(content, 'mousedown', { ctrlKey: true });
        simulate(content, 'mousedown', { metaKey: true });
        simulate(content, 'mousedown', { shiftKey: true });

        // jsdom has no layout, so give the press the sizes of a scrollbar.
        Object.defineProperty(content, 'clientWidth', { value: 185 });
        const press = new MouseEvent('mousedown', { bubbles: true });
        Object.defineProperty(press, 'offsetX', { value: 196 });
        content.dispatchEvent(press);

        expect([...dirListing.selectedItems()].map(item => item.path)).toEqual([
          source.path
        ]);
      });

      it('should paste into the right-clicked folder of a multi-selection', async () => {
        const contents = dirListing.model.manager.services.contents;
        const source = [...dirListing.sortedItems()][0];
        const first = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });
        const second = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });
        const nodeFor = (path: string) =>
          dirListing.contentNode.children[
            [...dirListing.sortedItems()].findIndex(item => item.path === path)
          ] as HTMLElement;

        await dirListing.selectItemByName(source.name);
        dirListing.cut();

        // Select both folders; the second one gets the focus.
        await dirListing.selectItemByName(first.name, true);
        simulate(nodeFor(second.path), 'mousedown', { ctrlKey: true });
        simulate(document.body, 'mouseup', { ctrlKey: true });

        simulate(nodeFor(first.path), 'mousedown', { button: 2 });
        await dirListing.paste();

        const moved = await contents.get(`${first.path}/${source.name}`);
        expect(moved.name).toBe(source.name);
      });

      it('should paste into the current directory when a file is selected', async () => {
        const [source, other] = [...dirListing.sortedItems()];
        await dirListing.selectItemByName(source.name);
        dirListing.copy();
        await dirListing.selectItemByName(other.name);
        const copySpy = jest
          .spyOn(dirListing.model.manager, 'copy')
          .mockResolvedValue({} as any);

        await dirListing.paste();

        expect(copySpy).toHaveBeenCalledWith(
          source.path,
          dirListing.model.path
        );
      });

      it('should paste into the current directory when the selected folder is copied', async () => {
        const folder = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });
        await dirListing.selectItemByName(folder.name);
        dirListing.copy();
        const copySpy = jest
          .spyOn(dirListing.model.manager, 'copy')
          .mockResolvedValue({} as any);

        await dirListing.paste();

        expect(copySpy).toHaveBeenCalledWith(
          folder.path,
          dirListing.model.path
        );
      });

      it('should paste into the current directory after Escape', async () => {
        const contents = dirListing.model.manager.services.contents;
        const source = [...dirListing.sortedItems()][0];
        const destination = await dirListing.model.manager.newUntitled({
          type: 'directory'
        });
        await dirListing.selectItemByName(source.name);
        dirListing.cut();
        await dirListing.selectItemByName(destination.name, true);

        simulate(dirListing.node, 'keydown', { key: 'Escape' });
        expect([...dirListing.selectedItems()]).toHaveLength(0);
        await dirListing.paste();

        await expect(
          contents.get(`${destination.path}/${source.name}`)
        ).rejects.toBeTruthy();
        expect((await contents.get(source.path)).name).toBe(source.name);
      });

      it('should prompt to overwrite when pasting cut item over existing file', async () => {
        jest.spyOn(dirListing.model.manager, 'rename').mockRejectedValueOnce({
          response: { status: 409 }
        });
        const overwriteSpy = jest
          .spyOn(dirListing.model.manager, 'overwrite')
          .mockResolvedValue({} as any);

        dirListing.selectNext();
        dirListing.cut();
        expect(dirListing['_clipboard'].length).toBeGreaterThan(0);
        await openNewFolder();

        const pastePromise = dirListing.paste();
        await acceptDialog();
        await pastePromise;

        expect(overwriteSpy).toHaveBeenCalled();
        expect(dirListing['_clipboard'].length).toBe(0);
        expect(dirListing['_isCut']).toBe(false);
        overwriteSpy.mockRestore();
      });

      it('should keep the clipboard when the overwrite is cancelled', async () => {
        jest.spyOn(dirListing.model.manager, 'rename').mockRejectedValueOnce({
          response: { status: 409 }
        });

        dirListing.selectNext();
        dirListing.cut();
        const originalClipboard = [...dirListing['_clipboard']];
        expect(originalClipboard.length).toBeGreaterThan(0);
        await openNewFolder();

        const pastePromise = dirListing.paste();
        await dismissDialog();
        await pastePromise;

        expect(dirListing['_clipboard']).toEqual(originalClipboard);
        expect(dirListing['_isCut']).toBe(true);
      });

      it('should keep the clipboard when the paste fails', async () => {
        jest.spyOn(dirListing.model.manager, 'rename').mockRejectedValueOnce({
          response: { status: 500 },
          message: 'Server error'
        });

        dirListing.selectNext();
        dirListing.cut();
        const originalClipboard = [...dirListing['_clipboard']];
        await openNewFolder();

        const pastePromise = dirListing.paste();
        await dismissDialog();
        await pastePromise;

        expect(dirListing['_clipboard']).toEqual(originalClipboard);
        expect(dirListing['_isCut']).toBe(true);
      });

      it('should ignore a second paste while the first is pending', async () => {
        dirListing.selectNext();
        dirListing.cut();
        await openNewFolder();
        let resolveRename: () => void = () => void 0;
        const renamePromise = new Promise<any>(resolve => {
          resolveRename = () => resolve({} as any);
        });
        const renameSpy = jest
          .spyOn(dirListing.model.manager, 'rename')
          .mockImplementation(() => renamePromise);

        const firstPaste = dirListing.paste();
        const secondPaste = dirListing.paste();
        resolveRename();
        await Promise.all([firstPaste, secondPaste]);

        expect(renameSpy).toHaveBeenCalledTimes(1);
      });

      it('should clear clipboard after successful cut and paste', async () => {
        dirListing.selectNext();
        dirListing.cut();
        expect(dirListing['_clipboard'].length).toBeGreaterThan(0);
        await openNewFolder();

        await dirListing.paste();

        expect(dirListing['_clipboard'].length).toBe(0);
        expect(dirListing['_isCut']).toBe(false);
      });

      it('should remove successfully moved files from clipboard on partial cut failure', async () => {
        dirListing.selectNext();
        dirListing.selectNext(true);
        dirListing.cut();
        const clipboard = [...dirListing['_clipboard']];
        expect(clipboard.length).toBe(2);
        await openNewFolder();

        jest
          .spyOn(dirListing.model.manager, 'rename')
          .mockImplementation(async (oldPath: string) => {
            if (oldPath === clipboard[1]) {
              throw { response: { status: 409 } };
            }
            return {} as any;
          });

        const pastePromise = dirListing.paste();
        await dismissDialog();
        await pastePromise;

        expect(dirListing['_clipboard']).toEqual([clipboard[1]]);
        expect(dirListing['_isCut']).toBe(true);
      });

      it('should not clear newer clipboard if cut or copy occurs while paste is pending', async () => {
        dirListing.selectNext();
        dirListing.cut();
        const firstClipboard = [...dirListing['_clipboard']];
        expect(firstClipboard.length).toBe(1);
        await openNewFolder();

        let resolveRename: () => void = () => void 0;
        const renamePromise = new Promise<any>(resolve => {
          resolveRename = () => resolve({} as any);
        });
        jest
          .spyOn(dirListing.model.manager, 'rename')
          .mockImplementation(() => renamePromise);

        const pastePromise = dirListing.paste();

        await dirListing.model.cd('/');
        dirListing.selectNext();
        dirListing.cut();
        const secondClipboard = [...dirListing['_clipboard']];
        expect(secondClipboard).not.toEqual(firstClipboard);

        resolveRename();
        await pastePromise;

        expect(dirListing['_clipboard']).toEqual(secondClipboard);
        expect(dirListing['_isCut']).toBe(true);
      });

      it('should not move an item pasted into its own folder', async () => {
        const renameSpy = jest.spyOn(dirListing.model.manager, 'rename');
        dirListing.selectNext();
        dirListing.cut();

        await dirListing.paste();

        expect(renameSpy).not.toHaveBeenCalled();
      });
    });

    describe('#_handleMultiSelect', () => {
      it('should only select when to-index is same as from-index', () => {
        // to-index unselected
        dirListing['_focusItem'](1);
        expect(Object.keys(dirListing['selection'])).toHaveLength(0);
        dirListing['_handleMultiSelect'](1);
        expect(Object.keys(dirListing['selection'])).toHaveLength(1);

        // to-index selected
        dirListing['_selectItem'](1, false, true);
        const items = [...dirListing.sortedItems()];
        expect(dirListing['selection']).toHaveProperty([items[1].path], true);
        expect(Object.keys(dirListing['selection'])).toHaveLength(1);
        dirListing['_handleMultiSelect'](1);
        expect(dirListing['selection']).toHaveProperty([items[1].path], true);
        expect(Object.keys(dirListing['selection'])).toHaveLength(1);
      });

      describe('when to-index is selected', () => {
        // - to-index is 0
        // - from-index is 2
        beforeEach(() => {
          dirListing['_selectItem'](0, true);
          // This is outside our index range, but let's select it so we can test
          // that the function only affects the items in [from-index, to-index].
          dirListing['_selectItem'](3, true);
        });

        describe('when from-index and all items in-between are selected', () => {
          beforeEach(() => {
            dirListing['_selectItem'](1, true);
            dirListing['_selectItem'](2, true);
          });

          it('should leave to-index selected and unselect from-index and items in-between', () => {
            // Directory listing is like this:
            // 1. selected
            // 2. selected
            // 3. selected, focused
            // 4. selected
            expect(Object.keys(dirListing['selection'])).toHaveLength(4);
            dirListing['_handleMultiSelect'](0);
            // Now directory should look like:
            // - selected, unselected, unselected, selected
            const items = [...dirListing.sortedItems()];
            expect(Object.keys(dirListing['selection'])).toHaveLength(2);
            expect(dirListing['selection']).toHaveProperty(
              [items[0].path],
              true
            );
            expect(dirListing['selection']).toHaveProperty(
              [items[3].path],
              true
            );
          });
        });

        describe('when all are selected except from-index', () => {
          beforeEach(() => {
            dirListing['_selectItem'](1, true);
            dirListing['_focusItem'](2);
          });

          it('should leave to-index selected and unselect from-index and items in-between', () => {
            // Directory listing is like this:
            // 1. selected
            // 2. selected
            // 3. unselected, focused
            // 4. selected
            expect(Object.keys(dirListing['selection'])).toHaveLength(3);
            dirListing['_handleMultiSelect'](0);
            // Now directory should look like:
            // - selected, unselected, unselected, selected
            const items = [...dirListing.sortedItems()];
            expect(Object.keys(dirListing['selection'])).toHaveLength(2);
            expect(dirListing['selection']).toHaveProperty(
              [items[0].path],
              true
            );
            expect(dirListing['selection']).toHaveProperty(
              [items[3].path],
              true
            );
          });
        });

        describe('when from-index and some items in-between are not selected', () => {
          beforeEach(() => {
            dirListing['_focusItem'](2);
          });

          it('should select all in-between from- and to-index, leaving from-index unselected', () => {
            // Directory listing is like this:
            // 1. selected
            // 2. unselected
            // 3. unselected, focused
            // 4. selected
            expect(Object.keys(dirListing['selection'])).toHaveLength(2);
            dirListing['_handleMultiSelect'](0);
            // Now directory should look like:
            // - selected, selected, unselected, selected
            const items = [...dirListing.sortedItems()];
            expect(items).toHaveLength(4);
            expect(Object.keys(dirListing['selection'])).toHaveLength(3);
            expect(dirListing['selection']).not.toHaveProperty([items[2].path]);
          });
        });

        describe('when from-index is selected but some items in-between are not', () => {
          beforeEach(() => {
            dirListing['_selectItem'](2, true);
          });

          it('should select all in-between from- and to-index', () => {
            // Directory listing is like this:
            // 1. selected
            // 2. unselected
            // 3. selected, focused
            // 4. selected
            expect(Object.keys(dirListing['selection'])).toHaveLength(3);
            dirListing['_handleMultiSelect'](0);
            // Now directory should look like:
            // - selected, selected, selected, selected
            const items = [...dirListing.sortedItems()];
            expect(items).toHaveLength(4);
            expect(Object.keys(dirListing['selection'])).toHaveLength(4);
          });
        });
      });

      describe('when to-index is unselected', () => {
        // - to-index is 2
        // - from-index is 0

        beforeEach(() => {
          // This is outside our index range, but let's select it so we can test
          // that the function only affects the items in [from-index, to-index].
          dirListing['_selectItem'](3, true);
        });

        describe('when from-index and in-between items are selected', () => {
          beforeEach(() => {
            dirListing['_selectItem'](1, true);
            dirListing['_selectItem'](0, true);
          });

          it('should select all between from- and to-index', () => {
            // Directory listing is like this:
            // 1. selected, focused
            // 2. selected
            // 3. unselected [target]
            // 4. selected
            expect(Object.keys(dirListing['selection'])).toHaveLength(3);
            dirListing['_handleMultiSelect'](2);
            // Now directory should look like:
            // - selected, selected, selected, selected
            const items = [...dirListing.sortedItems()];
            expect(items).toHaveLength(4);
            expect(Object.keys(dirListing['selection'])).toHaveLength(4);
          });
        });

        describe('when from-index is unselected but in-between items are selected', () => {
          beforeEach(() => {
            dirListing['_selectItem'](1, true);
            dirListing['_focusItem'](0);
          });

          it('should select all between from- and to-index', () => {
            // Directory listing is like this:
            // 1. unselected, focused
            // 2. selected
            // 3. unselected [target]
            // 4. selected
            expect(Object.keys(dirListing['selection'])).toHaveLength(2);
            dirListing['_handleMultiSelect'](2);
            // Now directory should look like:
            // - unselected, selected, selected, selected
            const items = [...dirListing.sortedItems()];
            expect(items).toHaveLength(4);
            expect(Object.keys(dirListing['selection'])).toHaveLength(3);
            expect(dirListing['selection']).not.toHaveProperty([items[0].path]);
          });
        });
      });
    });

    describe('Enter key', () => {
      it('should not open an item unless it is selected', () => {
        // Meaning, do not open the item that is focussed if it is not also
        // selected.
        dirListing['_selectItem'](0, true);
        dirListing['_selectItem'](1, true);
        dirListing['_focusItem'](2);
        const handleOpenSpy = jest.spyOn(dirListing as any, 'handleOpen');
        const itemNode = dirListing['_items'][2];
        const nameNode = dirListing['_renderer'].getNameNode(itemNode);
        simulate(nameNode, 'keydown', {
          key: 'Enter'
        });
        expect(handleOpenSpy).toHaveBeenCalledTimes(2);
        const sortedItems = [...dirListing.sortedItems()];
        expect(handleOpenSpy).toHaveBeenCalledWith(sortedItems[0]);
        expect(handleOpenSpy).toHaveBeenCalledWith(sortedItems[1]);
        expect(handleOpenSpy).not.toHaveBeenCalledWith(sortedItems[2]);
      });
    });

    describe('ArrowDown key', () => {
      let dirListing: TestDirListing;
      beforeEach(async () => {
        const options = createOptionsForConstructor();

        // Start with some files instead of empty before creating the DirListing.
        // This makes it easier to test checking/unchecking because after the
        // DirListing is created, whenever a file is added, the DirListing selects
        // that file, which causes the file's checkbox to be checked.
        await options.model.manager.newUntitled({ type: 'file' });
        await options.model.manager.newUntitled({ type: 'file' });
        await options.model.manager.newUntitled({ type: 'file' });

        // Create the widget and mount it to the DOM.
        dirListing = new TestDirListing(options);
        Widget.attach(dirListing, document.body);

        // Wait for the widget to update its internal DOM state before running
        // tests.
        await signalToPromise(dirListing.updated);
      });

      it('should select first item when nothing is selected', async () => {
        simulate(
          dirListing.node.querySelector(`.${ITEM_TEXT_CLASS}`)!,
          'keydown',
          {
            key: 'ArrowDown'
          }
        );
        await signalToPromise(dirListing.updated);
        const sortedItems = [...dirListing.sortedItems()];
        const selectedItems = [...dirListing.selectedItems()];
        expect(selectedItems).toHaveLength(1);
        expect(selectedItems[0]).toBe(sortedItems[0]);
      });

      it('should select second item once first item is selected', async () => {
        dirListing['_selectItem'](0, false);
        simulate(
          dirListing.node.querySelector(`.${ITEM_TEXT_CLASS}`)!,
          'keydown',
          {
            key: 'ArrowDown'
          }
        );
        await signalToPromise(dirListing.updated);
        const sortedItems = [...dirListing.sortedItems()];
        const selectedItems = [...dirListing.selectedItems()];
        expect(selectedItems).toHaveLength(1);
        expect(selectedItems[0]).toBe(sortedItems[1]);
      });

      describe('when pressing shift key and next item is selected', () => {
        it('should unselect if current item is selected and previous is unselected', async () => {
          dirListing['_selectItem'](2, true);
          dirListing['_selectItem'](1, true);
          // This should be the state:
          // - unselected
          // - selected, focussed
          // - selected
          await signalToPromise(dirListing.updated);
          simulate(
            dirListing.node.querySelector(`.${ITEM_TEXT_CLASS}`)!,
            'keydown',
            {
              key: 'ArrowDown',
              shiftKey: true
            }
          );
          await signalToPromise(dirListing.updated);
          // Now it should be:
          // - unselected
          // - unselected
          // - selected, focussed
          const sortedItems = [...dirListing.sortedItems()];
          const selectedItems = [...dirListing.selectedItems()];
          expect(selectedItems).toHaveLength(1);
          expect(selectedItems[0]).toBe(sortedItems[2]);
        });

        it('should leave selected otherwise', async () => {
          dirListing['_selectItem'](0, true);
          dirListing['_selectItem'](2, true);
          dirListing['_selectItem'](1, true);
          // This should be the state:
          // - selected
          // - selected, focussed
          // - selected
          await signalToPromise(dirListing.updated);
          simulate(dirListing.node, 'keydown', {
            key: 'ArrowDown',
            shiftKey: true
          });
          await signalToPromise(dirListing.updated);
          // Now it should be:
          // - selected
          // - selected
          // - selected, focussed
          const sortedItems = [...dirListing.sortedItems()];
          const selectedItems = [...dirListing.selectedItems()];
          expect(selectedItems).toHaveLength(3);
          expect(sortedItems).toHaveLength(3);
        });
      });
    });

    describe('checkboxes', () => {
      const ariaSelectAll = 'Select all files and directories';
      const ariaDeselectAll = 'Deselect all files and directories';
      const ariaSelectFile = (filename: string | null) =>
        `Select file "${filename}"`;
      const ariaDeselectFile = (filename: string | null) =>
        `Deselect file "${filename}"`;

      describe('file/item checkbox', () => {
        it('should be checked after item is selected', async () => {
          const itemNode = dirListing.contentNode.children[0] as HTMLElement;
          const checkbox = dirListing.renderer.getCheckboxNode!(
            itemNode
          ) as HTMLInputElement;
          expect(checkbox.checked).toBe(false);
          const nameNode = dirListing.renderer.getNameNode!(
            itemNode
          ) as HTMLElement;
          expect(checkbox.getAttribute('aria-label')).toBe(
            ariaSelectFile(nameNode.textContent)
          );
          dirListing.selectNext();
          await signalToPromise(dirListing.updated);
          expect(checkbox.checked).toBe(true);
          expect(checkbox.getAttribute('aria-label')).toBe(
            ariaDeselectFile(nameNode.textContent)
          );
        });

        it('should be unchecked after item is unselected', async () => {
          const itemNode = dirListing.contentNode.children[0] as HTMLElement;
          const checkbox = dirListing.renderer.getCheckboxNode!(
            itemNode
          ) as HTMLInputElement;
          const nameNode = dirListing.renderer.getNameNode!(
            itemNode
          ) as HTMLElement;
          dirListing.selectNext();
          await signalToPromise(dirListing.updated);
          expect(checkbox.checked).toBe(true);
          expect(checkbox.getAttribute('aria-label')).toBe(
            ariaDeselectFile(nameNode.textContent)
          );
          // Selecting the next item unselects the first.
          dirListing.selectNext();
          await signalToPromise(dirListing.updated);
          expect(checkbox.checked).toBe(false);
          expect(checkbox.getAttribute('aria-label')).toBe(
            ariaSelectFile(nameNode.textContent)
          );
        });

        it('should allow selecting multiple items', async () => {
          const itemNodes = Array.from(
            dirListing.contentNode.children
          ) as HTMLElement[];
          // JSDOM doesn't render anything, which means that all the elements have
          // zero dimensions, so this is needed in order for the DirListing
          // mousedown handler to believe that the mousedown event is relevant.
          itemNodes[0].getBoundingClientRect = (): any => ({
            left: 0,
            right: 10,
            top: 0,
            bottom: 10
          });
          itemNodes[1].getBoundingClientRect = (): any => ({
            left: 0,
            right: 10,
            top: 10,
            bottom: 20
          });
          const checkboxes = itemNodes.map(node =>
            dirListing.renderer.getCheckboxNode!(node)
          ) as HTMLInputElement[];
          const items = Array.from(dirListing.sortedItems());
          expect(dirListing.isSelected(items[0].name)).toBe(false);
          expect(dirListing.isSelected(items[1].name)).toBe(false);
          simulate(checkboxes[0], 'mousedown', {
            clientX: 1,
            clientY: 1
          });
          simulate(checkboxes[1], 'mousedown', {
            clientX: 1,
            clientY: 11
          });
          await signalToPromise(dirListing.updated);
          expect(dirListing.isSelected(items[0].name)).toBe(true);
          expect(dirListing.isSelected(items[1].name)).toBe(true);
        });

        it('should reflect multiple items selected', async () => {
          const itemNodes = Array.from(
            dirListing.contentNode.children
          ) as HTMLElement[];
          const checkboxes = itemNodes.map(node =>
            dirListing.renderer.getCheckboxNode!(node)
          ) as HTMLInputElement[];
          const nameNodes = itemNodes.map(node =>
            dirListing.renderer.getNameNode!(node)
          ) as HTMLElement[];
          expect(checkboxes[0].checked).toBe(false);
          expect(checkboxes[1].checked).toBe(false);
          expect(checkboxes[0].getAttribute('aria-label')).toBe(
            ariaSelectFile(nameNodes[0].textContent)
          );
          expect(checkboxes[1].getAttribute('aria-label')).toBe(
            ariaSelectFile(nameNodes[1].textContent)
          );
          dirListing.selectNext();
          dirListing.selectNext(true); // true = keep existing selection
          await signalToPromise(dirListing.updated);
          expect(checkboxes[0].checked).toBe(true);
          expect(checkboxes[1].checked).toBe(true);
          expect(checkboxes[0].getAttribute('aria-label')).toBe(
            ariaDeselectFile(nameNodes[0].textContent)
          );
          expect(checkboxes[1].getAttribute('aria-label')).toBe(
            ariaDeselectFile(nameNodes[1].textContent)
          );
        });

        // A double click on the item should open the item; however, a double
        // click on the checkbox should only check/uncheck the box.
        it('should not open item on double click', () => {
          const itemNode = dirListing.contentNode.children[0] as HTMLElement;
          const checkbox = dirListing.renderer.getCheckboxNode!(
            itemNode
          ) as HTMLInputElement;
          const wasOpened = jest.fn();
          dirListing.onItemOpened.connect(wasOpened);
          simulate(checkbox, 'dblclick');
          expect(wasOpened).not.toHaveBeenCalled();
          dirListing.onItemOpened.disconnect(wasOpened);
        });

        it('should not become unchecked due to right-click on selected item', async () => {
          const itemNode = dirListing.contentNode.children[0] as HTMLElement;
          itemNode.getBoundingClientRect = (): any => ({
            left: 0,
            right: 10,
            top: 0,
            bottom: 10
          });
          const checkbox = dirListing.renderer.getCheckboxNode!(
            itemNode
          ) as HTMLInputElement;
          const item = dirListing.sortedItems().next();
          const waitForUpdate = signalToPromise(dirListing.updated);
          await dirListing.selectItemByName(item.value.name);
          await waitForUpdate;
          expect(checkbox.checked).toBe(true);
          expect(dirListing.isSelected(item.value.name)).toBe(true);
          const waitForUpdate2 = signalToPromise(dirListing.updated);
          simulate(checkbox, 'mousedown', {
            clientX: 1,
            clientY: 1,
            button: 2
          });
          await waitForUpdate2;
          // Item is still selected and checkbox is still checked after
          // right-click.
          expect(dirListing.isSelected(item.value.name)).toBe(true);
          expect(checkbox.checked).toBe(true);
        });

        // This essentially tests that preventDefault has been called on the click
        // handler (which also handles keyboard and touch "clicks" in addition to
        // mouse clicks). In other words, only the DirListing should check/uncheck
        // the checkbox, not the browser's built-in default handler for the click.
        it('should not get checked by the default action of a click', () => {
          const itemNode = dirListing.contentNode.children[0] as HTMLElement;
          const checkbox = dirListing.renderer.getCheckboxNode!(
            itemNode
          ) as HTMLInputElement;
          expect(checkbox.checked).toBe(false);
          simulate(checkbox, 'click', { bubbles: false });
          expect(checkbox.checked).toBe(false);
        });
      });

      describe('check-all checkbox', () => {
        it('should be unchecked when the current directory is empty', async () => {
          const { path } = await dirListing.model.manager.newUntitled({
            type: 'directory'
          });
          await dirListing.model.cd(path);
          await signalToPromise(dirListing.updated);
          const headerCheckbox = dirListing.renderer.getCheckboxNode!(
            dirListing.headerNode
          ) as HTMLInputElement;
          expect(headerCheckbox.checked).toBe(false);
          expect(headerCheckbox!.indeterminate).toBe(false);
        });

        describe('when previously unchecked', () => {
          const expectInitialConditions = () => {
            const headerCheckbox = dirListing.renderer.getCheckboxNode!(
              dirListing.headerNode
            ) as HTMLInputElement;
            expect(headerCheckbox.checked).toBe(false);
            expect(headerCheckbox!.indeterminate).toBe(false);
            expect(Array.from(dirListing.selectedItems())).toHaveLength(0);
            expect(headerCheckbox.getAttribute('aria-label')).toBe(
              ariaSelectAll
            );
          };
          it('should check all', async () => {
            expectInitialConditions();
            const headerCheckbox = dirListing.renderer.getCheckboxNode!(
              dirListing.headerNode
            ) as HTMLInputElement;
            simulate(headerCheckbox, 'click');
            await signalToPromise(dirListing.updated);
            expect(headerCheckbox.checked).toBe(true);
            expect(headerCheckbox.indeterminate).toBe(false);
            expect(Array.from(dirListing.selectedItems())).toHaveLength(4);
            expect(headerCheckbox.getAttribute('aria-label')).toBe(
              ariaDeselectAll
            );
          });
        });

        describe('when previously indeterminate', () => {
          beforeEach(async () => {
            dirListing.selectNext();
            await signalToPromise(dirListing.updated);
          });

          const expectInitialConditions = () => {
            const headerCheckbox = dirListing.renderer.getCheckboxNode!(
              dirListing.headerNode
            ) as HTMLInputElement;
            expect(headerCheckbox.indeterminate).toBe(true);
            expect(headerCheckbox.checked).toBe(false);
            expect(Array.from(dirListing.selectedItems())).toHaveLength(1);
            expect(headerCheckbox.getAttribute('aria-label')).toBe(
              ariaDeselectAll
            );
          };
          it('should uncheck all', async () => {
            expectInitialConditions();
            const headerCheckbox = dirListing.renderer.getCheckboxNode!(
              dirListing.headerNode
            ) as HTMLInputElement;
            simulate(headerCheckbox, 'click');
            await signalToPromise(dirListing.updated);
            expect(headerCheckbox.checked).toBe(false);
            expect(headerCheckbox.indeterminate).toBe(false);
            expect(Array.from(dirListing.selectedItems())).toHaveLength(0);
            expect(headerCheckbox.getAttribute('aria-label')).toBe(
              ariaSelectAll
            );
          });
        });

        describe('when previously checked', () => {
          beforeEach(async () => {
            // Select/check all items
            dirListing.selectNext(true);
            dirListing.selectNext(true);
            dirListing.selectNext(true);
            dirListing.selectNext(true);
            await signalToPromise(dirListing.updated);
          });
          const expectInitialConditions = () => {
            const headerCheckbox = dirListing.renderer.getCheckboxNode!(
              dirListing.headerNode
            ) as HTMLInputElement;
            expect(headerCheckbox.checked).toBe(true);
            expect(headerCheckbox.indeterminate).toBe(false);
            expect(Array.from(dirListing.selectedItems())).toHaveLength(4);
          };
          it('should uncheck all', async () => {
            expectInitialConditions();
            const headerCheckbox = dirListing.renderer.getCheckboxNode!(
              dirListing.headerNode
            ) as HTMLInputElement;
            simulate(headerCheckbox, 'click');
            await signalToPromise(dirListing.updated);
            expect(headerCheckbox.checked).toBe(false);
            expect(headerCheckbox.indeterminate).toBe(false);
            expect(Array.from(dirListing.selectedItems())).toHaveLength(0);
          });
        });
      });
    });

    describe('last modified column', () => {
      const ITEM_MODIFIED_CLASS = 'jp-DirListing-itemModified';

      it('should pick the modified date style from the listing width', () => {
        // jsdom does not load the stylesheet, and without this variable the
        // listing does not fit its columns to its width.
        dirListing.node.style.setProperty(
          '--jp-dirlisting-padding-width',
          '12px'
        );
        // The contents manager mock stamps `last_modified` with the current
        // time, which reads "now" in every style.
        const lastModified = new Date(2020, 0, 1).toISOString();
        Object.assign([...dirListing.sortedItems()][0], {
          last_modified: lastModified
        });
        const modifiedCell = dirListing.contentNode.children[0].querySelector(
          `.${ITEM_MODIFIED_CLASS}`
        )!;

        const rendered: (string | null)[] = [];
        // The modified column is then about 70, 110, 145 and 90 px wide.
        for (const width of [200, 360, 500, 200]) {
          dirListing.onResize(new Widget.ResizeMessage(width, -1));
          rendered.push(modifiedCell.textContent);
        }

        expect(rendered).toEqual([
          Time.formatHuman(lastModified, 'narrow'),
          Time.formatHuman(lastModified, 'short'),
          Time.formatHuman(lastModified, 'long'),
          Time.formatHuman(lastModified, 'narrow')
        ]);
      });
    });

    describe('date created column', () => {
      const ITEM_CREATED_CLASS = 'jp-DirListing-itemCreated';
      const CREATED_ID_CLASS = 'jp-id-created';

      beforeEach(async () => {
        // Assign each file a distinct `created` timestamp so sort tests have
        // deterministic, unambiguous data to work with.
        const items = [...dirListing.sortedItems()].filter(
          i => i.type !== 'directory'
        );
        const contents = dirListing.model.manager.services.contents;
        for (let i = 0; i < items.length; i++) {
          const created = new Date(2020 + i, 0, 1).toISOString();
          await contents.save(items[i].path, { created } as any);
        }
        await signalToPromise(dirListing.updated);
      });

      it('should be hidden by default', () => {
        const headerNode = dirListing.headerNode;
        const createdHeader = headerNode.querySelector(`.${CREATED_ID_CLASS}`);
        expect(createdHeader).toBeNull();
      });

      it('should show column when visibility is toggled on', async () => {
        dirListing.setColumnVisibility('date_created', true);
        // Trigger update to render the column cells
        dirListing.update();
        await signalToPromise(dirListing.updated);

        const headerNode = dirListing.headerNode;
        const createdHeader = headerNode.querySelector(`.${CREATED_ID_CLASS}`);
        expect(createdHeader).not.toBeNull();

        // Check that items have the created cell
        const itemNode = dirListing.contentNode.children[0] as HTMLElement;
        const createdCell = itemNode.querySelector(`.${ITEM_CREATED_CLASS}`);
        expect(createdCell).not.toBeNull();
      });

      it('should hide column when visibility is toggled off', async () => {
        // First show the column
        dirListing.setColumnVisibility('date_created', true);
        dirListing.update();
        await signalToPromise(dirListing.updated);

        // Verify it's visible
        let headerNode = dirListing.headerNode;
        let createdHeader = headerNode.querySelector(`.${CREATED_ID_CLASS}`);
        expect(createdHeader).not.toBeNull();

        // Now hide it
        dirListing.setColumnVisibility('date_created', false);
        dirListing.update();
        await signalToPromise(dirListing.updated);

        // Verify it's hidden
        headerNode = dirListing.headerNode;
        createdHeader = headerNode.querySelector(`.${CREATED_ID_CLASS}`);
        expect(createdHeader).toBeNull();
      });

      it('should display created date in item cells', async () => {
        dirListing.setColumnVisibility('date_created', true);
        dirListing.update();
        await signalToPromise(dirListing.updated);

        const itemNode = dirListing.contentNode.children[0] as HTMLElement;
        const createdCell = itemNode.querySelector(
          `.${ITEM_CREATED_CLASS}`
        ) as HTMLElement;
        expect(createdCell).not.toBeNull();
        // The cell should have text content (formatted date) and a title (full date)
        expect(createdCell.textContent).not.toBe('');
        expect(createdCell.title).not.toBe('');
      });

      it('should sort by date created ascending', async () => {
        dirListing.sort({
          direction: 'ascending',
          key: 'date_created'
        });
        await signalToPromise(dirListing.updated);

        const itemsAsc = [...dirListing.sortedItems()];
        expect(itemsAsc.length).toBeGreaterThan(0);

        // NOTE: JupyterLab's direction semantics are inverted from typical conventions:
        // 'ascending' displays larger/newer values first (see GitHub issue #16779).
        // Verify items are sorted with larger dates first
        for (let i = 1; i < itemsAsc.length; i++) {
          const prevCreated = Date.parse(itemsAsc[i - 1].created ?? '');
          const currCreated = Date.parse(itemsAsc[i].created ?? '');
          expect(prevCreated).toBeGreaterThanOrEqual(currCreated);
        }
      });

      it('should sort by date created descending', async () => {
        dirListing.sort({
          direction: 'descending',
          key: 'date_created'
        });
        await signalToPromise(dirListing.updated);

        const itemsDesc = [...dirListing.sortedItems()];
        expect(itemsDesc.length).toBeGreaterThan(0);

        // NOTE: JupyterLab's direction semantics are inverted from typical conventions:
        // 'descending' displays smaller/older values first (see GitHub issue #16779).
        // Verify items are sorted with smaller dates first
        for (let i = 1; i < itemsDesc.length; i++) {
          const prevCreated = Date.parse(itemsDesc[i - 1].created ?? '');
          const currCreated = Date.parse(itemsDesc[i].created ?? '');
          expect(prevCreated).toBeLessThanOrEqual(currCreated);
        }
      });

      it('should produce opposite order for ascending vs descending', async () => {
        dirListing.sort({
          direction: 'ascending',
          key: 'date_created'
        });
        await signalToPromise(dirListing.updated);
        const itemsAsc = [...dirListing.sortedItems()];

        dirListing.sort({
          direction: 'descending',
          key: 'date_created'
        });
        await signalToPromise(dirListing.updated);
        const itemsDesc = [...dirListing.sortedItems()];

        // Directories are always pinned first; compare only non-directory items.
        const dirCount = itemsAsc.filter(i => i.type === 'directory').length;
        const ascNonDirNames = itemsAsc.slice(dirCount).map(i => i.name);
        const descNonDirNames = itemsDesc.slice(dirCount).map(i => i.name);

        // The beforeEach guarantees distinct created dates, so ascending and
        // descending must produce strictly reversed orderings.
        expect(ascNonDirNames.length).toBeGreaterThan(1);
        expect(ascNonDirNames).toEqual([...descNonDirNames].reverse());
      });

      it('should produce stable sort order when sorted multiple times', async () => {
        // This test verifies that sorting is stable and doesn't produce NaN
        // comparisons which would cause inconsistent ordering
        dirListing.sort({
          direction: 'ascending',
          key: 'date_created'
        });
        await signalToPromise(dirListing.updated);
        const firstSort = [...dirListing.sortedItems()].map(i => i.name);

        // Sort again with the same parameters
        dirListing.sort({
          direction: 'ascending',
          key: 'date_created'
        });
        await signalToPromise(dirListing.updated);
        const secondSort = [...dirListing.sortedItems()].map(i => i.name);

        // The order should be identical - if NaN comparisons occurred,
        // the sort would be unstable and produce different results
        expect(firstSort).toEqual(secondSort);
      });

      it('should produce stable sort order for last_modified when sorted multiple times', async () => {
        // Verify last_modified sorting is also stable (no NaN issues)
        dirListing.sort({
          direction: 'ascending',
          key: 'last_modified'
        });
        await signalToPromise(dirListing.updated);
        const firstSort = [...dirListing.sortedItems()].map(i => i.name);

        dirListing.sort({
          direction: 'ascending',
          key: 'last_modified'
        });
        await signalToPromise(dirListing.updated);
        const secondSort = [...dirListing.sortedItems()].map(i => i.name);

        expect(firstSort).toEqual(secondSort);
      });
    });

    describe('should sort correctly', () => {
      beforeEach(async () => {
        const options = createOptionsForConstructor();

        const files: {
          name: string;
          type: 'file' | 'directory' | 'notebook';
        }[] = [
          { name: '1.txt', type: 'file' },
          { name: '2', type: 'directory' },
          { name: '3.ipynb', type: 'notebook' },
          { name: '4.txt', type: 'file' },
          { name: '5', type: 'directory' },
          { name: '6.ipynb', type: 'notebook' }
        ];

        // Create files that can be sorted alphabetically
        for (const file of files) {
          const model = await options.model.manager.newUntitled({
            type: file.type
          });
          await options.model.manager.rename(model.path, file.name);
        }

        // Create the widget and mount it to the DOM.
        dirListing = new TestDirListing(options);
        Widget.attach(dirListing, document.body);

        // Wait for the widget to update its internal DOM state before running
        // tests.
        await signalToPromise(dirListing.updated);
      });

      describe('with sortNotebooksFirst set to false', () => {
        it('should sort alphabetically ascending correctly', async () => {
          dirListing.sort({
            direction: 'ascending',
            key: 'name'
          });
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            '2',
            '5',
            '1.txt',
            '3.ipynb',
            '4.txt',
            '6.ipynb'
          ]);
        });
        it('should sort alphabetically descending correctly', async () => {
          dirListing.sort({
            direction: 'descending',
            key: 'name'
          });
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            '5',
            '2',
            '6.ipynb',
            '4.txt',
            '3.ipynb',
            '1.txt'
          ]);
        });
      });

      describe('with sortNotebooksFirst set to true', () => {
        it('should sort alphabetically ascending correctly', async () => {
          dirListing.sort({
            direction: 'ascending',
            key: 'name'
          });
          await signalToPromise(dirListing.updated);
          dirListing.setNotebooksFirstSorting(true);
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            '2',
            '5',
            '3.ipynb',
            '6.ipynb',
            '1.txt',
            '4.txt'
          ]);
        });
        it('should sort alphabetically descending correctly', async () => {
          dirListing.setNotebooksFirstSorting(true);
          await signalToPromise(dirListing.updated);
          dirListing.sort({
            direction: 'descending',
            key: 'name'
          });
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            '5',
            '2',
            '6.ipynb',
            '3.ipynb',
            '4.txt',
            '1.txt'
          ]);
        });
      });

      describe('with sortNotebooksFirst toggled on/off', () => {
        it('should sort correctly when switching between options', async () => {
          dirListing.sort({
            direction: 'descending',
            key: 'last_modified'
          });
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            '2',
            '5',
            '1.txt',
            '3.ipynb',
            '4.txt',
            '6.ipynb'
          ]);

          dirListing.setNotebooksFirstSorting(true);
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            '2',
            '5',
            '3.ipynb',
            '6.ipynb',
            '1.txt',
            '4.txt'
          ]);

          dirListing.setNotebooksFirstSorting(false);
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            '2',
            '5',
            '1.txt',
            '3.ipynb',
            '4.txt',
            '6.ipynb'
          ]);
        });
      });

      describe('with sortFileNamesNaturally', () => {
        beforeEach(async () => {
          const options = createOptionsForConstructor();
          const naturalTestFiles = ['file10.txt', 'file2.txt', 'file1.txt'];
          for (const name of naturalTestFiles) {
            const model = await options.model.manager.newUntitled({
              type: 'file'
            });
            await options.model.manager.rename(model.path, name);
          }
          dirListing = new TestDirListing(options);
          Widget.attach(dirListing, document.body);
          await signalToPromise(dirListing.updated);
        });

        it('should sort naturally when enabled by default', async () => {
          dirListing.sort({
            direction: 'ascending',
            key: 'name'
          });
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            'file1.txt',
            'file2.txt',
            'file10.txt'
          ]);
        });

        it('should sort lexicographically when disabled', async () => {
          dirListing.setSortFileNamesNaturally(false);
          await signalToPromise(dirListing.updated);
          dirListing.sort({
            direction: 'ascending',
            key: 'name'
          });
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            'file1.txt',
            'file10.txt',
            'file2.txt'
          ]);
        });

        it('should re-sort when toggling sortFileNamesNaturally', async () => {
          dirListing.sort({
            direction: 'ascending',
            key: 'name'
          });
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            'file1.txt',
            'file2.txt',
            'file10.txt'
          ]);

          dirListing.setSortFileNamesNaturally(false);
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            'file1.txt',
            'file10.txt',
            'file2.txt'
          ]);

          dirListing.setSortFileNamesNaturally(true);
          await signalToPromise(dirListing.updated);
          expect(getItemTitles(dirListing)).toEqual([
            'file1.txt',
            'file2.txt',
            'file10.txt'
          ]);
        });
      });
    });

    describe('singleClickNavigation', () => {
      let directoryNode: HTMLElement;
      let fileNode: HTMLElement;

      beforeEach(async () => {
        await dirListing.model.manager.newUntitled({
          type: 'directory'
        });
        await dirListing.model.cd('.');
        await signalToPromise(dirListing.updated);

        directoryNode = dirListing.contentNode.children[0] as HTMLElement;
        fileNode = dirListing.contentNode.children[1] as HTMLElement;
      });

      it('should open a file on single click', async () => {
        dirListing.setAllowSingleClickNavigation(true);

        const fileOpened = jest.fn();
        dirListing.onItemOpened.connect(fileOpened);

        simulate(fileNode!, 'click');

        expect(fileOpened).toHaveBeenCalledTimes(1);
        const openedFile = fileOpened.mock.calls[0][1];
        expect(openedFile.type).toBe('file');

        dirListing.onItemOpened.disconnect(fileOpened);
      });

      it('should navigate to directory on single click', async () => {
        dirListing.setAllowSingleClickNavigation(true);

        const directoryOpened = jest.fn();
        dirListing.onItemOpened.connect(directoryOpened);

        simulate(directoryNode, 'click');
        await signalToPromise(dirListing.updated);
        expect(directoryOpened).toHaveBeenCalled();
        expect(getItemTitles(dirListing)).toHaveLength(0);
      });

      it('should not open file or navigate to directory when single click navigation is disabled', async () => {
        dirListing.setAllowSingleClickNavigation(false);

        const fileOpened = jest.fn();
        dirListing.onItemOpened.connect(fileOpened);

        simulate(fileNode!, 'click');
        expect(fileOpened).not.toHaveBeenCalled();

        const directoryOpened = jest.fn();
        dirListing.onItemOpened.connect(directoryOpened);

        simulate(directoryNode!, 'click');
        expect(directoryOpened).not.toHaveBeenCalled();
        expect(getItemTitles(dirListing)).toHaveLength(5);

        dirListing.onItemOpened.disconnect(fileOpened);
      });

      it('should still open directory on double click when single click navigation is disabled', async () => {
        dirListing.setAllowSingleClickNavigation(false);

        const fileOpened = jest.fn();
        dirListing.onItemOpened.connect(fileOpened);

        simulate(fileNode!, 'dblclick');
        expect(fileOpened).toHaveBeenCalledTimes(1);
        const openedFile = fileOpened.mock.calls[0][1];
        expect(openedFile.type).toBe('file');

        const directoryOpened = jest.fn();
        dirListing.onItemOpened.connect(directoryOpened);

        simulate(directoryNode!, 'dblclick');
        await signalToPromise(dirListing.updated);
        expect(directoryOpened).toHaveBeenCalled();
        expect(getItemTitles(dirListing)).toHaveLength(0);

        dirListing.onItemOpened.disconnect(fileOpened);
      });

      it('should check boxes when clicking with single click navigation enabled', async () => {
        dirListing.setAllowSingleClickNavigation(true);

        const fileOpened = jest.fn();
        dirListing.onItemOpened.connect(fileOpened);

        const checkbox = dirListing.renderer.getCheckboxNode!(
          directoryNode
        ) as HTMLInputElement;
        simulate(checkbox, 'click');

        expect(fileOpened).not.toHaveBeenCalled();
        expect(checkbox.checked).toBe(true);

        dirListing.onItemOpened.disconnect(fileOpened);
      });
    });
  });
});
