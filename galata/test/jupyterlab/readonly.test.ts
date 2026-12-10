/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, galata, test } from '@jupyterlab/galata';
import * as path from 'path';

const writableNotebook = 'notebook-writable.ipynb';
const readonlyNotebook = 'notebook-readonly.ipynb';
const viewOnlySetting = 'Open read-only notebooks in view-only mode';

const ALWAYS_VISIBLE_ITEMS = ['copy'];
const WRITABLE_ONLY_ITEMS = [
  'save',
  'insert',
  'cut',
  'paste',
  'run',
  'clear-all',
  'run-cell'
];

async function assertReadonlyToolbar(
  page: IJupyterLabPageFixture
): Promise<void> {
  const panel = await page.activity.getPanelLocator(readonlyNotebook);
  const toolbar = panel!.locator('.jp-NotebookPanel-toolbar');

  for (const name of ALWAYS_VISIBLE_ITEMS) {
    await expect(
      toolbar.locator(`[data-jp-item-name="${name}"]`)
    ).toBeVisible();
  }
  for (const name of WRITABLE_ONLY_ITEMS) {
    await expect(
      toolbar.locator(`[data-jp-item-name="${name}"]`)
    ).not.toBeVisible();
  }
}

async function assertWritableToolbar(
  page: IJupyterLabPageFixture
): Promise<void> {
  const panel = await page.activity.getPanelLocator(writableNotebook);
  const toolbar = panel!.locator('.jp-NotebookPanel-toolbar');

  for (const name of [...ALWAYS_VISIBLE_ITEMS, ...WRITABLE_ONLY_ITEMS]) {
    await expect(
      toolbar.locator(`[data-jp-item-name="${name}"]`)
    ).toBeVisible();
  }
}

/**
 * Set a checkbox in the Settings Editor and wait until the setting is saved.
 */
async function setSetting(
  page: IJupyterLabPageFixture,
  title: string,
  checked: boolean
): Promise<void> {
  await page.evaluate(async query => {
    await window.jupyterapp.commands.execute('settingeditor:open', { query });
  }, title);
  await page.getByRole('checkbox', { name: title }).setChecked(checked);
  // The tab shows unsaved changes until the setting is saved.
  const tab = page.activity.getTabLocator('Settings');
  await expect(tab).toHaveClass(/jp-mod-dirty/);
  await expect(tab).not.toHaveClass(/jp-mod-dirty/);
}

test.describe('test readonly status', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/notebook-extension:tracker': {
        openReadOnlyInViewOnlyMode: true
      }
    }
  });

  test('test readonly status', async ({ page }) => {
    await page.notebook.createNew('notebook.ipynb');
    await galata.Mock.makeNotebookReadonly(page);

    // have to open and close notebook for notification to show up
    await page.notebook.close();

    // We open the notebook without the kernel to avoid "Select Kernel",
    // which adds a semi-transparent layer above the notification.
    await page.notebook.open('notebook.ipynb', { noKernel: true });

    // The read-only indicator should show in the toolbar when a read-only
    // document is opened.
    const readOnlyIndicator = page
      .getByRole('main')
      .locator('[data-jp-item-name="read-only-indicator"]');
    await expect(readOnlyIndicator).toBeVisible();
    await expect(readOnlyIndicator).toContainText('read-only');

    const insertButton = await page.notebook.getToolbarItemLocator('insert');
    if (insertButton) {
      await expect(insertButton).not.toBeVisible();
    }

    // Typing into the cell editor should have no effect.
    const originalSource = await page.notebook.getCellTextInput(0);
    const cellInput = await page.notebook.getCellInputLocator(0);
    await cellInput!.click();
    await page.keyboard.type('this should not be inserted');
    expect(await page.notebook.getCellTextInput(0)).toEqual(originalSource);

    await page.keyboard.press('Control+s');

    const imageName = 'readonly.png';
    const toast = page.locator('.Toastify__toast');
    const toastAnimation = page.locator('.Toastify--animate');
    await toast.waitFor({ state: 'attached' });
    await toastAnimation.waitFor({ state: 'attached' });
    await toastAnimation.waitFor({ state: 'detached' });

    expect(await toast.screenshot()).toMatchSnapshot(imageName);
  });
});

test.describe('Notebook toolbar visibility with read-only and writable notebooks', () => {
  test.use({
    // Wide enough for both notebook toolbars to show all items without the overflow menu
    viewport: { width: 1920, height: 1080 },
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/notebook-extension:tracker': {
        openReadOnlyInViewOnlyMode: true
      },
      '@jupyterlab/notebook-extension:panel': {
        toolbar: [
          {
            name: 'clear-all',
            command: 'editmenu:clear-all',
            icon: 'ui-components:clear',
            rank: 34
          },
          {
            name: 'run-cell',
            command: 'notebook:run-cell',
            icon: 'ui-components:run',
            rank: 35
          }
        ]
      }
    }
  });

  test('Toolbar buttons reflect notebook state regardless of focused panel', async ({
    page,
    tmpPath
  }) => {
    for (const name of [writableNotebook, readonlyNotebook]) {
      await page.contents.uploadFile(
        path.resolve(__dirname, './notebooks/simple_notebook.ipynb'),
        `${tmpPath}/${name}`
      );
    }

    // Open the writable notebook, then the read-only one without a kernel.
    await page.notebook.openByPath(`${tmpPath}/${writableNotebook}`);
    await page.notebook.activate(writableNotebook);
    await galata.Mock.makeNotebookReadonly(page);
    await page.notebook.open(readonlyNotebook, { noKernel: true });

    // Split the read-only notebook to the right of the writable notebook.
    const readonlyTab = page.activity.getTabLocator(readonlyNotebook);
    const readonlyTabBBox = await readonlyTab.boundingBox();
    await page.mouse.move(
      readonlyTabBBox!.x + 0.5 * readonlyTabBBox!.width,
      readonlyTabBBox!.y + 0.5 * readonlyTabBBox!.height
    );
    await page.mouse.down();
    await page.mouse.move(
      900,
      readonlyTabBBox!.y + readonlyTabBBox!.height + 200
    );
    await page.mouse.up();

    // Focus the writable notebook and open a console from it (opens split-bottom).
    await page.activity.activateTab(writableNotebook);
    await page.menu.clickMenuItem('File>New Console for Notebook');

    // Wait for the console to be ready.
    await page
      .locator('.jp-CodeConsole [aria-label="Code Cell Content"]')
      .waitFor();
    await page.locator('text=| Idle').waitFor();

    // Check toolbar visibility for each focused panel; the console tab has
    // the same name as the notebook it was opened from.
    const main = page.getByRole('main');
    const documentTab = '[role="tab"][data-type="document-title"]';
    for (const tab of [
      main.locator(documentTab, { hasText: readonlyNotebook }),
      main.locator(documentTab, { hasText: writableNotebook }),
      main.locator(`[role="tab"]:not(${documentTab})`, {
        hasText: writableNotebook
      })
    ]) {
      await tab.click();
      await expect(tab).toHaveClass(/jp-mod-current/);
      await assertReadonlyToolbar(page);
      await assertWritableToolbar(page);
    }
  });
});

test.describe('Notebooks from read-only files', () => {
  test.beforeEach(async ({ page, tmpPath }) => {
    await page.contents.uploadFile(
      path.resolve(__dirname, './notebooks/simple_notebook.ipynb'),
      `${tmpPath}/${readonlyNotebook}`
    );
    await galata.Mock.makeNotebookReadonly(page);
  });

  test('Opening a view-only notebook keeps "Automatically Start Preferred Kernel" on', async ({
    page,
    tmpPath
  }) => {
    const title = 'Automatically Start Preferred Kernel';
    await setSetting(page, viewOnlySetting, true);
    await setSetting(page, title, true);

    await page.notebook.openByPath(`${tmpPath}/${readonlyNotebook}`);
    const panel = await page.activity.getPanelLocator(readonlyNotebook);
    await expect(
      panel!.locator('.jp-Toolbar-item[data-jp-item-name="kernelName"]')
    ).toHaveText('No Kernel');

    await page.activity.activateTab('Settings');
    await expect(page.getByRole('checkbox', { name: title })).toBeChecked();
  });

  test('Cells run in a read-only notebook by default', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/${readonlyNotebook}`);
    await page.notebook.runCell(5);

    expect(await page.notebook.getCellTextOutput(5)).toEqual(['4']);
  });

  test('Cells run in a read-only notebook after view-only mode is turned off', async ({
    page,
    tmpPath
  }) => {
    await setSetting(page, viewOnlySetting, true);
    await page.notebook.openByPath(`${tmpPath}/${readonlyNotebook}`);
    const panel = await page.activity.getPanelLocator(readonlyNotebook);
    await expect(
      panel!.locator('.jp-Toolbar-item[data-jp-item-name="kernelName"]')
    ).toHaveText('No Kernel');

    await setSetting(page, viewOnlySetting, false);
    await page.activity.activateTab(readonlyNotebook);
    await page.notebook.runCell(5, { wait: false });

    const output = (await page.notebook.getCellOutputLocator(5))!.locator(
      '.jp-OutputArea-output'
    );
    // The kernel starts on the first run.
    await expect(output).toHaveText('4', { timeout: 30000 });
  });

  test('Shut Down Kernel stops the kernel of a notebook that enters view-only mode', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/${readonlyNotebook}`);
    await page.notebook.runCell(5);
    await setSetting(page, viewOnlySetting, true);
    await page.activity.activateTab(readonlyNotebook);

    await page.menu.openLocator('Kernel');
    const shutDown = page.locator('[data-command="kernelmenu:shutdown"]');
    await expect(shutDown).toBeEnabled();
    await shutDown.click();

    const panel = await page.activity.getPanelLocator(readonlyNotebook);
    await expect(
      panel!.locator('.jp-Toolbar-item[data-jp-item-name="kernelName"]')
    ).toHaveText('No Kernel');
  });
});
