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

    it.each([
      '$20,000 and $30,000',
      '$ x$',
      '$x $',
      '$x$2',
      '$\tx$',
      '$x\n$',
      '$\nx$',
      '$x\t$',
      '$\u00a0x$',
      '$x\u00a0$',
      '$',
      '`$x$`',
      '```\n$x$\n```'
    ])('should leave %j literal with smart dollar inline math', input => {
      expect(removeMath(input, { dollarInlineMath: 'smart' })).toEqual({
        text: input,
        math: []
      });
    });

    it.each([
      ['$x$', '$x$', ''],
      ['$2$', '$2$', ''],
      ['${x}$', '${x}$', ''],
      [String.raw`$\{x\}$`, String.raw`$\{x\}$`, ''],
      ['$x$!', '$x$', '!'],
      ['$x$y', '$x$', 'y'],
      ['$x $ y$', '$x $ y$', ''],
      ['$x$2 + y$', '$x$2 + y$', ''],
      [String.raw`$x\$y$`, String.raw`$x\$y$`, ''],
      ['$$ x $$', '$$ x $$', ''],
      [String.raw`\\( x \\)`, String.raw`\\( x \\)`, ''],
      [String.raw`\\[ x \\]`, String.raw`\\[ x \\]`, ''],
      [
        String.raw`\begin{align} x \end{align}`,
        String.raw`\begin{align} x \end{align}`,
        ''
      ]
    ])(
      'should extract math from %j with smart dollar inline math',
      (input, expected, suffix) => {
        expect(removeMath(input, { dollarInlineMath: 'smart' })).toEqual({
          text: `@@0@@${suffix}`,
          math: [expected]
        });
      }
    );

    it.each([String.raw`\$x\$`, String.raw`$20 and \$x\$`])(
      'should protect escaped dollars in %j from Markdown with smart parsing',
      input => {
        const { text, math } = removeMath(input, { dollarInlineMath: 'smart' });
        expect(text).not.toContain(String.raw`\$`);
        expect(math).toEqual([String.raw`\$`, String.raw`\$`]);
        expect(replaceMath(text, math)).toBe(input);
      }
    );

    it('should skip invalid openings before valid smart inline math', () => {
      expect(
        removeMath('$ invalid and $x$', { dollarInlineMath: 'smart' })
      ).toEqual({ text: '$ invalid and @@0@@', math: ['$x$'] });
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
