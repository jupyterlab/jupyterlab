// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

var baseConfig = require('@jupyterlab/galata/lib/playwright-config');

var chromiumArgs = [
  // Ensures that subpixel font rendering in Chrome is the same on CI as locally
  '--disable-lcd-text',
  // The terminal renders with WebGL when available and with the DOM renderer
  // otherwise, each rasterizing text slightly differently. WebGL availability
  // varies between CI runners, so disable it to keep screenshots deterministic.
  '--disable-webgl'
];

// Set by the UI Tests workflow in a repository that sets the variable of the same name
var saveRunnerTime = process.env.CI_SAVE_RUNNER_TIME === 'true';

/**
 * Project options to start a JupyterLab server with a script of package.json,
 * unless TARGET_URL gives the server to test.
 */
function server(script, port) {
  if (process.env.TARGET_URL) {
    return {};
  }
  return {
    baseURL: `http://localhost:${port}`,
    webServer: {
      name: `jlpm ${script}`,
      // --skip-dev-build: a build at startup takes longer than the timeout
      // --ip: the server has no authentication, and the test config opens it to
      // the network when the user is jovyan (Docker images)
      command: `jlpm ${script} --skip-dev-build --port ${port} --ip=localhost`,
      url: `http://localhost:${port}/lab`,
      // Also needed on CI: projects that share a server each try to start it
      reuseExistingServer: true,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 },
      timeout: 120000
    }
  };
}

// Each server has its own port: Playwright can start all of them at once.
// Set the ports here and not in package.json: the snapshot update workflow
// runs the same scripts and waits for the port 8888
var defaultServer = server('start', 8888);
var documentationServer = server('start:doc', 8898);
var cspServer = server('start:csp', 8899);

module.exports = {
  ...baseConfig,
  reporter: process.env.CI
    ? [['blob'], ['json', { outputFile: 'test-results/report.json' }]]
    : [['list'], ['html', { open: 'on-failure' }]],
  use: {
    ...baseConfig.use,
    // Recording each test takes CPU time: record a failed test on its retry
    video: saveRunnerTime ? 'on-first-retry' : baseConfig.use.video
  },
  // The default is half of the CPU cores, which is one test at a time on 2 cores
  workers: saveRunnerTime ? '100%' : undefined,
  projects: [
    {
      name: 'documentation',
      // Try one retry as some tests are flaky
      retries: process.env.CI ? 2 : 0,
      testMatch: [
        'test/documentation/**/*.test.ts',
        'test/documentation/**/*.spec.ts'
      ],
      testIgnore: '**/.ipynb_checkpoints/**',
      timeout: 90000,
      webServer: documentationServer.webServer,
      use: {
        baseURL: documentationServer.baseURL,
        launchOptions: {
          // Force slow motion
          slowMo: 30,
          args: chromiumArgs
        }
      }
    },
    {
      name: 'galata',
      testMatch: 'test/galata/**',
      testIgnore: '**/.ipynb_checkpoints/**',
      webServer: defaultServer.webServer,
      use: {
        baseURL: defaultServer.baseURL,
        launchOptions: {
          args: chromiumArgs
        }
      }
    },
    {
      name: 'csp',
      testMatch: 'test/csp/**',
      testIgnore: '**/.ipynb_checkpoints/**',
      webServer: cspServer.webServer,
      use: {
        baseURL: cspServer.baseURL,
        launchOptions: {
          args: chromiumArgs
        }
      }
    },
    {
      name: 'memory-leak',
      testMatch: [
        'test/memory-leak/**/*.test.ts',
        'test/memory-leak/**/*.spec.ts'
      ],
      testIgnore: '**/.ipynb_checkpoints/**',
      retries: 0,
      timeout: 120000,
      webServer: defaultServer.webServer,
      use: {
        baseURL: defaultServer.baseURL,
        launchOptions: {
          args: chromiumArgs
        }
      }
    },
    {
      name: 'jupyterlab',
      testMatch: [
        'test/jupyterlab/**/*.test.ts',
        'test/jupyterlab/**/*.spec.ts'
      ],
      testIgnore: '**/.ipynb_checkpoints/**',
      webServer: defaultServer.webServer,
      use: {
        baseURL: defaultServer.baseURL,
        contextOptions: {
          permissions: ['clipboard-read', 'clipboard-write']
        },
        launchOptions: {
          args: chromiumArgs
        },
        // Record raw strings reaching Trusted Types sinks; the server sends the
        // report-only CSP with the same variable (jupyter_server_test_config.py)
        collectTrustedTypes: process.env.GALATA_TRUSTED_TYPES === '1'
      }
    },
    {
      name: 'jupyterlab-firefox',
      testMatch: [
        'test/jupyterlab/**/*.test.ts',
        'test/jupyterlab/**/*.spec.ts'
      ],
      testIgnore: '**/.ipynb_checkpoints/**',
      webServer: defaultServer.webServer,
      use: {
        baseURL: defaultServer.baseURL,
        contextOptions: {
          // https://github.com/microsoft/playwright/issues/13037
          permissions: []
        },
        browserName: 'firefox'
      },
      // We do not want to match exactly on Firefox
      ignoreSnapshots: true
    }
  ],
  // Switch to 'always' to keep raw assets for all tests
  preserveOutput: 'failures-only', // Breaks HTML report if use.video == 'on'
  // Try one retry as some tests are flaky
  retries: process.env.CI ? 1 : 0,
  // For equal spread across shards
  fullyParallel: true
};
