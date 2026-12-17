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

class RecordingConnector extends TestConnector {
  readonly saveRequests: string[] = [];

  async save(id: string, raw: string): Promise<void> {
    this.saveRequests.push(raw);
    return super.save(id, raw);
  }
}

function createChangeEvent(
  formData: ReadonlyPartialJSONObject,
  errors: IChangeEvent['errors'] = []
): IChangeEvent<ReadonlyPartialJSONObject> {
  return {
    errors,
    formData
  } as unknown as IChangeEvent<ReadonlyPartialJSONObject>;
}

/**
 * Advance fake timers, letting promises settle in between.
 */
function advanceTimersAsync(ms: number): Promise<void> {
  // `@types/jest` 29.4 lacks this Jest 29.5 method.
  return (
    jest as unknown as { advanceTimersByTimeAsync(ms: number): Promise<void> }
  ).advanceTimersByTimeAsync(ms);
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
    let toolbarForm: renderer.ReactTestRenderer | null = null;

    beforeAll(() => {
      connector = new TestConnector();
    });

    beforeEach(() => {
      registry = new SettingRegistry({ connector });
    });

    afterEach(async () => {
      toolbarForm?.unmount();
      toolbarForm = null;
      jest.useRealTimers();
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

    /**
     * Render a form for toolbar items that the registry sorts by rank, as the
     * toolbar transform in `@jupyterlab/apputils` does.
     */
    async function renderSortedToolbar() {
      jest.useFakeTimers();
      const id = 'alpha';
      connector.schemas[id] = {
        type: 'object',
        'jupyter.lab.transform': true,
        properties: {
          toolbar: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                rank: { type: 'number', minimum: 0 }
              }
            },
            default: [
              { name: 'itemA', rank: 10 },
              { name: 'itemB', rank: 20 }
            ]
          }
        }
      };
      registry.transform(id, {
        compose: plugin => {
          const items = plugin.data.composite
            .toolbar as ISettingRegistry.IToolbarItem[];
          plugin.data.composite.toolbar = [...items].sort(
            (a, b) => (a.rank ?? 0) - (b.rank ?? 0)
          );
          return plugin;
        }
      });
      settings = (await registry.load(id)) as Settings;
      const save = jest.spyOn(settings, 'save');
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
      toolbarForm = component;
      const wrapper = component.root.findByProps({
        className: 'jp-SettingsFormWrapper'
      });
      const node = document.createElement('div');
      const editedInput = node.appendChild(document.createElement('input'));
      editedInput.id = `jp-SettingsEditor-${id}_toolbar_1_rank`;
      const form = () => component.root.findByType(FormComponent);

      return {
        save,
        focus: () => act(() => wrapper.props.onFocus()),
        blur: (relatedTarget: Node | null) =>
          act(() =>
            wrapper.props.onBlur({ currentTarget: node, relatedTarget })
          ),
        edit: (
          toolbar: ISettingRegistry.IToolbarItem[],
          errors: IChangeEvent['errors'] = []
        ) =>
          act(() =>
            form().props.onChange(createChangeEvent({ toolbar }, errors))
          ),
        pressEnter: (isComposing = false) =>
          act(async () => {
            wrapper.props.onKeyDown({
              key: 'Enter',
              keyCode: isComposing ? 229 : 13,
              nativeEvent: { isComposing },
              target: editedInput
            });
            await advanceTimersAsync(0);
          }),
        names: () =>
          (
            form().props.formData.toolbar as ISettingRegistry.IToolbarItem[]
          ).map(item => item.name),
        editedInput
      };
    }

    it('should not reorder array items until focus leaves the form', async () => {
      const { save, focus, blur, edit, names, editedInput } =
        await renderSortedToolbar();
      await focus();
      await edit([
        { name: 'itemA', rank: 10 },
        { name: 'itemB', rank: 5 }
      ]);
      await act(() => advanceTimersAsync(500));

      expect(save).toHaveBeenCalledTimes(1);
      expect(names()).toEqual(['itemA', 'itemB']);

      await blur(editedInput);
      expect(names()).toEqual(['itemA', 'itemB']);

      await blur(null);
      expect(names()).toEqual(['itemB', 'itemA']);
    });

    it('should save and reorder array items on Enter, keeping focus on the edited item', async () => {
      const { save, focus, edit, pressEnter, names } =
        await renderSortedToolbar();
      const movedInput = document.body.appendChild(
        document.createElement('input')
      );
      movedInput.id = 'jp-SettingsEditor-alpha_toolbar_0_rank';
      try {
        await focus();
        await edit([
          { name: 'itemA', rank: 10 },
          { name: 'itemB', rank: 5 }
        ]);
        await pressEnter();

        expect(save).toHaveBeenCalledTimes(1);
        expect(names()).toEqual(['itemB', 'itemA']);

        await act(() => advanceTimersAsync(500));
        expect(save).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(movedInput);
      } finally {
        movedInput.remove();
      }
    });

    it('should not reorder array items edited again after Enter', async () => {
      const { focus, edit, pressEnter, names } = await renderSortedToolbar();
      await focus();
      await edit([
        { name: 'itemA', rank: 10 },
        { name: 'itemB', rank: 30 }
      ]);
      await pressEnter();
      await edit([
        { name: 'itemA', rank: 10 },
        { name: 'itemB', rank: 5 }
      ]);
      await act(() => advanceTimersAsync(500));

      expect(names()).toEqual(['itemA', 'itemB']);
    });

    it('should ignore Enter during IME composition', async () => {
      const { save, focus, edit, pressEnter } = await renderSortedToolbar();
      await focus();
      await edit([
        { name: 'itemA', rank: 10 },
        { name: 'itemB', rank: 5 }
      ]);
      await pressEnter(true);

      expect(save).not.toHaveBeenCalled();
    });

    it('should not save on Enter when the form has errors', async () => {
      const { save, focus, edit, pressEnter } = await renderSortedToolbar();
      await focus();
      await edit(
        [
          { name: 'itemA', rank: 10 },
          { name: 'itemB', rank: -5 }
        ],
        [{ stack: 'must be >= 0' }]
      );
      await pressEnter();
      await act(() => advanceTimersAsync(500));

      expect(save).not.toHaveBeenCalled();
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
