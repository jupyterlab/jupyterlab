// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import * as path from 'path';
import type {
  APIRequestContext,
  Locator,
  Page,
  TestInfo
} from '@playwright/test';
import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, galata, test } from '@jupyterlab/galata';
import type { ObservableJSON } from '@jupyterlab/observables';

const nbFile = 'code_notebook.ipynb';
test.use({
  autoGoto: false,
  tmpPath: 'metadataform-test',
  waitForApplication: async ({ baseURL }, use, testInfo) => {
    const simpleWait = async (page: Page): Promise<void> => {
      await page.locator('#jupyterlab-splash').waitFor({ state: 'detached' });
    };
    void use(simpleWait);
  }
});

test.beforeAll(async ({ request, tmpPath }) => {
  const contents = galata.newContentsHelper(request);
  await contents.uploadFile(
    path.resolve(__dirname, `./notebooks/${nbFile}`),
    `${tmpPath}/${nbFile}`
  );
});

/**
 * Open the test notebook without a kernel, and wait for its content.
 *
 * A kernel writes `language_info` when it connects, and loading the file
 * replaces the cells and the metadata. Both rebuild the metadata form.
 */
async function openNotebook(
  page: IJupyterLabPageFixture,
  tmpPath: string,
  name = nbFile
) {
  await page.filebrowser.open(`${tmpPath}/${name}`, 'Notebook (no kernel)');
  await page.evaluate(
    () => window.jupyterapp.shell.currentWidget.context.ready
  );
}

/**
 * Upload a copy of the test notebook for a test that saves it.
 *
 * The other tests open the shared notebook file and expect its original
 * content.
 */
async function uploadNotebookCopy(
  request: APIRequestContext,
  tmpPath: string,
  testInfo: TestInfo
): Promise<string> {
  const name = `${testInfo.testId}.ipynb`;
  await galata
    .newContentsHelper(request)
    .uploadFile(
      path.resolve(__dirname, `./notebooks/${nbFile}`),
      `${tmpPath}/${name}`
    );
  return name;
}

/**
 * Get the notebook file content once the current notebook is saved.
 *
 * The context clears `dirty` after the server has written the file, and a
 * read during the write can get an empty file.
 */
async function getSavedNotebook(
  page: IJupyterLabPageFixture,
  filePath: string
) {
  await expect
    .poll(() =>
      page.evaluate(
        () => window.jupyterapp.shell.currentWidget.context.model.dirty
      )
    )
    .toBe(false);
  return await page.evaluate(
    async filePath =>
      (
        await window.jupyterapp.serviceManager.contents.get(filePath, {
          content: true
        })
      ).content,
    filePath
  );
}

/**
 * Activate notebook tools side bar.
 */
async function activatePropertyInspector(page: IJupyterLabPageFixture) {
  if ((await page.locator('.jp-NotebookTools').count()) > 0) {
    if (await page.locator('.jp-NotebookTools').isVisible()) {
      return;
    }
  }

  const widgetButton = page.locator(
    ".lm-TabBar-tab[title='Property Inspector']"
  );
  const buttonPosition = await widgetButton.boundingBox();

  if (buttonPosition === null)
    throw new Error(
      'Cannot get the position of the property inspector button.'
    );

  await page.mouse.click(
    buttonPosition.x + buttonPosition.width / 2,
    buttonPosition.y + buttonPosition.height / 2
  );

  await expect(page.locator('.jp-NotebookTools')).toBeVisible();
}

/**
 * Expand the form (open notebook tools if necessary)
 */
async function openForm(
  page: IJupyterLabPageFixture,
  label = 'Extension metadata'
) {
  await activatePropertyInspector(page);

  const form = page.locator('.jp-NotebookTools .jp-Collapse', {
    hasText: label
  });
  if (form.locator('.jp-Collapse-contents.lm-mod-hidden')) {
    await form.click();
    await expect(
      form.locator('.jp-Collapse-contents.lm-mod-hidden')
    ).toHaveCount(0);
  }
  return form;
}

/**
 * Return the formGroup DOM element after expanding the form.
 */
async function getFormGroup(page: IJupyterLabPageFixture) {
  const form = await openForm(page);
  const formGroup = form.locator(
    '.jp-Collapse-contents .jp-MetadataForm fieldset > .form-group'
  );
  // The fields render, and the default values are written, once the
  // validator has loaded.
  await formGroup.first().waitFor();
  return { form, formGroup };
}

/*
 * Get the cell metadata
 */
async function getCellMetadata(
  page: IJupyterLabPageFixture,
  cellNumber: number = 0
): Promise<ObservableJSON> {
  return await page.evaluate(cellNum => {
    let nb = window.jupyterapp.shell.currentWidget;
    return nb.model.cells.get(cellNum).metadata;
  }, cellNumber);
}

/*
 * Get the cell metadata
 */
async function getNotebookMetadata(
  page: IJupyterLabPageFixture
): Promise<ObservableJSON> {
  return await page.evaluate(() => {
    let nb = window.jupyterapp.shell.currentWidget;
    return nb.model.metadata;
  });
}

/*
 * Replace the text of a metadata editor.
 *
 * `fill()` selects the text before CodeMirror handles the focus, and on Firefox
 * CodeMirror can then put its previous cursor back over that selection.
 */
async function replaceEditorText(
  page: IJupyterLabPageFixture,
  editor: Locator,
  text: string
): Promise<void> {
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

test.describe('Required metadata', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/metadataform-extension:metadataforms': {
        metadataforms: [
          {
            id: 'Extension-metadata',
            label: 'Extension metadata',
            metadataSchema: {
              type: 'object',
              required: ['/basic-metadata'],
              properties: {
                '/basic-metadata': {
                  title: 'Basic metadata',
                  description: 'Basic metadata description',
                  type: 'string'
                }
              }
            }
          }
        ]
      }
    }
  });

  test('should display the form', async ({ page, baseURL, tmpPath }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Activate the property inspector.
    await activatePropertyInspector(page);

    // Retrieves the form from its header's text, it should be collapsed.
    const form = page.locator('.jp-NotebookTools .jp-Collapse', {
      hasText: 'Extension metadata'
    });
    expect(await form.screenshot()).toMatchSnapshot(
      'metadata-collapsed-form.png'
    );
    await expect(
      form.locator('.jp-Collapse-contents.lm-mod-hidden')
    ).toHaveCount(1);

    // Expand the form.
    await form.click();
    await expect(
      form.locator('.jp-Collapse-contents.lm-mod-hidden')
    ).toHaveCount(0);

    // Get the formGroup (form content).
    const formGroup = form.locator(
      '.jp-Collapse-contents .jp-MetadataForm fieldset > .form-group'
    );

    // There should be only one field in formGroup, with correct title and description.
    await expect(formGroup).toHaveCount(1);
    await expect(
      formGroup.locator('.jp-FormGroup-compactTitle > .jp-FormGroup-fieldLabel')
    ).toHaveText('Basic metadata');
    await expect(
      formGroup.locator(
        '.jp-FormGroup-compactTitle > .jp-FormGroup-description'
      )
    ).toHaveText('Basic metadata description');
  });

  test('should fill metadata and display errors', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM.
    const { form, formGroup } = await getFormGroup(page);

    // Live validation does not run on the first render.
    await expect(formGroup.locator('.validationErrors')).toBeEmpty();

    // Relevant metadata should be empty.
    let cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['basic-metadata']).toBeUndefined();

    // Filling the form.
    await formGroup.locator('input').fill('abc');

    // Metadata should be filled, and no error displayed.
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['basic-metadata']).toBe('abc');
    await expect(formGroup.locator('.validationErrors')).toBeEmpty();
    expect
      .soft(await form.screenshot())
      .toMatchSnapshot('metadata-required-filled.png');

    // Clearing the required field should remove the metadata and display the error.
    await formGroup.locator('input').fill('');
    await formGroup.locator('input').blur();
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['basic-metadata']).toBeUndefined();
    await expect(formGroup.locator('.validationErrors')).not.toBeEmpty();
    expect
      .soft(await form.screenshot())
      .toMatchSnapshot('metadata-required-missing.png');
  });
});

test.describe('Nested metadata', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/metadataform-extension:metadataforms': {
        metadataforms: [
          {
            id: 'Extension-metadata',
            label: 'Extension metadata',
            metadataSchema: {
              type: 'object',
              properties: {
                '/level1/nested': {
                  title: 'Nested metadata 1',
                  type: 'integer'
                },
                '/level1/level2/nested': {
                  title: 'Nested metadata 2',
                  type: 'integer'
                }
              }
            }
          }
        ]
      }
    }
  });

  test('should fill nested metadata and remove the all tree if empty value', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM.
    const { formGroup } = await getFormGroup(page);

    // Metadata should be empty.
    let cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['level1']).toBeUndefined();

    // Replace the default value by 0, should write in metadata.
    await formGroup.locator('input').last().fill('0');

    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['level1']['level2']['nested']).toBe(0);

    // Empty the field, should remove the metadata tree.
    await formGroup.locator('input').last().fill('');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['level1']).toBeUndefined();
  });

  test('should remove only the empty metadata', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM.
    const { formGroup } = await getFormGroup(page);

    // Metadata should be empty.
    let cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['level1']).toBeUndefined();

    // Set the first level nested metadata.
    await formGroup.locator('input').first().fill('1');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['level1']['nested']).toBe(1);
    expect(cellMetadata['level1']['level2']).toBeUndefined();

    // Set the second level nested metadata.
    await formGroup.locator('input').last().fill('1');

    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['level1']['level2']['nested']).toBe(1);

    // If the value of level2 is deleted, only the level2 metadata should be removed.
    await formGroup.locator('input').last().fill('');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['level1']['nested']).toBe(1);
    expect(cellMetadata['level1']['level2']).toBeUndefined();
  });
});

test.describe('Default metadata without "showModified" flag', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/metadataform-extension:metadataforms': {
        metadataforms: [
          {
            id: 'Extension-metadata',
            label: 'Extension metadata',
            metadataSchema: {
              type: 'object',
              properties: {
                '/default-written': {
                  title: 'Default written',
                  type: 'integer',
                  default: 1
                },
                '/default-not-written': {
                  title: 'Default not written',
                  type: 'integer',
                  default: 1
                }
              }
            },
            metadataOptions: {
              '/default-not-written': {
                writeDefault: false
              }
            }
          }
        ]
      }
    }
  });

  test('should not fill metadata with "writeDefault" flag to false', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM.
    const { formGroup } = await getFormGroup(page);

    // Opening the form should not write the default value.
    let cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['default-written']).toBeUndefined();

    // Empty value should remove the metadata.
    await formGroup.locator('input').first().fill('');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['default-written']).toBeUndefined();

    // Fill the first one with default should be written in metadata.
    await formGroup.locator('input').first().fill('1');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['default-written']).toBe(1);

    // Fill the second one with non default value should write metadata.
    await formGroup.locator('input').last().fill('0');

    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['default-not-written']).toBe(0);

    // Fill the second one with default value should remove the metadata.
    await formGroup.locator('input').last().fill('1');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['default-not-written']).toBeUndefined();
  });

  test('should not display the modified field', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM.
    const { formGroup } = await getFormGroup(page);

    // Opening the form should not write the default value.
    let cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['default-written']).toBeUndefined();

    // Fill the first one with default should be written in metadata.
    await formGroup.locator('input').first().fill('2');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['default-written']).toBe(2);

    await expect(formGroup.locator('.jp-FormGroup-default')).toHaveCount(0);
  });
});

test.describe('Default metadata with "showModified" flag', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/metadataform-extension:metadataforms': {
        metadataforms: [
          {
            id: 'Extension-metadata',
            label: 'Extension metadata',
            showModified: true,
            metadataSchema: {
              type: 'object',
              properties: {
                '/value-with-default': {
                  title: 'value with default',
                  type: 'integer',
                  default: 1
                }
              }
            }
          }
        ]
      }
    }
  });

  test('should display the modified field', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM.
    const { formGroup } = await getFormGroup(page);

    // Opening the form should not write the default value.
    let cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['value-with-default']).toBeUndefined();

    // Fill the field with non default value should display that value is different from default.
    await formGroup.locator('input').first().fill('2');
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['value-with-default']).toBe(2);
    await expect(formGroup.locator('.jp-FormGroup-default')).toHaveCount(1);
    await expect(formGroup.locator('.jp-FormGroup-default')).toContainText('1');
  });
});

test.describe('Notebook level and cell type metadata', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/metadataform-extension:metadataforms': {
        metadataforms: [
          {
            id: 'Extension-metadata',
            label: 'Extension metadata',
            metadataSchema: {
              type: 'object',
              properties: {
                '/cell-metadata': {
                  title: 'Cell metadata',
                  type: 'string'
                },
                '/nb-nested/nb-metadata': {
                  title: 'Notebook metadata',
                  type: 'string'
                }
              }
            },
            metadataOptions: {
              '/nb-nested/nb-metadata': {
                metadataLevel: 'notebook'
              },
              '/cell-metadata': {
                cellTypes: ['code']
              }
            }
          }
        ]
      }
    }
  });

  test('should manage cell and notebook metadata in the same form', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM
    const { form, formGroup } = await getFormGroup(page);

    // There should be 2 fields displayed.
    await expect(formGroup).toHaveCount(2);
    expect.soft(await form.screenshot()).toMatchSnapshot('metadata-level.png');

    // Metadata should be empty.
    let cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['cell-metadata']).toBeUndefined();
    let nbMetadata = await getNotebookMetadata(page);
    expect(nbMetadata['nb-nested']).toBeUndefined();

    // Fill the first level nested metadata.
    await formGroup.locator('input').first().fill('Cell input');
    await formGroup.locator('input').last().fill('Notebook input');

    // Metadata should be filled at their correct level.
    cellMetadata = await getCellMetadata(page, 0);
    expect(cellMetadata['cell-metadata']).toBe('Cell input');
    expect(cellMetadata['nb-nested']).toBeUndefined();
    nbMetadata = await getNotebookMetadata(page);
    expect(nbMetadata['nb-nested']['nb-metadata']).toBe('Notebook input');
    expect(nbMetadata['cell-metadata']).toBeUndefined();
  });

  test('should not display field for non relevant cell type', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    let form, formGroup;
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Close the sidebar to avoid clicking on the cell toolbar when expecting
    // clicking in the cell editor.
    await page.sidebar.close('left');

    // Create a Markdown cell and select it.
    await page.notebook.addCell('markdown', 'Markdown cell');
    await page.notebook.selectCells((await page.notebook.getCellCount()) - 1);
    ({ form, formGroup } = await getFormGroup(page));
    await expect(formGroup).toHaveCount(1);
    expect
      .soft(await form.screenshot())
      .toMatchSnapshot('metadata-wrong-cell-type.png');

    // Create a raw cell and select it.
    await page.notebook.addCell('raw', 'Raw cell');
    await page.notebook.selectCells((await page.notebook.getCellCount()) - 1);
    ({ form, formGroup } = await getFormGroup(page));
    await expect(formGroup).toHaveCount(1);
    expect
      .soft(await form.screenshot())
      .toMatchSnapshot('metadata-wrong-cell-type.png');

    // Select the code cell again to retrieve full form.
    await page.notebook.selectCells(0);
    ({ form, formGroup } = await getFormGroup(page));
    await expect(formGroup).toHaveCount(2);
    expect(await form.screenshot()).toMatchSnapshot(
      'metadata-correct-cell-type.png'
    );
  });
});

test.describe('Conditional metadata', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/metadataform-extension:metadataforms': {
        metadataforms: [
          {
            id: 'Extension-metadata',
            label: 'Extension metadata',
            metadataSchema: {
              type: 'object',
              properties: {
                '/basic-metadata': {
                  title: 'Basic metadata',
                  type: 'string',
                  enum: ['not met', 'met']
                }
              },
              allOf: [
                {
                  if: {
                    properties: {
                      '/basic-metadata': {
                        const: 'met'
                      }
                    }
                  },
                  then: {
                    properties: {
                      '/conditional-field': {
                        title: 'conditional field',
                        type: 'string'
                      }
                    }
                  }
                }
              ]
            }
          }
        ]
      }
    }
  });

  test('display conditional field', async ({ page, baseURL, tmpPath }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM
    const { form, formGroup } = await getFormGroup(page);

    // There should be 1 field displayed as condition is not met.
    await formGroup.locator('select').first().selectOption('not met');
    await expect(formGroup).toHaveCount(1);
    expect
      .soft(await form.screenshot())
      .toMatchSnapshot('metadata-condition-not-met.png');

    // Met the condition, then the second field should be displayed too.
    await formGroup.locator('select').first().selectOption('met');
    await expect(formGroup).toHaveCount(2);
    expect
      .soft(await form.screenshot())
      .toMatchSnapshot('metadata-condition-met.png');

    // If the condition is not met, only one field should be displayed.
    await formGroup.locator('select').first().selectOption('not met');
    await expect(formGroup).toHaveCount(1);
    expect(await form.screenshot()).toMatchSnapshot(
      'metadata-condition-not-met.png'
    );
  });
});

test.describe('UISchema', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      '@jupyterlab/metadataform-extension:metadataforms': {
        metadataforms: [
          {
            id: 'Extension-metadata',
            label: 'Extension metadata',
            metadataSchema: {
              type: 'object',
              properties: {
                '/metadata1': {
                  type: 'string'
                },
                '/metadata2': {
                  title: 'Metadata 2',
                  type: 'integer'
                }
              }
            },
            uiSchema: {
              'ui:order': ['/metadata2', '/metadata1'],
              '/metadata1': {
                'ui:title': 'Metadata 1 title'
              }
            }
          }
        ]
      }
    }
  });

  test('should respect the order of the fields', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Open and get the form DOM.
    const { form, formGroup } = await getFormGroup(page);

    // The order of the fields should be respected.
    expect(await form.screenshot()).toMatchSnapshot('metadata-ui-schema.png');

    await expect(
      formGroup
        .locator('.jp-FormGroup-compactTitle > .jp-FormGroup-fieldLabel')
        .first()
    ).toHaveText('Metadata 2');
    await expect(formGroup.locator('input').first()).toHaveAttribute(
      'type',
      'number'
    );

    // Should display the title and description from uiSchema.
    await expect(
      formGroup
        .locator('.jp-FormGroup-compactTitle > .jp-FormGroup-fieldLabel')
        .last()
    ).toHaveText('Metadata 1 title');
    await expect(formGroup.locator('input').last()).toHaveAttribute(
      'type',
      'text'
    );
  });
});

test.describe('Advanced tools', () => {
  for (const notebookDraft of [
    '{"draft":',
    'null',
    'true',
    '42',
    '"text"',
    '[]'
  ]) {
    test(`should preserve both metadata drafts when saving ${notebookDraft} as notebook metadata`, async ({
      page,
      baseURL,
      request,
      tmpPath
    }, testInfo) => {
      const name = await uploadNotebookCopy(request, tmpPath, testInfo);
      await page.goto(baseURL);
      await openNotebook(page, tmpPath, name);
      await openForm(page, 'Advanced Tools');

      const cellEditor = page.locator('.jp-CellMetadataEditor .cm-content');
      const notebookEditor = page.locator(
        '.jp-NotebookMetadataEditor .cm-content'
      );
      const cellMetadata = await getCellMetadata(page);
      const notebookMetadata = await getNotebookMetadata(page);
      const cellDraft = JSON.stringify({ ...cellMetadata, draft: 'cell' });

      await replaceEditorText(page, cellEditor, cellDraft);
      await replaceEditorText(page, notebookEditor, notebookDraft);
      await notebookEditor.press('ControlOrMeta+s');

      const dialog = page.getByRole('dialog', { name: 'Invalid Metadata' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(cellEditor).toHaveText(cellDraft);
      await expect(notebookEditor).toHaveText(notebookDraft);
      expect(await getCellMetadata(page)).toEqual(cellMetadata);
      expect(await getNotebookMetadata(page)).toEqual(notebookMetadata);

      await replaceEditorText(
        page,
        notebookEditor,
        JSON.stringify({ ...notebookMetadata, draft: 'notebook' })
      );
      await notebookEditor.press('ControlOrMeta+s');
      await expect
        .poll(() => getCellMetadata(page))
        .toEqual({ ...cellMetadata, draft: 'cell' });
      await expect
        .poll(() => getNotebookMetadata(page))
        .toEqual({ ...notebookMetadata, draft: 'notebook' });
      const saved = await getSavedNotebook(page, `${tmpPath}/${name}`);
      expect(saved.cells[0].metadata.draft).toBe('cell');
      expect(saved.metadata.draft).toBe('notebook');
    });
  }

  test('should remove a field from cellMedata and verify it is updated', async ({
    page,
    baseURL,
    tmpPath
  }) => {
    // Open the Notebook.
    await page.goto(baseURL);
    await openNotebook(page, tmpPath);

    // Activate the property inspector.
    await activatePropertyInspector(page);

    // Retrieves the form from its header's text, it should be collapsed.
    const form = page.locator('.jp-NotebookTools .jp-Collapse', {
      hasText: 'Advanced Tools'
    });
    await form.click();
    const cellMetadataEditor = page.locator(
      '.jp-CellMetadataEditor .cm-content'
    );

    // Modifying the cell metadata - removing the "trusted": "true" line
    const trustedLine = cellMetadataEditor.locator('.cm-line').filter({
      has: page.locator('span', { hasText: 'trusted' })
    });
    await trustedLine.evaluate(element => {
      element.remove();
    });
    await page
      .locator(
        '.jp-CellMetadataEditor .jp-JSONEditor-header [title="Commit changes to data"]'
      )
      .click();

    // Close the sidebar
    await page.sidebar.close('right');
    // Reopen the sidebar
    await activatePropertyInspector(page);

    // Verify the updaetd cellMetadata
    const cmLinesAfter = cellMetadataEditor.locator('.cm-line');
    await expect(cmLinesAfter).toHaveCount(1);
    await expect(cellMetadataEditor).toContainText('{}');
  });

  test('should not commit hidden metadata drafts to another notebook', async ({
    page,
    baseURL,
    request,
    tmpPath
  }, testInfo) => {
    const name = await uploadNotebookCopy(request, tmpPath, testInfo);
    const other = `${testInfo.testId}-other.ipynb`;
    await galata
      .newContentsHelper(request)
      .uploadFile(
        path.resolve(__dirname, `./notebooks/${nbFile}`),
        `${tmpPath}/${other}`
      );
    await page.goto(baseURL);
    await openNotebook(page, tmpPath, name);
    await openForm(page, 'Advanced Tools');
    await replaceEditorText(
      page,
      page.locator('.jp-CellMetadataEditor .cm-content'),
      JSON.stringify({ ...(await getCellMetadata(page)), draft: 'cell' })
    );
    await replaceEditorText(
      page,
      page.locator('.jp-NotebookMetadataEditor .cm-content'),
      JSON.stringify({
        ...(await getNotebookMetadata(page)),
        draft: 'notebook'
      })
    );
    await page.sidebar.close('right');
    await openNotebook(page, tmpPath, other);
    const cellMetadata = await getCellMetadata(page);
    const notebookMetadata = await getNotebookMetadata(page);

    await page.evaluate(() =>
      window.jupyterapp.commands.execute('notebook:commit-metadata-and-save')
    );

    expect(await getCellMetadata(page)).toEqual(cellMetadata);
    expect(await getNotebookMetadata(page)).toEqual(notebookMetadata);
  });
});
