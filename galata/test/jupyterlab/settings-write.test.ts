// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, test } from '@jupyterlab/galata';
import type { Page, Request } from '@playwright/test';

/**
 * Longer than the 500 ms debounce of the settings editor before it saves.
 */
const SAVE_WAIT = 2000;

const PLUGINS = [
  { id: '@jupyterlab/notebook-extension:tracker', title: 'Notebook' },
  {
    id: '@jupyterlab/shortcuts-extension:shortcuts',
    title: 'Keyboard Shortcuts'
  },
  { id: '@jupyterlab/notebook-extension:panel', title: 'Notebook Panel' },
  { id: '@jupyterlab/lsp-extension:plugin', title: 'Language Servers' },
  { id: '@jupyterlab/completer-extension:manager', title: 'Code Completion' }
];

const EDITS = [
  {
    id: '@jupyterlab/notebook-extension:tracker',
    label: 'Scroll past last cell',
    change: { scrollPastEnd: false }
  },
  {
    id: '@jupyterlab/lsp-extension:plugin',
    label: 'Log communication',
    change: { logAllCommunication: true }
  },
  {
    id: '@jupyterlab/completer-extension:manager',
    label: 'Show the documentation panel.',
    change: { showDocumentationPanel: true }
  }
];

function isSettingsWrite(request: Request): boolean {
  return (
    request.method() === 'PUT' &&
    new URL(request.url()).pathname.includes('/api/settings/')
  );
}

function recordWrites(page: Page): Request[] {
  const writes: Request[] = [];
  page.on('request', request => {
    if (isSettingsWrite(request)) {
      writes.push(request);
    }
  });
  return writes;
}

async function openPluginSettings(page: Page, id: string): Promise<void> {
  await page.evaluate(async () => {
    await window.jupyterapp.commands.execute('settingeditor:open');
  });
  await page.locator(`.jp-PluginList-entry[data-id="${id}"]`).click();
  await expect(page.locator('.jp-SettingsForm')).toHaveCount(1);
  await expect(page.locator('.jp-SettingsForm > .rjsf')).toBeVisible();
}

for (const plugin of PLUGINS) {
  test(`should not write settings when opening ${plugin.title} without changes`, async ({
    page
  }) => {
    const writes = recordWrites(page);

    await openPluginSettings(page, plugin.id);
    await page
      .waitForRequest(isSettingsWrite, { timeout: SAVE_WAIT })
      .catch(() => null);

    expect(writes.map(request => request.url())).toEqual([]);
  });
}

async function getComposite(
  page: Page,
  id: string
): Promise<Record<string, unknown>> {
  return page.evaluate(async pluginId => {
    const registry = await window.galata.getPlugin(
      '@jupyterlab/apputils-extension:settings'
    );
    if (!registry) {
      throw new Error('Settings registry plugin is unavailable');
    }
    return (await registry.load(pluginId)).composite;
  }, id);
}

for (const edit of EDITS) {
  test(`should only change the edited field of ${edit.id}`, async ({
    page
  }) => {
    await openPluginSettings(page, edit.id);
    const before = await getComposite(page, edit.id);
    const write = page.waitForRequest(isSettingsWrite);

    await page.getByLabel(edit.label, { exact: true }).click();

    const request = await write;
    expect(decodeURIComponent(request.url())).toContain(edit.id);
    // The editor saves the values of all fields, not only the changed one.
    expect(JSON.parse(request.postDataJSON().raw)).toEqual({
      ...before,
      ...edit.change
    });
  });
}
