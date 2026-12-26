/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

const func = require('@jupyterlab/testutils/lib/jest-config');
// Mermaid 13 is ESM only, and the tests of the diagram configuration need the
// real module: transform it rather than mocking it.
module.exports = func(__dirname, { esModules: ['mermaid', '@mermaid-js'] });
