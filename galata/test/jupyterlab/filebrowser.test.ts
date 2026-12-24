// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, test } from '@jupyterlab/galata';
import { changeCodeFontSize, getFileListFontSize } from './utils';

const notebookType = 'application/x-ipynb+json';

for (const { path, contentType, expose, expected } of [
  {
    path: '123.txt',
    contentType: 'application/json',
    expose: true,
    expected: 'lesson.ipynb'
  },
  {
    path: '123',
    contentType: notebookType + '; charset=utf-8',
    expected: '123.ipynb'
  },
  { path: '123.txt?raw=1', contentType: notebookType, expected: '123.txt' },
  { path: '123', contentType: 'application/json', expected: '123' },
  { path: '123', contentType: 'text/csv', expected: '123' }
]) {
  test(`Open from URL saves cross-origin ${contentType} as ${expected}`, async ({
    page
  }) => {
    const url = `https://example.org/download/${path}`;
    await page.route(url, route =>
      route.fulfill({
        contentType,
        headers: {
          'Access-Control-Allow-Origin': '*',
          ...(expose && {
            'Access-Control-Expose-Headers': 'Content-Disposition'
          }),
          'Content-Disposition': 'attachment; filename="lesson.ipynb"'
        },
        json: { cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 }
      })
    );

    await page.evaluate(async url => {
      await window.jupyterapp.commands.execute('filebrowser:open-url', { url });
    }, url);

    await expect(page.activity.getTabLocator(expected)).toHaveText(expected);
    if (expected.endsWith('.ipynb')) {
      await expect(page.locator('.jp-NotebookPanel:visible')).toBeVisible();
    }
  });
}

test('Open from URL uses the notebook filename from the response', async ({
  page
}) => {
  await page.route('**/download/123', route =>
    route.fulfill({
      headers: {
        'Content-Disposition': 'attachment; filename="My lesson.ipynb"'
      },
      json: { cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 }
    })
  );

  await page.evaluate(async () => {
    await window.jupyterapp.commands.execute('filebrowser:open-url', {
      url: '/download/123'
    });
  });

  await expect(page.activity.getTabLocator('My lesson.ipynb')).toBeVisible();
  await expect(page.locator('.jp-NotebookPanel:visible')).toBeVisible();
});

test('Drag file from nested directory to parent via breadcrumb', async ({
  page,
  tmpPath
}) => {
  await page.contents.createDirectory(`${tmpPath}/dir1`);
  await page.contents.createDirectory(`${tmpPath}/dir1/dir2`);
  await page.filebrowser.openDirectory(`${tmpPath}/dir1/dir2`);
  const dir1Breadcrumb = page.locator('.jp-BreadCrumbs-item', {
    hasText: 'dir1'
  });
  const dir2Breadcrumb = page.locator('.jp-BreadCrumbs-item', {
    hasText: 'dir2'
  });

  const fileName = 'testfile.txt';
  await page.menu.clickMenuItem('File>New>Text File');
  await page
    .locator('.jp-DirListing-item:has-text("untitled.txt")')
    .waitFor({ state: 'visible' });
  // Wait a short while as the file initializes before renaming, see
  // https://github.com/jupyterlab/jupyterlab/issues/18455
  // eslint-disable-next-line playwright/no-wait-for-timeout
  await page.waitForTimeout(100);
  await page.contents.renameFile(
    `${tmpPath}/dir1/dir2/untitled.txt`,
    `${tmpPath}/dir1/dir2/${fileName}`
  );
  const fileItem = page.locator(`.jp-DirListing-item:has-text("${fileName}")`);
  await fileItem.waitFor({ state: 'visible' });

  await fileItem.dragTo(dir1Breadcrumb);

  await fileItem.waitFor({ state: 'hidden' });
  expect(await page.filebrowser.isFileListedInBrowser(fileName)).toBeFalsy();
  // Navigate back to dir1 by clicking the breadcrumb
  await dir1Breadcrumb.click();
  await dir2Breadcrumb.waitFor({ state: 'hidden' });

  // Verify the file is now in dir1
  await fileItem.waitFor({ state: 'visible' });
  expect(await page.filebrowser.isFileListedInBrowser(fileName)).toBeTruthy();
});

test('File rename input respects UI font size', async ({ page }) => {
  await page.menu.clickMenuItem('File>New>Text File');
  await page
    .locator('.jp-DirListing-item:has-text("untitled.txt")')
    .waitFor({ state: 'visible' });

  const initialFontSize = await getFileListFontSize(page);

  await changeCodeFontSize(page, 'Increase UI Font Size');
  await changeCodeFontSize(page, 'Increase UI Font Size');
  await changeCodeFontSize(page, 'Increase UI Font Size');

  const normalFontSize = initialFontSize + 3;

  // Wait for the filename's font size to be updated
  // (it can take a while as this requires three settings API round-trips)
  await expect(async () => {
    const fontSize = await getFileListFontSize(page);
    expect(fontSize).toBe(normalFontSize);
  }).toPass();

  // Trigger rename
  await page
    .locator('.jp-DirListing-itemName:has-text("untitled.txt")')
    .click();
  await page.keyboard.press('F2');

  const renameInput = page.locator('.jp-DirListing-editor');
  await renameInput.waitFor({ state: 'visible' });

  const inputFontSize = await renameInput.evaluate(el =>
    parseInt(getComputedStyle(el).fontSize)
  );

  expect(inputFontSize).toEqual(normalFontSize);
});

test('Filter input is cleared after navigating into a subdirectory', async ({
  page,
  tmpPath
}) => {
  await page.contents.createDirectory(`${tmpPath}/mydir`);
  await page.contents.uploadContent(
    'data',
    'text',
    `${tmpPath}/mydir/file.txt`
  );
  await page.contents.uploadContent('data', 'text', `${tmpPath}/other.txt`);
  await page.filebrowser.openDirectory(tmpPath);

  const filterInput = page.locator('input[placeholder="Filter files by name"]');

  await page.evaluate(() =>
    window.jupyterapp.commands.execute('filebrowser:toggle-file-filter')
  );
  await filterInput.fill('mydir');
  await expect(page.locator('.jp-DirListing-item')).toHaveCount(1);

  // Navigating by hand is the behaviour under test here: `openDirectory` would
  // return to the home directory first, which resets the filter on its own.
  // eslint-disable-next-line jupyter/galata-prefer-filebrowser-helper
  await page.locator('.jp-DirListing-item:has-text("mydir")').dblclick();

  await expect(
    page.locator('.jp-DirListing-item:has-text("file.txt")')
  ).toBeVisible();

  await expect(filterInput).toHaveValue('');
});

test.describe('Kernel specs arriving late', () => {
  test.use({ autoGoto: false });

  test('Context menu lists "New Python File" once', async ({ page }) => {
    // Answer the kernel specs request only once the plugin adding the
    // language file entries has started, as with a slow server.
    await page.route(/\/api\/kernelspecs/, async route => {
      try {
        await page.waitForFunction(() =>
          window.jupyterapp?.isPluginActivated(
            '@jupyterlab/filebrowser-extension:create-new-language-file'
          )
        );
      } finally {
        await route.fallback();
      }
    });

    await page.goto();
    await page.waitForFunction(
      () => window.jupyterapp.serviceManager.kernelspecs.isReady
    );

    await page.locator('.jp-DirListing-content').click({ button: 'right' });

    await expect(
      page.getByRole('menuitem', { name: 'New Python File', exact: true })
    ).toHaveCount(1);
  });
});
