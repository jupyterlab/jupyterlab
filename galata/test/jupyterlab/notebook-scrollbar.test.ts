// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, galata, test } from '@jupyterlab/galata';

test.use({
  // Headless Chromium hides native scrollbars by default.
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
  }
});

test('Dragging the native scrollbar keeps the cell selection', async ({
  page,
  tmpPath
}) => {
  const fileName = 'scroll.ipynb';
  await page.contents.uploadContent(
    JSON.stringify(galata.Notebook.generateNotebook(40)),
    'text',
    `${tmpPath}/${fileName}`
  );
  await page.notebook.open(fileName, { noKernel: true });
  const prompts = page.locator('.jp-Notebook .jp-InputPrompt');
  // Rendering the offscreen cells changes the size of the scrollbar thumb.
  await expect(prompts).toHaveCount(40, { timeout: 30000 });
  await prompts.nth(2).click();
  await prompts.nth(4).click({ modifiers: ['Shift'] });
  const selected = page.locator('.jp-Notebook .jp-Cell.jp-mod-selected');
  await expect(selected).toHaveCount(3);

  const outer = page.locator('.jp-Notebook .jp-WindowedPanel-outer');
  const { x, y, width } = await outer.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const width = Math.round(rect.width) - node.clientWidth;
    const thumbHeight = (node.clientHeight / node.scrollHeight) * rect.height;
    return {
      x: rect.right - width / 2,
      y: rect.top + thumbHeight / 2,
      width
    };
  });
  test.skip(width === 0, 'Overlay scrollbars have no dedicated track');

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 30, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(() => outer.evaluate(node => node.scrollTop))
    .toBeGreaterThan(0);
  await expect(selected).toHaveCount(3);
});
