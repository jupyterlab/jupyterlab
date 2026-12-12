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
  /**
   * The fence of a code block: up to three leading spaces, then a run of at least
   * three backticks, then the rest of the line, which is an info string on an
   * opening fence and nothing but spaces on a closing one.
   */
  const FENCE = /^( {0,3})(`{3,})(.*)$/;

  /**
   * Remove up to `indent` leading spaces from a line inside a block, so content
   * indented with its fence comes back unindented.
   */
  function stripFenceIndent(line: string, indent: number): string {
    let i = 0;
    while (i < indent && line[i] === ' ') {
      i++;
    }
    return line.slice(i);
  }

  export function findMarkdownCodeBlocks(text: string): MarkdownCodeBlock[] {
    if (!text || text === '') {
      return [];
    }

    const lines = text.split('\n');
    const codeBlocks: MarkdownCodeBlock[] = [];
    let currentBlock: MarkdownCodeBlock | null = null;
    let fenceLength = 0;
    let fenceIndent = 0;

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      const fence = FENCE.exec(line);

      if (currentBlock === null) {
        if (!fence) {
          continue;
        }

        currentBlock = new MarkdownCodeBlock(lineIndex);
        fenceLength = fence[2].length;
        fenceIndent = fence[1].length;

        // A single line block of the form ```a = 10``` closes on the same line.
        const rest = fence[3];
        const closing = /(`{3,})[ \t]*$/.exec(rest);
        if (closing && closing[1].length >= fenceLength) {
          currentBlock.code = rest.slice(0, closing.index);
          currentBlock.endLine = lineIndex;
          codeBlocks.push(currentBlock);
          currentBlock = null;
        }
      } else if (
        fence &&
        fence[2].length >= fenceLength &&
        fence[3].trim() === ''
      ) {
        // Only a run of backticks at least as long as the opening one closes the
        // block, so a shorter fence inside a longer one is content.
        currentBlock.endLine = lineIndex - 1;
        codeBlocks.push(currentBlock);
        currentBlock = null;
      } else {
        currentBlock.code += stripFenceIndent(line, fenceIndent) + '\n';
      }
    }

    return codeBlocks;
  }
}
