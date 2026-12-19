// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { MathJaxTypesetter } from '@jupyterlab/mathjax-extension';

describe('@jupyterlab/mathjax-extension', () => {
  describe('MathJaxTypesetter', () => {
    let typesetter: MathJaxTypesetter;
    beforeEach(() => {
      typesetter = new MathJaxTypesetter();
    });
    describe('#typeset()', () => {
      it('should typeset inline equations', async () => {
        const host = document.createElement('div');
        host.innerHTML = '$1 + 1$';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.querySelector('mjx-assistive-mml math')?.textContent).toBe(
          '1+1'
        );
      });

      it('should use the bundled TeX font', async () => {
        const host = document.createElement('div');
        host.textContent = '$x$';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(
          host.querySelector('mjx-math')?.classList.contains('TEX-N')
        ).toBe(true);
      });

      it('should typeset concurrent requests sharing a document', async () => {
        const hosts = ['1', '2', '3'].map(value => {
          const host = document.createElement('div');
          host.textContent = `$${value}$`;
          document.body.appendChild(host);
          return host;
        });
        await Promise.all(
          hosts.map(host => new MathJaxTypesetter().typeset(host))
        );
        expect(
          hosts.map(
            host => host.querySelector('mjx-assistive-mml math')?.textContent
          )
        ).toEqual(['1', '2', '3']);
      });

      it('should typeset concurrent requests with different delimiters', async () => {
        const other = new MathJaxTypesetter({ dollarInlineMath: false });
        const hosts = Array.from({ length: 6 }, (_, index) => {
          const host = document.createElement('div');
          host.textContent =
            index % 2 === 0
              ? `$\\require{physics}\\bra{${index}}$`
              : `\\(\\require{physics}\\bra{${index}}\\)`;
          document.body.appendChild(host);
          return host;
        });
        await Promise.all(
          hosts.map((host, index) =>
            (index % 2 === 0 ? typesetter : other).typeset(host)
          )
        );
        expect(
          hosts.map(
            host => host.querySelector('mjx-assistive-mml math')?.textContent
          )
        ).toEqual(['⟨0|', '⟨1|', '⟨2|', '⟨3|', '⟨4|', '⟨5|']);
      });

      it('should recover after a rendering failure', async () => {
        const host = document.createElement('div');
        host.textContent = '$1$';
        document.body.appendChild(host);
        const mathDocument = await typesetter.mathDocument();
        const render = jest
          .spyOn(mathDocument, 'renderPromise')
          .mockRejectedValueOnce(new Error('Rendering failed'));
        try {
          await expect(typesetter.typeset(host)).rejects.toThrow(
            'Rendering failed'
          );
          expect(mathDocument.options.elements).toBeUndefined();
          await typesetter.typeset(host);
          expect(
            host.querySelector('mjx-assistive-mml math')?.textContent
          ).toBe('1');
        } finally {
          render.mockRestore();
        }
      });

      it('should load a bundled optional TeX package with require', async () => {
        const host = document.createElement('div');
        host.textContent = '$\\require{physics}\\bra{x}$';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.querySelector('mjx-container')).not.toBeNull();
        expect(host.querySelector('[data-mjx-error], merror')).toBeNull();
        expect(host.querySelector('mjx-assistive-mml math')?.textContent).toBe(
          '⟨x|'
        );
      });

      it('should not let TeX set data attributes', async () => {
        const host = document.createElement('div');
        host.textContent = '$\\data{example=1}{x}$';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.querySelector('[data-example]')).toBeNull();
      });

      it('should draw mhchem reaction arrows with a bundled font', async () => {
        const host = document.createElement('div');
        host.textContent = '$\\ce{A -> B <=> C}$';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.querySelector('mjx-container')).not.toBeNull();
        expect(host.querySelector('mjx-utext')).toBeNull();
      });

      // Tests the workaround for https://github.com/mathjax/MathJax/issues/3622.
      // Drop this test with the workaround when migrating to MathJax 4.2.
      it('should draw `\\big(` and `\\Big(` with different glyphs', async () => {
        const host = document.createElement('div');
        host.textContent = '$\\big( \\Big($';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        const [big, Big] = Array.from(
          host.querySelectorAll('mjx-math mjx-c'),
          c => c.className
        );
        expect(big).not.toBe(Big);
      });

      it('should share output styles across delimiter configurations', async () => {
        const other = new MathJaxTypesetter({ dollarInlineMath: false });

        for (const [renderer, source] of [
          [typesetter, '$U$'],
          [other, '\\(V\\)'],
          [typesetter, '$W$']
        ] as const) {
          const host = document.createElement('div');
          host.textContent = source;
          document.body.appendChild(host);
          await renderer.typeset(host);
        }
        const style =
          document.querySelector<HTMLStyleElement>('#MJX-CHTML-styles');
        const rules = Array.from(
          style?.sheet?.cssRules ?? [],
          rule => rule.cssText
        ).join('');
        expect(rules).toContain('mjx-c1D448');
        expect(rules).toContain('mjx-c1D449');
        expect(rules).toContain('mjx-c1D44A');
      });

      it('should typeset block equations', async () => {
        const host = document.createElement('div');
        host.innerHTML = '$$1 + 1$$';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.querySelector('mjx-assistive-mml math')?.textContent).toBe(
          '1+1'
        );
      });

      it.each([
        '$$\\href{https://jupyter.org}{1}$$',
        '$\\href{https://jupyter.org}{1}$'
      ])('should harden remote URLs in links', async input => {
        const host = document.createElement('div');
        host.innerHTML = input;
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.innerHTML).toContain(
          '<a href="https://jupyter.org" rel="noopener" target="_blank">'
        );
      });

      it.each([
        '<a href="#section-in-notebook" target="_self">link</a>',
        '<a href="./picture.png">link</a>'
      ])('should not modify pre-existing URLs', async input => {
        const host = document.createElement('div');
        host.innerHTML = input;
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.innerHTML).toContain(input);
      });
    });

    describe('hidden nodes', () => {
      /**
       * Stand-in for `IntersectionObserver` which records the callback so
       * the test can deliver visibility changes on demand.
       */
      class FakeIntersectionObserver implements IntersectionObserver {
        static instances: FakeIntersectionObserver[] = [];

        readonly root: Element | Document | null = null;
        readonly rootMargin = '';
        readonly thresholds: readonly number[] = [];

        private _callback: IntersectionObserverCallback;
        private _targets = new Set<Element>();

        constructor(callback: IntersectionObserverCallback) {
          this._callback = callback;
          FakeIntersectionObserver.instances.push(this);
        }

        observe(target: Element): void {
          this._targets.add(target);
        }

        unobserve(target: Element): void {
          this._targets.delete(target);
        }

        disconnect(): void {
          this._targets.clear();
        }

        takeRecords(): IntersectionObserverEntry[] {
          return [];
        }

        notify(isIntersecting: boolean): void {
          const entries = [...this._targets].map(
            target =>
              ({
                isIntersecting,
                target,
                boundingClientRect: target.getBoundingClientRect(),
                intersectionRatio: isIntersecting ? 1 : 0,
                intersectionRect: target.getBoundingClientRect(),
                rootBounds: null,
                time: 0
              }) as IntersectionObserverEntry
          );
          this._callback(entries, this);
        }
      }

      const RealIntersectionObserver = window.IntersectionObserver;

      beforeEach(() => {
        FakeIntersectionObserver.instances = [];
        (window as any).IntersectionObserver = FakeIntersectionObserver;
      });

      afterEach(() => {
        window.IntersectionObserver = RealIntersectionObserver;
      });

      it('should typeset a visible node without waiting for visibility', async () => {
        const host = document.createElement('div');
        host.innerHTML = '$1 + 1$';
        document.body.appendChild(host);
        await typesetter.typeset(host);
        expect(host.querySelector('mjx-container')).not.toBeNull();
        expect(FakeIntersectionObserver.instances).toHaveLength(0);
        document.body.removeChild(host);
      });

      it.each([
        {
          name: 'display: none',
          hide: (wrapper: HTMLElement) => {
            wrapper.style.display = 'none';
          },
          show: (wrapper: HTMLElement) => {
            wrapper.style.display = '';
          }
        },
        {
          name: 'transform: scale(0)',
          hide: (wrapper: HTMLElement) => {
            wrapper.style.transform = 'scale(0)';
          },
          show: (wrapper: HTMLElement) => {
            wrapper.style.transform = '';
          }
        },
        {
          name: 'transform: scale3d(0, 0, 0)',
          hide: (wrapper: HTMLElement) => {
            // Browsers report this computed transform as `matrix3d(...)`
            // with a zero XY block; jsdom keeps the inline form.
            wrapper.style.transform = 'scale3d(0, 0, 0)';
          },
          show: (wrapper: HTMLElement) => {
            wrapper.style.transform = '';
          }
        },
        {
          name: 'transform: matrix3d with a zero XY block',
          hide: (wrapper: HTMLElement) => {
            // The computed form of `scale3d(0, 0, 0)`.
            wrapper.style.transform =
              'matrix3d(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1)';
          },
          show: (wrapper: HTMLElement) => {
            wrapper.style.transform = '';
          }
        },
        {
          name: 'content-visibility: hidden',
          hide: (wrapper: HTMLElement) => {
            // Set the property directly, as Lumino does; jsdom discards it
            // from the serialized style, so `setProperty` alone is not
            // observable here.
            wrapper.style.contentVisibility = 'hidden';
          },
          show: (wrapper: HTMLElement) => {
            wrapper.style.contentVisibility = '';
          }
        }
      ])(
        'should not typeset a node hidden with $name until it becomes visible',
        async ({ hide, show }) => {
          const wrapper = document.createElement('div');
          const host = document.createElement('div');
          host.innerHTML = '$1 + 1$';
          wrapper.appendChild(host);
          document.body.appendChild(wrapper);
          hide(wrapper);

          let resolved = false;
          const pending = typesetter.typeset(host).then(() => {
            resolved = true;
          });

          // Give the typesetter time to typeset if it does not wait: poll
          // until math appears, rather than asserting after a fixed delay
          // which a slow render could satisfy by accident.
          const deadline = Date.now() + 500;
          while (
            host.querySelector('mjx-container') === null &&
            Date.now() < deadline
          ) {
            await new Promise(resolve => setTimeout(resolve, 10));
          }
          expect(host.querySelector('mjx-container')).toBeNull();
          expect(resolved).toBe(false);
          expect(FakeIntersectionObserver.instances).toHaveLength(1);

          show(wrapper);
          FakeIntersectionObserver.instances[0].notify(true);
          await pending;
          expect(host.querySelector('mjx-container')).not.toBeNull();
          expect(host.innerHTML).toContain('<mn>1</mn>');
          document.body.removeChild(wrapper);
        }
      );

      it('should not typeset a node detached while waiting to become visible', async () => {
        const wrapper = document.createElement('div');
        const host = document.createElement('div');
        host.innerHTML = '$1 + 1$';
        wrapper.appendChild(host);
        document.body.appendChild(wrapper);
        wrapper.style.display = 'none';

        const pending = typesetter.typeset(host);

        // Wait until the typesetter is actually waiting for visibility.
        const deadline = Date.now() + 500;
        while (
          FakeIntersectionObserver.instances.length === 0 &&
          Date.now() < deadline
        ) {
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        expect(FakeIntersectionObserver.instances).toHaveLength(1);
        expect(host.querySelector('mjx-container')).toBeNull();

        // Detaching the waiting node (as notebook windowing does with an
        // offscreen cell) cancels the pending render instead of
        // typesetting without a layout box.
        document.body.removeChild(wrapper);
        await pending;
        expect(host.querySelector('mjx-container')).toBeNull();
        expect(host.innerHTML).toContain('$1 + 1$');

        // The TeX is still there, so typesetting after reattaching the
        // node visibly (as `onAfterAttach` does) renders it.
        wrapper.style.display = '';
        document.body.appendChild(wrapper);
        await typesetter.typeset(host);
        expect(host.querySelector('mjx-container')).not.toBeNull();
        document.body.removeChild(wrapper);
      });
    });

    describe('#constructor()', () => {
      it('should treat `$` as inline math by default', () => {
        expect(new MathJaxTypesetter().mathParseOptions?.dollarInlineMath).toBe(
          true
        );
      });

      it('should report dollarInlineMath=false when `$` is not a delimiter', () => {
        const configured = new MathJaxTypesetter({ dollarInlineMath: false });
        expect(configured.mathParseOptions?.dollarInlineMath).toBe(false);
      });

      it('should not typeset `$...$` when dollar inline math is disabled', async () => {
        const configured = new MathJaxTypesetter({ dollarInlineMath: false });
        const host = document.createElement('div');
        host.innerHTML = '$1 + 1$';
        document.body.appendChild(host);
        await configured.typeset(host);
        expect(host.innerHTML).toContain('$1 + 1$');
        expect(host.querySelector('mjx-container')).toBeNull();
      });

      it('should still typeset `\\(...\\)` when dollar inline math is disabled', async () => {
        const configured = new MathJaxTypesetter({ dollarInlineMath: false });
        const host = document.createElement('div');
        host.innerHTML = '\\(1 + 1\\)';
        document.body.appendChild(host);
        await configured.typeset(host);
        expect(host.querySelector('mjx-assistive-mml math')?.textContent).toBe(
          '1+1'
        );
      });
    });

    describe('#withParseOptions()', () => {
      it('should return a new typesetter with the given options', () => {
        const configured = typesetter.withParseOptions({
          dollarInlineMath: false
        });
        expect(configured).not.toBe(typesetter);
        expect(configured.mathParseOptions?.dollarInlineMath).toBe(false);
      });

      it('should leave the original typesetter unchanged', () => {
        typesetter.withParseOptions({ dollarInlineMath: false });
        expect(typesetter.mathParseOptions?.dollarInlineMath).toBe(true);
      });

      it('should inherit options which were not given', () => {
        const configured = new MathJaxTypesetter({
          dollarInlineMath: false
        }).withParseOptions({});
        expect(configured.mathParseOptions?.dollarInlineMath).toBe(false);
      });

      it('should inherit options which were given as `undefined`', () => {
        const configured = new MathJaxTypesetter({
          dollarInlineMath: false
        }).withParseOptions({ dollarInlineMath: undefined });
        expect(configured.mathParseOptions?.dollarInlineMath).toBe(false);
      });

      it('should not typeset `$...$` when dollar inline math is disabled', async () => {
        const configured = typesetter.withParseOptions({
          dollarInlineMath: false
        });
        const host = document.createElement('div');
        host.innerHTML = '$1 + 1$';
        document.body.appendChild(host);
        await configured.typeset(host);
        expect(host.innerHTML).toContain('$1 + 1$');
        expect(host.querySelector('mjx-container')).toBeNull();
      });
    });

    describe('#mathDocument()', () => {
      it('should share a MathDocument between typesetters with equal options', async () => {
        const a = new MathJaxTypesetter();
        const b = new MathJaxTypesetter({ dollarInlineMath: true });
        expect(await a.mathDocument()).toBe(await b.mathDocument());
      });

      it('should use a distinct MathDocument for distinct options', async () => {
        const a = new MathJaxTypesetter();
        const b = new MathJaxTypesetter({ dollarInlineMath: false });
        expect(await a.mathDocument()).not.toBe(await b.mathDocument());
      });
    });
  });
});
