// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

/**
 * The namespace for code block functions which help
 * in extract code from markdown text
 */
export namespace MarkdownCodeBlocks {
  export const CODE_BLOCK_MARKER = '```';
  const markdownExtensions: string[] = [
    '.markdown',
    '.mdown',
    '.mkdn',
    '.md',
    '.mkd',
    '.mdwn',
    '.mdtxt',
    '.mdtext',
    '.text',
    '.txt',
    '.Rmd'
  ];

  export class MarkdownCodeBlock {
    startLine: number;
    endLine: number;
    code: string;
    constructor(startLine: number) {
      this.startLine = startLine;
      this.code = '';
      this.endLine = -1;
    }
  }

  /**
   * Check whether the given file extension is a markdown extension
   * @param extension - A file extension
   *
   * @returns true/false depending on whether this is a supported markdown extension
   */
  export function isMarkdown(extension: string): boolean {
    return markdownExtensions.indexOf(extension) > -1;
  }

  /**
   * Construct all code snippets from current text
   * (this could be potentially optimized if we can cache and detect differences)
   * @param text - A string to parse codeblocks from
   *
   * @returns An array of MarkdownCodeBlocks.
   */
  export function findMarkdownCodeBlocks(text: string): MarkdownCodeBlock[] {
    if (!text || text === '') {
      return [];
    }

    const lines = text.split('\n');
    const codeBlocks: MarkdownCodeBlock[] = [];
    let currentBlock: MarkdownCodeBlock | null = null;
    let openFenceLength = 0;
    let openIndent = 0;

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];

      if (currentBlock === null) {
        const openMatch = /^( {0,3})(`{3,})/.exec(line);
        if (!openMatch) {
          continue;
        }

        const indent = openMatch[1].length;
        const fence = openMatch[2];
        const rest = line.slice(openMatch[0].length);

        currentBlock = new MarkdownCodeBlock(lineIndex);
        openFenceLength = fence.length;
        openIndent = indent;

        // Check whether this is a single line code block of the form ```a = 10```.
        const closeIdx = rest.lastIndexOf(fence);
        if (closeIdx !== -1 && /^`+[ \t]*$/.test(rest.slice(closeIdx))) {
          currentBlock.code = rest.slice(0, closeIdx);
          currentBlock.endLine = lineIndex;
          codeBlocks.push(currentBlock);
          currentBlock = null;
          openFenceLength = 0;
          openIndent = 0;
        }
      } else {
        const closeMatch = /^ {0,3}(`+)[ \t]*$/.exec(line);
        if (closeMatch && closeMatch[1].length >= openFenceLength) {
          // End of block, finish it up.
          currentBlock.endLine = lineIndex - 1;
          codeBlocks.push(currentBlock);
          currentBlock = null;
          openFenceLength = 0;
          openIndent = 0;
        } else {
          // Strip up to `openIndent` leading spaces per CommonMark.
          let contentLine = line;
          if (openIndent > 0) {
            let strip = 0;
            while (strip < openIndent && contentLine[strip] === ' ') {
              strip++;
            }
            if (strip > 0) {
              contentLine = contentLine.slice(strip);
            }
          }
          currentBlock.code += contentLine + '\n';
        }
      }
    }
    return codeBlocks;
  }
}
