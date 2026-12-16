// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Sanitizer } from '@jupyterlab/apputils';
import {
  buildAllowlist,
  DEFAULT_ALLOWED_SCHEMES
} from '@jupyterlab/apputils/lib/sanitizer/allowlist';
import type { IAllowlistSettings } from '@jupyterlab/apputils/lib/sanitizer/allowlist';
import { toLegacyOptions } from '@jupyterlab/apputils/lib/sanitizer/legacy';
import sanitize from 'sanitize-html';
const sanitizer = new Sanitizer();

/**
 * Settings under which the golden corpus is sanitized.
 */
const SETTINGS: [string, (sanitizer: Sanitizer) => void][] = [
  ['default', () => undefined],
  ['named properties', s => s.setAllowNamedProperties(true)],
  ['no command linker', s => s.setAllowCommandLinker(false)],
  ['custom schemes', s => s.setAllowedSchemes(['http', 'https'])]
];

/**
 * HTML inputs whose sanitized output is snapshotted for each of `SETTINGS`.
 */
const CORPUS: Record<string, string> = {
  'text-level tags':
    '<p>Hi <b>b</b> <i>i</i> <u>u</u> <s>s</s> <strike>x</strike> <tt>t</tt> <big>B</big> <small>s</small> <mark>m</mark> <sub>1</sub><sup>2</sup> <code>c</code> <kbd>k</kbd> <samp>s</samp> <var>v</var> <abbr title="t">a</abbr> <acronym>A</acronym> <dfn>d</dfn> <cite>c</cite> <em>e</em> <strong>s</strong> <bdi>x</bdi> <bdo dir="rtl">y</bdo> <nobr>n</nobr> a<wbr>b <br clear="all"> <font color="red" face="serif" size="2">f</font> <center>c</center></p>',
  'headings and rules':
    '<hgroup><h1 align="center">1</h1><h2 align="left">2</h2></hgroup><h3>3</h3><h4>4</h4><h5>5</h5><h6 align="right">6</h6><hr align="left" noshade size="2" width="50%" color="red">',
  'sectioning tags':
    '<article><header>h</header><nav>n</nav><section>s</section><aside>a</aside><footer>f</footer><address>ad</address></article><main>m</main>',
  lists:
    '<ul compact type="disc"><li type="a" value="3">x</li></ul><ol reversed start="5" type="i"><li>y</li></ol><dl compact><dt>t</dt><dd>d</dd></dl><menu type="toolbar" label="m"><li>z</li></menu><dir compact><li>w</li></dir>',
  tables:
    '<table align="center" bgcolor="#fff" border="1" cellpadding="2" cellspacing="0" frame="box" rules="all" summary="s" width="100%" height="5"><caption align="top">c</caption><colgroup span="2" width="10" align="left" char="." charoff="1" valign="top"><col align="left" span="1" width="5"></colgroup><thead align="left" char="." charoff="1" valign="top"><tr align="left" bgcolor="red" char="." charoff="1" valign="top"><th abbr="a" axis="x" scope="col" colspan="2" headers="h" height="5" nowrap rowspan="1" width="3">h</th></tr></thead><tbody valign="top"><tr><td rowspan="2" nowrap headers="h" height="5" scope="row">d</td></tr></tbody><tfoot char="."><tr><td>f</td></tr></tfoot></table>',
  'colspan and rowspan tags': '<colspan>a</colspan><rowspan>b</rowspan>',
  forms:
    '<form accept="text/plain" action="https://example.com/post" autocomplete="off" enctype="multipart/form-data" method="post" novalidate target="_blank"><fieldset disabled><legend accesskey="l" align="top">L</legend><label for="x" accesskey="k">x</label><select autocomplete="off" disabled multiple required size="2" tabindex="1"><optgroup label="g" disabled><option value="1" selected label="o" disabled>One</option></optgroup></select><textarea accesskey="t" autocomplete="off" cols="3" disabled inputmode="text" placeholder="p" readonly required rows="2" tabindex="1" wrap="hard">text</textarea><output for="x">0</output><datalist><option value="a"></datalist><button accesskey="b" disabled tabindex="1" type="submit" value="v" formaction="https://example.com/x" autofocus>Go</button></fieldset></form>',
  inputs:
    '<input accept="image/*" accesskey="i" align="left" alt="a" autocomplete="off" checked inputmode="numeric" ismap list="dl" max="9" maxlength="3" min="0" multiple placeholder="p" readonly required size="3" src="i.png" step="1" tabindex="1" type="checkbox" usemap="#m" value="v" formaction="javascript:alert(1)" onfocus="alert(1)" autofocus><input type="text" disabled="false">',
  media:
    '<audio autoplay controls loop mediagroup="g" muted preload="auto" src="a.ogg"><source src="a.mp3" type="audio/mpeg" srcset="x"><track default kind="captions" label="English" srclang="en" src="c.vtt"></audio><video autoplay controls height="240" loop mediagroup="g" muted poster="p.png" preload="none" src="v.mp4" width="320" crossorigin="anonymous"></video>',
  'images and maps':
    '<img align="left" alt="a" border="0" height="1" hspace="1" ismap src="i.png" usemap="#m" vspace="1" width="1" srcset="x 2x" loading="lazy" onerror="alert(1)"><map><area accesskey="a" alt="x" coords="0,0,1,1" href="https://example.com" nohref shape="rect" tabindex="1" target="_blank"></map>',
  'interactive and other tags':
    '<details open><summary>S</summary>body</details><figure><figcaption>c</figcaption></figure><meter high="8" low="2" max="10" min="0" value="5">5</meter><progress max="100" min="0" value="70"></progress><time datetime="2020-01-01">t</time><data value="1">one</data><canvas height="10" width="10"></canvas><command checked command="x" disabled icon="i.png" label="c" radiogroup="r" type="command">',
  'quotations and edits':
    '<blockquote cite="https://example.com/b">b</blockquote><ins cite="javascript:alert(1)" datetime="2020">i</ins><del cite="/relative" datetime="2020">d</del><q cite="data:text/html,x">q</q><q cite="zoommtg://x">z</q>',
  'global attributes':
    '<div class="c" data-jupyter-id="j" dir="rtl" draggable="true" hidden inert itemprop="p" itemref="r" itemscope lang="en" spellcheck="false" style="color: red" title="t" translate="no">x</div>',
  'disallowed and unknown attributes':
    '<div accesskey="k" tabindex="0" onclick="alert(1)" onmouseover="alert(2)" data-foo="bar" aria-label="l" role="button" contenteditable="true" xmlns="http://www.w3.org/1999/xhtml" foo="bar" align="center">x</div>',
  'element attributes on other elements':
    '<span align="center" href="https://example.com" src="x.png" colspan="2" open cite="https://example.com">x</span>',
  'id attributes':
    '<div id="foo">x</div><a href="#foo" id="bar">l</a><span id="">e</span>',
  'id with data-jupyter-id':
    '<span id="a" data-jupyter-id="b">x</span><span data-jupyter-id="c">y</span>',
  'name attributes':
    '<a name="anchor">a</a><button name="b">b</button><form name="f"></form><img name="n" src="x.png"><input name="i"><map name="m"></map><output name="o"></output><select name="s"></select><textarea name="t"></textarea><div name="d">d</div><span name="s">s</span>',
  'command linker attributes':
    '<button data-commandlinker-command="help:about" data-commandlinker-args=\'{"a":1}\' onclick="alert(1)">b</button><div data-commandlinker-command="help:about">d</div>',
  'anchor attributes':
    '<a accesskey="a" coords="1" download href="https://example.com" hreflang="en" ping="https://example.com/ping" rel="noopener" shape="rect" tabindex="1" target="_blank" type="text/html" referrerpolicy="no-referrer">l</a><a>no href</a>',
  'allowed style properties':
    '<span style="color: red; background-color: #fff; font-weight: bold; margin: 0 auto; padding: 1px 2px; border: 1px solid rgb(0, 0, 0); display: inline-block; width: 50%; z-index: 3; font-family: \'Comic Sans MS\', serif; text-align: center; opacity: .5">x</span>',
  'disallowed style properties':
    '<span style="content: \'x\'; behavior: url(x.htc); -moz-binding: url(x); filter: blur(2px); transform: rotate(1deg); transition: all 1s; color: red">x</span>',
  'style url()':
    '<div style="background: url(https://example.com/x.png); background-image: url(\'javascript:alert(1)\'); list-style-image: url(data:image/png;base64,AAAA); cursor: url(x.cur), auto">x</div>',
  'style gradients':
    '<div style="background-image: linear-gradient(to right, red, blue); background: repeating-linear-gradient(45deg, red 0, blue 10%)">x</div><div style="background: radial-gradient(circle at center, red 0, blue 100%)">y</div>',
  'style position':
    '<div style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 99999">overlay</div><div style="position: absolute; right: 1px; bottom: 2px">a</div><div style="position: sticky">s</div>',
  'malformed style':
    '<div style="width: expression(alert(1)); color: red !important; height: 1px;;; margin: ; padding 1px; font-size: 12px">x</div><div style="">e</div><div style="color: red; color: blue">d</div>',
  'href with default schemes':
    '<a href="http://example.com">h</a><a href="https://example.com/p?q=1#f">s</a><a href="ftp://example.com/f">f</a><a href="mailto:a@example.com">m</a><a href="tel:+123">t</a><a href="HTTPS://EXAMPLE.COM">u</a>',
  'href with javascript:':
    '<a href="javascript:alert(1)">1</a><a href="JAVASCRIPT:alert(1)">2</a><a href="JavaScript:alert(1)">3</a><a href="java\tscript:alert(1)">4</a><a href="java\nscript:alert(1)">5</a><a href="&#106;avascript:alert(1)">6</a><a href="&#x6A;avascript&#x3A;alert(1)">7</a><a href="javascript&colon;alert(1)">8</a><a href=" javascript:alert(1)">9</a><a href="\tjavascript:alert(1)">10</a><a href="vbscript:msgbox(1)">11</a>',
  'href with data:':
    '<a href="data:text/html,<script>alert(1)</script>">d</a><a href="data:image/png;base64,AAAA">i</a>',
  'href with custom schemes':
    '<a href="zoommtg://meeting">z</a><a href="vscode://file/x">v</a><a href="attachment:x.png">a</a>',
  'relative and protocol-relative href':
    '<a href="/path">abs</a><a href="path/file.html">rel</a><a href="#frag">frag</a><a href="?q=1">query</a><a href="//example.com/x">proto</a><a href="\\\\example.com/x">backslash</a><a href="">empty</a>',
  'img src':
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="d"><img src="attachment:image.png" alt="a"><img src="javascript:alert(1)" alt="j"><img src="https://example.com/i.png" alt="h">',
  comments:
    '<!-- comment --><p>x<!-- inner --></p><!--[if IE]><script>alert(1)</script><![endif]--><!--><img src="x" onerror="alert(1)">-->',
  'script and style':
    '<script>alert(1)</script><style>body { display: none }</style><noscript><p>n</p></noscript><p>after</p><SCRIPT SRC="https://example.com/x.js"></SCRIPT>',
  'embedded content':
    '<iframe src="https://example.com" width="10" height="10" frameborder="0" align="left">i</iframe><object data="x.swf">o</object><embed src="x.swf"><frameset><frame src="x"></frameset><applet code="x">a</applet>',
  'svg and math':
    '<svg viewBox="0 0 1 1"><script>alert(1)</script><a xlink:href="javascript:alert(1)"><text>t</text></a><foreignObject><p>f</p></foreignObject></svg><math><mi>x</mi><mtext><img src="x" onerror="alert(1)"></mtext></math>',
  'unknown elements':
    '<custom-element foo="bar">text<blink>b</blink><marquee>m</marquee></custom-element><x-y>xy</x-y>',
  'raw text elements':
    '<textarea><script>alert(1)</script></textarea><option><img src="x" onerror="alert(1)"></option><xmp><script>alert(1)</script></xmp><title>t</title>',
  'nested tag tricks':
    '<<script>script>alert(1)<</script>/script><scr<script>ipt>alert(1)</script><p title="</p><script>alert(1)</script>">t</p>',
  'malformed markup':
    '<div><p>unclosed <b>bold <i>both</div></b> after</i><p>a<p>b</br><div<p>x</p><img src="x.png" alt="a"<span>y</span><a href="https://example.com>q</a>',
  'full document':
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=javascript:alert(1)"><title>T</title><link rel="stylesheet" href="x.css"><base href="https://example.com/"><style>p { color: red }</style></head><body onload="alert(1)" class="b"><h1>Hi</h1><p>body</p></body></html>',
  entities:
    '<p>&lt;script&gt; &amp; &quot; &#39; &nbsp; &copy; 5 > 3 < 4 "double" \'single\'</p>',
  'plain text': 'just text with a URL https://example.com and no tags',
  empty: ''
};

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
const DEFAULT_SETTINGS: IAllowlistSettings = {
  allowNamedProperties: false,
  allowCommandLinker: true
};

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

describe('Sanitizer', () => {
  describe('#sanitize()', () => {
    it.each(SETTINGS)(
      'should sanitize the golden corpus with %s settings',
      (_, configure) => {
        const custom = new Sanitizer();
        configure(custom);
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
  });
});

describe('buildAllowlist()', () => {
  it('should allow no schemes when given an empty list', () => {
    expect(
      buildAllowlist({ ...DEFAULT_SETTINGS, allowedSchemes: [] }).allowedSchemes
    ).toEqual([]);
  });

  it('should not repeat global attributes in the attributes of an element', () => {
    const allowlist = buildAllowlist(DEFAULT_SETTINGS);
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
    const allowlist = buildAllowlist(DEFAULT_SETTINGS);
    const allowlistArrays = collectArrays(allowlist);
    const optionArrays = collectArrays(toLegacyOptions(allowlist));
    expect(optionArrays).toContainEqual(allowlist.elements);
    expect(
      optionArrays.filter(array => allowlistArrays.includes(array))
    ).toEqual([]);
  });
});

describe('DEFAULT_ALLOWED_SCHEMES', () => {
  it('should equal the sanitize-html default schemes', () => {
    expect(DEFAULT_ALLOWED_SCHEMES).toEqual(sanitize.defaults.allowedSchemes);
  });
});
