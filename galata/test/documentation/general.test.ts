// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { expect, galata, test } from '@jupyterlab/galata';
import type { NotebookPanel } from '@jupyterlab/notebook';
import path from 'path';
import {
  ensureMathTypeset,
  filterContent,
  freeezeKernelIds,
  generateArrow,
  positionMouse,
  positionMouseOver
} from './utils';

test.use({
  autoGoto: false,
  mockState: galata.DEFAULT_DOCUMENTATION_STATE,
  viewport: { height: 720, width: 1280 },
  mockSettings: {
    ...galata.DEFAULT_SETTINGS,
    '@jupyterlab/console-extension:tracker': {
      // Do not show IPython banner as it includes variable elements,
      // see https://github.com/jupyterlab/jupyterlab/issues/18552
      // once https://github.com/ipython/ipython/pull/15144 is released
      // we can use SOURCE_DATE_EPOCH env variable instead
      showBanner: false
    },
    // Comm messages go to a kernel subshell by default, so an ipywidgets
    // callback can run on that thread while the main shell is still executing
    // cells. Both then use matplotlib's global pyplot state, and the Lorenz
    // figure is captured while it is still being drawn. Keeping comms on the
    // main shell makes the output deterministic.
    '@jupyterlab/apputils-extension:kernels-settings': {
      commsOverSubshells: 'disabled'
    }
  }
});

test.describe('General', () => {
  const COMMON_TOOLS_CELL_ID = 'right-sidebar-common-tools-cell';

  test('Welcome', async ({ page }) => {
    await galata.Mock.freezeContentLastModified(page, filterContent);
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    // README.md in preview
    await page.filebrowser.open('README.md', 'Markdown Preview');

    await page.notebook.openByPath('notebooks/Lorenz.ipynb');

    // Force the Lorenz equations to typeset at their correct size while the
    // notebook is still the active tab. Otherwise MathJax can render them too
    // small (see `ensureMathTypeset`), which shifts the cells below by a
    // sub-pixel and makes the code cell screenshot flaky by one row.
    await ensureMathTypeset(page);

    await page.evaluate(() => document.fonts.load('12px "DejaVu Mono"'));
    await page.menu.clickMenuItem('File>New>Terminal');
    await page.terminal.setTitle('Terminal 1');

    await page.menu.clickMenuItem('File>New>Console');
    await page.click('button:has-text("Select")');

    await page.notebook.open('Data.ipynb');

    await page.filebrowser.open('lorenz.py');

    await page.activity.activateTab('Lorenz.ipynb');

    // Wait for the debugger bug icon to settle.
    // This needs to be before running any cells/switching to a different panel.
    // We need to fix it cleanely later but for now let's make tests less flaky,
    // and if it has to fail, fail fast (after 10 seconds, not 1 minute).
    const panel = (await page.activity.getPanelLocator('Lorenz.ipynb'))!;
    await panel
      .locator('.jp-DebuggerBugButton[aria-disabled="false"]')
      .waitFor({ timeout: 10000 });

    await page.notebook.run();

    const cell = page.locator(
      '[aria-label="Code Cell Content with Output"] >> text=interactive(solve_lorenz'
    );

    // Enforce position of the cell we are after by moving up
    // and down to invoke cell/viewport alignment logic.
    await cell.click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');

    await cell.click();
    await page.keyboard.press('ContextMenu');
    await page.click('text=Create New View for Cell Output');

    // Emulate drag and drop
    const viewerHandle = page.locator(
      '.lm-TabBar-tabLabel:text-is("lorenz.py")'
    );
    await page.activity.activateTab('lorenz.py');
    const viewerBBox = await viewerHandle.boundingBox();

    await page.mouse.move(
      viewerBBox.x + 0.5 * viewerBBox.width,
      viewerBBox.y + 0.5 * viewerBBox.height
    );
    await page.mouse.down();
    await page.mouse.move(viewerBBox.x + 0.5 * viewerBBox.width, 600);
    await page.mouse.up();

    // The file browser selects lorenz.py only after refreshing its listing.
    await expect(
      page.locator(
        '.jp-DirListing-item.jp-mod-selected .jp-DirListing-itemText'
      )
    ).toHaveText('lorenz.py');

    expect(await page.screenshot()).toMatchSnapshot('jupyterlab.png');
  });

  test('Left Sidebar', async ({ page }) => {
    await galata.Mock.freezeContentLastModified(page, filterContent);
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    await page.filebrowser.openDirectory('data');
    // Wait for the `data` folder to load to have something to blur
    await page.locator('text=1024px').waitFor();

    await page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
    });

    expect
      .soft(
        await page.screenshot({
          clip: { y: 31, x: 0, width: 283, height: 400 }
        })
      )
      .toMatchSnapshot('interface_left.png');

    await page.sidebar.openTab('jp-running-sessions');
    await page.click('[aria-label="Open Tabs Section"]', {
      button: 'right',
      position: { x: 10, y: 10 }
    });
    expect(
      await page.screenshot({ clip: { y: 31, x: 0, width: 330, height: 400 } })
    ).toMatchSnapshot('sidebar_context_menu.png');
  });

  test('Right Sidebar', async ({ page, tmpPath }) => {
    await page.goto(`tree/${tmpPath}`);
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.notebook.createNew();
    // Give the initial cell a deterministic ID so the Common Tools
    // property inspector metadata is stable in the screenshot.
    await page.evaluate(cellId => {
      const notebookPanel = window.galata.app.shell
        .currentWidget as NotebookPanel;
      const notebook = notebookPanel.content;
      const activeCell = notebook.activeCell;
      const activeCellIndex = notebook.activeCellIndex;

      if (!notebookPanel.model || !activeCell || activeCellIndex < 0) {
        throw new Error(
          'No active cell available for Common Tools screenshot.'
        );
      }

      const cellJSON = activeCell.model.toJSON();
      const sharedModel = notebookPanel.model.sharedModel;
      sharedModel.transact(() => {
        sharedModel.deleteCell(activeCellIndex);
        sharedModel.insertCell(activeCellIndex, {
          ...cellJSON,
          id: cellId
        });
      });
      notebook.activeCellIndex = activeCellIndex;
    }, COMMON_TOOLS_CELL_ID);
    await page.waitForFunction(cellId => {
      const notebookPanel = window.galata.app.shell
        .currentWidget as NotebookPanel;
      return notebookPanel.content.activeCell?.model.id === cellId;
    }, COMMON_TOOLS_CELL_ID);
    await page.sidebar.openTab('jp-property-inspector');
    await page.sidebar.setWidth(251, 'right');

    expect
      .soft(
        await page.screenshot({
          clip: { y: 32, x: 997, width: 283, height: 400 }
        })
      )
      .toMatchSnapshot('interface_right.png');

    await page.click('.jp-PropertyInspector >> text=Common Tools');

    // Settling the kernel before the snapshot: `language_info` and `kernelspec`
    // are written to the notebook metadata when it resolves, and each write
    // rebuilds the form below.
    await page.getByText('Python 3 (ipykernel) | Idle').waitFor();

    // Asserted positively: `not.toBeEmpty()` also passes when the element is
    // missing altogether.
    await expect(page.locator('.jp-ActiveCellTool .jp-InputPrompt')).toHaveText(
      '[ ]:'
    );
    await expect(
      page.locator('.jp-ActiveCellTool .jp-InputPrompt')
    ).not.toHaveClass(/lm-mod-hidden/);

    expect
      .soft(
        await page.screenshot({
          clip: { y: 32, x: 997, width: 283, height: 400 }
        })
      )
      .toMatchSnapshot('interface_right_common.png');

    // Expect the 'Raw NbConvert Format' field to be displayed only on raw cells
    await expect(
      page.locator(
        '.jp-NotebookTools-tool .jp-FormGroup-fieldLabel:text("Raw NBConvert Format")'
      )
    ).toHaveCount(0);
    await page.notebook.addCell('raw', 'Raw cell');
    await expect(
      page.locator(
        '.jp-NotebookTools-tool .jp-FormGroup-fieldLabel:text("Raw NBConvert Format")'
      )
    ).toHaveCount(1);

    // Open Advanced tools and get metadata content
    await page.click('.jp-PropertyInspector >> text=Advanced Tools');
    await expect(
      page.locator('.jp-MetadataForm .jp-MetadataEditorTool')
    ).toHaveCount(2);
    const cellMetadata = await page
      .locator('.jp-MetadataForm .jp-MetadataEditorTool')
      .first()
      .textContent();
    const notebookMetadata = await page
      .locator('.jp-MetadataForm .jp-MetadataEditorTool')
      .last()
      .textContent();
    // Opening Common Tools does not write default metadata into the cell.
    expect(cellMetadata).not.toContain('"tags"');
    expect(notebookMetadata).not.toContain('"base_numbering"');

    // Expect adding tag is reflected in CellMetadataEditor
    await page.click('.jp-CellTags .jp-CellTags-Add');
    await page.keyboard.type('test-tag');
    await page.keyboard.press('Enter');
    await expect(
      page.locator('.jp-CellTags .jp-CellTags-Holder span').first()
    ).toHaveText('test-tag');

    const newCellMetadata = (
      await page
        .locator('.jp-MetadataForm .jp-MetadataEditorTool')
        .first()
        .textContent()
    )?.replace(/\s/g, '');
    expect(newCellMetadata).toContain('"tags":["test-tag"]');

    // Expect modifying 'toc base number' value is reflected in NotebookMetadataEditor
    await page
      .locator('.jp-MetadataForm input[label="Table of content - Base number"]')
      .fill('3');
    const newNotebookMetadata = (
      await page
        .locator('.jp-MetadataForm .jp-MetadataEditorTool')
        .last()
        .textContent()
    )?.replace(/\s/g, '');
    expect(newNotebookMetadata).toContain('"base_numbering":3');

    // Expect modifying cell metadata from advanced tools
    await page
      .locator('.jp-MetadataForm .jp-MetadataEditorTool')
      .first()
      .locator('.cm-line', { hasText: 'test-tag' })
      .click();
    await page.keyboard.press('End');
    await page.keyboard.type(',"newtest-tag"');
    const modifiedCellMetadata = (
      await page
        .locator('.jp-MetadataForm .jp-MetadataEditorTool')
        .first()
        .textContent()
    )?.replace(/\s/g, '');
    expect(modifiedCellMetadata).toContain('"tags":["test-tag","newtest-tag"]');
    expect
      .soft(
        await page.screenshot({
          clip: { y: 340, x: 997, width: 283, height: 660 }
        })
      )
      .toMatchSnapshot('interface_right_advanced.png');

    // Test the active cell widget
    const activeCellPreview = page.locator(
      '.jp-ActiveCellTool .jp-ActiveCellTool-Content pre'
    );
    const activeCellPrompt = page.locator('.jp-ActiveCellTool .jp-InputPrompt');

    await expect(activeCellPreview).toHaveText('Raw cell');
    await expect(activeCellPrompt).toHaveClass(/lm-mod-hidden/);
    await (await page.notebook.getCellInputLocator(1))?.click();
    await page.keyboard.type(' content');
    await expect(activeCellPreview).toHaveText('Raw cell content');

    await page.notebook.addCell('code', 'print("test")');
    await expect(activeCellPreview).toHaveText('print("test")');
    await expect(activeCellPrompt).not.toHaveClass(/lm-mod-hidden/);
    await expect(activeCellPrompt).toHaveText('[ ]:');

    await page.notebook.selectCells(1);
    await expect(activeCellPrompt).toHaveClass(/lm-mod-hidden/);

    await page.notebook.selectCells(2);
    await expect(activeCellPrompt).not.toHaveClass(/lm-mod-hidden/);
    await expect(activeCellPrompt).toHaveText('[ ]:');

    await page.notebook.runCell(2, true);
    await expect(activeCellPrompt).toHaveText('[1]:');
  });

  test('File menu', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    // Hide file browser
    await page.sidebar.close('left');

    // Inject arrow
    await page.evaluate(
      ([arrow]) => {
        document.body.insertAdjacentHTML('beforeend', arrow);
      },
      [generateArrow({ x: 50, y: 55 }, -30)]
    );

    expect(
      await page.screenshot({ clip: { y: 27, x: 0, width: 283, height: 400 } })
    ).toMatchSnapshot('files_menu_left.png');
  });

  test('File New menu', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    // Hide file browser
    await page.sidebar.close('left');

    await page.menu.openLocator('File>New');
    const fileMenuNewItem = (await page.menu.getMenuItemLocator(
      'File>New'
    ))!.locator('.lm-Menu-itemLabel');

    // Inject mouse
    await page.evaluate(
      ([mouse]) => {
        document.body.insertAdjacentHTML('beforeend', mouse);
      },
      [
        await positionMouseOver(fileMenuNewItem, {
          left: 0,
          // small negative offset to place the cursor before "New"
          offsetLeft: -17,
          top: 0.5
        })
      ]
    );

    expect(
      await page.screenshot({ clip: { y: 0, x: 0, width: 620, height: 400 } })
    ).toMatchSnapshot('files_menu_top.png');
  });

  test('Shareable link', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    await page.filebrowser.openDirectory('notebooks');

    await page.click('text=Lorenz.ipynb', { button: 'right' });
    await page.hover('text=Copy Shareable Link');

    const itemLocator = page.locator('text=Copy Shareable Link');

    // Inject mouse
    await page.evaluate(
      ([mouse]) => {
        document.body.insertAdjacentHTML('beforeend', mouse);
      },
      [await positionMouseOver(itemLocator, { top: 0.5, left: 0.55 })]
    );

    expect(
      await page.screenshot({ clip: { y: 0, x: 0, width: 500, height: 500 } })
    ).toMatchSnapshot('files_shareable_link.png');
  });

  test('File New Text file', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    // Hide file browser
    await page.sidebar.close('left');

    await page.menu.openLocator('File>New');
    await page.hover('.lm-Menu ul[role="menu"] >> text=Text File');

    // Inject mouse
    await page.evaluate(
      ([mouse]) => {
        document.body.insertAdjacentHTML('beforeend', mouse);
      },
      [positionMouse({ x: 500, y: 110 })]
    );

    expect(
      await page.screenshot({ clip: { y: 0, x: 0, width: 620, height: 400 } })
    ).toMatchSnapshot('files_create_text_file.png');
  });

  test('Text Editor Overview', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    // Open jupyterlab.md
    await page.filebrowser.open('narrative/jupyterlab.md');

    // Hide file browser
    await page.sidebar.close('left');

    expect(await page.screenshot()).toMatchSnapshot('file_editor_overview.png');
  });

  test('Text Editor Settings', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    // Open jupyterlab.md
    await page.filebrowser.open('narrative/jupyterlab.md');

    await page.menu.openLocator('Settings>Text Editor Indentation');

    expect(
      await page.screenshot({ clip: { y: 0, x: 260, width: 600, height: 450 } })
    ).toMatchSnapshot('file_editor_settings.png');
  });

  test('Notebook', async ({ page }, testInfo) => {
    await galata.Mock.freezeContentLastModified(page);
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    // Open Data.ipynb
    await page.notebook.openByPath('notebooks/Data.ipynb');
    await page.menu.clickMenuItem('Edit>Clear Outputs of All Cells');
    await page.notebook.setCell(
      1,
      'code',
      "import pandas\ndf = pandas.read_csv('../data/iris.csv')\ndf.head(5)"
    );
    await page.notebook.setCell(
      3,
      'code',
      "import json\nfrom IPython.display import GeoJSON\nwith open('../data/Museums_in_DC.geojson') as f:\ns = GeoJSON(json.load(f), layer_options={'minZoom': 11})"
    );
    await page.notebook.run();

    if (testInfo.config.updateSnapshots !== 'none') {
      // Wait a bit for the map to load when updating the snapshots
      // eslint-disable-next-line playwright/no-wait-for-timeout
      await page.waitForTimeout(300);
    }

    // Relax threshold as displayed map may change a bit (in particular text positioning)
    expect(await page.screenshot()).toMatchSnapshot('notebook_ui.png', {
      maxDiffPixelRatio: 0.02
    });
  });

  test('Trust indicator', async ({ page }) => {
    await page.goto();
    // Open Data.ipynb which is not trusted by default
    await page.notebook.openByPath('notebooks/Data.ipynb');

    // Wait for the notebook to fully load up to avoid sub-pixel shift on statusbar
    // AND because the "not trusted" status only shows up once untrusted cells are loaded up.
    await page.getByText('Cell 1/6').waitFor();

    const trustIndictor = page.locator('.jp-StatusItem-trust');

    expect
      .soft(await trustIndictor.screenshot())
      .toMatchSnapshot('notebook_not_trusted.png');

    // Open trust dialog
    // Note: we do not `await` here as it only resolves once dialog is closed
    const trustPromise = page.evaluate(() => {
      return window.jupyterapp.commands.execute('notebook:trust');
    });
    await page.locator('.jp-Dialog-content').waitFor();
    // Accept option to trust the notebook
    await page.click('.jp-Dialog-button.jp-mod-accept');
    // Wait until dialog is gone
    await trustPromise;

    expect(await trustIndictor.screenshot()).toMatchSnapshot(
      'notebook_trusted.png'
    );
  });

  test('Heading anchor', async ({ page }, testInfo) => {
    await page.goto();
    await page.sidebar.setWidth();

    // Open Data.ipynb
    await page.notebook.openByPath('notebooks/Data.ipynb');

    const heading = page.locator(
      'h2[data-jupyter-id="Open-a-CSV-file-using-Pandas"]'
    );
    await heading.waitFor();
    const anchor = heading.locator('text=¶');
    await heading.hover();

    // Get parent cell which includes the heading
    const cell = await heading.evaluateHandle((node: HTMLElement) =>
      node.closest('.jp-Cell')
    );

    // Inject mouse
    await page.evaluate(
      ([mouse]) => {
        document.body.insertAdjacentHTML('beforeend', mouse);
      },
      [
        await positionMouseOver(anchor, {
          left: 1,
          offsetLeft: 5,
          top: 0.25
        })
      ]
    );

    expect(await cell!.screenshot()).toMatchSnapshot(
      'notebook_heading_anchor_link.png'
    );
  });

  test('Terminal layout', async ({ page, tmpPath }) => {
    await galata.Mock.freezeContentLastModified(page);
    const fileName = 'tree_fixture.txt';
    await page.contents.uploadFile(
      path.resolve(__dirname, `./data/${fileName}`),
      `${tmpPath}/${fileName}`
    );
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    // Open Data.ipynb
    await page.notebook.openByPath('notebooks/Data.ipynb');

    // Open a terminal
    await page.evaluate(() => document.fonts.load('12px "DejaVu Mono"'));
    await page.menu.clickMenuItem('File>New>Terminal');

    // Wait for the xterm.js element to be added in the DOM
    await page.locator('.jp-Terminal-body').waitFor();

    await page.terminal.setTitle('Terminal 1');
    await page.keyboard.type('cd $JUPYTERLAB_GALATA_ROOT_DIR');
    await page.keyboard.press('Enter');
    await page.keyboard.type(`clear && cat ${tmpPath}/${fileName}`);
    await page.keyboard.press('Enter');

    // The screenshot shows the end of the fixture and the prompt after it.
    await expect(page.locator('.jp-Terminal-body')).toContainText(
      '6 directories, 27 files $',
      { useInnerText: true }
    );

    // Starting the kernel updates the outdated kernel metadata of Data.ipynb.
    await expect(page.activity.getTabLocator('Data.ipynb')).toHaveClass(
      /jp-mod-dirty/
    );

    expect(await page.screenshot()).toMatchSnapshot('terminal_layout.png');
  });

  test('Kernels and Terminals', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    // Open a terminal
    await page.menu.clickMenuItem('File>New>Terminal');

    await page.terminal.setTitle('Terminal 1');

    await page.notebook.openByPath('notebooks/Data.ipynb');
    await page.notebook.open('Julia.ipynb');

    await page.sidebar.openTab('jp-running-sessions');

    // Wait up to 5s for both kernels to startup
    await expect
      .soft(page.locator('.jp-RunningSessions-item.jp-mod-kernel'))
      .toHaveCount(2, { timeout: 5000 });

    const sessionsSidebar = page.locator('.jp-SidePanel.jp-RunningSessions');
    const mockedKernelIds = {
      'Data.ipynb': 'abcd1234',
      'Julia.ipynb': 'wxyz5678'
    };

    await freeezeKernelIds(sessionsSidebar, mockedKernelIds);

    expect
      .soft(
        await page.screenshot({
          clip: { y: 27, x: 0, width: 283, height: 400 }
        })
      )
      .toMatchSnapshot('running_layout.png');

    await page.click('jp-button[data-command="running:show-modal"]');

    // Playwright uses shadow-piercing selectors so this works with webcomponents too
    await expect
      .soft(page.locator('.jp-SearchableSessions-modal input'))
      .toBeFocused();

    const dialog = page.locator(
      '.jp-SearchableSessions-modal .jp-Dialog-content'
    );
    await freeezeKernelIds(dialog, mockedKernelIds);

    // Freeze the terminal identifier because under concurrent execution the
    // server might be tracking another terminal already, and the displayed
    // terminal label can depend on the terminal tab title. Terminal labels are
    // covered in terminal tests; keep this modal snapshot focused on layout.
    // Changing this via mocks would involve both intercepting terminal REST
    // API and then rewiring websocket connections which does not work
    // reliably in galata as of now.
    await dialog.evaluate(node => {
      const terminalSection = Array.from(
        node.querySelectorAll('.jp-RunningSessions-section')
      ).find(section => {
        const label = section.querySelector(
          '.jp-SearchableSessions-titleLabel'
        );
        return label?.textContent?.toLowerCase() === 'terminals';
      });
      const terminalEntry = terminalSection?.querySelector(
        '.jp-RunningSessions-itemLabel'
      );
      if (!terminalEntry) {
        throw Error(
          'Expected to find at least one terminal entry in the dialog.'
        );
      }
      terminalEntry.textContent = 'Terminal 1';
    });

    expect(await dialog.screenshot()).toMatchSnapshot('running_modal.png');
  });

  test('Command Palette', async ({ page }) => {
    await page.goto();

    await page.keyboard.press('Control+Shift+C');

    expect(
      await page.locator('#modal-command-palette').screenshot()
    ).toMatchSnapshot('command_palette.png');
  });

  test('Command Palette Recently Used', async ({ page }) => {
    await page.goto();

    const palette = page.locator('#modal-command-palette');
    const input = palette.locator('.lm-CommandPalette-input');
    const items = palette
      .locator('.lm-CommandPalette-item')
      .filter({ visible: true });

    // Only the commands run from the palette are recorded.
    for (const label of [
      'Show Status Bar',
      'Show Log Console',
      'Settings Editor'
    ]) {
      await page.keyboard.press('Control+Shift+C');
      await input.fill(label);
      await expect(items.first()).toContainText(label);
      await input.press('Enter');
      await expect(palette).toBeHidden();
    }

    // The Settings Editor opens late and its focus would close the palette.
    await expect(page.activity.getTabLocator(/^Settings$/)).toBeVisible();

    await page.keyboard.press('Control+Shift+C');
    await expect(palette.locator('.jp-CommandPalette-recentBadge')).toHaveCount(
      3
    );

    // Crop below the recent commands, keeping two other commands.
    const paletteBox = (await palette.boundingBox())!;
    const lastBox = (await items.nth(4).boundingBox())!;
    expect(
      await page.screenshot({
        clip: {
          x: paletteBox.x,
          y: paletteBox.y,
          width: paletteBox.width,
          height: lastBox.y + lastBox.height - paletteBox.y
        }
      })
    ).toMatchSnapshot('command_palette_recently_used.png');
  });

  test('Keyboard Shortcuts Help', async ({ page, tmpPath }) => {
    await page.goto(`tree/${tmpPath}`);

    await page.notebook.createNew();

    // Ensure focus on a cell
    await page.notebook.enterCellEditingMode(0);

    await page.keyboard.press('Control+Shift+H');

    expect(await page.locator('.jp-Notebook').screenshot()).toMatchSnapshot(
      'shortcuts_help.png'
    );
  });

  test('Open With', async ({ page }) => {
    await page.goto();
    await page.addStyleTag({
      content: `.jp-LabShell.jp-mod-devMode {
        border-top: none;
      }`
    });

    await page.sidebar.setWidth();

    await page.filebrowser.openDirectory('data');
    await page.click('text=README.md', {
      button: 'right'
    });
    await page.click('text=Open With');
    await page.hover('text=Markdown Preview');

    expect(
      await page.screenshot({ clip: { y: 0, x: 0, width: 700, height: 500 } })
    ).toMatchSnapshot('file_formats_open_with.png');
  });

  test('HTML Display', async ({ page, tmpPath }) => {
    await page.goto(`tree/${tmpPath}`);

    // Hide file browser
    await page.sidebar.close('left');

    await page.notebook.createNew();
    await page.notebook.setCell(
      0,
      'code',
      "from IPython.display import display, HTML\ndisplay(HTML('<h1>Hello World</h1>'))"
    );

    await page.notebook.run();

    await page.menu.clickMenuItem('File>New Console for Notebook');

    await page.click('.jp-CodeConsole-input >> .cm-content');
    await page.keyboard.type(
      "from IPython.display import display, HTML\ndisplay(HTML('<h1>Hello World</h1>'))",
      { delay: 0 }
    );
    await page.keyboard.press('Shift+Enter');

    const main = page.getByRole('main');
    expect(await main.screenshot()).toMatchSnapshot(
      'file_formats_html_display.png'
    );
  });

  test('Altair', async ({ page, tmpPath }) => {
    await page.goto(`tree/${tmpPath}`);

    // Hide file browser
    await page.sidebar.close('left');

    await page.notebook.createNew();
    await page.notebook.setCell(
      0,
      'code',
      "import altair as alt\n# load a simple dataset as a pandas DataFrame\nfrom altair.datasets import data\ncars = data.cars()\n\nalt.Chart(cars).mark_point().encode(x='Horsepower', y='Miles_per_Gallon', color='Origin').interactive()"
    );

    await page.notebook.run();

    // Need to wait for altair to update the canvas
    await page.locator('summary').waitFor();

    const main = page.getByRole('main');

    // The menu button '...' color of Altair is flaky increase threshold tolerance
    expect(await main.screenshot()).toMatchSnapshot('file_formats_altair.png', {
      threshold: 0.3
    });
  });
});
