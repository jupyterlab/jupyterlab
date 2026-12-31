// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { Allowlist } from '@jupyterlab/apputils/lib/sanitizer/allowlist';

/**
 * Settings under which the golden corpus is sanitized.
 *
 * The Galata tests also use this file, so it must import types only.
 */
export const SETTINGS: [string, Partial<Allowlist.ISettings>][] = [
  ['default', {}],
  ['named properties', { allowNamedProperties: true }],
  ['no command linker', { allowCommandLinker: false }],
  ['custom schemes', { allowedSchemes: ['http', 'https'] }]
];

/**
 * HTML inputs whose sanitized output is snapshotted for each of `SETTINGS`.
 */
export const CORPUS: Record<string, string> = {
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
 * One allowed declaration for each allowed CSS property.
 */
export const DECLARATIONS: string[] = `
  align-content: center; align-items: center; align-self: center;
  backface-visibility: hidden; background: red;
  background-attachment: scroll; background-clip: border-box;
  background-color: #fff; background-image: url("x.png");
  background-origin: border-box; background-position: 50% 50%;
  background-repeat: no-repeat; background-size: 10px 20px;
  border: 1px solid red; border-bottom: 1px solid red;
  border-bottom-color: red; border-bottom-left-radius: 1px;
  border-bottom-right-radius: 1px; border-bottom-style: solid;
  border-bottom-width: 1px; border-collapse: collapse; border-color: red;
  border-left: 1px solid red; border-left-color: red;
  border-left-style: solid; border-left-width: 1px; border-radius: 1px 2px;
  border-right: 1px solid red; border-right-color: red;
  border-right-style: solid; border-right-width: 1px; border-spacing: 1px 2px;
  border-style: solid; border-top: 1px solid red; border-top-color: red;
  border-top-left-radius: 1px; border-top-right-radius: 1px;
  border-top-style: solid; border-top-width: 1px; border-width: 1px 2px;
  bottom: 1px; box: normal; box-shadow: 1px 1px 2px red;
  box-sizing: border-box; caption-side: bottom; clear: both;
  clip: rect(1px, 2px, 3px, 4px); color: red; column-gap: 1px; cursor: pointer;
  direction: rtl; display: inline-block; display-inside: block;
  display-outside: none; elevation: 0; empty-cells: hide; flex: 1 1 0;
  flex-basis: 10px; flex-direction: column; flex-grow: 1; flex-shrink: 0;
  flex-wrap: wrap; float: left; font: italic bold 12px serif;
  font-family: "Comic Sans MS", serif; font-size: 12px;
  font-stretch: condensed; font-style: italic; font-variant: small-caps;
  font-weight: bold; gap: 1px 2px; grid: none; grid-area: 1;
  grid-auto-columns: 10px; grid-auto-flow: column; grid-auto-rows: 10px;
  grid-column: 1; grid-column-end: 2; grid-column-gap: 1px;
  grid-column-start: 1; grid-gap: 1px 2px; grid-row: 1; grid-row-end: 2;
  grid-row-gap: 1px; grid-row-start: 1; grid-template: none;
  grid-template-areas: "a b"; grid-template-columns: 1px 2px;
  grid-template-rows: 1px 2px; height: 50%; justify-content: center;
  justify-items: center; justify-self: center; left: 1px; letter-spacing: 1px;
  line-height: 1.5; list-style: square; list-style-image: url("x.png");
  list-style-position: inside; list-style-type: decimal; margin: 0 auto;
  margin-bottom: 1px; margin-left: -1px; margin-right: 1px; margin-top: 1px;
  max-height: 10px; max-width: 100%; min-height: 1px; min-width: 1px;
  opacity: 0.5; order: 1; outline: 1px solid red; outline-color: red;
  outline-style: solid; outline-width: 1px; overflow: auto;
  overflow-wrap: break-word; overflow-x: scroll; overflow-y: hidden;
  padding: 1px 2px; padding-bottom: 1px; padding-left: 1px;
  padding-right: 1px; padding-top: 1px; page-break-after: always;
  page-break-before: always; page-break-inside: avoid; pause-after: 1s;
  perspective: 10px; pitch: medium; pitch-range: 1; place-content: center;
  place-items: center; place-self: center; position: relative;
  quotes: "a" "b"; resize: both; richness: 1; right: 1px; row-gap: 1px;
  speak: none; speak-header: always; speak-numeral: digits;
  speak-punctuation: none; speech-rate: 1; stress: 1; table-layout: fixed;
  text-align: center; text-decoration: underline; text-indent: 1px;
  text-overflow: clip; text-shadow: 1px 1px 2px red;
  text-transform: uppercase; text-wrap: normal; top: 1px;
  unicode-bidi: embed; vertical-align: middle; visibility: hidden; volume: 1;
  white-space: nowrap; width: 100px; word-break: break-all;
  word-spacing: 1px; word-wrap: break-word; z-index: 1; zoom: 1
`
  .split(';')
  .map(declaration => declaration.trim());
