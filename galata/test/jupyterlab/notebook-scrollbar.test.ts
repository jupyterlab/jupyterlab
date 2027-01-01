// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, galata, test } from '@jupyterlab/galata';
import type { IJupyterLabPageFixture } from '@jupyterlab/galata';

test.use({
  // Headless Chromium hides native scrollbars by default.
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
  }
});

/**
 * Open a notebook and select its cells 3 to 5.
 */
async function selectCells(
  page: IJupyterLabPageFixture,
  path: string,
  cellCount: number
) {
  await page.contents.uploadContent(
    JSON.stringify(galata.Notebook.generateNotebook(cellCount)),
    'text',
    path
  );
  await page.notebook.open(path.split('/').pop()!, { noKernel: true });
  const prompts = page.locator('.jp-Notebook .jp-InputPrompt');
  // Rendering the offscreen cells changes the size of the scrollbar thumb.
  await expect(prompts).toHaveCount(cellCount, { timeout: 30000 });
  await prompts.nth(2).click();
  await prompts.nth(4).click({ modifiers: ['Shift'] });
  const selected = page.locator('.jp-Notebook .jp-Cell.jp-mod-selected');
  await expect(selected).toHaveCount(3);
  return {
    outer: page.locator('.jp-Notebook .jp-WindowedPanel-outer'),
    selected
  };
}

for (const kind of ['native', 'overlay']) {
  test(`Dragging the ${kind} scrollbar keeps the cell selection`, async ({
    page,
    tmpPath,
    browserName,
    headless
  }) => {
    test.skip(
      browserName === 'firefox' && !!headless,
      'Playwright hides the scrollbars of headless Firefox'
    );
    const { outer, selected } = await selectCells(
      page,
      `${tmpPath}/scroll.ipynb`,
      40
    );
    if (kind === 'overlay') {
      // Headless browsers have no overlay scrollbars: report the same width as
      // one, which is none. Where they are the default, this changes nothing.
      await outer.evaluate((node: HTMLElement) => {
        Object.defineProperty(node, 'clientWidth', {
          get: () => node.offsetWidth
        });
      });
    }

    // An overlay scrollbar only shows, and takes the mouse, after scrolling.
    await outer.hover();
    await page.mouse.wheel(0, 20);
    await expect
      .poll(() => outer.evaluate(node => node.scrollTop))
      .toBeGreaterThan(0);
    const { x, y, scrollTop } = await outer.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const scale = rect.height / node.scrollHeight;
      return {
        x: rect.right - 4,
        y: rect.top + (node.scrollTop + node.clientHeight / 2) * scale,
        scrollTop: node.scrollTop
      };
    });

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 30, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(() => outer.evaluate(node => node.scrollTop))
      .toBeGreaterThan(scrollTop + 30);
    await expect(selected).toHaveCount(3);
  });
}

test('Clicking the blank space below the cells clears the selection', async ({
  page,
  tmpPath
}) => {
  const { outer, selected } = await selectCells(
    page,
    `${tmpPath}/blank.ipynb`,
    5
  );
  const { width, height } = (await outer.boundingBox())!;
  await outer.click({ position: { x: width / 2, y: height - 30 } });
  // Only the active cell stays selected.
  await expect(selected).toHaveCount(1);
});
