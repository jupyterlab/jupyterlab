// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IFormComponentProps } from '@jupyterlab/ui-components';
import { FormComponent } from '@jupyterlab/ui-components';
import type {
  Field,
  FieldPathId,
  FieldProps,
  ObjectFieldTemplateProps,
  RJSFSchema,
  UiSchema,
  ValidatorType,
  Widget,
  WidgetProps
} from '@rjsf/utils';
import React from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

/**
 * The props of version 5 of react-jsonschema-form that version 6 removed or
 * changed.
 */
interface IVersion5Props {
  formContext?: Record<string, unknown>;
  idSchema?: Pick<FieldPathId, '$id'>;
  onChange: (value: unknown, errors?: object, id?: string) => void;
}

const validator: ValidatorType = {
  isValid: () => true,
  rawValidation: () => ({}),
  validateFormData: () => ({ errors: [], errorSchema: {} })
};

const schema: RJSFSchema = {
  type: 'object',
  properties: { name: { type: 'string' } }
};

describe('@jupyterlab/ui-components', () => {
  describe('FormComponent', () => {
    let host: HTMLElement;
    let root: Root;
    let warn: jest.SpyInstance;
    let onChange: jest.Mock;
    // The props that the custom component got when it last rendered.
    let received: IVersion5Props;

    const field = ((props: IVersion5Props) => {
      received = props;
      return (
        <span id={props.idSchema?.$id}>{`${props.formContext?.greeting}`}</span>
      );
    }) as unknown as Field;

    const render = (props: Partial<IFormComponentProps>) =>
      act(() =>
        root.render(
          <FormComponent
            schema={schema}
            validator={validator}
            formData={{ name: 'old' }}
            formContext={{ greeting: 'hello' }}
            idPrefix="form"
            onChange={onChange}
            {...props}
          />
        )
      );

    beforeAll(() => {
      Object.assign(window, { IS_REACT_ACT_ENVIRONMENT: true });
    });

    beforeEach(() => {
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
      onChange = jest.fn();
      warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      act(() => root.unmount());
      host.remove();
      warn.mockRestore();
    });

    it('should pass `formContext` and `idSchema.$id` to a custom field', () => {
      render({ fields: { custom: field }, uiSchema: customField('custom') });
      expect(host.querySelector('span#form_name')?.textContent).toBe('hello');
    });

    it.each<[string, RJSFSchema, UiSchema, object, object]>([
      [
        'a property',
        { type: 'string' },
        { 'ui:field': 'custom' },
        { key: 'old', other: 1 },
        { key: 'new', other: 1 }
      ],
      [
        'an array item',
        { type: 'array', items: { type: 'string' } },
        { items: { 'ui:field': 'custom' } },
        { key: ['old'] },
        { key: ['new'] }
      ],
      [
        'a property with options',
        { anyOf: [{ type: 'string' }, { type: 'number' }] },
        { 'ui:field': 'custom' },
        { key: 'old' },
        { key: 'new' }
      ]
    ])(
      'should set the value of %s when `onChange` gets no path',
      (_, property, uiSchema, formData, expected) => {
        render({
          fields: { custom: field },
          schema: { type: 'object', properties: { key: property } },
          uiSchema: { key: uiSchema },
          formData: formData as IFormComponentProps['formData']
        });
        expect(() => act(() => received.onChange('new'))).not.toThrow();
        expect(onChange.mock.lastCall?.[0].formData).toEqual(expected);
      }
    );

    it('should pass on the id that a custom field reports with a change', () => {
      render({ fields: { custom: field }, uiSchema: customField('custom') });
      act(() => received.onChange('new', undefined, 'my-id'));
      expect(onChange.mock.lastCall?.[1]).toBe('my-id');
    });

    it('should warn once about each deprecated prop that a field uses', () => {
      const props = {
        // A new component, as the warnings are given once per component.
        fields: {
          custom: ((props: IVersion5Props) =>
            (field as React.FC<IVersion5Props>)(props)) as unknown as Field
        },
        uiSchema: customField('custom')
      };
      render(props);
      act(() => received.onChange('new'));
      render({ ...props, formContext: { greeting: 'bye' } });
      act(() => received.onChange('newer'));

      const messages = warn.mock.calls.map(([message]) => message);
      expect(messages).toHaveLength(3);
      expect(messages).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/form_name.*props\.registry\.formContext/),
          expect.stringMatching(/form_name.*props\.fieldPathId\.\$id/),
          expect.stringMatching(/form_name.*props\.fieldPathId\.path/)
        ])
      );
    });

    it('should not warn about a field that uses the props of version 6', () => {
      const current: Field = (props: FieldProps) => {
        const { StringField } = props.registry.fields;
        return (
          <>
            <StringField {...props} />
            <button
              id={props.fieldPathId.$id}
              onClick={() => props.onChange('new', props.fieldPathId.path)}
            >
              {props.registry.formContext.greeting}
            </button>
          </>
        );
      };
      render({ fields: { current }, uiSchema: customField('current') });
      const button = host.querySelector('button');
      act(() => button?.click());
      expect(button?.textContent).toBe('hello');
      expect(onChange.mock.lastCall?.[0].formData).toEqual({ name: 'new' });
      expect(warn).not.toHaveBeenCalled();
    });

    it('should pass `formContext` to a custom widget', () => {
      const widget = ((props: WidgetProps) => (
        <span id={props.id}>
          {`${props.formContext?.greeting} ${props.options.punctuation}`}
        </span>
      )) as Widget;
      widget.defaultProps = { options: { punctuation: '!' } };
      render({
        widgets: { custom: widget },
        uiSchema: { name: { 'ui:widget': 'custom' } }
      });
      expect(host.querySelector('#form_name')?.textContent).toBe('hello !');
      expect(warn.mock.calls).toEqual([
        [expect.stringContaining('props.registry.formContext')]
      ]);
    });

    it('should not add `formContext` to the input of a built-in widget', () => {
      const widget: Widget = (props: WidgetProps) => {
        const { TextWidget } = props.registry.widgets;
        return <TextWidget {...props} />;
      };
      render({
        widgets: { custom: widget },
        uiSchema: { name: { 'ui:widget': 'custom' } }
      });
      const input = host.querySelector('input#form_name');
      expect(input?.getAttribute('value')).toBe('old');
      expect(input?.hasAttribute('formcontext')).toBe(false);
    });

    it('should pass `formContext` and `idSchema.$id` to a template', () => {
      const ObjectFieldTemplate = (props: ObjectFieldTemplateProps) => {
        const { formContext, idSchema } = props as unknown as IVersion5Props;
        return <div id={idSchema?.$id}>{`${formContext?.greeting}`}</div>;
      };
      render({ templates: { ObjectFieldTemplate } });
      expect(host.querySelector('div#form')?.textContent).toBe('hello');
    });

    it.each<[string, UiSchema]>([
      ['ui:field', { 'ui:field': field }],
      ['ui:options', { 'ui:options': { field } }]
    ])('should support a field component in `%s`', (_, options) => {
      const items = { type: 'string' } as const;
      render({
        schema: {
          type: 'object',
          properties: { name: items, list: { type: 'array', items } }
        },
        uiSchema: { name: options, list: { items: options } },
        formData: { name: 'a', list: ['b'] }
      });
      const ids = Array.from(host.querySelectorAll('span'), node => node.id);
      expect(ids).toEqual(['form_name', 'form_list_0']);
    });

    it('should keep the state of a custom field when it renders again', () => {
      let count = 0;
      const stateful = (() => {
        const [id] = React.useState(() => ++count);
        return <span>{id}</span>;
      }) as Field;
      const uiSchema = { name: { 'ui:field': stateful } };
      render({ uiSchema });
      render({ uiSchema, formData: { name: 'new' } });
      expect(host.querySelector('span')?.textContent).toBe('1');
    });
  });
});

/**
 * The uiSchema that renders the `name` property with a registered field.
 */
function customField(name: string): UiSchema {
  return { name: { 'ui:field': name } };
}
