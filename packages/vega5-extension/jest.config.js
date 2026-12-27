/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

const func = require('@jupyterlab/testutils/lib/jest-config');
const config = func(__dirname, { esModules: ['d3-dsv'] });
config['setupFiles'].push('jest-canvas-mock');
module.exports = config;
