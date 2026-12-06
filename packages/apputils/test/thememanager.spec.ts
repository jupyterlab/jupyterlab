// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { ThemeManager } from '@jupyterlab/apputils';
import type { ISettingRegistry } from '@jupyterlab/settingregistry';
import { Widget } from '@lumino/widgets';

describe('ThemeManager', () => {
  describe('#incrFontSize()', () => {
    const createManager = (overrides: Record<string, string>) => {
      const set = jest.fn().mockResolvedValue(undefined);
      const settings = {
        schema: {
          definitions: {
            cssOverrides: { properties: { 'code-font-size': {} } }
          }
        },
        composite: {},
        user: { overrides },
        changed: { connect: jest.fn() },
        set
      } as unknown as ISettingRegistry.ISettings;
      const registry = {
        load: jest.fn().mockResolvedValue(settings)
      } as unknown as ISettingRegistry;
      const manager = new ThemeManager({
        host: new Widget(),
        key: '@jupyterlab/apputils-extension:themes',
        settings: registry,
        url: ''
      });
      return { manager, set };
    };

    const incr = async (value: string, add = true): Promise<jest.Mock> => {
      const { manager, set } = createManager({ 'code-font-size': value });
      // Let the settings load in the constructor finish.
      await Promise.resolve();
      jest.spyOn(manager, 'getCSS').mockReturnValue(value);
      if (add) {
        await manager.incrFontSize('code-font-size');
      } else {
        await manager.decrFontSize('code-font-size');
      }
      return set;
    };

    it('should increment a leading-dot em value as text', async () => {
      const set = await incr('.9em');
      expect(set).toHaveBeenCalledWith('overrides', {
        'code-font-size': '1em'
      });
    });

    it('should increment a plain pixel value as text', async () => {
      const set = await incr('13px');
      expect(set).toHaveBeenCalledWith('overrides', {
        'code-font-size': '14px'
      });
    });

    it('should increment a decimal em value as text', async () => {
      const set = await incr('0.9em');
      expect(set).toHaveBeenCalledWith('overrides', {
        'code-font-size': '1em'
      });
    });

    it('should increment a decimal pixel value as text', async () => {
      const set = await incr('13.6px');
      expect(set).toHaveBeenCalledWith('overrides', {
        'code-font-size': '14.6px'
      });
    });

    it('should decrement a leading-dot em value as text', async () => {
      const set = await incr('.9em', false);
      expect(set).toHaveBeenCalledWith('overrides', {
        'code-font-size': '0.8em'
      });
    });
  });
});
