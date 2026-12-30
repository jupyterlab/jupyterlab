/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import path from 'path';

const esModules = [
  '@codemirror',
  '@marijn',
  '@microsoft',
  '@jupyter/react-components',
  '@jupyter/web-components',
  '@jupyter/ydoc',
  '@jupyterlab/',
  '@x0k/json-schema-merge',
  'color',
  'dom-serializer',
  'domelementtype',
  'domhandler',
  'domutils',
  'entities',
  'exenv-es6',
  'htmlparser2',
  'lib0',
  'marked',
  'nanoid',
  'vscode-ws-jsonrpc',
  'y-protocols',
  'y-websocket',
  'yjs'
];

/**
 * Options for the Jest configuration.
 */
interface IOptions {
  /**
   * More packages that Jest has to transform because they ship ES modules.
   * An entry also matches the packages whose names start with it.
   */
  esModules?: string[];
}

module.exports = function (baseDir: string, options: IOptions = {}) {
  const modules = [...esModules, ...(options.esModules ?? [])].join('|');
  return {
    coverageReporters: ['json', 'lcov', 'text', 'html'],
    coverageDirectory: path.join(baseDir, 'coverage'),
    moduleFileExtensions: [
      'ts',
      'tsx',
      'js',
      'jsx',
      'json',
      'node',
      'mjs',
      'cjs'
    ],
    moduleNameMapper: {
      // MathJax's ESM loader uses import.meta; use its CommonJS build in Jest.
      '^@mathjax/(.*)/mjs/(.*)$': '@mathjax/$1/cjs/$2',
      '\\.(css|less|sass|scss)$': 'identity-obj-proxy',
      '\\.(gif|ttf|eot)$': '@jupyterlab/testing/lib/jest-file-mock.js'
    },
    reporters: ['default', 'jest-junit', 'github-actions'],
    resolver: '@jupyterlab/testing/lib/jest-resolver.js',
    setupFiles: ['@jupyterlab/testing/lib/jest-shim.js'],
    testEnvironment: '@jupyterlab/testing/lib/jest-env.js',
    testPathIgnorePatterns: ['/lib/', '/node_modules/'],
    testRegex: '/test/.*.spec.ts[x]?$',
    testTimeout: 10000,
    transform: {
      '\\.svg$': '@jupyterlab/testing/lib/jest-raw-loader.js',
      // Extracted from https://github.com/kulshekhar/ts-jest/blob/v29.0.3/presets/index.js
      '^.+\\.tsx?$': ['ts-jest/legacy', { tsconfig: `./tsconfig.test.json` }],
      '^.+\\.jsx?$': 'babel-jest'
    },
    // Check the innermost package of a path, so that a listed package is
    // transformed also when it is installed inside an unlisted one.
    transformIgnorePatterns: [
      `/node_modules/(?!${modules})(?:@[^/]+/)?[^/]+(?!.*/node_modules/)`
    ]
  };
};
