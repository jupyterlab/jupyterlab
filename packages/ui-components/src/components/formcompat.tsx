/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import { getDefaultRegistry } from '@rjsf/core';
import type {
  BaseInputTemplateProps,
  ErrorSchema,
  FieldPathId,
  FieldPathList,
  FieldProps,
  Registry
} from '@rjsf/utils';
import { ID_KEY } from '@rjsf/utils';
import React from 'react';

/**
 * The props of a field, a widget or a template that the deprecated props are
 * made from.
 */
interface ICurrentProps {
  childFieldPathId?: FieldPathId;
  fieldPathId?: FieldPathId;
  id?: string;
  onChange?: FieldProps['onChange'];
  registry?: Registry;
}

type FormElement = React.ComponentType<ICurrentProps>;

const { fields, templates, widgets } = getDefaultRegistry();

const DEFAULT_COMPONENTS = new Set<unknown>(
  [fields, templates, widgets].flatMap(components => Object.values(components))
);

/**
 * The wrapper of each custom component. React mounts a component again when its
 * wrapper changes.
 */
const wrappers = new WeakMap<object, FormElement>();

/**
 * Give the custom components in the props of a form the `formContext`,
 * `idSchema.$id` and `onChange(value)` of version 5 of react-jsonschema-form.
 * A component that uses one of them logs a deprecation warning.
 */
export function supportDeprecatedProps<T extends object>(formProps: T): T {
  return mapValues(formProps, (value, key) => {
    if (!isObject(value)) {
      return value;
    }
    switch (key) {
      case 'fields':
        // `SchemaField` compares its props, and so reads the deprecated ones.
        return mapValues(value, (field, name) =>
          name === 'SchemaField' ? field : wrapComponent(field)
        );
      case 'templates':
      case 'widgets':
        return mapValues(value, wrapComponent);
      case 'uiSchema':
        return wrapUiSchema(value);
      default:
        return value;
    }
  });
}

/**
 * The default input template, without the deprecated `formContext` that a
 * custom widget can pass on. The default one adds unknown props to the DOM.
 */
export function InputTemplate(props: BaseInputTemplateProps): JSX.Element {
  const inputProps = { ...props };
  delete inputProps.formContext;
  return <templates.BaseInputTemplate {...inputProps} />;
}

/**
 * Wrap the components in a uiSchema: its fields, widgets and templates.
 */
function wrapUiSchema(
  uiSchema: object,
  wrapped = new Map<object, object>()
): object {
  const known = wrapped.get(uiSchema);
  if (known) {
    return known;
  }
  // A uiSchema can contain itself.
  wrapped.set(uiSchema, uiSchema);

  const wrapOption = (value: unknown, name: string) =>
    /^(?:field|widget|\w+Template)$/.test(name) ? wrapComponent(value) : value;

  const result = mapValues(uiSchema, (value, key) => {
    if (key === 'ui:options' && isObject(value)) {
      return mapValues(value, wrapOption);
    }
    if (key.startsWith('ui:')) {
      return wrapOption(value, key.slice('ui:'.length));
    }
    return isObject(value) ? wrapUiSchema(value, wrapped) : value;
  });
  wrapped.set(uiSchema, result);
  return result;
}

function wrapComponent(component: unknown): unknown {
  if (!isComponent(component) || DEFAULT_COMPONENTS.has(component)) {
    return component;
  }
  let wrapper = wrappers.get(component);
  if (!wrapper) {
    wrapper = createWrapper(component);
    wrappers.set(component, wrapper);
    // A field can pass the components of its registry to another form.
    wrappers.set(wrapper, wrapper);
  }
  return wrapper;
}

function createWrapper(Component: FormElement): FormElement {
  const warned = new Set<string>();

  const Wrapper: FormElement = props => {
    const { childFieldPathId, onChange, registry } = props;
    // With `anyOf` or `oneOf`, only `childFieldPathId` matches the form data.
    const fieldPathId = childFieldPathId ?? props.fieldPathId;
    const pathProp = `props.${childFieldPathId ? 'childFieldPathId' : 'fieldPathId'}`;
    const id = fieldPathId?.[ID_KEY] ?? props.id;
    const currentContext: unknown = registry?.formContext;

    const warn = (deprecated: string, replacement: string) => {
      if (!warned.has(deprecated)) {
        warned.add(deprecated);
        console.warn(
          `Deprecated: the form component of '${id}' uses '${deprecated}', which is deprecated since JupyterLab 4.8. Use '${replacement}' instead.`
        );
      }
    };

    const formContext = React.useMemo(
      () =>
        // The methods of other objects can fail when they run on a proxy.
        isPlainObject(currentContext)
          ? new Proxy(currentContext, {
              get: (target, key) => {
                if (typeof key === 'string' && !(key in Object.prototype)) {
                  warn('props.formContext', 'props.registry.formContext');
                }
                return Reflect.get(target, key);
              }
            })
          : currentContext,
      [currentContext]
    );

    const idSchema = React.useMemo(
      () =>
        Object.defineProperty({}, ID_KEY, {
          get: () => {
            warn('props.idSchema.$id', `${pathProp}.$id`);
            return id;
          }
        }),
      [id, pathProp]
    );

    const onFieldChange = React.useCallback(
      (
        value: unknown,
        pathOrErrors?: FieldPathList | ErrorSchema,
        errorsOrId?: ErrorSchema | string,
        changedId?: string
      ) => {
        if (Array.isArray(pathOrErrors)) {
          onChange?.(
            value,
            pathOrErrors,
            errorsOrId as ErrorSchema | undefined,
            changedId
          );
          return;
        }
        warn(
          'props.onChange(value)',
          `props.onChange(value, ${pathProp}.path)`
        );
        onChange?.(
          value,
          fieldPathId?.path ?? [],
          pathOrErrors,
          errorsOrId as string | undefined
        );
      },
      [onChange, fieldPathId, pathProp]
    );

    const deprecatedProps = {
      formContext,
      // A widget gets no path, and its `onChange` is the one of version 5.
      ...(fieldPathId && { idSchema }),
      ...(fieldPathId && onChange && { onChange: onFieldChange })
    };
    return <Component {...props} {...deprecatedProps} />;
  };

  Wrapper.displayName = Component.displayName ?? Component.name;
  if (Component.defaultProps) {
    // The form reads the default options of a widget from its component.
    Wrapper.defaultProps = Component.defaultProps;
  }
  return Wrapper;
}

/**
 * Map the values of an object or array, which is returned as is when no value
 * changes.
 */
function mapValues<T extends object>(
  source: T,
  map: (value: unknown, key: string) => unknown
): T {
  const changes = Object.entries(source)
    .map(([key, value]) => ({ key, value, mapped: map(value, key) }))
    .filter(({ value, mapped }) => value !== mapped)
    .map(({ key, mapped }) => [key, mapped]);
  if (changes.length === 0) {
    return source;
  }
  const copy = Array.isArray(source) ? [...source] : { ...source };
  return Object.assign(copy, Object.fromEntries(changes)) as T;
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isPlainObject(value: unknown): value is object {
  return isObject(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function isComponent(value: unknown): value is FormElement {
  // The components made with `React.memo` or `React.forwardRef` are objects.
  return (
    typeof value === 'function' ||
    (isObject(value) && '$$typeof' in value && !React.isValidElement(value))
  );
}
