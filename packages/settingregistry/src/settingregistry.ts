// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
/* eslint-disable @typescript-eslint/no-explicit-any */

import type { OutputUnit } from '@cfworker/json-schema';
import { Validator } from '@cfworker/json-schema';
import type { IDataConnector } from '@jupyterlab/statedb';
import { CommandRegistry } from '@lumino/commands';
import type {
  JSONObject,
  JSONValue,
  PartialJSONArray,
  PartialJSONObject,
  PartialJSONValue,
  ReadonlyJSONObject,
  ReadonlyPartialJSONObject,
  ReadonlyPartialJSONValue
} from '@lumino/coreutils';
import { JSONExt } from '@lumino/coreutils';
import type { IDisposable } from '@lumino/disposable';
import { DisposableDelegate } from '@lumino/disposable';
import type { ISignal } from '@lumino/signaling';
import { Signal } from '@lumino/signaling';
import * as json5 from 'json5';
// Copied from Ajv 8.20.0 (`ajv/dist/refs/json-schema-draft-07.json`).
import DRAFT_07_SCHEMA from './json-schema-draft-07.json';
import SCHEMA from './plugin-schema.json';
import type { ISettingRegistry } from './tokens';

/**
 * An alias for the JSON deep copy function.
 */
const copy = JSONExt.deepCopy;

/**
 * The ASCII record separator character.
 */
const RECORD_SEPARATOR = String.fromCharCode(30);

/**
 * An implementation of a schema validator.
 */
export interface ISchemaValidator {
  /**
   * Validate a plugin's schema and user data; populate the `composite` data.
   *
   * @param plugin - The plugin being validated. Its `composite` data will be
   * populated by reference.
   *
   * @param populate - Whether plugin data should be populated, defaults to
   * `true`.
   *
   * @returns A list of errors if either the schema or data fail to validate or
   * `null` if there are no errors.
   */
  validateData(
    plugin: ISettingRegistry.IPlugin,
    populate?: boolean
  ): ISchemaValidator.IError[] | null;
}

/**
 * A namespace for schema validator interfaces.
 */
export namespace ISchemaValidator {
  /**
   * A schema validation error definition.
   */
  export interface IError {
    /**
     * The keyword whose validation failed.
     */
    keyword: string | string[];

    /**
     * The error message.
     */
    message?: string;

    /**
     * Optional parameter metadata that might be included in an error.
     */
    params?: ReadonlyJSONObject;

    /**
     * The path in the schema where the error occurred.
     */
    schemaPath: string;

    /**
     * @todo handle new fields from ajv8
     **/
    schema?: unknown;

    /**
     * @todo handle new fields from ajv8
     **/
    instancePath: string;

    /**
     * @todo handle new fields from ajv8
     **/
    propertyName?: string;

    /**
     * @todo handle new fields from ajv8
     **/
    data?: unknown;

    /**
     * @todo handle new fields from ajv8
     **/
    parentSchema?: unknown;
  }
}

/**
 * The default implementation of a schema validator.
 */
export class DefaultSchemaValidator implements ISchemaValidator {
  /**
   * Validate a plugin's schema and user data; populate the `composite` data.
   *
   * @param plugin - The plugin being validated. Its `composite` data will be
   * populated by reference.
   *
   * @param populate - Whether plugin data should be populated, defaults to
   * `true`.
   *
   * @returns A list of errors if either the schema or data fail to validate or
   * `null` if there are no errors.
   */
  validateData(
    plugin: ISettingRegistry.IPlugin,
    populate = true
  ): ISchemaValidator.IError[] | null {
    const compiled = this._schemas.get(plugin.id);

    // If the schema does not exist, add it to the validator and continue.
    if (!compiled) {
      if (plugin.schema.type !== 'object') {
        const keyword = 'schema';
        const message =
          `Setting registry schemas' root-level type must be ` +
          `'object', rejecting type: ${plugin.schema.type}`;

        return [{ instancePath: 'type', keyword, schemaPath: '', message }];
      }

      const errors = this._addSchema(plugin.id, plugin.schema);

      return errors || this.validateData(plugin);
    }

    // Parse the raw commented JSON into a user map.
    let user: JSONObject;
    try {
      user = json5.parse(plugin.raw) as JSONObject;
    } catch (error) {
      if (error instanceof SyntaxError) {
        return [
          {
            instancePath: '',
            keyword: 'syntax',
            schemaPath: '',
            message: error.message
          }
        ];
      }

      return [
        {
          instancePath: '',
          keyword: 'parse',
          schemaPath: '',
          message: String(error)
        }
      ];
    }

    const { schema, validator } = compiled;
    const result = validator.validate(user);
    if (!result.valid) {
      return Private.toErrors(result.errors);
    }

    // Copy the user data before merging defaults into composite map.
    const composite = copy(user);
    Private.applyDefaults(schema, composite, schema);

    const composed = validator.validate(composite);
    if (!composed.valid) {
      return Private.toErrors(composed.errors);
    }

    if (populate) {
      plugin.data = { composite, user };
    }

    return null;
  }

  /**
   * Add a schema to the validator.
   *
   * @param key - The key of the schema.
   *
   * @param schema - The schema being added.
   *
   * @returns A list of errors if the schema fails to validate or `null` if there
   * are no errors.
   *
   * #### Notes
   * It is safe to call this function multiple times with the same key.
   */
  private _addSchema(
    key: string,
    schema: ISettingRegistry.ISchema
  ): ISchemaValidator.IError[] | null {
    // Validate against the main schema.
    const main = this._pluginSchema.validator.validate(schema);
    if (!main.valid) {
      return Private.toErrors(main.errors);
    }

    // Validate against the JSON schema meta-schema.
    const meta = this._metaSchema.validator.validate(schema);
    if (!meta.valid) {
      return Private.toErrors(meta.errors);
    }

    // Remove if schema already exists.
    this._schemas.delete(key);

    // Add schema to the validator.
    this._schemas.set(key, Private.compile(schema));

    return null;
  }

  private _pluginSchema = Private.compile(SCHEMA);
  private _metaSchema = Private.compile(DRAFT_07_SCHEMA);
  private _schemas = new Map<string, Private.ICompiledSchema>();
}

/**
 * The default concrete implementation of a setting registry.
 */
export class SettingRegistry implements ISettingRegistry {
  /**
   * Create a new setting registry.
   */
  constructor(options: SettingRegistry.IOptions) {
    this.connector = options.connector;
    this.validator = options.validator || new DefaultSchemaValidator();

    // Plugins with transformation may not be loaded if the transformation function is
    // not yet available. To avoid fetching again the associated data when the transformation
    // function is available, the plugin data is kept in cache.
    if (options.plugins) {
      options.plugins
        .filter(plugin => plugin.schema['jupyter.lab.transform'])
        .forEach(plugin => this._unloadedPlugins.set(plugin.id, plugin));

      // Preload with any available data at instantiation-time.
      this._isReady = false;
      this._ready = this._preload(options.plugins).then(() => {
        this._isReady = true;
      });
    }
  }

  /**
   * The data connector used by the setting registry.
   */
  readonly connector: IDataConnector<ISettingRegistry.IPlugin, string, string>;

  /**
   * The schema of the setting registry.
   */
  readonly schema = SCHEMA as ISettingRegistry.ISchema;

  /**
   * The schema validator used by the setting registry.
   */
  readonly validator: ISchemaValidator;

  /**
   * A signal that emits the name of a plugin when its settings change.
   */
  get pluginChanged(): ISignal<this, string> {
    return this._pluginChanged;
  }

  /**
   * The collection of setting registry plugins.
   */
  readonly plugins: {
    [name: string]: ISettingRegistry.IPlugin;
  } = Object.create(null);

  /**
   * Get an individual setting.
   *
   * @param plugin - The name of the plugin whose settings are being retrieved.
   *
   * @param key - The name of the setting being retrieved.
   *
   * @returns A promise that resolves when the setting is retrieved.
   */
  async get(
    plugin: string,
    key: string
  ): Promise<{
    composite: PartialJSONValue | undefined;
    user: PartialJSONValue | undefined;
  }> {
    // Wait for data preload before allowing normal operation.
    await this._ready;

    const plugins = this.plugins;

    if (plugin in plugins) {
      const { composite, user } = plugins[plugin].data;

      return {
        composite:
          composite[key] !== undefined ? copy(composite[key]!) : undefined,
        user: user[key] !== undefined ? copy(user[key]!) : undefined
      };
    }

    return this.load(plugin).then(() => this.get(plugin, key));
  }

  /**
   * Load a plugin's settings into the setting registry.
   *
   * @param plugin - The name of the plugin whose settings are being loaded.
   *
   * @param forceTransform - An optional parameter to force replay the transforms methods.
   *
   * @returns A promise that resolves with a plugin settings object or rejects
   * if the plugin is not found.
   */
  async load(
    plugin: string,
    forceTransform: boolean = false
  ): Promise<ISettingRegistry.ISettings> {
    // Wait for data preload before allowing normal operation.
    await this._ready;

    const plugins = this.plugins;
    const registry = this; // eslint-disable-line

    // If the plugin exists, resolve.
    if (plugin in plugins) {
      // Force replaying the transform function if expected.
      if (forceTransform) {
        // Empty the composite and user data before replaying the transforms.
        plugins[plugin].data = { composite: {}, user: {} };
        await this._load(await this._transform('fetch', plugins[plugin]));
        this._pluginChanged.emit(plugin);
      }
      return new Settings({ plugin: plugins[plugin], registry });
    }

    // If the plugin is not loaded but has already been fetched.
    if (this._unloadedPlugins.has(plugin) && plugin in this._transformers) {
      await this._load(
        await this._transform('fetch', this._unloadedPlugins.get(plugin)!)
      );
      if (plugin in plugins) {
        this._pluginChanged.emit(plugin);
        this._unloadedPlugins.delete(plugin);
        return new Settings({ plugin: plugins[plugin], registry });
      }
    }

    // If the plugin needs to be loaded from the data connector, fetch.
    return this.reload(plugin);
  }

  /**
   * Reload a plugin's settings into the registry even if they already exist.
   *
   * @param plugin - The name of the plugin whose settings are being reloaded.
   *
   * @returns A promise that resolves with a plugin settings object or rejects
   * with a list of `ISchemaValidator.IError` objects if it fails.
   */
  async reload(plugin: string): Promise<ISettingRegistry.ISettings> {
    // Wait for data preload before allowing normal operation.
    await this._ready;

    const fetched = await this.connector.fetch(plugin);
    const plugins = this.plugins;
    const registry = this; // eslint-disable-line

    if (fetched === undefined) {
      throw [
        {
          instancePath: '',
          keyword: 'id',
          message: `Could not fetch settings for ${plugin}.`,
          schemaPath: ''
        } as ISchemaValidator.IError
      ];
    }
    await this._load(await this._transform('fetch', fetched));
    this._pluginChanged.emit(plugin);

    return new Settings({ plugin: plugins[plugin], registry });
  }

  /**
   * Remove a single setting in the registry.
   *
   * @param plugin - The name of the plugin whose setting is being removed.
   *
   * @param key - The name of the setting being removed.
   *
   * @returns A promise that resolves when the setting is removed.
   */
  async remove(plugin: string, key: string): Promise<void> {
    // Wait for data preload before allowing normal operation.
    if (!this._isReady) {
      await this._ready;
    }

    const plugins = this.plugins;

    if (!(plugin in plugins)) {
      return;
    }

    const raw = json5.parse(plugins[plugin].raw);

    // Delete both the value and any associated comment.
    delete raw[key];
    delete raw[`// ${key}`];
    plugins[plugin].raw = Private.annotatedPlugin(plugins[plugin], raw);

    return this._save(plugin);
  }

  /**
   * Set a single setting in the registry.
   *
   * @param plugin - The name of the plugin whose setting is being set.
   *
   * @param key - The name of the setting being set.
   *
   * @param value - The value of the setting being set.
   *
   * @returns A promise that resolves when the setting has been saved.
   *
   */
  async set(plugin: string, key: string, value: JSONValue): Promise<void> {
    // Wait for data preload before allowing normal operation.
    if (!this._isReady) {
      await this._ready;
    }

    const plugins = this.plugins;

    if (!(plugin in plugins)) {
      return this.load(plugin).then(() => this.set(plugin, key, value));
    }

    // Parse the raw JSON string removing all comments and return an object.
    const raw = json5.parse(plugins[plugin].raw);

    plugins[plugin].raw = Private.annotatedPlugin(plugins[plugin], {
      ...raw,
      [key]: value
    });

    return this._save(plugin);
  }

  /**
   * Register a plugin transform function to act on a specific plugin.
   *
   * @param plugin - The name of the plugin whose settings are transformed.
   *
   * @param transforms - The transform functions applied to the plugin.
   *
   * @returns A disposable that removes the transforms from the registry.
   *
   * #### Notes
   * - `compose` transformations: The registry automatically overwrites a
   * plugin's default values with user overrides, but a plugin may instead wish
   * to merge values. This behavior can be accomplished in a `compose`
   * transformation.
   * - `fetch` transformations: The registry uses the plugin data that is
   * fetched from its connector. If a plugin wants to override, e.g. to update
   * its schema with dynamic defaults, a `fetch` transformation can be applied.
   */
  transform(
    plugin: string,
    transforms: {
      [phase in ISettingRegistry.IPlugin.Phase]?: ISettingRegistry.IPlugin.Transform;
    }
  ): IDisposable {
    const transformers = this._transformers;

    if (plugin in transformers) {
      const error = new Error(`${plugin} already has a transformer.`);
      error.name = 'TransformError';
      throw error;
    }

    transformers[plugin] = {
      fetch: transforms.fetch || (plugin => plugin),
      compose: transforms.compose || (plugin => plugin)
    };

    return new DisposableDelegate(() => {
      delete transformers[plugin];
    });
  }

  /**
   * Upload a plugin's settings.
   *
   * @param plugin - The name of the plugin whose settings are being set.
   *
   * @param raw - The raw plugin settings being uploaded.
   *
   * @returns A promise that resolves when the settings have been saved.
   */
  async upload(plugin: string, raw: string): Promise<void> {
    // Wait for data preload before allowing normal operation.
    if (!this._isReady) {
      await this._ready;
    }

    const plugins = this.plugins;

    if (!(plugin in plugins)) {
      return this.load(plugin).then(() => this.upload(plugin, raw));
    }

    // Set the local copy.
    plugins[plugin].raw = raw;

    return this._save(plugin);
  }

  /**
   * A promise which resolves when the pre-fetched plugins passed to the registry finished pre-loading.
   */
  protected get ready() {
    return this._ready;
  }

  /**
   * Load a plugin into the registry.
   */
  private async _load(data: ISettingRegistry.IPlugin): Promise<void> {
    const plugin = data.id;

    // Validate and preload the item.
    try {
      await this._validate(data);
    } catch (errors) {
      // A schema can fail to register, which throws instead of returning errors.
      if (!Array.isArray(errors)) {
        throw errors;
      }
      const output = [`Validating ${plugin} failed:`];

      (errors as ISchemaValidator.IError[]).forEach((error, index) => {
        const { instancePath, schemaPath, keyword, message } = error;

        if (instancePath || schemaPath) {
          output.push(
            `${index} - schema @ ${schemaPath}, data @ ${instancePath}`
          );
        }
        output.push(`{${keyword}} ${message}`);
      });
      console.warn(output.join('\n'));

      throw errors;
    }
  }

  /**
   * Preload a list of plugins and fail gracefully.
   */
  private async _preload(plugins: ISettingRegistry.IPlugin[]): Promise<void> {
    await Promise.all(
      plugins.map(async plugin => {
        try {
          // Apply a transformation to the plugin if necessary.
          await this._load(await this._transform('fetch', plugin));
        } catch (errors) {
          /* Ignore silently if no transformers. */
          if (!Array.isArray(errors) || errors[0]?.keyword !== 'unset') {
            console.warn('Ignored setting registry preload errors.', errors);
          }
        }
      })
    );
  }

  /**
   * Save a plugin in the registry.
   */
  private async _save(plugin: string): Promise<void> {
    const previousSave = this._saveQueue.get(plugin) ?? Promise.resolve();
    const snapshot = this.plugins[plugin]?.raw;
    let queuedSave: Promise<void>;

    const savePlugin = async (): Promise<void> => {
      const plugins = this.plugins;

      if (!(plugin in plugins)) {
        throw new Error(`${plugin} does not exist in setting registry.`);
      }

      if (snapshot === undefined) {
        throw new Error(`${plugin} does not exist in setting registry.`);
      }

      const snapshotPlugin = { ...plugins[plugin], raw: snapshot };

      try {
        this._validateData(snapshotPlugin);
      } catch (errors) {
        console.warn(`${plugin} validation errors:`, errors);
        throw new Error(`${plugin} failed to validate; check console.`);
      }
      await this.connector.save(plugin, snapshot);
      if (this._saveQueue.get(plugin) !== queuedSave) {
        return;
      }

      // Fetch and reload the data to guarantee server and client are in sync.
      const fetched = await this.connector.fetch(plugin);
      if (this._saveQueue.get(plugin) !== queuedSave) {
        return;
      }
      if (fetched === undefined) {
        throw [
          {
            instancePath: '',
            keyword: 'id',
            message: `Could not fetch settings for ${plugin}.`,
            schemaPath: ''
          } as ISchemaValidator.IError
        ];
      }
      await this._load(await this._transform('fetch', fetched));
      this._pluginChanged.emit(plugin);
    };

    // Continue save queue even if the previous request failed.
    queuedSave = previousSave.then(savePlugin, savePlugin);

    this._saveQueue.set(plugin, queuedSave);

    return queuedSave.finally(() => {
      if (this._saveQueue.get(plugin) === queuedSave) {
        this._saveQueue.delete(plugin);
      }
    });
  }

  /**
   * Transform the plugin if necessary.
   */
  private async _transform(
    phase: ISettingRegistry.IPlugin.Phase,
    plugin: ISettingRegistry.IPlugin
  ): Promise<ISettingRegistry.IPlugin> {
    const id = plugin.id;
    const transformers = this._transformers;

    if (!plugin.schema['jupyter.lab.transform']) {
      return plugin;
    }

    if (id in transformers) {
      const transformed = transformers[id][phase].call(null, plugin);

      if (transformed.id !== id) {
        throw [
          {
            instancePath: '',
            keyword: 'id',
            message: 'Plugin transformations cannot change plugin IDs.',
            schemaPath: ''
          } as ISchemaValidator.IError
        ];
      }
      return transformed;
    }
    // If the plugin has no transformers, throw an error and bail.
    throw [
      {
        instancePath: '',
        keyword: 'unset',
        message: `${plugin.id} has no transformers yet.`,
        schemaPath: ''
      } as ISchemaValidator.IError
    ];
  }

  /**
   * Validate and preload a plugin, compose the `composite` data.
   */
  private async _validate(plugin: ISettingRegistry.IPlugin): Promise<void> {
    // Validate the user data and create the composite data.
    this._validateData(plugin);

    // Apply a transformation if necessary and set the local copy.
    this.plugins[plugin.id] = await this._transform('compose', plugin);
  }

  /**
   * Validate a plugin without updating the registry cache.
   */
  private _validateData(plugin: ISettingRegistry.IPlugin): void {
    const errors = this.validator.validateData(plugin);

    if (errors) {
      throw errors;
    }
  }

  private _pluginChanged = new Signal<this, string>(this);
  private _isReady = true;
  private _ready = Promise.resolve();
  private _saveQueue = new Map<string, Promise<void>>();
  private _transformers: {
    [plugin: string]: {
      [phase in ISettingRegistry.IPlugin.Phase]: ISettingRegistry.IPlugin.Transform;
    };
  } = Object.create(null);
  private _unloadedPlugins = new Map<string, ISettingRegistry.IPlugin>();
}

/**
 * Base settings specified by a JSON schema.
 */
export class BaseSettings<
  T extends ISettingRegistry.IProperty = ISettingRegistry.IProperty
> {
  constructor(options: { schema: T }) {
    this._schema = options.schema;
  }

  /**
   * The plugin's schema.
   */
  get schema(): T {
    return this._schema;
  }

  /**
   * Checks if any fields are different from the default value.
   */
  isDefault(user: ReadonlyPartialJSONObject): boolean {
    for (const key in this.schema.properties) {
      const value = user[key];
      const defaultValue = this.default(key);
      if (
        value === undefined ||
        defaultValue === undefined ||
        JSONExt.deepEqual(value, JSONExt.emptyObject) ||
        JSONExt.deepEqual(value, JSONExt.emptyArray)
      ) {
        continue;
      }
      if (!JSONExt.deepEqual(value, defaultValue)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Calculate the default value of a setting by iterating through the schema.
   *
   * @param key - The name of the setting whose default value is calculated.
   *
   * @returns A calculated default JSON value for a specific setting.
   */
  default(key?: string): PartialJSONValue | undefined {
    return Private.reifyDefault(this.schema, key);
  }

  private _schema: T;
}

/**
 * A manager for a specific plugin's settings.
 */
export class Settings
  extends BaseSettings<ISettingRegistry.ISchema>
  implements ISettingRegistry.ISettings
{
  /**
   * Instantiate a new plugin settings manager.
   */
  constructor(options: Settings.IOptions) {
    super({ schema: options.plugin.schema });
    this.id = options.plugin.id;
    this.registry = options.registry;
    this.registry.pluginChanged.connect(this._onPluginChanged, this);
  }

  /**
   * The plugin name.
   */
  readonly id: string;

  /**
   * The setting registry instance used as a back-end for these settings.
   */
  readonly registry: ISettingRegistry;

  /**
   * A signal that emits when the plugin's settings have changed.
   */
  get changed(): ISignal<this, void> {
    return this._changed;
  }

  /**
   * The composite of user settings and extension defaults.
   */
  get composite(): ReadonlyPartialJSONObject {
    return this.plugin.data.composite;
  }

  /**
   * Test whether the plugin settings manager disposed.
   */
  get isDisposed(): boolean {
    return this._isDisposed;
  }

  get plugin(): ISettingRegistry.IPlugin {
    return this.registry.plugins[this.id]!;
  }

  /**
   * The plugin settings raw text value.
   */
  get raw(): string {
    return this.plugin.raw;
  }

  /**
   * Whether the settings have been modified by the user or not.
   */
  get isModified(): boolean {
    return !this.isDefault(this.user);
  }

  /**
   * The user settings.
   */
  get user(): ReadonlyPartialJSONObject {
    return this.plugin.data.user;
  }

  /**
   * The published version of the NPM package containing these settings.
   */
  get version(): string {
    return this.plugin.version;
  }

  /**
   * Return the defaults in a commented JSON format.
   */
  annotatedDefaults(): string {
    return Private.annotatedDefaults(this.schema, this.id);
  }

  /**
   * Dispose of the plugin settings resources.
   */
  dispose(): void {
    if (this._isDisposed) {
      return;
    }

    this._isDisposed = true;
    Signal.clearData(this);
  }

  /**
   * Get an individual setting.
   *
   * @param key - The name of the setting being retrieved.
   *
   * @returns The setting value.
   *
   * #### Notes
   * This method returns synchronously because it uses a cached copy of the
   * plugin settings that is synchronized with the registry.
   */
  get(key: string): {
    composite: ReadonlyPartialJSONValue | undefined;
    user: ReadonlyPartialJSONValue | undefined;
  } {
    const { composite, user } = this;

    return {
      composite:
        composite[key] !== undefined ? copy(composite[key]!) : undefined,
      user: user[key] !== undefined ? copy(user[key]!) : undefined
    };
  }

  /**
   * Remove a single setting.
   *
   * @param key - The name of the setting being removed.
   *
   * @returns A promise that resolves when the setting is removed.
   *
   * #### Notes
   * This function is asynchronous because it writes to the setting registry.
   */
  remove(key: string): Promise<void> {
    return this.registry.remove(this.plugin.id, key);
  }

  /**
   * Save all of the plugin's user settings at once.
   */
  save(raw: string): Promise<void> {
    return this.registry.upload(this.plugin.id, raw);
  }

  /**
   * Set a single setting.
   *
   * @param key - The name of the setting being set.
   *
   * @param value - The value of the setting.
   *
   * @returns A promise that resolves when the setting has been saved.
   *
   * #### Notes
   * This function is asynchronous because it writes to the setting registry.
   */
  set(key: string, value: JSONValue): Promise<void> {
    return this.registry.set(this.plugin.id, key, value);
  }

  /**
   * Validates raw settings with comments.
   *
   * @param raw - The JSON with comments string being validated.
   *
   * @returns A list of errors or `null` if valid.
   */
  validate(raw: string): ISchemaValidator.IError[] | null {
    const data = { composite: {}, user: {} };
    const { id, schema } = this.plugin;
    const validator = this.registry.validator;
    const version = this.version;

    return validator.validateData({ data, id, raw, schema, version }, false);
  }

  /**
   * Handle plugin changes in the setting registry.
   */
  private _onPluginChanged(sender: any, plugin: string): void {
    if (plugin === this.plugin.id) {
      this._changed.emit(undefined);
    }
  }

  private _changed = new Signal<this, void>(this);
  private _isDisposed = false;
}

/**
 * A namespace for `SettingRegistry` statics.
 */
export namespace SettingRegistry {
  /**
   * The instantiation options for a setting registry
   */
  export interface IOptions {
    /**
     * The data connector used by the setting registry.
     */
    connector: IDataConnector<ISettingRegistry.IPlugin, string>;

    /**
     * Preloaded plugin data to populate the setting registry.
     */
    plugins?: ISettingRegistry.IPlugin[];

    /**
     * The number of milliseconds before a `load()` call to the registry waits
     * before timing out if it requires a transformation that has not been
     * registered.
     *
     * #### Notes
     * The default value is 7000.
     */
    timeout?: number;

    /**
     * The validator used to enforce the settings JSON schema.
     */
    validator?: ISchemaValidator;
  }

  /**
   * Reconcile the menus.
   *
   * @param reference The reference list of menus.
   * @param addition The list of menus to add.
   * @param warn Warn if the command items are duplicated within the same menu.
   * @returns The reconciled list of menus.
   */
  export function reconcileMenus(
    reference: ISettingRegistry.IMenu[] | null,
    addition: ISettingRegistry.IMenu[] | null,
    warn: boolean = false,
    addNewItems: boolean = true
  ): ISettingRegistry.IMenu[] {
    if (!reference) {
      return addition && addNewItems ? JSONExt.deepCopy(addition) : [];
    }
    if (!addition) {
      return JSONExt.deepCopy(reference);
    }

    const merged = JSONExt.deepCopy(reference);

    addition.forEach(menu => {
      const refIndex = merged.findIndex(ref => ref.id === menu.id);
      if (refIndex >= 0) {
        merged[refIndex] = {
          ...merged[refIndex],
          ...menu,
          items: reconcileItems(
            merged[refIndex].items,
            menu.items,
            warn,
            addNewItems
          )
        };
      } else {
        if (addNewItems) {
          merged.push(menu);
        }
      }
    });

    return merged;
  }

  /**
   * Merge two set of menu items.
   *
   * @param reference Reference set of menu items
   * @param addition New items to add
   * @param warn Whether to warn if item is duplicated; default to false
   * @returns The merged set of items
   */
  export function reconcileItems<T extends ISettingRegistry.IMenuItem>(
    reference?: T[],
    addition?: T[],
    warn: boolean = false,
    addNewItems: boolean = true
  ): T[] | undefined {
    if (!reference) {
      return addition ? JSONExt.deepCopy(addition) : undefined;
    }
    if (!addition) {
      return JSONExt.deepCopy(reference);
    }

    const items = JSONExt.deepCopy(reference);

    // Merge array element depending on the type
    addition.forEach(item => {
      switch (item.type ?? 'command') {
        case 'separator':
          if (addNewItems) {
            items.push({ ...item });
          }
          break;
        case 'submenu':
          if (item.submenu) {
            const refIndex = items.findIndex(
              ref =>
                ref.type === 'submenu' && ref.submenu?.id === item.submenu?.id
            );
            if (refIndex < 0) {
              if (addNewItems) {
                items.push(JSONExt.deepCopy(item));
              }
            } else {
              items[refIndex] = {
                ...items[refIndex],
                ...item,
                submenu: reconcileMenus(
                  items[refIndex].submenu
                    ? [items[refIndex].submenu as any]
                    : null,
                  [item.submenu],
                  warn,
                  addNewItems
                )[0]
              };
            }
          }
          break;
        case 'command':
          if (item.command) {
            const refIndex = items.findIndex(
              ref =>
                ref.command === item.command &&
                ref.selector === item.selector &&
                JSONExt.deepEqual(ref.args ?? {}, item.args ?? {})
            );
            if (refIndex < 0) {
              if (addNewItems) {
                items.push({ ...item });
              }
            } else {
              if (warn) {
                console.warn(
                  `Menu entry for command '${item.command}' is duplicated.`
                );
              }
              items[refIndex] = { ...items[refIndex], ...item };
            }
          }
      }
    });

    return items;
  }

  /**
   * Remove disabled entries from menu items
   *
   * @param items Menu items
   * @returns Filtered menu items
   */
  export function filterDisabledItems<T extends ISettingRegistry.IMenuItem>(
    items: T[]
  ): T[] {
    return items.reduce<T[]>((final, value) => {
      const copy = { ...value };
      if (!copy.disabled) {
        if (copy.type === 'submenu') {
          const { submenu } = copy;
          if (submenu && !submenu.disabled) {
            copy.submenu = {
              ...submenu,
              items: filterDisabledItems(submenu.items ?? [])
            };
          }
        }
        final.push(copy);
      }

      return final;
    }, []);
  }

  /**
   * Reconcile default and user shortcuts and return the composite list.
   *
   * Shortcuts are compared by their selectors upgraded to this version, so a
   * shortcut stored with a selector of an earlier version still disables or
   * replaces a default. Two enabled shortcuts of the same origin collide only
   * if they are stored with the same selector.
   *
   * @param defaults - The list of default shortcuts.
   *
   * @param user - The list of user shortcut overrides and additions.
   *
   * @returns A loadable list of shortcuts (omitting disabled and overridden).
   */
  export function reconcileShortcuts(
    defaults: ISettingRegistry.IShortcut[],
    user: ISettingRegistry.IShortcut[]
  ): ISettingRegistry.IShortcut[] {
    const memo: {
      [keys: string]: {
        [selector: string]: {
          // The disabling shortcuts, with their selectors as stored.
          disabled: { command: string; selector: string }[];
          // The enabled shortcuts, by their selectors as stored.
          user: Map<string, ISettingRegistry.IShortcut>;
          defaults: Map<string, ISettingRegistry.IShortcut>;
        };
      };
    } = {};
    const lookup = (shortcut: ISettingRegistry.IShortcut) => {
      const keys =
        CommandRegistry.normalizeKeys(shortcut).join(RECORD_SEPARATOR);
      if (!keys) {
        return null;
      }
      if (!(keys in memo)) {
        memo[keys] = {};
      }
      if (!(shortcut.selector in memo[keys])) {
        memo[keys][shortcut.selector] = {
          disabled: [],
          user: new Map(),
          defaults: new Map()
        };
      }
      return memo[keys][shortcut.selector];
    };

    // If a user shortcut collides with another user shortcut warn and filter.
    const upgradedUser = Private.upgradeShortcuts(user);
    const enabledUser = upgradedUser.filter((shortcut, index) => {
      const entry = lookup(shortcut);
      if (!entry) {
        console.warn(
          'Skipping this shortcut because there are no actionable keys on this platform',
          shortcut
        );
        return false;
      }
      const stored = user[index].selector;
      if (shortcut.disabled) {
        entry.disabled.push({ command: shortcut.command, selector: stored });
        return false;
      }
      const collision = entry.user.get(stored);
      if (collision) {
        console.warn(
          'Skipping',
          shortcut,
          'shortcut because it collides with another enabled shortcut:',
          collision
        );
        return false;
      }
      entry.user.set(stored, shortcut);
      return true;
    });

    // Disabling defaults (e.g. from `overrides.json`) apply to all the defaults.
    const upgradedDefaults = Private.upgradeShortcuts(defaults);
    upgradedDefaults.forEach((shortcut, index) => {
      if (shortcut.disabled) {
        lookup(shortcut)?.disabled.push({
          command: shortcut.command,
          selector: defaults[index].selector
        });
      }
    });

    // Filter out the defaults that are replaced by a user shortcut, that are
    // disabled, or that collide with another default.
    const enabledDefaults = upgradedDefaults.filter((shortcut, index) => {
      if (shortcut.disabled) {
        return false;
      }
      const entry = lookup(shortcut);
      if (!entry || entry.user.size > 0) {
        return false;
      }
      const stored = defaults[index].selector;
      // Defaults stored with different selectors can share the upgraded one,
      // such as Shift B of jupyterlab-rise and of `notebook:insert-heading-below`,
      // so a disabling shortcut stored with another selector needs the command.
      const isDisabled = entry.disabled.some(
        disabling =>
          disabling.selector === stored ||
          disabling.command === shortcut.command
      );
      if (isDisabled) {
        return false;
      }
      const collision = entry.defaults.get(stored);
      if (collision) {
        console.warn(
          'Skipping',
          shortcut,
          'default shortcut because it collides with another enabled default shortcut:',
          collision
        );
        return false;
      }
      entry.defaults.set(stored, shortcut);
      return true;
    });

    // Return all the shortcuts that should be registered
    return (
      enabledUser
        .concat(enabledDefaults)
        // Fix shortcuts comparison in rjsf Form to avoid polluting the user settings
        .map(shortcut => {
          return { args: {}, ...shortcut };
        })
    );
  }

  /**
   * Upgrade the selectors of shortcuts stored for an earlier version.
   *
   * @returns Copies of the shortcuts, with the selectors of this version.
   */
  export function upgradeShortcuts<T extends { selector: string }>(
    shortcuts: T[]
  ): T[] {
    return Private.upgradeShortcuts(shortcuts);
  }

  /**
   * Merge two set of toolbar items.
   *
   * @param reference Reference set of toolbar items
   * @param addition New items to add
   * @param warn Whether to warn if item is duplicated; default to false
   * @returns The merged set of items
   */
  export function reconcileToolbarItems(
    reference?: ISettingRegistry.IToolbarItem[],
    addition?: ISettingRegistry.IToolbarItem[],
    warn: boolean = false
  ): ISettingRegistry.IToolbarItem[] | undefined {
    if (!reference) {
      return addition ? JSONExt.deepCopy(addition) : undefined;
    }
    if (!addition) {
      return JSONExt.deepCopy(reference);
    }

    const items = JSONExt.deepCopy(reference);

    // Merge array element depending on the type
    addition.forEach(item => {
      // Name must be unique so it's sufficient to only compare it
      const refIndex = items.findIndex(ref => ref.name === item.name);
      if (refIndex < 0) {
        items.push({ ...item });
      } else {
        if (
          warn &&
          JSONExt.deepEqual(Object.keys(item), Object.keys(items[refIndex]))
        ) {
          console.warn(`Toolbar item '${item.name}' is duplicated.`);
        }
        items[refIndex] = { ...items[refIndex], ...item };
      }
    });

    return items;
  }
}

/**
 * A namespace for `Settings` statics.
 */
export namespace Settings {
  /**
   * The instantiation options for a `Settings` object.
   */
  export interface IOptions {
    /**
     * The setting values for a plugin.
     */
    plugin: ISettingRegistry.IPlugin;

    /**
     * The system registry instance used by the settings manager.
     */
    registry: ISettingRegistry;
  }
}

/**
 * A namespace for private module data.
 */
namespace Private {
  /**
   * A schema and the validator built from it.
   */
  export interface ICompiledSchema {
    /**
     * The copy of the schema that the validator uses.
     */
    schema: PartialJSONObject;

    /**
     * The draft-07 validator for the schema.
     */
    validator: Validator;
  }

  /**
   * Keywords whose value is a schema or an array of schemas.
   */
  const SCHEMA_KEYWORDS = new Set([
    'additionalItems',
    'additionalProperties',
    'allOf',
    'anyOf',
    'contains',
    'else',
    'if',
    'items',
    'not',
    'oneOf',
    'prefixItems',
    'propertyNames',
    'then',
    'unevaluatedItems',
    'unevaluatedProperties'
  ]);

  /**
   * Keywords whose value maps names to schemas.
   */
  const SCHEMA_MAP_KEYWORDS = new Set([
    '$defs',
    'definitions',
    'dependencies',
    'dependentSchemas',
    'patternProperties',
    'properties'
  ]);

  /**
   * Keywords whose errors only say that a subschema failed; the subschema's
   * own errors follow them.
   */
  const WRAPPER_KEYWORDS = new Set([
    '$recursiveRef',
    '$ref',
    'additionalItems',
    'additionalProperties',
    'allOf',
    'items',
    'patternProperties',
    'prefixItems',
    'properties',
    'unevaluatedItems',
    'unevaluatedProperties'
  ]);

  /**
   * Build a validator that reports every error, from a copy of the schema.
   */
  export function compile(schema: PartialJSONObject): ICompiledSchema {
    // The validator adds properties to the schema it is given.
    const copied = copy(schema);
    removeFormat(copied);
    return { schema: copied, validator: new Validator(copied, '7', false) };
  }

  /**
   * Remove `format` keywords from a schema in place, so that formats are not
   * checked. A property named `format` is kept.
   */
  function removeFormat(schema: PartialJSONValue | undefined): void {
    if (!isObject(schema)) {
      return;
    }
    delete schema.format;
    for (const [keyword, value] of Object.entries(schema)) {
      if (SCHEMA_KEYWORDS.has(keyword)) {
        (Array.isArray(value) ? value : [value]).forEach(removeFormat);
      } else if (SCHEMA_MAP_KEYWORDS.has(keyword) && isObject(value)) {
        Object.values(value).forEach(removeFormat);
      }
    }
  }

  /**
   * Fill the values missing from `data` with the defaults of `schema`, like
   * Ajv's `useDefaults` option: defaults in `anyOf`, `oneOf`, `not`, `if`,
   * `then`, `else` and `dependencies` are not used.
   */
  export function applyDefaults(
    schema: PartialJSONValue | undefined,
    data: PartialJSONValue | undefined,
    root: PartialJSONObject
  ): void {
    if (!isObject(schema)) {
      return;
    }
    if (typeof schema.$ref === 'string') {
      applyDefaults(resolveRef(root, schema.$ref), data, root);
    }
    if (Array.isArray(schema.allOf)) {
      for (const subschema of schema.allOf) {
        applyDefaults(subschema, data, root);
      }
    }
    if (isObject(data)) {
      const properties = isObject(schema.properties) ? schema.properties : {};
      for (const [key, subschema] of Object.entries(properties)) {
        if (
          data[key] === undefined &&
          isObject(subschema) &&
          subschema.default !== undefined
        ) {
          data[key] = copy(subschema.default);
        }
      }
      const patterns = isObject(schema.patternProperties)
        ? Object.entries(schema.patternProperties)
        : [];
      for (const [key, value] of Object.entries(data)) {
        const matches = patterns.filter(([pattern]) =>
          new RegExp(pattern, 'u').test(key)
        );
        if (Object.prototype.hasOwnProperty.call(properties, key)) {
          applyDefaults(properties[key], value, root);
        } else if (matches.length === 0) {
          applyDefaults(schema.additionalProperties, value, root);
        }
        for (const [, subschema] of matches) {
          applyDefaults(subschema, value, root);
        }
      }
    } else if (Array.isArray(data)) {
      const { additionalItems, items } = schema;
      if (Array.isArray(items)) {
        items.forEach((subschema, index) => {
          if (
            data[index] === undefined &&
            isObject(subschema) &&
            subschema.default !== undefined
          ) {
            data[index] = copy(subschema.default);
          }
        });
        data.forEach((item, index) => {
          const subschema =
            index < items.length ? items[index] : additionalItems;
          applyDefaults(subschema, item, root);
        });
      } else {
        data.forEach(item => applyDefaults(items, item, root));
      }
    }
  }

  /**
   * Convert validator output into setting registry errors.
   *
   * Units that only wrap a subschema's errors are dropped. An unknown property
   * is reported on its parent, with its name in `params.additionalProperty`.
   */
  export function toErrors(units: OutputUnit[]): ISchemaValidator.IError[] {
    const errors: ISchemaValidator.IError[] = [];
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      const next: OutputUnit | undefined = units[i + 1];
      const prefix = `${unit.instanceLocation}/`;
      if (
        unit.keyword === 'additionalProperties' &&
        next?.keyword === 'false' &&
        next.instanceLocation.startsWith(prefix)
      ) {
        const property = decodeToken(
          next.instanceLocation.slice(prefix.length)
        );
        errors.push({
          ...toError(unit),
          params: { additionalProperty: property }
        });
        i++;
      } else if (!WRAPPER_KEYWORDS.has(unit.keyword)) {
        errors.push(toError(unit));
      }
    }
    return errors;
  }

  /**
   * Convert one unit of validator output into a setting registry error.
   */
  function toError(unit: OutputUnit): ISchemaValidator.IError {
    return {
      instancePath: decodeURIComponent(unit.instanceLocation.replace(/^#/, '')),
      keyword: unit.keyword,
      message: unit.error,
      schemaPath: unit.keywordLocation
    };
  }

  /**
   * Decode one token of a JSON pointer in a URI fragment.
   */
  function decodeToken(token: string): string {
    return decodeURIComponent(token).replace(/~1/g, '/').replace(/~0/g, '~');
  }

  /**
   * Resolve a `$ref` to a location in the same schema, such as
   * `#/definitions/item`.
   */
  function resolveRef(
    root: PartialJSONObject,
    ref: string
  ): PartialJSONValue | undefined {
    if (ref !== '#' && !ref.startsWith('#/')) {
      return undefined;
    }
    let node: PartialJSONValue | undefined = root;
    for (const token of ref.split('/').slice(1)) {
      const key = decodeToken(token);
      node = Array.isArray(node)
        ? node[Number(key)]
        : isObject(node)
          ? node[key]
          : undefined;
    }
    return node;
  }

  /**
   * Whether a JSON value is an object, and not an array or `null`.
   */
  function isObject(
    value: PartialJSONValue | undefined
  ): value is PartialJSONObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  /**
   * The default indentation level, uses spaces instead of tabs.
   */
  const indent = '    ';

  /**
   * Replacement text for schema properties missing a `description` field.
   */
  const nondescript = '[missing schema description]';

  /**
   * Replacement text for schema properties missing a `title` field.
   */
  const untitled = '[missing schema title]';

  /**
   * Returns an annotated (JSON with comments) version of a schema's defaults.
   */
  export function annotatedDefaults(
    schema: ISettingRegistry.ISchema,
    plugin: string
  ): string {
    const { description, properties, title } = schema;
    const keys = properties
      ? Object.keys(properties).sort((a, b) => a.localeCompare(b))
      : [];
    const length = Math.max((description || nondescript).length, plugin.length);

    return [
      '{',
      prefix(`${title || untitled}`),
      prefix(plugin),
      prefix(description || nondescript),
      prefix('*'.repeat(length)),
      '',
      join(keys.map(key => defaultDocumentedValue(schema, key))),
      '}'
    ].join('\n');
  }

  /**
   * Returns an annotated (JSON with comments) version of a plugin's
   * setting data.
   */
  export function annotatedPlugin(
    plugin: ISettingRegistry.IPlugin,
    data: JSONObject
  ): string {
    const { description, title } = plugin.schema;
    const keys = Object.keys(data).sort((a, b) => a.localeCompare(b));
    const length = Math.max(
      (description || nondescript).length,
      plugin.id.length
    );

    return [
      '{',
      prefix(`${title || untitled}`),
      prefix(plugin.id),
      prefix(description || nondescript),
      prefix('*'.repeat(length)),
      '',
      join(keys.map(key => documentedValue(plugin.schema, key, data[key]))),
      '}'
    ].join('\n');
  }

  /**
   * Returns the default value-with-documentation-string for a
   * specific schema property.
   */
  function defaultDocumentedValue(
    schema: ISettingRegistry.ISchema,
    key: string
  ): string {
    const props = (schema.properties && schema.properties[key]) || {};
    const type = props['type'];
    const description = props['description'] || nondescript;
    const title = props['title'] || '';
    const reified = reifyDefault(schema, key);
    const spaces = indent.length;
    const defaults =
      reified !== undefined
        ? prefix(`"${key}": ${JSON.stringify(reified, null, spaces)}`, indent)
        : prefix(`"${key}": ${type}`);

    return [prefix(title), prefix(description), defaults]
      .filter(str => str.length)
      .join('\n');
  }

  /**
   * Returns a value-with-documentation-string for a specific schema property.
   */
  function documentedValue(
    schema: ISettingRegistry.ISchema,
    key: string,
    value: JSONValue
  ): string {
    const props = schema.properties && schema.properties[key];
    const description = (props && props['description']) || nondescript;
    const title = (props && props['title']) || untitled;
    const spaces = indent.length;
    const attribute = prefix(
      `"${key}": ${JSON.stringify(value, null, spaces)}`,
      indent
    );

    return [prefix(title), prefix(description), attribute].join('\n');
  }

  /**
   * Returns a joined string with line breaks and commas where appropriate.
   */
  function join(body: string[]): string {
    return body.reduce((acc, val, idx) => {
      const rows = val.split('\n');
      const last = rows[rows.length - 1];
      const comment = last.trim().indexOf('//') === 0;
      const comma = comment || idx === body.length - 1 ? '' : ',';
      const separator = idx === body.length - 1 ? '' : '\n\n';

      return acc + val + comma + separator;
    }, '');
  }

  /**
   * Returns a documentation string with a comment prefix added on every line.
   */
  function prefix(source: string, pre = `${indent}// `): string {
    return pre + source.split('\n').join(`\n${pre}`);
  }

  /**
   * Create a fully extrapolated default value for a root key in a schema.
   *
   * @todo This function would ideally reuse `getDefaultFormState` from rjsf
   * with appropriate`defaultFormStateBehavior` setting, as currently
   * these two implementations duplicate each other.
   *
   * Note: absence of a property may mean something else than the default.
   */
  export function reifyDefault(
    schema: ISettingRegistry.IProperty,
    root?: string,
    definitions?: PartialJSONObject,
    required?: boolean
  ): PartialJSONValue | undefined {
    definitions = definitions ?? (schema.definitions as PartialJSONObject);
    // If the property is at the root level, traverse its schema.
    required = root
      ? schema.required instanceof Array &&
        schema.required?.includes(root as any)
      : required;
    schema = (root ? schema.properties?.[root] : schema) || {};

    if (schema.type === 'object') {
      // Make a copy of the default value to populate.
      const result = JSONExt.deepCopy(schema.default as PartialJSONObject);

      // Iterate through and populate each child property.
      const props = schema.properties || {};
      for (const property in props) {
        result[property] = reifyDefault(
          props[property],
          undefined,
          definitions,
          schema.required instanceof Array &&
            schema.required?.includes(property as any)
        );
      }

      return result;
    } else if (schema.type === 'array') {
      const defaultDefined = typeof schema.default !== 'undefined';
      const shouldPopulateDefaultArray = defaultDefined || required;
      if (!shouldPopulateDefaultArray) {
        return undefined;
      }
      // Make a copy of the default value to populate.
      const result = defaultDefined
        ? JSONExt.deepCopy(schema.default as PartialJSONArray)
        : [];

      // Items defines the properties of each item in the array
      let props = (schema.items as PartialJSONObject) || {};
      // Use referenced definition if one exists
      if (props['$ref'] && definitions) {
        const ref: string = (props['$ref'] as string).replace(
          '#/definitions/',
          ''
        );
        props = (definitions[ref] as PartialJSONObject) ?? {};
      }
      // Iterate through the items in the array and fill in defaults
      for (const item in result) {
        if (props.type === 'object') {
          // Use the values that are hard-coded in the default array over the defaults for each field.
          const reified = reifyDefault(
            props,
            undefined,
            definitions
          ) as PartialJSONObject;
          result[item] = { ...reified, ...(result[item] as PartialJSONObject) };
        }
      }

      return result;
    } else {
      return schema.default;
    }
  }

  /**
   * Selectors which were previously warned about.
   */
  const selectorsAlreadyWarnedAbout = new Set<string>();

  /**
   * Upgrade shortcuts to ensure no breaking changes between minor versions.
   */
  export function upgradeShortcuts<T extends { selector: string }>(
    shortcuts: T[]
  ): T[] {
    const selectorDeprecationWarnings = new Set();
    const changes = [
      {
        old: '.jp-Notebook:focus.jp-mod-commandMode',
        new: '.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus',
        versionDeprecated: 'JupyterLab 4.1'
      },
      {
        old: '.jp-Notebook.jp-mod-commandMode :focus:not(:read-write)',
        new: '.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus',
        versionDeprecated: 'JupyterLab 4.1.1'
      },
      {
        old: '.jp-Notebook:focus',
        new: '.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus',
        versionDeprecated: 'JupyterLab 4.1'
      },
      {
        old: '[data-jp-traversable]:focus',
        new: '.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus',
        versionDeprecated: 'JupyterLab 4.1'
      },
      {
        old: '[data-jp-kernel-user]:focus',
        new: '[data-jp-kernel-user]:not(.jp-mod-readWrite) :focus:not(:read-write)',
        versionDeprecated: 'JupyterLab 4.1'
      },
      {
        old: '[data-jp-kernel-user] :focus:not(:read-write)',
        new: '[data-jp-kernel-user]:not(.jp-mod-readWrite) :focus:not(:read-write)',
        versionDeprecated: 'JupyterLab 4.1.1'
      }
    ];
    const upgraded = shortcuts.map(shortcut => {
      const oldSelector = shortcut.selector;
      const shouldWarn = !selectorsAlreadyWarnedAbout.has(oldSelector);
      let newSelector = oldSelector;
      for (const change of changes) {
        if (newSelector.includes(change.old)) {
          newSelector = newSelector.replace(change.old, change.new);
          if (shouldWarn) {
            selectorDeprecationWarnings.add(
              `"${change.old}" was replaced with "${change.new}" in ${change.versionDeprecated} (present in "${oldSelector}")`
            );
            selectorsAlreadyWarnedAbout.add(oldSelector);
          }
        }
      }
      return { ...shortcut, selector: newSelector };
    });
    if (selectorDeprecationWarnings.size > 0) {
      console.warn(
        'Deprecated shortcut selectors: ' +
          [...selectorDeprecationWarnings].join('\n') +
          '\n\nThe selectors will be substituted transparently this time, but need to be updated at source before next major release.'
      );
    }
    return upgraded;
  }
}
