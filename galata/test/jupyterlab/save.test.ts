// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { Contents } from '@jupyterlab/services';
import { expect, test } from '@jupyterlab/galata';

const DEFAULT_NAME = 'untitled';
const EXTENSION = {
  Text: '.txt',
  Notebook: '.ipynb',
  Markdown: '.md'
};

for (const type of ['Text', 'Notebook', 'Markdown']) {
  test(`Prompt to rename new ${type} file`, async ({ page }) => {
    await page.menu.clickMenuItem(
      type === 'Notebook' ? `File>New>${type}` : `File>New>${type} File`
    );

    await page
      .locator(`[role="main"] >> text=${DEFAULT_NAME}${EXTENSION[type]}`)
      .waitFor();

    if (type === 'Notebook') {
      // Select the kernel
      await page.click('.jp-Dialog >> button >> text=Select');
    }

    // Save is enabled once the document has loaded, and an open menu does
    // not update its items.
    await page.waitForFunction(() =>
      window.jupyterapp.commands.isEnabled('docmanager:save')
    );
    await page.menu.clickMenuItem(
      type === 'Markdown' ? `File>Save ${type} File` : `File>Save ${type}`
    );

    await page.locator('.jp-Dialog >> text=Rename file').waitFor();

    await expect(
      page.locator('.jp-Dialog >> input[placeholder="File name"]')
    ).toHaveValue(
      type === 'Notebook'
        ? `U${DEFAULT_NAME.slice(1)}${EXTENSION[type]}`
        : `${DEFAULT_NAME}${EXTENSION[type]}`
    );

    await page.click('.jp-Dialog >> button >> text=Cancel');
  });
}

for (const type of ['Text', 'Notebook', 'Markdown']) {
  test(`Should not prompt to rename new renamed ${type} file`, async ({
    page
  }) => {
    await page.menu.clickMenuItem(
      type === 'Notebook' ? `File>New>${type}` : `File>New>${type} File`
    );

    await page
      .locator(`[role="main"] >> text=${DEFAULT_NAME}${EXTENSION[type]}`)
      .waitFor();

    if (type === 'Notebook') {
      // Select the kernel
      await page.click('.jp-Dialog >> button >> text=Select');
    }

    await page.menu.clickMenuItem(
      type === 'Markdown' ? `File>Rename ${type} File…` : `File>Rename ${type}…`
    );

    await page.fill('.jp-Dialog >> input', `dummy${EXTENSION[type]}`);

    await page.click('.jp-Dialog >> button >> text=Rename');

    // The file stays untitled until the server confirms the rename.
    await page
      .locator(`[role="main"] >> text=dummy${EXTENSION[type]}`)
      .waitFor();

    await page.menu.clickMenuItem(
      type === 'Markdown' ? `File>Save ${type} File` : `File>Save ${type}`
    );

    await expect(page.locator('.jp-Dialog')).toHaveCount(0);
  });
}

test('Prompt to rename new file on custom drive omits drive prefix', async ({
  page
}) => {
  await page.evaluate(async () => {
    const driveName = 'CustomDrive';
    const now = new Date().toISOString();
    const files = new Map<string, Contents.IModel>([
      [
        'untitled.txt',
        {
          name: 'untitled.txt',
          path: 'untitled.txt',
          type: 'file',
          writable: true,
          created: now,
          last_modified: now,
          mimetype: 'text/plain',
          content: '',
          format: 'text'
        }
      ]
    ]);
    const fileChangedHandlers = new Set<{
      slot: (sender: Contents.IDrive, args: Contents.IChangedArgs) => void;
      thisArg?: unknown;
    }>();
    const emitFileChanged = (args: Contents.IChangedArgs) => {
      for (const { slot, thisArg } of fileChangedHandlers) {
        slot.call(thisArg, drive as unknown as Contents.IDrive, args);
      }
    };
    const drive = {
      name: driveName,
      isDisposed: false,
      dispose: () => undefined,
      serverSettings: window.jupyterapp.serviceManager.serverSettings,
      fileChanged: {
        connect: (
          slot: (sender: Contents.IDrive, args: Contents.IChangedArgs) => void,
          thisArg?: unknown
        ) => {
          fileChangedHandlers.add({ slot, thisArg });
          return true;
        },
        disconnect: (
          slot: (sender: Contents.IDrive, args: Contents.IChangedArgs) => void,
          thisArg?: unknown
        ) => {
          for (const entry of fileChangedHandlers) {
            if (entry.slot === slot && entry.thisArg === thisArg) {
              fileChangedHandlers.delete(entry);
              return true;
            }
          }
          return false;
        }
      },
      get: async (localPath: string) => {
        const model = files.get(localPath);
        if (!model) {
          throw new Error(`Not found: ${localPath}`);
        }
        return { ...model };
      },
      getDownloadUrl: async (localPath: string) => localPath,
      newUntitled: async () => ({ ...files.get('untitled.txt')! }),
      delete: async (localPath: string) => {
        files.delete(localPath);
      },
      rename: async (oldLocalPath: string, newLocalPath: string) => {
        const oldModel = files.get(oldLocalPath);
        if (!oldModel) {
          throw new Error(`Not found: ${oldLocalPath}`);
        }
        const updated: Contents.IModel = {
          ...oldModel,
          name: newLocalPath,
          path: newLocalPath,
          last_modified: new Date().toISOString()
        };
        files.delete(oldLocalPath);
        files.set(newLocalPath, updated);
        emitFileChanged({
          type: 'rename',
          oldValue: oldModel,
          newValue: updated
        });
        return { ...updated };
      },
      save: async (localPath: string, options?: Partial<Contents.IModel>) => {
        const existing = files.get(localPath) ?? files.get('untitled.txt')!;
        const updated: Contents.IModel = {
          ...existing,
          ...options,
          name: localPath,
          path: localPath,
          last_modified: new Date().toISOString()
        };
        files.set(localPath, updated);
        emitFileChanged({
          type: 'save',
          oldValue: null,
          newValue: updated
        });
        return { ...updated };
      },
      copy: async () => ({ ...files.get('untitled.txt')! }),
      createCheckpoint: async () => ({
        id: 'cp-1',
        last_modified: new Date().toISOString()
      }),
      listCheckpoints: async () => [],
      restoreCheckpoint: async () => undefined,
      deleteCheckpoint: async () => undefined
    } as unknown as Contents.IDrive;

    window.jupyterapp.serviceManager.contents.addDrive(drive);
    await window.jupyterapp.commands.execute('fileeditor:create-new', {
      cwd: `${driveName}:`
    });
  });

  await page.locator('[role="main"] >> text=untitled.txt').waitFor();
  await page.waitForFunction(() =>
    window.jupyterapp.commands.isEnabled('docmanager:save')
  );
  await page.evaluate(() => {
    void window.jupyterapp.commands.execute('docmanager:save');
  });

  await page.locator('.jp-Dialog >> text=Rename file').waitFor();

  const input = page.locator('.jp-Dialog >> input[placeholder="File name"]');
  await expect(input).toHaveValue('untitled.txt');

  await input.fill('renamed.txt');
  await page.click('.jp-Dialog >> button >> text=Rename and Save');

  await expect(page.locator('.jp-Dialog')).toHaveCount(0);
  await page.locator('[role="main"] >> text=renamed.txt').waitFor();
});
