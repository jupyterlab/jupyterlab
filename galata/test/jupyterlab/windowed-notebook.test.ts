// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
import { expect, galata, test } from '@jupyterlab/galata';
import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import type { NotebookPanel } from '@jupyterlab/notebook';
import type { Locator } from '@playwright/test';
import * as path from 'path';

const fileName = 'windowed_notebook.ipynb';
const injectionFile = 'css_js_injection.ipynb';

test.use({
  mockSettings: {
    ...galata.DEFAULT_SETTINGS,
    '@jupyterlab/notebook-extension:tracker': {
      ...galata.DEFAULT_SETTINGS['@jupyterlab/notebook-extension:tracker'],
      windowingMode: 'full'
    }
  }
});

test.beforeEach(async ({ page, tmpPath }) => {
  await page.contents.uploadFile(
    path.resolve(__dirname, `../galata/notebooks/${fileName}`),
    `${tmpPath}/${fileName}`
  );
  await page.contents.uploadFile(
    path.resolve(__dirname, `./notebooks/${injectionFile}`),
    `${tmpPath}/${injectionFile}`
  );
});

// The notebook grows as its cells get measured, so the wheels can stop short of the end
async function scrollUntilVisible(page: IJupyterLabPageFixture, cell: Locator) {
  await expect(async () => {
    await page.mouse.wheel(0, 3000);
    await expect(cell).toBeVisible({ timeout: 500 });
  }).toPass();
}

async function getInnerHeight(panel: Locator) {
  return parseInt(
    await panel
      .locator('.jp-WindowedPanel-inner')
      .evaluate(node => (node as HTMLElement).style.height),
    10
  );
}

test('should update displayed cells on resize', async ({ page, tmpPath }) => {
  // Note: this needs many small cells so that they get added during resize changing height.
  const notebookName = '20_empty_cells.ipynb';
  await page.contents.uploadFile(
    path.resolve(__dirname, `notebooks/${notebookName}`),
    `${tmpPath}/${notebookName}`
  );
  await page.notebook.openByPath(`${tmpPath}/${notebookName}`);

  const notebook = await page.notebook.getNotebookInPanelLocator();

  const cell = notebook.locator('.jp-Cell[data-windowed-list-index="10"]');

  // Cell should be visible
  await expect.soft(cell).toBeVisible();

  // Add a new launcher below the notebook
  await page.evaluate(async () => {
    const widget = await window.jupyterapp.commands.execute('launcher:create');
    window.jupyterapp.shell.add(widget, 'main', { mode: 'split-bottom' });
  });

  // The cell should no longer be visible
  await expect.soft(cell).not.toBeVisible();

  // Resize the dock panel, increasing the notebook height/decreasing the launcher height.
  const resizeHandle = page.locator(
    '.lm-DockPanel-handle[data-orientation="vertical"]:visible'
  );
  await resizeHandle.dragTo(page.locator('#jp-main-statusbar'));

  // The cell should be visible again
  await expect.soft(cell).toBeVisible();
});

test('should not update height when hiding', async ({ page, tmpPath }) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);
  const notebook = await page.notebook.getNotebookInPanelLocator();
  let initialHeight = 0;

  // Off-screen cells are rendered when the browser is idle, which updates the
  // estimated height of the notebook; on a busy runner this can take seconds.
  await page.waitForFunction(() => {
    const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    return panel.content.widgets.every(cell => !cell.isPlaceholder());
  });

  // Wait to ensure the rendering logic is stable: poll the inner height
  // every 600ms until two consecutive reads agree
  await expect
    .poll(
      async () => {
        const previousHeight = initialHeight;
        initialHeight = await getInnerHeight(notebook!);
        return initialHeight === previousHeight;
      },
      { intervals: [600], timeout: 6000 }
    )
    .toBe(true);

  expect.soft(initialHeight).toBeGreaterThan(0);

  // Add a new launcher covering the notebook.
  await page.menu.clickMenuItem('File>New Launcher');

  const innerHeight = await getInnerHeight(notebook!);

  expect(innerHeight).toEqual(initialHeight);
});

test('should hide first inactive code cell when scrolling down', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  // Activate >second< cell
  await page.notebook.selectCells(1);
  // Test if the >first< (now inactive) cell gets detached
  const h = await page.notebook.getNotebookInPanelLocator();
  const firstCell = h!.locator('.jp-Cell[data-windowed-list-index="0"]');
  await firstCell.waitFor();

  const bbox = await h!.boundingBox();
  await page.mouse.move(bbox!.x, bbox!.y);
  await Promise.all([
    firstCell.waitFor({ state: 'hidden' }),
    page.mouse.wheel(0, 600)
  ]);

  // Check the content contains only the output
  await expect(firstCell).toHaveText('[16]:local link\n');
});

test('should reattached inactive code cell when scrolling back into the viewport', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  // Activate >second< cell
  await page.notebook.selectCells(1);
  // Test if the >first< (now inactive) cell gets re-attached
  const h = await page.notebook.getNotebookInPanelLocator();
  const firstCell = h!.locator('.jp-Cell[data-windowed-list-index="0"]');
  await firstCell.waitFor();

  const bbox = (await h!.boundingBox())!;
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  await Promise.all([
    firstCell.waitFor({ state: 'hidden' }),
    h!.locator('.jp-MarkdownCell[data-windowed-list-index="6"]').waitFor(),
    page.mouse.wheel(0, 1200)
  ]);

  await Promise.all([
    firstCell.waitFor({ state: 'visible' }),
    page.mouse.wheel(0, -1200)
  ]);

  // Check that the input area is back
  await expect(firstCell.locator('.jp-InputArea')).toHaveCount(1);
});

test('should not detach active code cell input when scrolling down', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  await page.notebook.selectCells(0);
  const h = await page.notebook.getNotebookInPanelLocator();
  const firstCell = h!.locator('.jp-Cell[data-windowed-list-index="0"]');
  await firstCell.waitFor();

  const bbox = (await h!.boundingBox())!;
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  await Promise.all([
    firstCell.waitFor({ state: 'hidden' }),
    page.mouse.wheel(0, 1200)
  ]);

  // Check the input is still defined
  await expect(firstCell.locator('.jp-InputArea')).toHaveCount(1);
});

for (const cellType of ['code', 'markdown']) {
  test(`should scroll back to the active ${cellType} cell on typing`, async ({
    page,
    tmpPath
  }) => {
    await page.notebook.openByPath(`${tmpPath}/${fileName}`);

    await page.notebook.setCellType(0, cellType);
    await page.notebook.enterCellEditingMode(0);
    const h = await page.notebook.getNotebookInPanelLocator();
    const firstCell = h!.locator('.jp-Cell[data-windowed-list-index="0"]');
    await firstCell.waitFor();

    const bbox = (await h!.boundingBox())!;
    await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
    await Promise.all([
      firstCell.waitFor({ state: 'hidden' }),
      page.mouse.wheel(0, 1200)
    ]);

    // Type in the cell
    await page.keyboard.type('TEST', { delay: 150 });

    // Expect the cell to become visible again
    await firstCell.waitFor({ state: 'visible' });

    // Expect the text to populate the cell editor
    const firstCellInput = await page.notebook.getCellInputLocator(0);
    expect(await firstCellInput!.textContent()).toContain('TEST');
  });
}

const scrollOnKeyPressCases: {
  key: string;
  showCell: 'first' | 'second' | 'neither';
  times: number;
  enterEditor: boolean;
}[] = [
  {
    // When pressing arrow down the second cell should become selected.
    key: 'ArrowDown',
    showCell: 'second',
    times: 1,
    enterEditor: false
  },
  {
    // Pressing Alt does not cause any input nor cursor movement so it should
    // not cause any scrolling. This test in particular tests against an easy
    // mistake of force-focusing the active editor which is out of view which
    // can cause partial scrolling in the direction of the editor. Because the
    // scrolling is only partial multiple presses are needed.
    key: 'Alt',
    showCell: 'neither',
    times: 10,
    enterEditor: true
  },
  {
    // Because the cursor starts at the beginning of the first cell, a single
    // press of PageDown should just move the cursor to the end, which should
    // reveal the editor by scrolling to the first cell.
    key: 'PageDown',
    showCell: 'first',
    times: 1,
    enterEditor: true
  },
  {
    // Pressing `PageDown` multiple times should scroll the notebook in a way
    // which hides both cells (even though the first press would reveal them).
    key: 'PageDown',
    showCell: 'neither',
    times: 10,
    enterEditor: true
  }
];
test.describe('Scrolling on keyboard interaction when active editor is above the viewport', () => {
  for (const testCase of scrollOnKeyPressCases) {
    test(`Show ${testCase.showCell} cell on pressing ${testCase.key} ${testCase.times} times`, async ({
      page,
      tmpPath
    }) => {
      await page.notebook.openByPath(`${tmpPath}/${fileName}`);

      // Activate the first cell.
      await page.notebook.selectCells(0);
      const h = await page.notebook.getNotebookInPanelLocator();
      const firstCell = h!.locator('.jp-Cell[data-windowed-list-index="0"]');
      const secondCell = h!.locator('.jp-Cell[data-windowed-list-index="1"]');
      await firstCell.waitFor();
      await secondCell.waitFor();

      if (testCase.enterEditor) {
        await page.notebook.enterCellEditingMode(0);
        // Move cursor in the first cell to the beginning of the source code
        await page.keyboard.press('Home');
      }

      // Position the mouse in the bounding box to allow for scrolling with mouse wheel
      const bbox = (await h!.boundingBox())!;
      await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);

      // Scroll down to hide the first and second cell
      await Promise.all([
        firstCell.waitFor({ state: 'hidden' }),
        secondCell.waitFor({ state: 'hidden' }),
        page.mouse.wheel(0, 1200)
      ]);

      // Press the key as many times as requested
      for (let i = 0; i < testCase.times; i++) {
        await page.keyboard.press(testCase.key);
        // Allow for small delay between pressing keys
        // eslint-disable-next-line playwright/no-wait-for-timeout
        await page.waitForTimeout(100);
      }

      if (testCase.showCell === 'neither') {
        // For negative test case we need to add an explicit timeout to test
        // against the possibility of the scroll happening with a small delay.
        // eslint-disable-next-line playwright/no-wait-for-timeout
        await page.waitForTimeout(400);
        await expect(firstCell).toBeHidden();
        await expect(secondCell).toBeHidden();
      } else {
        const cell = testCase.showCell === 'first' ? firstCell : secondCell;
        // Expect the cell to become visible again.
        await cell.waitFor({ state: 'visible' });
      }
    });
  }
});

test.describe('Scrollback cancellation', () => {
  /**
   * Arm the scrollback anchor: type into the active editor which is above
   * the viewport, which scrolls back to the active cell and keeps the
   * scrollback target armed for the next few seconds (renewed on cell
   * resizes, e.g. those caused by re-rendering of windowed cells).
   */
  const armScrollback = async (
    page: IJupyterLabPageFixture,
    tmpPath: string
  ) => {
    await page.notebook.openByPath(`${tmpPath}/${fileName}`);

    await page.notebook.selectCells(0);
    await page.notebook.enterCellEditingMode(0);
    const notebook = (await page.notebook.getNotebookInPanelLocator())!;
    const firstCell = notebook.locator(
      '.jp-Cell[data-windowed-list-index="0"]'
    );
    const secondCell = notebook.locator(
      '.jp-Cell[data-windowed-list-index="1"]'
    );
    await firstCell.waitFor();
    await secondCell.waitFor();

    // Position the mouse in the bounding box to allow for scrolling with mouse wheel
    const bbox = (await notebook.boundingBox())!;
    await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);

    await scrollAwayWithWheel(page, firstCell, secondCell);

    // Typing scrolls back to the active cell and arms the scrollback anchor.
    await page.keyboard.type('T');
    await firstCell.waitFor({ state: 'visible' });

    return { notebook, firstCell, secondCell };
  };

  /**
   * Scroll down with the wheel until the first and second cell get hidden:
   * the scroll distance performed for a wheel event differs between browsers.
   */
  const scrollAwayWithWheel = async (
    page: IJupyterLabPageFixture,
    firstCell: Locator,
    secondCell: Locator
  ) => {
    await Promise.all([
      firstCell.waitFor({ state: 'hidden' }),
      secondCell.waitFor({ state: 'hidden' }),
      (async () => {
        for (let i = 0; i < 8; i++) {
          await page.mouse.wheel(0, 1200);
          // eslint-disable-next-line playwright/no-wait-for-timeout
          await page.waitForTimeout(150);
          if ((await firstCell.isHidden()) && (await secondCell.isHidden())) {
            return;
          }
        }
      })()
    ]);
  };

  /**
   * Force a resize of a stably rendered cell: this is what triggers the
   * scrollback (an armed anchor scrolls the view back to the active cell
   * on any cell resize, as happens when a cell above streams output).
   */
  const forceCellResize = async (
    page: IJupyterLabPageFixture,
    notebook: Locator
  ) => {
    // Let the windowed rendering settle so the resized cell stays observed.
    // eslint-disable-next-line playwright/no-wait-for-timeout
    await page.waitForTimeout(400);
    await notebook.locator('.jp-WindowedPanel-outer').evaluate(node => {
      const cells = node.querySelectorAll(
        '.jp-WindowedPanel-viewport .jp-Cell'
      );
      const mid = cells[Math.floor(cells.length / 2)] as HTMLElement;
      mid.style.minHeight = `${mid.clientHeight + 300}px`;
    });
  };

  /**
   * Check that the view does not scroll back to the active cell,
   * waiting long enough to cover the delayed scrollback paths
   * (`scrollend` events and their 750 ms fallback timer).
   */
  const expectNoScrollback = async (
    page: IJupyterLabPageFixture,
    firstCell: Locator,
    secondCell: Locator
  ) => {
    // eslint-disable-next-line playwright/no-wait-for-timeout
    await page.waitForTimeout(1000);
    await expect(firstCell).toBeHidden();
    await expect(secondCell).toBeHidden();
  };

  test('should not scroll back to the active cell after scrolling away with the wheel', async ({
    page,
    tmpPath
  }) => {
    const { notebook, firstCell, secondCell } = await armScrollback(
      page,
      tmpPath
    );

    // Scroll away with the wheel; this should cancel the scrollback.
    await scrollAwayWithWheel(page, firstCell, secondCell);

    await forceCellResize(page, notebook);
    await expectNoScrollback(page, firstCell, secondCell);
  });

  test('should not scroll back to the active cell when the scroll was not caused by user input', async ({
    page,
    tmpPath
  }) => {
    const { notebook, firstCell, secondCell } = await armScrollback(
      page,
      tmpPath
    );

    // The table of contents, links to headings and search scroll the
    // notebook directly, as this script does.
    const outer = notebook.locator('.jp-WindowedPanel-outer');
    const scrolled = await outer.evaluate(node => {
      node.scrollTop += 1200;
      return node.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(1000);

    await forceCellResize(page, notebook);
    await expectNoScrollback(page, firstCell, secondCell);
  });
});

test('should detach a markdown code cell when scrolling out of the viewport', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  const h = await page.notebook.getNotebookInPanelLocator();
  const mdCell = h!.locator('.jp-MarkdownCell[data-windowed-list-index="2"]');
  await mdCell.waitFor();

  const bbox = (await h!.boundingBox())!;
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  await Promise.all([
    mdCell.waitFor({ state: 'hidden' }),
    page.mouse.wheel(0, 1200)
  ]);

  let found = true;
  try {
    await mdCell.waitFor({ timeout: 150 });
  } catch (r) {
    found = false;
  }
  expect(found).toEqual(false);
});

test('should reattach a markdown code cell when scrolling back into the viewport', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  const h = await page.notebook.getNotebookInPanelLocator();
  const mdCell = h!.locator('.jp-MarkdownCell[data-windowed-list-index="2"]');
  await mdCell.waitFor();

  const bbox = (await h!.boundingBox())!;
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  await Promise.all([
    mdCell.waitFor({ state: 'hidden' }),
    h!.locator('.jp-MarkdownCell[data-windowed-list-index="6"]').waitFor(),
    page.mouse.wheel(0, 1200)
  ]);

  // Wait for the windowing engine to finish detaching the now-hidden cell
  // eslint-disable-next-line playwright/no-wait-for-timeout
  await page.waitForTimeout(400);

  await page.mouse.wheel(0, -1200);

  await expect(mdCell).toBeVisible();
});

test('should remove all cells including hidden outputs artifacts', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  const h = await page.notebook.getNotebookInPanelLocator();

  const bbox = await h!.boundingBox();
  await page.mouse.move(bbox!.x, bbox!.y);
  await Promise.all([
    h!.locator('.jp-MarkdownCell[data-windowed-list-index="6"]').waitFor(),
    page.mouse.wheel(0, 1200)
  ]);

  // Select all cells
  await page.keyboard.press('Control+a');
  // Delete all cells
  await page.keyboard.press('d');
  await page.keyboard.press('d');

  // Check that the notebook only contains one cell
  await expect(h!.locator('.jp-WindowedPanel-inner')!).toHaveText('[ ]:');

  // Check there are no hidden cells
  let found = true;
  try {
    await h!.locator('.jp-Cell').waitFor({ state: 'hidden', timeout: 150 });
  } catch (r) {
    found = false;
  }
  expect(found).toEqual(false);
});

test('should display cells below on scrolling after inserting a cell on top', async ({
  page,
  tmpPath
}) => {
  // Regression test against "disappearing cells" issue:
  // https://github.com/jupyterlab/jupyterlab/issues/16978
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  const notebook = (await page.notebook.getNotebookInPanelLocator())!;
  const firstCell = notebook.locator('.jp-Cell[data-windowed-list-index="1"]');
  const lastCell = notebook.locator('.jp-Cell[data-windowed-list-index="18"]');
  await firstCell.waitFor();
  // Background rendering attaches cells for a frame while it measures them
  await page.waitForFunction(() => {
    const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    return panel.content.widgets.every(cell => !cell.isPlaceholder());
  });

  const bbox = (await notebook.boundingBox())!;

  // Position cursor in the center of the notebook for reliable scrolling
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  // Needs to be two separate mouse wheel events.
  await page.mouse.wheel(0, 3000);
  await page.mouse.wheel(0, 3000);
  await scrollUntilVisible(page, lastCell);

  // Scroll down to reveal last cell to ensure these all items have been measured...
  await Promise.all([
    firstCell.waitFor({ state: 'hidden' }),
    lastCell.waitFor()
  ]);

  await page.mouse.wheel(0, -3000);
  await page.mouse.wheel(0, -3000);

  // ...then scroll back up and select first cell.
  await Promise.all([
    lastCell.waitFor({ state: 'hidden' }),
    firstCell.waitFor()
  ]);
  await page.notebook.selectCells(0);

  // Insert cell below.
  await page.keyboard.press('b');

  // Position cursor in the center of the notebook for reliable scrolling
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  await page.mouse.wheel(0, 3000);
  await page.mouse.wheel(0, 3000);
  await scrollUntilVisible(page, lastCell);

  // Scroll down again.
  await Promise.all([
    firstCell.waitFor({ state: 'hidden' }),
    lastCell.waitFor()
  ]);
  await expect(lastCell).toBeVisible();
});

test('should show the next heading after collapsing a long section', async ({
  page,
  tmpPath
}) => {
  const notebookName = 'two_sections.ipynb';
  const cells = ['A', 'B'].flatMap(section => [
    galata.Notebook.makeCell({
      cell_type: 'markdown',
      source: [`# Section ${section}`]
    }),
    ...Array.from({ length: 30 }, (_, i) =>
      galata.Notebook.makeCell({ cell_type: 'code', source: [`x = ${i}`] })
    )
  ]);
  await page.contents.uploadContent(
    JSON.stringify(galata.Notebook.makeNotebook(cells)),
    'text',
    `${tmpPath}/${notebookName}`
  );
  await page.notebook.openByPath(`${tmpPath}/${notebookName}`);
  // Code cells rendered on idle time stay in the DOM with `display: none`
  await page.waitForFunction(() => {
    const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    return panel.content.widgets.every(cell => !cell.isPlaceholder());
  });

  const notebook = (await page.notebook.getNotebookInPanelLocator())!;
  const firstHeading = notebook.locator(
    '.jp-Cell[data-windowed-list-index="0"]'
  );
  await firstHeading.hover();
  await firstHeading.locator('.jp-collapseHeadingButton').click();

  await expect(
    notebook.locator('.jp-Cell[data-windowed-list-index="31"]')
  ).toBeInViewport();
});

test('should not scroll back to a newly inserted cell when scrolling away', async ({
  page,
  tmpPath
}) => {
  // Regression test against the windowing snapback issue:
  // https://github.com/jupyterlab/jupyterlab/issues/20373
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  const notebook = (await page.notebook.getNotebookInPanelLocator())!;
  const firstCell = notebook.locator('.jp-Cell[data-windowed-list-index="1"]');
  const lastCell = notebook.locator('.jp-Cell[data-windowed-list-index="18"]');
  await firstCell.waitFor();

  // Select the first cell and insert a new cell below it.
  await page.notebook.selectCells(0);
  await page.keyboard.press('b');
  const newCell = notebook.locator('.jp-Cell[data-windowed-list-index="1"]');
  await expect(newCell).toHaveClass(/jp-mod-active/);

  const bbox = (await notebook.boundingBox())!;

  // Position cursor in the center of the notebook for reliable scrolling
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  // Immediately scroll away from the new cell, towards cells that have
  // never been rendered, so their measured sizes differ from estimates.
  // One wheel event only: a second one would undo a scroll back.
  await page.mouse.wheel(0, 3000);

  // Allow time for a late resize-driven scrollback to fire, if any.
  // eslint-disable-next-line playwright/no-wait-for-timeout
  await page.waitForTimeout(500);

  // The view must stay where the user scrolled, not snap back to the
  // newly inserted cell.
  await expect(newCell).toBeHidden();
  await expect(lastCell).toBeVisible();
});

test('should center on next cell after rendering markdown cell and advancing', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);
  const mdCell = page.locator('.jp-MarkdownCell[data-windowed-list-index="2"]');
  const thirdCell = page.locator('.jp-CodeCell[data-windowed-list-index="3"]');
  const fourthCell = page.locator('.jp-RawCell[data-windowed-list-index="4"]');

  await page
    .locator('.jp-Notebook-ExecutionIndicator[data-status="idle"]')
    .waitFor();

  // Un-render by keys, as a click on a partly hidden cell centers it in Firefox
  await page.notebook.selectCells(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  // The next cells should not be (significantly) visible (yet)
  await expect.soft(thirdCell).not.toBeInViewport({ ratio: 0.1 });
  await expect.soft(fourthCell).not.toBeInViewport();

  // Render current (markdown) cell and advance
  await page.keyboard.press('Shift+Enter');

  // The notebook should advance to next (third) cell and make it fully visible
  await expect(thirdCell).toBeInViewport({ ratio: 1 });

  // Because the third cell is not larger than the notebook viewport,
  // the surrounding cells should be visible after it got centered:
  // - the previous cell should still be visible
  await expect(mdCell).toBeInViewport({ ratio: 1 });
  // - the next cell should now be visible too
  await expect(fourthCell).toBeInViewport({ ratio: 1 });
});

test('should rendered injected styles of out-of-viewport cells', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${injectionFile}`);
  expect(await page.notebook.trust()).toBe(true);

  // Check the cell is out of the viewport
  await expect
    .soft(page.locator('.jp-Cell[data-windowed-list-index="4"]'))
    .not.toBeVisible();

  await page.waitForFunction(() => {
    const cell = document.querySelector('.jp-Notebook-cell');
    if (cell) {
      return (
        window.getComputedStyle(cell, '::after').content ==
        '"CSS ::after element"'
      );
    } else {
      return false;
    }
  });

  const afterCellCount = await page.evaluate(() => {
    let count = 0;
    for (const cell of document.querySelectorAll('.jp-Notebook-cell')) {
      count +=
        window.getComputedStyle(cell, '::after').content ==
        '"CSS ::after element"'
          ? 1
          : 0;
    }
    return count;
  });

  expect(afterCellCount).toBeGreaterThan(1);
});

test('should rendered injected HTML scripts of out-of-viewport cells', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${injectionFile}`);
  expect(await page.notebook.trust()).toBe(true);

  // Check the cell is out of the viewport
  await expect
    .soft(page.locator('.jp-Cell[data-windowed-list-index="4"]'))
    .not.toBeVisible();

  // Use waitFor with function to avoid race condition with setInterval removal
  await page.waitForFunction(
    () => {
      return document.querySelectorAll('[data-origin="html"]').length > 1;
    },
    { timeout: 2000 }
  );
});

test('should rendered injected JavaScript snippets of out-of-viewport cells', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${injectionFile}`);
  expect(await page.notebook.trust()).toBe(true);

  // Check the cell is out of the viewport
  await expect
    .soft(page.locator('.jp-Cell[data-windowed-list-index="4"]'))
    .not.toBeVisible();

  // Use waitFor with function to avoid race condition with setTimeout removal
  await page.waitForFunction(
    () => {
      return document.querySelectorAll('[data-origin="javascript"]').length > 1;
    },
    { timeout: 2000 }
  );
});

/**
 * Scroll the notebook back to its first cell with the mouse wheel.
 */
async function scrollToTop(page: IJupyterLabPageFixture) {
  const notebook = (await page.notebook.getNotebookInPanelLocator())!;
  const bbox = (await notebook.boundingBox())!;
  await page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  await Promise.all([
    notebook.locator('.jp-Cell[data-windowed-list-index="0"]').waitFor(),
    page.mouse.wheel(0, -10000)
  ]);
}

test('should navigate to a search hit in a out-of-viewport cell', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);

  // Open search box
  await page.keyboard.press('Control+f');

  await page.getByPlaceholder('Find').fill('IFrame');
  await page.getByText('1/2').waitFor();
  // Typing a query scrolls to its first match
  await scrollToTop(page);
  await expect
    .soft(page.locator('.jp-Cell[data-windowed-list-index="11"]'))
    .not.toBeVisible();

  await page.getByRole('button', { name: 'Next Match (Ctrl+G)' }).click();

  await page.locator('.jp-Cell[data-windowed-list-index="11"]').waitFor();
  await expect
    .soft(page.locator('.jp-Cell[data-windowed-list-index="11"]'))
    .toContainText('IFrame');

  await page.getByPlaceholder('Find').fill('Final');
  await page.getByText('1/1').waitFor();
  await scrollToTop(page);
  await expect
    .soft(page.locator('.jp-Cell[data-windowed-list-index="18"]'))
    .not.toBeVisible();

  await page
    .getByRole('button', { name: 'Previous Match (Ctrl+Shift+G)' })
    .click();

  await page.locator('.jp-Cell[data-windowed-list-index="18"]').waitFor();
  await expect(
    page.locator('.jp-Cell[data-windowed-list-index="18"]')
  ).toContainText('Final');
});

test('should align items with start and end in full windowing mode', async ({
  page,
  tmpPath
}) => {
  await page.notebook.openByPath(`${tmpPath}/${fileName}`);
  const notebookLocator = (await page.notebook.getNotebookInPanelLocator())!;

  const lastIndex = await page.evaluate(() => {
    const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    return panel.content.widgets.length - 1;
  });

  await page.evaluate(async idx => {
    const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    await panel.content.scrollToItem(idx, 'start', 0);
  }, lastIndex);
  await page
    .locator(`.jp-Cell[data-windowed-list-index="${lastIndex}"]`)
    .waitFor();

  await expect(async () => {
    const { cellTop, outerTop } = await notebookLocator.evaluate(
      (node, idx) => {
        const outer = node.querySelector('.jp-WindowedPanel-outer')!;
        const cell = node.querySelector(
          `.jp-Cell[data-windowed-list-index="${idx}"]`
        )!;
        return {
          cellTop: cell.getBoundingClientRect().top,
          outerTop: outer.getBoundingClientRect().top
        };
      },
      lastIndex
    );
    expect(Math.abs(cellTop - outerTop)).toBeLessThanOrEqual(2);
  }).toPass();

  await page.evaluate(async idx => {
    const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    await panel.content.scrollToItem(idx, 'start');
  }, lastIndex);

  await expect(async () => {
    const { cellTop, cellBottom, outerTop, outerBottom } =
      await notebookLocator.evaluate((node, idx) => {
        const outer = node.querySelector('.jp-WindowedPanel-outer')!;
        const cell = node.querySelector(
          `.jp-Cell[data-windowed-list-index="${idx}"]`
        )!;
        const outerRect = outer.getBoundingClientRect();
        const cellRect = cell.getBoundingClientRect();
        return {
          cellTop: cellRect.top,
          cellBottom: cellRect.bottom,
          outerTop: outerRect.top,
          outerBottom: outerRect.bottom
        };
      }, lastIndex);
    expect(cellTop).toBeGreaterThan(outerTop);
    expect(cellBottom).toBeLessThanOrEqual(outerBottom + 1);
  }).toPass();

  await page.evaluate(async () => {
    const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    await panel.content.scrollToItem(0, 'end');
  });
  await page.locator('.jp-Cell[data-windowed-list-index="0"]').waitFor();

  await expect(async () => {
    const { cellTop, outerTop } = await notebookLocator.evaluate(node => {
      const outer = node.querySelector('.jp-WindowedPanel-outer')!;
      const cell = node.querySelector(
        '.jp-Cell[data-windowed-list-index="0"]'
      )!;
      return {
        cellTop: cell.getBoundingClientRect().top,
        outerTop: outer.getBoundingClientRect().top
      };
    });
    expect(cellTop).toBeGreaterThanOrEqual(outerTop);
  }).toPass();
});
