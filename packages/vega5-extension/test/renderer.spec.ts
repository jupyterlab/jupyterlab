// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import {
  MimeModel,
  RenderMimeRegistry,
  standardRendererFactories
} from '@jupyterlab/rendermime';
import {
  RenderedVega,
  rendererFactory,
  VEGA6_MIME_TYPE,
  VEGA_MIME_TYPE,
  VEGALITE5_MIME_TYPE,
  VEGALITE6_MIME_TYPE
} from '@jupyterlab/vega5-extension';
import type { JSONObject } from '@lumino/coreutils';
import { PromiseDelegate } from '@lumino/coreutils';
import { dsvFormat } from 'd3-dsv';
import * as vega from 'vega';
import {
  DEFAULT_SIZE,
  getPNGSize,
  recordFunctionCalls,
  SCALE_FACTOR_PROP,
  VEGALITE5_RENDERER,
  VEGALITE5_RENDERER_OPTIONS,
  VEGALITE5_SPEC
} from './utils';

/**
 * Evaluate a Vega expression with the code that Vega generates for it.
 */
function evaluateGeneratedCode(expression: string): unknown {
  const { code } = vega.codegenExpression({ globalvar: 'global' })(
    vega.parseExpression(expression)
  );
  return Function(`return ${code};`)();
}

/**
 * Get the reader that Vega uses for a data format type.
 */
function getVegaReader(
  type: string
): (data: string, format: object) => unknown {
  // vega-typings does not declare `formats`.
  const formats: unknown = Reflect.get(vega, 'formats');
  if (typeof formats !== 'function') {
    throw new Error('vega.formats is missing');
  }
  return formats(type);
}

/**
 * Render a Vega spec with the given data sources.
 */
async function renderVegaData(data: JSONObject[]): Promise<RenderedVega> {
  const renderer = new RenderedVega({
    ...VEGALITE5_RENDERER_OPTIONS,
    mimeType: VEGA_MIME_TYPE
  });
  await renderer.renderModel(
    new MimeModel({
      data: {
        [VEGA_MIME_TYPE]: {
          $schema: 'https://vega.github.io/schema/vega/v5.json',
          data
        }
      },
      trusted: true
    })
  );
  return renderer;
}

/**
 * A Vega 6 bar chart.
 */
const VEGA6_SPEC: JSONObject = {
  $schema: 'https://vega.github.io/schema/vega/v6.json',
  width: 100,
  height: 100,
  data: [
    {
      name: 'table',
      values: [
        { a: 'A', b: 28 },
        { a: 'B', b: 55 }
      ]
    }
  ],
  scales: [
    {
      name: 'x',
      type: 'band',
      domain: { data: 'table', field: 'a' },
      range: 'width'
    },
    { name: 'y', domain: { data: 'table', field: 'b' }, range: 'height' }
  ],
  marks: [
    {
      type: 'rect',
      from: { data: 'table' },
      encode: {
        enter: {
          x: { scale: 'x', field: 'a' },
          width: { scale: 'x', band: 1 },
          y: { scale: 'y', field: 'b' },
          y2: { scale: 'y', value: 0 },
          description: { signal: "'a: ' + datum.a + '; b: ' + datum.b" }
        }
      }
    }
  ]
};

/**
 * A Vega-Lite 6 bar chart with a selection and a tooltip, as Altair 6 writes it.
 */
const ALTAIR6_SPEC: JSONObject = {
  config: { view: { continuousWidth: 300, continuousHeight: 300 } },
  data: {
    values: [
      { a: 'A', b: 28 },
      { a: 'B', b: 55 }
    ]
  },
  mark: { type: 'bar' },
  encoding: {
    color: {
      condition: { param: 'param_b0509077081ffd8a', value: 'steelblue' },
      value: 'lightgray'
    },
    tooltip: [
      { field: 'a', type: 'nominal' },
      { field: 'b', type: 'quantitative' }
    ],
    x: { field: 'a', type: 'nominal' },
    y: { field: 'b', type: 'quantitative' }
  },
  params: [
    {
      name: 'param_b0509077081ffd8a',
      select: { type: 'point', fields: ['a'] }
    }
  ],
  title: 'Altair 6',
  $schema: 'https://vega.github.io/schema/vega-lite/v6.4.1.json'
};

describe('@jupyterlab/vega5-extension', () => {
  describe('rendererFactory', () => {
    it('should not be chosen for untrusted output', () => {
      const registry = new RenderMimeRegistry({
        initialFactories: standardRendererFactories
      });
      registry.addFactory(rendererFactory, 57);
      const bundle = {
        [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC,
        'text/plain': 'alt.Chart(...)'
      };

      expect(registry.preferredMimeType(bundle, 'ensure')).toBe('text/plain');
      expect(registry.preferredMimeType(bundle, 'any')).toBe(
        VEGALITE5_MIME_TYPE
      );
    });
  });

  describe('RenderedVega', () => {
    it('should not render an untrusted model until the user asks', async () => {
      const renderer = new RenderedVega(VEGALITE5_RENDERER_OPTIONS);
      const rendered = new PromiseDelegate<void>();
      const model = new MimeModel({
        data: {
          [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC
        },
        // Called when the renderer attaches the PNG representation.
        callback: () => rendered.resolve()
      });
      await renderer.renderModel(model);

      expect(renderer.node.querySelector('.vega-embed')).toBeNull();
      expect(model).not.toHaveProperty('data.image/png');

      const button = renderer.node.querySelector('button');
      expect(button).not.toBeNull();
      button!.click();
      await rendered.promise;

      expect(renderer.node.querySelector('.vega-embed')).not.toBeNull();
      expect(renderer.node.querySelector('button')).toBeNull();
      expect(model).toHaveProperty('data.image/png');

      // Once allowed, later updates of the same content render directly.
      await renderer.renderModel(
        new MimeModel({ data: { [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC } })
      );
      expect(renderer.node.querySelector('.vega-embed')).not.toBeNull();
      renderer.dispose();
    });

    it('should render once when Render is clicked twice', async () => {
      const renderer = new RenderedVega(VEGALITE5_RENDERER_OPTIONS);
      const rendered = new PromiseDelegate<void>();
      await renderer.renderModel(
        new MimeModel({
          data: { [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC },
          callback: () => rendered.resolve()
        })
      );
      const renderModel = jest.spyOn(renderer, 'renderModel');

      const button = renderer.node.querySelector('button')!;
      button.click();
      button.click();
      await rendered.promise;

      expect(renderModel).toHaveBeenCalledTimes(1);
      renderer.dispose();
    });

    it('should show an error when rendering fails after Render is clicked', async () => {
      const renderer = new RenderedVega(VEGALITE5_RENDERER_OPTIONS);
      await renderer.renderModel(
        new MimeModel({ data: { [VEGALITE5_MIME_TYPE]: {} } })
      );
      const renderModel = jest.spyOn(renderer, 'renderModel');

      renderer.node.querySelector('button')!.click();
      await renderModel.mock.results[0].value.catch(() => undefined);

      expect(renderer.node.textContent).toContain('Javascript Error');
      renderer.dispose();
    });

    it('should attach a default sized PNG', async () => {
      const model = new MimeModel({
        data: {
          [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC
        },
        trusted: true
      });
      await VEGALITE5_RENDERER.renderModel(model);

      expect(model).toHaveProperty('data.image/png');
      expect(model).not.toHaveProperty(SCALE_FACTOR_PROP);
    });

    // requires `canvas`
    it.skip('should keep size of PNG', async () => {
      const model = new MimeModel({
        data: {
          [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC
        },
        trusted: true
      });
      await VEGALITE5_RENDERER.renderModel(model);

      const size = getPNGSize(model.data['image/png'] as string);

      expect(size.width).toEqual(DEFAULT_SIZE);
      expect(size.height).toEqual(DEFAULT_SIZE);
    });

    it('should attach a scaled PNG', async () => {
      const scaleFactor = 2;

      const model = new MimeModel({
        data: {
          [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC
        },
        metadata: {
          [VEGALITE5_MIME_TYPE]: {
            embed_options: {
              scaleFactor
            }
          }
        },
        trusted: true
      });
      await VEGALITE5_RENDERER.renderModel(model);

      expect(model).toHaveProperty('data.image/png');
      expect(model).toHaveProperty(SCALE_FACTOR_PROP, scaleFactor);
    });

    // requires `canvas`
    it.skip('should resize scaled PNG', async () => {
      const scaleFactor = 2;

      const model = new MimeModel({
        data: {
          [VEGALITE5_MIME_TYPE]: VEGALITE5_SPEC
        },
        metadata: {
          [VEGALITE5_MIME_TYPE]: {
            embed_options: {
              scaleFactor
            }
          }
        },
        trusted: true
      });
      await VEGALITE5_RENDERER.renderModel(model);

      const size = getPNGSize(model.data['image/png'] as string);

      expect(size.width).toEqual(DEFAULT_SIZE * scaleFactor);
      expect(size.height).toEqual(DEFAULT_SIZE * scaleFactor);
    });

    describe('#renderModel()', () => {
      const embedOptionCases: JSONObject[] = [{}, { ast: false }];

      it.each(embedOptionCases)(
        'should not use the Function constructor with embed_options %j',
        async embedOptions => {
          const renderer = new RenderedVega(VEGALITE5_RENDERER_OPTIONS);
          const model = new MimeModel({
            data: {
              [VEGALITE5_MIME_TYPE]: {
                $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
                data: {
                  values: [
                    { a: 'A', b: 28 },
                    { a: 'B', b: 55 },
                    { a: 'C', b: 43 }
                  ]
                },
                params: [
                  { name: 'threshold', expr: '40 * 2' },
                  { name: 'pick', select: 'point' }
                ],
                transform: [
                  { calculate: 'datum.b * 2', as: 'c' },
                  { filter: 'datum.c > threshold' }
                ],
                mark: 'bar',
                encoding: {
                  x: { field: 'a', type: 'nominal' },
                  y: { field: 'c', type: 'quantitative' },
                  tooltip: { field: 'c', type: 'quantitative' }
                }
              }
            },
            metadata: {
              [VEGALITE5_MIME_TYPE]: {
                embed_options: { ...embedOptions, renderer: 'svg' }
              }
            },
            trusted: true
          });

          const bodies = await recordFunctionCalls(() =>
            renderer.renderModel(model)
          );

          expect(bodies).toEqual([]);
          const labels = Array.from(
            renderer.node.querySelectorAll('.mark-rect path'),
            path => path.getAttribute('aria-label')
          );
          expect(labels).toEqual(['a: B; c: 110', 'a: C; c: 86']);
          renderer.dispose();
        }
      );

      it.each([
        { mimeType: VEGA6_MIME_TYPE, spec: VEGA6_SPEC },
        { mimeType: VEGALITE6_MIME_TYPE, spec: ALTAIR6_SPEC }
      ])('should render $mimeType output', async ({ mimeType, spec }) => {
        const registry = new RenderMimeRegistry();
        registry.addFactory(rendererFactory, 57);
        const renderer = registry.createRenderer(mimeType);

        const bodies = await recordFunctionCalls(() =>
          renderer.renderModel(
            new MimeModel({
              data: { [mimeType]: spec },
              metadata: {
                [mimeType]: { embed_options: { renderer: 'svg' } }
              },
              trusted: true
            })
          )
        );

        expect(bodies).toEqual([]);
        const labels = Array.from(
          renderer.node.querySelectorAll('.mark-rect path'),
          path => path.getAttribute('aria-label')
        );
        expect(labels).toEqual(['a: A; b: 28', 'a: B; b: 55']);
        renderer.dispose();
      });

      it('should evaluate datetime() and hypot() as generated code does', async () => {
        const expressions = [
          'datetime("2019-12-01")',
          'datetime(1600000000000)',
          'datetime(2019, 11, 1)',
          'hypot(3, 4)'
        ];
        const renderer = new RenderedVega({
          ...VEGALITE5_RENDERER_OPTIONS,
          mimeType: VEGA_MIME_TYPE
        });
        await renderer.renderModel(
          new MimeModel({
            data: {
              [VEGA_MIME_TYPE]: {
                $schema: 'https://vega.github.io/schema/vega/v5.json',
                signals: expressions.map((update, i) => ({
                  name: `s${i}`,
                  update
                }))
              }
            },
            trusted: true
          })
        );

        const view = renderer['_result'].view;
        expect(expressions.map((_, i) => view.signal(`s${i}`))).toEqual(
          expressions.map(evaluateGeneratedCode)
        );
        renderer.dispose();
      });

      it('should render a temporal scale domain given as date strings', async () => {
        const renderer = new RenderedVega(VEGALITE5_RENDERER_OPTIONS);
        await renderer.renderModel(
          new MimeModel({
            data: {
              [VEGALITE5_MIME_TYPE]: {
                $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
                data: { values: [{ date: '2019-12-15', value: 1 }] },
                mark: 'point',
                encoding: {
                  x: {
                    field: 'date',
                    type: 'temporal',
                    scale: { domain: ['2019-12-01', '2020-01-01'] }
                  },
                  y: { field: 'value', type: 'quantitative' }
                }
              }
            },
            trusted: true
          })
        );

        expect(renderer['_result'].view.scale('x').domain()).toEqual([
          new Date('2019-12-01'),
          new Date('2020-01-01')
        ]);
        renderer.dispose();
      });

      it('should read CSV and TSV data without the Function constructor', async () => {
        let renderer: RenderedVega | undefined;
        const bodies = await recordFunctionCalls(async () => {
          renderer = await renderVegaData([
            {
              name: 'csv',
              values: 'a,b\nA,1\nB,2',
              format: { type: 'csv', parse: 'auto' }
            },
            {
              name: 'tsv',
              values: 'a\tb\nA\t1\nB\t2',
              format: { type: 'tsv', parse: 'auto' }
            }
          ]);
        });

        expect(bodies).toEqual([]);
        const view = renderer!['_result'].view;
        const expected = [
          { a: 'A', b: 1 },
          { a: 'B', b: 2 }
        ];
        expect(view.data('csv')).toMatchObject(expected);
        expect(view.data('tsv')).toMatchObject(expected);
        renderer!.dispose();
      });

      it('should read data with format.header and format.parse', async () => {
        const renderer = await renderVegaData([
          {
            name: 'csv',
            values: 'A,1\nB,2',
            format: { type: 'csv', header: ['a', 'b'], parse: { b: 'number' } }
          },
          {
            name: 'dsv',
            values: 'A|1\nB|2',
            format: {
              type: 'dsv',
              delimiter: '|',
              header: ['a', 'b'],
              parse: { b: 'number' }
            }
          }
        ]);

        const view = renderer['_result'].view;
        const expected = [
          { a: 'A', b: 1 },
          { a: 'B', b: 2 }
        ];
        expect(view.data('csv')).toMatchObject(expected);
        expect(view.data('dsv')).toMatchObject(expected);
        renderer.dispose();
      });

      it.each([
        ['csv', ',', 'a,b\nA,1\nB,2'],
        ['csv', ',', 'a,b\r\nA,"x, ""y"""\r\n'],
        ['csv', ',', 'a,b,c\nA\nB,2,3,4\n\n'],
        ['csv', ',', 'a,a,__proto__,1\nw,x,y,z'],
        ['csv', ',', ''],
        ['tsv', '\t', 'a\tb\nA\t1'],
        ['dsv', '|', 'a|b\nA|1']
      ])(
        'should read %s %j as d3-dsv parse does',
        async (type, delimiter, text) => {
          // Rendering loads Vega, which registers the readers.
          (await renderVegaData([])).dispose();
          const expected = dsvFormat(delimiter).parse(text);

          let actual: unknown;
          const bodies = await recordFunctionCalls(async () => {
            actual = getVegaReader(type)(text, { delimiter });
          });

          expect(bodies).toEqual([]);
          expect(actual).toStrictEqual(expected);
          expect(actual).toHaveProperty('columns', expected.columns);
        }
      );
    });
  });
});
