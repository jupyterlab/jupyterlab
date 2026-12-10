// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { EditorLanguageRegistry } from '@jupyterlab/codemirror';

import { foo } from './foolanguage';

describe('@jupyterlab/codemirror', () => {
  describe('EditorLanguageRegistry', () => {
    let languages: EditorLanguageRegistry;

    beforeEach(() => {
      languages = new EditorLanguageRegistry();
      languages.addLanguage({
        name: 'foo',
        mime: 'text/foo',
        load: () => Promise.resolve(foo())
      });
    });

    describe('#getLanguage', () => {
      it('should get a non-empty list of spec', () => {
        const specs = languages.getLanguages();
        expect(specs.length).toBeTruthy();
      });

      it('should load a defined spec', async () => {
        const spec = (await languages.getLanguage('text/foo'))!;
        expect(spec.name).toBe('foo');
      });

      it('should load a bundled spec', async () => {
        for (const language of EditorLanguageRegistry.getDefaultLanguages().filter(
          spec => spec.name === 'JSON'
        )) {
          languages.addLanguage(language);
        }
        const spec = (await languages.getLanguage('application/json'))!;
        expect(spec.name).toBe('JSON');
      });

      it('should default to null', async () => {
        const spec = (await languages.getLanguage('this is not a mode'))!;
        expect(spec.name).toBe('none');
      });

      const countPythonErrors = async (code: string): Promise<number> => {
        for (const language of EditorLanguageRegistry.getDefaultLanguages().filter(
          spec => spec.name === 'Python'
        )) {
          languages.addLanguage(language);
        }
        const spec = (await languages.getLanguage('text/x-python'))!;
        let errors = 0;
        spec.support!.language.parser.parse(code).iterate({
          enter: node => {
            if (node.type.isError) {
              errors++;
            }
          }
        });
        return errors;
      };

      it('should load a Python spec that parses a match guard with a comparison', async () => {
        const code = [
          'match x:',
          '    case 1 if x == 1 and y:',
          '        pass',
          '    case 2:',
          '        pass',
          ''
        ].join('\n');
        expect(await countPythonErrors(code)).toBe(0);
      });

      it('should load a Python spec that parses a type-annotated star parameter', async () => {
        const code = 'def f(*args: tuple[int]) -> int:\n    return 1\n';
        expect(await countPythonErrors(code)).toBe(0);
      });

      it('should load a Python spec that parses a with statement on a parenthesized expression', async () => {
        const code = [
          "with (Path('a') / 'b.txt').open() as f:",
          '    data = f.read()',
          'print(data)',
          ''
        ].join('\n');
        expect(await countPythonErrors(code)).toBe(0);
      });
    });

    describe('#highlight', () => {
      it('should load a defined spec', async () => {
        const container = document.createElement('pre');
        await languages.highlight(
          `(defun check-login (name password) ; absolutely secure
      (if (equal name "admin")
        (equal password "12345")
        #t))`,
          languages.findBest('text/foo'),
          container
        );
        expect(container.innerHTML).toEqual(
          `<span class="ͼ19">(</span>defun check-login <span class="ͼ19">(</span>name password<span class="ͼ19">)</span> <span class="ͼ11">; absolutely secure</span>
      <span class="ͼ19">(</span>if <span class="ͼ19">(</span>equal name <span class="ͼ12">"admin"</span><span class="ͼ19">)</span>
        <span class="ͼ19">(</span>equal password <span class="ͼ12">"12345"</span><span class="ͼ19">)</span>
        <span class="ͼ1d">#t</span><span class="ͼ19">)</span><span class="ͼ19">)</span>`
        );
      });

      it('should render single-character code blocks', async () => {
        const container = document.createElement('pre');

        const singleChar = 'x';
        await languages.highlight(
          singleChar,
          languages.findBest('text/foo'),
          container
        );

        // Before the fix: container was empty, textContent === ''
        // After the fix: textContent should equal the original code
        expect(container.textContent).toBe(singleChar);
      });
    });
  });
});
