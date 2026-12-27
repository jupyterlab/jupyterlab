// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';

declare const brand: unique symbol;
// The browser's factory, which TypeScript's DOM types do not declare.
declare const trustedTypes: unknown;

/**
 * The namespace for Trusted Types policies and the DOM sinks that need them.
 *
 * JupyterLab's CSP lists these policy names, each created once by its owner:
 * - `default` and `jupyterlab-loader`: `bootstrap.js`.
 * - `jupyterlab-webpack`: the rspack runtime.
 * - `jupyterlab-sanitizer`: {@link TrustedTypes.sanitizeToTrustedHTML}.
 * - `jupyterlab-trusted-output` and `jupyterlab-icons`: rendermime and
 *   `LabIcon`, through {@link TrustedTypes.createPolicy}.
 * - `fast-html` and `dompurify`: FAST and DOMPurify.
 */
export namespace TrustedTypes {
  /**
   * HTML from a policy: the browser's `TrustedHTML`, or a string where
   * Trusted Types is unavailable.
   */
  export interface ITrustedHTML {
    readonly [brand]: 'TrustedHTML';
  }

  /**
   * Script from a policy: the browser's `TrustedScript`, or a string where
   * Trusted Types is unavailable.
   */
  export interface ITrustedScript {
    readonly [brand]: 'TrustedScript';
  }

  /**
   * A script URL from a policy: the browser's `TrustedScriptURL`, or a string
   * where Trusted Types is unavailable.
   */
  export interface ITrustedScriptURL {
    readonly [brand]: 'TrustedScriptURL';
  }

  /**
   * The rules of a policy. Each gets the input and any extra arguments of the
   * matching `create*` call; returning `null` or `undefined` gives `''`.
   */
  export interface IPolicyRules {
    createHTML?(input: string, ...args: unknown[]): string | null | undefined;
    createScript?(input: string, ...args: unknown[]): string | null | undefined;
    createScriptURL?(
      input: string,
      ...args: unknown[]
    ): string | null | undefined;
  }

  /**
   * A named policy. Each `create*` method runs the matching rule, or throws a
   * `TypeError` if the policy has none.
   */
  export interface IPolicy {
    readonly name: string;
    createHTML(input: string, ...args: unknown[]): ITrustedHTML;
    createScript(input: string, ...args: unknown[]): ITrustedScript;
    createScriptURL(input: string, ...args: unknown[]): ITrustedScriptURL;
  }

  /**
   * The name of the policy that sanitizes HTML.
   */
  export const SANITIZER_POLICY_NAME = 'jupyterlab-sanitizer';

  /**
   * The name of the policy that rendermime uses for trusted outputs.
   */
  export const TRUSTED_OUTPUT_POLICY_NAME = 'jupyterlab-trusted-output';

  /**
   * The name of the policy that `LabIcon` uses for SVG icons.
   */
  export const ICONS_POLICY_NAME = 'jupyterlab-icons';

  /**
   * Create a policy, or return the one created earlier with the same name;
   * the rules of later calls are ignored.
   *
   * If the browser refuses the name, because the CSP does not list it or other
   * code created it first, this warns and returns a policy that runs the rules
   * but returns plain strings, which the default policy or the CSP then judges.
   *
   * @throws For `default` and {@link SANITIZER_POLICY_NAME}, owned elsewhere.
   */
  export function createPolicy(name: string, rules: IPolicyRules): IPolicy {
    if (name === 'default' || name === SANITIZER_POLICY_NAME) {
      throw new Error(`The "${name}" Trusted Types policy is not created here`);
    }
    return getPolicy(name, rules);
  }

  /**
   * Set the `innerHTML` of an element.
   */
  export function setInnerHTML(element: Element, html: ITrustedHTML): void {
    element.innerHTML = html as unknown as string;
  }

  /**
   * Set the `src` of a script element.
   */
  export function setScriptSrc(
    script: HTMLScriptElement,
    url: ITrustedScriptURL
  ): void {
    script.src = url as unknown as string;
  }

  /**
   * Set the text of a script element.
   */
  export function setScriptText(
    script: HTMLScriptElement,
    code: ITrustedScript
  ): void {
    script.textContent = code as unknown as string;
  }

  /**
   * Parse a document with a new `DOMParser`.
   */
  export function parseFromString(
    html: ITrustedHTML,
    type: DOMParserSupportedType
  ): Document {
    return new DOMParser().parseFromString(html as unknown as string, type);
  }

  /**
   * Sanitize HTML through the {@link SANITIZER_POLICY_NAME} policy.
   *
   * @param sanitizer - The sanitizer to run.
   * @param options - The options to pass to `sanitizer.sanitize()`.
   */
  export function sanitizeToTrustedHTML(
    dirty: string,
    sanitizer: IRenderMime.ISanitizer,
    options?: IRenderMime.ISanitizerOptions
  ): ITrustedHTML {
    const policy = getPolicy(SANITIZER_POLICY_NAME, sanitizerRules);
    return policy.createHTML(dirty, sanitizer, options);
  }

  /**
   * The part of the browser's `TrustedTypePolicyFactory` used here.
   */
  interface IFactory {
    createPolicy(name: string, rules: IPolicyRules): IPolicy;
  }

  const sanitizerRules: IPolicyRules = {
    createHTML: (
      dirty: string,
      sanitizer: IRenderMime.ISanitizer,
      options?: IRenderMime.ISanitizerOptions
    ) => sanitizer.sanitize(dirty, options)
  };

  const policies = new Map<string, IPolicy>();

  function getPolicy(name: string, rules: IPolicyRules): IPolicy {
    let policy = policies.get(name);
    if (!policy) {
      try {
        policy = getFactory().createPolicy(name, rules);
      } catch (reason) {
        console.warn(
          `Trusted Types policy "${name}" was refused; using plain strings.`,
          reason
        );
        policy = createStringPolicy(name, rules);
      }
      policies.set(name, policy);
    }
    return policy;
  }

  /**
   * The browser's factory, or a fallback that is never installed globally.
   */
  function getFactory(): IFactory {
    const factory = typeof trustedTypes === 'undefined' ? null : trustedTypes;
    return isFactory(factory) ? factory : { createPolicy: createStringPolicy };
  }

  function isFactory(value: unknown): value is IFactory {
    return (
      typeof value === 'object' &&
      value !== null &&
      typeof Reflect.get(value, 'createPolicy') === 'function'
    );
  }

  /**
   * A policy whose methods return their rule's output as a plain string.
   */
  function createStringPolicy(name: string, rules: IPolicyRules): IPolicy {
    function create<T>(key: keyof IPolicyRules) {
      return (input: string, ...args: unknown[]): T => {
        const rule = rules[key];
        if (!rule) {
          throw new TypeError(`Policy "${name}" has no ${key} rule`);
        }
        return String(rule(input, ...args) ?? '') as unknown as T;
      };
    }
    return {
      name,
      createHTML: create<ITrustedHTML>('createHTML'),
      createScript: create<ITrustedScript>('createScript'),
      createScriptURL: create<ITrustedScriptURL>('createScriptURL')
    };
  }
}
