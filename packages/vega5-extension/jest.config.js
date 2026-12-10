/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

const func = require('@jupyterlab/testutils/lib/jest-config');
const config = func(__dirname, {
  esModules: [
    'd3-',
    'delaunator',
    'json-stringify-pretty-compact',
    'robust-predicates',
    'vega'
  ]
});
config['setupFiles'].push('jest-canvas-mock');
// d3-array, which Vega uses, exports an `.mjs` file.
config.transform['^.+\\.mjs$'] = 'babel-jest';
module.exports = config;
