// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, test } from '@jupyterlab/galata';

const THEME_CSS_MARKER = 'jpMermaidTestThemeCss';
const FONT_MARKER = 'JpMermaidTestFont';
const PRIMARY_COLOR = '#0a0b0c';

const CONFIG = {
  theme: 'base',
  themeVariables: { primaryColor: PRIMARY_COLOR },
  themeCSS: `.${THEME_CSS_MARKER} { stroke-width: 3px; }`,
  fontFamily: FONT_MARKER
};

const DIAGRAM = 'flowchart LR\n  A --> B';

const CASES: Record<string, string> = {
  'init directive': `%%{init: ${JSON.stringify(CONFIG)}}%%\n${DIAGRAM}`,
  'front matter': `---\nconfig:\n${Object.entries(CONFIG)
    .map(([key, value]) => `  ${key}: ${JSON.stringify(value)}`)
    .join('\n')}\n---\n${DIAGRAM}`
};

const UNSAFE_DIAGRAM = `%%{init: ${JSON.stringify({
  themeVariables: { radar: { axisColor: 'red{' } }
})}}%%\n${DIAGRAM}`;

// Mermaid's CSS compiler and browsers read these font sizes differently, so
// that the rules after them apply to the whole page.
const UNSCOPED_CASES: Record<string, string | string[]> = {
  'an unclosed url()': '16px url(',
  'a comment in parentheses': ['16px (/*(*/)']
};

const UNSCOPED_DIAGRAMS = Object.values(UNSCOPED_CASES).map(fontSize => {
  const config = { theme: 'base', themeVariables: { fontSize } };
  return `%%{init: ${JSON.stringify(config)}}%%\n${DIAGRAM}`;
});

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

const fileName = 'mermaid-diagram-config.ipynb';

test.describe('Mermaid diagram configuration', () => {
  test.beforeEach(async ({ page, tmpPath }) => {
    const notebook = {
      cells: [
        ...Object.values(CASES),
        UNSAFE_DIAGRAM,
        ...UNSCOPED_DIAGRAMS
      ].map(diagram => ({
        cell_type: 'markdown',
        metadata: {},
        source: '```mermaid\n' + diagram + '\n```'
      })),
      metadata: {},
      nbformat: 4,
      nbformat_minor: 4
    };
    await page.contents.uploadContent(
      JSON.stringify(notebook),
      'text',
      `${tmpPath}/${fileName}`
    );
    await page.notebook.openByPath(`${tmpPath}/${fileName}`);
  });

  Object.keys(CASES).forEach((name, index) => {
    test(`should ignore CSS options set in the ${name}`, async ({ page }) => {
      const img = page.locator(
        `.jp-Cell:nth-child(${index + 1}) .jp-RenderedMermaid img`
      );
      await img.waitFor();
      const src = (await img.getAttribute('src')) ?? '';
      const svg = decodeURIComponent(src.replace(/^data:image\/svg\+xml,/, ''));

      expect(svg).toContain('aria-roledescription="flowchart-v2"');
      expect(svg).toContain(PRIMARY_COLOR);
      expect(svg).not.toContain(THEME_CSS_MARKER);
      expect(svg).not.toContain(FONT_MARKER);
    });
  });

  test('should not render a diagram with a brace in its configuration', async ({
    page
  }) => {
    const output = page.locator(
      `.jp-Cell:nth-child(${Object.keys(CASES).length + 1}) .jp-RenderedMermaid`
    );
    await expect(output.locator('details > pre')).toHaveText(
      /must not contain/
    );
    await expect(output.locator('img')).toHaveCount(0);
  });

  Object.keys(UNSCOPED_CASES).forEach((name, index) => {
    test(`should not render a diagram that styles the page with ${name}`, async ({
      page
    }) => {
      const cell = Object.keys(CASES).length + 2 + index;
      const output = page.locator(
        `.jp-Cell:nth-child(${cell}) .jp-RenderedMermaid`
      );
      await expect(output.locator('details > pre')).toHaveText(
        /must not apply outside/
      );
      await expect(output.locator('img')).toHaveCount(0);
    });
  });
});

test('should draw a diagram with a lazy image in a label', async ({
  page,
  tmpPath
}) => {
  const image = `<img src='${PNG}' loading='lazy' width='40' height='40'>`;
  const notebook = {
    cells: [
      {
        cell_type: 'markdown',
        metadata: {},
        source: '```mermaid\nflowchart LR\n  A["' + image + '"] --> B\n```'
      }
    ],
    metadata: {},
    nbformat: 4,
    nbformat_minor: 4
  };
  await page.contents.uploadContent(
    JSON.stringify(notebook),
    'text',
    `${tmpPath}/mermaid-lazy-image.ipynb`
  );
  await page.notebook.openByPath(`${tmpPath}/mermaid-lazy-image.ipynb`);

  await expect(page.locator('.jp-RenderedMermaid img')).toHaveCount(1);
});
