/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { IEditorThemeRegistry } from '@jupyterlab/codemirror';
import { EditorThemeRegistry } from '@jupyterlab/codemirror';
import { oneDark } from './onedarktheme';

/**
 * Collect CSS injected into the document by CodeMirror themes.
 */
function injectedCss(): string {
  return Array.from(document.querySelectorAll('style'))
    .map(style => style.textContent ?? '')
    .join('\n');
}

/**
 * Return CSS rules that appeared after a theme was mounted.
 */
function addedCss(before: string): string {
  const previous = new Set(
    before
      .split('}')
      .map(rule => rule.trim())
      .filter(Boolean)
  );
  return injectedCss()
    .split('}')
    .map(rule => rule.trim())
    .filter(rule => rule && !previous.has(rule))
    .join('}\n');
}

/**
 * Mount a focused editor so theme styles, including the cursor, are applied.
 */
function mountEditor(theme: Extension): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({
      doc: 'cursor',
      extensions: [theme]
    }),
    parent: host
  });
  view.focus();
  return view;
}

describe('@jupyterlab/codemirror', () => {
  describe('EditorThemeRegistry', () => {
    let themes: IEditorThemeRegistry;
    let view: EditorView | null;

    beforeEach(() => {
      themes = new EditorThemeRegistry();
      view = null;
    });

    afterEach(() => {
      if (view) {
        const host = view.dom.parentElement;
        view.destroy();
        host?.remove();
        view = null;
      }
    });

    describe('#defaultTheme', () => {
      it('should return the `jupyter` theme', () => {
        expect(themes.defaultTheme()).toBe(themes.getTheme('jupyter'));
      });
    });

    describe('#addTheme', () => {
      it('should add a new theme', () => {
        themes.addTheme({ name: 'one dark', theme: oneDark });

        expect(themes.getTheme('one dark')).toBe(oneDark);
      });
    });

    describe('#getTheme', () => {
      it('should return the given theme', () => {
        themes.addTheme({ name: 'one dark', theme: oneDark });

        expect(themes.getTheme('one dark')).toBe(oneDark);
      });

      it('should return the default theme if the name does not exist', () => {
        expect(themes.getTheme('bar')).toBe(themes.defaultTheme());
      });
    });

    describe('#getDefaultThemes()', () => {
      beforeEach(() => {
        for (const theme of EditorThemeRegistry.getDefaultThemes()) {
          themes.addTheme(theme);
        }
      });

      it('should color the jupyter theme cursor with the JupyterLab cursor color', () => {
        const before = injectedCss();
        view = mountEditor(themes.getTheme('jupyter'));
        const css = addedCss(before);

        expect(css).toContain('caret-color: var(--jp-editor-cursor-color)');
        expect(css).toContain('solid var(--jp-editor-cursor-color)');
      });

      it('should color the codemirror theme cursor with the JupyterLab cursor color', () => {
        const before = injectedCss();
        view = mountEditor(themes.getTheme('codemirror'));
        const css = addedCss(before);

        expect(css).toContain('caret-color: var(--jp-editor-cursor-color)');
        expect(css).toContain('solid var(--jp-editor-cursor-color)');
      });

      it('should leave a custom theme cursor color unchanged', () => {
        themes.addTheme({ name: 'one dark', theme: oneDark });
        const before = injectedCss();
        view = mountEditor(themes.getTheme('one dark'));
        const css = addedCss(before);

        expect(css).toContain('#528bff');
        expect(css).not.toContain('var(--jp-editor-cursor-color)');
      });
    });
  });
});
