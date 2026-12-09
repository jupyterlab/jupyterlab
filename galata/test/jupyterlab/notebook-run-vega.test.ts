// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, galata, test } from '@jupyterlab/galata';
import * as path from 'path';

const fileName = 'vega_notebook.ipynb';

const PNG_MIME_TYPE = 'image/png';

async function nbDiskContent(
  page: IJupyterLabPageFixture,
  nbPath: string
): Promise<string> {
  await page.notebook.save();
  // Use the `files` API as figure out the local path is though.
  const response = await page.request.fetch(`/files/${nbPath}`);
  if (!response.ok()) {
    return '';
  }
  const buffer = await response.body();
  return buffer.toString();
}

test.describe('Notebook Run Vega', () => {
  test.beforeEach(async ({ page, request, tmpPath }) => {
    const contents = galata.newContentsHelper(request);
    await contents.uploadFile(
      path.resolve(__dirname, `./notebooks/${fileName}`),
      `${tmpPath}/${fileName}`
    );

    await page.filebrowser.openDirectory(tmpPath);
  });

  test('Run notebook with Vega cell in default theme', async ({
    page,
    tmpPath
  }) => {
    const nbPath = `${tmpPath}/${fileName}`;
    await page.notebook.openByPath(nbPath);
    await page.notebook.activate(fileName);

    expect(await nbDiskContent(page, nbPath)).not.toContain(PNG_MIME_TYPE);

    const imageName = 'run-cells-vega.png';

    await page.notebook.run();
    await page.locator('.vega-embed').waitFor();

    const cell = await page.notebook.getCellLocator(0);

    expect(await cell!.screenshot()).toMatchSnapshot(imageName);
    expect(await nbDiskContent(page, nbPath)).toContain(PNG_MIME_TYPE);
  });

  test('Run notebook with Vega cell in dark theme', async ({
    page,
    tmpPath
  }) => {
    const nbPath = `${tmpPath}/${fileName}`;
    await page.notebook.openByPath(nbPath);
    await page.notebook.activate(fileName);
    await page.theme.setDarkTheme();

    expect(await nbDiskContent(page, nbPath)).not.toContain(PNG_MIME_TYPE);

    const imageName = 'run-cells-dark-vega.png';

    await page.notebook.run();
    await page.locator('.vega-embed').waitFor();

    const cell = await page.notebook.getCellLocator(0);

    expect(await cell!.screenshot()).toMatchSnapshot(imageName);
    expect(await nbDiskContent(page, nbPath)).toContain(PNG_MIME_TYPE);
  });
});

const mimeTypesFileName = 'vega_mime_types.ipynb';

// The output of each cell of the notebook, in order.
const OUTPUTS = [
  'vega-v5',
  'vega-v6',
  'vegalite-v3',
  'vegalite-v4',
  'vegalite-v5',
  'vegalite-v6'
];

// The cell with the Altair 6 chart, which has a tooltip and a selection.
const ALTAIR_CELL = OUTPUTS.indexOf('vegalite-v6');

test.describe('Notebook Run Vega MIME types', () => {
  test.beforeEach(async ({ page, request, tmpPath }) => {
    const nbPath = `${tmpPath}/${mimeTypesFileName}`;
    const contents = galata.newContentsHelper(request);
    await contents.uploadFile(
      path.resolve(__dirname, `./notebooks/${mimeTypesFileName}`),
      nbPath
    );
    await page.notebook.openByPath(nbPath);
    await page.notebook.activate(mimeTypesFileName);
    await page.notebook.run();

    // Each chart renders again once its PNG is added to the output.
    await expect
      .poll(
        async () =>
          (await nbDiskContent(page, nbPath)).split(`"${PNG_MIME_TYPE}"`)
            .length - 1
      )
      .toBe(OUTPUTS.length);
  });

  test('Render each Vega and Vega-Lite version', async ({ page }) => {
    for (const [index, name] of OUTPUTS.entries()) {
      const cell = await page.notebook.getCellLocator(index);
      const output = cell!.locator('.jp-OutputArea-output');
      await expect(output.locator('.mark-rect path')).toHaveCount(4);
      expect(await output.screenshot()).toMatchSnapshot(
        `run-cells-${name}.png`
      );
    }
  });

  test('Show the tooltip of an Altair 6 chart', async ({ page }) => {
    const cell = await page.notebook.getCellLocator(ALTAIR_CELL);
    await cell!.locator('.mark-rect path').nth(3).hover();

    await expect(
      page.locator('#vg-tooltip-element.visible td.value')
    ).toHaveText(['D', '91']);
  });

  test('Select a bar of an Altair 6 chart', async ({ page }) => {
    const cell = await page.notebook.getCellLocator(ALTAIR_CELL);
    const bars = cell!.locator('.mark-rect path');
    await bars.nth(3).click();

    await expect(bars.nth(3)).toHaveAttribute('fill', 'steelblue');
    for (const index of [0, 1, 2]) {
      await expect(bars.nth(index)).toHaveAttribute('fill', 'lightgray');
    }
  });
});
