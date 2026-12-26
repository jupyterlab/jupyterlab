// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { MermaidManager } from '@jupyterlab/mermaid';

import { MockThemeManager } from './utils';

/**
 * The keys that reach Mermaid's style sheet, and the values a diagram could
 * put in them if the library did not keep them for the integrator.
 */
const INJECTED = 'x" onload="alert(1)';

/**
 * A manager whose mermaid is the real module, so these tests see what Mermaid
 * itself does with a diagram's configuration.
 */
async function realManager(): Promise<MermaidManager> {
  const themes = new MockThemeManager();
  const manager = new MermaidManager({ themes: themes.asThemeManager() });
  await manager.getMermaid();
  manager.initialize();
  return manager;
}

describe('@jupyterlab/mermaid configuration security', () => {
  describe('a diagram that sets a key Mermaid writes into its style sheet', () => {
    it.each([
      [
        'an init directive',
        `%%{init: {"fontFamily": ${JSON.stringify(INJECTED)}}}%%\nflowchart LR\n  a --> b\n`
      ],
      [
        'front matter',
        `---\nconfig:\n  fontFamily: '${INJECTED}'\n---\nflowchart LR\n  a --> b\n`
      ]
    ])('should not let %s set the font family', async (_, text) => {
      const manager = await realManager();
      const mermaid = await manager.getMermaid();

      const prepared = await mermaid.prepare(text);

      expect(prepared.config.fontFamily).not.toContain('onload');
      expect(prepared.warnings.map(warning => warning.code)).toContain(
        'CONFIG_SECURE_KEY'
      );
      manager.dispose();
    });

    it('should not let a diagram set the theme stylesheet', async () => {
      const manager = await realManager();
      const mermaid = await manager.getMermaid();

      const prepared = await mermaid.prepare(
        '%%{init: {"themeCSS": ".x { opacity: 0; }"}}%%\nflowchart LR\n  a --> b\n'
      );

      expect(prepared.config).not.toHaveProperty('themeCSS');
      expect(prepared.warnings.map(warning => warning.code)).toContain(
        'CONFIG_SECURE_KEY'
      );
      manager.dispose();
    });
  });

  describe('a diagram that puts a brace in a theme variable', () => {
    it('should not keep the value', async () => {
      const manager = await realManager();
      const mermaid = await manager.getMermaid();

      const prepared = await mermaid.prepare(
        '%%{init: {"themeVariables": {"primaryColor": "red} body{display:none"}}}%%\nflowchart LR\n  a --> b\n'
      );

      expect(prepared.config.themeVariables?.primaryColor).not.toContain('}');
      manager.dispose();
    });
  });
});
