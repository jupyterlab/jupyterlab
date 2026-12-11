// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, test } from '@jupyterlab/galata';

const NOT_TRUSTED_SELECTOR = 'svg[data-icon="ui-components:not-trusted"]';
const TEXT_FALLBACK = '<VegaChart>';
const DATA_URL = 'https://vega-trust.invalid/data.json';

// Fetching its data is the first thing a rendered chart does, and it needs
// no expression, so the request shows whether the spec was given to Vega.
const spec = {
  $schema: 'https://vega.github.io/schema/vega/v5.json',
  width: 100,
  height: 20,
  data: [{ name: 'table', url: DATA_URL }],
  marks: [
    {
      type: 'rect',
      from: { data: 'table' },
      encode: {
        enter: {
          width: { field: 'width' },
          height: { value: 20 }
        }
      }
    }
  ]
};

async function countDataRequests(
  page: IJupyterLabPageFixture
): Promise<() => number> {
  let count = 0;
  await page.route(DATA_URL, route => {
    count++;
    return route.fulfill({ json: [{ width: 50 }] });
  });
  return () => count;
}

test.describe('Vega trust', () => {
  test('renders an untrusted output only after trusting the notebook', async ({
    page,
    tmpPath
  }) => {
    const requests = await countDataRequests(page);
    const notebook = {
      cells: [
        {
          cell_type: 'code',
          execution_count: 1,
          id: 'vega-cell',
          metadata: {},
          outputs: [
            {
              data: {
                'application/vnd.vega.v5+json': spec,
                'text/plain': TEXT_FALLBACK
              },
              metadata: {},
              output_type: 'display_data'
            }
          ],
          source: []
        }
      ],
      metadata: {
        kernelspec: {
          display_name: 'Python 3',
          language: 'python',
          name: 'python3'
        },
        language_info: { name: 'python' },
        // Keep the notebook unsigned even when the test is rerun after trusting it.
        vegaTrustNonce: Date.now()
      },
      nbformat: 4,
      nbformat_minor: 5
    };
    const path = `${tmpPath}/vega-trust.ipynb`;
    await page.contents.uploadContent(JSON.stringify(notebook), 'text', path);
    expect(await page.notebook.openByPath(path)).toBe(true);
    await expect(page.locator(NOT_TRUSTED_SELECTOR)).toHaveCount(1);

    const output = page.locator('.jp-OutputArea-output').first();
    await expect(output).toContainText(TEXT_FALLBACK);
    await expect(output.locator('.vega-embed')).toHaveCount(0);
    expect(requests()).toBe(0);

    expect(await page.notebook.trust()).toBe(true);
    await expect(output.locator('.vega-embed')).toHaveCount(1);
    await expect.poll(requests).toBeGreaterThan(0);
  });

  test('renders a Vega file only after pressing Render', async ({
    page,
    tmpPath
  }) => {
    const requests = await countDataRequests(page);
    const path = `${tmpPath}/vega-trust.vg.json`;
    await page.contents.uploadContent(JSON.stringify(spec), 'text', path);
    expect(await page.filebrowser.open(path)).toBe(true);

    const viewer = page.locator('.jp-MimeDocument .jp-RenderedVega5');
    const renderButton = viewer.getByRole('button', { name: 'Render' });
    await expect(renderButton).toBeVisible();
    expect(
      await viewer
        .locator('pre')
        .evaluate(node => node.scrollWidth <= node.clientWidth)
    ).toBe(true);
    await expect(viewer.locator('.vega-embed')).toHaveCount(0);
    expect(requests()).toBe(0);

    await renderButton.click();
    await expect(viewer.locator('.vega-embed')).toHaveCount(1);
    await expect(renderButton).toHaveCount(0);
    await expect.poll(requests).toBeGreaterThan(0);
  });
});
