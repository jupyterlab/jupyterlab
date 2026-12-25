/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { it } = require('node:test');

it('distinguishes an unpublished package or version from a registry error', async t => {
  let status = 404;
  const server = createServer((request, response) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ versions: { '1.0.0': {} } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });

  const registrySetting = 'npm_config_registry';
  const previousRegistry = process.env[registrySetting];
  process.env[registrySetting] = `http://127.0.0.1:${server.address().port}/`;
  t.after(() => {
    if (previousRegistry === undefined) {
      delete process.env[registrySetting];
    } else {
      process.env[registrySetting] = previousRegistry;
    }
  });

  const { isVersionListed } = require('../lib/update-dist-tag');
  await assert.doesNotReject(async () => {
    assert.equal(await isVersionListed('example', '1.0.0'), false);
  });
  status = 200;
  assert.equal(await isVersionListed('example', '1.0.0'), true);
  assert.equal(await isVersionListed('example', '2.0.0'), false);
  status = 401;
  await assert.rejects(
    isVersionListed('example', '1.0.0'),
    error => error.response?.statusCode === 401
  );
});
