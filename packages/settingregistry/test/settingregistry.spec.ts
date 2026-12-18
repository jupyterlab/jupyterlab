// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { ISettingRegistry } from '@jupyterlab/settingregistry';
import {
  DefaultSchemaValidator,
  SettingRegistry,
  Settings
} from '@jupyterlab/settingregistry';
import { StateDB } from '@jupyterlab/statedb';
import { signalToPromise } from '@jupyterlab/testing';
import type { JSONObject } from '@lumino/coreutils';
import * as json5 from 'json5';

class TestConnector extends StateDB {
  schemas: { [key: string]: ISettingRegistry.ISchema } = {};

  async fetch(id: string): Promise<ISettingRegistry.IPlugin | undefined> {
    const fetched = await super.fetch(id);
    if (!fetched && !this.schemas[id]) {
      return undefined;
    }

    const schema: ISettingRegistry.ISchema = this.schemas[id] || {
      type: 'object'
    };
    const composite = {};
    const user = {};
    const raw = (fetched as string) || '{ }';
    const version = 'test';
    return { id, data: { composite, user }, raw, schema, version };
  }

  async list(): Promise<any> {
    return Promise.reject('list method not implemented');
  }
}

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(value => {
    resolve = value;
  });
  return { promise, resolve };
}

class SaveRaceConnector extends TestConnector {
  constructor(options: { blockSecondSaveFetch?: boolean } = {}) {
    super();
    this._blockSecondSaveFetch = options.blockSecondSaveFetch ?? false;
  }

  readonly saveRequests: string[] = [];

  get firstSaveFetchStarted(): Promise<void> {
    return this._firstSaveFetchStarted.promise;
  }

  get secondSaveFetchStarted(): Promise<void> {
    return this._secondSaveFetchStarted.promise;
  }

  releaseFirstSaveFetch(): void {
    this._firstSaveFetchRelease.resolve(undefined);
  }

  releaseSecondSaveFetch(): void {
    this._secondSaveFetchRelease.resolve(undefined);
  }

  async fetch(id: string): Promise<ISettingRegistry.IPlugin | undefined> {
    this._fetchCount += 1;

    if (this._fetchCount === 2) {
      this._firstSaveFetchStarted.resolve(undefined);
      await this._firstSaveFetchRelease.promise;
    }

    if (this._blockSecondSaveFetch && this._fetchCount === 3) {
      this._secondSaveFetchStarted.resolve(undefined);
      await this._secondSaveFetchRelease.promise;
    }

    return super.fetch(id);
  }

  async save(id: string, raw: string): Promise<void> {
    this.saveRequests.push(raw);
    return super.save(id, raw);
  }

  private _fetchCount = 0;
  private _blockSecondSaveFetch = false;
  private _firstSaveFetchRelease = createDeferred<void>();
  private _firstSaveFetchStarted = createDeferred<void>();
  private _secondSaveFetchRelease = createDeferred<void>();
  private _secondSaveFetchStarted = createDeferred<void>();
}

describe('@jupyterlab/settingregistry', () => {
  describe('DefaultSchemaValidator', () => {
    describe('#constructor()', () => {
      it('should create a new schema validator', () => {
        const validator = new DefaultSchemaValidator();

        expect(validator).toBeInstanceOf(DefaultSchemaValidator);
      });
    });

    describe('#validateData()', () => {
      it('should validate data against a schema', () => {
        const id = 'foo';
        const validator = new DefaultSchemaValidator();
        const schema: ISettingRegistry.ISchema = {
          additionalProperties: false,
          properties: {
            bar: { type: 'string' }
          },
          type: 'object'
        };
        const composite = {};
        const user = {};
        const raw = '{ "bar": "baz" }';
        const version = 'test';
        const plugin = { id, data: { composite, user }, raw, schema, version };
        const errors = validator.validateData(plugin);

        expect(errors).toBe(null);
      });

      it('should return errors if the data fails to validate', () => {
        const id = 'foo';
        const validator = new DefaultSchemaValidator();
        const schema: ISettingRegistry.ISchema = {
          additionalProperties: false,
          properties: {
            bar: { type: 'string' }
          },
          type: 'object'
        };
        const composite = {};
        const user = {};
        const raw = '{ "baz": "qux" }';
        const version = 'test';
        const plugin = { id, data: { composite, user }, raw, schema, version };
        const errors = validator.validateData(plugin);

        expect(errors).not.toBe(null);
      });

      it('should populate the composite data', () => {
        const id = 'foo';
        const validator = new DefaultSchemaValidator();
        const schema: ISettingRegistry.ISchema = {
          additionalProperties: false,
          properties: {
            bar: { type: 'string', default: 'baz' }
          },
          type: 'object'
        };
        const composite = {} as JSONObject;
        const user = {} as JSONObject;
        const raw = '{ }';
        const version = 'test';
        const plugin = { id, data: { composite, user }, raw, schema, version };
        const errors = validator.validateData(plugin);

        expect(errors).toBe(null);
        expect(plugin.data.user.bar).toBeUndefined();
        expect(plugin.data.composite.bar).toBe(schema.properties!.bar.default);
      });

      it('should accept a plugin ID that is not a valid schema URI', () => {
        const id = 'my_extension:plugin';
        const validator = new DefaultSchemaValidator();
        const schema: ISettingRegistry.ISchema = {
          additionalProperties: false,
          properties: {
            bar: { type: 'string' }
          },
          type: 'object'
        };
        const composite = {} as JSONObject;
        const user = {} as JSONObject;
        const raw = '{ "bar": "baz" }';
        const version = 'test';
        const plugin = { id, data: { composite, user }, raw, schema, version };

        expect(() => validator.validateData(plugin)).not.toThrow();
        expect(plugin.data.composite.bar).toBe('baz');
      });

      const validate = (schema: ISettingRegistry.ISchema, raw: string) => {
        const data = { composite: {}, user: {} };
        const plugin = { id: 'foo', data, raw, schema, version: 'test' };
        const errors = new DefaultSchemaValidator().validateData(plugin);
        return { errors, ...plugin.data };
      };

      it('should fill defaults in nested objects', () => {
        const { errors, composite } = validate(
          {
            type: 'object',
            properties: {
              created: {
                type: 'object',
                default: {},
                properties: { a: { default: 1 } }
              },
              given: { type: 'object', properties: { b: { default: 2 } } }
            }
          },
          '{ "given": {} }'
        );

        expect(errors).toBe(null);
        expect(composite).toEqual({ created: { a: 1 }, given: { b: 2 } });
      });

      it('should fill defaults through `$ref` and `allOf`', () => {
        const { errors, composite } = validate(
          {
            type: 'object',
            definitions: {
              item: { type: 'object', properties: { a: { default: 1 } } }
            },
            properties: {
              referenced: { $ref: '#/definitions/item', default: {} }
            },
            allOf: [{ properties: { combined: { default: 2 } } }]
          },
          '{}'
        );

        expect(errors).toBe(null);
        expect(composite).toEqual({ referenced: { a: 1 }, combined: 2 });
      });

      it('should fill defaults in `additionalProperties` and `patternProperties`', () => {
        const { errors, composite } = validate(
          {
            type: 'object',
            patternProperties: {
              '^x-': { type: 'object', properties: { a: { default: 1 } } }
            },
            additionalProperties: {
              type: 'object',
              properties: { b: { default: 2 } }
            }
          },
          '{ "x-one": {}, "other": {} }'
        );

        expect(errors).toBe(null);
        expect(composite).toEqual({ 'x-one': { a: 1 }, other: { b: 2 } });
      });

      it('should fill defaults in tuple `items`', () => {
        const { errors, composite } = validate(
          {
            type: 'object',
            properties: {
              tuple: {
                type: 'array',
                items: [
                  { default: 1 },
                  {
                    type: 'object',
                    default: {},
                    properties: { a: { default: 2 } }
                  }
                ],
                additionalItems: { properties: { b: { default: 3 } } }
              }
            }
          },
          '{ "tuple": [0, {}, {}] }'
        );

        expect(errors).toBe(null);
        expect(composite).toEqual({ tuple: [0, { a: 2 }, { b: 3 }] });
      });

      it('should not fill defaults in `oneOf` or `anyOf`', () => {
        const { errors, composite } = validate(
          {
            type: 'object',
            oneOf: [{ properties: { a: { default: 1 } } }],
            anyOf: [{ properties: { b: { default: 2 } } }]
          },
          '{}'
        );

        expect(errors).toBe(null);
        expect(composite).toEqual({});
      });

      it('should not change the user data or the schema', () => {
        const schema: ISettingRegistry.ISchema = {
          type: 'object',
          properties: {
            nested: {
              type: 'object',
              default: {},
              properties: { a: { default: 1 } }
            }
          }
        };
        const original = JSON.parse(JSON.stringify(schema));
        const { errors, composite, user } = validate(schema, '{ "b": 2 }');

        expect(errors).toBe(null);
        expect(user).toEqual({ b: 2 });
        expect(composite).toEqual({ b: 2, nested: { a: 1 } });
        expect(schema).toEqual(original);
        expect(Object.getOwnPropertyNames(schema)).toEqual(Object.keys(schema));
        expect(schema.properties!.nested.default).toEqual({});
      });

      it('should report a type error once, without the errors around it', () => {
        const { errors } = validate(
          { type: 'object', properties: { bar: { type: 'string' } } },
          '{ "bar": 1 }'
        );

        expect(errors).toEqual([
          {
            instancePath: '/bar',
            keyword: 'type',
            message: 'Instance type "number" is invalid. Expected "string".',
            schemaPath: '#/properties/bar/type'
          }
        ]);
      });

      it('should name a nested unknown property in `params.additionalProperty`', () => {
        const { errors } = validate(
          {
            type: 'object',
            properties: {
              outer: {
                type: 'object',
                properties: { known: { type: 'string' } },
                additionalProperties: false
              }
            }
          },
          '{ "outer": { "known": "a", "unknown/key": 1 } }'
        );

        expect(errors).toEqual([
          {
            instancePath: '/outer',
            keyword: 'additionalProperties',
            message:
              'Property "unknown/key" does not match additional properties schema.',
            params: { additionalProperty: 'unknown/key' },
            schemaPath: '#/properties/outer/additionalProperties'
          }
        ]);
      });

      it('should report a missing required property', () => {
        const { errors } = validate(
          { type: 'object', required: ['bar'] },
          '{}'
        );

        expect(errors).toEqual([
          {
            instancePath: '',
            keyword: 'required',
            message: 'Instance does not have required property "bar".',
            schemaPath: '#/required'
          }
        ]);
      });

      it('should report an error reached through `$ref`', () => {
        const { errors } = validate(
          {
            type: 'object',
            definitions: {
              item: {
                type: 'object',
                properties: { count: { type: 'number' } }
              }
            },
            properties: { item: { $ref: '#/definitions/item' } }
          },
          '{ "item": { "count": "one" } }'
        );

        expect(errors).toEqual([
          {
            instancePath: '/item/count',
            keyword: 'type',
            message: 'Instance type "string" is invalid. Expected "number".',
            schemaPath: '#/properties/item/$ref/properties/count/type'
          }
        ]);
      });

      it('should return errors for a schema that is not a valid JSON schema', () => {
        const { errors } = validate(
          { type: 'object', properties: { bar: { minimum: 'one' } } },
          '{}'
        );

        expect(errors).toEqual([
          {
            instancePath: '/properties/bar/minimum',
            keyword: 'type',
            message: 'Instance type "string" is invalid. Expected "number".',
            schemaPath:
              '#/properties/properties/additionalProperties/$ref/properties/minimum/type'
          }
        ]);
      });

      it('should ignore `format`', () => {
        const { errors } = validate(
          {
            type: 'object',
            properties: { email: { type: 'string', format: 'email' } }
          },
          '{ "email": "not an email" }'
        );

        expect(errors).toBe(null);
      });

      it('should keep a property named `format`', () => {
        const schema: ISettingRegistry.ISchema = {
          type: 'object',
          properties: { format: { type: 'string' } },
          additionalProperties: false
        };

        expect(validate(schema, '{ "format": "a" }').errors).toBe(null);
        expect(validate(schema, '{ "format": 1 }').errors).toEqual([
          {
            instancePath: '/format',
            keyword: 'type',
            message: 'Instance type "number" is invalid. Expected "string".',
            schemaPath: '#/properties/format/type'
          }
        ]);
      });
    });
  });

  describe('SettingRegistry', () => {
    const connector = new TestConnector();
    const timeout = 500;
    let registry: SettingRegistry;

    afterEach(() => {
      connector.schemas = {};
      return connector.clear();
    });

    beforeEach(() => {
      registry = new SettingRegistry({ connector, timeout });
    });

    describe('#constructor()', () => {
      it('should create a new setting registry', () => {
        expect(registry).toBeInstanceOf(SettingRegistry);
      });
    });

    describe('#pluginChanged', () => {
      it('should emit when a plugin changes', async () => {
        const id = 'foo';
        const key = 'bar';
        const value = 'baz';

        connector.schemas[id] = { type: 'object' };
        let called = false;
        registry.pluginChanged.connect((sender: any, plugin: string) => {
          expect(id).toBe(plugin);
          called = true;
        });
        await registry.load(id);
        await registry.set(id, key, value);
        expect(called).toBe(true);
      });
    });

    describe('#set()', () => {
      it('should preserve queued updates while a previous save is in-flight', async () => {
        const id = 'foo';
        const key = 'enabled';
        const connector = new SaveRaceConnector();
        const registry = new SettingRegistry({ connector, timeout });

        connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: { type: 'boolean' }
          }
        };

        await registry.load(id);

        const firstSave = registry.set(id, key, true);
        await connector.firstSaveFetchStarted;

        const secondSave = registry.set(id, key, false);
        connector.releaseFirstSaveFetch();

        await Promise.all([firstSave, secondSave]);

        expect(connector.saveRequests).toHaveLength(2);
        expect(json5.parse(connector.saveRequests[0])[key]).toBe(true);
        expect(json5.parse(connector.saveRequests[1])[key]).toBe(false);

        const saved = await registry.get(id, key);
        expect(saved.user).toBe(false);

        await connector.clear();
      });
    });

    describe('#upload()', () => {
      it('should not emit stale plugin changes while a newer save is queued', async () => {
        const id = 'foo';
        const key = 'settings';
        const connector = new SaveRaceConnector({
          blockSecondSaveFetch: true
        });
        const registry = new SettingRegistry({ connector, timeout });
        const changed: string[] = [];

        connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: 'object',
              properties: {
                first: { type: 'boolean' },
                second: { type: 'boolean' }
              }
            }
          }
        };

        await registry.load(id);
        registry.pluginChanged.connect((_sender, plugin) => {
          if (plugin === id) {
            changed.push(registry.plugins[id].raw);
          }
        });

        const firstSave = registry.upload(
          id,
          JSON.stringify({ [key]: { first: true } })
        );
        await connector.firstSaveFetchStarted;

        const secondSave = registry.upload(
          id,
          JSON.stringify({ [key]: { first: true, second: true } })
        );
        await Promise.resolve();
        expect(json5.parse(registry.plugins[id].raw)[key]).toEqual({
          first: true,
          second: true
        });
        connector.releaseFirstSaveFetch();

        await connector.secondSaveFetchStarted;
        await firstSave;

        expect(changed).toHaveLength(0);

        connector.releaseSecondSaveFetch();
        await secondSave;

        expect(changed).toHaveLength(1);
        expect(json5.parse(changed[0])[key]).toEqual({
          first: true,
          second: true
        });

        await connector.clear();
      });
    });

    describe('#plugins', () => {
      it('should return a list of registered plugins in registry', async () => {
        const one = 'foo';
        const two = 'bar';

        expect(Object.keys(registry.plugins)).toHaveLength(0);
        connector.schemas[one] = { type: 'object' };
        connector.schemas[two] = { type: 'object' };
        await registry.load(one);
        expect(Object.keys(registry.plugins)).toHaveLength(1);
        await registry.load(two);
        expect(Object.keys(registry.plugins)).toHaveLength(2);
      });
    });

    describe('#get()', () => {
      it('should get a setting item from a loaded plugin', async () => {
        const id = 'foo';
        const key = 'bar';
        const value = 'baz';

        connector.schemas[id] = { type: 'object' };
        await connector.save(id, JSON.stringify({ [key]: value }));
        (await registry.load(id)) as Settings;
        const saved = await registry.get(id, key);
        expect(saved.user).toBe(value);
      });

      it('should get a setting item from a plugin that is not loaded', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';

        connector.schemas[id] = { type: 'object' };
        await connector.save(id, JSON.stringify({ [key]: value }));
        const saved = await registry.get(id, key);
        expect(saved.composite).toBe(value);
      });

      it('should use schema default if user data not available', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';
        const schema: ISettingRegistry.ISchema = (connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: typeof value as ISettingRegistry.Primitive,
              default: value
            }
          }
        });

        const saved = await registry.get(id, key);
        expect(saved.composite).toBe(schema.properties![key].default);
        expect(saved.composite).not.toBe(saved.user);
      });

      it('should let user value override schema default', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';
        const schema: ISettingRegistry.ISchema = (connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: typeof value as ISettingRegistry.Primitive,
              default: 'delta'
            }
          }
        });

        await connector.save(id, JSON.stringify({ [key]: value }));
        const saved = await registry.get(id, key);
        expect(saved.composite).toBe(value);
        expect(saved.user).toBe(value);
        expect(saved.composite).not.toBe(schema.properties![key].default);
        expect(saved.user).not.toBe(schema.properties![key].default);
      });

      it('should reject if a plugin does not exist', async () => {
        let failed = false;
        try {
          await registry.get('foo', 'bar');
        } catch (e) {
          failed = true;
        }
        expect(failed).toBe(true);
      });

      it('should resolve `undefined` if a key does not exist', async () => {
        const id = 'foo';
        const key = 'bar';

        connector.schemas[id] = { type: 'object' };

        const saved = await registry.get(id, key);
        expect(saved.composite).toBeUndefined();
        expect(saved.user).toBeUndefined();
      });
    });

    describe('#load()', () => {
      it(`should resolve a registered plugin's settings`, async () => {
        const id = 'foo';

        expect(Object.keys(registry.plugins)).toHaveLength(0);
        connector.schemas[id] = { type: 'object' };
        const settings = (await registry.load(id)) as Settings;
        expect(settings.id).toBe(id);
      });

      it(`should reject if a plugin transformation times out`, async () => {
        const id = 'foo';
        let failed = false;

        connector.schemas[id] = {
          'jupyter.lab.transform': true,
          type: 'object'
        };

        try {
          await registry.load(id);
        } catch (e) {
          failed = true;
        }
        expect(failed).toBe(true);
      });

      it('should reject if a plugin does not exist', async () => {
        let failed = false;
        try {
          await registry.load('foo');
        } catch (e) {
          failed = true;
        }
        expect(failed).toBe(true);
      });

      it('should load a plugin whose ID is not a valid schema URI', async () => {
        const id = 'my_extension:plugin';

        connector.schemas[id] = { type: 'object' };
        await expect(
          registry.load(id).then(settings => settings.id)
        ).resolves.toBe(id);
      });

      it('should reject with the validator error if a schema fails to register', async () => {
        const id = 'foo';
        const failure = new Error('schema registration failed');
        const failing = new SettingRegistry({
          connector,
          timeout,
          validator: {
            validateData: () => {
              throw failure;
            }
          }
        });

        connector.schemas[id] = { type: 'object' };
        await expect(failing.load(id)).rejects.toBe(failure);
      });
    });

    describe('#reload()', () => {
      it(`should load a registered plugin's settings`, async () => {
        const id = 'foo';

        expect(Object.keys(registry.plugins)).toHaveLength(0);
        connector.schemas[id] = { type: 'object' };
        const settings = await registry.reload(id);
        expect(settings.id).toBe(id);
      });

      it(`should replace a registered plugin's settings`, async () => {
        const id = 'foo';
        const first = 'Foo';
        const second = 'Bar';

        expect(Object.keys(registry.plugins)).toHaveLength(0);
        connector.schemas[id] = { type: 'object', title: first };
        let settings = await registry.reload(id);
        expect(settings.schema.title).toBe(first);
        await Promise.resolve(undefined);
        connector.schemas[id].title = second;
        settings = await registry.reload(id);
        expect(settings.schema.title).toBe(second);
      });

      it('should reject if a plugin does not exist', async () => {
        let failed = false;
        try {
          await registry.reload('foo');
        } catch (e) {
          failed = true;
        }
        expect(failed).toBe(true);
      });
    });

    describe('#transform()', () => {
      it(`should transform a plugin during the fetch phase`, async () => {
        const id = 'foo';
        const version = 'transform-test';

        expect(Object.keys(registry.plugins)).toHaveLength(0);
        connector.schemas[id] = {
          'jupyter.lab.transform': true,
          type: 'object'
        };
        registry.transform(id, {
          fetch: plugin => {
            plugin.version = version;
            return plugin;
          }
        });
        expect((await registry.load(id)).version).toBe(version);
      });

      it(`should transform a plugin during the compose phase`, async () => {
        const id = 'foo';
        const composite = { a: 1 };

        expect(Object.keys(registry.plugins)).toHaveLength(0);
        connector.schemas[id] = {
          'jupyter.lab.transform': true,
          type: 'object'
        };
        registry.transform(id, {
          compose: plugin => {
            plugin.data = { user: plugin.data.user, composite };
            return plugin;
          }
        });
        expect((await registry.load(id)).composite).toEqual(composite);
      });

      it(`should disallow a transform that changes the plugin ID`, async () => {
        const id = 'foo';
        let failed = false;

        expect(Object.keys(registry.plugins)).toHaveLength(0);
        connector.schemas[id] = {
          'jupyter.lab.transform': true,
          type: 'object'
        };
        registry.transform(id, {
          compose: plugin => {
            plugin.id = 'bar';
            return plugin;
          }
        });
        try {
          await registry.load(id);
        } catch (e) {
          failed = true;
        }
        expect(failed).toBe(true);
      });
    });
  });

  describe('reconcileMenus', () => {
    it('should merge menu tree', () => {
      const a: ISettingRegistry.IMenu[] = [
        {
          id: '1',
          items: [{ command: 'a' }]
        },
        {
          id: '2',
          items: [{ command: 'b' }]
        },
        {
          id: '4',
          items: [
            {
              type: 'submenu',
              submenu: {
                id: 'sub',
                items: [{ command: 'sub-1' }]
              }
            }
          ]
        }
      ];
      const b: ISettingRegistry.IMenu[] = [
        {
          id: '2',
          items: [
            { command: 'b', disabled: true },
            { command: 'b', args: { input: 'hello' } },
            { command: 'b', args: { input: 'world' } },
            { command: 'c' }
          ]
        },
        {
          id: '3',
          items: [{ command: 'd' }]
        },
        {
          id: '4',
          items: [
            {
              type: 'submenu',
              submenu: {
                id: 'sub',
                items: [
                  { command: 'sub-1', disabled: true },
                  { command: 'sub-2' }
                ]
              }
            }
          ]
        }
      ];

      const merged = SettingRegistry.reconcileMenus(a, b);
      expect(merged).toHaveLength(4);
      expect(merged[0].id).toEqual('1');
      expect(merged[0].items).toHaveLength(1);
      expect(merged[1].id).toEqual('2');
      expect(merged[1].items).toHaveLength(4);
      expect(merged[1].items![0].command).toEqual('b');
      expect(merged[1].items![0].args).toBeUndefined();
      expect(merged[1].items![0].disabled).toEqual(true);
      expect(merged[1].items![1].command).toEqual('b');
      expect(merged[1].items![1].args?.input).toEqual('hello');
      expect(merged[1].items![2].command).toEqual('b');
      expect(merged[1].items![2].args?.input).toEqual('world');
      expect(merged[2].id).toEqual('4');
      expect(merged[2].items).toHaveLength(1);
      expect(merged[2].items![0].submenu?.items).toHaveLength(2);
      expect(merged[2].items![0].submenu?.items![0].command).toEqual('sub-1');
      expect(merged[2].items![0].submenu?.items![0].disabled).toEqual(true);
      expect(merged[3].id).toEqual('3');
      expect(merged[3].items).toHaveLength(1);
    });

    it('should merge menu tree without adding new items', () => {
      const a: ISettingRegistry.IMenu[] = [
        {
          id: '1',
          items: [{ command: 'a' }]
        },
        {
          id: '2',
          items: [{ command: 'b' }]
        },
        {
          id: '4',
          items: [
            {
              type: 'submenu',
              submenu: {
                id: 'sub',
                items: [{ command: 'sub-1' }]
              }
            }
          ]
        }
      ];
      const b: ISettingRegistry.IMenu[] = [
        {
          id: '2',
          items: [
            { command: 'b', disabled: true },
            { command: 'b', args: { input: 'hello' } },
            { command: 'b', args: { input: 'world' } },
            { command: 'c' }
          ]
        },
        {
          id: '3',
          items: [{ command: 'd' }]
        },
        {
          id: '4',
          items: [
            {
              type: 'submenu',
              submenu: {
                id: 'sub',
                items: [
                  { command: 'sub-1', disabled: true },
                  { command: 'sub-2' }
                ]
              }
            }
          ],
          disabled: true
        }
      ];

      const merged = SettingRegistry.reconcileMenus(a, b, false, false);
      expect(merged).toHaveLength(3);
      expect(merged![0].id).toEqual('1');
      expect(merged![0].items).toHaveLength(1);
      expect(merged![1].id).toEqual('2');
      expect(merged![1].items).toHaveLength(1);
      expect(merged[1].items![0].command).toEqual('b');
      expect(merged[1].items![0].args).toBeUndefined();
      expect(merged[1].items![0].disabled).toEqual(true);
      expect(merged[2].id).toEqual('4');
      expect(merged[2].items).toHaveLength(1);
      expect(merged[2].items![0].submenu?.items).toHaveLength(1);
      expect(merged[2].items![0].submenu?.items![0].command).toEqual('sub-1');
      expect(merged[2].items![0].submenu?.items![0].disabled).toEqual(true);
      expect(merged[2].disabled).toEqual(true);
    });
  });

  describe('reconcileItems', () => {
    it('should merge items list', () => {
      const a: ISettingRegistry.IContextMenuItem[] = [
        { command: 'a', selector: '.a' },
        { command: 'b', selector: '.b' },
        {
          type: 'submenu',
          submenu: {
            id: 'sub',
            items: [{ command: 'sub-1' }]
          },
          selector: '.sub'
        }
      ];
      const b: ISettingRegistry.IContextMenuItem[] = [
        { command: 'b', selector: '.b', disabled: true },
        { command: 'b', selector: '.bb' },
        { command: 'b', selector: '.b1', args: { input: 'hello' } },
        { command: 'b', selector: '.b2', args: { input: 'world' } },
        { command: 'c', selector: '.c' },
        { command: 'd', selector: '.d' },
        {
          type: 'submenu',
          submenu: {
            id: 'sub',
            items: [{ command: 'sub-1', disabled: true }, { command: 'sub-2' }]
          },
          selector: '.s'
        }
      ];

      const merged = SettingRegistry.reconcileItems(a, b);
      expect(merged).toHaveLength(8);
      expect(merged![1].command).toEqual('b');
      expect(merged![1].selector).toEqual('.b');
      expect(merged![1].disabled).toEqual(true);
      expect(merged![2].submenu?.items).toHaveLength(2);
      expect(merged![3].command).toEqual('b');
      expect(merged![3].selector).toEqual('.bb');
      expect(merged![4].command).toEqual('b');
      expect(merged![4].args?.input).toEqual('hello');
      expect(merged![5].command).toEqual('b');
      expect(merged![5].args?.input).toEqual('world');
    });

    it('should merge items list without adding new ones', () => {
      const a: ISettingRegistry.IContextMenuItem[] = [
        { command: 'a', selector: '.a' },
        { command: 'b', selector: '.b' },
        {
          type: 'submenu',
          submenu: {
            id: 'sub',
            items: [{ command: 'sub-1' }]
          },
          selector: '.sub'
        }
      ];
      const b: ISettingRegistry.IContextMenuItem[] = [
        { command: 'b', selector: '.b', disabled: true },
        { command: 'b', selector: '.b1', args: { input: 'hello' } },
        { command: 'b', selector: '.b2', args: { input: 'world' } },
        { command: 'c', selector: '.c' },
        { command: 'd', selector: '.d' },
        {
          type: 'submenu',
          submenu: {
            id: 'sub',
            items: [{ command: 'sub-1', disabled: true }, { command: 'sub-2' }]
          },
          selector: '.s'
        }
      ];

      const merged = SettingRegistry.reconcileItems(a, b, false, false);
      expect(merged).toHaveLength(3);
      expect(merged![1].command).toEqual('b');
      expect(merged![1].selector).toEqual('.b');
      expect(merged![1].disabled).toEqual(true);
      expect(merged![2].submenu?.items).toHaveLength(1);
      expect(merged![2].submenu?.items![0].command).toEqual('sub-1');
      expect(merged![2].submenu?.items![0].disabled).toEqual(true);
    });
  });

  describe('reconcileToolbarItems', () => {
    it('should merge toolbar items list', () => {
      const a: ISettingRegistry.IToolbarItem[] = [
        { name: 'a' },
        { name: 'b', command: 'command-b' }
      ];
      const b: ISettingRegistry.IToolbarItem[] = [
        { name: 'b', disabled: true },
        { name: 'c', type: 'spacer' },
        { name: 'd', command: 'command-d' }
      ];

      const merged = SettingRegistry.reconcileToolbarItems(a, b);
      expect(merged).toHaveLength(4);
      expect(merged![0].name).toEqual('a');
      expect(merged![1].name).toEqual('b');
      expect(merged![1].disabled).toEqual(true);
      expect(merged![2].name).toEqual('c');
      expect(merged![2].type).toEqual('spacer');
      expect(merged![3].name).toEqual('d');
    });
  });

  describe('reconcileShortcuts', () => {
    const commandMode =
      '.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus';
    const headingBelow: ISettingRegistry.IShortcut = {
      command: 'notebook:insert-heading-below',
      keys: ['Shift B'],
      selector: commandMode
    };
    // As shipped by jupyterlab-rise, with a selector of JupyterLab 4.0.
    const subslide: ISettingRegistry.IShortcut = {
      command: 'RISE:set-slide-type',
      args: { type: 'subslide' },
      keys: ['Shift B'],
      selector: '.jp-Notebook:focus'
    };

    it('should disable a default with a user shortcut stored with a selector of JupyterLab 4.0', () => {
      const collapse = {
        command: 'notebook:move-cursor-heading-above-or-collapse',
        keys: ['ArrowLeft'],
        selector: commandMode
      };
      const reconciled = SettingRegistry.reconcileShortcuts(
        [collapse],
        [
          {
            ...collapse,
            selector: '.jp-Notebook:focus.jp-mod-commandMode',
            disabled: true
          }
        ]
      );
      expect(reconciled).toEqual([]);
    });

    it('should upgrade a selector that contains another selector of JupyterLab 4.0', () => {
      const reconciled = SettingRegistry.reconcileShortcuts(
        [],
        [
          {
            command: 'notebook:run-cell',
            keys: ['Alt R'],
            selector: '.jp-Notebook:focus.jp-mod-commandMode'
          }
        ]
      );
      expect(reconciled.map(shortcut => shortcut.selector)).toEqual([
        commandMode
      ]);
    });

    it('should replace a default with a user shortcut on the same keys and selector', () => {
      const palette = {
        command: 'apputils:activate-command-palette',
        keys: ['Accel B'],
        selector: 'body'
      };
      const reconciled = SettingRegistry.reconcileShortcuts(
        [
          {
            command: 'application:toggle-left-area',
            keys: ['Accel B'],
            selector: 'body'
          }
        ],
        [palette]
      );
      expect(reconciled).toEqual([{ ...palette, args: {} }]);
    });

    it('should replace a default with a user shortcut stored with a selector of JupyterLab 4.0', () => {
      const reconciled = SettingRegistry.reconcileShortcuts(
        [headingBelow],
        [
          {
            command: 'notebook:insert-heading-above',
            keys: ['Shift B'],
            selector: '.jp-Notebook:focus'
          }
        ]
      );
      expect(reconciled.map(shortcut => shortcut.command)).toEqual([
        'notebook:insert-heading-above'
      ]);
    });

    it('should keep the defaults that share keys and selector only after the upgrade', () => {
      const reconciled = SettingRegistry.reconcileShortcuts(
        [headingBelow, subslide],
        []
      );
      expect(reconciled.map(shortcut => shortcut.command)).toEqual([
        'notebook:insert-heading-below',
        'RISE:set-slide-type'
      ]);
    });

    it('should keep the user shortcuts that share keys and selector only after the upgrade', () => {
      const reconciled = SettingRegistry.reconcileShortcuts(
        [],
        [subslide, headingBelow]
      );
      expect(reconciled.map(shortcut => shortcut.command)).toEqual([
        'RISE:set-slide-type',
        'notebook:insert-heading-below'
      ]);
    });

    it('should disable only the default of the same command when the selectors match only after the upgrade', () => {
      expect(
        SettingRegistry.reconcileShortcuts(
          [headingBelow, subslide],
          [{ ...subslide, disabled: true }]
        ).map(shortcut => shortcut.command)
      ).toEqual(['notebook:insert-heading-below']);
      expect(
        SettingRegistry.reconcileShortcuts(
          [headingBelow, subslide],
          [{ ...headingBelow, disabled: true }]
        ).map(shortcut => shortcut.command)
      ).toEqual(['RISE:set-slide-type']);
    });

    it('should disable a default of another command when the stored selectors match', () => {
      const launcher = {
        command: 'launcher:create',
        keys: ['Accel Shift L'],
        selector: 'body'
      };
      const reconciled = SettingRegistry.reconcileShortcuts(
        [launcher],
        [
          {
            ...launcher,
            // JupyterLab 3 bound this command to these keys.
            command: 'filebrowser:create-main-launcher',
            disabled: true
          }
        ]
      );
      expect(reconciled).toEqual([]);
    });

    it('should keep a user shortcut that replaced a default with "Overwrite"', () => {
      const heading = {
        command: 'notebook:insert-heading-above',
        keys: ['Shift B'],
        selector: commandMode
      };
      const reconciled = SettingRegistry.reconcileShortcuts(
        [headingBelow],
        [{ ...headingBelow, disabled: true }, heading]
      );
      expect(reconciled).toEqual([{ ...heading, args: {} }]);
    });
  });

  describe('upgradeShortcuts', () => {
    it('should upgrade the selectors of JupyterLab 4.0', () => {
      const shortcuts = [
        { command: 'a', keys: ['A'], selector: '.jp-Notebook:focus' },
        {
          command: 'b',
          keys: ['B'],
          selector: '.jp-Notebook:focus.jp-mod-commandMode'
        },
        { command: 'c', keys: ['C'], selector: 'body' }
      ];
      const upgraded = SettingRegistry.upgradeShortcuts(shortcuts);
      expect(upgraded.map(shortcut => shortcut.selector)).toEqual([
        '.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus',
        '.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus',
        'body'
      ]);
      expect(shortcuts[0].selector).toEqual('.jp-Notebook:focus');
    });
  });

  describe('filterDisabledItems', () => {
    it('should remove disabled menu item', () => {
      const a: ISettingRegistry.IContextMenuItem[] = [
        { command: 'a', selector: '.a' },
        { type: 'separator', selector: '.a' },
        { command: 'b', disabled: true, selector: '.a' },
        {
          type: 'submenu',
          submenu: {
            id: 'sub',
            items: [{ command: 'sub-1', disabled: true }, { command: 'sub-2' }]
          },
          selector: '.s'
        }
      ];

      const filtered = SettingRegistry.filterDisabledItems(a);
      expect(filtered).toHaveLength(3);
      expect(filtered[0]?.command).toEqual('a');
      expect(filtered[1]?.type).toEqual('separator');
      expect(filtered[2]?.type).toEqual('submenu');
      expect(filtered[2]?.submenu?.items).toHaveLength(1);
      expect(filtered[2]?.submenu?.items![0].command).toEqual('sub-2');
    });
  });

  describe('Settings', () => {
    const connector = new TestConnector();
    let registry: SettingRegistry;
    let settings: Settings | null;

    afterEach(() => {
      if (settings) {
        settings.dispose();
        settings = null;
      }
      connector.schemas = {};
      return connector.clear();
    });

    beforeEach(() => {
      registry = new SettingRegistry({ connector });
    });

    describe('#constructor()', () => {
      it('should create a new settings object for a plugin', () => {
        const id = 'alpha';
        const data = { composite: {}, user: {} };
        const schema: ISettingRegistry.ISchema = { type: 'object' };
        const raw = '{ }';
        const version = 'test';
        const plugin = { id, data, raw, schema, version };

        settings = new Settings({ plugin, registry });
        expect(settings).toBeInstanceOf(Settings);
      });
    });

    describe('#changed', () => {
      it('should emit when a plugin changes', async () => {
        const id = 'alpha';
        const schema: ISettingRegistry.ISchema = { type: 'object' };

        connector.schemas[id] = schema;
        settings = (await registry.load(id)) as Settings;
        const promise = signalToPromise(settings.changed);
        await settings.set('foo', 'bar');
        await expect(promise).resolves.toContain(settings);
      });
    });

    describe('#composite', () => {
      it('should contain the merged user and default data', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';
        const schema: ISettingRegistry.ISchema = (connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: typeof value as ISettingRegistry.Primitive,
              default: value
            }
          }
        });

        connector.schemas[id] = schema;
        settings = (await registry.load(id)) as Settings;
        expect(settings.composite[key]).toBe(value);
      });

      it('should privilege user data', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';
        const schema: ISettingRegistry.ISchema = (connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: typeof value as ISettingRegistry.Primitive,
              default: 'delta'
            }
          }
        });

        connector.schemas[id] = schema;
        settings = (await registry.load(id)) as Settings;
        await settings.set(key, value);
        expect(settings.composite[key]).toBe(value);
      });
    });

    describe('#id', () => {
      it('should expose the plugin ID', () => {
        const id = 'alpha';
        const data = { composite: {}, user: {} };
        const schema: ISettingRegistry.ISchema = { type: 'object' };
        const raw = '{ }';
        const version = 'test';
        const plugin = { id, data, raw, schema, version };

        settings = new Settings({ plugin, registry });
        expect(settings.id).toBe(id);
      });
    });

    describe('#isDisposed', () => {
      it('should test whether the settings object is disposed', () => {
        const id = 'alpha';
        const data = { composite: {}, user: {} };
        const schema: ISettingRegistry.ISchema = { type: 'object' };
        const raw = '{ }';
        const version = 'test';
        const plugin = { id, data, raw, schema, version };

        settings = new Settings({ plugin, registry });
        expect(settings.isDisposed).toBe(false);
        settings.dispose();
        expect(settings.isDisposed).toBe(true);
      });
    });

    describe('#schema', () => {
      it('should expose the plugin schema', async () => {
        const id = 'alpha';
        const schema: ISettingRegistry.ISchema = { type: 'object' };

        connector.schemas[id] = schema;
        settings = (await registry.load(id)) as Settings;
        expect(settings.schema).toEqual(schema);
      });
    });

    describe('#user', () => {
      it('should privilege user data', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';
        const schema: ISettingRegistry.ISchema = (connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: typeof value as ISettingRegistry.Primitive,
              default: 'delta'
            }
          }
        });

        connector.schemas[id] = schema;
        settings = (await registry.load(id)) as Settings;
        await settings.set(key, value);
        expect(settings.user[key]).toBe(value);
      });
    });

    describe('#registry', () => {
      it('should expose the setting registry', () => {
        const id = 'alpha';
        const data = { composite: {}, user: {} };
        const schema: ISettingRegistry.ISchema = { type: 'object' };
        const raw = '{ }';
        const version = 'test';
        const plugin = { id, data, raw, schema, version };

        settings = new Settings({ plugin, registry });
        expect(settings.registry).toBe(registry);
      });
    });

    describe('#annotatedDefaults()', () => {
      it('should represent arrays correctly', () => {
        const id = 'alpha';
        const data = { composite: {}, user: {} };
        const schema: ISettingRegistry.ISchema = {
          type: 'object',
          properties: {
            optionalArray: { type: 'array' },
            requiredArray: { type: 'array' },
            arrayWithDefault: { type: 'array', default: [1, 2] },
            arrayWithObjects: {
              type: 'array',
              default: [{ foo: 'a' }],
              items: { $ref: '#/definitions/item' }
            }
          },
          required: ['requiredArray'],
          definitions: {
            item: {
              type: 'object',
              properties: {
                foo: {
                  type: 'string'
                },
                bar: {
                  type: 'number',
                  default: 0
                },
                baz: {
                  type: 'string',
                  default: 'zip'
                }
              }
            }
          }
        };
        const raw = '{ }';
        const version = 'test';
        const plugin = { id, data, raw, schema, version };

        settings = new Settings({ plugin, registry });
        const annotatedDefaults = settings.annotatedDefaults();
        const defaults = json5.parse(annotatedDefaults);
        expect(defaults.optionalArray).toBe(undefined);
        expect(defaults.requiredArray).toEqual([]);
        expect(defaults.arrayWithDefault).toEqual([1, 2]);
        expect(defaults.arrayWithObjects).toEqual([
          { foo: 'a', bar: 0, baz: 'zip' }
        ]);
      });
    });

    describe('#dispose()', () => {
      it('should dispose the settings object', () => {
        const id = 'alpha';
        const data = { composite: {}, user: {} };
        const schema: ISettingRegistry.ISchema = { type: 'object' };
        const raw = '{ }';
        const version = 'test';
        const plugin = { id, data, raw, schema, version };

        settings = new Settings({ plugin, registry });
        expect(settings.isDisposed).toBe(false);
        settings.dispose();
        expect(settings.isDisposed).toBe(true);
      });
    });

    describe('#default()', () => {
      it('should return a fully extrapolated schema default', async () => {
        const id = 'omicron';
        const defaults = {
          foo: 'one',
          bar: 100,
          baz: {
            qux: 'two',
            quux: 'three',
            quuz: {
              corge: { grault: 200 }
            }
          }
        };

        connector.schemas[id] = {
          type: 'object',
          properties: {
            foo: { type: 'string', default: defaults.foo },
            bar: { type: 'number', default: defaults.bar },
            baz: {
              type: 'object',
              default: {},
              properties: {
                qux: { type: 'string', default: defaults.baz.qux },
                quux: { type: 'string', default: defaults.baz.quux },
                quuz: {
                  type: 'object',
                  default: {},
                  properties: {
                    corge: {
                      type: 'object',
                      default: {},
                      properties: {
                        grault: {
                          type: 'number',
                          default: defaults.baz.quuz.corge.grault
                        }
                      }
                    }
                  }
                }
              }
            },
            'nonexistent-default': { type: 'string' }
          }
        };
        settings = (await registry.load(id)) as Settings;
        expect(settings.default('nonexistent-key')).toBeUndefined();
        expect(settings.default('foo')).toBe(defaults.foo);
        expect(settings.default('bar')).toBe(defaults.bar);
        expect(settings.default('baz')).toEqual(defaults.baz);
        expect(settings.default('nonexistent-default')).toBeUndefined();
      });

      it('should use definition at top of the schema', async () => {
        const id = 'omicron';
        const defaults = {
          foo: [
            { bar: 2, baz: 'zip' },
            { bar: 0, baz: 'zip' }
          ]
        };

        connector.schemas[id] = {
          type: 'object',
          properties: {
            foo: {
              type: 'array',
              items: { $ref: '#/definitions/fooItem' },
              default: [{ bar: 2 }, {}]
            }
          },
          definitions: {
            fooItem: {
              type: 'object',
              properties: {
                bar: {
                  type: 'number',
                  default: 0
                },
                baz: {
                  type: 'string',
                  default: 'zip'
                }
              }
            }
          }
        };
        settings = (await registry.load(id)) as Settings;
        expect(settings.default()).toStrictEqual(defaults);
      });

      it('should keep `disabled` and `preventDefault: false` on default shortcuts', async () => {
        const id = 'omicron';
        const shortcuts = [
          // A shortcut disabled in `overrides.json`. The shortcut schema
          // does not declare `disabled`.
          {
            command: 'notebook:change-cell-to-code',
            keys: ['Y'],
            selector: '.jp-Notebook',
            disabled: true
          },
          {
            command: 'inline-completer:next',
            keys: ['Alt ]'],
            selector: '.jp-mod-completer-enabled',
            preventDefault: false
          }
        ];

        connector.schemas[id] = {
          type: 'object',
          properties: {
            shortcuts: {
              type: 'array',
              items: { $ref: '#/definitions/shortcut' },
              default: shortcuts
            }
          },
          definitions: {
            shortcut: {
              type: 'object',
              properties: {
                command: { type: 'string' },
                keys: { type: 'array', items: { type: 'string' } },
                selector: { type: 'string' },
                preventDefault: { type: 'boolean' }
              }
            }
          }
        };
        settings = (await registry.load(id)) as Settings;
        expect(settings.default('shortcuts')).toEqual(shortcuts);
      });

      it('should keep a toolbar item `rank` of 0 over the schema default', async () => {
        const id = 'omicron';
        const toolbar = [
          { name: 'run', command: 'console:run-forced', rank: 0 }
        ];

        connector.schemas[id] = {
          type: 'object',
          properties: {
            toolbar: {
              type: 'array',
              items: { $ref: '#/definitions/toolbarItem' },
              default: toolbar
            }
          },
          definitions: {
            toolbarItem: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                command: { type: 'string' },
                rank: { type: 'number', default: 50 }
              }
            }
          }
        };
        settings = (await registry.load(id)) as Settings;
        expect(settings.default('toolbar')).toEqual(toolbar);
      });
    });

    describe('#get()', () => {
      it('should get a setting item', async () => {
        const id = 'foo';
        const key = 'bar';
        const value = 'baz';

        connector.schemas[id] = { type: 'object' };
        await connector.save(id, JSON.stringify({ [key]: value }));
        settings = (await registry.load(id)) as Settings;
        const saved = settings.get(key);
        expect(saved.user).toBe(value);
      });

      it('should use schema default if user data not available', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';
        const schema: ISettingRegistry.ISchema = (connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: typeof value as ISettingRegistry.Primitive,
              default: value
            }
          }
        });

        settings = (await registry.load(id)) as Settings;
        const saved = settings.get(key);

        expect(saved.composite).toBe(schema.properties![key].default);
        expect(saved.composite).not.toBe(saved.user);
      });

      it('should let user value override schema default', async () => {
        const id = 'alpha';
        const key = 'beta';
        const value = 'gamma';
        const schema: ISettingRegistry.ISchema = (connector.schemas[id] = {
          type: 'object',
          properties: {
            [key]: {
              type: typeof value as ISettingRegistry.Primitive,
              default: 'delta'
            }
          }
        });

        await connector.save(id, JSON.stringify({ [key]: value }));
        settings = (await registry.load(id)) as Settings;
        const saved = settings.get(key);
        expect(saved.composite).toBe(value);
        expect(saved.user).toBe(value);
        expect(saved.composite).not.toBe(schema.properties![key].default);
        expect(saved.user).not.toBe(schema.properties![key].default);
      });

      it('should be `undefined` if a key does not exist', async () => {
        const id = 'foo';
        const key = 'bar';

        connector.schemas[id] = { type: 'object' };

        settings = (await registry.load(id)) as Settings;
        const saved = settings.get(key);
        expect(saved.composite).toBeUndefined();
        expect(saved.user).toBeUndefined();
      });
    });

    describe('#remove()', () => {
      it('should remove a setting item', async () => {
        const id = 'foo';
        const key = 'bar';
        const value = 'baz';

        connector.schemas[id] = { type: 'object' };
        await connector.save(id, JSON.stringify({ [key]: value }));
        settings = (await registry.load(id)) as Settings;
        let saved = settings.get(key);
        expect(saved.user).toBe(value);
        await settings.remove(key);
        saved = settings.get(key);
        expect(saved.composite).toBeUndefined();
        expect(saved.user).toBeUndefined();
      });
    });

    describe('#save()', () => {
      it('should save user setting data', async () => {
        const id = 'foo';
        const one = 'one';
        const two = 'two';

        connector.schemas[id] = { type: 'object' };
        settings = (await registry.load(id)) as Settings;
        await settings.save(JSON.stringify({ one, two }));
        let saved = settings.get('one');
        expect(saved.composite).toBe(one);
        expect(saved.user).toBe(one);

        saved = settings.get('two');

        expect(saved.composite).toBe(two);
        expect(saved.user).toBe(two);
      });
    });

    describe('#set()', () => {
      it('should set a user setting item', async () => {
        const id = 'foo';
        const one = 'one';

        connector.schemas[id] = { type: 'object' };
        settings = (await registry.load(id)) as Settings;
        await settings.set('one', one);
        const saved = settings.get('one');
        expect(saved.composite).toBe(one);
        expect(saved.user).toBe(one);
      });
    });
  });
});
