// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, galata, test } from '@jupyterlab/galata';
import type { NotebookPanel } from '@jupyterlab/notebook';

for (const windowingMode of [
  'full',
  'defer',
  'contentVisibility',
  'none'
] as const) {
  test.describe(`Notebook printing (${windowingMode})`, () => {
    test.use({
      mockSettings: {
        ...galata.DEFAULT_SETTINGS,
        '@jupyterlab/notebook-extension:tracker': {
          ...galata.DEFAULT_SETTINGS['@jupyterlab/notebook-extension:tracker'],
          windowingMode
        }
      }
    });

    test('should print complete cells and restore the notebook', async ({
      page,
      tmpPath
    }) => {
      const name = 'print-regressions.ipynb';
      const source = Array.from(
        { length: 300 },
        (_, i) => `value_${i} = ${i}`
      ).join('\n');
      await page.contents.uploadContent(
        JSON.stringify({
          nbformat: 4,
          nbformat_minor: 5,
          metadata: {},
          cells: [
            ...Array.from({ length: 40 }, (_, i) => ({
              cell_type: 'markdown',
              id: `markdown-${i}`,
              metadata: {},
              source: `## Heading ${i}\n\nSome text.`
            })),
            {
              cell_type: 'code',
              id: 'long-code',
              metadata: { scrolled: true },
              source,
              execution_count: 1,
              outputs: [
                {
                  output_type: 'stream',
                  name: 'stdout',
                  text: Array.from(
                    { length: 60 },
                    (_, i) => `Output ${i}`
                  ).join('\n')
                }
              ]
            },
            {
              cell_type: 'markdown',
              id: 'math',
              metadata: {},
              source: '$e^{i\\pi} + 1 = 0$'
            },
            {
              cell_type: 'code',
              id: 'plot',
              metadata: {},
              source: '',
              execution_count: 2,
              outputs: [
                {
                  output_type: 'display_data',
                  metadata: {},
                  data: {
                    'text/html':
                      '<div style="width:1200px;height:200px"><svg xmlns="http://www.w3.org/2000/svg" width="1200" height="200"><rect x="1100" width="100" height="200" fill="red"/></svg></div>'
                  }
                }
              ]
            }
          ]
        }),
        'text',
        `${tmpPath}/${name}`
      );
      await page.filebrowser.openDirectory(tmpPath);
      await page.notebook.open(name, { noKernel: true });
      await expect
        .poll(() =>
          page.evaluate(
            () => window.jupyterapp.shell.currentWidget?.title.label
          )
        )
        .toBe(name);
      const initial = await page.evaluate(async () => {
        const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
        await panel.context.ready;
        panel.content.activeCellIndex = 25;
        await panel.content.scrollToItem(25);
        await new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
        window.print = () => {
          document.body.dataset.printCalled = 'true';
        };
        return {
          title: document.title,
          scroll: panel.content.outerNode.scrollTop
        };
      });
      await page.keyboard.press('Control+P');
      await expect(page.locator('body')).toHaveAttribute(
        'data-print-called',
        'true'
      );
      await expect(page).toHaveTitle(name);
      await expect(page.locator('.jp-mod-printTarget .jp-Cell')).toHaveCount(
        43
      );
      await expect(
        page.locator('.jp-mod-printTarget mjx-container')
      ).toHaveCount(1);
      const code = page.locator('.jp-mod-printTarget pre.jp-InputArea-editor');
      await expect(code.first()).toHaveText(source);
      await page.emulateMedia({ media: 'print' });
      const output = page.locator('.jp-mod-printTarget .jp-OutputArea').first();
      expect(
        await output.evaluate(
          node => node.scrollHeight <= node.clientHeight + 1
        )
      ).toBe(true);
      const plot = page.locator('.jp-mod-printTarget svg[width="1200"]');
      await expect(plot).toHaveAttribute('viewBox', '0 0 1200 200');
      const notebook = page.locator('.jp-Notebook.jp-mod-printTarget');
      const width = await notebook.evaluate(node => node.clientWidth);
      expect(
        await plot.evaluate(node => node.getBoundingClientRect().width)
      ).toBeLessThanOrEqual(width);
      await page.emulateMedia({ media: 'screen' });
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await expect(
        page.locator('.jp-mod-printTarget, .jp-mod-printAncestor')
      ).toHaveCount(0);
      await expect(page.locator('pre.jp-InputArea-editor')).toHaveCount(0);
      await expect(page).toHaveTitle(initial.title);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window.jupyterapp.shell.currentWidget as NotebookPanel).content
                .viewModel.windowingActive
          )
        )
        .toBe(windowingMode === 'full');
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window.jupyterapp.shell.currentWidget as NotebookPanel).content
                .outerNode.scrollTop
          )
        )
        .toBeGreaterThan(initial.scroll / 2);
      await expect(page.locator('svg[width="1200"]')).not.toHaveAttribute(
        'viewBox'
      );
    });
  });
}

for (const theme of ['JupyterLab Light', 'JupyterLab Dark']) {
  test(`should print on white paper with ${theme}`, async ({ page }) => {
    await page.theme.setTheme(theme);
    await page.notebook.createNew();
    await page.notebook.setCell(0, 'code', 'print("Readable on paper")');
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printCalled = 'true';
      };
    });
    await page.keyboard.press('Control+P');
    await expect(page.locator('body')).toHaveAttribute(
      'data-print-called',
      'true'
    );
    await page.emulateMedia({ media: 'print' });
    const notebook = page.locator('.jp-Notebook.jp-mod-printTarget');
    await expect(notebook).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(notebook).toHaveCSS('color', 'rgb(0, 0, 0)');
    expect(await notebook.screenshot()).toMatchSnapshot(
      'print-light-palette.png'
    );
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    expect(await page.theme.getTheme()).toBe(theme);
  });
}
