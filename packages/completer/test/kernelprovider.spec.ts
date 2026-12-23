// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { KernelMessage } from '@jupyterlab/services';
import type { ICompletionContext } from '@jupyterlab/completer';
import { KernelCompleterProvider } from '@jupyterlab/completer';
import { createEditorWidget } from '@jupyterlab/completer/lib/testutils';
import {
  KernelMock,
  SessionConnectionMock
} from '@jupyterlab/services/lib/testutils';
import type { SourceChange } from '@jupyter/ydoc';

describe('completer/default/kernelprovider', () => {
  describe('KernelCompleterProvider', () => {
    const provider = new KernelCompleterProvider();
    const kernel = new KernelMock({});
    const connection = new SessionConnectionMock({}, kernel);
    const editorWidget = createEditorWidget();
    editorWidget.model.mimeType = 'text/x-python';
    const context: ICompletionContext = {
      widget: editorWidget,
      editor: editorWidget.editor,
      session: connection
    };

    afterAll(() => {
      editorWidget.dispose();
    });

    describe('#fetch()', () => {
      it('should accept results with `_jupyter_types_experimental` metadata', async () => {
        kernel.requestComplete = async (
          contents: KernelMessage.ICompleteRequestMsg['content']
        ) => {
          return {
            channel: 'shell',
            header: {
              msg_id: '8a1cb99c-fdff731a5471adf71bcccb01_103588_3078',
              msg_type: 'complete_reply',
              username: '',
              session: '8a1cb99c-fdff731a5471adf71bcccb01',
              date: '2023-05-07T13:37:29.216298Z',
              version: '5.3'
            },
            parent_header: {
              date: '2023-05-07T13:37:29.092000Z',
              msg_id: '766951ae-5117-4282-abd3-b43b569aa496',
              msg_type: 'complete_request',
              session: '7ec9fde6-c8bb-40b2-a7f3-8e1b514f7037',
              username: '',
              version: '5.2'
            },
            metadata: {},
            content: {
              matches: ['staticmethod', 'str', '%store'],
              cursor_end: 2,
              cursor_start: 0,
              metadata: {
                _jupyter_types_experimental: [
                  {
                    start: 0,
                    end: 2,
                    text: 'staticmethod',
                    type: 'class',
                    signature: ''
                  },
                  {
                    start: 0,
                    end: 2,
                    text: 'str',
                    type: 'class',
                    signature: ''
                  },
                  {
                    start: 0,
                    end: 2,
                    text: '%store',
                    type: 'magic',
                    signature: ''
                  }
                ]
              },
              status: 'ok'
            }
          };
        };

        const result = await provider.fetch({ text: 'st', offset: 2 }, context);

        expect(result).toStrictEqual({
          start: 0,
          end: 2,
          items: [
            {
              label: 'staticmethod',
              type: 'class',
              insertText: 'staticmethod'
            },
            { label: 'str', type: 'class', insertText: 'str' },
            { label: '%store', type: 'magic', insertText: '%store' }
          ]
        });
      });

      it('should convert cursor offsets between unicode character indices and JS string indices', async () => {
        let sentCursorPos: number | undefined;
        kernel.requestComplete = async (
          contents: KernelMessage.ICompleteRequestMsg['content']
        ) => {
          sentCursorPos = contents.cursor_pos;
          return {
            channel: 'shell',
            header: {} as any,
            parent_header: {} as any,
            metadata: {},
            content: {
              matches: ['waterfall'],
              cursor_end: 51,
              cursor_start: 49,
              metadata: {},
              status: 'ok'
            }
          };
        };

        const text = 'print("🔬 XRD ANALYSIS PROGRAM 🔬")\n\nwaterfall = 1\nwa';
        const result = await provider.fetch(
          { text, offset: text.length },
          context
        );

        expect(sentCursorPos).toBe(51);
        expect(result.start).toBe(51);
        expect(result.end).toBe(53);
      });

      it('should accept results without `_jupyter_types_experimental` metadata', async () => {
        kernel.requestComplete = async (
          contents: KernelMessage.ICompleteRequestMsg['content']
        ) => {
          return {
            channel: 'shell',
            header: {
              msg_id: '6bb75124-996c-45b6-80ce-cd28f490a9d2',
              session: 'fd6b9f46-6d46-4e11-b686-27f73b027f8d',
              username: '',
              date: '2023-05-07T13:10:54.600942Z',
              msg_type: 'complete_reply',
              version: '5.3'
            },
            parent_header: {
              date: '2023-05-07T13:10:54.586Z',
              msg_id: '7c93ba17-facd-44ed-b6a7-f34348a9ea42',
              msg_type: 'complete_request',
              session: 'fd6b9f46-6d46-4e11-b686-27f73b027f8d',
              username: '',
              version: '5.2'
            },
            metadata: {},
            content: {
              matches: [
                'plclust',
                'plnorm',
                'plogis',
                'plot',
                'plot.default',
                'plot.design',
                'plot.ecdf',
                'plot.function',
                'plot.new',
                'plot.spec.coherency',
                'plot.spec.phase',
                'plot.stepfun',
                'plot.ts',
                'plot.window',
                'plot.xy'
              ],
              metadata: {},
              cursor_start: 0,
              cursor_end: 2,
              status: 'ok'
            }
          };
        };

        const result = await provider.fetch({ text: 'pl', offset: 2 }, context);
        expect(result).toStrictEqual({
          start: 0,
          end: 2,
          items: [
            { label: 'plclust' },
            { label: 'plnorm' },
            { label: 'plogis' },
            { label: 'plot' },
            { label: 'plot.default' },
            { label: 'plot.design' },
            { label: 'plot.ecdf' },
            { label: 'plot.function' },
            { label: 'plot.new' },
            { label: 'plot.spec.coherency' },
            { label: 'plot.spec.phase' },
            { label: 'plot.stepfun' },
            { label: 'plot.ts' },
            { label: 'plot.window' },
            { label: 'plot.xy' }
          ]
        });
      });
    });

    describe('#shouldShowContinuousHint()', () => {
      const change = (insert: string): SourceChange => ({
        sourceChange: [{ insert }]
      });

      it.each(['a', '1', '_', '$', 'é'])(
        'should trigger for identifier character %s',
        insert => {
          expect(
            provider.shouldShowContinuousHint(false, change(insert), context)
          ).toBe(true);
        }
      );

      it.each([' ', '.', ')', ':', '\n', 'ab'])(
        'should not trigger for %j',
        insert => {
          expect(
            provider.shouldShowContinuousHint(false, change(insert), context)
          ).toBe(false);
        }
      );

      it('should not trigger while the completer is visible', () => {
        expect(
          provider.shouldShowContinuousHint(true, change('a'), context)
        ).toBe(false);
      });

      describe('with extra trigger characters', () => {
        const setSource = async (source: string): Promise<void> => {
          editorWidget.editor.model.sharedModel.setSource(source);
          editorWidget.editor.setCursorPosition({
            line: 0,
            column: source.length
          });
          // Let the shared model content reach the editor document.
          await new Promise(resolve => setTimeout(resolve, 10));
        };

        beforeEach(() => {
          provider.extraTriggerCharacters = '.';
        });

        afterEach(() => {
          provider.extraTriggerCharacters = '';
        });

        it('should trigger after a dot following an identifier', async () => {
          await setSource('str.');
          expect(
            provider.shouldShowContinuousHint(false, change('.'), context)
          ).toBe(true);
        });

        it.each(['1.', 'str..', '.', ' .'])(
          'should not trigger for %j',
          async source => {
            await setSource(source);
            expect(
              provider.shouldShowContinuousHint(false, change('.'), context)
            ).toBe(false);
          }
        );

        it.each(['Comment', 'String', 'Number'])(
          'should not trigger inside a %s token',
          type => {
            const source = 'str.';
            const tokenContext = {
              ...context,
              editor: {
                model: { mimeType: 'text/x-python' },
                getCursorPosition: () => ({ line: 0, column: source.length }),
                getLine: () => source,
                getOffsetAt: () => source.length,
                getTokenAt: () => ({ offset: 0, value: source, type })
              }
            } as unknown as ICompletionContext;
            expect(
              provider.shouldShowContinuousHint(
                false,
                change('.'),
                tokenContext
              )
            ).toBe(false);
          }
        );

        it('should not trigger for characters not configured', async () => {
          await setSource('str:');
          expect(
            provider.shouldShowContinuousHint(false, change(':'), context)
          ).toBe(false);
        });
      });

      it('should not trigger on deletions or unknown changes', () => {
        expect(
          provider.shouldShowContinuousHint(
            false,
            { sourceChange: [{ delete: 1 }] },
            context
          )
        ).toBe(false);
        expect(provider.shouldShowContinuousHint(false, {}, context)).toBe(
          false
        );
      });
    });
  });
});
