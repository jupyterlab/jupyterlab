// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import sanitize from 'sanitize-html';
import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import { Allowlist } from './allowlist';
import { toFragment, toLegacyOptions } from './legacy';
import { NativeEngine } from './native';

/**
 * A class to sanitize HTML strings.
 */
export class Sanitizer implements IRenderMime.ISanitizer {
  constructor() {
    this._configure();
  }

  /**
   * Sanitize an HTML string.
   *
   * @param dirty - The dirty text.
   *
   * @param options - The optional sanitization options.
   *
   * @returns The sanitized string.
   */
  sanitize(dirty: string, options?: IRenderMime.ISanitizerOptions): string {
    return sanitize(dirty, { ...this._options, ...(options || {}) });
  }

  /**
   * Sanitize an HTML string to nodes, so that it is not parsed again.
   *
   * With the native engine, the options cannot allow what the browser always
   * removes, such as `script` and `iframe` elements.
   */
  sanitizeToFragment(
    dirty: string,
    options?: IRenderMime.ISanitizerOptions
  ): DocumentFragment {
    return (
      this._native?.toFragment(dirty, options) ??
      toFragment(this.sanitize(dirty, options))
    );
  }

  /**
   * The engine of `sanitizeToFragment()`: the browser Sanitizer API or
   * sanitize-html, which also takes calls with options that native cannot apply.
   */
  get engine(): 'native' | 'legacy' {
    return this._native ? 'native' : 'legacy';
  }

  /**
   * Set the engine of `sanitizeToFragment()`. `'auto'` is native where the
   * browser supports it.
   */
  setEngine(engine: 'auto' | 'legacy'): void {
    this._engine = engine;
    this._configure();
  }

  /**
   * @returns Whether to replace URLs by HTML anchors.
   */
  getAutolink(): boolean {
    return this._autolink;
  }

  /**
   * @returns Whether URLs are auto-linked incrementally (asynchronously,
   * across animation frames) rather than in a single synchronous pass.
   */
  getIncrementalAutolink(): boolean {
    return this._incrementalAutolink;
  }

  /**
   * @returns Whether to allow name and id attributes.
   */
  get allowNamedProperties(): boolean {
    return this._allowNamedProperties;
  }

  /**
   * @returns Whether to allow command linker attributes.
   */
  get allowCommandLinker(): boolean {
    return this._allowCommandLinker;
  }

  /**
   * Set the allowed schemes
   *
   * @param scheme Allowed schemes.
   * Automatically regenerates sanitizer options to apply the change.
   * Note: the schemes merge into the current config and does not get overwritten.
   */
  setAllowedSchemes(scheme: Array<string>): void {
    // Force copy of `scheme`
    this._customAllowedSchemes = [...scheme];
    this._configure();
  }

  /**
   * Set the URL replacement boolean.
   *
   * @param autolink URL replacement boolean.
   */
  setAutolink(autolink: boolean): void {
    this._autolink = autolink;
  }

  /**
   * Set whether URLs are auto-linked incrementally (asynchronously, across
   * animation frames) rather than in a single synchronous pass.
   *
   * Disabling this also disables incremental rendering of the text output (it is
   * rendered synchronously in a single blocking pass).
   *
   * @param incrementalAutolink Whether to auto-link incrementally.
   */
  setIncrementalAutolink(incrementalAutolink: boolean): void {
    this._incrementalAutolink = incrementalAutolink;
  }

  /**
   * Set the whether to allow `name` and `id` attributes.
   */
  setAllowNamedProperties(allowNamedProperties: boolean): void {
    this._allowNamedProperties = allowNamedProperties;
    this._configure();
  }

  /**
   * Set whether to allow command linker attributes.
   *
   * @param allowCommandLinker Whether to allow command linker attributes.
   */
  setAllowCommandLinker(allowCommandLinker: boolean): void {
    this._allowCommandLinker = allowCommandLinker;
    this._configure();
  }

  private _configure(): void {
    const allowlist = Allowlist.build({
      allowedSchemes: this._customAllowedSchemes,
      allowNamedProperties: this._allowNamedProperties,
      allowCommandLinker: this._allowCommandLinker
    });
    const onDeprecatedClassName = (name: string) =>
      this._warnDeprecatedClassName(name);
    this._options = toLegacyOptions(allowlist, onDeprecatedClassName);
    this._native = null;
    if (this._engine === 'auto') {
      try {
        this._native = NativeEngine.create(allowlist, onDeprecatedClassName);
      } catch (error) {
        if (!this._loggedNativeError) {
          this._loggedNativeError = true;
          console.error(
            'The browser rejected the HTML sanitizer configuration. Using sanitize-html instead.',
            error
          );
        }
      }
    }
  }

  /**
   * Warn once for each deprecated class name that the sanitizer keeps.
   */
  private _warnDeprecatedClassName(name: string): void {
    if (!this._warnedClassNames.has(name)) {
      this._warnedClassNames.add(name);
      console.warn(
        `The HTML sanitizer kept the class name "${name}" because it is on an allowlist for extensions, which is deprecated. Use a class name that does not start with "jp-" instead.`
      );
    }
  }

  private _autolink: boolean = true;
  private _incrementalAutolink: boolean = true;
  private _allowNamedProperties: boolean = false;
  private _allowCommandLinker: boolean = true;
  private _customAllowedSchemes: string[] | undefined;
  private _warnedClassNames = new Set<string>();
  private _engine: 'auto' | 'legacy' = 'auto';
  private _native: NativeEngine | null = null;
  private _loggedNativeError = false;
  private _options: sanitize.IOptions;
}
