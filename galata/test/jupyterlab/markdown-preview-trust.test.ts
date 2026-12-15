// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, test } from '@jupyterlab/galata';

const fileName = 'trust.md';
const COMMAND_ID = 'galata:markdown-preview-command-link-trust';

type CommandWindow = Window & { __markdownPreviewCommandRuns?: number };

function commandLink(label: string): string {
  return `<button data-commandlinker-command="${COMMAND_ID}">${label}</button>\n`;
}

async function registerCommand(page: IJupyterLabPageFixture): Promise<void> {
  await page.evaluate(command => {
    const testWindow = window as CommandWindow;
    testWindow.__markdownPreviewCommandRuns = 0;
    if (!window.jupyterapp.commands.hasCommand(command)) {
      window.jupyterapp.commands.addCommand(command, {
        label: 'Galata Markdown Preview Command Link Trust',
        execute: () => {
          testWindow.__markdownPreviewCommandRuns =
            (testWindow.__markdownPreviewCommandRuns ?? 0) + 1;
        }
      });
    }
  }, COMMAND_ID);
}

async function commandRunCount(page: IJupyterLabPageFixture): Promise<number> {
  return page.evaluate(
    () => (window as CommandWindow).__markdownPreviewCommandRuns ?? 0
  );
}

test.describe('Markdown Preview Trust', () => {
  test.beforeEach(async ({ page, tmpPath }) => {
    await page.contents.uploadContent(
      commandLink('Reviewed command'),
      'text',
      `${tmpPath}/${fileName}`
    );
    await registerCommand(page);
    await page.filebrowser.open(`${tmpPath}/${fileName}`, 'Markdown Preview');

    const dialog = page.locator('.jp-Dialog');
    await page.getByRole('button', { name: 'Reviewed command' }).click();
    await dialog.getByRole('button', { name: 'Trust' }).click();
    await expect.poll(() => commandRunCount(page)).toBe(1);

    await page.getByRole('button', { name: 'Reviewed command' }).click();
    await expect.poll(() => commandRunCount(page)).toBe(2);
    await expect(dialog).toHaveCount(0);
  });

  test('should ask again after the file is reloaded with new content', async ({
    page,
    tmpPath
  }) => {
    await page.contents.uploadContent(
      commandLink('Replaced command'),
      'text',
      `${tmpPath}/${fileName}`
    );
    await page.evaluate(async () => {
      await window.jupyterapp.commands.execute('docmanager:reload');
    });

    const dialog = page.locator('.jp-Dialog');
    await page.getByRole('button', { name: 'Replaced command' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await commandRunCount(page)).toBe(2);
  });

  test('should ask again after the file is renamed', async ({
    page,
    tmpPath
  }) => {
    await page.contents.renameFile(
      `${tmpPath}/${fileName}`,
      `${tmpPath}/renamed.md`
    );
    await expect(
      page.getByRole('main').getByRole('tab', { name: /^renamed\.md/ })
    ).toBeVisible();

    const dialog = page.locator('.jp-Dialog');
    await page.getByRole('button', { name: 'Reviewed command' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await commandRunCount(page)).toBe(2);
  });
});
