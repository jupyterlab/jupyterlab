// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { LabIcon } from '@jupyterlab/ui-components';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

const fooSvgstr = fs.readFileSync(path.join(__dirname, 'foo.svg'), {
  encoding: 'utf8'
});

const barSvgstr = fs.readFileSync(path.join(__dirname, 'bar.svg'), {
  encoding: 'utf8'
});

const fooIcon = new LabIcon({
  name: 'test-ui-components:foo',
  svgstr: fooSvgstr
});

describe('@jupyterlab/ui-components', () => {
  describe('svg import', () => {
    it('should hold a string with the raw contents of an svg', () => {
      expect(
        fooSvgstr.startsWith(`<svg width="24" height="24" viewBox="0 0 24 24"`)
      ).toBe(true);
    });
  });

  describe('LabIcon', () => {
    describe('attribute .svgstr', () => {
      it('should hold a string with the raw contents of an svg', () => {
        expect(
          fooIcon.svgstr.startsWith(
            `<svg width="24" height="24" viewBox="0 0 24 24"`
          )
        ).toBe(true);
      });
    });

    describe('#react', () => {
      let host: HTMLElement;
      let root: Root;

      beforeAll(() => {
        Object.assign(window, { IS_REACT_ACT_ENVIRONMENT: true });
      });

      beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
      });

      afterEach(() => {
        act(() => root.unmount());
        host.remove();
        jest.restoreAllMocks();
      });

      it('should render the svg children without setting innerHTML', () => {
        const setInnerHTML = jest.spyOn(Element.prototype, 'innerHTML', 'set');

        act(() => root.render(React.createElement(fooIcon.react)));

        expect(setInnerHTML).not.toHaveBeenCalled();
        const svg = host.querySelector('svg');
        expect(svg?.querySelector('g > rect.jp-icon3')).not.toBeNull();
        expect(svg?.querySelector('g > path.jp-icon1')).not.toBeNull();
        expect(svg?.querySelector('defs > clipPath')).not.toBeNull();
      });

      it('should forward an object ref to the svg element', () => {
        const ref = React.createRef<SVGElement>();

        act(() => root.render(React.createElement(fooIcon.react, { ref })));

        expect(ref.current).toBe(host.querySelector('svg'));
      });

      it('should forward a callback ref to the svg element', () => {
        const ref = jest.fn();

        act(() => root.render(React.createElement(fooIcon.react, { ref })));

        expect(ref).toHaveBeenLastCalledWith(host.querySelector('svg'));
      });

      it('should keep the svg children when the callback ref changes', () => {
        act(() =>
          root.render(React.createElement(fooIcon.react, { ref: () => {} }))
        );
        const rect = host.querySelector('rect');
        const ref = jest.fn();

        act(() => root.render(React.createElement(fooIcon.react, { ref })));

        expect(host.querySelector('rect')).toBe(rect);
        expect(ref).toHaveBeenLastCalledWith(host.querySelector('svg'));
      });

      it('should replace the svg children when svgstr changes', () => {
        const icon = new LabIcon({
          name: 'test-ui-components:replaced',
          svgstr: fooSvgstr
        });
        act(() => root.render(React.createElement(icon.react)));
        expect(host.querySelector('rect')?.getAttribute('fill')).toBeNull();

        act(() => {
          icon.svgstr = barSvgstr;
        });

        expect(host.querySelectorAll('rect')).toHaveLength(1);
        expect(host.querySelector('rect')?.getAttribute('fill')).toBe(
          '#616161'
        );
      });

      it('should fill the svg element again when it is remounted', () => {
        act(() =>
          root.render(React.createElement(fooIcon.react, { tag: 'div' }))
        );

        act(() =>
          root.render(React.createElement(fooIcon.react, { tag: 'span' }))
        );

        expect(host.querySelector('span > svg rect.jp-icon3')).not.toBeNull();
      });
    });
  });
});
