/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import { formValidator } from '@jupyterlab/ui-components';
import type { CustomValidator, RJSFSchema } from '@rjsf/utils';
import { getFirstMatchingOption } from '@rjsf/utils';

describe('formValidator', () => {
  describe('#validateFormData()', () => {
    it('should report a type error once, at the property', () => {
      const schema: RJSFSchema = {
        type: 'object',
        properties: { size: { type: 'number' } }
      };

      const { errors } = formValidator.validateFormData(
        { size: 'big' },
        schema
      );

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        name: 'type',
        property: '.size',
        message: 'Instance type "string" is invalid. Expected "number".'
      });
    });

    it('should report an unknown property once, by name', () => {
      const schema: RJSFSchema = {
        type: 'object',
        properties: { size: { type: 'number' } },
        additionalProperties: false
      };

      const { errors } = formValidator.validateFormData(
        { size: 1, colour: 'red' },
        schema
      );

      expect(errors).toHaveLength(1);
      expect(errors[0].name).toBe('additionalProperties');
      expect(errors[0].message).toContain('"colour"');
    });

    it('should add the errors from customValidate to the schema errors', () => {
      const schema: RJSFSchema = {
        type: 'object',
        properties: { name: { type: 'string' }, size: { type: 'number' } }
      };
      const customValidate: CustomValidator = (formData, errors) => {
        errors.name?.addError('Name is taken');
        return errors;
      };

      const { errors, errorSchema } = formValidator.validateFormData(
        { name: 'default', size: 'big' },
        schema,
        customValidate
      );

      expect(errors.map(error => [error.property, error.message])).toEqual([
        ['.size', 'Instance type "string" is invalid. Expected "number".'],
        ['.name', 'Name is taken']
      ]);
      expect(errorSchema.name?.__errors).toEqual(['Name is taken']);
    });
  });

  describe('#isValid()', () => {
    it('should pick the oneOf option that matches the data', () => {
      const rootSchema: RJSFSchema = {
        definitions: {
          path: {
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
            additionalProperties: false
          },
          url: {
            type: 'object',
            properties: { url: { type: 'string', format: 'uri' } },
            required: ['url'],
            additionalProperties: false
          }
        },
        oneOf: [{ $ref: '#/definitions/path' }, { $ref: '#/definitions/url' }]
      };
      const options = rootSchema.oneOf as RJSFSchema[];

      expect(
        getFirstMatchingOption(
          formValidator,
          { path: 'notebooks' },
          options,
          rootSchema
        )
      ).toBe(0);
      expect(
        getFirstMatchingOption(
          formValidator,
          { url: 'https://jupyter.org' },
          options,
          rootSchema
        )
      ).toBe(1);
    });
  });
});
