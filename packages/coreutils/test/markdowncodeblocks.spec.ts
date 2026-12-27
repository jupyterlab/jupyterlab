// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { MarkdownCodeBlocks } from '@jupyterlab/coreutils';

const MULTI_LINE_BLOCK =
  'Here is text\n\n```\na = 10\nb = 20\n```\n\nMore text.';
const SINGLE_LINE_BLOCK = 'Here is text\n\n```a = 10```\n\nMore text.';
const MULTI_LINE_BLOCK_WITH_LANGUAGE =
  'Here is text\n\n```python\na = 10\nb = 20\n```\n\nMore text.';
const TILDE_BLOCK =
  'Here is text\n\n~~~python\na = 10\nb = 20\n~~~\n\nMore text.';
const MIXED_FENCE_BLOCKS =
  '```python\nprint("first block")\n```\n\n~~~python\nprint("second block")\n~~~';
const TILDE_BLOCK_WITH_BACKTICKS =
  '~~~markdown\n```python\na = 10\n```\n~~~';
const LONGER_CLOSING_FENCE = '~~~python\na = 10\n~~~~\n\nMore text.';

describe('@jupyterlab/coreutils', () => {
  describe('MarkdownCodeBlocks', () => {
    describe('.isMarkdown()', () => {
      it('should return true for a valid markdown extension', () => {
        const isMarkdown = MarkdownCodeBlocks.isMarkdown('.md');
        expect(isMarkdown).toBe(true);
      });
    });

    describe('.findMarkdownCodeBlocks()', () => {
      it('should find a simple block', () => {
        const codeblocks =
          MarkdownCodeBlocks.findMarkdownCodeBlocks(MULTI_LINE_BLOCK);
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('a = 10\nb = 20\n');
      });

      it('should find a single line block', () => {
        const codeblocks =
          MarkdownCodeBlocks.findMarkdownCodeBlocks(SINGLE_LINE_BLOCK);
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('a = 10');
      });

      it('should find a block with a language', () => {
        const codeblocks = MarkdownCodeBlocks.findMarkdownCodeBlocks(
          MULTI_LINE_BLOCK_WITH_LANGUAGE
        );
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('a = 10\nb = 20\n');
      });

      it('should find a tilde-fenced block', () => {
        const codeblocks =
          MarkdownCodeBlocks.findMarkdownCodeBlocks(TILDE_BLOCK);
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('a = 10\nb = 20\n');
      });

      it('should find both backtick and tilde blocks', () => {
        const codeblocks =
          MarkdownCodeBlocks.findMarkdownCodeBlocks(MIXED_FENCE_BLOCKS);
        expect(codeblocks.length).toBe(2);
        expect(codeblocks[0].code).toBe('print("first block")\n');
        expect(codeblocks[1].code).toBe('print("second block")\n');
      });

      it('should not close a tilde block on a backtick fence', () => {
        const codeblocks = MarkdownCodeBlocks.findMarkdownCodeBlocks(
          TILDE_BLOCK_WITH_BACKTICKS
        );
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('```python\na = 10\n```\n');
      });

      it('should accept a longer closing fence', () => {
        const codeblocks =
          MarkdownCodeBlocks.findMarkdownCodeBlocks(LONGER_CLOSING_FENCE);
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('a = 10\n');
      });
    });
  });
});
