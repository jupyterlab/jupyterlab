// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
import type { ISettingRegistry, Settings } from '@jupyterlab/settingregistry';
import { SettingRegistry } from '@jupyterlab/settingregistry';
import { nullTranslator } from '@jupyterlab/translation';
import type { IFormRenderer } from '@jupyterlab/ui-components';
import { FormComponent, FormRendererRegistry } from '@jupyterlab/ui-components';
import { Signal } from '@lumino/signaling';
import React from 'react';
import renderer from 'react-test-renderer';
import type { PluginList } from '../src/pluginlist';
import type { SettingsEditor } from '../src/settingseditor';
import { SettingsPanel } from '../src/settingspanel';
import { TestConnector } from './utils';

describe('@jupyterlab/settingeditor', () => {
  describe('SettingsPanel', () => {
    let connector: TestConnector;
    let registry: SettingRegistry;
    let settings: Settings | null;

    beforeAll(() => {
      connector = new TestConnector();
    });

    beforeEach(() => {
      registry = new SettingRegistry({ connector });
    });

    afterEach(async () => {
      if (settings) {
        settings.dispose();
        settings = null;
      }
      connector.schemas = {};
      await connector.clear();
    });

    it('should hide and replace descriptions set by custom renderers', async () => {
      const id = 'alpha';
      const schema: ISettingRegistry.ISchema = {
        type: 'object',
        properties: {
          hidden: {
            type: 'string',
            description: 'Original hidden description',
            default: 'a'
          },
          replaced: {
            type: 'string',
            description: 'Original replaced description',
            default: 'b'
          },
          untouched: {
            type: 'string',
            description: 'Untouched description',
            default: 'c'
          }
        }
      };
      connector.schemas[id] = schema;
      settings = (await registry.load(id)) as Settings;

      const editorRegistry = new FormRendererRegistry();
      editorRegistry.addRenderer(`${id}.hidden`, {
        fieldRenderer: () => null,
        description: null
      } as IFormRenderer);
      editorRegistry.addRenderer(`${id}.replaced`, {
        fieldRenderer: () => null,
        description: 'Custom description'
      } as IFormRenderer);

      const sender = {} as PluginList;
      const component = renderer.create(
        <SettingsPanel
          settings={[settings]}
          editorRegistry={editorRegistry}
          onSelect={() => void 0}
          handleSelectSignal={new Signal<PluginList, string>(sender)}
          translator={nullTranslator}
          hasError={() => void 0}
          updateDirtyState={() => void 0}
          updateFilterSignal={
            new Signal<PluginList, SettingsEditor.PluginSearchFilter>(sender)
          }
          initialFilter={() => ({ kind: 'all' })}
        />
      );

      const form = component.root.findByType(FormComponent);
      const properties = form.props.schema.properties;
      expect(properties.hidden).not.toHaveProperty('description');
      expect(properties.replaced.description).toBe('Custom description');
      expect(properties.untouched.description).toBe('Untouched description');
      const rendered = JSON.stringify(component.toJSON());
      expect(rendered).not.toContain('Original hidden description');
      expect(rendered).toContain('Custom description');
      component.unmount();
    });
  });
});
