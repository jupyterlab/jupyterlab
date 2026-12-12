/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

// From: https://github.com/jsdom/jsdom/issues/1724#issuecomment-1446858041

import JSDOMEnvironment from 'jest-environment-jsdom';

// https://github.com/facebook/jest/blob/v29.4.3/website/versioned_docs/version-29.4/Configuration.md#testenvironment-string
export default class FixJSDOMEnvironment extends JSDOMEnvironment {
  constructor(...args: ConstructorParameters<typeof JSDOMEnvironment>) {
    super(...args);

    // FIXME https://github.com/jsdom/jsdom/issues/1724
    this.global.fetch = fetch;
    this.global.Headers = Headers;
    this.global.Request = Request;
    this.global.Response = Response;
    // While jsdom has it's own File, it clashes with instance checks in fetch, so we use one from Node.js
    this.global.File = File;
    // FIXME https://github.com/jsdom/jsdom/issues/3363
    // Node's clone creates its objects in Node's realm, and libraries such as
    // Yjs reject plain objects and arrays whose constructor is not jsdom's.
    const realm = {
      Array: this.global.Array as ArrayConstructor,
      Object: this.global.Object as ObjectConstructor
    };
    this.global.structuredClone = <T>(
      value: T,
      options?: StructuredSerializeOptions
    ): T =>
      Private.toRealm(structuredClone(value, options), realm, new Map()) as T;
  }
}

/**
 * A namespace for private data.
 */
namespace Private {
  /**
   * Copy the plain objects and arrays of a value with the constructors of a realm.
   */
  export function toRealm(
    value: unknown,
    realm: { Array: ArrayConstructor; Object: ObjectConstructor },
    copies: Map<object, unknown>
  ): unknown {
    if (typeof value !== 'object' || value === null) {
      return value;
    }
    if (copies.has(value)) {
      return copies.get(value);
    }
    if (Array.isArray(value)) {
      const copy: unknown[] = new realm.Array(value.length);
      copies.set(value, copy);
      value.forEach((item, index) => {
        copy[index] = toRealm(item, realm, copies);
      });
      return copy;
    }
    if (Object.getPrototypeOf(value) === Object.prototype) {
      const copy = realm.Object.fromEntries<unknown>([]);
      copies.set(value, copy);
      for (const [key, item] of Object.entries(value)) {
        copy[key] = toRealm(item, realm, copies);
      }
      return copy;
    }
    return value;
  }
}
