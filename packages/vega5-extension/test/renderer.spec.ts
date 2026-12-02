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
  VEGALITE5_MIME_TYPE
} from '@jupyterlab/vega5-extension';
import { PromiseDelegate } from '@lumino/coreutils';
import {
  DEFAULT_SIZE,
  getPNGSize,
  SCALE_FACTOR_PROP,
  VEGALITE5_RENDERER,
  VEGALITE5_RENDERER_OPTIONS,
  VEGALITE5_SPEC
} from './utils';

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
  });
});
