// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, galata, test } from '@jupyterlab/galata';

const DEFAULT_NAME = 'untitled.txt';

test.describe('Text Editor Tests', () => {
  test('Open a text editor', async ({ page }) => {
    const imageName = 'text-editor.png';
    await page.menu.clickMenuItem('File>New>Text File');

    await page.locator(`[role="main"] >> text=${DEFAULT_NAME}`).waitFor();

    const tabHandle = await page.activity.getPanelLocator(DEFAULT_NAME);
    expect(await tabHandle?.screenshot()).toMatchSnapshot(imageName);
  });

  test('Changing a text editor settings', async ({ page }) => {
    const imageName = 'text-editor-rulers.png';
    await page.menu.clickMenuItem('File>New>Text File');

    await page.getByRole('main').getByText(DEFAULT_NAME).waitFor();

    await page.menu.clickMenuItem('Settings>Settings Editor');

    await page
      .getByRole('tab', { name: 'Text Editor' })
      .getByText('Text Editor')
      .click();

    // Add two rulers
    await page.locator('#root').getByRole('button', { name: 'Add' }).click();
    await page.locator('input[id="root_rulers_0"]').fill('50');
    await page.locator('#root').getByRole('button', { name: 'Add' }).click();
    await page.locator('input[id="root_rulers_1"]').fill('75');

    await page.activity.activateTab(DEFAULT_NAME);

    const tabHandle = await page.activity.getPanelLocator(DEFAULT_NAME);

    expect(await tabHandle?.screenshot()).toMatchSnapshot(imageName);
  });

  test('Selection in highlighted line', async ({ page }) => {
    const imageName = 'text-editor-active-line-with-selection.png';
    await page.evaluate(async () => {
      await window.jupyterapp.commands.execute('settingeditor:open', {
        query: 'Text Editor'
      });
    });

    let locator = page.getByLabel('Highlight the active line');
    await locator.click();

    await page.menu.clickMenuItem('File>New>Text File');

    await page.locator(`[role="main"] >> text=${DEFAULT_NAME}`).waitFor();

    await page
      .locator('.jp-FileEditorCodeWrapper .cm-content')
      .fill('Not active\nActive line with >>selected text<<\nNot active');

    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < 13; i++) {
      await page.keyboard.press('Shift+ArrowLeft');
    }
    expect(
      await page.locator('.jp-FileEditorCodeWrapper .cm-editor').screenshot()
    ).toMatchSnapshot(imageName, { threshold: 0.01 });
  });

  test.describe('JupyterLab Dark', () => {
    test.use({
      mockSettings: {
        ...galata.DEFAULT_SETTINGS,
        '@jupyterlab/fileeditor-extension:plugin': {
          editorConfig: { lineNumbers: true, highlightActiveLine: true }
        }
      }
    });

    test('Line numbers and the active line', async ({ page }) => {
      await page.theme.setDarkTheme();
      await page.menu.clickMenuItem('File>New>Text File');

      const editor = page.locator('.jp-FileEditorCodeWrapper .cm-editor');
      await editor.locator('.cm-content').fill('x = 1\ny = 2\nx + y');
      await editor.getByText('y = 2').click();
      await expect(editor.locator('.cm-activeLine')).toHaveText('y = 2');

      const numbers = editor.locator('.cm-lineNumbers');
      const first = (await numbers.getByText('1').boundingBox())!;
      const last = (await numbers.getByText('3').boundingBox())!;
      const clip = {
        x: first.x,
        y: first.y,
        width: first.width + 80,
        height: last.y + last.height - first.y
      };
      expect(await page.screenshot({ clip })).toMatchSnapshot(
        'text-editor-line-numbers-dark.png',
        { threshold: 0.01 }
      );
    });
  });

  test('Go to line with argument', async ({ page }) => {
    const imageName = 'go-to-line-editor.png';
    await page.menu.clickMenuItem('File>New>Text File');

    await page.locator(`[role="main"] >> text=${DEFAULT_NAME}`).waitFor();

    await page.locator('.jp-FileEditorCodeWrapper .cm-content').fill(
      `Lorem ipsum dolor sit amet, consectetur adipiscing elit. Nullam urna
libero, dictum a egestas non, placerat vel neque. In imperdiet iaculis fermentum.
Vestibulum ante ipsum primis in faucibus orci luctus et ultrices posuere cubilia
Curae; Cras augue tortor, tristique vitae varius nec, dictum eu lectus. Pellentesque
id eleifend eros. In non odio in lorem iaculis sollicitudin. In faucibus ante ut
arcu fringilla interdum. Maecenas elit nulla, imperdiet nec blandit et, consequat
ut elit.`
    );

    await page.evaluate(async () => {
      await window.jupyterapp.commands.execute('fileeditor:go-to-line', {
        line: 2,
        column: 8
      });
    });

    await page.keyboard.type('#2:8#');

    const tabHandle = await page.activity.getPanelLocator(DEFAULT_NAME);
    expect(await tabHandle?.screenshot()).toMatchSnapshot(imageName);
  });

  test.describe('Changing a text editor font-size', () => {
    const getFontSize = async (page: IJupyterLabPageFixture) => {
      const wrapperElement = page.locator(
        '.jp-MainAreaWidget .jp-FileEditor .cm-content.cm-lineWrapping'
      );
      const computedStyle = await wrapperElement.evaluate(el =>
        getComputedStyle(el)
      );
      return parseInt(computedStyle.fontSize);
    };
    const createNewTextEditor = async (page: IJupyterLabPageFixture) => {
      await page.menu.clickMenuItem('File>New>Text File');

      await page.locator(`[role="main"] >> text=${DEFAULT_NAME}`).waitFor();
      await page
        .locator('.jp-FileEditorCodeWrapper .cm-content')
        .fill('text editor');
    };
    const changeFontSize = async (
      page: IJupyterLabPageFixture,
      menuOption: string
    ) => {
      await page.menu.clickMenuItem(`Settings>${menuOption}`);
    };

    test('Should increase a text editor font-size', async ({ page }) => {
      await createNewTextEditor(page);
      let fontSize = await getFontSize(page);
      await changeFontSize(page, 'Increase Text Editor Font Size');

      // We wrap the font size comparisons in `expect().toPass()`
      // because clicking on the menu only triggers the asynchronous
      // update which might take a fraction on second to propagate.
      await expect(async () => {
        expect(await getFontSize(page)).toEqual(fontSize + 1);
      }).toPass();
    });

    test('Should decrease a text editor font-size', async ({ page }) => {
      await createNewTextEditor(page);
      let fontSize = await getFontSize(page);
      await changeFontSize(page, 'Decrease Text Editor Font Size');

      await expect(async () => {
        expect(await getFontSize(page)).toEqual(fontSize - 1);
      }).toPass();
    });
  });
});
