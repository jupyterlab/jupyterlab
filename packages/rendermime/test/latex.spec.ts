// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { removeMath, replaceMath } from '@jupyterlab/rendermime';

describe('jupyter-ui', () => {
  describe('removeMath()', () => {
    it('should split the text into text and math', () => {
      const input = 'hello, $ /alpha $, there';
      const { text, math } = removeMath(input);
      expect(text).toBe('hello, @@0@@, there');
      expect(math).toEqual(['$ /alpha $']);
    });

    it('should handle code spans', () => {
      const input = '`$foo` and `$bar` are variables';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should handle fenced code blocks', () => {
      const input = '```\n$foo\n$bar\n```';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should handle tilde fenced code blocks', () => {
      const input = '~~~\n$foo\n$bar\n~~~';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should handle long fenced code blocks', () => {
      const input = '````\n$foo\n$bar\n```\n``````';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should handle fenced code blocks with info string', () => {
      const input = '```R\ndata[data$foo > 1 & data$bar < 2,]\n```';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should ignore LaTeX environments in fenced code blocks', () => {
      const input =
        '```tex\n$$ \\begin{bmatrix}\n   a & b & c \\\\\n   d & e & f\n   \\end{bmatrix} $$\n```';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should ignore backslash math delimiters in fenced code blocks', () => {
      const input =
        '```tex\n\\begin{align}\nx = 1\n\\end{align}\n\\\\(a + b\\\\)\n\\\\[c + d\\\\]\n```';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should ignore LaTeX environments in tilde fenced code blocks', () => {
      const input =
        '~~~tex\n$$ \\begin{bmatrix}\n   a & b\n   \\end{bmatrix} $$\n~~~~';
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should ignore LaTeX environments in indented, multi-backtick, and CRLF fenced code blocks', () => {
      const indented =
        '  ```tex\n  $$ \\begin{bmatrix}\n     a & b\n     \\end{bmatrix} $$\n  ```';
      expect(removeMath(indented)).toEqual({ text: indented, math: [] });

      const nested =
        '````markdown\n```tex\n$$ \\begin{bmatrix}\n   a & b\n   \\end{bmatrix} $$\n```\n````';
      expect(removeMath(nested)).toEqual({ text: nested, math: [] });

      const crlf =
        '```tex\r\n$$ \\begin{bmatrix}\r\n   \\end{bmatrix} $$\r\n```';
      expect(removeMath(crlf)).toEqual({
        text: crlf.replace(/\r\n/g, '\n'),
        math: []
      });
    });

    it('should ignore LaTeX environments in blockquote-nested fenced code blocks', () => {
      const tildeBlockquote =
        '> ~~~tex\n> $$ \\begin{bmatrix}\n>    a & b\n>    \\end{bmatrix} $$\n> ~~~';
      expect(removeMath(tildeBlockquote)).toEqual({
        text: tildeBlockquote,
        math: []
      });

      const longerClosing =
        '> ```tex\n> $$ \\begin{bmatrix} a \\end{bmatrix} $$\n> ````';
      expect(removeMath(longerClosing)).toEqual({
        text: longerClosing,
        math: []
      });

      const embeddedBackticks =
        '> ```python\n> s = "```"\n> $$ \\begin{bmatrix} a \\end{bmatrix} $$\n> ```';
      expect(removeMath(embeddedBackticks)).toEqual({
        text: embeddedBackticks,
        math: []
      });

      const unclosedBeforeBlank =
        '> ```tex\n> \\begin{bmatrix} a \\end{bmatrix}\n\n$x$';
      expect(removeMath(unclosedBeforeBlank)).toEqual({
        text: '> ```tex\n> \\begin{bmatrix} a \\end{bmatrix}\n\n@@0@@',
        math: ['$x$']
      });

      const unclosedImmediate =
        '> ```tex\n> \\begin{bmatrix} a \\end{bmatrix}\n$x$';
      expect(removeMath(unclosedImmediate)).toEqual({
        text: '> ```tex\n> \\begin{bmatrix} a \\end{bmatrix}\n@@0@@',
        math: ['$x$']
      });
    });

    it('should ignore LaTeX environments in list-nested fenced code blocks', () => {
      const bulletBacktick =
        '- ```tex\n  $$ \\begin{bmatrix}\n     a & b\n     \\end{bmatrix} $$\n  ```';
      expect(removeMath(bulletBacktick)).toEqual({
        text: bulletBacktick,
        math: []
      });

      const bulletTildeBlank =
        '- ~~~tex\n  $$ \\begin{bmatrix} a \\end{bmatrix} $$\n\n  \\begin{align}\n  x = 1\n  \\end{align}\n  ~~~';
      expect(removeMath(bulletTildeBlank)).toEqual({
        text: bulletTildeBlank,
        math: []
      });

      const orderedIndented =
        '10. Example:\n\n    ```tex\n    $$ \\begin{bmatrix} a \\end{bmatrix} $$\n\n    \\begin{align} x = 1 \\end{align}\n    ```\n\n$x$';
      expect(removeMath(orderedIndented)).toEqual({
        text: '10. Example:\n\n    ```tex\n    $$ \\begin{bmatrix} a \\end{bmatrix} $$\n\n    \\begin{align} x = 1 \\end{align}\n    ```\n\n@@0@@',
        math: ['$x$']
      });

      const unclosedInList =
        '- ```tex\n  \\begin{bmatrix} a \\end{bmatrix}\n\n$x$';
      expect(removeMath(unclosedInList)).toEqual({
        text: '- ```tex\n  \\begin{bmatrix} a \\end{bmatrix}\n\n@@0@@',
        math: ['$x$']
      });
    });

    it('should ignore LaTeX math delimiters in inline code spans', () => {
      const cases = [
        '`\\begin{bmatrix} 1 & 2 \\end{bmatrix}`',
        '``\\begin{equation} x \\end{equation}``',
        '`\\\\(x\\\\)` and `\\\\[y\\\\]`',
        '`\\begin{bmatrix}` and `\\end{bmatrix}`',
        '`\\\\(` and `\\\\)`',
        '`$x$` and `\\\\{ \\\\} \\begin{bmatrix} a \\end{bmatrix}`'
      ];
      for (const input of cases) {
        const { text, math } = removeMath(input);
        expect(text).toBe(input);
        expect(math).toEqual([]);
      }
    });

    it('should not match inline code spans across line breaks', () => {
      const listItems = '- Item 1 `tick\n- Item 2 $a*b + c*d$ and `code`';
      expect(removeMath(listItems)).toEqual({
        text: '- Item 1 `tick\n- Item 2 @@0@@ and `code`',
        math: ['$a*b + c*d$']
      });

      const headingAndEnv =
        '# Heading `foo\n\\begin{bmatrix} a \\end{bmatrix} `bar`';
      expect(removeMath(headingAndEnv)).toEqual({
        text: '# Heading `foo\n@@0@@ `bar`',
        math: ['\\begin{bmatrix} a \\end{bmatrix}']
      });

      const htmlComment = '<!-- ` -->\n$x + y$\n`code`';
      expect(removeMath(htmlComment)).toEqual({
        text: '<!-- ` -->\n@@0@@\n`code`',
        math: ['$x + y$']
      });

      const gfmTable = '| `a |\n| $x$ | `b` |';
      expect(removeMath(gfmTable)).toEqual({
        text: '| `a |\n| @@0@@ | `b` |',
        math: ['$x$']
      });

      const smartQuotes = "$x = \\text{``foo''}$ *and*\n$y = \\text{``bar''}$";
      expect(removeMath(smartQuotes)).toEqual({
        text: '@@0@@ *and*\n@@1@@',
        math: ["$x = \\text{``foo''}$", "$y = \\text{``bar''}$"]
      });

      const singleBacktickInMath = 'Let $a ` b$ be given.\nHere is `code`.';
      expect(removeMath(singleBacktickInMath)).toEqual({
        text: 'Let @@0@@ be given.\nHere is `code`.',
        math: ['$a ` b$']
      });
    });

    it('should keep escaped braces atomic inside inline code spans', () => {
      const inMath = '$\\text{`\\{`}$ *and* $y$';
      expect(removeMath(inMath)).toEqual({
        text: '@@0@@ *and* @@1@@',
        math: ['$\\text{`\\{`}$', '$y$']
      });

      const betweenDollars = 'Cost $5 and `\\{` then $10 and $20.';
      expect(removeMath(betweenDollars)).toEqual({
        text: 'Cost @@0@@10 and $20.',
        math: ['$5 and `\\{` then $']
      });
    });

    it('should preserve literal tilde escape tokens inside and outside code blocks', () => {
      const input =
        '~T ~D ~B $x ~B y$\n\n```tex\n~T ~D ~B ~\\ ~$\n$$ \\begin{bmatrix} a \\end{bmatrix} $$\n```\n\n`~T ~D ~B \\begin{align} x \\end{align}`';
      const { text, math } = removeMath(input);
      expect(math).toEqual(['$x ~B y$']);
      expect(replaceMath(text, math)).toBe(input);
    });

    it('should preserve math outside code blocks while ignoring delimiters inside', () => {
      const input = [
        'Inline $x + y$ and `$z$` and $a$`b`.',
        '',
        '```tex',
        '$$ \\begin{bmatrix}',
        '   1 & 2 \\\\',
        '   3 & 4',
        '   \\end{bmatrix} $$',
        '```',
        '',
        '\\begin{equation} E = mc^2 \\end{equation}',
        '',
        '\\\\(u + v\\\\)',
        '',
        'Code with marker `@@0@@` and `\\begin{bmatrix} 1 \\end{bmatrix}`.'
      ].join('\n');
      const { text, math } = removeMath(input);
      expect(math).toEqual([
        '$x + y$',
        '$a$',
        '\\begin{equation} E = mc^2 \\end{equation}',
        '\\\\(u + v\\\\)',
        '@@0@@'
      ]);
      expect(text).toContain('$$ \\begin{bmatrix}');
      expect(text).toContain('`\\begin{bmatrix} 1 \\end{bmatrix}`');
      expect(replaceMath(text, math)).toBe(
        input.replace('\\\\(u + v\\\\)', '\\(u + v\\)')
      );
    });

    it('should respect backslash escapes before inline code spans', () => {
      const escapedTick = '\\`$x$`';
      expect(removeMath(escapedTick)).toEqual({
        text: '\\`@@0@@`',
        math: ['$x$']
      });

      const escapedBackslash = '\\\\`$x$`';
      expect(removeMath(escapedBackslash)).toEqual({
        text: escapedBackslash,
        math: []
      });
    });

    it('should handle math markers', () => {
      const input = ' @@0@@ hello, $ /alpha $, there';
      const { text, math } = removeMath(input);
      expect(text).toBe(' @@0@@ hello, @@1@@, there');
      expect(math).toEqual(['@@0@@', '$ /alpha $']);
    });

    it('should handle unbalanced braces', () => {
      const input = 'hello, $ /alpha { $, there';
      const { text, math } = removeMath(input);
      expect(text).toBe('hello, @@0@@, there');
      expect(math).toEqual(['$ /alpha { $']);
    });

    it('should handle balanced braces', () => {
      const input = 'hello, $ /alpha { } $, there';
      const { text, math } = removeMath(input);
      expect(text).toBe('hello, @@0@@, there');
      expect(math).toEqual(['$ /alpha { } $']);
    });

    it('should handle math blocks', () => {
      const input = 'hello, $$\nfoo\n$$, there';
      const { text, math } = removeMath(input);
      expect(text).toBe('hello, @@0@@, there');
      expect(math).toEqual(['$$\nfoo\n$$']);
    });

    it('should handle begin statements', () => {
      const input = 'hello, \\begin{align} \\end{align}, there';
      const { text, math } = removeMath(input);
      expect(text).toBe('hello, @@0@@, there');
      expect(math).toEqual(['\\begin{align} \\end{align}']);
    });

    it('should handle `\\(` delimiters in GFM', () => {
      const input = `
      \`\`\`
        Some \\(text
        \'\'\'
        **bold**
        ## header
      `;
      const { text, math } = removeMath(input);
      expect(text).toBe(input);
      expect(math).toEqual([]);
    });

    it('should handle `\\\\(` delimiters for math', () => {
      const input = `hello, \\\\\(
          /alpha
      \\\\\), there`;
      const { text, math } = removeMath(input);
      expect(text).toBe('hello, @@0@@, there');
      expect(math).toEqual(['\\\\(\n          /alpha\n      \\\\)']);
    });

    it('should handle `\\\\[` delimiters for math', () => {
      const input = `hello, \\\\\[
          /alpha
      \\\\\], there`;
      const { text, math } = removeMath(input);
      expect(text).toBe('hello, @@0@@, there');
      expect(math).toEqual(['\\\\[\n          /alpha\n      \\\\]']);
    });

    describe('dollarInlineMath option', () => {
      it('should treat single `$` as inline math by default', () => {
        const input = 'You owe me $5 and $10.';
        const { text, math } = removeMath(input);
        expect(math).toEqual(['$5 and $']);
        expect(text).toBe('You owe me @@0@@10.');
      });

      it('should leave single `$` literal when dollarInlineMath is false', () => {
        const input = 'You owe me $5 and $10.';
        const { text, math } = removeMath(input, { dollarInlineMath: false });
        expect(math).toEqual([]);
        expect(text).toBe(input);
      });

      it('should still recognize `$$` display math when dollarInlineMath is false', () => {
        const input = 'total $$x = 5$$ end';
        const { text, math } = removeMath(input, { dollarInlineMath: false });
        expect(math).toEqual(['$$x = 5$$']);
        expect(text).toBe('total @@0@@ end');
      });

      it('should still extract `\\\\(...\\\\)` inline math when dollarInlineMath is false', () => {
        const input = 'hello, \\\\( /alpha \\\\), there';
        const { text, math } = removeMath(input, { dollarInlineMath: false });
        expect(math).toEqual(['\\\\( /alpha \\\\)']);
        expect(text).toBe('hello, @@0@@, there');
      });

      it('should still extract `\\begin`/`\\end` environments when dollarInlineMath is false', () => {
        const input = 'hello, \\begin{align} x \\end{align}, there';
        const { text, math } = removeMath(input, { dollarInlineMath: false });
        expect(math).toEqual(['\\begin{align} x \\end{align}']);
        expect(text).toBe('hello, @@0@@, there');
      });

      it('should keep dollars in code spans intact when dollarInlineMath is false', () => {
        const input = 'variables `$foo` and `$bar` cost $5';
        const { text, math } = removeMath(input, { dollarInlineMath: false });
        expect(math).toEqual([]);
        expect(text).toBe(input);
      });

      it('should leave escaped `\\$` untouched when dollarInlineMath is false', () => {
        const input = 'costs \\$5 and $10';
        const { text, math } = removeMath(input, { dollarInlineMath: false });
        expect(math).toEqual([]);
        expect(text).toBe(input);
      });
    });
  });

  describe('replaceMath()', () => {
    it('should recombine text split with removeMath', () => {
      const input = 'hello, $ /alpha $, there';
      const { text, math } = removeMath(input);
      expect(replaceMath(text, math)).toBe(input);
    });
  });
});
