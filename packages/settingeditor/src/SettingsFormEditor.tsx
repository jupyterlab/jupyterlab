/* -----------------------------------------------------------------------------
| Copyright (c) Jupyter Development Team.
| Distributed under the terms of the Modified BSD License.
|----------------------------------------------------------------------------*/
/* eslint-disable @typescript-eslint/no-explicit-any */

import React from 'react';

import { Dialog, showDialog, showErrorMessage } from '@jupyterlab/apputils';
import type { ISettingRegistry, Settings } from '@jupyterlab/settingregistry';
import type { ITranslator } from '@jupyterlab/translation';
import type { IFormRenderer } from '@jupyterlab/ui-components';
import { Button, FormComponent } from '@jupyterlab/ui-components';
import type {
  PartialJSONObject,
  ReadonlyJSONObject,
  ReadonlyPartialJSONObject
} from '@lumino/coreutils';
import { JSONExt } from '@lumino/coreutils';
import { Debouncer } from '@lumino/polling';
import type { IChangeEvent } from '@rjsf/core';
// The settings editor is loaded on demand and needs the validator to render.
// eslint-disable-next-line jupyter/prefer-lazy-imports
import validatorAjv8 from '@rjsf/validator-ajv8';
import type { Field, RJSFSchema, UiSchema } from '@rjsf/utils';

import type { SettingsEditor } from './settingseditor';

/**
 * Indentation to use when saving the settings as JSON document.
 */
const JSON_INDENTATION = 4;

/**
 * Namespace for a React component that prepares the settings for a
 * given plugin to be rendered in the FormEditor.
 */
export namespace SettingsFormEditor {
  /**
   * Props passed to the SettingsFormEditor component
   */
  export interface IProps {
    /**
     * Settings object with schema and user defined values.
     */
    settings: Settings;

    /**
     * Dictionary used for custom field renderers in the form.
     */
    renderers: { [id: string]: { [property: string]: IFormRenderer } };

    /**
     * Translator object
     */
    translator: ITranslator;

    /**
     * Callback to update the plugin list when a validation error occurs.
     */
    hasError: (error: boolean) => void;

    /**
     * Handler for when selection change is triggered by scrolling
     * in the SettingsPanel.
     */
    onSelect: (id: string) => void;

    /**
     * Sends whether this editor has unsaved changes to the parent class.
     */
    updateDirtyState: (dirty: boolean) => void;

    /**
     * The search result for the plugin.
     */
    filteredValues: SettingsEditor.PluginMatch;
  }

  export interface IState {
    /**
     * Indicates whether the settings have been modified. Used for hiding
     * the "Restore to Default" button when there are no changes.
     */
    isModified: boolean;

    // The following are state derived from props for memoization to avoid
    // `Form` update that results in focus lost
    // A better fix (that will break the API) would be to move this as props
    // of the component
    /**
     * Form UI schema
     */
    uiSchema: UiSchema;
    /**
     * Filtered schema
     */
    filteredSchema?: ISettingRegistry.ISchema;
    /**
     * Form context
     */
    formContext?: any;
  }
}

/**
 * A React component that prepares the settings for a
 * given plugin to be rendered in the FormEditor.
 */
export class SettingsFormEditor extends React.Component<
  SettingsFormEditor.IProps,
  SettingsFormEditor.IState
> {
  constructor(props: SettingsFormEditor.IProps) {
    super(props);
    const { settings } = props;
    settings.changed.connect(this._syncFormDataWithSettings);
    this._formData = settings.composite as ReadonlyJSONObject;

    this.state = {
      isModified: settings.isModified,
      uiSchema: this._createUiSchema(),
      filteredSchema: this._createFilteredSchema(
        Private.getMatchingFields(props.filteredValues)
      ),
      formContext: {
        defaultFormData: this.props.settings.default(),
        settings: this.props.settings,
        schema: JSONExt.deepCopy(this.props.settings.schema)
      }
    };
    this.handleChange = this.handleChange.bind(this);
    this._debouncer = new Debouncer(this._handleChange);
  }

  componentDidUpdate(prevProps: SettingsFormEditor.IProps): void {
    this._setUiSchema(prevProps.renderers[prevProps.settings.id]);
    this._setFilteredSchema(prevProps);

    if (prevProps.settings !== this.props.settings) {
      prevProps.settings.changed.disconnect(this._syncFormDataWithSettings);
      this.props.settings.changed.connect(this._syncFormDataWithSettings);
      this._formData = this.props.settings.composite as ReadonlyJSONObject;
      this._changeId++;
      this._lastSettledChangeId = this._changeId;
      this.setState(previousState => ({
        formContext: {
          ...previousState.formContext,
          settings: this.props.settings,
          defaultFormData: this.props.settings.default()
        }
      }));
    }
  }

  componentWillUnmount(): void {
    this.props.settings.changed.disconnect(this._syncFormDataWithSettings);
    this._debouncer.dispose();
  }

  /**
   * Handler for edits made in the form editor.
   */
  handleChange(): void {
    this._handleChange(this._formData, this._changeId);
  }

  private _handleChange = (
    formData: ReadonlyJSONObject,
    changeId: number
  ): void => {
    if (changeId !== this._changeId) {
      return;
    }

    // Prevent unnecessary save when opening settings that haven't been modified.
    if (
      !this.props.settings.isModified &&
      this.props.settings.isDefault(formData)
    ) {
      this._lastSettledChangeId = changeId;
      this.props.updateDirtyState(false);
      return;
    }
    this.props.settings
      .save(JSON.stringify(formData, undefined, JSON_INDENTATION))
      .then(() => {
        if (changeId !== this._changeId) {
          return;
        }
        this._lastSettledChangeId = changeId;
        this._formData = this.props.settings.composite as ReadonlyJSONObject;
        this.props.updateDirtyState(false);
        this.setState({ isModified: this.props.settings.isModified });
      })
      .catch((reason: string) => {
        if (changeId !== this._changeId) {
          return;
        }
        this._lastSettledChangeId = changeId;
        this.props.updateDirtyState(false);
        const trans = this.props.translator.load('jupyterlab');
        void showErrorMessage(trans.__('Error saving settings.'), reason);
      });
  };

  /**
   * Handler for the "Restore to defaults" button - asks for confirmation,
   * then clears all modified settings.
   */
  reset = async (event: React.MouseEvent): Promise<void> => {
    event.stopPropagation();
    const trans = this.props.translator.load('jupyterlab');
    const title = this.props.settings.schema.title || this.props.settings.id;
    const result = await showDialog({
      title: trans.__('Restore to Defaults'),
      body: trans.__(
        'Are you sure you want to restore default settings for "%1"? This action cannot be undone.',
        title
      ),
      buttons: [
        Dialog.cancelButton(),
        Dialog.warnButton({ label: trans.__('Restore to Defaults') })
      ],
      defaultButton: 0
    });
    if (!result.button.accept) {
      return;
    }

    this._changeId++;
    this._lastSettledChangeId = this._changeId;
    for (const field in this.props.settings.user) {
      await this.props.settings.remove(field);
    }
    this._formData = this.props.settings.composite as ReadonlyJSONObject;
    this.setState({ isModified: false });
  };

  private _syncFormDataWithSettings = () => {
    if (this._changeId !== this._lastSettledChangeId) {
      return;
    }
    this._formData = this.props.settings.composite as ReadonlyJSONObject;
    this.setState((prevState, props) => ({
      isModified: props.settings.isModified
    }));
  };

  render(): JSX.Element {
    const trans = this.props.translator.load('jupyterlab');

    return (
      <>
        <div className="jp-SettingsHeader">
          <h2
            className="jp-SettingsHeader-title"
            title={this.props.settings.schema.description}
          >
            {this.props.settings.schema.title}
          </h2>
          <div className="jp-SettingsHeader-buttonbar">
            {this.state.isModified && (
              <Button className="jp-RestoreButton" onClick={this.reset}>
                {trans.__('Restore to Defaults')}
              </Button>
            )}
          </div>
          <div className="jp-SettingsHeader-description">
            {this.props.settings.schema.description}
          </div>
        </div>
        <FormComponent
          validator={validatorAjv8}
          schema={this.state.filteredSchema as RJSFSchema}
          formData={this._getFilteredFormData(this.state.filteredSchema)}
          uiSchema={this.state.uiSchema}
          fields={this._getFields()}
          formContext={this.state.formContext}
          liveValidate
          idPrefix={`jp-SettingsEditor-${this.props.settings.id}`}
          onChange={this._onChange}
          translator={this.props.translator}
          experimental_defaultFormStateBehavior={{
            emptyObjectFields: 'populateRequiredDefaults'
          }}
          buttonStyle="icons"
        />
      </>
    );
  }

  private _onChange = (e: IChangeEvent<ReadonlyPartialJSONObject>): void => {
    this.props.hasError(e.errors.length !== 0);

    // Create a deep copy of the current form data to work with
    const updatedFormData = JSONExt.deepCopy(
      this._formData as PartialJSONObject
    );

    // Only update fields that are actually present in the filtered view
    if (e.formData) {
      // Safely iterate over the keys in e.formData
      Object.keys(e.formData).forEach(key => {
        // Use type assertion to tell TypeScript this is safe
        const formData = e.formData as PartialJSONObject;
        if (formData && key in formData) {
          updatedFormData[key] = formData[key];
        }
      });
    }

    // Convert back to ReadonlyJSONObject for this._formData
    this._formData = updatedFormData as ReadonlyJSONObject;
    const changeId = ++this._changeId;

    if (e.errors.length === 0) {
      this.props.updateDirtyState(true);
      void this._debouncer.invoke(this._formData, changeId);
    }
    this.props.onSelect(this.props.settings.id);
  };

  private _setUiSchema(prevRenderers?: { [id: string]: IFormRenderer }) {
    const renderers = this.props.renderers[this.props.settings.id];
    if (
      !JSONExt.deepEqual(
        Private.getFieldNames(prevRenderers),
        Private.getFieldNames(renderers)
      )
    ) {
      this.setState({ uiSchema: this._createUiSchema() });
    }
  }

  /**
   * Get the custom field components for this plugin, cached so that
   * the form does not remount them on every render.
   */
  private _getFields(): { [property: string]: Field } {
    const renderers = this.props.renderers[this.props.settings.id];
    if (this._fieldsSource !== renderers) {
      this._fieldsSource = renderers;
      this._fields = {};
      for (const property in renderers) {
        const fieldRenderer = renderers[property].fieldRenderer;
        if (fieldRenderer) {
          this._fields[property] = fieldRenderer;
        }
      }
    }
    return this._fields;
  }

  /**
   * Create the UI schema that passes the custom renderers to the form.
   */
  private _createUiSchema(): UiSchema {
    const uiSchema: UiSchema = {};
    const renderers = this.props.renderers[this.props.settings.id];
    for (const id in renderers) {
      if (
        renderers[id].fieldRenderer &&
        Object.keys(this.props.settings.schema.properties ?? {}).includes(id)
      ) {
        uiSchema[id] = {
          'ui:field': id
        };
      }
    }
    return uiSchema;
  }

  private _setFilteredSchema(prevProps: SettingsFormEditor.IProps) {
    const fields = Private.getMatchingFields(this.props.filteredValues);
    // Update the filtered value if the filter, the schema or the
    // renderer descriptions have changed.
    if (
      !JSONExt.deepEqual(
        Private.getMatchingFields(prevProps.filteredValues),
        fields
      ) ||
      !JSONExt.deepEqual(
        this.state.formContext.schema,
        this.props.settings.schema
      ) ||
      !JSONExt.deepEqual(
        Private.getDescriptions(prevProps.renderers[prevProps.settings.id]),
        Private.getDescriptions(this.props.renderers[this.props.settings.id])
      )
    ) {
      const filteredSchema = this._createFilteredSchema(fields);
      this.setState(previousState => ({
        filteredSchema,
        formContext: {
          ...previousState.formContext,
          schema: JSONExt.deepCopy(this.props.settings.schema)
        }
      }));
    }
  }

  /**
   * Create the schema with only the fields that match the search.
   */
  private _createFilteredSchema(
    fields: string[] | null
  ): ISettingRegistry.ISchema {
    const filteredSchema = JSONExt.deepCopy(this.props.settings.schema);
    if (fields !== null) {
      for (const field in filteredSchema.properties) {
        if (!fields.includes(field)) {
          delete filteredSchema.properties[field];
        }
      }
    }
    // Apply description overrides to the copy, leaving the plugin
    // schema (and search over it) unchanged.
    const descriptions = Private.getDescriptions(
      this.props.renderers[this.props.settings.id]
    );
    for (const property in descriptions) {
      const propertySchema = filteredSchema.properties?.[property];
      if (propertySchema) {
        const description = descriptions[property];
        if (description === null) {
          delete propertySchema.description;
        } else {
          propertySchema.description = description;
        }
      }
    }
    return filteredSchema;
  }

  private _getFilteredFormData(
    filteredSchema?: ISettingRegistry.ISchema
  ): ReadonlyJSONObject {
    if (!filteredSchema?.properties) {
      return this._formData;
    }

    const filteredFormData = JSONExt.deepCopy(
      this._formData as PartialJSONObject
    );
    for (const field in filteredFormData) {
      if (!filteredSchema.properties[field]) {
        delete filteredFormData[field];
      }
    }
    return filteredFormData as ReadonlyJSONObject;
  }

  private _fields: { [property: string]: Field } = {};
  private _fieldsSource?: { [property: string]: IFormRenderer };
  private _changeId = 0;
  private _debouncer: Debouncer<void, unknown, [ReadonlyJSONObject, number]>;
  private _formData: ReadonlyJSONObject;
  private _lastSettledChangeId = 0;
}

namespace Private {
  /**
   * Get the names of properties with a custom field renderer.
   */
  export function getFieldNames(renderers?: {
    [property: string]: IFormRenderer;
  }): string[] {
    return Object.keys(renderers ?? {})
      .filter(property => renderers![property].fieldRenderer)
      .sort();
  }

  /**
   * Get the description overrides set by custom renderers.
   */
  export function getDescriptions(renderers?: {
    [property: string]: IFormRenderer;
  }): { [property: string]: string | null } {
    const descriptions: { [property: string]: string | null } = {};
    for (const property in renderers) {
      const description = renderers[property].description;
      if (description !== undefined) {
        descriptions[property] = description;
      }
    }
    return descriptions;
  }

  /**
   * Get the top-level fields that match the search, or `null` to show all
   * the fields.
   */
  export function getMatchingFields(
    match: SettingsEditor.PluginMatch
  ): string[] | null {
    if (match.kind !== 'properties' || match.matches.length === 0) {
      return null;
    }
    return [...new Set(match.matches.map(property => property.path[0]))];
  }
}
