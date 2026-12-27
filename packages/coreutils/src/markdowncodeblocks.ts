// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

/**
 * The namespace for code block functions which help
 * in extract code from markdown text
 */
export namespace MarkdownCodeBlocks {
  export const CODE_BLOCK_MARKER = '```';
  // A fenced code block opens with at least three backticks or tildes
  // (CommonMark allows both); the closing fence must use the same
  // character and be at least as long as the opening fence.
  const FENCE_REGEX = /^(`{3,}|~{3,})/;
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
    let currentBlock = null;
    let currentFence: string | null = null;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      const fenceMatch = FENCE_REGEX.exec(line);
      const fence = fenceMatch ? fenceMatch[1] : null;
      const constructingBlock = currentBlock != null;
      // Skip this line if it is not part of any code block and doesn't
      // open a fenced code block.
      if (!fence && !constructingBlock) {
        continue;
      }

      // Check if we are already constructing a code block.
      if (!constructingBlock && fence) {
        // Start constructing a new code block.
        currentBlock = new MarkdownCodeBlock(lineIndex);
        currentFence = fence;

        // Check whether this is a single line code block of the form
        // ```a = 10``` or ~~~a = 10~~~.
        const closingIndex = line.indexOf(fence, fence.length);
        if (closingIndex !== -1) {
          currentBlock.code = line.substring(fence.length, closingIndex);
          currentBlock.endLine = lineIndex;
          codeBlocks.push(currentBlock);
          currentBlock = null;
          currentFence = null;
        }
      } else if (currentBlock && currentFence) {
        const isClosingFence =
          fence !== null &&
          fence[0] === currentFence[0] &&
          fence.length >= currentFence.length &&
          line.substring(fence.length).trim() === '';
        if (isClosingFence) {
          // End of block, finish it up.
          currentBlock.endLine = lineIndex - 1;
          codeBlocks.push(currentBlock);
          currentBlock = null;
          currentFence = null;
        } else {
          // Append the current line. A fence of the other character, or a
          // shorter fence of the same character, is code content.
          currentBlock.code += line + '\n';
        }
      }
    }
    return codeBlocks;
  }
}
