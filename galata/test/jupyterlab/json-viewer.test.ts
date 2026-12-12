// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, test } from '@jupyterlab/galata';

const FACTORY = 'JSON';

const RECORDS = Array.from({ length: 15 }, (_, i) => ({
  id: i,
  label: `record-${i}`,
  tags: i === 11 ? ['needle'] : ['plain']
}));

const CONFIG = {
  name: 'demo-app',
  server: { host: 'localhost', tls: { cert: '/etc/ssl/needle.pem' } },
  client: { timeout: 30 }
};

const FUNCTIONS = {
  functions: [{ name: 'parse(input)' }, { name: 'tokenize(src)' }]
};

async function openJSON(
  page: IJupyterLabPageFixture,
  tmpPath: string,
  name: string,
  data: unknown
) {
  await page.contents.uploadContent(
    JSON.stringify(data),
    'text',
    `${tmpPath}/${name}`
  );
  await page.filebrowser.open(`${tmpPath}/${name}`, FACTORY);
  const viewer = page.locator('.jp-RenderedJSON');
  await viewer.locator('.container').waitFor();
  return viewer;
}

test('opens JSON as a highlighted tree or as source text', async ({
  page,
  tmpPath
}) => {
  const fileName = 'example.json';
  const data = { name: 'JupyterLab', count: 42, enabled: true };
  const viewer = await openJSON(page, tmpPath, fileName, data);
  const stringColor = await viewer
    .getByText('"JupyterLab"', { exact: true })
    .evaluate(el => getComputedStyle(el).color);
  await expect(viewer.getByText('42', { exact: true })).not.toHaveCSS(
    'color',
    stringColor
  );
  expect(
    await viewer.locator('.container > ul').screenshot({
      style: '.jp-RenderedJSON ul { width: max-content; }'
    })
  ).toMatchSnapshot('json-syntax-highlighting.png');

  await page.filebrowser.open(`${tmpPath}/${fileName}`, 'Editor');
  const editor = page.locator('.jp-FileEditor').getByRole('textbox');
  await expect(editor).toHaveText(JSON.stringify(data));
});

test.describe('JSON viewer find', () => {
  test('expands only the nodes whose exact path matches', async ({
    page,
    tmpPath
  }) => {
    const viewer = await openJSON(page, tmpPath, 'records.json', RECORDS);
    await viewer.getByPlaceholder('Find…').fill('needle');

    await expect(
      viewer.getByText('"record-11"', { exact: true })
    ).toBeVisible();
    // "1,root" is a substring of "11,root" but must not open record 1.
    await expect(viewer.getByText('"record-1"', { exact: true })).toHaveCount(
      0
    );
    await expect(viewer.locator('mark.jp-mod-selected')).toHaveCount(1);
  });

  test('expands collapsed nodes that contain a match', async ({
    page,
    tmpPath
  }) => {
    const viewer = await openJSON(page, tmpPath, 'config.json', CONFIG);
    await viewer.getByPlaceholder('Find…').fill('needle');

    await expect(
      viewer.getByText('"/etc/ssl/needle.pem"', { exact: true })
    ).toBeVisible();
    await expect(viewer.locator('mark.jp-mod-selected')).toHaveText('needle');
  });

  test('ignores case', async ({ page, tmpPath }) => {
    const viewer = await openJSON(page, tmpPath, 'config.json', CONFIG);
    await viewer.getByPlaceholder('Find…').fill('NEEDLE');

    await expect(
      viewer.getByText('"/etc/ssl/needle.pem"', { exact: true })
    ).toBeVisible();
    await expect(viewer.locator('mark.jp-mod-selected')).toHaveText('needle');
  });

  test('keeps the nodes the user expanded', async ({ page, tmpPath }) => {
    const viewer = await openJSON(page, tmpPath, 'config.json', CONFIG);
    await viewer.getByText('client', { exact: true }).click();
    await expect(viewer.getByText('timeout', { exact: true })).toBeVisible();

    const find = viewer.getByPlaceholder('Find…');
    await find.fill('needle');
    await expect(
      viewer.getByText('"/etc/ssl/needle.pem"', { exact: true })
    ).toBeVisible();
    await expect(viewer.getByText('timeout', { exact: true })).toBeVisible();

    await find.fill('');
    await expect(
      viewer.getByText('"/etc/ssl/needle.pem"', { exact: true })
    ).toHaveCount(0);
    await expect(viewer.getByText('timeout', { exact: true })).toBeVisible();
  });

  test('treats regular expression characters literally', async ({
    page,
    tmpPath
  }) => {
    const viewer = await openJSON(page, tmpPath, 'functions.json', FUNCTIONS);
    await viewer.getByPlaceholder('Find…').fill('(');

    await expect(viewer.locator('mark.jp-mod-selected')).toHaveCount(2);
    await expect(
      viewer.getByText('"parse(input)"', { exact: true })
    ).toBeVisible();
  });
});

test.describe('JSON viewer keyboard', () => {
  /**
   * The key of the focused node.
   */
  function focusedKey(page: IJupyterLabPageFixture): Promise<string | null> {
    return page.evaluate(
      () =>
        document.activeElement?.querySelector(
          ':scope > .jp-RenderedJSON-row > .jp-RenderedJSON-label'
        )?.textContent ?? null
    );
  }

  test.beforeEach(async ({ page, tmpPath }) => {
    const viewer = await openJSON(page, tmpPath, 'config.json', CONFIG);
    await viewer.getByPlaceholder('Find…').focus();
    await page.keyboard.press('Tab');
    await expect.poll(() => focusedKey(page)).toBe('root');
  });

  test('moves the focus between the visible nodes', async ({ page }) => {
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedKey(page)).toBe('name');
    await page.keyboard.press('End');
    await expect.poll(() => focusedKey(page)).toBe('client');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => focusedKey(page)).toBe('server');
    await page.keyboard.press('Home');
    await expect.poll(() => focusedKey(page)).toBe('root');
  });

  test('toggles a node with the right and left arrow keys', async ({
    page
  }) => {
    const viewer = page.locator('.jp-RenderedJSON');
    const host = viewer.getByText('"localhost"', { exact: true });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedKey(page)).toBe('server');

    await page.keyboard.press('ArrowRight');
    await expect(host).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(host).toHaveCount(0);
  });
});

test.describe('JSON viewer in a notebook', () => {
  test('runs the cell with Shift+Enter from a node', async ({ page }) => {
    await page.notebook.createNew();
    await page.notebook.setCell(
      0,
      'code',
      'from IPython.display import JSON\nJSON({"alpha": {"beta": 1}})'
    );
    await page.notebook.addCell('code', '1');
    await page.notebook.runCell(0, true);
    const output = (await page.notebook.getCellOutputLocator(0))!;
    await output.getByText('alpha', { exact: true }).click();

    await page.keyboard.press('Shift+Enter');

    const next = (await page.notebook.getCellLocator(1))!;
    await expect(next).toHaveClass(/jp-mod-active/);
  });
});
