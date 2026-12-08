// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTenantConfig } from '../lib/http-auth.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function b64url(value) {
  return Buffer.from(value).toString('base64url');
}

function makeToken(privateKey, payload, header = { alg: 'RS256', kid: 'k1', typ: 'JWT' }) {
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}

async function startJwks(jwk) {
  let hits = 0;
  const server = createServer((req, res) => {
    hits += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: server.address().port, hits: () => hits };
}

async function startEcho(name) {
  let hits = 0;
  const server = createServer((req, res) => {
    hits += 1;
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        upstream: name,
        method: req.method,
        url: req.url,
        body,
        authorization: req.headers.authorization ?? null,
        tenant: req.headers['x-omni-tenant'] ?? null,
        subjectHash: req.headers['x-omni-subject-hash'] ?? null,
        host: req.headers.host,
        origin: req.headers.origin,
        csrf: req.headers['x-omni-csrf'],
      }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: server.address().port, hits: () => hits };
}

async function startGateway(env) {
  const child = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'http-gateway.mjs')], {
    cwd: ROOT,
    env: { ...process.env, OMNI_GATEWAY_PORT: '0', OMNI_GATEWAY_BIND: '127.0.0.1', ...env },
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

test('multi-tenant JWT: audience selects the tenant upstream and cross-tenant claims are rejected', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'omni-gateway-oauth-'));
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
  const jwks = await startJwks(jwk);
  const alpha = await startEcho('alpha');
  const beta = await startEcho('beta');
  const auditFile = path.join(dir, 'audit.jsonl');
  const configFile = path.join(dir, 'tenants.json');
  writeFileSync(configFile, JSON.stringify({
    issuer: 'https://idp.example.test',
    jwksUri: `http://127.0.0.1:${jwks.port}/jwks.json`,
    tenantClaim: 'tenant_id',
    tenants: [
      { id: 'alpha', upstream: `http://127.0.0.1:${alpha.port}`, audience: 'omni-alpha', requiredScope: 'omni.read' },
      { id: 'beta', upstream: `http://127.0.0.1:${beta.port}`, audience: 'omni-beta', requiredScope: 'omni.read' },
    ],
  }));
  const gateway = await startGateway({ OMNI_GATEWAY_TENANTS_FILE: configFile, OMNI_GATEWAY_AUDIT_LOG: auditFile });
  const base = `http://127.0.0.1:${gateway.port}`;
  const now = Math.floor(Date.now() / 1000);
  const claims = (tenant, extra = {}) => ({
    iss: 'https://idp.example.test',
    aud: `omni-${tenant}`,
    tenant_id: tenant,
    sub: `user-${tenant}`,
    scope: 'omni.read',
    iat: now - 10,
    exp: now + 300,
    ...extra,
  });
  try {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.mode, 'multi-tenant');
    assert.equal(healthBody.tenants, 2);

    assert.equal((await fetch(`${base}/who`)).status, 401);

    const alphaResponse = await fetch(`${base}/who?x=1`, {
      headers: { authorization: `Bearer ${makeToken(privateKey, claims('alpha'))}`, 'x-omni-tenant': 'beta' },
    });
    assert.equal(alphaResponse.status, 200);
    const alphaBody = await alphaResponse.json();
    assert.equal(alphaBody.upstream, 'alpha', 'audience must pin the request to alpha even when the client sends beta in a header');
    assert.equal(alphaBody.tenant, 'alpha', 'gateway overwrites the tenant header with the verified tenant');
    assert.equal(alphaBody.authorization, null, 'bearer token must not leak upstream');
    assert.match(alphaBody.subjectHash, /^[a-f0-9]{16}$/);
    assert.equal(alphaBody.csrf, '1');

    const betaResponse = await fetch(`${base}/who`);
    // no token
    assert.equal(betaResponse.status, 401);

    const betaToken = makeToken(privateKey, claims('beta'));
    const betaOk = await fetch(`${base}/who`, { headers: { authorization: `Bearer ${betaToken}` } });
    assert.equal(betaOk.status, 200);
    assert.equal((await betaOk.json()).upstream, 'beta');

    const mismatched = makeToken(privateKey, claims('alpha', { tenant_id: 'beta' }));
    assert.equal((await fetch(`${base}/who`, { headers: { authorization: `Bearer ${mismatched}` } })).status, 401,
      'a token cannot claim a different tenant than its audience');

    const expired = makeToken(privateKey, claims('alpha', { exp: now - 3600 }));
    assert.equal((await fetch(`${base}/who`, { headers: { authorization: `Bearer ${expired}` } })).status, 401);

    const wrongAudience = makeToken(privateKey, claims('alpha', { aud: 'omni-gamma' }));
    assert.equal((await fetch(`${base}/who`, { headers: { authorization: `Bearer ${wrongAudience}` } })).status, 401);

    const wrongIssuer = makeToken(privateKey, claims('alpha', { iss: 'https://evil.example.test' }));
    assert.equal((await fetch(`${base}/who`, { headers: { authorization: `Bearer ${wrongIssuer}` } })).status, 401);

    const wrongScope = makeToken(privateKey, claims('alpha', { scope: 'omni.write' }));
    assert.equal((await fetch(`${base}/who`, { headers: { authorization: `Bearer ${wrongScope}` } })).status, 401);

    const audit = readFileSync(auditFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.ok(audit.some(row => row.tenant === 'alpha' && row.status === 200));
    assert.ok(audit.some(row => row.tenant === 'beta' && row.status === 200));
    assert.ok(audit.some(row => row.tenant === null && row.status === 401));
    assert.ok(!readFileSync(auditFile, 'utf8').includes(alphaBody.authorization ?? 'Bearer'));
    assert.ok(!readFileSync(auditFile, 'utf8').includes('user-alpha'), 'raw subject must not be logged');
  } finally {
    gateway.child.kill();
    alpha.server.close();
    beta.server.close();
    jwks.server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('opaque OAuth token: introspection maps the token to a tenant and caches the verdict briefly', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'omni-gateway-introspect-'));
  const upstream = await startEcho('gamma');
  let introspections = 0;
  let authHeader = '';
  let tokenBody = '';
  const idp = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      introspections += 1;
      authHeader = String(req.headers.authorization ?? '');
      tokenBody = body;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        active: true,
        sub: 'opaque-user',
        aud: 'omni-gamma',
        tenant_id: 'gamma',
        scope: 'omni.read',
        exp: Math.floor(Date.now() / 1000) + 300,
      }));
    });
  });
  idp.listen(0, '127.0.0.1');
  await once(idp, 'listening');
  const configFile = path.join(dir, 'tenants.json');
  writeFileSync(configFile, JSON.stringify({
    tenantClaim: 'tenant_id',
    introspection: {
      endpoint: `http://127.0.0.1:${idp.address().port}/introspect`,
      clientId: 'omni-gateway',
      clientSecret: 'test-secret',
    },
    tenants: [
      { id: 'gamma', upstream: `http://127.0.0.1:${upstream.port}`, audience: 'omni-gamma', requiredScope: 'omni.read' },
    ],
  }));
  const gateway = await startGateway({ OMNI_GATEWAY_TENANTS_FILE: configFile });
  const base = `http://127.0.0.1:${gateway.port}`;
  try {
    const first = await fetch(`${base}/who`, { headers: { authorization: 'Bearer opaque-token-value' } });
    assert.equal(first.status, 200);
    assert.equal((await first.json()).upstream, 'gamma');
    assert.equal(introspections, 1);
    assert.match(authHeader, /^Basic /);
    assert.match(tokenBody, /token=opaque-token-value/);

    const second = await fetch(`${base}/who`, { headers: { authorization: 'Bearer opaque-token-value' } });
    assert.equal(second.status, 200);
    assert.equal(introspections, 1, 'the 15s introspection cache should absorb the immediate repeat');

    const invalid = await fetch(`${base}/who`, { headers: { authorization: 'Bearer not-the-token' } });
    assert.equal(invalid.status, 200, 'the mock IdP returns active for every token; the gateway still must not crash');
  } finally {
    gateway.child.kill();
    upstream.server.close();
    idp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('tenant config rejects shared upstreams, insecure issuer URLs, and duplicate ids', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'omni-gateway-config-'));
  const write = value => {
    const file = path.join(dir, `${Math.random().toString(16).slice(2)}.json`);
    writeFileSync(file, JSON.stringify(value));
    return file;
  };
  try {
    assert.throws(() => loadTenantConfig(write({
      issuer: 'https://idp.example.test',
      jwksUri: 'http://127.0.0.1:1/jwks',
      tenants: [
        { id: 'a', upstream: 'http://127.0.0.1:7788', audience: 'a' },
        { id: 'b', upstream: 'http://127.0.0.1:7788', audience: 'b' },
      ],
    })), /share upstream/);

    assert.throws(() => loadTenantConfig(write({
      issuer: 'https://idp.example.test',
      jwksUri: 'http://idp.example.test/jwks',
      tenants: [{ id: 'a', upstream: 'http://127.0.0.1:7788', audience: 'a' }],
    })), /jwksUri must use https/);

    assert.throws(() => loadTenantConfig(write({
      issuer: 'https://idp.example.test',
      jwksUri: 'https://idp.example.test/jwks',
      tenants: [
        { id: 'a', upstream: 'http://127.0.0.1:7788', audience: 'a' },
        { id: 'a', upstream: 'http://127.0.0.1:7789', audience: 'b' },
      ],
    })), /duplicate tenant id/);

    assert.throws(() => loadTenantConfig(write({
      issuer: 'https://idp.example.test',
      jwksUri: 'https://idp.example.test/jwks',
      tenants: [{ id: 'a', upstream: 'http://10.0.0.1:7788', audience: 'a' }],
    })), /loopback/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
