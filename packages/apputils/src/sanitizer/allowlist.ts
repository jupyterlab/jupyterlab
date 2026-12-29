// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { CssProp } from './css';

/**
 * The URL schemes allowed when no custom schemes are set: the sanitize-html
 * defaults.
 */
const DEFAULT_ALLOWED_SCHEMES: readonly string[] = [
  'http',
  'https',
  'ftp',
  'mailto',
  'tel'
];

/**
 * The HTML that the sanitizer allows, independent of the library that
 * enforces it.
 */
export interface IAllowlist {
  /**
   * The allowed elements.
   */
  readonly elements: readonly string[];

  /**
   * The attributes allowed on every element.
   */
  readonly globalAttributes: readonly string[];

  /**
   * The attributes allowed on given elements, besides the global ones. The
   * Sanitizer API rejects a configuration that lists an attribute in both.
   */
  readonly elementAttributes: Readonly<Record<string, readonly string[]>>;

  /**
   * The class names allowed in `class` attributes, as names or as patterns
   * that a name must match.
   */
  readonly classNames: readonly (string | RegExp)[];

  /**
   * The allowed class names that are deprecated, to warn about when kept.
   */
  readonly deprecatedClassNames: readonly string[];

  /**
   * The CSS properties allowed in `style` attributes, each with the patterns
   * that its value must match.
   */
  readonly cssProperties: Readonly<Record<string, readonly RegExp[]>>;

  /**
   * The schemes allowed in URL attributes.
   */
  readonly allowedSchemes: readonly string[];

  /**
   * The schemes allowed on given elements, besides `allowedSchemes`.
   */
  readonly extraSchemesByElement: Readonly<Record<string, readonly string[]>>;

  /**
   * The attributes whose URL schemes are checked.
   */
  readonly urlAttributes: readonly string[];

  /**
   * The changes made to allowed elements.
   */
  readonly transforms: {
    /**
     * The `rel` value set on every `a` element.
     */
    readonly anchorRel: string;

    /**
     * Whether to disable every `input` element.
     */
    readonly disableInputs: boolean;

    /**
     * Whether to move `id` values to `data-jupyter-id`.
     */
    readonly renameIdToDataJupyterId: boolean;
  };
}

/**
 * The namespace for building the allowlist.
 */
export namespace Allowlist {
  /**
   * The settings that the allowlist depends on.
   */
  export interface ISettings {
    /**
     * The URL schemes to allow, or `DEFAULT_ALLOWED_SCHEMES` if undefined.
     */
    allowedSchemes?: readonly string[];

    /**
     * Whether to allow `name` and `id` attributes.
     */
    allowNamedProperties: boolean;

    /**
     * Whether to allow command linker attributes.
     */
    allowCommandLinker: boolean;
  }

  /**
   * Build the allowlist for the given settings.
   */
  export function build(settings: ISettings): IAllowlist {
    const name = settings.allowNamedProperties ? ['name'] : [];
    const commandLinker = settings.allowCommandLinker
      ? ['data-commandlinker-args', 'data-commandlinker-command']
      : [];
    const allowedSchemes = settings.allowedSchemes ?? DEFAULT_ALLOWED_SCHEMES;

    return {
      elements: ELEMENTS,
      globalAttributes: GLOBAL_ATTRIBUTES,
      // Extracted from Google Caja.
      // See https://github.com/jupyterlab/jupyterlab/issues/1812#issuecomment-285848435
      elementAttributes: {
        // 'rel' and 'target' were *not* allowed by Google Caja
        a: [
          'accesskey',
          'coords',
          'href',
          'hreflang',
          ...name,
          'rel',
          'shape',
          'tabindex',
          'target',
          'type'
        ],
        area: [
          'accesskey',
          'alt',
          'coords',
          'href',
          'nohref',
          'shape',
          'tabindex'
        ],
        // 'autoplay' was *not* allowed by Google Caja
        audio: [
          'autoplay',
          'controls',
          'loop',
          'mediagroup',
          'muted',
          'preload',
          'src'
        ],
        blockquote: ['cite'],
        br: ['clear'],
        button: [
          'accesskey',
          ...commandLinker,
          'disabled',
          ...name,
          'tabindex',
          'type',
          'value'
        ],
        canvas: ['height', 'width'],
        caption: ['align'],
        col: ['align', 'char', 'charoff', 'span', 'valign', 'width'],
        colgroup: ['align', 'char', 'charoff', 'span', 'valign', 'width'],
        command: [
          'checked',
          'command',
          'disabled',
          'icon',
          'label',
          'radiogroup',
          'type'
        ],
        data: ['value'],
        del: ['cite', 'datetime'],
        details: ['open'],
        dir: ['compact'],
        div: ['align'],
        dl: ['compact'],
        fieldset: ['disabled'],
        font: ['color', 'face', 'size'],
        form: [
          'accept',
          'autocomplete',
          'enctype',
          'method',
          ...name,
          'novalidate'
        ],
        h1: ['align'],
        h2: ['align'],
        h3: ['align'],
        h4: ['align'],
        h5: ['align'],
        h6: ['align'],
        hr: ['align', 'noshade', 'size', 'width'],
        iframe: [
          'align',
          'frameborder',
          'height',
          'marginheight',
          'marginwidth',
          'width'
        ],
        img: [
          'align',
          'alt',
          'border',
          'height',
          'hspace',
          'ismap',
          ...name,
          'src',
          'usemap',
          'vspace',
          'width'
        ],
        input: [
          'accept',
          'accesskey',
          'align',
          'alt',
          'autocomplete',
          'checked',
          'disabled',
          'inputmode',
          'ismap',
          'list',
          'max',
          'maxlength',
          'min',
          'multiple',
          ...name,
          'placeholder',
          'readonly',
          'required',
          'size',
          'src',
          'step',
          'tabindex',
          'type',
          'usemap',
          'value'
        ],
        ins: ['cite', 'datetime'],
        label: ['accesskey', 'for'],
        legend: ['accesskey', 'align'],
        li: ['type', 'value'],
        map: name,
        menu: ['compact', 'label', 'type'],
        meter: ['high', 'low', 'max', 'min', 'value'],
        ol: ['compact', 'reversed', 'start', 'type'],
        optgroup: ['disabled', 'label'],
        option: ['disabled', 'label', 'selected', 'value'],
        output: ['for', ...name],
        p: ['align'],
        pre: ['width'],
        progress: ['max', 'min', 'value'],
        q: ['cite'],
        select: [
          'autocomplete',
          'disabled',
          'multiple',
          ...name,
          'required',
          'size',
          'tabindex'
        ],
        source: ['type'],
        table: [
          'align',
          'bgcolor',
          'border',
          'cellpadding',
          'cellspacing',
          'frame',
          'rules',
          'summary',
          'width'
        ],
        tbody: ['align', 'char', 'charoff', 'valign'],
        td: [
          'abbr',
          'align',
          'axis',
          'bgcolor',
          'char',
          'charoff',
          'colspan',
          'headers',
          'height',
          'nowrap',
          'rowspan',
          'scope',
          'valign',
          'width'
        ],
        textarea: [
          'accesskey',
          'autocomplete',
          'cols',
          'disabled',
          'inputmode',
          ...name,
          'placeholder',
          'readonly',
          'required',
          'rows',
          'tabindex',
          'wrap'
        ],
        tfoot: ['align', 'char', 'charoff', 'valign'],
        th: [
          'abbr',
          'align',
          'axis',
          'bgcolor',
          'char',
          'charoff',
          'colspan',
          'headers',
          'height',
          'nowrap',
          'rowspan',
          'scope',
          'valign',
          'width'
        ],
        thead: ['align', 'char', 'charoff', 'valign'],
        tr: ['align', 'bgcolor', 'char', 'charoff', 'valign'],
        track: ['default', 'kind', 'label', 'srclang'],
        ul: ['compact', 'type'],
        video: [
          'autoplay',
          'controls',
          'height',
          'loop',
          'mediagroup',
          'muted',
          'poster',
          'preload',
          'src',
          'width'
        ]
      },
      classNames: CLASS_NAMES,
      deprecatedClassNames: DEPRECATED_RESERVED_CLASS_NAMES,
      cssProperties: CSS_PROPERTIES,
      allowedSchemes,
      extraSchemesByElement: {
        // Allow 'attachment:' img src (used for markdown cell attachments).
        img: ['attachment']
      },
      // 'src' is not checked, so that it can hold embedded (image) data, which
      // is no longer deemed to be a threat.
      // See https://github.com/jupyterlab/jupyterlab/issues/5183
      urlAttributes: ['href', 'cite'],
      transforms: {
        anchorRel: 'nofollow',
        disableInputs: true,
        renameIdToDataJupyterId: !settings.allowNamedProperties
      }
    };
  }
}

/**
 * The allowed elements, extracted from Google Caja.
 */
const ELEMENTS: readonly string[] = [
  'a',
  'abbr',
  'acronym',
  'address',
  'area',
  'article',
  'aside',
  'audio',
  'b',
  'bdi',
  'bdo',
  'big',
  'blockquote',
  'br',
  'button',
  'canvas',
  'caption',
  'center',
  'cite',
  'code',
  'col',
  'colgroup',
  'colspan',
  'command',
  'data',
  'datalist',
  'dd',
  'del',
  'details',
  'dfn',
  'dir',
  'div',
  'dl',
  'dt',
  'em',
  'fieldset',
  'figcaption',
  'figure',
  'font',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'i',
  // 'iframe' is allowed by Google Caja, but disallowed by default by sanitize-html
  // , 'iframe'
  'img',
  'input',
  'ins',
  'kbd',
  'label',
  'legend',
  'li',
  'map',
  'mark',
  'menu',
  'meter',
  'nav',
  'nobr',
  'ol',
  'optgroup',
  'option',
  'output',
  'p',
  'pre',
  'progress',
  'q',
  'rowspan',
  's',
  'samp',
  'section',
  'select',
  'small',
  'source',
  'span',
  'strike',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'textarea',
  'tfoot',
  'th',
  'thead',
  'time',
  'tr',
  'track',
  'tt',
  'u',
  'ul',
  'var',
  'video',
  'wbr'
];

/**
 * The attributes allowed on every element.
 */
const GLOBAL_ATTRIBUTES: readonly string[] = [
  'class',
  'data-jupyter-id',
  'dir',
  'draggable',
  'hidden',
  'id',
  'inert',
  'itemprop',
  'itemref',
  'itemscope',
  'lang',
  'spellcheck',
  'style',
  'title',
  'translate'
];

/**
 * Matches class names outside the prefixes of JupyterLab, Lumino, CodeMirror,
 * react-toastify and xterm.js, whose styles include ones that `cssProperties`
 * rejects, such as `position: fixed`. Case is ignored for quirks mode pages.
 */
const UNRESERVED_CLASS_NAME = /^(?!jp-|lm-|cm-|toastify|xterm)/i;

/**
 * Reserved class names that sanitized HTML may keep: JupyterLab adds them to
 * Markdown before it is sanitized, users add them to hide a heading from the
 * table of contents, or notebooks copy them with output HTML of JupyterLab.
 * Their styles do not move content out of its cell.
 */
const ALLOWED_RESERVED_CLASS_NAMES: readonly string[] = [
  'jp-mod-mermaidTheme-dark',
  'jp-mod-mermaidTheme-default',
  'jp-mod-warning',
  'jp-OutputArea-output',
  'jp-RenderedHTMLCommon',
  'jp-RenderedMermaid',
  'jp-RenderedMermaid-Details',
  'jp-RenderedMermaid-Summary',
  'jp-RenderedText',
  'jp-sr-only',
  'jp-toc-ignore'
];

/**
 * Reserved class names that extensions write into Markdown before it is
 * sanitized: `@jupyter/chat` for mentions, and Jupyter AI personas for errors.
 * They are kept with a warning, because this exception is deprecated. Their
 * styles do not move content out of its cell.
 */
const DEPRECATED_RESERVED_CLASS_NAMES: readonly string[] = [
  'jp-chat-mention',
  'jp-jai-error-details',
  'jp-jai-error-traceback'
];

/**
 * The class names allowed on every element.
 */
const CLASS_NAMES: readonly (string | RegExp)[] = [
  ...ALLOWED_RESERVED_CLASS_NAMES,
  ...DEPRECATED_RESERVED_CLASS_NAMES,
  UNRESERVED_CLASS_NAME
];

/**
 * The allowed CSS properties. To simplify the data, all of them are allowed on
 * all elements that allow the `style` attribute.
 */
const CSS_PROPERTIES: Readonly<Record<string, readonly RegExp[]>> = {
  'backface-visibility': [CssProp.BACKFACE_VISIBILITY],
  background: [CssProp.BACKGROUND],
  'background-attachment': [CssProp.BACKGROUND_ATTACHMENT],
  'background-clip': [CssProp.BACKGROUND_CLIP],
  'background-color': [CssProp.BACKGROUND_COLOR],
  'background-image': [CssProp.BACKGROUND_IMAGE],
  'background-origin': [CssProp.BACKGROUND_ORIGIN],
  'background-position': [CssProp.BACKGROUND_POSITION],
  'background-repeat': [CssProp.BACKGROUND_REPEAT],
  'background-size': [CssProp.BACKGROUND_SIZE],
  border: [CssProp.BORDER],
  'border-bottom': [CssProp.BORDER_BOTTOM],
  'border-bottom-color': [CssProp.BORDER_BOTTOM_COLOR],
  'border-bottom-left-radius': [CssProp.BORDER_BOTTOM_LEFT_RADIUS],
  'border-bottom-right-radius': [CssProp.BORDER_BOTTOM_RIGHT_RADIUS],
  'border-bottom-style': [CssProp.BORDER_BOTTOM_STYLE],
  'border-bottom-width': [CssProp.BORDER_BOTTOM_WIDTH],
  'border-collapse': [CssProp.BORDER_COLLAPSE],
  'border-color': [CssProp.BORDER_COLOR],
  'border-left': [CssProp.BORDER_LEFT],
  'border-left-color': [CssProp.BORDER_LEFT_COLOR],
  'border-left-style': [CssProp.BORDER_LEFT_STYLE],
  'border-left-width': [CssProp.BORDER_LEFT_WIDTH],
  'border-radius': [CssProp.BORDER_RADIUS],
  'border-right': [CssProp.BORDER_RIGHT],
  'border-right-color': [CssProp.BORDER_RIGHT_COLOR],
  'border-right-style': [CssProp.BORDER_RIGHT_STYLE],
  'border-right-width': [CssProp.BORDER_RIGHT_WIDTH],
  'border-spacing': [CssProp.BORDER_SPACING],
  'border-style': [CssProp.BORDER_STYLE],
  'border-top': [CssProp.BORDER_TOP],
  'border-top-color': [CssProp.BORDER_TOP_COLOR],
  'border-top-left-radius': [CssProp.BORDER_TOP_LEFT_RADIUS],
  'border-top-right-radius': [CssProp.BORDER_TOP_RIGHT_RADIUS],
  'border-top-style': [CssProp.BORDER_TOP_STYLE],
  'border-top-width': [CssProp.BORDER_TOP_WIDTH],
  'border-width': [CssProp.BORDER_WIDTH],
  bottom: [CssProp.BOTTOM],
  box: [CssProp.BOX],
  'box-shadow': [CssProp.BOX_SHADOW],
  'box-sizing': [CssProp.BOX_SIZING],
  'caption-side': [CssProp.CAPTION_SIDE],
  clear: [CssProp.CLEAR],
  clip: [CssProp.CLIP],
  color: [CssProp.COLOR],
  cursor: [CssProp.CURSOR],
  direction: [CssProp.DIRECTION],
  display: [CssProp.DISPLAY],
  'display-inside': [CssProp.DISPLAY_INSIDE],
  'display-outside': [CssProp.DISPLAY_OUTSIDE],
  elevation: [CssProp.ELEVATION],
  'empty-cells': [CssProp.EMPTY_CELLS],
  float: [CssProp.FLOAT],
  font: [CssProp.FONT],
  'font-family': [CssProp.FONT_FAMILY],
  'font-size': [CssProp.FONT_SIZE],
  'font-stretch': [CssProp.FONT_STRETCH],
  'font-style': [CssProp.FONT_STYLE],
  'font-variant': [CssProp.FONT_VARIANT],
  'font-weight': [CssProp.FONT_WEIGHT],
  height: [CssProp.HEIGHT],
  left: [CssProp.LEFT],
  'letter-spacing': [CssProp.LETTER_SPACING],
  'line-height': [CssProp.LINE_HEIGHT],
  'list-style': [CssProp.LIST_STYLE],
  'list-style-image': [CssProp.LIST_STYLE_IMAGE],
  'list-style-position': [CssProp.LIST_STYLE_POSITION],
  'list-style-type': [CssProp.LIST_STYLE_TYPE],
  margin: [CssProp.MARGIN],
  'margin-bottom': [CssProp.MARGIN_BOTTOM],
  'margin-left': [CssProp.MARGIN_LEFT],
  'margin-right': [CssProp.MARGIN_RIGHT],
  'margin-top': [CssProp.MARGIN_TOP],
  'max-height': [CssProp.MAX_HEIGHT],
  'max-width': [CssProp.MAX_WIDTH],
  'min-height': [CssProp.MIN_HEIGHT],
  'min-width': [CssProp.MIN_WIDTH],
  opacity: [CssProp.OPACITY],
  outline: [CssProp.OUTLINE],
  'outline-color': [CssProp.OUTLINE_COLOR],
  'outline-style': [CssProp.OUTLINE_STYLE],
  'outline-width': [CssProp.OUTLINE_WIDTH],
  overflow: [CssProp.OVERFLOW],
  'overflow-wrap': [CssProp.OVERFLOW_WRAP],
  'overflow-x': [CssProp.OVERFLOW_X],
  'overflow-y': [CssProp.OVERFLOW_Y],
  padding: [CssProp.PADDING],
  'padding-bottom': [CssProp.PADDING_BOTTOM],
  'padding-left': [CssProp.PADDING_LEFT],
  'padding-right': [CssProp.PADDING_RIGHT],
  'padding-top': [CssProp.PADDING_TOP],
  'page-break-after': [CssProp.PAGE_BREAK_AFTER],
  'page-break-before': [CssProp.PAGE_BREAK_BEFORE],
  'page-break-inside': [CssProp.PAGE_BREAK_INSIDE],
  'pause-after': [CssProp.PAUSE_AFTER],
  perspective: [CssProp.PERSPECTIVE],
  pitch: [CssProp.PITCH],
  'pitch-range': [CssProp.PITCH_RANGE],
  position: [CssProp.POSITION],
  quotes: [CssProp.QUOTES],
  resize: [CssProp.RESIZE],
  richness: [CssProp.RICHNESS],
  right: [CssProp.RIGHT],
  speak: [CssProp.SPEAK],
  'speak-header': [CssProp.SPEAK_HEADER],
  'speak-numeral': [CssProp.SPEAK_NUMERAL],
  'speak-punctuation': [CssProp.SPEAK_PUNCTUATION],
  'speech-rate': [CssProp.SPEECH_RATE],
  stress: [CssProp.STRESS],
  'table-layout': [CssProp.TABLE_LAYOUT],
  'text-align': [CssProp.TEXT_ALIGN],
  'text-decoration': [CssProp.TEXT_DECORATION],
  'text-indent': [CssProp.TEXT_INDENT],
  'text-overflow': [CssProp.TEXT_OVERFLOW],
  'text-shadow': [CssProp.TEXT_SHADOW],
  'text-transform': [CssProp.TEXT_TRANSFORM],
  'text-wrap': [CssProp.TEXT_WRAP],
  top: [CssProp.TOP],
  'unicode-bidi': [CssProp.UNICODE_BIDI],
  'vertical-align': [CssProp.VERTICAL_ALIGN],
  visibility: [CssProp.VISIBILITY],
  volume: [CssProp.VOLUME],
  'white-space': [CssProp.WHITE_SPACE],
  width: [CssProp.WIDTH],
  'word-break': [CssProp.WORD_BREAK],
  'word-spacing': [CssProp.WORD_SPACING],
  'word-wrap': [CssProp.WORD_WRAP],
  'z-index': [CssProp.Z_INDEX],
  zoom: [CssProp.ZOOM],
  // Flexbox and Grid properties
  'align-content': [CssProp.ALIGN_CONTENT],
  'align-items': [CssProp.ALIGN_ITEMS],
  'align-self': [CssProp.ALIGN_SELF],
  flex: [CssProp.FLEX],
  'flex-basis': [CssProp.FLEX_BASIS],
  'flex-direction': [CssProp.FLEX_DIRECTION],
  'flex-grow': [CssProp.FLEX_GROW],
  'flex-shrink': [CssProp.FLEX_SHRINK],
  'flex-wrap': [CssProp.FLEX_WRAP],
  grid: [CssProp.GRID],
  'grid-area': [CssProp.GRID_AREA],
  'grid-auto-columns': [CssProp.GRID_AUTO_COLUMNS],
  'grid-auto-flow': [CssProp.GRID_AUTO_FLOW],
  'grid-auto-rows': [CssProp.GRID_AUTO_ROWS],
  'grid-column': [CssProp.GRID_COLUMN],
  'grid-column-end': [CssProp.GRID_COLUMN_END],
  'grid-column-gap': [CssProp.GRID_COLUMN_GAP],
  'grid-column-start': [CssProp.GRID_COLUMN_START],
  'grid-gap': [CssProp.GRID_GAP],
  'grid-row': [CssProp.GRID_ROW],
  'grid-row-end': [CssProp.GRID_ROW_END],
  'grid-row-gap': [CssProp.GRID_ROW_GAP],
  'grid-row-start': [CssProp.GRID_ROW_START],
  'grid-template': [CssProp.GRID_TEMPLATE],
  'grid-template-areas': [CssProp.GRID_TEMPLATE_AREAS],
  'grid-template-columns': [CssProp.GRID_TEMPLATE_COLUMNS],
  'grid-template-rows': [CssProp.GRID_TEMPLATE_ROWS],
  gap: [CssProp.GAP],
  'row-gap': [CssProp.ROW_GAP],
  'column-gap': [CssProp.COLUMN_GAP],
  'justify-content': [CssProp.JUSTIFY_CONTENT],
  'justify-items': [CssProp.JUSTIFY_ITEMS],
  'justify-self': [CssProp.JUSTIFY_SELF],
  order: [CssProp.ORDER],
  'place-content': [CssProp.PLACE_CONTENT],
  'place-items': [CssProp.PLACE_ITEMS],
  'place-self': [CssProp.PLACE_SELF]
};
