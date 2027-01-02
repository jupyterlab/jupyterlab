// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Sanitizer } from '@jupyterlab/apputils';
import { Allowlist } from '@jupyterlab/apputils/lib/sanitizer/allowlist';
import { toLegacyOptions } from '@jupyterlab/apputils/lib/sanitizer/legacy';
import type { INativeConfig } from '@jupyterlab/apputils/lib/sanitizer/native';
import {
  findUnknownElements,
  NativeEngine,
  REMOVED_ELEMENTS,
  toNativeConfig,
  UNWRAPPED_ELEMENTS,
  withOptions
} from '@jupyterlab/apputils/lib/sanitizer/native';
import {
  filterClassNames,
  hasDisallowedScheme,
  type IRules,
  PostPass,
  store
} from '@jupyterlab/apputils/lib/sanitizer/postpass';
import sanitize from 'sanitize-html';
import { CORPUS, DECLARATIONS, SETTINGS } from './sanitizer-corpus';

const sanitizer = new Sanitizer();

/**
 * Map the values of a record.
 */
function mapValues<T, U>(
  record: Record<string, T>,
  fn: (value: T) => U
): Record<string, U> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, fn(value)])
  );
}

/**
 * The allowlist settings of a new sanitizer.
 */
const DEFAULT_SETTINGS: Allowlist.ISettings = {
  allowNamedProperties: false,
  allowCommandLinker: true
};

/**
 * Create a sanitizer with the given settings.
 */
function createSanitizer(settings: Partial<Allowlist.ISettings>): Sanitizer {
  const custom = new Sanitizer();
  if (settings.allowNamedProperties !== undefined) {
    custom.setAllowNamedProperties(settings.allowNamedProperties);
  }
  if (settings.allowCommandLinker !== undefined) {
    custom.setAllowCommandLinker(settings.allowCommandLinker);
  }
  if (settings.allowedSchemes !== undefined) {
    custom.setAllowedSchemes([...settings.allowedSchemes]);
  }
  return custom;
}

/**
 * Collect the arrays nested in a value, the value included.
 */
function collectArrays(value: unknown, arrays: unknown[] = []): unknown[] {
  if (Array.isArray(value)) {
    arrays.push(value);
  }
  if (typeof value === 'object' && value !== null) {
    for (const nested of Object.values(value)) {
      collectArrays(nested, arrays);
    }
  }
  return arrays;
}

/**
 * A stand-in for the browser Sanitizer API, which jsdom does not have. It
 * records how it is used, and does not sanitize.
 */
class FakeSanitizer {
  static instances: FakeSanitizer[] = [];
  static used: unknown[] = [];

  static install(constructor: unknown = FakeSanitizer): void {
    FakeSanitizer.instances = [];
    FakeSanitizer.used = [];
    Object.assign(window, { Sanitizer: constructor });
    Object.assign(Element.prototype, {
      setHTML(this: Element, html: string, options: { sanitizer: unknown }) {
        FakeSanitizer.used.push(options.sanitizer);
        this.innerHTML = html;
      }
    });
  }

  static uninstall(): void {
    Reflect.deleteProperty(window, 'Sanitizer');
    Reflect.deleteProperty(Element.prototype, 'setHTML');
  }

  constructor(readonly config: INativeConfig) {
    FakeSanitizer.instances.push(this);
  }

  get(): INativeConfig {
    return this.config;
  }
}

/**
 * Get the HTML of the nodes in a fragment.
 */
function toHTML(fragment: DocumentFragment): string {
  const host = document.createElement('div');
  host.appendChild(fragment);
  return host.innerHTML;
}

describe('Sanitizer', () => {
  afterEach(() => {
    FakeSanitizer.uninstall();
    jest.restoreAllMocks();
  });

  describe('#sanitize()', () => {
    it.each(SETTINGS)(
      'should sanitize the golden corpus with %s settings',
      (_, settings) => {
        const custom = createSanitizer(settings);
        expect(
          mapValues(CORPUS, html => custom.sanitize(html))
        ).toMatchSnapshot();
      }
    );

    it('should apply per-call options over the generated options', () => {
      const html =
        '<div id="d"><span id="s" class="c" style="color: red">s</span> <b>b</b> <a href="https://example.com">a</a></div>';
      expect(
        new Sanitizer().sanitize(html, { allowedTags: ['span'] })
      ).toMatchSnapshot();
    });

    it('should preserve links containing user-defined schemes', () => {
      const customSanitizer = new Sanitizer();
      customSanitizer.setAllowedSchemes([
        'http',
        'https',
        'mailto',
        'ftp',
        'tel',
        'zoommtg'
      ]);
      const link = '<a href="zoommtg://meeting_link">Join Meeting</a>';
      // The `rel="nofollow"` attribute is added to all `<a>` tags in _generateOptions()
      const expected =
        '<a href="zoommtg://meeting_link" rel="nofollow">Join Meeting</a>';

      const result = customSanitizer.sanitize(link);
      expect(result).toBe(expected);
    });

    it('should allow img tags with "attachment:" when using custom allowed schemes', () => {
      const customSanitizer = new Sanitizer();
      customSanitizer.setAllowedSchemes(['http', 'https']); // No 'attachment'
      const img = '<img src="attachment:myimage.png" alt="img" />';
      expect(customSanitizer.sanitize(img)).toBe(img);
    });

    it('should allow h1 tags', () => {
      const h1 = '<h1>foo</h1>';
      expect(sanitizer.sanitize(h1)).toBe(h1);
    });

    it('should allow h2 tags', () => {
      const h2 = '<h2>foo</h2>';
      expect(sanitizer.sanitize(h2)).toBe(h2);
    });

    it('should not allow svg tags', () => {
      const svg = '<svg>foo</svg>';
      expect(sanitizer.sanitize(svg)).toBe('foo');
    });

    it('should allow img tags and some attributes', () => {
      const img =
        '<img src="smiley.gif" alt="Smiley face" height="42" width="42" />';
      expect(sanitizer.sanitize(img)).toBe(img);
    });

    it('should allow span tags and class attribute', () => {
      const span = '<span class="foo">bar</span>';
      expect(sanitizer.sanitize(span)).toBe(span);
    });

    it('should set the rel attribute for <a> tags to "nofollow', () => {
      const a = '<a rel="foo" href="bar">Baz</a>';
      const expected = a.replace('foo', 'nofollow');
      expect(sanitizer.sanitize(a)).toBe(expected);
    });

    it('should allow the `data-commandlinker-command` attribute for button tags', () => {
      const button =
        '<button data-commandlinker-command="terminal:create-new" onClick={some evil code}>Create Terminal</button>';
      const expectedButton =
        '<button data-commandlinker-command="terminal:create-new">Create Terminal</button>';
      expect(sanitizer.sanitize(button)).toBe(expectedButton);
    });

    it('should drop command linker attributes when allowCommandLinker is false', () => {
      const button =
        '<button data-commandlinker-command="terminal:create-new" data-commandlinker-args=\'{"name":"foo"}\' onClick={some evil code}>Create Terminal</button>';
      sanitizer.setAllowCommandLinker(false);
      const expectedButton = '<button>Create Terminal</button>';
      expect(sanitizer.sanitize(button)).toBe(expectedButton);
      // Reset to default
      sanitizer.setAllowCommandLinker(true);
    });

    it('should preserve command linker attributes when allowCommandLinker is true', () => {
      const button =
        '<button data-commandlinker-command="terminal:create-new" data-commandlinker-args=\'{"name":"foo"}\' onClick={some evil code}>Create Terminal</button>';
      const expectedButton =
        '<button data-commandlinker-command="terminal:create-new" data-commandlinker-args="{&quot;name&quot;:&quot;foo&quot;}">Create Terminal</button>';
      sanitizer.setAllowCommandLinker(true);
      expect(sanitizer.sanitize(button)).toBe(expectedButton);
    });

    it('should allow the class attribute for code tags', () => {
      const code = '<code class="foo">bar</code>';
      expect(sanitizer.sanitize(code)).toBe(code);
    });

    it('should allow the class attribute for div tags', () => {
      const div = '<div class="foo">bar</div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow the class attribute for p tags', () => {
      const p = '<p class="foo">bar</p>';
      expect(sanitizer.sanitize(p)).toBe(p);
    });

    it('should allow the class attribute for pre tags', () => {
      const pre = '<pre class="foo">bar</pre>';
      expect(sanitizer.sanitize(pre)).toBe(pre);
    });

    it('should drop JupyterLab, Lumino and CodeMirror class names', () => {
      const div =
        '<div class="jp-HoverBox foo lm-DockPanel-overlay cm-tooltip">bar</div>';
      expect(sanitizer.sanitize(div)).toBe('<div class="foo">bar</div>');
    });

    it('should drop class names of the react-toastify and xterm.js styles', () => {
      const div =
        '<div class="Toastify__toast-container xterm foo xterm-message">bar</div>';
      expect(sanitizer.sanitize(div)).toBe('<div class="foo">bar</div>');
    });

    it('should drop reserved class names whatever their case or encoding', () => {
      const div =
        '<div class="JP-HoverBox &#x6a;p-HoverBox foo\tLm-DockPanel-overlay\ntoastify">bar</div>';
      expect(sanitizer.sanitize(div)).toBe('<div class="foo">bar</div>');
    });

    it('should drop the class attribute when only reserved class names are left', () => {
      const div =
        '<div class="jp-HoverBox lm-DockPanel-overlay" style="top:0;left:0;z-index:9999">bar</div>';
      expect(sanitizer.sanitize(div)).toBe(
        '<div style="top:0;left:0;z-index:9999">bar</div>'
      );
    });

    it('should keep class names that only contain a reserved prefix', () => {
      const div =
        '<div class="my-jp-HoverBox language-python ansi-red-fg dataframe">bar</div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should keep the class names of Mermaid diagrams in Markdown', () => {
      const figure =
        '<div class="jp-RenderedMermaid jp-mod-mermaidTheme-dark"><figure><img src="data:image/svg+xml,%3Csvg%3E" /><pre><code class="mermaid">graph LR</code></pre><figcaption class="jp-sr-only">A diagram</figcaption></figure></div>';
      const warning =
        '<div class="jp-RenderedMermaid jp-mod-warning jp-mod-mermaidTheme-default"><details class="jp-RenderedMermaid-Details"><summary class="jp-RenderedMermaid-Summary"><pre><code class="mermaid">graph</code></pre></summary><pre>Error</pre></details></div>';
      expect(sanitizer.sanitize(figure)).toBe(figure);
      expect(sanitizer.sanitize(warning)).toBe(warning);
    });

    it('should keep the class name that hides a heading from the table of contents', () => {
      const h2 = '<h2 class="jp-toc-ignore">bar</h2>';
      expect(sanitizer.sanitize(h2)).toBe(h2);
    });

    it('should keep the class names that output HTML copied from JupyterLab uses for its look', () => {
      const table =
        '<div class="jp-RenderedHTMLCommon jp-OutputArea-output"><table><tr><td>1</td></tr></table></div>';
      const text =
        '<div class="jp-RenderedText"><pre><span class="ansi-red-fg">error</span></pre></div>';
      expect(sanitizer.sanitize(table)).toBe(table);
      expect(sanitizer.sanitize(text)).toBe(text);
    });

    it('should keep the class names of chat mentions and Jupyter AI errors', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const mention = '<span class="jp-chat-mention"> @alice </span>';
      const error =
        '<details class="jp-jai-error-details"><summary>Error details</summary><pre class="jp-jai-error-traceback">Traceback</pre></details>';
      expect(sanitizer.sanitize(mention)).toBe(mention);
      expect(sanitizer.sanitize(error)).toBe(error);
      warn.mockRestore();
    });

    it('should warn once about each deprecated class name that it keeps', () => {
      const sanitizer = new Sanitizer();
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      sanitizer.sanitize('<span class="jp-chat-mention"> @alice </span>');
      sanitizer.sanitize('<span class="jp-chat-mention"> @bob </span>');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('"jp-chat-mention"');
      warn.mockRestore();
    });

    it('should strip script tags', () => {
      const script = '<script>alert("foo")</script>';
      expect(sanitizer.sanitize(script)).toBe('');
    });

    it('should strip iframe tags', () => {
      const script = '<iframe src=""></iframe>';
      expect(sanitizer.sanitize(script)).toBe('');
    });

    it('should strip link tags', () => {
      const link = '<link rel="stylesheet" type="text/css" href="theme.css">';
      expect(sanitizer.sanitize(link)).toBe('');
    });

    it('should pass through simple well-formed whitelisted markup', () => {
      const div = '<div><p>Hello <b>there</b></p></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow video tags with some attributes', () => {
      const video =
        '<video src="my/video.mp4" height="42" width="42"' +
        ' autoplay controls loop muted></video>';
      expect(sanitizer.sanitize(video)).toBe(video);
    });

    it('should allow audio tags with some attributes', () => {
      const audio =
        '<audio src="my/audio.ogg autoplay loop ' + 'controls muted"></audio>';
      expect(sanitizer.sanitize(audio)).toBe(audio);
    });

    it('should allow input tags but disable them', () => {
      const html = sanitizer.sanitize('<input type="checkbox" checked />');
      const div = document.createElement('div');
      let input: HTMLInputElement;

      div.innerHTML = html;
      input = div.querySelector('input')!;

      expect(input.disabled).toBe(true);
    });

    // Test unwanted inline CSS style stripping

    it('should allow harmless inline CSS', () => {
      const div = '<div style="color:green"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow abbreviated floats in CSS', () => {
      const div = '<div style="color:rgba(255,0,0,.8)"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow background CSS line-gradient with directional', () => {
      const div =
        '<div style="background:linear-gradient(to left top, blue, red)"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow background CSS line-gradient with angle', () => {
      const div =
        '<div style="background:linear-gradient(0deg, blue, green 40%, red)"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow fully specified background CSS line-gradient', () => {
      const div =
        '<div style="background:linear-gradient(red 0%, orange 10% 30%, yellow 50% 70%, green 90% 100%)"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow simple background CSS radial-gradient', () => {
      const div =
        '<div style="background:radial-gradient(#e66465, #9198e5)"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow fully specified background CSS radial-gradient', () => {
      const div =
        '<div style="background:radial-gradient(ellipse farthest-corner at 90% 90%, red, yellow 10%, #1e90ff 50%, beige)"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('strip incorrect CSS line-gradient', () => {
      const div =
        '<div style="background:linear-gradient(http://example.com)"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it("should strip 'content' properties from inline CSS", () => {
      const div = '<div style="color: green; content: attr(title)"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div style="color:green"></div>');
    });

    it("should strip 'counter-increment' properties from inline CSS", () => {
      const div = '<div style="counter-increment: example-counter;"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it("should strip 'counter-reset' properties from inline CSS", () => {
      const div = '<div style="counter-reset: chapter-count 0;"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it("should strip 'widows' properties from inline CSS", () => {
      const div = '<div style="widows: 2;"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it("should strip 'orphans' properties from inline CSS", () => {
      const div = '<div style="orphans: 3;"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    // Additional Grid tests with complex values
    it('should allow grid-template-rows with complex values', () => {
      const div =
        '<div style="grid-template-rows:[header-top] auto [header-bottom main-top] 1fr [main-bottom]"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow grid-template with named lines', () => {
      const div =
        '<div style="grid-template:[row1-start] 25px [row1-end row2-start] 25px [row2-end] / auto 50px auto"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow grid-template-rows with minmax and repeat function', () => {
      const div =
        '<div style="grid-template-rows:repeat(2, minmax(100px, auto))"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow grid-template with minmax and repeat function', () => {
      const div =
        '<div style="grid-template:repeat(2, minmax(100px, auto)) / repeat(3, minmax(100px, auto))"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow grid-row with named line positions', () => {
      const div = '<div style="grid-row:header-start / header-end"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow flex-direction with all valid values', () => {
      const values = ['row', 'row-reverse', 'column', 'column-reverse'];
      for (const value of values) {
        const div = `<div style="flex-direction:${value}"></div>`;
        expect(sanitizer.sanitize(div)).toBe(div);
      }
    });

    it('should allow grid-row with named line and span syntax', () => {
      const div = '<div style="grid-row:header-top / span 2"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow grid-column with span and named line', () => {
      const div = '<div style="grid-column:span 3 / main-end"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow grid-template-rows with multiple named lines per track', () => {
      const div =
        '<div style="grid-template-rows:[header-start] 1fr [header-end main-start] 2fr [main-end footer-start] 1fr [footer-end]"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow grid-row-start with named line', () => {
      const div = '<div style="grid-row-start:content-top"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    // Negative test cases
    it('should strip grid-template-rows with JavaScript URL', () => {
      const div = '<div style="grid-template-rows:javascript:alert(1)"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it('should strip grid-template with expression function', () => {
      const div =
        '<div style="grid-template:expression(document.cookie="secret=Access achieved")"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it('should strip flex-direction with invalid value', () => {
      const div = '<div style="flex-direction:invalid-value"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it('should strip flex with potentially dangerous values', () => {
      const div = '<div style="flex:url(evil.com)"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it('should correctly reject malformed named lines', () => {
      const div = '<div style="grid-template-rows:[header-top 1fr"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    // Edge cases and combinations
    it('should allow complex combined grid properties', () => {
      const div = `<div style="display:grid; grid-template-columns:repeat(3, 1fr); grid-template-rows:auto 1fr auto; gap:10px; grid-template-areas:'header header header' 'sidebar main main' 'footer footer footer'"></div>`;
      expect(sanitizer.sanitize(div)).toBe(div.replace(/;\s+/g, ';'));
    });

    it('should allow complex flexbox layout combination', () => {
      const div = `<div style="display:flex; flex-direction:column; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px"></div>`;
      expect(sanitizer.sanitize(div)).toBe(div.replace(/;\s+/g, ';'));
    });

    it('should handle grid-template-areas with unusual but valid syntax', () => {
      const div =
        "<div style=\"grid-template-areas:'.     .      .' '.     MAIN   .' '.     .      .'\"></div>";
      expect(sanitizer.sanitize(div)).toBe(div.replace(/;\s+/g, ';'));
    });

    it('should allow decimal values in grid definitions', () => {
      const div = '<div style="grid-template-columns:0.2fr 0.6fr 0.2fr"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should allow calc expressions in grid and flex properties', () => {
      const div =
        '<div style="grid-template-columns:calc(100% - 50px) 50px"></div>';
      expect(sanitizer.sanitize(div)).toBe(div);
    });

    it('should strip grid properties with HTML entity encoding tricks', () => {
      const div =
        '<div style="grid-template:&#x004A;avascript:alert(1"Access achieved")"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it('should strip grid properties with escaped characters', () => {
      const div =
        '<div style="grid-template:pression(alert("Access achieved"))"></div>';
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
    });

    it('should strip CSS values that only partly match an allowed value', () => {
      const styles = [
        'position:var(--relative, fixed)',
        'position:relative fixed',
        'display:var(--x, block)',
        'color:var(--x, red)',
        'width:calc(100% - var(--x))',
        'grid-template-columns:1fr var(--x)'
      ];
      for (const style of styles) {
        const div = `<div style="${style}"></div>`;
        expect(sanitizer.sanitize(div)).toBe('<div></div>');
      }
    });

    it('should allow CSS values made of several parts', () => {
      const styles = [
        'justify-content:flex-end',
        'justify-content:safe center',
        'display:inline flex',
        'width:calc(100% - 20px)',
        'overflow:hidden auto',
        'background-size:10px 20px',
        'background:center / cover no-repeat url(a.png)',
        'background-image:linear-gradient(to top left, red, blue)',
        'grid-area:header / main',
        'grid-auto-columns:minmax(100px, 1fr)',
        'grid-template-columns:repeat(auto-fill, minmax(100px, 1fr))',
        "grid-template-areas:'a b' 'c d'",
        'place-content:center start'
      ];
      for (const style of styles) {
        const div = `<div style="${style}"></div>`;
        expect(sanitizer.sanitize(div)).toBe(div);
      }
    });

    it('should allow the grey spellings, lightgray and rebeccapurple', () => {
      const colors = [
        'darkgrey',
        'darkslategrey',
        'dimgrey',
        'grey',
        'lightgray',
        'lightslategrey',
        'rebeccapurple',
        'slategrey'
      ];
      for (const color of colors) {
        const div = `<div style="color:${color}"></div>`;
        expect(sanitizer.sanitize(div)).toBe(div);
      }
    });

    it('should reject long invalid grid values quickly', () => {
      const props = [
        'grid-template',
        'grid-template-columns',
        'grid-template-rows',
        'grid-auto-columns',
        'grid-auto-rows'
      ];
      for (const prop of props) {
        const div = `<div style="${prop}:${'0 '.repeat(8)}!"></div>`;
        const start = Date.now();
        expect(sanitizer.sanitize(div)).toBe('<div></div>');
        expect(Date.now() - start).toBeLessThan(1000);
      }
    });

    it('should reject long invalid flex values quickly', () => {
      const div = `<div style="flex:${'0'.repeat(1200)}x"></div>`;
      const start = Date.now();
      expect(sanitizer.sanitize(div)).toBe('<div></div>');
      expect(Date.now() - start).toBeLessThan(1000);
    });

    it('should reject long invalid font and url values quickly', () => {
      const styles = [
        `font:italic${' '.repeat(30000)}!`,
        `font:1px${' '.repeat(80000)}!`,
        `background:url(${' '.repeat(80000)}x y)`
      ];
      for (const style of styles) {
        const div = `<div style="${style}"></div>`;
        const start = Date.now();
        expect(sanitizer.sanitize(div)).toBe('<div></div>');
        expect(Date.now() - start).toBeLessThan(1000);
      }
    });

    it('should reject long invalid values with no-break spaces quickly', () => {
      const styles = [
        `grid-template-rows:[${'a&nbsp;'.repeat(22)}]!`,
        `font:1px ${'a&nbsp;'.repeat(24)}!`,
        `font-family:a${'&nbsp;'.repeat(28)}!`,
        `grid-row:${'&nbsp;'.repeat(80000)}!`
      ];
      for (const style of styles) {
        const div = `<div style="${style}"></div>`;
        const start = Date.now();
        expect(sanitizer.sanitize(div)).toBe('<div></div>');
        expect(Date.now() - start).toBeLessThan(1000);
      }
    });

    it('should reject long invalid border and outline values quickly', () => {
      const props = [
        'border',
        'border-top',
        'border-right',
        'border-bottom',
        'border-left',
        'outline'
      ];
      for (const prop of props) {
        const div = `<div style="${prop}:#${'0'.repeat(40000)}!"></div>`;
        const start = Date.now();
        expect(sanitizer.sanitize(div)).toBe('<div></div>');
        expect(Date.now() - start).toBeLessThan(1000);
      }
    });

    it('should reject long invalid image and gradient values quickly', () => {
      const styles = [
        `background-image:image(${' '.repeat(40000)})!`,
        `background-image:linear-gradient(0deg,${' '.repeat(40000)}!)`,
        `background-image:linear-gradient(to${' '.repeat(3000)}!)`
      ];
      for (const style of styles) {
        const div = `<div style="${style}"></div>`;
        const start = Date.now();
        expect(sanitizer.sanitize(div)).toBe('<div></div>');
        expect(Date.now() - start).toBeLessThan(1000);
      }
    });

    it('should keep the declaration of each allowed CSS property', () => {
      const declarations = DECLARATIONS.map(text => text.split(/: (.*)/, 2));
      expect(declarations.map(([property]) => property)).toEqual(
        Object.keys(Allowlist.build(DEFAULT_SETTINGS).cssProperties).sort()
      );
      const paragraph = document.createElement('p');
      for (const [property, value] of declarations) {
        paragraph.setAttribute('style', `${property}: ${value}`);
        expect(sanitizer.sanitize(paragraph.outerHTML)).toBe(
          `<p style="${property}:${value.replace(/"/g, '&quot;')}"></p>`
        );
      }
    });

    it('should use sanitize-html with the native engine too', () => {
      FakeSanitizer.install();
      expect(new Sanitizer().sanitize('<p onclick="x()">x</p>')).toBe(
        '<p>x</p>'
      );
      expect(FakeSanitizer.used).toEqual([]);
    });
  });

  describe('#sanitizeToFragment()', () => {
    it.each(SETTINGS)(
      'should give the nodes of #sanitize() with %s settings',
      (_, settings) => {
        const custom = createSanitizer(settings);
        for (const html of Object.values(CORPUS)) {
          const expected = document.createElement('template');
          expected.innerHTML = custom.sanitize(html);
          const fragment = custom.sanitizeToFragment(html);
          expect(fragment.ownerDocument).toBe(document);
          expect(fragment.isEqualNode(expected.content)).toBe(true);
        }
      }
    );

    it('should apply the options of the call with the legacy engine', () => {
      const fragment = sanitizer.sanitizeToFragment('<p><b>x</b></p>', {
        allowedTags: ['b']
      });
      expect(toHTML(fragment)).toBe('<b>x</b>');
    });

    it('should use the native engine', () => {
      FakeSanitizer.install();
      const fragment = new Sanitizer().sanitizeToFragment('<p id="a">x</p>');
      expect(FakeSanitizer.used).toHaveLength(1);
      expect(fragment.ownerDocument).toBe(document);
      expect(toHTML(fragment)).toBe('<p data-jupyter-id="a">x</p>');
    });

    it('should use the legacy engine for options that native cannot apply', () => {
      FakeSanitizer.install();
      const custom = new Sanitizer();
      const fragment = custom.sanitizeToFragment(
        '<p data-a="1" title="b">x</p>',
        {
          allowedAttributes: { p: ['data-*'] }
        }
      );
      expect(FakeSanitizer.used).toEqual([]);
      expect(toHTML(fragment)).toBe('<p data-a="1">x</p>');
      expect(custom.engine).toBe('native');
    });

    it('should warn once for a deprecated class name', () => {
      FakeSanitizer.install();
      const warn = jest.spyOn(console, 'warn').mockImplementation();
      const custom = new Sanitizer();
      const html = '<b class="jp-chat-mention">x</b>';
      custom.sanitizeToFragment(html);
      custom.sanitizeToFragment(html);
      custom.sanitize(html);
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('#engine', () => {
    it('should be legacy without the browser Sanitizer API', () => {
      expect(new Sanitizer().engine).toBe('legacy');
    });

    it('should be native with the browser Sanitizer API', () => {
      FakeSanitizer.install();
      expect(new Sanitizer().engine).toBe('native');
    });

    it('should be legacy without `setHTML()`', () => {
      FakeSanitizer.install();
      Reflect.deleteProperty(Element.prototype, 'setHTML');
      expect(new Sanitizer().engine).toBe('legacy');
    });

    it('should be legacy with the old Sanitizer API, which has no `get()`', () => {
      const constructor = jest.fn();
      FakeSanitizer.install(constructor);
      const error = jest.spyOn(console, 'error').mockImplementation();
      expect(new Sanitizer().engine).toBe('legacy');
      expect(constructor).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it('should be legacy, and log once, if the configuration is rejected', () => {
      FakeSanitizer.install(
        class {
          constructor() {
            throw new TypeError('rejected');
          }
          get() {
            return {};
          }
        }
      );
      const error = jest.spyOn(console, 'error').mockImplementation();
      const custom = new Sanitizer();
      custom.setAllowNamedProperties(true);
      expect(custom.engine).toBe('legacy');
      expect(error).toHaveBeenCalledTimes(1);
      expect(toHTML(custom.sanitizeToFragment('<p id="a">x</p>'))).toBe(
        '<p id="a">x</p>'
      );
    });
  });

  describe('#setEngine()', () => {
    it('should switch between the engines', () => {
      FakeSanitizer.install();
      const custom = new Sanitizer();
      custom.setEngine('legacy');
      expect(custom.engine).toBe('legacy');
      custom.sanitizeToFragment('<p>x</p>');
      expect(FakeSanitizer.used).toEqual([]);

      custom.setAllowNamedProperties(true);
      expect(custom.engine).toBe('legacy');

      custom.setEngine('auto');
      expect(custom.engine).toBe('native');
    });
  });

  describe('#setAllowedSchemes()', () => {
    it('should configure the native engine', () => {
      FakeSanitizer.install();
      const custom = new Sanitizer();
      const html = '<a href="vscode://file">x</a>';
      expect(toHTML(custom.sanitizeToFragment(html))).not.toContain('href');
      custom.setAllowedSchemes(['vscode']);
      expect(toHTML(custom.sanitizeToFragment(html))).toContain('href');
    });
  });

  describe('#setAllowNamedProperties()', () => {
    it('should configure the native engine', () => {
      FakeSanitizer.install();
      const custom = new Sanitizer();
      custom.setAllowNamedProperties(true);
      expect(toHTML(custom.sanitizeToFragment('<p id="a">x</p>'))).toBe(
        '<p id="a">x</p>'
      );
    });
  });

  describe('#setAllowCommandLinker()', () => {
    it('should configure the native engine', () => {
      const attributes = () => {
        const { config } = FakeSanitizer.instances.slice(-1)[0];
        return [
          ...config.attributes,
          ...config.elements.flatMap(element => element.attributes)
        ];
      };
      FakeSanitizer.install();
      const custom = new Sanitizer();
      expect(attributes()).toContain('data-commandlinker-command');
      custom.setAllowCommandLinker(false);
      expect(attributes()).not.toContain('data-commandlinker-command');
    });
  });
});

describe('Allowlist', () => {
  it('should allow the sanitize-html default schemes when none are set', () => {
    expect(Allowlist.build(DEFAULT_SETTINGS).allowedSchemes).toEqual(
      sanitize.defaults.allowedSchemes
    );
  });

  it('should allow no schemes when given an empty list', () => {
    expect(
      Allowlist.build({ ...DEFAULT_SETTINGS, allowedSchemes: [] })
        .allowedSchemes
    ).toEqual([]);
  });

  it('should not repeat global attributes in the attributes of an element', () => {
    const allowlist = Allowlist.build(DEFAULT_SETTINGS);
    const repeated = Object.entries(allowlist.elementAttributes).flatMap(
      ([element, attributes]) =>
        attributes
          .filter(name => allowlist.globalAttributes.includes(name))
          .map(name => `${element}[${name}]`)
    );
    expect(repeated).toEqual([]);
  });
});

describe('toLegacyOptions()', () => {
  it('should return copies of the allowlist arrays', () => {
    const allowlist = Allowlist.build(DEFAULT_SETTINGS);
    const allowlistArrays = collectArrays(allowlist);
    const optionArrays = collectArrays(toLegacyOptions(allowlist));
    expect(optionArrays).toContainEqual(allowlist.elements);
    expect(
      optionArrays.filter(array => allowlistArrays.includes(array))
    ).toEqual([]);
  });
});

describe('toNativeConfig()', () => {
  it.each(SETTINGS)(
    'should return a valid configuration with %s settings',
    (_, settings) => {
      const allowlist = Allowlist.build({ ...DEFAULT_SETTINGS, ...settings });
      const config = toNativeConfig(allowlist);
      const elements = config.elements.map(element => element.name);
      const names = [...elements, ...config.replaceWithChildrenElements];
      expect(new Set(names).size).toBe(names.length);
      expect(names).not.toContain('html');

      for (const element of config.elements) {
        const attributes = [...config.attributes, ...element.attributes];
        expect(new Set(attributes).size).toBe(attributes.length);
        expect(attributes.filter(name => name.includes('*'))).toEqual([]);
      }

      const orphans = Object.keys(allowlist.elementAttributes).filter(
        name => !elements.includes(name)
      );
      expect(orphans).toEqual(['iframe']);
    }
  );

  it('should remove repeated names', () => {
    const allowlist = Allowlist.build(DEFAULT_SETTINGS);
    const config = toNativeConfig({
      ...allowlist,
      elements: ['a', 'p', 'a'],
      globalAttributes: ['class', 'class', 'data-jupyter-id'],
      elementAttributes: { a: ['href', 'class', 'href'] }
    });
    expect(config.elements).toEqual([
      { name: 'a', attributes: ['href'] },
      { name: 'p', attributes: [] }
    ]);
    expect(config.attributes).toEqual(['class', 'data-jupyter-id', 'id']);
  });

  it('should not read element attributes from the object prototype', () => {
    const allowlist = Allowlist.build(DEFAULT_SETTINGS);
    expect(
      toNativeConfig({ ...allowlist, elements: ['constructor'] }).elements
    ).toEqual([{ name: 'constructor', attributes: [] }]);
  });

  it('should unwrap the elements whose text sanitize-html keeps', () => {
    const allowlist = { ...Allowlist.build(DEFAULT_SETTINGS), elements: [] };
    const { replaceWithChildrenElements } = toNativeConfig(allowlist);
    expect(replaceWithChildrenElements).toEqual(UNWRAPPED_ELEMENTS);

    const keepsText = (name: string) =>
      sanitize(`<${name}>text`, { allowedTags: [] }) === 'text';
    expect(UNWRAPPED_ELEMENTS.filter(name => !keepsText(name))).toEqual([]);
    expect(REMOVED_ELEMENTS.filter(name => !keepsText(name))).toEqual([
      'script',
      'style',
      'textarea',
      'option',
      'xmp'
    ]);
    expect(
      REMOVED_ELEMENTS.filter(name => UNWRAPPED_ELEMENTS.includes(name))
    ).toEqual([]);
  });
});

describe('withOptions()', () => {
  const allowlist = Allowlist.build(DEFAULT_SETTINGS);

  it('should return the allowlist without options', () => {
    expect(withOptions(allowlist, {})).toEqual(allowlist);
  });

  it('should replace the allowed elements', () => {
    expect(withOptions(allowlist, { allowedTags: ['b'] })).toEqual({
      ...allowlist,
      elements: ['b']
    });
  });

  it('should replace the allowed attributes, but keep `class`', () => {
    expect(
      withOptions(allowlist, {
        allowedAttributes: { '*': ['title'], a: ['href'] }
      })
    ).toEqual({
      ...allowlist,
      globalAttributes: ['title', 'class'],
      elementAttributes: { a: ['href'] }
    });
    expect(
      withOptions(allowlist, { allowedAttributes: {} })?.globalAttributes
    ).toEqual(['class']);
  });

  it('should replace the allowed styles', () => {
    const color = [/^red$/];
    const width = [/^1px$/];
    expect(
      withOptions(allowlist, {
        allowedStyles: { '*': { color }, p: { width } }
      })
    ).toEqual({
      ...allowlist,
      cssProperties: { color },
      elementCssProperties: { p: { width } }
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ['template elements', { allowedTags: ['p', 'template'] }],
    ['svg elements', { allowedTags: ['svg'] }],
    ['math elements', { allowedTags: ['math'] }],
    ['script elements', { allowedTags: ['p', 'script'] }],
    ['iframe elements', { allowedTags: ['iframe'] }],
    ['frame elements', { allowedTags: ['frame'] }],
    ['object elements', { allowedTags: ['object'] }],
    ['embed elements', { allowedTags: ['embed'] }],
    ['event handler attributes', { allowedAttributes: { p: ['onclick'] } }],
    ['global event handlers', { allowedAttributes: { '*': ['ONLOAD'] } }],
    ['custom properties', { allowedStyles: { '*': { '--x': [/^1px$/] } } }],
    ['no list of elements', { allowedTags: false }],
    ['wildcards in attributes', { allowedAttributes: { a: ['data-*'] } }],
    ['the attribute wildcard', { allowedAttributes: { '*': ['*'] } }],
    ['no list of attributes', { allowedAttributes: false }],
    [
      'attributes with a list of values',
      { allowedAttributes: { a: [{ name: 'rel', values: ['x'] }] } }
    ],
    ['styles of given elements only', { allowedStyles: { p: {} } }],
    ['styles without patterns', { allowedStyles: { '*': { color: ['red'] } } }],
    ['undefined values', { allowedTags: undefined }],
    ['other options', { allowedSchemes: ['http'] }]
  ])('should return null for %s', (_, options) => {
    expect(withOptions(allowlist, options)).toBeNull();
  });
});

describe('NativeEngine', () => {
  const createEngine = () => {
    const engine = NativeEngine.create(
      Allowlist.build(DEFAULT_SETTINGS),
      () => undefined
    );
    if (!engine) {
      throw new Error('The native engine is not supported');
    }
    return engine;
  };

  beforeEach(() => {
    FakeSanitizer.install();
  });

  afterEach(() => {
    FakeSanitizer.uninstall();
  });

  describe('#toFragment()', () => {
    it('should create one `Sanitizer` for each configuration', () => {
      const engine = createEngine();
      for (let i = 0; i < 2; i++) {
        engine.toFragment('x');
        engine.toFragment('x', {
          allowedStyles: { '*': { color: [/^red$/] } }
        });
        engine.toFragment('x', {
          allowedStyles: { '*': { color: [/^tan$/] } }
        });
      }
      const { instances, used } = FakeSanitizer;
      expect(used.map(item => instances.findIndex(i => i === item))).toEqual([
        0, 1, 2, 0, 1, 2
      ]);
    });

    it('should return null if the browser rejects the options', () => {
      const engine = createEngine();
      const push = jest
        .spyOn(FakeSanitizer.instances, 'push')
        .mockImplementation(() => {
          throw new TypeError('rejected');
        });
      const options = { allowedTags: ['b'] };
      expect(engine.toFragment('<b>x</b>', options)).toBeNull();
      expect(engine.toFragment('<b>x</b>', options)).toBeNull();
      expect(push).toHaveBeenCalledTimes(1);
      push.mockRestore();
    });

    it('should unwrap the unknown elements of the input', () => {
      const engine = createEngine();
      const [{ config }] = FakeSanitizer.instances;
      engine.toFragment('<p>a</p><x-b>b</x-b><FOO>c');
      engine.toFragment('<foo>a</foo><x-b>');
      engine.toFragment('<p>a</p>');

      const [base, derived] = FakeSanitizer.instances;
      expect(derived.config).toEqual({
        ...config,
        replaceWithChildrenElements: [
          ...config.replaceWithChildrenElements,
          'foo',
          'x-b'
        ]
      });
      expect(FakeSanitizer.used).toEqual([derived, derived, base]);
      expect(FakeSanitizer.instances).toHaveLength(2);
    });

    it('should return null for input that it cannot unwrap', () => {
      const engine = createEngine();
      expect(engine.toFragment('<x>'.repeat(1001))).toBeNull();
      expect(engine.toFragment(`<${'x'.repeat(101)}>a`)).toBeNull();
      expect(FakeSanitizer.used).toEqual([]);
    });

    it('should not unwrap the elements that the browser must remove', () => {
      createEngine().toFragment(
        '<script></script><iframe></iframe><template></template><svg></svg><math></math>'
      );
      expect(FakeSanitizer.used).toEqual([FakeSanitizer.instances[0]]);
    });

    it('should use the base `Sanitizer` if the browser rejects the names', () => {
      const engine = createEngine();
      const push = jest
        .spyOn(FakeSanitizer.instances, 'push')
        .mockImplementation(() => {
          throw new TypeError('rejected');
        });
      expect(engine.toFragment('<foo>x</foo>')).not.toBeNull();
      push.mockRestore();
      expect(FakeSanitizer.used).toEqual([FakeSanitizer.instances[0]]);
    });
  });
});

describe('findUnknownElements()', () => {
  const known = new Set(['p', 'script']);

  it.each<[string, string[]]>([
    ['<p>a</p><script>', []],
    ["'git log <TAB>' to show", ['tab']],
    ['std::vector<int> v', ['int']],
    ['<x-b><x-a>1</x-a></x-b><x-a/>', ['x-a', 'x-b']],
    ['<o:p>a</o:p><a"b>', ['a"b', 'o:p']],
    ['<foo\nbar><baz/bar>', ['baz', 'foo']],
    ['a < b, 1 <2, <!--c-->, <?d>, </e>', []]
  ])('should find the names in %j', (html, expected) => {
    expect(findUnknownElements(html, known)).toEqual(expected);
  });

  it('should match the names as the parser does', () => {
    expect(findUnknownElements('<FOO\u212a><x\u0130>', known)).toEqual([
      'foo\u212a',
      'x\u0130'
    ]);
  });

  it('should give null if there are too many names', () => {
    const tags = (count: number) =>
      Array.from({ length: count }, (_, i) => `<x${i}>`).join('');
    expect(findUnknownElements(tags(100), known)).toHaveLength(100);
    expect(findUnknownElements(tags(101), known)).toBeNull();
  });

  it('should give null for names that are long or have a NUL', () => {
    const name = 'x'.repeat(100);
    expect(findUnknownElements(`<${name}>`, known)).toEqual([name]);
    expect(findUnknownElements(`<${name}y>`, known)).toBeNull();
    expect(findUnknownElements('<p\0x>', known)).toBeNull();
  });

  it('should give null for deeply nested unknown elements', () => {
    expect(findUnknownElements('<x>'.repeat(1000), known)).toEqual(['x']);
    expect(findUnknownElements('<x>'.repeat(1001), known)).toBeNull();
    expect(findUnknownElements('<x>a</x>'.repeat(2000), known)).toEqual(['x']);
    expect(findUnknownElements('<p>'.repeat(2000), known)).toEqual([]);
  });
});

describe('PostPass', () => {
  describe('#run()', () => {
    const run = (
      html: string,
      rules: Partial<IRules> = {},
      onDeprecatedClassName?: (name: string) => void
    ) => {
      const inert = document.implementation.createHTMLDocument('');
      const host = inert.createElement('div');
      host.innerHTML = html;
      new PostPass(
        { ...Allowlist.build(DEFAULT_SETTINGS), ...rules },
        inert,
        onDeprecatedClassName
      ).run(host);
      return host.innerHTML;
    };

    it('should remove reserved class names', () => {
      expect(run('<p class="a jp-Dialog b">x</p>')).toBe(
        '<p class="a b">x</p>'
      );
      expect(run('<p class="jp-Dialog lm-Widget">x</p>')).toBe('<p>x</p>');
      expect(run('<p class="">x</p>')).toBe('<p>x</p>');
    });

    it('should report the deprecated class names that it keeps', () => {
      const names: string[] = [];
      run(
        '<b class="jp-chat-mention jp-Dialog">x</b><i class="jp-chat-mention-x">y</i>',
        {},
        name => names.push(name)
      );
      expect(names).toEqual(['jp-chat-mention']);
    });

    it('should remove URLs that are empty or have a disallowed scheme', () => {
      expect(
        run(
          '<q cite="javascript:alert(1)">a</q><q cite="">b</q><q cite="/c">c</q><img href="attachment:a"><q cite="attachment:a">d</q>'
        )
      ).toBe(
        '<q>a</q><q>b</q><q cite="/c">c</q><img href="attachment:a"><q>d</q>'
      );
    });

    it('should move the id to data-jupyter-id', () => {
      expect(run('<b id="a" data-jupyter-id="b">x</b><i id="">y</i>')).toBe(
        '<b data-jupyter-id="a">x</b><i data-jupyter-id="">y</i>'
      );
    });

    it('should keep the id when named properties are allowed', () => {
      const { transforms } = Allowlist.build({
        ...DEFAULT_SETTINGS,
        allowNamedProperties: true
      });
      expect(run('<b id="a">x</b>', { transforms })).toBe('<b id="a">x</b>');
    });

    it('should set the rel of links and disable inputs', () => {
      expect(run('<a rel="opener">x</a><input disabled="false">')).toBe(
        '<a rel="nofollow">x</a><input disabled="disabled">'
      );
    });

    it('should not add attributes that are not allowed', () => {
      expect(
        run('<a id="x">x</a><input>', {
          globalAttributes: ['class'],
          elementAttributes: { a: ['href'] }
        })
      ).toBe('<a>x</a><input>');
      expect(
        run('<a id="x">x</a><b id="y">y</b>', {
          globalAttributes: ['class'],
          elementAttributes: { b: ['data-jupyter-id'] }
        })
      ).toBe('<a>x</a><b data-jupyter-id="y">y</b>');
    });

    it('should remove the styles that are not allowed', () => {
      expect(
        run(
          '<p style="text-align: center; position: fixed">x</p><b style="position: fixed">y</b>'
        )
      ).toBe('<p style="text-align: center;">x</p><b>y</b>');
    });

    it('should remove an empty style', () => {
      expect(run('<p style="">x</p>')).toBe('<p>x</p>');
    });
  });
});

describe('filterClassNames()', () => {
  const { classNames } = Allowlist.build(DEFAULT_SETTINGS);

  it.each([
    'a b',
    ' a  b ',
    '\ta\nb\f',
    'a\u00a0jp-Dialog',
    'jp-Dialog',
    'JP-Dialog a',
    'jp-RenderedText jp-renderedtext',
    'jp-chat-mention',
    'xjp-a lm-b cm-c toastify xterm-d',
    '\u2028jp-a',
    'jp\u200b-a',
    '__proto__ constructor'
  ])('should keep the same class names of %j as sanitize-html', value => {
    const expected = document.createElement('div');
    expected.innerHTML = sanitize(
      `<p class="${value}"></p>`,
      toLegacyOptions(Allowlist.build(DEFAULT_SETTINGS))
    );
    expect(filterClassNames(value, classNames)).toBe(
      expected.firstElementChild?.getAttribute('class') ?? ''
    );
  });
});

describe('hasDisallowedScheme()', () => {
  const { allowedSchemes } = Allowlist.build(DEFAULT_SETTINGS);

  it.each([
    'https://example.com',
    'HTTPS://example.com',
    '//example.com',
    '\\\\example.com',
    '/a:b',
    '#a:b',
    '?a:b',
    'a/b:c',
    'mailto:a@example.com',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' \u0001 javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript\r:alert(1)',
    'java<!-- x -->script:alert(1)',
    'java<!--script:alert(1)',
    '<!--<!---->-->javascript:alert(1)',
    'ja<!<!-- -->-- x -->vascript:alert(1)',
    '\u00a0javascript:alert(1)',
    'javascript&colon;alert(1)',
    'javascript\uff1aalert(1)',
    'vbscript:x',
    'data:text/html,x',
    'blob:https://example.com/x',
    'view-source:https://example.com',
    'a+b.c-d:x',
    '1a:x',
    ':x',
    'attachment:a.png',
    'constructor:x'
  ])('should give the same result for %j as sanitize-html', url => {
    const escaped = url.replace(/&(?!colon)/g, '&amp;').replace(/"/g, '&quot;');
    const decoded = document.createElement('div');
    decoded.innerHTML = `<q cite="${escaped}"></q>`;
    const value = decoded.firstElementChild?.getAttribute('cite') ?? '';
    const kept = sanitize(
      `<q cite="${escaped}"></q>`,
      toLegacyOptions(Allowlist.build(DEFAULT_SETTINGS))
    ).includes('cite');
    expect(hasDisallowedScheme(value, allowedSchemes)).toBe(!kept);
  });
});

describe('store()', () => {
  it('should clear a full cache before it stores a value', () => {
    const cache = new Map<string, number>();
    ['a', 'b'].forEach((key, i) => store(cache, key, i, 2));
    expect([...cache.keys()]).toEqual(['a', 'b']);
    store(cache, 'c', 2, 2);
    expect([...cache]).toEqual([['c', 2]]);
  });
});
