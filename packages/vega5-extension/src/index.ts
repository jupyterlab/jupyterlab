/* -----------------------------------------------------------------------------
| Copyright (c) Jupyter Development Team.
| Distributed under the terms of the Modified BSD License.
|----------------------------------------------------------------------------*/
/**
 * @packageDocumentation
 * @module vega5-extension
 */

import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import { nullTranslator } from '@jupyterlab/translation';
import type { JSONObject } from '@lumino/coreutils';
import { Widget } from '@lumino/widgets';
import type * as D3DsvModuleType from 'd3-dsv';
import type * as VegaModuleType from 'vega-embed';
import type * as VegaInterpreterModuleType from 'vega-interpreter';

/**
 * The CSS class to add to the Vega and Vega-Lite widget.
 */
const VEGA_COMMON_CLASS = 'jp-RenderedVegaCommon5';

/**
 * The CSS class to add to the Vega.
 */
const VEGA_CLASS = 'jp-RenderedVega5';

/**
 * The CSS class to add to the Vega-Lite.
 */
const VEGALITE_CLASS = 'jp-RenderedVegaLite';

/**
 * The MIME type for Vega.
 *
 * #### Notes
 * The version of this follows the major version of Vega.
 */
export const VEGA_MIME_TYPE = 'application/vnd.vega.v5+json';

/**
 * The MIME type for Vega.
 *
 * #### Notes
 * The version of this follows the major version of Vega.
 */
export const VEGA6_MIME_TYPE = 'application/vnd.vega.v6+json';

/**
 * The MIME type for Vega-Lite.
 *
 * #### Notes
 * The version of this follows the major version of Vega-Lite.
 */
export const VEGALITE3_MIME_TYPE = 'application/vnd.vegalite.v3+json';

/**
 * The MIME type for Vega-Lite.
 *
 * #### Notes
 * The version of this follows the major version of Vega-Lite.
 */
export const VEGALITE4_MIME_TYPE = 'application/vnd.vegalite.v4+json';

/**
 * The MIME type for Vega-Lite.
 *
 * #### Notes
 * The version of this follows the major version of Vega-Lite.
 */
export const VEGALITE5_MIME_TYPE = 'application/vnd.vegalite.v5+json';

/**
 * The MIME type for Vega-Lite.
 *
 * #### Notes
 * The version of this follows the major version of Vega-Lite.
 */
export const VEGALITE6_MIME_TYPE = 'application/vnd.vegalite.v6+json';

/**
 * A widget for rendering Vega or Vega-Lite data, for usage with rendermime.
 */
export class RenderedVega extends Widget implements IRenderMime.IRenderer {
  private _result: VegaModuleType.Result;

  /**
   * Create a new widget for rendering Vega/Vega-Lite.
   */
  constructor(options: IRenderMime.IRendererOptions) {
    super();
    this._mimeType = options.mimeType;
    this._resolver = options.resolver;
    this._translator = options.translator ?? nullTranslator;
    this._mode =
      this._mimeType === VEGA_MIME_TYPE || this._mimeType === VEGA6_MIME_TYPE
        ? 'vega'
        : 'vega-lite';
    this.addClass(VEGA_COMMON_CLASS);
    this.addClass(this._mode === 'vega' ? VEGA_CLASS : VEGALITE_CLASS);
  }

  /**
   * Render Vega/Vega-Lite into this widget's node.
   */
  async renderModel(model: IRenderMime.IMimeModel): Promise<void> {
    const spec = model.data[this._mimeType] as JSONObject | undefined;
    if (spec === undefined) {
      return;
    }

    // Vega's data loader fetches URLs with the user's session, so an
    // untrusted spec is only rendered once the user asks for it.
    if (!model.trusted && !this._renderUntrusted) {
      if (this._result) {
        this._result.finalize();
      }
      this._renderPrompt(model);
      return;
    }

    const metadata = model.metadata[this._mimeType] as
      | {
          embed_options?: VegaModuleType.EmbedOptions;
        }
      | undefined;
    const embedOptions =
      metadata && metadata.embed_options ? metadata.embed_options : {};

    // If the JupyterLab theme is dark, render this using a dark Vega theme.
    let bodyThemeDark = document.body.dataset.jpThemeLight === 'false';
    if (bodyThemeDark) {
      embedOptions.theme = 'dark';
    }

    const { vega, expressionInterpreter } = await Private.ensureVega();

    const el = document.createElement('div');

    // clear the output before attaching a chart
    this.node.textContent = '';
    this.node.appendChild(el);

    if (this._result) {
      this._result.finalize();
    }

    const loader = vega.vega.loader({
      http: { credentials: 'same-origin' }
    });
    const sanitize = async (
      uri: string,
      options: Parameters<typeof loader.sanitize>[1]
    ) => {
      // Use the resolver for any URIs it wants to handle
      const resolver = this._resolver;
      if (resolver?.isLocal && resolver.isLocal(uri)) {
        const absPath = await resolver.resolveUrl(uri);
        uri = await resolver.getDownloadUrl(absPath);
      }
      return loader.sanitize(uri, options);
    };

    this._result = await vega.default(el, spec, {
      actions: true,
      defaultStyle: true,
      ...embedOptions,
      mode: this._mode,
      // Evaluate expressions without the `Function` constructor, which a
      // Trusted Types policy blocks.
      ast: true,
      expr: expressionInterpreter,
      loader: { ...loader, sanitize }
    });

    if (model.data['image/png']) {
      return;
    }

    // Add png representation of vega chart to output
    const scaleFactor = embedOptions.scaleFactor;
    const imageURL = await this._result.view.toImageURL(
      'png',
      typeof scaleFactor === 'number' ? scaleFactor : scaleFactor?.png
    );
    model.setData({
      data: { ...model.data, 'image/png': imageURL.split(',')[1] }
    });
  }

  dispose(): void {
    if (this._result) {
      this._result.finalize();
    }
    super.dispose();
  }

  /**
   * Show a button that renders an untrusted spec on request.
   *
   * The choice holds for later models given to this renderer, so that a Vega
   * file keeps rendering while it is edited.
   */
  private _renderPrompt(model: IRenderMime.IMimeModel): void {
    const trans = this._translator.load('jupyterlab');
    const pre = document.createElement('pre');
    pre.textContent = trans.__(
      'This Vega chart is from an untrusted source. Rendering it can run code from the chart specification within your JupyterLab session.'
    );
    const button = document.createElement('button');
    button.textContent = trans.__('Render');
    button.onclick = () => {
      button.disabled = true;
      this._renderUntrusted = true;
      this.renderModel(model).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        const errorPre = document.createElement('pre');
        errorPre.textContent = trans.__('Javascript Error: %1', message);
        this.node.appendChild(errorPre);
      });
    };

    this.node.textContent = '';
    this.node.appendChild(pre);
    this.node.appendChild(button);
  }

  private _mimeType: string;
  private _mode: VegaModuleType.Mode;
  private _resolver: IRenderMime.IResolver | null;
  private _translator: IRenderMime.ITranslator;
  private _renderUntrusted = false;
}

/**
 * A mime renderer factory for vega data.
 */
export const rendererFactory: IRenderMime.IRendererFactory = {
  safe: false,
  mimeTypes: [
    VEGA_MIME_TYPE,
    VEGA6_MIME_TYPE,
    VEGALITE3_MIME_TYPE,
    VEGALITE4_MIME_TYPE,
    VEGALITE5_MIME_TYPE,
    VEGALITE6_MIME_TYPE
  ],
  createRenderer: options => new RenderedVega(options)
};

const extension: IRenderMime.IExtension = {
  id: '@jupyterlab/vega5-extension:factory',
  description:
    'Provides a renderer for Vega 5 and 6, and Vega-Lite 3 to 6 content.',
  rendererFactory,
  rank: 57,
  dataType: 'json',
  documentWidgetFactoryOptions: [
    {
      name: 'Vega5',
      primaryFileType: 'vega5',
      fileTypes: ['vega5', 'json'],
      defaultFor: ['vega5']
    },
    {
      name: 'Vega-Lite5',
      primaryFileType: 'vega-lite5',
      fileTypes: ['vega-lite3', 'vega-lite4', 'vega-lite5', 'json'],
      defaultFor: ['vega-lite3', 'vega-lite4', 'vega-lite5']
    }
  ],
  fileTypes: [
    {
      mimeTypes: [VEGA_MIME_TYPE],
      name: 'vega5',
      extensions: ['.vg', '.vg.json', '.vega'],
      icon: 'ui-components:vega'
    },
    {
      mimeTypes: [VEGALITE5_MIME_TYPE],
      name: 'vega-lite5',
      extensions: ['.vl', '.vl.json', '.vegalite'],
      icon: 'ui-components:vega'
    },
    {
      mimeTypes: [VEGALITE4_MIME_TYPE],
      name: 'vega-lite4',
      extensions: [],
      icon: 'ui-components:vega'
    },
    {
      mimeTypes: [VEGALITE3_MIME_TYPE],
      name: 'vega-lite3',
      extensions: [],
      icon: 'ui-components:vega'
    }
  ]
};

export default extension;

/**
 * A namespace for private module data.
 */
namespace Private {
  /**
   * The lazy-loaded Vega libraries.
   */
  export interface IVega {
    vega: typeof VegaModuleType;
    expressionInterpreter: typeof VegaInterpreterModuleType.expressionInterpreter;
  }

  /**
   * A Promise for the initial load of vega.
   */
  export let vegaReady: Promise<IVega>;

  /**
   * Lazy-load and cache vega-embed and vega-interpreter.
   */
  export function ensureVega(): Promise<IVega> {
    if (vegaReady) {
      return vegaReady;
    }

    vegaReady = Promise.all([
      import('vega-embed'),
      import('vega-interpreter'),
      import('d3-dsv')
    ]).then(([vega, { expressionInterpreter }, { dsvFormat }]) => {
      // vega-interpreter reads `datetime(x)` with a number as a year, while
      // Vega-Lite writes temporal numbers as `datetime(1600000000000)`. The
      // registration also replaces the generated-code version, in other
      // extensions too, since module federation shares Vega with them; it
      // returns exactly what generated code returns.
      vega.vega.expressionFunction(
        'datetime',
        (...args: unknown[]): Date => Reflect.construct(Date, args)
      );
      registerDelimitedReaders(vega.vega, dsvFormat);
      return { vega, expressionInterpreter };
    });

    return vegaReady;
  }

  /**
   * The format options of a Vega `csv`, `tsv` or `dsv` data source.
   */
  interface IDelimitedFormat {
    delimiter: string;
    header?: string[];
  }

  /**
   * Replace Vega's `csv`, `tsv` and `dsv` readers, whose d3-dsv `parse` makes
   * a function with the `Function` constructor for each header row. Module
   * federation shares Vega with other extensions, so they get these readers
   * too; the readers return exactly what d3-dsv's `parse` returns.
   */
  function registerDelimitedReaders(
    vega: typeof VegaModuleType.vega,
    dsvFormat: typeof D3DsvModuleType.dsvFormat
  ): void {
    // vega-typings does not declare `formats`.
    if (!('formats' in vega) || typeof vega.formats !== 'function') {
      return;
    }
    const read = (data: unknown, format: IDelimitedFormat) => {
      let text = String(data);
      if (format.header) {
        text =
          format.header.map(vega.stringValue).join(format.delimiter) +
          '\n' +
          text;
      }
      const [columns = [], ...rows] = dsvFormat(format.delimiter).parseRows(
        text
      );
      const objects = rows.map(row => {
        const object: Record<string, string> = {};
        columns.forEach((column, i) => {
          object[column] = row[i] || '';
        });
        return object;
      });
      return Object.assign(objects, { columns });
    };
    const reader = (delimiter?: string) =>
      Object.assign(
        (data: unknown, format: IDelimitedFormat) =>
          read(
            data,
            delimiter === undefined ? format : { ...format, delimiter }
          ),
        { responseType: 'text' }
      );
    vega.formats('csv', reader(','));
    vega.formats('tsv', reader('\t'));
    vega.formats('dsv', reader());
  }
}
