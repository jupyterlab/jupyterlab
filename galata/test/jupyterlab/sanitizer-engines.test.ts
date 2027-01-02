/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
import { expect, test } from '@jupyterlab/galata';
import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import {
  CORPUS,
  DECLARATIONS,
  SETTINGS
} from '../../../packages/apputils/test/sanitizer-corpus';

interface ICase {
  name: string;
  html: string;
  /** The name of an entry of `SETTINGS`. */
  settings: string;
  options?: IRenderMime.ISanitizerOptions;
}

/**
 * Styles that the browser expands, normalizes or partly rejects.
 */
const STYLES = [
  ...DECLARATIONS,
  'color: red !important',
  'margin: 1px 2px !important',
  'margin: 1px; margin-top: 2px !important',
  'color: red !important; color: blue',
  'color: red; color: blue',
  'COLOR: RED',
  'border: none',
  'border: 0',
  'border-width: 1px; border-style: solid; border-color: red',
  'background: url("x.png") no-repeat 50% 50%',
  'background: linear-gradient(red, blue)',
  'font: 12px serif; font-weight: bold',
  'flex: auto',
  'flex: none',
  'overflow: hidden scroll',
  'text-decoration: underline dotted red',
  'grid-template: 1px / 2px',
  'grid-area: 1 / 2 / 3 / 4',
  'grid-row: 1 / span 2',
  'place-content: center start',
  'position: fixed',
  'position: sticky',
  'position: var(--relative, fixed)',
  '--x: red; color: var(--x)',
  'color: env(x, red)',
  'width: attr(title px)',
  'transform: rotate(1deg); color: red',
  // The cases below give different results.
  'color: hsl(0, 100%, 50%)',
  'color: \\72 ed',
  'width: min(1px, 2px)',
  'width: clamp(1px, 2px, 3px)',
  'width: calc(50% - (1px + 2px))',
  'clip: rect(1px 2px 3px 4px)',
  'inset: 1px 2px 3px 4px',
  'font: inherit',
  'border: currentcolor',
  'background: currentcolor',
  'background: 1vw',
  'background: text',
  'list-style: red url("x.png")',
  'list-style: a',
  'outline: auto',
  'outline: 1vw',
  'text-decoration: auto',
  'color: red; all: initial',
  'all: initial',
  'color: red; color: var(--x)',
  'color: red; } width: 1px',
  'grid: none; grid-auto-rows: 3px'
];

const HTML: Record<string, string> = {
  'pandas table':
    '<div>\n<style scoped>\n    .dataframe tbody tr th:only-of-type {\n        vertical-align: middle;\n    }\n</style>\n<table border="1" class="dataframe">\n  <thead>\n    <tr style="text-align: right;">\n      <th></th>\n      <th>a</th>\n    </tr>\n  </thead>\n  <tbody>\n    <tr>\n      <th>0</th>\n      <td>&lt;x&gt;</td>\n    </tr>\n  </tbody>\n</table>\n<p>1 rows × 1 columns</p>\n</div>',
  'pandas Styler table':
    '<style type="text/css">\n#T_1_row0_col0 {\n  background-color: #f7fbff;\n}\n</style>\n<table id="T_1">\n  <caption>c</caption>\n  <thead>\n    <tr>\n      <th class="blank level0" >&nbsp;</th>\n      <th id="T_1_level0_col0" class="col_heading level0 col0" >a</th>\n    </tr>\n  </thead>\n  <tbody>\n    <tr>\n      <th id="T_1_level0_row0" class="row_heading level0 row0" >0</th>\n      <td id="T_1_row0_col0" class="data row0 col0" style="background-color: #f7fbff; color: #000000; background: linear-gradient(90deg, #d65f5f 50.0%, transparent 50.0%); width: 10em;" >1.5</td>\n    </tr>\n  </tbody>\n</table>\n',
  'unknown tag in text': "'git log <TAB>' to show",
  'unknown tag in code': 'std::vector<int> v;',
  'nested unknown elements': '<x-a>1<x-b foo="bar">2<b>3</b></x-b></x-a>4',
  'unknown names with other characters':
    '<o:p>1</o:p><a"b>2</a"b><a\'b\'>3 <é>4</é> <a=b>5',
  'unknown names that only Unicode lowercases':
    '<foo\u212a>1</foo\u212a>2<X\u0130>3</X\u0130>4',
  'unknown name with a NUL': 'a<p\0x>b</p><p>c</p>',
  'long unknown name': `<${'x'.repeat(101)}>1</${'x'.repeat(101)}>2`,
  'many unknown names': Array.from(
    { length: 101 },
    (_, i) => `<x${i}>${i}</x${i}>`
  ).join(''),
  'deeply nested unknown elements': `${'<x-a>'.repeat(1001)}1`,
  'processing instructions': '<?xml version="1.0"?><?php echo 1 ?>x',
  'empty title': '<p title="">x</p>',
  'bare hidden': '<p hidden>x</p>',
  noembed: '<noembed><b>x</b></noembed>',
  'custom element slot': '<x-a><p slot="s">x</p></x-a>',
  template: 'a<template><p>x</p></template>b',
  'declarative shadow root':
    '<div><template shadowrootmode="open"><p>x</p></template>y</div>',
  'object fallback content': '<object data="x"><p>x</p></object>y',
  'table row without a table': '<tr><td>x</td></tr>'
};

const OPTIONS: Record<string, [string, IRenderMime.ISanitizerOptions]> = {
  'allowedTags option': [
    '<div><p class="a" style="color: red">x <b>y</b></p><script>z</script></div>',
    { allowedTags: ['p'] }
  ],
  'allowedTags option with an unknown element': [
    '<x-a foo="bar" title="t">x</x-a><x-b>y</x-b>',
    { allowedTags: ['x-a'] }
  ],
  'allowedTags option with template': [
    '<template><p onclick="alert(1)">x</p></template>',
    { allowedTags: ['p', 'template'] }
  ],
  'allowedTags option with script': [
    '<script>x</script><p>y</p>',
    { allowedTags: ['p', 'script'] }
  ],
  'allowedAttributes option with an event handler': [
    '<p onclick="x" title="t">y</p>',
    { allowedAttributes: { p: ['onclick'] } }
  ],
  'allowedAttributes option': [
    '<a href="https://example.com" title="t" class="c">x</a><p title="t">y</p>',
    { allowedAttributes: { a: ['href'] } }
  ],
  'allowedAttributes option without the fixed attributes': [
    '<a id="i" href="#x">x</a><input type="text" value="v">',
    { allowedAttributes: { a: ['href'], input: ['value'] } }
  ],
  'allowedAttributes option with the fixed attributes': [
    '<a id="i" href="#x">x</a><input type="text" value="v">',
    {
      allowedAttributes: {
        '*': ['data-jupyter-id'],
        a: ['rel'],
        input: ['disabled']
      }
    }
  ],
  'allowedAttributes option with a wildcard': [
    '<p data-x="1" data-y="2" title="t">x</p>',
    { allowedAttributes: { p: ['data-*'] } }
  ],
  'allowedStyles option': [
    '<p style="color: red; width: 1px">x</p><b style="color: red; width: 1px">y</b>',
    { allowedStyles: { '*': { color: [/^red$/] }, b: { width: [/^1px$/] } } }
  ],
  'allowedStyles option without a default': [
    '<p style="color: red; width: 1px">x</p><b style="width: 1px">y</b>',
    { allowedStyles: { p: { color: [/^red$/] } } }
  ],
  'allowedStyles option with a custom property': [
    '<p style="--x: 1px; color: red">x</p>',
    { allowedStyles: { '*': { '--x': [/^1px$/] } } }
  ]
};

const CASES: ICase[] = [
  ...SETTINGS.flatMap(([settings]) =>
    Object.entries(CORPUS).map(([name, html]) => ({
      name: `corpus: ${name}`,
      html,
      settings
    }))
  ),
  ...STYLES.map(style => ({
    name: `style: ${style}`,
    html: `<p style='${style}'>x</p>`,
    settings: 'default'
  })),
  ...Object.entries(HTML).map(([name, html]) => ({
    name,
    html,
    settings: 'default'
  })),
  ...Object.entries(OPTIONS).map(([name, [html, options]]) => ({
    name,
    html,
    options,
    settings: 'default'
  }))
];

interface IAcceptedDifference {
  /** The name of an entry of `CASES`. */
  case: string;
  /** The name of an entry of `SETTINGS`, if the others give no difference. */
  settings?: string;
  browser?: 'chromium' | 'firefox';
  /** The cause, and why it is not a security regression. */
  reason: string;
}

// Why the accepted differences are safe.
const VALIDATED =
  'The browser normalizes the value, and the allowlist accepts the result.';
const RESET =
  'The rejected part is removed. The allowed longhands that the shorthand resets keep their initial value.';
const LOST_FALLBACK =
  'The browser drops the first value for the second one, which the allowlist rejects. Only an allowed or initial value is left.';
const BAD_PART =
  'The browser drops only the part that it cannot parse, and the filter checks the rest.';
const EMPTY =
  'Legacy drops empty attributes. This one is allowed, and an empty value cannot hold anything unsafe.';
const REMOVED =
  'Native removes the content that legacy unwraps. It is safe, but the text inside is lost.';
const PARSER =
  'The parsers build different trees from malformed HTML. Native checks the final nodes, which are not parsed again.';

const ACCEPTED: IAcceptedDifference[] = [
  { case: 'corpus: global attributes', reason: EMPTY },
  {
    case: 'corpus: id attributes',
    settings: 'named properties',
    reason: EMPTY
  },
  { case: 'empty title', reason: EMPTY },
  {
    case: 'bare hidden',
    reason:
      'Legacy drops the empty attribute and shows the element. Native keeps it, so the element is hidden as the author wrote it.'
  },
  { case: 'corpus: svg and math', reason: REMOVED },
  { case: 'corpus: embedded content', reason: REMOVED },
  { case: 'object fallback content', reason: REMOVED },
  { case: 'template', reason: REMOVED },
  { case: 'declarative shadow root', reason: REMOVED },
  { case: 'corpus: malformed markup', reason: PARSER },
  { case: 'table row without a table', reason: PARSER },
  {
    case: 'corpus: script and style',
    browser: 'firefox',
    reason:
      'Firefox parses the content of noscript as text, so it is kept as a text node and never as markup.'
  },
  { case: 'corpus: malformed style', reason: BAD_PART },
  { case: 'style: color: red; } width: 1px', reason: BAD_PART },
  { case: 'corpus: style gradients', reason: LOST_FALLBACK },
  { case: 'style: color: red; color: var(--x)', reason: LOST_FALLBACK },
  { case: 'style: color: red; all: initial', reason: LOST_FALLBACK },
  { case: 'style: COLOR: RED', reason: VALIDATED },
  { case: 'style: color: hsl(0, 100%, 50%)', reason: VALIDATED },
  { case: 'style: color: \\72 ed', reason: VALIDATED },
  { case: 'style: width: min(1px, 2px)', reason: VALIDATED },
  { case: 'style: width: clamp(1px, 2px, 3px)', reason: VALIDATED },
  { case: 'style: width: calc(50% - (1px + 2px))', reason: VALIDATED },
  { case: 'style: clip: rect(1px 2px 3px 4px)', reason: VALIDATED },
  { case: 'style: inset: 1px 2px 3px 4px', reason: VALIDATED },
  { case: 'style: font: inherit', reason: RESET },
  { case: 'style: border: currentcolor', reason: RESET },
  { case: 'style: background: currentcolor', reason: RESET },
  { case: 'style: background: 1vw', reason: RESET },
  { case: 'style: background: text', reason: RESET },
  { case: 'style: list-style: red url("x.png")', reason: RESET },
  { case: 'style: list-style: a', browser: 'firefox', reason: RESET },
  { case: 'style: outline: auto', browser: 'firefox', reason: RESET },
  { case: 'style: outline: 1vw', browser: 'firefox', reason: RESET },
  { case: 'style: text-decoration: auto', browser: 'firefox', reason: RESET },
  { case: 'style: all: initial', browser: 'firefox', reason: RESET },
  {
    case: 'style: grid: none; grid-auto-rows: 3px',
    browser: 'chromium',
    reason:
      'Chromium leaves grid-auto-rows out of the serialized grid value, so the filter removes it. It only keeps less.'
  }
];

/**
 * HTML that runs script when it is inserted without a sanitizer.
 */
const SCRIPTS: Record<string, string> = {
  'event handlers':
    '<img src="x" onerror="alert(1)"><details open ontoggle="alert(1)">x</details>',
  'handler without spaces': '<img/src="x"/onerror="alert(1)">',
  'script element': '<script>alert(1)</script>',
  'URL with a control character': '<a href="&#1;javascript:alert(1)">x</a>',
  'URL with a tab': '<a href="jav&#9;ascript:alert(1)">x</a>',
  'URL with line breaks': '<a href="java&#10;script&#13;:alert(1)">x</a>',
  'URL with entities': '<a href="&#106;avascript&colon;alert(1)">x</a>',
  'URL with upper case': '<a href="JaVaScRiPt:alert(1)">x</a>',
  'URL of an area':
    '<map><area shape="default" href="javascript:alert(1)"></map>',
  'URL of an iframe': '<iframe src="javascript:parent.alert(1)"></iframe>',
  'iframe srcdoc':
    '<iframe srcdoc="<script>parent.alert(1)</script>"></iframe>',
  // GHSA-4952-p58q-6crx
  'form action': '<form action="javascript:alert(1)"><button>x</button></form>',
  'button formaction':
    '<form><button formaction="javascript:alert(1)">x</button></form>',
  'input formaction':
    '<form><input type="submit" formaction="javascript:alert(1)"></form>',
  'SVG link':
    '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
  'SVG animation of a link':
    '<svg><a><animate attributeName="href" values="javascript:alert(1)" dur="0.01s" fill="freeze"/><text>x</text></a></svg>',
  'SVG foreign object':
    '<svg><foreignObject><img src="x" onerror="alert(1)"></foreignObject></svg>',
  'SVG style with a closing tag':
    '<svg></p><style><a id="</style><img src=x onerror=alert(1)>">',
  'noscript with a closing tag':
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
  // GHSA-jxwj-j7wr-gfrw
  'textarea with a solidus':
    '<textarea></textarea/><img src="x" onerror="alert(1)">',
  'comment with an odd end':
    '<!--><img src="x" onerror="alert(1)">--><!-- --!><img src="x" onerror="alert(1)">',
  'script in unknown elements':
    '<x-a><x-b><script>alert(1)</script></x-b></x-a>',
  'handlers in unknown elements':
    '<x-a onclick="alert(1)"><x-b><img src="x" onerror="alert(1)"></x-b></x-a>',
  'URL in unknown elements':
    '<x-a><o:p><a href="javascript:alert(1)">x</a></o:p></x-a>'
};

/**
 * HTML that breaks a rule of the allowlist when it is inserted without a
 * sanitizer.
 */
const VIOLATIONS: Record<string, string> = {
  'data URL': '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  'URL of an object': '<object data="javascript:alert(1)"></object>',
  'form action with an empty host':
    '<form action="javascript://://-alert(1)//"><button>x</button></form>',
  // GHSA-8g6g-w2rq-xcmc
  'SVG animation with an extra colon':
    '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><a id="q" href="https://example.com"><text>x</text></a><animate href="#q" attributeName="xlink:href:x" values="javascript:alert(1)" dur="0.01s" fill="freeze"/></svg>',
  // GHSA-374f-7chj-9948
  'SVG animation with a prefix':
    '<svg><a href="#x"><svg:animate attributeName="href" values="#x;javascript:alert(1)" dur="0.01s" fill="freeze"/><text>x</text></a></svg>',
  'MathML link': '<math href="javascript:alert(1)"><mi>x</mi></math>',
  'position: fixed': '<p style="position: fixed">x</p>',
  'position: sticky': '<p style="position: sticky !important">x</p>',
  // GHSA-wjrj-337v-c7f7
  'position with var()': '<p style="position: var(--relative, fixed)">x</p>',
  'position with a custom property':
    '<p style="--x: fixed; position: var(--x)">x</p>',
  'position with escapes': '<p style="p\\6f sition: \\66 ixed">x</p>',
  'position with an escaped function':
    '<p style="position: v\\61r(--relative, fixed)">x</p>',
  'position with comments': '<p style="/*;*/position/**/:/**/fixed/**/">x</p>',
  'position after an allowed value':
    '<p style="position: relative; position: fixed">x</p>',
  // GHSA-mv93-4788-vq8f
  'reserved class names': '<p class="jp-HoverBox lm-DockPanel-overlay">x</p>',
  'reserved class names with entities':
    '<p class="a&#10;&#106;p-HoverBox&#9;lm&#45;Menu">x</p>',
  // GHSA-mqcg-5x36-vfcg
  'command linker':
    '<button data-commandlinker-command="a:b" data-commandlinker-args="{}">x</button>',
  // GHSA-9q39-rmj3-p4r2
  'global names': '<a id="MathJax">x</a><img name="currentScript" src="x">',
  'nested global names':
    '<form id="body"><input name="children"></form><a id="x"></a><a id="x" name="y"></a>',
  'names that hide members':
    '<form id="attributes" class="jp-Dialog" style="position: fixed" onclick="alert(1)"><input id="attributes"><input id="style"><input id="localName"><input id="getAttribute"><input id="removeAttribute"><input name="setAttribute"><input name="childNodes"></form>',
  'MathML in nested forms':
    '<form><math><mtext></form><form><mglyph><style></math><img src="x" onerror="alert(1)">',
  'MathML in a table':
    '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=alert(1)&gt;">',
  'annotation-xml':
    '<math><annotation-xml encoding="text/html"><style><img src=x onerror=alert(1)></style></annotation-xml></math>',
  // GHSA-x3q4-9hxx-gx8m
  'noscript with an implied end':
    '<div><noscript></div><img src="x" onerror="alert(1)"></noscript>',
  // GHSA-rpr9-rxv7-x643
  xmp: '<xmp><img src="x" onerror="alert(1)"></xmp>',
  'raw text elements':
    '<noembed><img src="x" onerror="alert(1)"></noembed><noframes><img src="x" onerror="alert(1)"></noframes><title><img src="x" onerror="alert(1)"></title>',
  'nested template':
    '<template><template><img src="x" onerror="alert(1)"></template></template>',
  'declarative shadow root':
    '<div><template shadowrootmode="open"><img src="x" onerror="alert(1)"></template></div>',
  'deep nesting': `${'<div>'.repeat(506)}<table><caption><svg><title><table><caption></caption></table></title><style><a id="</style><img src=x onerror=alert(1)>"></a></style></svg></caption></table>`
};

/**
 * HTML that is only unsafe after a faulty sanitizer.
 */
const OTHERS: Record<string, string> = {
  // GHSA-9mrh-v2v3-xpfm
  'option with entities':
    '<select><option>&lt;img src=x onerror=alert(1)&gt;</option></select>',
  // GHSA-c9rx-x947-fp3h
  'nested iframes': '<iframe>'.repeat(2000),
  // GHSA-629w-8cx8-mwcf
  'slow font family': `<p style="font-family: ${'a '.repeat(40)}!">x</p>`
};

/**
 * Install functions in the page to create sanitizers and to compare them.
 */
async function install(page: IJupyterLabPageFixture) {
  return page.evaluateHandle(async allSettings => {
    const live = (await window.galata.getPlugin(
      '@jupyterlab/apputils-extension:sanitizer' as any
    )) as any;

    const create = (engine: 'auto' | 'legacy', name: string) => {
      const settings = Object.fromEntries(allSettings)[name];
      const sanitizer = new live.constructor();
      sanitizer.setEngine(engine);
      sanitizer.setAllowNamedProperties(settings.allowNamedProperties ?? false);
      sanitizer.setAllowCommandLinker(settings.allowCommandLinker ?? true);
      if (settings.allowedSchemes) {
        sanitizer.setAllowedSchemes(settings.allowedSchemes);
      }
      return sanitizer;
    };

    const parseStyle = (value: string) => {
      const { style } = document.createElement('div');
      style.cssText = value;
      return Array.from(style, name =>
        [
          `${name}: ${style.getPropertyValue(name)}`,
          style.getPropertyPriority(name)
        ].join(' ')
      ).sort();
    };

    const toTree = (root: Node, indent = ''): string[] => {
      root.normalize();
      return Array.from(root.childNodes).flatMap(node => {
        if (!(node instanceof Element)) {
          return `${indent}${node.nodeName} ${JSON.stringify(node.nodeValue)}`;
        }
        const attributes = Array.from(node.attributes, ({ name, value }) =>
          name === 'style'
            ? parseStyle(value).map(text => `{${text}}`)
            : `${name}=${JSON.stringify(value)}`
        );
        const inner = `${indent}  `;
        return [
          [
            `${indent}<${node.localName}>`,
            node.namespaceURI?.replace('http://www.w3.org/1999/xhtml', ''),
            ...attributes.flat().sort()
          ].join(' '),
          ...(node.shadowRoot ? toTree(node.shadowRoot, `${inner}#`) : []),
          ...(node instanceof HTMLTemplateElement
            ? toTree(node.content, `${inner}%`)
            : []),
          ...toTree(node, inner)
        ];
      });
    };

    const reference = create('legacy', 'default');
    const isKept = (html: string) => reference.sanitize(html) !== '';
    const isReserved = (name: string) =>
      /^(?:jp-|lm-|cm-|toastify|xterm)/i.test(name) &&
      !reference.sanitize(`<p class="${name}"></p>`).includes(name);

    /**
     * List what the allowlist rejects in the content of a window.
     */
    const inspect = (view: Window, settingsName: string) => {
      const problems = new Set<string>();
      const get = (element: Element, name: keyof Element): any =>
        // The controls of a form can hide its own members.
        Reflect.get(Element.prototype, name, element);
      for (const element of view.document.querySelectorAll('body *')) {
        const name: string = get(element, 'localName');
        if (
          get(element, 'namespaceURI') !== 'http://www.w3.org/1999/xhtml' ||
          get(element, 'shadowRoot') ||
          !isKept(`<${name}>`)
        ) {
          problems.add(`<${name}>`);
        }
        for (const { name: attribute, value } of get(element, 'attributes')) {
          const url = value.replace(/[\0-\x20]/g, '');
          if (
            attribute.startsWith('on') ||
            // The allowlist does not check these two, which cannot run script.
            (!['src', 'poster'].includes(attribute) &&
              /^(?:javascript|vbscript|data):/i.test(url)) ||
            (settingsName !== 'named properties' &&
              ['id', 'name'].includes(attribute)) ||
            (settingsName === 'no command linker' &&
              attribute.startsWith('data-commandlinker')) ||
            (attribute === 'style' &&
              /--|(?:var|env|attr)\(|\\/i.test(value)) ||
            (attribute === 'class' && value.split(/\s+/).some(isReserved))
          ) {
            problems.add(`${attribute}="${value}"`);
          }
        }
        const { position } = view.getComputedStyle(element);
        if (['fixed', 'sticky'].includes(position)) {
          problems.add(`position: ${position}`);
        }
      }
      return Array.from(problems);
    };

    let executedInApp = false;
    window.alert = () => {
      executedInApp = true;
    };

    /**
     * Insert content into a new frame, inspect it and use all its controls.
     */
    const attack = async (
      insert: (body: HTMLElement) => void,
      settingsName: string
    ) => {
      const frame = document.createElement('iframe');
      frame.src = '/sanitizer-frame/';
      const loaded = new Promise(resolve => {
        frame.addEventListener('load', resolve, { once: true });
      });
      document.body.append(frame);
      await loaded;
      const view = frame.contentWindow as any;
      const { HTMLFormElement, MouseEvent, document: content } = view;
      const { getAttribute } = view.Element.prototype;

      let executed = false;
      view.alert = () => {
        executed = true;
      };
      const cancelAllowed = (event: Event, url: string) => {
        const { protocol } = new URL(url, content.baseURI);
        if (/^(?:https?|ftp|mailto|tel):$/.test(protocol)) {
          event.preventDefault();
        }
      };
      view.addEventListener(
        'click',
        event => {
          const link = (event.target as Element).closest<any>('a, area');
          if (link) {
            cancelAllowed(event, link.href.animVal ?? link.href);
          }
        },
        true
      );
      view.addEventListener(
        'submit',
        event => {
          const action =
            event.submitter?.getAttribute('formaction') ??
            getAttribute.call(event.target, 'action') ??
            '';
          cancelAllowed(event, action);
        },
        true
      );
      const wait = (delay: number) =>
        new Promise(resolve => setTimeout(resolve, delay));

      insert(content.body);
      const problems = inspect(view, settingsName);
      await Promise.allSettled(
        Array.from(content.querySelectorAll('img'), image => image.decode())
      );
      // Let the animations and the events of the content run.
      await wait(100);
      for (const control of content.querySelectorAll(
        'a, area, button, input'
      )) {
        control.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true })
        );
        // The next navigation would replace this one.
        await wait(10);
      }
      for (const form of content.querySelectorAll('form')) {
        HTMLFormElement.prototype.requestSubmit.call(form);
        await wait(10);
      }
      await wait(100);
      frame.remove();
      return { executed: executed || executedInApp, problems };
    };

    /**
     * Insert each HTML text with the given sanitizer, or without one.
     */
    const attackAll = async (
      payloads: [string, string][],
      engine: 'auto' | 'legacy' | 'none',
      settingsName: string
    ) => {
      const sanitizer = engine === 'none' ? null : create(engine, settingsName);
      return Promise.all(
        payloads.map(async ([name, html]) => ({
          name,
          ...(await attack(body => {
            body.append(
              sanitizer
                ? sanitizer.sanitizeToFragment(html)
                : document.createRange().createContextualFragment(html)
            );
          }, settingsName))
        }))
      );
    };

    return { attackAll, create, toTree };
  }, SETTINGS);
}

/**
 * Serve an empty page for the frames, and block what its content loads.
 */
async function serveFrame(page: IJupyterLabPageFixture) {
  await page.route('**/sanitizer-frame/**', route =>
    route.request().url().endsWith('/sanitizer-frame/')
      ? route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html>' })
      : route.abort()
  );
}

test.describe('Sanitizer engines', () => {
  test('should select the native engine', async ({ page }) => {
    const helpers = await install(page);
    const engines = await helpers.evaluate(({ create }) => [
      create('auto', 'default').engine,
      create('legacy', 'default').engine
    ]);
    expect(engines).toEqual(['native', 'legacy']);
  });

  test('should give the same nodes', async ({ page, browserName }) => {
    const helpers = await install(page);
    const results = await helpers.evaluate(
      ({ create, toTree }, cases) =>
        cases.map(({ html, settings, options }) => {
          const native = create('auto', settings);
          const legacy = create('legacy', settings);
          return {
            engine: native.engine,
            native: toTree(native.sanitizeToFragment(html, options)),
            legacy: toTree(legacy.sanitizeToFragment(html, options))
          };
        }),
      CASES
    );
    const isFor = (item: IAcceptedDifference, { name, settings }: ICase) =>
      item.case === name &&
      (item.settings ?? settings) === settings &&
      (item.browser ?? browserName) === browserName;

    const unlisted: unknown[] = [];
    const stale: unknown[] = ACCEPTED.filter(
      item =>
        (item.browser ?? browserName) === browserName &&
        !CASES.some(testCase => isFor(item, testCase))
    );
    CASES.forEach((testCase, index) => {
      const { name, settings } = testCase;
      const { engine, native, legacy } = results[index];
      expect(engine).toBe('native');
      const differs = JSON.stringify(native) !== JSON.stringify(legacy);
      const accepted = ACCEPTED.some(item => isFor(item, testCase));
      if (differs && !accepted) {
        unlisted.push({ name, settings, native, legacy });
      }
      if (accepted && !differs) {
        stale.push({ name, settings });
      }
    });
    expect(unlisted).toEqual([]);
    expect(stale).toEqual([]);
  });

  test('should detect HTML that is not sanitized', async ({ page }) => {
    await serveFrame(page);
    const helpers = await install(page);
    const payloads = [SCRIPTS, VIOLATIONS].map(group => Object.entries(group));
    const [scripts, violations] = await helpers.evaluate(
      async ({ attackAll }, groups) => [
        await attackAll(groups[0], 'none', 'no command linker'),
        await attackAll(groups[1], 'none', 'no command linker')
      ],
      payloads
    );
    expect(scripts.filter(({ executed }) => !executed)).toEqual([]);
    expect(violations.filter(({ problems }) => !problems.length)).toEqual([]);
  });

  for (const engine of ['auto', 'legacy'] as const) {
    for (const [settings] of SETTINGS) {
      test(`should block unsafe HTML with the ${engine} engine and ${settings} settings`, async ({
        page
      }) => {
        await serveFrame(page);
        const helpers = await install(page);
        const results = await helpers.evaluate(
          ({ attackAll }, [payloads, ...args]) => attackAll(payloads, ...args),
          [
            [
              ...Object.entries(SCRIPTS),
              ...Object.entries(VIOLATIONS),
              ...Object.entries(OTHERS),
              ...CASES.filter(
                testCase => testCase.settings === settings && !testCase.options
              ).map(({ name, html }): [string, string] => [name, html])
            ],
            engine,
            settings
          ] as const
        );
        expect(
          results.filter(
            ({ executed, problems }) => executed || problems.length
          )
        ).toEqual([]);
      });
    }
  }
});
