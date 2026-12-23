// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { MarkdownCodeBlocks } from '@jupyterlab/coreutils';

const MULTI_LINE_BLOCK =
  'Here is text\n\n```\na = 10\nb = 20\n```\n\nMore text.';
const SINGLE_LINE_BLOCK = 'Here is text\n\n```a = 10```\n\nMore text.';
const MULTI_LINE_BLOCK_WITH_LANGUAGE =
  'Here is text\n\n```python\na = 10\nb = 20\n```\n\nMore text.';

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

      it('should find a block indented up to three spaces and strip indent', () => {
        const indented = '   ```python\n   a = 10\n     b = 20\n   ```';
        const codeblocks = MarkdownCodeBlocks.findMarkdownCodeBlocks(indented);
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('a = 10\n  b = 20\n');
      });

      it('should ignore fences indented four or more spaces', () => {
        const indentedFour = '    ```\n    a = 10\n    ```';
        const codeblocks =
          MarkdownCodeBlocks.findMarkdownCodeBlocks(indentedFour);
        expect(codeblocks.length).toBe(0);
      });

      it('should not close a four-backtick fence on a three-backtick line', () => {
        const fourBacktick = '````markdown\n```\ninner\n```\n````';
        const codeblocks =
          MarkdownCodeBlocks.findMarkdownCodeBlocks(fourBacktick);
        expect(codeblocks.length).toBe(1);
        expect(codeblocks[0].code).toBe('```\ninner\n```\n');
      });
    });
  });
});
