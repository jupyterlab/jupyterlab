// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { SessionContextDialogs } from '@jupyterlab/apputils';
import type { IMarkdownCellModel } from '@jupyterlab/cells';
import { Context } from '@jupyterlab/docregistry';
import type * as nbformat from '@jupyterlab/nbformat';
import { initNotebookContext } from '@jupyterlab/notebook/lib/testutils';
import { ServiceManagerMock } from '@jupyterlab/services/lib/testutils';
import { JupyterServer, sleep, testEmission } from '@jupyterlab/testing';
import { Toolbar } from '@jupyterlab/ui-components';
import type { INotebookModel } from '@jupyterlab/notebook';
import {
  Notebook,
  NotebookModel,
  NotebookModelFactory,
  NotebookPanel
} from '@jupyterlab/notebook';
import * as utils from './utils';

/**
 * Default data.
 */
const contentFactory = utils.createNotebookPanelFactory();

const server = new JupyterServer();

beforeAll(async () => {
  await server.start();
}, 30000);

afterAll(async () => {
  await server.shutdown();
});

describe('@jupyterlab/notebook', () => {
  describe('NotebookPanel', () => {
    let context: Context<INotebookModel>;

    beforeEach(async () => {
      context = await initNotebookContext();
    });

    afterEach(() => {
      context.dispose();
    });

    describe('#constructor()', () => {
      it('should create a notebook panel', () => {
        const content = utils.createNotebook();
        const panel = new NotebookPanel({ context, content });
        expect(panel).toBeInstanceOf(NotebookPanel);
      });

      it('should change notebook to edit mode if we have a single empty code cell', async () => {
        const panel = utils.createNotebookPanel(context);
        const model = panel.content.model;
        expect(model).toBe(context.model);
        await context.initialize(true);
        await context.ready;
        expect(panel.content.mode).toBe('edit');
      });
    });

    describe('#toolbar', () => {
      it('should be the toolbar used by the widget', () => {
        const panel = utils.createNotebookPanel(context);
        expect(panel.toolbar).toBeInstanceOf(Toolbar);
      });
    });

    describe('#content', () => {
      it('should be the notebook content widget', () => {
        const panel = utils.createNotebookPanel(context);
        expect(panel.content).toBeInstanceOf(Notebook);
      });
    });

    describe('#context', () => {
      it('should get the document context for the widget', () => {
        const panel = utils.createNotebookPanel(context);
        expect(panel.context).toBe(context);
      });
    });

    describe('#viewOnly', () => {
      it('should be false for a read-only model by default', () => {
        const panel = utils.createNotebookPanel(context);
        context.model.readOnly = true;
        expect(panel.viewOnly).toBe(false);
      });

      it('should be true for a read-only model when `openReadOnlyInViewOnlyMode` is true', () => {
        const panel = utils.createNotebookPanel(context);
        panel.content.notebookConfig = {
          ...panel.content.notebookConfig,
          openReadOnlyInViewOnlyMode: true
        };
        context.model.readOnly = true;
        expect(panel.viewOnly).toBe(true);
      });

      it('should follow `openReadOnlyInViewOnlyMode` set with `setConfig()`', () => {
        const panel = utils.createNotebookPanel(context);
        panel.content.notebookConfig = {
          ...panel.content.notebookConfig,
          openReadOnlyInViewOnlyMode: true
        };
        context.model.readOnly = true;
        panel.setConfig({
          editorConfig: panel.content.editorConfig,
          notebookConfig: {
            ...panel.content.notebookConfig,
            openReadOnlyInViewOnlyMode: false
          },
          kernelShutdown: false,
          autoStartDefault: false
        });
        expect(panel.viewOnly).toBe(false);
      });
    });

    describe('#_updateSpec()', () => {
      it('should preserve the previous display name when the spec is unavailable', async () => {
        const panel = utils.createNotebookPanel(context);
        context.model.setMetadata('kernelspec', {
          name: 'python3',
          display_name: 'Python 3 ML',
          language: 'python'
        });
        const updateSpec = (
          panel as unknown as {
            _updateSpec: (kernel: {
              name: string;
              spec: Promise<undefined>;
            }) => Promise<void>;
          }
        )._updateSpec;

        await updateSpec.call(panel, {
          name: 'python3',
          spec: Promise.resolve(undefined)
        });

        expect(context.model.getMetadata('kernelspec')).toEqual({
          name: 'python3',
          display_name: 'Python 3 ML',
          language: 'python'
        });
      });

      it('should not preserve metadata from a different kernel', async () => {
        const panel = utils.createNotebookPanel(context);
        context.model.setMetadata('kernelspec', {
          name: 'python3',
          display_name: 'Python 3 ML',
          language: 'python'
        });
        const updateSpec = (
          panel as unknown as {
            _updateSpec: (kernel: {
              name: string;
              spec: Promise<undefined>;
            }) => Promise<void>;
          }
        )._updateSpec;

        await updateSpec.call(panel, {
          name: 'julia-1.10',
          spec: Promise.resolve(undefined)
        });

        expect(context.model.getMetadata('kernelspec')).toEqual({
          name: 'julia-1.10',
          display_name: 'julia-1.10',
          language: undefined
        });
      });
    });

    const PNG_DATA: nbformat.IMimeBundle = {
      'image/png': 'aW1hZ2UtZGF0YQ=='
    };
    const OTHER_PNG_DATA: nbformat.IMimeBundle = {
      'image/png': 'b3RoZXItZGF0YQ=='
    };

    const setupPanel = async (
      cells: Array<{
        source: string;
        attachments?: nbformat.IAttachments;
      }>
    ): Promise<NotebookPanel> => {
      const panel = utils.createNotebookPanel(context);
      await context.initialize(true);
      await context.ready;
      context.model.fromJSON({
        nbformat: 4,
        nbformat_minor: 5,
        metadata: {},
        cells: cells.map(cell => ({
          cell_type: 'markdown',
          metadata: {},
          source: cell.source,
          ...(cell.attachments ? { attachments: cell.attachments } : {})
        }))
      });
      return panel;
    };

    describe('#_onContentChanged()', () => {
      it('should give a markdown cell an attachment it refers to before saving', async () => {
        const panel = await setupPanel([
          { source: 'Cell A', attachments: { 'chart.png': PNG_DATA } },
          { source: 'Cell B' }
        ]);
        const cellB = panel.model!.cells.get(1) as IMarkdownCellModel;

        cellB.sharedModel.setSource('![chart.png](attachment:chart.png)');
        for (let i = 0; i < 40 && !cellB.attachments.has('chart.png'); i++) {
          await sleep(50);
        }

        expect(cellB.attachments.get('chart.png')?.toJSON()).toEqual(PNG_DATA);
      });
    });

    describe('#_onSave()', () => {
      it('should move an unreferenced attachment to another markdown cell that references it', async () => {
        const panel = await setupPanel([
          { source: 'Cell A', attachments: { 'chart.png': PNG_DATA } },
          { source: '![chart.png](attachment:chart.png)' }
        ]);

        await context.save();

        const cellA = panel.model!.cells.get(0) as IMarkdownCellModel;
        const cellB = panel.model!.cells.get(1) as IMarkdownCellModel;
        expect(cellA.attachments.has('chart.png')).toBe(false);
        expect(cellB.attachments.get('chart.png')?.toJSON()).toEqual(PNG_DATA);
      });

      it('should remove an attachment not referenced by any cell', async () => {
        const panel = await setupPanel([
          { source: 'Cell A', attachments: { 'chart.png': PNG_DATA } },
          { source: 'Cell B' }
        ]);

        await context.save();

        const cellA = panel.model!.cells.get(0) as IMarkdownCellModel;
        const cellB = panel.model!.cells.get(1) as IMarkdownCellModel;
        expect(cellA.attachments.has('chart.png')).toBe(false);
        expect(cellB.attachments.has('chart.png')).toBe(false);
      });

      it('should not overwrite an existing attachment with the same key in the target cell', async () => {
        const panel = await setupPanel([
          { source: 'Cell A', attachments: { 'chart.png': PNG_DATA } },
          {
            source: '![chart.png](attachment:chart.png)',
            attachments: { 'chart.png': OTHER_PNG_DATA }
          }
        ]);

        await context.save();

        const cellA = panel.model!.cells.get(0) as IMarkdownCellModel;
        const cellB = panel.model!.cells.get(1) as IMarkdownCellModel;
        expect(cellA.attachments.has('chart.png')).toBe(false);
        expect(cellB.attachments.get('chart.png')?.toJSON()).toEqual(
          OTHER_PNG_DATA
        );
      });

      it('should keep an attachment still referenced by its own cell', async () => {
        const panel = await setupPanel([
          {
            source: '![chart.png](attachment:chart.png)',
            attachments: { 'chart.png': PNG_DATA }
          },
          { source: 'Cell B' }
        ]);

        await context.save();

        const cellA = panel.model!.cells.get(0) as IMarkdownCellModel;
        const cellB = panel.model!.cells.get(1) as IMarkdownCellModel;
        expect(cellA.attachments.get('chart.png')?.toJSON()).toEqual(PNG_DATA);
        expect(cellB.attachments.has('chart.png')).toBe(false);
      });

      it('should copy an attachment to a cell that references it when the source cell still does', async () => {
        const panel = await setupPanel([
          {
            source: '![chart.png](attachment:chart.png)',
            attachments: { 'chart.png': PNG_DATA }
          },
          { source: '![chart.png](attachment:chart.png)' }
        ]);

        await context.save();

        const cellA = panel.model!.cells.get(0) as IMarkdownCellModel;
        const cellB = panel.model!.cells.get(1) as IMarkdownCellModel;
        expect(cellA.attachments.get('chart.png')?.toJSON()).toEqual(PNG_DATA);
        expect(cellB.attachments.get('chart.png')?.toJSON()).toEqual(PNG_DATA);
      });

      it('should keep every version of an attachment when the name is ambiguous', async () => {
        const panel = await setupPanel([
          { source: 'Cell A', attachments: { 'sample.png': PNG_DATA } },
          {
            source: '![sample.png](attachment:sample.png)',
            attachments: { 'sample.png': OTHER_PNG_DATA }
          },
          { source: '![sample.png](attachment:sample.png)' }
        ]);

        await context.save();

        const cellA = panel.model!.cells.get(0) as IMarkdownCellModel;
        const cellB = panel.model!.cells.get(1) as IMarkdownCellModel;
        const cellC = panel.model!.cells.get(2) as IMarkdownCellModel;
        expect(cellA.attachments.get('sample.png')?.toJSON()).toEqual(PNG_DATA);
        expect(cellB.attachments.get('sample.png')?.toJSON()).toEqual(
          OTHER_PNG_DATA
        );
        expect(cellC.attachments.has('sample.png')).toBe(false);
      });
    });

    describe('#dispose()', () => {
      it('should dispose of the resources used by the widget', () => {
        const panel = utils.createNotebookPanel(context);
        panel.dispose();
        expect(panel.isDisposed).toBe(true);
      });

      it('should be safe to call more than once', () => {
        const panel = utils.createNotebookPanel(context);
        panel.dispose();
        panel.dispose();
        expect(panel.isDisposed).toBe(true);
      });
    });

    describe('#kernelLock', () => {
      it('should apply the `kernel_lock` metadata to the kernel preference on load', async () => {
        const panel = utils.createNotebookPanel(context);
        await context.initialize(true);
        await context.ready;
        panel.model!.setMetadata('kernel_lock', true);
        // The metadata change propagates into the kernel preference.
        expect(context.sessionContext.kernelPreference.locked).toBe(true);
      });

      it('should propagate later `kernel_lock` metadata changes to the preference', async () => {
        const panel = utils.createNotebookPanel(context);
        await context.initialize(true);
        await context.ready;
        expect(context.sessionContext.kernelPreference.locked).toBeFalsy();

        // Changing the metadata directly (e.g. from the Common Tools dropdown)
        // must be reflected in the kernel preference.
        panel.model!.setMetadata('kernel_lock', true);
        expect(context.sessionContext.kernelPreference.locked).toBe(true);

        panel.model!.setMetadata('kernel_lock', false);
        expect(context.sessionContext.kernelPreference.locked).toBe(false);
      });

      it('should persist preference lock changes into the metadata', async () => {
        const panel = utils.createNotebookPanel(context);
        await context.initialize(true);
        await context.ready;

        // Locking through the kernel dialog must be written to the notebook metadata.
        context.sessionContext.kernelPreference = {
          ...context.sessionContext.kernelPreference,
          locked: true
        };
        expect(panel.model!.getMetadata('kernel_lock')).toBe(true);

        context.sessionContext.kernelPreference = {
          ...context.sessionContext.kernelPreference,
          locked: false
        };
        expect(panel.model!.getMetadata('kernel_lock')).toBeUndefined();
      });

      it('should keep the `kernel_lock` metadata of a notebook that the context cannot save', async () => {
        const manager = new ServiceManagerMock();
        const saved = new NotebookModel();
        saved.setMetadata('kernel_lock', true);
        await manager.contents.save('locked.ipynb', {
          type: 'notebook',
          format: 'json',
          content: saved.toJSON()
        });
        saved.dispose();
        const lockedContext = new Context<INotebookModel>({
          manager,
          factory: new NotebookModelFactory(),
          path: 'locked.ipynb'
        });
        // As for a read-only file or a collaborative document.
        jest.spyOn(lockedContext, 'canSave', 'get').mockReturnValue(false);
        const panel = utils.createNotebookPanel(lockedContext);
        await lockedContext.initialize(false);
        await lockedContext.ready;

        expect(panel.model!.getMetadata('kernel_lock')).toBe(true);
        lockedContext.dispose();
      });

      it('should keep the `kernel_lock` metadata when a preference without `locked` is set', async () => {
        const panel = utils.createNotebookPanel(context);
        await context.ready;
        panel.model!.setMetadata('kernel_lock', true);

        context.sessionContext.kernelPreference = { autoStartDefault: true };
        expect(panel.model!.getMetadata('kernel_lock')).toBe(true);
      });

      it('should restart the locked kernel after switching, locking and shutting down', async () => {
        context.dispose();
        context = await initNotebookContext({ startKernel: true });
        const panel = utils.createNotebookPanel(context);
        await context.ready;
        const sessionContext = context.sessionContext;
        const first = sessionContext.session!.kernel!.name;
        const specs = sessionContext.specsManager.specs!;
        const second = Object.keys(specs.kernelspecs).find(
          name => name !== first
        )!;

        // Switch to another kernel, then lock it.
        const specUpdated = testEmission(panel.model!.metadataChanged, {
          find: () => panel.model!.defaultKernelName === second
        });
        await sessionContext.changeKernel({ name: second });
        await specUpdated;
        sessionContext.kernelPreference = {
          ...sessionContext.kernelPreference,
          locked: true
        };
        // The restart should use the locked kernel.
        await sessionContext.shutdown();
        await new SessionContextDialogs().restart(sessionContext);

        expect(sessionContext.session?.kernel?.name).toBe(second);
        expect(panel.model!.defaultKernelName).toBe(second);
        expect(panel.model!.getMetadata('kernel_lock')).toBe(true);
      }, 30000);
    });

    describe('.ContentFactory', () => {
      describe('#constructor', () => {
        it('should create a new ContentFactory', () => {
          const factory = new NotebookPanel.ContentFactory({
            editorFactory: utils.editorFactory
          });
          expect(factory).toBeInstanceOf(NotebookPanel.ContentFactory);
        });
      });

      describe('#NBTestUtils.createNotebook()', () => {
        it('should create a notebook widget', () => {
          const options = {
            contentFactory: contentFactory,
            rendermime: utils.defaultRenderMime(),
            mimeTypeService: utils.mimeTypeService
          };
          expect(contentFactory.createNotebook(options)).toBeInstanceOf(
            Notebook
          );
        });
      });
    });
  });
});
