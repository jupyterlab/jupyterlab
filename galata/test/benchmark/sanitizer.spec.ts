// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, test } from '@playwright/test';
import { benchmark } from '@jupyterlab/galata';

/**
 * This benchmark measures the time from an HTML string to sanitized nodes in the
 * page, with `sanitize-html` (`legacy`) and with the browser Sanitizer API
 * (`native`). A sample sanitizes and inserts all the texts of a scenario.
 */

const ROWS = 1000;
const COLUMNS = 20;
const OUTPUTS = 1000;

function range<T>(length: number, fn: (index: number) => T): T[] {
  return Array.from({ length }, (_, index) => fn(index));
}

function table(attributes: (cell: number) => string): string {
  const head = range(COLUMNS, column => `<th>c${column}</th>`).join('');
  const body = range(ROWS, row => {
    const cells = range(COLUMNS, column => {
      const cell = row * COLUMNS + column;
      return `<td${attributes(cell)}>${(cell / 7).toFixed(3)}</td>`;
    });
    return `<tr><th>${row}</th>${cells.join('')}</tr>`;
  }).join('\n');
  return `<table border="1" class="dataframe"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function style(color: number): string {
  const hex = color.toString(16).padStart(6, '0');
  return ` style="background-color: #${hex}; color: #000000"`;
}

/**
 * Rendered Markdown of about 50 KB.
 */
const MARKDOWN = range(
  50,
  section => `<h2 id="Section-${section}">Section ${section}<a class="jp-InternalAnchorLink" href="#Section-${section}" target="_self">¶</a></h2>
<p>Some <strong>bold</strong> and <em>emphasized</em> text with <code>inline code</code> and a <a href="https://example.com/${section}" target="_blank" rel="noopener">link</a>. It continues for a while, so that the paragraph has a realistic length.</p>
<ul>
<li>first item with <code>code</code></li>
<li>second item<ul>
<li>nested item</li>
</ul>
</li>
</ul>
<pre><code class="cm-s-jupyter language-python"><span class="cm-keyword">def</span> <span class="cm-def">f</span>(<span class="cm-variable">x</span>):
    <span class="cm-keyword">return</span> <span class="cm-variable">x</span> <span class="cm-operator">+</span> <span class="cm-number">1</span>
</code></pre>
<table>
<thead><tr><th>a</th><th align="right">b</th></tr></thead>
<tbody><tr><td>1</td><td align="right">2</td></tr></tbody>
</table>
`
).join('');

const SCENARIOS: Record<string, string[]> = {
  table: [table(() => '')],
  'table-repeated-style': [table(() => style(0xf7fbff))],
  'table-unique-styles': [table(cell => style(cell * 811))],
  markdown: [MARKDOWN],
  outputs: range(
    OUTPUTS,
    index =>
      `<b>Run ${index}</b> <a href="https://example.com/${index}">log</a>`
  ),
  // The worst case for the names that the native engine collects.
  'outputs-unknown-names': range(
    OUTPUTS,
    index => `<b>Run ${index}</b> std::vector<type${index}> v`
  )
};

test.describe('Benchmark - Sanitizer', () => {
  for (const [name, html] of Object.entries(SCENARIOS)) {
    test(`measure ${name}`, async ({
      baseURL,
      browserName,
      page
    }, testInfo) => {
      test.setTimeout(300_000);
      await page.goto(baseURL + '?reset');
      await page.waitForFunction(() =>
        window.galata?.app?.commands.hasCommand('docmanager:open')
      );

      const { engines, times } = await page.evaluate(
        async ({ html, nSamples }) => {
          const live = (await window.galata.getPlugin(
            '@jupyterlab/apputils-extension:sanitizer' as any
          )) as any;
          const native = new live.constructor();
          const legacy = new live.constructor();
          legacy.setEngine('legacy');
          const engines = [native.engine, legacy.engine];
          const root = document.createElement('div');
          root.hidden = true;
          document.body.append(root);

          const measure = async (sanitizer: any) => {
            const hosts = html.map(() => document.createElement('div'));
            root.replaceChildren(...hosts);
            await new Promise(resolve => setTimeout(resolve, 20));
            const start = performance.now();
            html.forEach((text, index) => {
              hosts[index].append(sanitizer.sanitizeToFragment(text));
            });
            return performance.now() - start;
          };

          const times: { native: number; legacy: number }[] = [];
          // The first samples warm up the code and the caches.
          for (let sample = -3; sample < nSamples; sample++) {
            const time = {
              native: await measure(native),
              legacy: await measure(legacy)
            };
            if (sample >= 0) {
              times.push(time);
            }
          }
          root.remove();
          return { engines, times };
        },
        { html, nSamples: benchmark.nSamples }
      );
      expect(engines).toEqual(['native', 'legacy']);

      for (const sample of times) {
        for (const [engine, time] of Object.entries(sample)) {
          testInfo.attachments.push(
            benchmark.addAttachment({
              nSamples: benchmark.nSamples,
              browser: browserName,
              file: `sanitizer-${name}`,
              project: testInfo.project.name,
              test: engine,
              time
            })
          );
        }
      }
    });
  }
});
