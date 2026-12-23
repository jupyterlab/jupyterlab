// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

var baseConfig = require('./playwright.config');

// The benchmark runs against the server of the jupyterlab project
var { webServer } = baseConfig.projects.find(
  project => project.name === 'jupyterlab'
);

module.exports = {
  ...baseConfig,
  projects: [
    {
      name: 'benchmark',
      testMatch: 'test/benchmark/**',
      webServer
    }
  ],
  reporter: [
    [process.env.CI ? 'dot' : 'list'],
    [
      '@jupyterlab/galata/lib/benchmarkReporter',
      { outputFile: 'lab-benchmark.json' }
    ]
  ],
  use: {
    ...baseConfig.use,
    video: 'off',
    baseURL: process.env.TARGET_URL ?? 'http://127.0.0.1:8888'
  },
  preserveOutput: 'failures-only',
  workers: 1
};
