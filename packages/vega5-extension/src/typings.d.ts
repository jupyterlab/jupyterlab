/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

// vega-embed's types import this path, which fast-json-patch ships no types for.
declare module 'fast-json-patch/index.mjs' {
  export * from 'fast-json-patch';
}
