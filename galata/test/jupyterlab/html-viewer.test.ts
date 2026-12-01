/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import { expect, galata, test } from '@jupyterlab/galata';
import type { Frame, Page } from '@playwright/test';
import * as path from 'path';

const fileName = 'test.html';
const secondFileName = 'test-2.html';

test.describe('HTML Viewer', () => {
  test.use({ tmpPath: 'test-html-viewer' });

  test.beforeAll(async ({ request, tmpPath }) => {
    const contents = galata.newContentsHelper(request);
    await contents.uploadFile(
      path.resolve(__dirname, `./notebooks/${fileName}`),
      `${tmpPath}/${fileName}`
    );
    await contents.uploadFile(
      path.resolve(__dirname, `./notebooks/${fileName}`),
      `${tmpPath}/${secondFileName}`
    );
  });

  test.beforeEach(async ({ page }) => {
    await page.getByRole('listitem', { name: fileName }).dblclick();
    await page.waitForSelector('iframe[src^="blob:"]', { timeout: 5000 });
  });

  test('should notify links are blocked for untrusted file', async ({
    page
  }) => {
    const frame = await waitForFrame(page, {
      url: url => url.protocol == 'blob:'
    });
    await frame.getByRole('link', { name: 'GitHub' }).hover();

    const warningCount = await frame.evaluate(() => {
      let count = 0;
      for (const link of document.querySelectorAll('a')) {
        count +=
          window.getComputedStyle(link, '::after').content ==
          '"Action disabled as the file is not trusted."'
            ? 1
            : 0;
      }
      return count;
    });

    expect(warningCount).toEqual(1);
  });

  test('should allow links for trusted file', async ({ page }) => {
    const iframe = page.locator('.jp-HTMLViewer iframe').first();
    const untrustedUrl = await iframe.getAttribute('src');
    expect(untrustedUrl).toMatch(/^blob:/);
    await page.getByRole('button', { name: 'Trust HTML' }).click();
    // Changing the iframe sandbox must reload the document even if its source is unchanged.
    await expect.poll(() => iframe.getAttribute('src')).not.toBe(untrustedUrl);
    const frame = await waitForFrame(page, {
      url: url => url.protocol == 'blob:'
    });
    await frame.getByRole('link', { name: 'GitHub' }).hover();

    const warningCount = await frame.evaluate(() => {
      let count = 0;
      for (const link of document.querySelectorAll('a')) {
        count +=
          window.getComputedStyle(link, '::after').content ==
          '"Action disabled as the file is not trusted."'
            ? 1
            : 0;
      }
      return count;
    });

    expect(warningCount).toEqual(0);
  });

  test('should not reload when switching tabs', async ({ page }) => {
    const firstIframe = page.locator('.jp-HTMLViewer iframe').first();
    const initialUrl = await firstIframe.getAttribute('src');
    expect(initialUrl).toMatch(/^blob:/);
    const firstFrame = await waitForFrame(page, {
      url: url => url.protocol == 'blob:'
    });
    await firstFrame.locator('body').evaluate(body => {
      body.dataset.viewerState = 'preserved';
    });

    await page.getByRole('listitem', { name: secondFileName }).dblclick();

    const secondIframe = page.locator('.jp-HTMLViewer iframe').nth(1);
    await expect(secondIframe).toHaveAttribute('src', /^blob:/);

    await page.getByRole('tab', { name: fileName }).click();
    await expect(firstIframe).toBeVisible();

    // Wait for the next frame after the tab is visible, without a fixed delay.
    await firstIframe.evaluate(
      () =>
        new Promise<void>(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        })
    );
    await expect(firstIframe).toHaveAttribute('src', initialUrl!);
    await expect(firstFrame.locator('body')).toHaveAttribute(
      'data-viewer-state',
      'preserved'
    );
  });

  test('should rerender when explicitly refreshed', async ({ page }) => {
    const iframe = page.locator('.jp-HTMLViewer iframe').first();
    const initialUrl = await iframe.getAttribute('src');
    expect(initialUrl).toMatch(/^blob:/);

    await page.getByRole('button', { name: 'Rerender HTML Document' }).click();
    await expect.poll(() => iframe.getAttribute('src')).not.toBe(initialUrl);
  });

  test('should not render before the file is loaded', async ({ page }) => {
    // Hold the file contents back, so that the tab is shown before they arrive.
    await page.route(/\/api\/contents\/.*test-2\.html\?/, async route => {
      await new Promise(resolve => setTimeout(resolve, 500));
      await route.continue();
    });
    await page.getByRole('listitem', { name: secondFileName }).dblclick();

    const iframe = page.locator('.jp-HTMLViewer iframe').nth(1);
    await expect(iframe).toHaveAttribute('src', /^blob:/);
    const firstUrl = await iframe.getAttribute('src');
    await expect(
      iframe.contentFrame().getByRole('link', { name: 'GitHub' })
    ).toBeVisible();
    await expect(iframe).toHaveAttribute('src', firstUrl!);
  });

  test('should resolve relative links against the path of the file', async ({
    page,
    tmpPath
  }) => {
    // URL-decoded, the name of the file is a path outside of its directory.
    const name = '%2E%2E%2F%2E%2E%2Fapi%2Fstatus.html';
    await page.contents.uploadContent(
      '<a href="#">Next</a>',
      'text',
      `${tmpPath}/${encodeURIComponent(name)}`
    );
    await page.filebrowser.open(`${tmpPath}/${name}`);

    const frame = page.locator('.jp-HTMLViewer iframe').last().contentFrame();
    const link = frame.getByRole('link', { name: 'Next' });
    expect(
      await link.evaluate(
        (node: HTMLAnchorElement) => new URL(node.href).pathname
      )
    ).toBe(`/files/${tmpPath}/${encodeURIComponent(name)}`);
  });
});

test.describe('HTML Viewer Trust', () => {
  const trustFileName = 'trust.html';

  test.beforeEach(async ({ page, tmpPath }) => {
    await page.contents.uploadContent(
      '<p>Reviewed</p>',
      'text',
      `${tmpPath}/${trustFileName}`
    );
    await page.filebrowser.open(`${tmpPath}/${trustFileName}`);
    await expect(
      page.frameLocator('.jp-HTMLViewer iframe').getByText('Reviewed')
    ).toBeVisible();

    await page.getByRole('button', { name: 'Trust HTML' }).click();
    await expect(page.locator('.jp-HTMLViewer iframe')).toHaveAttribute(
      'sandbox',
      /allow-scripts/
    );
  });

  test('should keep trust when refreshing an unchanged file', async ({
    page
  }) => {
    const iframe = page.locator('.jp-HTMLViewer iframe');
    const src = await iframe.getAttribute('src');
    await page.getByRole('button', { name: 'Rerender HTML Document' }).click();
    await expect(iframe).not.toHaveAttribute('src', src ?? '');

    await expect(iframe).toHaveAttribute('sandbox', /allow-scripts/);
  });

  test('should revoke trust when refresh loads a changed file', async ({
    page,
    tmpPath
  }) => {
    await page.contents.uploadContent(
      '<p>Replaced</p>',
      'text',
      `${tmpPath}/${trustFileName}`
    );
    await page.getByRole('button', { name: 'Rerender HTML Document' }).click();
    await expect(
      page.frameLocator('.jp-HTMLViewer iframe').getByText('Replaced')
    ).toBeVisible();

    await expect(page.locator('.jp-HTMLViewer iframe')).not.toHaveAttribute(
      'sandbox',
      /allow-scripts/
    );
    await expect(
      page.getByRole('button', { name: 'Trust HTML', exact: true })
    ).toBeVisible();
  });
});

async function waitForFrame(
  page: Page,
  frameSelector: Parameters<Page['frame']>[0]
): Promise<Frame> {
  const loops = 200;
  const pause = 10;
  await expect
    .poll(() => !!page.frame(frameSelector), {
      intervals: [pause],
      timeout: pause * loops
    })
    .toBe(true);
  const frame = page.frame(frameSelector);
  if (!frame) {
    throw Error(`Frame was not found after ${pause * loops}ms`);
  }
  return frame;
}
