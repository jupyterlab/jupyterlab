// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, test } from '@playwright/test';
import { benchmark, galata } from '@jupyterlab/galata';

const tmpPath = 'test-performance-css-variable-scope';
const notebook = 'large-notebook.ipynb';
const cellCount = 300;
const variableCounts = [1, 10, 100, 500];

test.describe('Benchmark - CSS variable scope', () => {
  test.beforeAll(async ({ request }) => {
    const content = galata.newContentsHelper(request);
    const data = galata.Notebook.generateNotebook(cellCount, 'code', [
      'values = [number * 2 for number in range(100)]\n',
      'sum(values)'
    ]);
    await content.uploadContent(
      JSON.stringify(data),
      'text',
      `${tmpPath}/${notebook}`
    );
  });

  test.afterAll(async ({ request }) => {
    const content = galata.newContentsHelper(request);
    await content.deleteDirectory(tmpPath);
  });

  for (let sample = 0; sample < benchmark.nSamples; sample++) {
    test(`measure CSS variable updates - ${sample + 1}`, async ({
      baseURL,
      browserName,
      page
    }, testInfo) => {
      test.setTimeout(180_000);
      await galata.Mock.mockSettings(page, [], {
        ...galata.DEFAULT_SETTINGS,
        '@jupyterlab/notebook-extension:tracker': { windowingMode: 'none' }
      });

      await page.goto(baseURL + '?reset');
      await page.click('#filebrowser >> .jp-BreadCrumbs-home');
      await page.dblclick(`#filebrowser >> text=${tmpPath}`);
      await page.dblclick(`#filebrowser >> text=${notebook}`);
      await expect(page.locator('.jp-Notebook .jp-Cell')).toHaveCount(
        cellCount,
        {
          timeout: 120_000
        }
      );
      await expect(page.locator('.jp-Notebook .cm-editor')).toHaveCount(
        cellCount,
        { timeout: 120_000 }
      );

      // This isolates changing a synthetic inherited property, rather than
      // measuring notebook interactions or the cost of unused variables alone.
      const results = await page.evaluate(
        ({ variableCounts, sample }) => {
          const component = document.createElement('div');
          component.className = 'jp-css-benchmark-component';
          const swatch = document.createElement('div');
          component.appendChild(swatch);
          document.body.appendChild(component);
          const sheet = document.createElement('style');
          document.head.appendChild(sheet);

          const conditions = variableCounts.flatMap(count =>
            (['root', 'component'] as const).map(scope => ({ count, scope }))
          );
          const offset = sample % conditions.length;
          const ordered = conditions
            .slice(offset)
            .concat(conditions.slice(0, offset));
          const results: {
            count: number;
            scope: string;
            time: number;
            initialOpacity: string;
            updatedOpacity: string;
            opacity: string;
          }[] = [];

          for (const { count, scope } of ordered) {
            const target =
              scope === 'root' ? document.documentElement : component;
            // Use more updates for the faster case to reduce timer rounding.
            const updatesPerRound = scope === 'root' ? 10 : 1000;
            const selector =
              scope === 'root' ? ':root' : '.jp-css-benchmark-component';
            const variables = Array.from(
              { length: count },
              (_, i) => `--jp-private-css-benchmark-${i}: 0;`
            ).join('');
            sheet.textContent = `${selector}{${variables}} .jp-css-benchmark-component > div{opacity:var(--jp-private-css-benchmark-0)}`;
            const initialOpacity = getComputedStyle(swatch).opacity;
            target.style.setProperty('--jp-private-css-benchmark-0', '1');
            const updatedOpacity = getComputedStyle(swatch).opacity;
            let opacity = updatedOpacity;
            let elapsed = 0;
            for (let round = 0; round < 3; round++) {
              const start = performance.now();
              for (let i = 0; i < updatesPerRound; i++) {
                target.style.setProperty(
                  '--jp-private-css-benchmark-0',
                  String(i % 2)
                );
                opacity = getComputedStyle(swatch).opacity;
              }
              elapsed = performance.now() - start;
            }
            results.push({
              count,
              scope,
              time: elapsed / updatesPerRound,
              initialOpacity,
              updatedOpacity,
              opacity
            });
            target.style.removeProperty('--jp-private-css-benchmark-0');
          }

          sheet.remove();
          component.remove();
          return results;
        },
        { variableCounts, sample }
      );

      for (const {
        count,
        scope,
        time,
        initialOpacity,
        updatedOpacity,
        opacity
      } of results) {
        expect(initialOpacity).toBe('0');
        expect(updatedOpacity).toBe('1');
        expect(opacity).toBe('1');
        testInfo.attachments.push(
          benchmark.addAttachment({
            nSamples: benchmark.nSamples,
            browser: browserName,
            file: `css-variable-scope-${scope}-${count}`,
            project: testInfo.project.name,
            test: 'update-and-style-read',
            time
          })
        );
      }
    });
  }
});
