// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Sanitizer } from '@jupyterlab/apputils';
import type { IMarkdownParser } from '@jupyterlab/rendermime';
import { removeMath, renderMarkdown } from '@jupyterlab/rendermime';
import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import type { TableOfContents } from '../tokens';

/**
 * Markdown heading
 */
export interface IMarkdownHeading extends TableOfContents.IHeading {
  /**
   * Heading line
   */
  line: number;

  /**
   * Raw string containing the heading
   */
  raw: string;
}

/**
 * Build the heading html id.
 *
 * @param raw Raw markdown heading
 * @param level Heading level
 * @param sanitizer HTML sanitizer
 */
export async function getHeadingId(
  markdownParser: IMarkdownParser,
  raw: string,
  level: number,
  sanitizer?: IRenderMime.ISanitizer
): Promise<string | null> {
  try {
    const host = document.createElement('div');

    await renderMarkdown({
      markdownParser,
      host,
      source: raw,
      trusted: false,
      sanitizer: sanitizer ?? new Sanitizer(),
      shouldTypeset: false,
      resolver: null,
      linkHandler: null,
      latexTypesetter: null
    });

    const header = host.querySelector(`h${level}`);
    if (!header) {
      return null;
    }
    return sanitizer?.allowNamedProperties
      ? header.id
      : header.getAttribute('data-jupyter-id');
  } catch (reason) {
    console.error('Failed to parse a heading.', reason);
  }

  return null;
}

/**
 * Parses the provided string and returns a list of headings.
 *
 * @param text - Markdown text
 * @param parser - A Markdown parser instance used to render the content to HTML.
 * @param mathParseOptions - How math is found in the text, as for the
 *   typesetter that renders it; the default delimiters when omitted.
 * @returns List of headings
 *
 * @remarks
 * Renders Markdown to HTML and extracts `<h1>`–`<h6>` elements.
 * Returns an empty list if the parser is `null`.
 */
export async function parseHeadings(
  markdownText: string,
  parser: IMarkdownParser | null,
  mathParseOptions?: IRenderMime.ILatexTypesetter.IMathParseOptions
): Promise<IMarkdownHeading[]> {
  if (!parser || !parser.getHeadingTokens) {
    console.warn(
      'Unable to parse headings; Markdown parser is missing or does not implement getHeadingTokens().'
    );
    return [];
  }

  // Get the heading tokens from the parser, including the source line metadata
  const headingTokens = await parser.getHeadingTokens(
    markdownText,
    mathParseOptions
  );

  // Convert each heading token into HTML and extract the heading elements,
  // as this provides a clean and reliable way to retrieve the headings.
  const parseHeadings = await Promise.all(
    headingTokens.map(async token => {
      // Hide math from the parser, as `renderMarkdown` does. The
      // placeholders stay in the HTML so that the math segments can
      // be told apart from literal text, such as code spans and
      // escaped dollars, which the heading text alone cannot do.
      const { text, math } = removeMath(token.raw, mathParseOptions);
      const renderedHtml = await parser.render(text);
      const dom = new DOMParser().parseFromString(renderedHtml, 'text/html');
      const htmlHeadings = Array.from(
        dom.querySelectorAll('h1, h2, h3, h4, h5, h6')
      );

      return htmlHeadings.map(e => {
        const segments = headingSegments(e, math);
        const heading: IMarkdownHeading = {
          text: segments.map(segment => segment.text).join(''),
          line: token.line,
          level: parseInt(e.tagName[1], 10),
          raw: token.raw.replace(/\n+$/, ''),
          skip: skipHeading.test(token.raw)
        };
        if (
          segments.some(segment => segment.math) ||
          /[$]|\\[([]|\\begin\{/.test(heading.text)
        ) {
          heading.segments = segments;
          if (mathParseOptions) {
            heading.mathParseOptions = mathParseOptions;
          }
        }
        return heading;
      });
    })
  );

  return parseHeadings.reduce(
    (acc, curr) => acc.concat(curr),
    [] as IMarkdownHeading[]
  );
}

/**
 * @deprecated in favour of async parseHeadings()
 *
 * Parses the provided string and returns a list of headings.
 *
 * @param text - Input text
 * @returns List of headings
 *
 */
export function getHeadings(text: string): IMarkdownHeading[] {
  // Split the text into lines:
  const lines = text.split('\n');

  // Iterate over the lines to get the header level and text for each line:
  const headings = new Array<IMarkdownHeading>();
  let isCodeBlock;
  let openingFence = 0;
  let fenceType;
  let lineIdx = 0;

  // Don't check for Markdown headings if in a YAML frontmatter block.
  // We can only start a frontmatter block on the first line of the file.
  // At other positions in a markdown file, '---' represents a horizontal rule.
  if (lines[lineIdx] === '---') {
    // Search for another '---' and treat that as the end of the frontmatter.
    // If we don't find one, treat the file as containing no frontmatter.
    for (
      let frontmatterEndLineIdx = lineIdx + 1;
      frontmatterEndLineIdx < lines.length;
      frontmatterEndLineIdx++
    ) {
      if (lines[frontmatterEndLineIdx] === '---') {
        lineIdx = frontmatterEndLineIdx + 1;
        break;
      }
    }
  }

  for (; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];

    if (line === '') {
      // Bail early
      continue;
    }

    // Don't check for Markdown headings if in a code block
    if (line.startsWith('```') || line.startsWith('~~~')) {
      const closingFence = extractLeadingFences(line);
      if (closingFence === 0) continue;
      if (openingFence === 0) {
        fenceType = line.charAt(0);
        isCodeBlock = !isCodeBlock;
        openingFence = closingFence;
        continue;
      } else if (fenceType === line.charAt(0) && closingFence >= openingFence) {
        isCodeBlock = !isCodeBlock;
        openingFence = 0;
        fenceType = '';
      }
    }
    if (isCodeBlock) {
      continue;
    }

    const heading = parseHeading(line, lines[lineIdx + 1]); // append the next line to capture alternative style Markdown headings

    if (heading) {
      headings.push({
        ...heading,
        line: lineIdx
      });
    }
  }
  return headings;
}

// Returns the length of ``` or ~~~ fences.
function extractLeadingFences(line: string) {
  let match;
  if (line.startsWith('`')) match = line.match(/^`{3,}/);
  else match = line.match(/^~{3,}/);
  return match ? match[0].length : 0;
}

const MARKDOWN_MIME_TYPE = [
  'text/x-ipythongfm',
  'text/x-markdown',
  'text/x-gfm',
  'text/markdown'
];

/**
 * Returns whether a MIME type corresponds to a Markdown flavor.
 *
 * @param mime - MIME type string
 * @returns boolean indicating whether a provided MIME type corresponds to a Markdown flavor
 *
 * @example
 * const bool = isMarkdown('text/markdown');
 * // returns true
 *
 * @example
 * const bool = isMarkdown('text/plain');
 * // returns false
 */
export function isMarkdown(mime: string): boolean {
  return MARKDOWN_MIME_TYPE.includes(mime);
}

/**
 * Interface describing a parsed heading result.
 * @private
 */
interface IHeader {
  /**
   * Heading text.
   */
  text: string;

  /**
   * Heading level.
   */
  level: number;

  /**
   * Raw string containing the heading
   */
  raw: string;

  /**
   * Whether the heading is marked to skip or not
   */
  skip: boolean;
}

/**
 * Parses a heading, if one exists, from a provided string.
 *
 * ## Notes
 *
 * -   Heading examples:
 *
 *     -   Markdown heading:
 *
 *         ```
 *         # Foo
 *         ```
 *
 *     -   Markdown heading (alternative style):
 *
 *         ```
 *         Foo
 *         ===
 *         ```
 *
 *         ```
 *         Foo
 *         ---
 *         ```
 *
 *     -   HTML heading:
 *
 *         ```
 *         <h3>Foo</h3>
 *         ```
 *
 * @private
 * @param line - Line to parse
 * @param nextLine - The line after the one to parse
 * @returns heading info
 *
 * @example
 * const out = parseHeading('### Foo\n');
 * // returns {'text': 'Foo', 'level': 3}
 *
 * @example
 * const out = parseHeading('Foo\n===\n');
 * // returns {'text': 'Foo', 'level': 1}
 *
 * @example
 * const out = parseHeading('<h4>Foo</h4>\n');
 * // returns {'text': 'Foo', 'level': 4}
 *
 * @example
 * const out = parseHeading('Foo');
 * // returns null
 */
function parseHeading(line: string, nextLine?: string): IHeader | null {
  // Case: Markdown heading
  let match = line.match(/^(#{1,6}) (.*)/);
  if (match) {
    return {
      text: cleanTitle(match[2]),
      level: match[1].length,
      raw: line,
      skip: skipHeading.test(match[0])
    };
  }
  // Case: Markdown heading (alternative style)
  if (nextLine) {
    match = nextLine.match(/^ {0,3}([=]{2,}|-{2,})\s*$/);
    if (match) {
      return {
        text: cleanTitle(line),
        level: match[1][0] === '=' ? 1 : 2,
        raw: [line, nextLine].join('\n'),
        skip: skipHeading.test(line)
      };
    }
  }
  // Case: HTML heading (WARNING: this is not particularly robust, as HTML headings can span multiple lines)
  match = line.match(/<h([1-6]).*>(.*)<\/h\1>/i); // eslint-disable-line regexp/no-super-linear-backtracking
  if (match) {
    return {
      text: match[2],
      level: parseInt(match[1], 10),
      skip: skipHeading.test(match[0]),
      raw: line
    };
  }

  return null;
}

function cleanTitle(heading: string): string {
  // take special care to parse Markdown links into raw text
  return heading.replace(/\[(.+)\]\(.+\)/g, '$1');
}

/**
 * Split a rendered heading into literal and math segments.
 *
 * The math hidden by `removeMath` is still present as `@@n@@`
 * placeholders in the heading element; every other text node is
 * literal. A placeholder inside a code span or `pre` element is
 * literal too, as is a stored `@@n@@` that was literal text in
 * the source, since neither is typeset in the rendered heading.
 */
function headingSegments(
  element: Element,
  math: string[]
): TableOfContents.IHeadingSegment[] {
  const segments: TableOfContents.IHeadingSegment[] = [];
  const push = (text: string, isMath = false): void => {
    if (!text) {
      return;
    }
    const last = segments[segments.length - 1];
    if (last && !!last.math === isMath) {
      last.text += text;
    } else {
      segments.push(isMath ? { text, math: true } : { text });
    }
  };
  const visit = (node: Node, literal: boolean): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      const placeholder = /@@(\d+)@@/g;
      let index = 0;
      let match: RegExpExecArray | null;
      while ((match = placeholder.exec(text)) !== null) {
        const source: string | undefined = math[Number(match[1])];
        if (source === undefined) {
          // Text such as `@@1` right before a placeholder forms a
          // `@@n@@` that has no math: look for the placeholder from
          // the next character.
          placeholder.lastIndex = match.index + 1;
          continue;
        }
        push(text.slice(index, match.index));
        // `removeMath` stores literal `@@n@@` text in the same
        // array as math; only the latter is typeset, and neither
        // is typeset inside code or `pre` elements.
        push(mathText(source), !literal && !/^@@\d+@@$/.test(source));
        index = placeholder.lastIndex;
      }
      push(text.slice(index));
    } else {
      const childLiteral =
        literal || node.nodeName === 'CODE' || node.nodeName === 'PRE';
      node.childNodes.forEach(child => visit(child, childLiteral));
    }
  };
  visit(element, false);

  // Trim the heading text, as `textContent.trim()` did.
  const trimmed = segments.filter(segment => segment.text.length > 0);
  if (trimmed.length > 0) {
    trimmed[0].text = trimmed[0].text.replace(/^\s+/, '');
    trimmed[trimmed.length - 1].text = trimmed[
      trimmed.length - 1
    ].text.replace(/\s+$/, '');
  }
  return trimmed.filter(segment => segment.text.length > 0);
}

/**
 * The heading text of a math segment hidden by `removeMath`.
 *
 * Undoes the escaping `removeMath` applies, as `replaceMath` does
 * when it puts the math back into rendered Markdown.
 */
function mathText(source: string): string {
  let text = source;
  if (text.startsWith('\\\\(') && text.endsWith('\\\\)')) {
    text = '\\(' + text.slice(3, -3) + '\\)';
  } else if (text.startsWith('\\\\[') && text.endsWith('\\\\]')) {
    text = '\\[' + text.slice(3, -3) + '\\]';
  }
  return text.replace(/&(lt|gt|amp);/g, (match, name: string) =>
    name === 'lt' ? '<' : name === 'gt' ? '>' : '&'
  );
}

/**
 * Ignore title with html tag with a class name equal to `jp-toc-ignore` or `tocSkip`
 */
const skipHeading =
  /<\w+\s(?:.*?\s)?class="(?:.*?\s)?(?:jp-toc-ignore|tocSkip)(?:\s.*?)?"(?:\s.*?)?>/;
