// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, test } from '@jupyterlab/galata';
import fs from 'fs';
import path from 'path';

// The server locale is the system locale of the machine running the tests
test.use({ mockPageConfig: { serverLocale: 'en_US' } });

test('should start without translations when the server locale is English', async ({
  page
}) => {
  // On a slow file system the server takes seconds to answer, and the
  // application would wait for it. Leave the requests pending.
  const requested: string[] = [];
  await page.route(/\/api\/translations\/[^/?]+/, route => {
    requested.push(route.request().url());
  });

  await page.reload();

  expect(requested).toEqual([]);
});

test('should reject an imported strings prefix that contains markup', async ({
  page
}) => {
  const pluginId = '@jupyterlab/translation-extension:plugin';
  const importDirectory = 'temporary/imports';
  const importFilePath = path.join(importDirectory, 'strings_prefix.json');
  fs.mkdirSync(importDirectory, { recursive: true });
  fs.writeFileSync(
    importFilePath,
    JSON.stringify({
      [pluginId]: { displayStringsPrefix: true, stringsPrefix: '<img src=x>' }
    })
  );

  await page.evaluate(() => {
    return window.jupyterapp.commands.execute('settingeditor:open');
  });
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.jp-ToolbarButtonComponent:has-text("Import")').click()
  ]);
  await fileChooser.setFiles(importFilePath);
  await page.locator('.jp-SettingsImport-item').getByRole('checkbox').check();
  await page.locator('.jp-Button:has-text("Import")').click();

  const dialog = page.locator('.jp-Dialog-body');
  await expect(dialog).toContainText(
    'Failed to upload settings for the following 1 plugin'
  );
  await expect(dialog).toContainText(pluginId);
  const settings = await page.evaluate(id => {
    return window.jupyterapp.serviceManager.settings.fetch(id);
  }, pluginId);
  expect(settings.raw).not.toContain('<img');

  fs.unlinkSync(importFilePath);
});
