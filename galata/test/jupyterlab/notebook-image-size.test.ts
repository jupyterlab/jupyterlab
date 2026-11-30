// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, galata, test } from '@jupyterlab/galata';
import type { Locator } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

// The image is 306 x 433 pixels.
const IMAGE = 'WidgetArch.png';
const IMAGE_WIDTH = 306;
const IMAGE_RATIO = 306 / 433;

const imageData = fs
  .readFileSync(path.resolve(__dirname, 'notebooks', IMAGE))
  .toString('base64');

function imageOutputCell(size: { width?: number; height?: number }) {
  const args = Object.entries(size).map(([key, value]) => `, ${key}=${value}`);
  return {
    cell_type: 'code',
    execution_count: 1,
    id: 'image-output',
    metadata: {},
    outputs: [
      {
        data: {
          'image/png': imageData,
          'text/plain': ['<IPython.core.display.Image object>']
        },
        metadata: { 'image/png': size },
        output_type: 'display_data'
      }
    ],
    source: [`Image("${IMAGE}"${args.join('')})`]
  };
}

function svgOutputCell(size: {
  width?: number | string;
  height?: number | string;
  unconfined?: boolean;
}) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120">' +
    '<rect width="240" height="120" fill="steelblue"/></svg>';
  return {
    cell_type: 'code',
    execution_count: 1,
    id: 'svg-output',
    metadata: {},
    outputs: [
      {
        data: { 'image/svg+xml': svg },
        metadata: { 'image/svg+xml': size },
        output_type: 'display_data'
      }
    ],
    source: []
  };
}

function htmlOutputCell(html: string) {
  return {
    cell_type: 'code',
    execution_count: 1,
    id: 'html-output',
    metadata: {},
    outputs: [
      {
        data: {
          'text/html': html,
          'text/plain': ['<IPython.core.display.HTML object>']
        },
        metadata: {},
        output_type: 'display_data'
      }
    ],
    source: [`HTML('${html}')`]
  };
}

function markdownCell(source: string) {
  return { cell_type: 'markdown', id: 'markdown', metadata: {}, source };
}

function notebook(cell: Record<string, unknown>): string {
  return JSON.stringify({
    cells: [cell],
    metadata: {
      kernelspec: {
        display_name: 'Python 3',
        language: 'python',
        name: 'python3'
      },
      language_info: { name: 'python' }
    },
    nbformat: 4,
    nbformat_minor: 5
  });
}

const files: Record<string, string> = {
  'output-size.ipynb': notebook(imageOutputCell({ width: 300, height: 30 })),
  'output-wide.ipynb': notebook(imageOutputCell({ width: 1530, height: 2165 })),
  'output-height-wide.ipynb': notebook(imageOutputCell({ height: 2165 })),
  'svg-size.ipynb': notebook(svgOutputCell({ width: 80, height: 60 })),
  'svg-fractional-width.ipynb': notebook(svgOutputCell({ width: 100.5 })),
  'svg-fractional-height.ipynb': notebook(svgOutputCell({ height: 40.5 })),
  'svg-pixel-size.ipynb': notebook(
    svgOutputCell({ width: '100px', height: '75px' })
  ),
  'svg-height-only.ipynb': notebook(svgOutputCell({ height: 40 })),
  'svg-width-only.ipynb': notebook(svgOutputCell({ width: 120 })),
  'svg-resize.ipynb': notebook(svgOutputCell({ width: 840, height: 630 })),
  'svg-unconfined.ipynb': notebook(
    svgOutputCell({ width: 840, height: 630, unconfined: true })
  ),
  'svg-intrinsic-size.ipynb': notebook(svgOutputCell({})),
  'markdown-height.ipynb': notebook(
    markdownCell(`<img src="${IMAGE}" height="30">`)
  ),
  'markdown-wide.ipynb': notebook(
    markdownCell(`<img src="${IMAGE}" width="1530" height="2165">`)
  ),
  'markdown-height-wide.ipynb': notebook(
    markdownCell(`<img src="${IMAGE}" height="2165">`)
  ),
  'markdown-height-px-wide.ipynb': notebook(
    markdownCell(`<img src="${IMAGE}" height="2165px">`)
  ),
  'markdown-height-percent.ipynb': notebook(
    markdownCell(`<img src="${IMAGE}" height="50%">`)
  ),
  'markdown-style.ipynb': notebook(
    markdownCell(`<div class="gallery"><img src="${IMAGE}"></div>`)
  ),
  'output-height-percent.ipynb': notebook(
    htmlOutputCell(`<img src="${IMAGE}" height="50%">`)
  ),
  'preview-height-percent.md': `<img src="${IMAGE}" height="50%">\n`
};

/**
 * Wait for the image data to load, then return the box of the image.
 */
async function loadedImageBox(image: Locator, naturalWidth = IMAGE_WIDTH) {
  await expect
    .poll(() =>
      image.evaluate(element =>
        element instanceof HTMLImageElement ? element.naturalWidth : 0
      )
    )
    .toBe(naturalWidth);
  return (await image.boundingBox())!;
}

test.describe('Image size', () => {
  test.use({ tmpPath: 'test-image-size' });

  test.beforeAll(async ({ request, tmpPath }) => {
    const contents = galata.newContentsHelper(request);
    await contents.uploadFile(
      path.resolve(__dirname, 'notebooks', IMAGE),
      `${tmpPath}/${IMAGE}`
    );
    for (const [name, content] of Object.entries(files)) {
      await contents.uploadContent(content, 'text', `${tmpPath}/${name}`);
    }
  });

  test('Show an image output at the width and height from its metadata', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/output-size.ipynb`);

    const box = await loadedImageBox(page.locator('.jp-RenderedImage img'));

    expect(box.width).toBeCloseTo(300, 0);
    expect(box.height).toBeCloseTo(30, 0);
  });

  test('Keep the aspect ratio of an image output wider than the notebook', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/output-wide.ipynb`);

    const box = await loadedImageBox(page.locator('.jp-RenderedImage img'));

    expect(box.width).toBeLessThan(1530);
    expect(box.height).toBeCloseTo(box.width / IMAGE_RATIO, 0);
  });

  test('Keep the aspect ratio of an image output with only a height wider than the notebook', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/output-height-wide.ipynb`);
    const image = page.locator('.jp-RenderedImage img');
    await loadedImageBox(image);

    // The width comes from the image data after its load event.
    await expect
      .poll(async () => {
        const box = (await image.boundingBox())!;
        return box.height - box.width / IMAGE_RATIO;
      })
      .toBeCloseTo(0, 0);
    // The height from the metadata makes the image wider than its data.
    expect((await image.boundingBox())!.width).toBeGreaterThan(IMAGE_WIDTH);
  });

  for (const { name, width, height } of [
    { name: 'size', width: 80, height: 60 },
    { name: 'fractional-width', width: 100, height: 50 },
    { name: 'fractional-height', width: 80, height: 40 },
    { name: 'pixel-size', width: 100, height: 75 },
    { name: 'height-only', width: 80, height: 40 },
    { name: 'width-only', width: 120, height: 60 },
    { name: 'intrinsic-size', width: 240, height: 120 }
  ]) {
    test(`Show an SVG output at its expected size (${name})`, async ({
      page,
      tmpPath
    }) => {
      await page.notebook.openByPath(`${tmpPath}/svg-${name}.ipynb`);
      expect(await page.notebook.trust()).toBe(true);

      const box = await loadedImageBox(
        page.locator('.jp-RenderedSVG img'),
        240
      );

      expect(box.width).toBeCloseTo(width, 0);
      expect(box.height).toBeCloseTo(height, 0);
    });
  }

  test('Fit the SVG to the output while keeping the requested ratio as the window resizes', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/svg-resize.ipynb`);
    expect(await page.notebook.trust()).toBe(true);
    const output = page.locator('.jp-RenderedSVG');
    const image = output.locator('img');
    await loadedImageBox(image, 240);

    for (const viewportWidth of [1480, 760, 580, 1480]) {
      await page.setViewportSize({ width: viewportWidth, height: 900 });
      await expect(async () => {
        const availableWidth = await output.evaluate(node => {
          const style = getComputedStyle(node);
          return (
            node.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight)
          );
        });
        if (viewportWidth === 1480) {
          expect(availableWidth).toBeGreaterThanOrEqual(840);
        } else {
          expect(availableWidth).toBeGreaterThan(0);
          expect(availableWidth).toBeLessThan(840);
        }
        const box = (await image.boundingBox())!;
        expect(
          Math.abs(box.width - Math.min(840, availableWidth))
        ).toBeLessThan(1);
        expect(box.height).toBeCloseTo((box.width * 630) / 840, 0);
      }).toPass({ timeout: 5000 });
    }
  });

  test('Keep the requested SVG width in a narrow unconfined output', async ({
    page,
    tmpPath
  }) => {
    await page.setViewportSize({ width: 580, height: 900 });
    await page.notebook.openByPath(`${tmpPath}/svg-unconfined.ipynb`);
    expect(await page.notebook.trust()).toBe(true);
    const output = page.locator('.jp-RenderedSVG');
    const box = await loadedImageBox(output.locator('img'), 240);
    expect((await output.boundingBox())!.width).toBeLessThan(840);
    expect(box.width).toBeCloseTo(840, 0);
    expect(box.height).toBeCloseTo(630, 0);
  });

  test('Show a Markdown image at the height from its attribute', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/markdown-height.ipynb`);

    const box = await loadedImageBox(page.locator('.jp-RenderedMarkdown img'));

    expect(box.height).toBeCloseTo(30, 0);
  });

  test('Keep the aspect ratio of a Markdown image wider than the notebook', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/markdown-wide.ipynb`);

    const box = await loadedImageBox(page.locator('.jp-RenderedMarkdown img'));

    expect(box.width).toBeLessThan(1530);
    expect(box.height).toBeCloseTo(box.width / IMAGE_RATIO, 0);
  });

  test('Keep the aspect ratio of a Markdown image with only a height wider than the notebook', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/markdown-height-wide.ipynb`);
    const image = page.locator('.jp-RenderedMarkdown img');
    await loadedImageBox(image);

    // The width comes from the image data after its load event.
    await expect
      .poll(async () => {
        const box = (await image.boundingBox())!;
        return box.height - box.width / IMAGE_RATIO;
      })
      .toBeCloseTo(0, 0);
  });

  test('Keep the aspect ratio of a Markdown image with only a height in pixels wider than the notebook', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/markdown-height-px-wide.ipynb`);
    const image = page.locator('.jp-RenderedMarkdown img');
    await loadedImageBox(image);

    // The width comes from the image data after its load event.
    await expect
      .poll(async () => {
        const box = (await image.boundingBox())!;
        return box.height - box.width / IMAGE_RATIO;
      })
      .toBeCloseTo(0, 0);
  });

  test('Show a Markdown image with a height in percent at the size of its data', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/markdown-height-percent.ipynb`);

    const box = await loadedImageBox(page.locator('.jp-RenderedMarkdown img'));

    expect(box.width).toBeCloseTo(IMAGE_WIDTH, 0);
  });

  test('Show an image with a height in percent at the size of its data in the Markdown preview', async ({
    page,
    tmpPath
  }) => {
    await page.filebrowser.open(
      `${tmpPath}/preview-height-percent.md`,
      'Markdown Preview'
    );

    const box = await loadedImageBox(page.locator('.jp-MarkdownViewer img'));

    expect(box.width).toBeCloseTo(IMAGE_WIDTH, 0);
  });

  test('Show an image with a height in percent at the size of its data in an output view', async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/output-height-percent.ipynb`);
    // Until the notebook loads, its active cell is a placeholder with no outputs
    await expect(
      page.locator('.jp-NotebookPanel .jp-OutputArea-output img')
    ).toBeVisible();
    await page.evaluate(async () => {
      await window.jupyterapp.commands.execute('notebook:create-output-view');
    });

    const box = await loadedImageBox(page.locator('.jp-LinkedOutputView img'));

    expect(box.width).toBeCloseTo(IMAGE_WIDTH, 0);
  });

  test('Let a style sheet set the height of a Markdown image', async ({
    page,
    tmpPath
  }) => {
    // Same specificity as the rule of JupyterLab and later in the document,
    // as the style sheet of an HTML output is.
    await page.addStyleTag({ content: '.gallery img { height: 30px; }' });
    await page.notebook.openByPath(`${tmpPath}/markdown-style.ipynb`);

    const box = await loadedImageBox(page.locator('.jp-RenderedMarkdown img'));

    expect(box.height).toBeCloseTo(30, 0);
  });
});
