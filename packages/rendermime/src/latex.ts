/* -----------------------------------------------------------------------------
| Copyright (c) Jupyter Development Team.
| Distributed under the terms of the Modified BSD License.
|----------------------------------------------------------------------------*/
// Some magic for deferring mathematical expressions to MathJax
// by hiding them from the Markdown parser.
// Some of the code here is adapted with permission from Davide Cervone
// under the terms of the Apache2 license governing the MathJax project.
// Other minor modifications are also due to StackExchange and are used with
// permission.

import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';

const inline = '$'; // the inline math delimiter

// MATHSPLIT contains the pattern for math delimiters and special symbols
// needed for searching for math in the text input.
const MATHSPLIT =
  /(\$\$?|\\(?:begin|end)\{[a-z]*\*?\}|\\[{}$]|[{}]|(?:\n\s*)+|@@\d+@@|\\\\[()[\]])/i;

// Mask `$`, `~`, and `\` inside code, leaving `\{` and `\}` atomic for MATHSPLIT.
const ESCAPE_CODE_CHARS = /[$~]|\\(?![{}])/g;
const ESCAPE_TILDE = /~/g;

/**
 *  Break up the text into its component parts and search
 *    through them for math delimiters, braces, linebreaks, etc.
 *  Math delimiters must match and braces must balance.
 *  Don't allow math to pass through a double linebreak
 *    (which will be a paragraph).
 */
export function removeMath(
  text: string,
  options?: IRenderMime.ILatexTypesetter.IMathParseOptions
): { text: string; math: string[] } {
  // When `false`, a single `$` is left literal (e.g. currency) while `$$`
  // display math and `\(...\)` / `\[...\]` delimiters keep working.
  const dollarInlineMath = options?.dollarInlineMath ?? true;
  const math: string[] = []; // stores math strings for later
  let start: number | null = null;
  let end: string | null = null;
  let last: number | null = null;
  let braces: number = 0;
  let deTilde: (text: string) => string;

  text = text.replace(/\r\n?/g, '\n');

  // Except for extreme edge cases, this should catch precisely those pieces of the markdown
  // source that will later be turned into code spans. While MathJax will not TeXify code spans,
  // we still have to consider them at this point; the following issue has happened several times:
  //
  //     `$foo` and `$bar` are variables.  -->  <code>$foo ` and `$bar</code> are variables.
  const hasCodeSpans = text.includes('`') || text.includes('~~~');
  if (hasCodeSpans) {
    text = escapeCodeBlocks(text);
    deTilde = (text: string) => {
      return text.replace(
        /~([BDT])/g,
        (_wholematch: string, character: string) => {
          if (character === 'T') {
            return '~';
          }
          if (character === 'B') {
            return '\\';
          }
          return inline;
        }
      );
    };
  } else {
    deTilde = (text: string) => {
      return text;
    };
  }

  let blocks = text.split(MATHSPLIT);

  for (let i = 1, m = blocks.length; i < m; i += 2) {
    const block = blocks[i];
    if (block.charAt(0) === '@') {
      //
      //  Things that look like our math markers will get
      //  stored and then retrieved along with the math.
      //
      blocks[i] = '@@' + math.length + '@@';
      math.push(block);
    } else if (start !== null) {
      //
      //  If we are in math, look for the end delimiter,
      //    but don't go past double line breaks, and
      //    and balance braces within the math.
      //
      if (block === end) {
        if (braces) {
          last = i;
        } else {
          blocks = processMath(start, i, deTilde, math, blocks);
          start = null;
          end = null;
          last = null;
        }
      } else if (block.match(/\n.*\n/)) {
        if (last !== null) {
          i = last;
          blocks = processMath(start, i, deTilde, math, blocks);
        }
        start = null;
        end = null;
        last = null;
        braces = 0;
      } else if (block === '{') {
        braces++;
      } else if (block === '}' && braces) {
        braces--;
      }
    } else {
      //
      //  Look for math start delimiters and when
      //    found, set up the end delimiter.
      //
      if ((block === inline && dollarInlineMath) || block === '$$') {
        start = i;
        end = block;
        braces = 0;
      } else if (block === '\\\\(' || block === '\\\\[') {
        start = i;
        end = block.slice(-1) === '(' ? '\\\\)' : '\\\\]';
        braces = 0;
      } else if (block.substr(1, 5) === 'begin') {
        start = i;
        end = '\\end' + block.substr(6);
        braces = 0;
      }
    }
  }
  if (start !== null && last !== null) {
    blocks = processMath(start, last, deTilde, math, blocks);
    start = null;
    end = null;
    last = null;
  }
  return { text: deTilde(blocks.join('')), math };
}

/**
 * Put back the math strings that were saved,
 * and clear the math array (no need to keep it around).
 */
export function replaceMath(text: string, math: string[]): string {
  /**
   * Replace a math placeholder with its corresponding group.
   * The math delimiters "\\(", "\\[", "\\)" and "\\]" are replaced
   * removing one backslash in order to be interpreted correctly by MathJax.
   */
  const process = (match: string, n: number): string => {
    let group = math[n];
    if (
      group.substr(0, 3) === '\\\\(' &&
      group.substr(group.length - 3) === '\\\\)'
    ) {
      group = '\\(' + group.substring(3, group.length - 3) + '\\)';
    } else if (
      group.substr(0, 3) === '\\\\[' &&
      group.substr(group.length - 3) === '\\\\]'
    ) {
      group = '\\[' + group.substring(3, group.length - 3) + '\\]';
    }
    return group;
  };
  // Replace all the math group placeholders in the text
  // with the saved strings.
  return text.replace(/@@(\d+)@@/g, process);
}

/**
 * Process math blocks.
 *
 * The math is in blocks i through j, so
 *   collect it into one block and clear the others.
 *  Replace &, <, and > by named entities.
 *  For IE, put <br> at the ends of comments since IE removes \n.
 *  Clear the current math positions and store the index of the
 *   math, then push the math string onto the storage array.
 *  The preProcess function is called on all blocks if it has been passed in
 */
function processMath(
  i: number,
  j: number,
  preProcess: (input: string) => string,
  math: string[],
  blocks: string[]
): string[] {
  let block = blocks
    .slice(i, j + 1)
    .join('')
    .replace(/&/g, '&amp;') // use HTML entity for &
    .replace(/</g, '&lt;') // use HTML entity for <
    .replace(/>/g, '&gt;'); // use HTML entity for >
  if (navigator && navigator.appName === 'Microsoft Internet Explorer') {
    block = block.replace(/(%[^\n]*)\n/g, '$1<br/>\n');
  }
  while (j > i) {
    blocks[j] = '';
    j--;
  }
  blocks[i] = '@@' + math.length + '@@'; // replace the current block text with a unique tag to find later
  if (preProcess) {
    block = preProcess(block);
  }
  math.push(block);
  return blocks;
}

type ContainerFrame =
  | { kind: 'blockquote' }
  | { kind: 'indent'; width: number };

interface IOpeningFence {
  char: string;
  length: number;
  lineEnd: number;
  containers: ContainerFrame[];
}

/**
 * Scan spaces and tabs from `pos` up to `eol` using 4-column tab stops.
 */
function scanWhitespace(
  text: string,
  pos: number,
  eol: number,
  startCol: number,
  carrySpaces: number
): { pos: number; col: number; cols: number } {
  let i = pos;
  let col = startCol + carrySpaces;
  while (i < eol) {
    const ch = text[i];
    if (ch === ' ') {
      col++;
      i++;
    } else if (ch === '\t') {
      col += 4 - (col % 4);
      i++;
    } else {
      break;
    }
  }
  return { pos: i, col, cols: col - startCol };
}

/**
 * Consume at least `targetCols` columns of leading whitespace, returning the
 * remaining index, column, and any virtual carry spaces from a split tab.
 */
function consumeIndent(
  text: string,
  pos: number,
  eol: number,
  startCol: number,
  carrySpaces: number,
  targetCols: number
): { pos: number; col: number; carrySpaces: number } | null {
  let i = pos;
  let col = startCol + carrySpaces;
  const endCol = startCol + targetCols;
  while (i < eol && col < endCol) {
    const ch = text[i];
    if (ch === ' ') {
      col++;
      i++;
    } else if (ch === '\t') {
      col += 4 - (col % 4);
      i++;
    } else {
      break;
    }
  }
  if (col < endCol) {
    return null;
  }
  return { pos: i, col: endCol, carrySpaces: col - endCol };
}

/**
 * Advance past one optional space or split tab following a container marker.
 */
function consumeOneSpace(
  text: string,
  pos: number,
  eol: number,
  col: number
): { pos: number; col: number; carrySpaces: number } {
  if (pos < eol && text[pos] === ' ') {
    return { pos: pos + 1, col: col + 1, carrySpaces: 0 };
  }
  if (pos < eol && text[pos] === '\t') {
    const tabCols = 4 - (col % 4);
    return { pos: pos + 1, col: col + 1, carrySpaces: tabCols - 1 };
  }
  return { pos, col, carrySpaces: 0 };
}

/**
 * Match a CommonMark fenced code block opening fence at the start of a line,
 * including fences nested inside blockquotes and list items.
 */
function matchOpeningFence(
  text: string,
  lineStart: number
): IOpeningFence | null {
  const len = text.length;
  const nl = text.indexOf('\n', lineStart);
  const eol = nl === -1 ? len : nl;
  const containers: ContainerFrame[] = [];

  let i = lineStart;
  let col = 0;
  let carrySpaces = 0;

  while (i < eol) {
    const ws = scanWhitespace(text, i, eol, col, carrySpaces);
    if (ws.pos >= eol) {
      return null;
    }

    if (ws.cols <= 3) {
      const ch = text[ws.pos];
      if (ch === '>') {
        containers.push({ kind: 'blockquote' });
        const after = consumeOneSpace(text, ws.pos + 1, eol, ws.col + 1);
        i = after.pos;
        col = after.col;
        carrySpaces = after.carrySpaces;
        continue;
      }

      // Check bullet (`-`, `+`, `*`) or ordered (`1.`, `1)`) list markers.
      let markerLen = 0;
      if (ch === '-' || ch === '+' || ch === '*') {
        markerLen = 1;
      } else if (ch >= '0' && ch <= '9') {
        let d = ws.pos + 1;
        while (d < eol && text[d] >= '0' && text[d] <= '9') {
          d++;
        }
        const digits = d - ws.pos;
        if (digits <= 9 && d < eol && (text[d] === '.' || text[d] === ')')) {
          markerLen = digits + 1;
        }
      }

      if (markerLen > 0) {
        const afterMarker = ws.pos + markerLen;
        const markerEndCol = ws.col + markerLen;
        const afterWs = scanWhitespace(text, afterMarker, eol, markerEndCol, 0);
        if (afterWs.cols >= 1) {
          if (afterWs.cols <= 4) {
            containers.push({
              kind: 'indent',
              width: ws.cols + markerLen + afterWs.cols
            });
            i = afterWs.pos;
            col = afterWs.col;
            carrySpaces = 0;
          } else {
            // 5+ columns after a list marker starts an indented block inside the item.
            containers.push({
              kind: 'indent',
              width: ws.cols + markerLen + 1
            });
            const after = consumeOneSpace(text, afterMarker, eol, markerEndCol);
            i = after.pos;
            col = after.col;
            carrySpaces = after.carrySpaces;
          }
          continue;
        }
      }
    }

    const fenceChar = text[ws.pos];
    if (fenceChar !== '`' && fenceChar !== '~') {
      return null;
    }
    let fenceEnd = ws.pos + 1;
    while (fenceEnd < eol && text[fenceEnd] === fenceChar) {
      fenceEnd++;
    }
    const fenceLen = fenceEnd - ws.pos;
    if (fenceLen < 3) {
      return null;
    }
    // Backtick fence info strings cannot contain backticks (CommonMark 4.5).
    if (fenceChar === '`' && text.slice(fenceEnd, eol).includes('`')) {
      return null;
    }
    if (ws.cols >= 4) {
      containers.push({ kind: 'indent', width: ws.cols });
    }
    return { char: fenceChar, length: fenceLen, lineEnd: eol, containers };
  }

  return null;
}

/**
 * Match enclosing container prefixes on a continuation line. Returns `null`
 * when a container terminates before this line.
 */
function matchContainers(
  text: string,
  lineStart: number,
  eol: number,
  containers: ContainerFrame[]
): { pos: number; col: number; carrySpaces: number; isBlank: boolean } | null {
  let i = lineStart;
  let col = 0;
  let carrySpaces = 0;

  for (let idx = 0; idx < containers.length; idx++) {
    const frame = containers[idx];
    if (frame.kind === 'blockquote') {
      const ws = scanWhitespace(text, i, eol, col, carrySpaces);
      if (ws.cols > 3 || ws.pos >= eol || text[ws.pos] !== '>') {
        return null;
      }
      const after = consumeOneSpace(text, ws.pos + 1, eol, ws.col + 1);
      i = after.pos;
      col = after.col;
      carrySpaces = after.carrySpaces;
    } else {
      const ws = scanWhitespace(text, i, eol, col, carrySpaces);
      if (ws.pos === eol) {
        // Blank lines stay inside list/indent containers unless an inner blockquote remains.
        for (let k = idx + 1; k < containers.length; k++) {
          if (containers[k].kind === 'blockquote') {
            return null;
          }
        }
        return { pos: eol, col: ws.col, carrySpaces: 0, isBlank: true };
      }
      const consumed = consumeIndent(
        text,
        i,
        eol,
        col,
        carrySpaces,
        frame.width
      );
      if (consumed === null) {
        return null;
      }
      i = consumed.pos;
      col = consumed.col;
      carrySpaces = consumed.carrySpaces;
    }
  }

  return { pos: i, col, carrySpaces, isBlank: false };
}

/**
 * Check whether `[lineStart, lineEnd)` is a valid CommonMark closing fence.
 */
function isClosingFence(
  text: string,
  lineStart: number,
  lineEnd: number,
  fenceChar: string,
  minLen: number,
  col: number,
  carrySpaces: number
): boolean {
  const ws = scanWhitespace(text, lineStart, lineEnd, col, carrySpaces);
  if (ws.cols > 3) {
    return false;
  }
  let i = ws.pos;
  let count = 0;
  while (i < lineEnd && text[i] === fenceChar) {
    i++;
    count++;
  }
  if (count < minLen) {
    return false;
  }
  while (i < lineEnd && (text[i] === ' ' || text[i] === '\t')) {
    i++;
  }
  return i === lineEnd;
}

/**
 * Escape `~` everywhere (to `~T`) and also escape `$` (`~D`) and non-brace `\`
 * (`~B`) inside fenced code blocks and single-line inline code spans so math
 * delimiters in code are ignored without colliding with literal tilde sequences.
 */
function escapeCodeBlocks(text: string): string {
  const len = text.length;
  let out = '';
  let plainStart = 0;
  let pos = 0;

  const escapePlain = (s: string) => s.replace(ESCAPE_TILDE, '~T');
  const escapeCode = (s: string) =>
    s.replace(ESCAPE_CODE_CHARS, ch =>
      ch === '~' ? '~T' : ch === '\\' ? '~B' : '~D'
    );

  while (pos < len) {
    if (pos === 0 || text[pos - 1] === '\n') {
      const opening = matchOpeningFence(text, pos);
      if (opening !== null) {
        let blockEnd = len;
        if (opening.lineEnd < len) {
          let scan = opening.lineEnd + 1;
          while (scan < len) {
            const nl = text.indexOf('\n', scan);
            const eol = nl === -1 ? len : nl;
            const matched = matchContainers(
              text,
              scan,
              eol,
              opening.containers
            );
            if (matched === null) {
              blockEnd = scan - 1;
              break;
            }
            if (
              !matched.isBlank &&
              isClosingFence(
                text,
                matched.pos,
                eol,
                opening.char,
                opening.length,
                matched.col,
                matched.carrySpaces
              )
            ) {
              blockEnd = eol;
              break;
            }
            if (nl === -1) {
              break;
            }
            scan = nl + 1;
          }
        }
        out += escapePlain(text.slice(plainStart, pos));
        out += escapeCode(text.slice(pos, blockEnd));
        pos = blockEnd;
        plainStart = pos;
        continue;
      }
    }

    const ch = text[pos];
    if (ch === '\\' && pos + 1 < len) {
      const next = text[pos + 1];
      if (next === '\\' || next === '`') {
        pos += 2;
        continue;
      }
    } else if (ch === '`') {
      let tickEnd = pos + 1;
      while (tickEnd < len && text[tickEnd] === '`') {
        tickEnd++;
      }
      const tickLen = tickEnd - pos;

      // Stay on the current line so unmatched backticks cannot cross block
      // boundaries or pair with LaTeX smart quotes on subsequent lines.
      let closeEnd = -1;
      let search = tickEnd;
      while (search < len) {
        const sc = text[search];
        if (sc === '\n') {
          break;
        }
        if (sc === '`') {
          let runEnd = search + 1;
          while (runEnd < len && text[runEnd] === '`') {
            runEnd++;
          }
          if (runEnd - search === tickLen) {
            closeEnd = runEnd;
            break;
          }
          search = runEnd;
          continue;
        }
        search++;
      }

      if (closeEnd !== -1) {
        out += escapePlain(text.slice(plainStart, pos));
        out += escapeCode(text.slice(pos, closeEnd));
        pos = closeEnd;
        plainStart = pos;
        continue;
      }
      pos = tickEnd;
      continue;
    }

    pos++;
  }

  out += escapePlain(text.slice(plainStart));
  return out;
}
