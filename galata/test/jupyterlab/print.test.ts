// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, test } from '@jupyterlab/galata';
import * as path from 'path';

test.use({ autoGoto: false });

const fileName = 'simple_notebook.ipynb';

test.describe('Print layout', () => {
  test('Notebook', async ({ page, tmpPath }) => {
    await page.contents.uploadFile(
      path.resolve(__dirname, `./notebooks/${fileName}`),
      `${tmpPath}/${fileName}`
    );
    await page.contents.uploadFile(
      path.resolve(__dirname, './notebooks/WidgetArch.png'),
      `${tmpPath}/WidgetArch.png`
    );

    await page.goto();

    await page.notebook.openByPath(`${tmpPath}/${fileName}`);

    await page.getByText('Python 3 (ipykernel) | Idle').waitFor();

    await page.notebook.run();

    // Keep the print layout available for capture without opening a native dialog.
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printCalled = 'true';
      };
    });
    const nbconvertRequests: string[] = [];
    page.on('request', request => {
      if (request.url().includes('/nbconvert/')) {
        nbconvertRequests.push(request.url());
      }
    });

    await page.keyboard.press('Control+P');
    await expect(page.locator('body')).toHaveAttribute(
      'data-print-called',
      'true'
    );
    const notebook = page.locator('.jp-Notebook.jp-mod-printTarget');
    await expect(notebook).toBeVisible();
    await page.emulateMedia({ media: 'print' });

    try {
      expect(await notebook.screenshot()).toMatchSnapshot(
        'printed-notebook.png'
      );
    } finally {
      await page.evaluate(() => {
        window.dispatchEvent(new Event('afterprint'));
        delete document.body.dataset.printCalled;
      });
      await page.emulateMedia({ media: 'screen' });
    }

    await expect(
      page.locator('.jp-mod-printTarget, .jp-mod-printAncestor')
    ).toHaveCount(0);
    expect(nbconvertRequests).toEqual([]);
  });
});
