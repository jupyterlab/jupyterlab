// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
import { dangerDialog, dismissDialog } from '@jupyterlab/testing';
import { nullTranslator } from '@jupyterlab/translation';
import { SettingsFormEditor } from '../src/SettingsFormEditor';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { ISettingRegistry, Settings } from '@jupyterlab/settingregistry';
import { SettingRegistry } from '@jupyterlab/settingregistry';
import { FormComponent } from '@jupyterlab/ui-components';
import { TestConnector } from './utils';
import type { IChangeEvent } from '@rjsf/core';
import type { ReadonlyPartialJSONObject } from '@lumino/coreutils';
import type { SettingsEditor } from '../src/settingseditor';

class RecordingConnector extends TestConnector {
  readonly saveRequests: string[] = [];

  async save(id: string, raw: string): Promise<void> {
    this.saveRequests.push(raw);
    return super.save(id, raw);
  }
}

function createChangeEvent(
  formData: ReadonlyPartialJSONObject
): IChangeEvent<ReadonlyPartialJSONObject> {
  return {
    errors: [],
    formData
  } as unknown as IChangeEvent<ReadonlyPartialJSONObject>;
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('@jupyterlab/settingeditor', () => {
  describe('SettingFormEditor', () => {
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

    it('should render a dummy schema', async () => {
      const id = 'alpha';
      const schema: ISettingRegistry.ISchema = { type: 'object' };

      connector.schemas[id] = schema;

      settings = (await registry.load(id)) as Settings;

      const component = renderer.create(
        <SettingsFormEditor
          filteredValues={{ kind: 'all' }}
          hasError={() => void 0}
          onSelect={() => void 0}
          renderers={{}}
          settings={settings}
          translator={nullTranslator}
          updateDirtyState={() => void 0}
        ></SettingsFormEditor>
      );

      expect(component).not.toBeNull();
    });

    it('should render a subset of the schema', async () => {
      // If
      const id = 'alpha';
      const schema: ISettingRegistry.ISchema = {
        type: 'object',
        properties: {
          keyA: { type: 'string', default: 'A' },
          keyB: { type: 'string', default: 'B' },
          keyC: { title: 'Third key', type: 'string', default: 'C' },
          keyD: { title: 'Fourth key', type: 'string', default: 'D' }
        }
      };
      connector.schemas[id] = schema;
      settings = (await registry.load(id)) as Settings;

      // When
      const component = renderer.create(
        <SettingsFormEditor
          filteredValues={{
            kind: 'properties',
            matches: [
              { matchedBy: 'key', label: 'keyA', path: ['keyA'] },
              { matchedBy: 'title', label: 'Third key', path: ['keyC'] },
              { matchedBy: 'title', label: 'Nested', path: ['keyD', 'nested'] }
            ]
          }}
          hasError={() => void 0}
          onSelect={() => void 0}
          renderers={{}}
          settings={settings}
          translator={nullTranslator}
          updateDirtyState={() => void 0}
        ></SettingsFormEditor>
      );

      // Then
      const instance = component.root;
      const form = instance.findByType(FormComponent);
      expect(form.props.formData).toEqual({ keyA: 'A', keyC: 'C', keyD: 'D' });
      expect(Object.keys(form.props.schema.properties)).toEqual(
        Object.keys(form.props.formData)
      );
    });

    it('should render all properties when filteredValues is tag', async () => {
      const id = 'alpha';
      const schema: ISettingRegistry.ISchema = {
        type: 'object',
        tags: ['my-tag'],
        properties: {
          keyA: { type: 'string', default: 'A' },
          keyB: { type: 'string', default: 'B' }
        }
      };
      connector.schemas[id] = schema;
      settings = (await registry.load(id)) as Settings;

      const component = renderer.create(
        <SettingsFormEditor
          filteredValues={{ kind: 'tag' }}
          hasError={() => void 0}
          onSelect={() => void 0}
          renderers={{}}
          settings={settings}
          translator={nullTranslator}
          updateDirtyState={() => void 0}
        />
      );

      const form = component.root.findByType(FormComponent);
      expect(Object.keys(form.props.schema.properties ?? {})).toEqual([
        'keyA',
        'keyB'
      ]);
    });

    it('should preserve pending form data when settings change before save', async () => {
      jest.useFakeTimers();

      const id = 'alpha';
      const field = 'settings';
      const raceConnector = new RecordingConnector();
      const raceRegistry = new SettingRegistry({ connector: raceConnector });
      let component: renderer.ReactTestRenderer | null = null;

      try {
        raceConnector.schemas[id] = {
          type: 'object',
          properties: {
            [field]: {
              type: 'object',
              properties: {
                first: { type: 'boolean', default: false },
                second: { type: 'boolean', default: false }
              }
            }
          }
        };
        settings = (await raceRegistry.load(id)) as Settings;

        component = renderer.create(
          <SettingsFormEditor
            filteredValues={{ kind: 'all' }}
            hasError={() => void 0}
            onSelect={() => void 0}
            renderers={{}}
            settings={settings}
            translator={nullTranslator}
            updateDirtyState={() => void 0}
          ></SettingsFormEditor>
        );

        const form = component.root.findByType(FormComponent);

        await act(async () => {
          form.props.onChange(
            createChangeEvent({
              [field]: { first: true, second: true }
            })
          );
        });

        await act(async () => {
          await raceRegistry.upload(
            id,
            JSON.stringify({ [field]: { first: true } }, undefined, 4)
          );
        });

        await act(async () => {
          jest.advanceTimersByTime(500);
          await flushPromises();
        });

        expect(raceConnector.saveRequests).toHaveLength(2);
        expect(JSON.parse(raceConnector.saveRequests[1])).toEqual({
          [field]: { first: true, second: true }
        });
      } finally {
        component?.unmount();
        await raceConnector.clear();
        jest.useRealTimers();
      }
    });

    it('should not render submit buttons in the form', async () => {
      const id = 'alpha';
      connector.schemas[id] = {
        type: 'object',
        properties: {
          list: { type: 'array', items: { type: 'string' }, default: ['a'] },
          map: {
            type: 'object',
            additionalProperties: { type: 'string' },
            default: { key: 'value' }
          }
        }
      };
      settings = (await registry.load(id)) as Settings;

      const component = renderer.create(
        <SettingsFormEditor
          filteredValues={{ kind: 'all' }}
          hasError={() => void 0}
          onSelect={() => void 0}
          renderers={{}}
          settings={settings}
          translator={nullTranslator}
          updateDirtyState={() => void 0}
        />
      );

      const buttons = component.root.findByType('form').findAllByType('button');
      expect(buttons.map(button => button.props.type)).toEqual([
        'button',
        'button',
        'button'
      ]);
      component.unmount();
    });

    describe('#render()', () => {
      const renderers = {
        alpha: {
          hidden: { fieldRenderer: () => null, description: null },
          replaced: {
            fieldRenderer: () => null,
            description: 'Custom description'
          },
          emptied: { fieldRenderer: () => null, description: '' },
          added: {
            fieldRenderer: () => null,
            description: 'Added description'
          },
          unknown: { fieldRenderer: () => null, description: null }
        }
      };

      function editor(
        filteredValues: SettingsEditor.PluginMatch = { kind: 'all' }
      ): JSX.Element {
        return (
          <SettingsFormEditor
            filteredValues={filteredValues}
            hasError={() => void 0}
            onSelect={() => void 0}
            renderers={renderers}
            settings={settings!}
            translator={nullTranslator}
            updateDirtyState={() => void 0}
          />
        );
      }

      beforeEach(async () => {
        connector.schemas['alpha'] = {
          type: 'object',
          description: 'Plugin description',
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
            emptied: {
              type: 'string',
              description: 'Original emptied description',
              default: 'c'
            },
            added: { type: 'string', default: 'd' },
            untouched: {
              type: 'string',
              description: 'Untouched description',
              default: 'e'
            }
          }
        };
        settings = (await registry.load('alpha')) as Settings;
      });

      it('should hide, replace and add descriptions from renderers', () => {
        const component = renderer.create(editor());
        const form = component.root.findByType(FormComponent);
        const properties = form.props.schema.properties;

        expect(properties.hidden).not.toHaveProperty('description');
        expect(properties.replaced.description).toBe('Custom description');
        expect(properties.emptied.description).toBe('');
        expect(properties.added.description).toBe('Added description');
        expect(properties.untouched.description).toBe('Untouched description');
        expect(form.props.schema.description).toBe('Plugin description');
        expect(form.props.fields.hidden).toBe(
          renderers.alpha.hidden.fieldRenderer
        );
        expect(form.props.uiSchema.hidden).toEqual({ 'ui:field': 'hidden' });
        const rendered = JSON.stringify(component.toJSON());
        expect(rendered).not.toContain('Original hidden description');
        expect(rendered).toContain('Custom description');
        component.unmount();
      });

      it('should not mutate the original schema', () => {
        const component = renderer.create(editor());
        expect(settings!.schema.properties!.hidden.description).toBe(
          'Original hidden description'
        );
        expect(settings!.schema.properties!.replaced.description).toBe(
          'Original replaced description'
        );
        component.unmount();
      });

      it('should keep overrides when filtering by search', () => {
        const component = renderer.create(
          editor({
            kind: 'properties',
            matches: [
              { matchedBy: 'key', label: 'replaced', path: ['replaced'] }
            ]
          })
        );
        let form = component.root.findByType(FormComponent);
        expect(Object.keys(form.props.schema.properties)).toEqual(['replaced']);
        expect(form.props.schema.properties.replaced.description).toBe(
          'Custom description'
        );

        component.update(editor());
        form = component.root.findByType(FormComponent);
        expect(form.props.schema.properties.replaced.description).toBe(
          'Custom description'
        );
        expect(form.props.schema.properties.hidden).not.toHaveProperty(
          'description'
        );
        component.unmount();
      });

      it('should apply descriptions from widget-only renderers', () => {
        const component = renderer.create(
          <SettingsFormEditor
            filteredValues={{ kind: 'all' }}
            hasError={() => void 0}
            onSelect={() => void 0}
            renderers={{
              alpha: {
                hidden: { widgetRenderer: () => null, description: null }
              }
            }}
            settings={settings!}
            translator={nullTranslator}
            updateDirtyState={() => void 0}
          />
        );
        const form = component.root.findByType(FormComponent);
        expect(form.props.schema.properties.hidden).not.toHaveProperty(
          'description'
        );
        expect(form.props.uiSchema.hidden).toBeUndefined();
        component.unmount();
      });
    });

    describe('#reset()', () => {
      let component: renderer.ReactTestRenderer;

      beforeEach(async () => {
        connector.schemas['alpha'] = {
          type: 'object',
          properties: { keyA: { type: 'string', default: 'A' } }
        };
        settings = (await registry.load('alpha')) as Settings;
        await settings.set('keyA', 'user-modified');
        component = renderer.create(
          <SettingsFormEditor
            filteredValues={{ kind: 'all' }}
            hasError={() => void 0}
            onSelect={() => void 0}
            renderers={{}}
            settings={settings}
            translator={nullTranslator}
            updateDirtyState={() => void 0}
          />
        );
      });

      afterEach(() => {
        component.unmount();
      });

      async function clickRestore(answer: () => Promise<void>): Promise<void> {
        const button = component.root.findByProps({
          className: 'jp-RestoreButton'
        });
        const reset = button.props.onClick({ stopPropagation: () => void 0 });
        await answer();
        await act(() => reset);
      }

      it('should restore the defaults once the dialog is accepted', async () => {
        await clickRestore(dangerDialog);
        expect(settings!.user).toEqual({});
      });

      it('should keep the user settings when the dialog is dismissed', async () => {
        await clickRestore(dismissDialog);
        expect(settings!.user).toEqual({ keyA: 'user-modified' });
      });
    });
  });
});
