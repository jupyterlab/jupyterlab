/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import type { ITranslator } from '@jupyterlab/translation';
import { ReactWidget } from '@jupyterlab/ui-components';
import React, { useState } from 'react';

/**
 * A namespace for ImportSettings.
 */
namespace ImportSettings {
  /**
   * The props for the ImportSettings component.
   */
  export interface IOptions {
    /**
     * The settings of each section of the imported file, by plugin id.
     */
    importedSettings: Record<string, unknown>;
    /**
     * Called with the ids of the sections selected for import.
     */
    handleImport: (settings: string[]) => void;
    translator: ITranslator;
  }
  /**
   * The props for the ImportSettings DialogBox body.
   */
  export interface IDialogBodyBodyOptions {
    successMessage: string;
    failureMessage?: string;
    failedSettings?: string[];
  }
}

const SettingsImport = (props: ImportSettings.IOptions): JSX.Element => {
  const trans = props.translator.load('jupyterlab');
  const [checkedStates, setCheckedStates] = useState<Record<string, boolean>>(
    () =>
      Object.keys(props.importedSettings).reduce(
        (acc, key) => {
          // Settings can run code, so each section must be selected explicitly.
          acc[key] = false;
          return acc;
        },
        {} as Record<string, boolean>
      )
  );

  const handleCheckboxChange = (key: string, isChecked: boolean) => {
    const updatedStates = { ...checkedStates, [key]: isChecked };
    setCheckedStates(updatedStates);
  };

  const states = Object.values(checkedStates);
  const allChecked = states.length > 0 && states.every(Boolean);
  const someChecked = states.some(Boolean);

  const handleSelectAll = (isChecked: boolean) => {
    const updatedStates: Record<string, boolean> = {};
    for (const key of Object.keys(checkedStates)) {
      updatedStates[key] = isChecked;
    }
    setCheckedStates(updatedStates);
  };

  return (
    <div className="jp-SettingsImport-container">
      <div className="jp-SettingsImport-header">
        <span className="jp-SettingsImport-title">
          {trans.__('Select settings sections to import')}
        </span>
        <button
          className="jp-Button jp-mod-styled jp-mod-accept"
          disabled={!someChecked}
          onClick={() => {
            props.handleImport(
              Object.keys(checkedStates).filter(key => checkedStates[key])
            );
          }}
        >
          {trans.__('Import')}
        </button>
      </div>
      <div className="jp-SettingsImport-warning">
        {trans.__(
          'Settings can make JupyterLab run code, for example through keyboard shortcuts, menus, toolbar buttons or extensions. Select a section only if you trust the author of the file.'
        )}
      </div>
      <label className="jp-SettingsImport-itemLabel jp-SettingsImport-selectAll">
        <span className="jp-SettingsImport-itemKey">
          {trans.__('Select all')}
        </span>
        <input
          type="checkbox"
          checked={allChecked}
          ref={input => {
            if (input) {
              input.indeterminate = someChecked && !allChecked;
            }
          }}
          onChange={e => handleSelectAll(e.target.checked)}
          className="jp-SettingsImport-checkbox"
        />
      </label>
      <div className="jp-SettingsImport-list">
        {Object.entries(props.importedSettings).map(([key, settings]) => (
          <div key={key} className="jp-SettingsImport-item">
            <label className="jp-SettingsImport-itemLabel">
              <span className="jp-SettingsImport-itemKey">{key}</span>
              <input
                type="checkbox"
                checked={checkedStates[key]}
                onChange={e => handleCheckboxChange(key, e.target.checked)}
                className="jp-SettingsImport-checkbox"
              />
            </label>
            <details className="jp-SettingsImport-itemDetails">
              <summary className="jp-SettingsImport-itemSummary">
                {trans.__('Settings')}
              </summary>
              <pre className="jp-SettingsImport-itemValue">
                {JSON.stringify(settings, undefined, 2)}
              </pre>
            </details>
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * A widget for importing settings with checkboxes.
 */
export class ImportSettingsWidget extends ReactWidget {
  /**
   * Constructs a new ImportSettingsWidget.
   *
   * @param importedSettings - The settings to display, by section.
   * @param handleImport - A callback called with the selected sections.
   */
  constructor(options: ImportSettings.IOptions) {
    const { importedSettings, handleImport, translator } = options;
    super();
    this.importedSettings = importedSettings;
    this.handleImport = handleImport;
    this.addClass('jp-SettingsImport-widget');
    this.translator = translator;
  }

  render(): JSX.Element {
    return (
      <SettingsImport
        importedSettings={this.importedSettings}
        handleImport={this.handleImport}
        translator={this.translator}
      />
    );
  }

  private importedSettings: Record<string, unknown>;
  private handleImport: (settings: string[]) => void;
  private translator: ITranslator;
}

const ImportSettingsDialogBody = (
  props: ImportSettings.IDialogBodyBodyOptions
): JSX.Element => {
  return (
    <div>
      <div>{props.successMessage}</div>
      {props.failureMessage && (
        <div>
          <br />
          <div>{props.failureMessage}</div>
          {props.failedSettings &&
            props.failedSettings.map((setting, index) => (
              <div key={index}>{setting}</div>
            ))}
        </div>
      )}
    </div>
  );
};

export class ImportSettingsDialogBodyWidget extends ReactWidget {
  constructor(private _props: ImportSettings.IDialogBodyBodyOptions) {
    super();
  }

  render(): JSX.Element {
    return <ImportSettingsDialogBody {...this._props} />;
  }
}
