// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function startMockUpstream() {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        method: req.method,
        url: req.url,
        body,
        authorization: req.headers.authorization ?? null,
        host: req.headers.host,
        origin: req.headers.origin,
        csrf: req.headers['x-omni-csrf'],
      }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: server.address().port };
}

async function startGateway(upstreamPort, token) {
  const child = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'http-gateway.mjs')], {
    cwd: ROOT,
    env: {
      ...process.env,
      OMNI_UPSTREAM: `http://127.0.0.1:${upstreamPort}`,
      OMNI_GATEWAY_PORT: '0',
      OMNI_GATEWAY_BIND: '127.0.0.1',
      OMNI_GATEWAY_TOKEN: token,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`gateway did not start: ${stderr}`)), 10000);
    child.stderr.on('data', chunk => {
      stderr += chunk;
      const match = /127\.0\.0\.1:(\d+) ->/.exec(stderr);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.on('exit', code => {
      clearTimeout(timer);
      reject(new Error(`gateway exited ${code}: ${stderr}`));
    });
  });
  return { child, port };
}

test('gateway requires a bearer token and forwards a loopback-shaped request', async () => {
  const upstream = await startMockUpstream();
  const gateway = await startGateway(upstream.port, 'gateway-test-token');
  const base = `http://127.0.0.1:${gateway.port}`;
  try {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200, 'healthz is intentionally unauthenticated');

    const denied = await fetch(`${base}/hello`);
    assert.equal(denied.status, 401);

    const allowed = await fetch(`${base}/hello?x=1`, {
      method: 'POST',
      headers: { authorization: 'Bearer gateway-test-token', 'content-type': 'application/json' },
      body: '{"hello":true}',
    });
    assert.equal(allowed.status, 200);
    const echo = await allowed.json();
    assert.equal(echo.method, 'POST');
    assert.equal(echo.url, '/hello?x=1');
    assert.equal(echo.body, '{"hello":true}');
    assert.equal(echo.authorization, null, 'gateway must strip the bearer token before the upstream');
    assert.equal(echo.host, `127.0.0.1:${upstream.port}`);
    assert.equal(echo.origin, `http://127.0.0.1:${upstream.port}`);
    assert.equal(echo.csrf, '1');
  } finally {
    gateway.child.kill();
    upstream.server.close();
  }
});

test('gateway does not echo upstream connection details in a 502', async () => {
  // Port 1 is closed in the test environment; the request reaches the error
  // path without opening a listener or touching the real panel.
  const gateway = await startGateway(1, 'gateway-test-token');
  try {
    const response = await fetch(`http://127.0.0.1:${gateway.port}/hello`, {
      headers: { authorization: 'Bearer gateway-test-token' },
    });
    assert.equal(response.status, 502);
    const text = await response.text();
    assert.match(text, /upstream unavailable/);
    assert.doesNotMatch(text, /ECONNREFUSED|127\.0\.0\.1:1|connect /i, 'public body must not reveal upstream address or error code');
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'upstream unavailable' });
  } finally {
    gateway.child.kill();
  }
});
