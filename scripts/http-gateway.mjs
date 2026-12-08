#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Remote HTTP gateway.
 *
 * The core panel is loopback-only on purpose: it refuses non-loopback peers so
 * a stray bind cannot expose the memory database. This process is the only
 * listener that may face a remote interface.
 *
 * Two modes:
 *   - single-tenant: one shared bearer token (legacy/bootstrap), one upstream.
 *   - multi-tenant: OAuth/OIDC JWT or introspection; every authenticated tenant
 *     is pinned to its own loopback upstream and therefore its own SQLite file.
 *
 * The tenant id is never trusted from a request header. It is derived from a
 * verified token, and the upstream is selected from the verified tenant record.
 */

import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https';
import { readFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createAuthenticator, loadTenantConfig, tenantAuditRecord } from '../lib/http-auth.mjs';

const legacyUpstream = new URL(process.env.OMNI_UPSTREAM || 'http://127.0.0.1:7788');
const port = Number(process.env.OMNI_GATEWAY_PORT || 7789);
const bind = process.env.OMNI_GATEWAY_BIND || '127.0.0.1';
const tokenFile = process.env.OMNI_GATEWAY_TOKEN_FILE;
const staticToken = String(process.env.OMNI_GATEWAY_TOKEN || (tokenFile ? readFileSync(tokenFile, 'utf8') : '')).trim();
const tenantsFile = process.env.OMNI_GATEWAY_TENANTS_FILE;
const certFile = process.env.OMNI_GATEWAY_TLS_CERT;
const keyFile = process.env.OMNI_GATEWAY_TLS_KEY;
const auditFile = process.env.OMNI_GATEWAY_AUDIT_LOG;
const loopback = new Set(['127.0.0.1', '::1', 'localhost']);

let tenantConfig = null;
if (tenantsFile) {
  if (!existsSync(tenantsFile)) {
    console.error(`refusing to start: tenant config not found: ${tenantsFile}`);
    process.exit(1);
  }
  try {
    tenantConfig = loadTenantConfig(tenantsFile);
  } catch (error) {
    console.error(`refusing to start: invalid tenant config: ${error.message}`);
    process.exit(1);
  }
} else if (!staticToken) {
  console.error('refusing to start: set OMNI_GATEWAY_TENANTS_FILE for multi-tenant OAuth/OIDC, or OMNI_GATEWAY_TOKEN / OMNI_GATEWAY_TOKEN_FILE for single-tenant bootstrap');
  process.exit(1);
}

if (!tenantConfig && !loopback.has(bind) && !process.env.OMNI_GATEWAY_INSECURE) {
  // A remote bind without TLS is acceptable only behind an outer TLS proxy;
  // make that choice explicit instead of silently sending bearer tokens in clear.
  if (!certFile || !keyFile) {
    console.error('refusing remote bind without TLS: set OMNI_GATEWAY_TLS_CERT/KEY or OMNI_GATEWAY_INSECURE=1 behind an outer proxy');
    process.exit(1);
  }
}
if (Boolean(certFile) !== Boolean(keyFile)) {
  console.error('OMNI_GATEWAY_TLS_CERT and OMNI_GATEWAY_TLS_KEY must be set together');
  process.exit(1);
}
if ((certFile && !existsSync(certFile)) || (keyFile && !existsSync(keyFile))) {
  console.error('TLS certificate or key file is missing');
  process.exit(1);
}
if (auditFile) mkdirSync(path.dirname(path.resolve(auditFile)), { recursive: true });

const authenticator = createAuthenticator({ tenantConfig, staticToken });
const audit = entry => {
  if (!auditFile) return;
  try {
    appendFileSync(auditFile, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch (error) {
    console.error(`[omni-gateway] audit write failed: ${error.message}`);
  }
};

function authenticate(req) {
  return authenticator.authenticate(req);
}

function upstreamFor(auth) {
  return auth?.tenant?.upstream ?? legacyUpstream;
}

/**
 * Send a public error without leaking upstream addresses, file paths or stack
 * traces. Once a response has started streaming there is no safe way to append
 * JSON, so destroy the socket instead of corrupting the body.
 */
function sendError(res, status, message, detail = '', extraHeaders = {}) {
  if (detail) console.error(`[omni-gateway] ${message}: ${detail}`);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify({ ok: false, error: message }));
}

function stripHopByHop(headers) {
  const blocked = new Set([
    'authorization', 'host', 'origin', 'connection', 'keep-alive', 'proxy-authenticate',
    'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade',
    'x-omni-tenant', 'x-omni-tenant-id', 'x-omni-subject', 'x-omni-subject-hash',
  ]);
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (blocked.has(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out;
}

async function handle(req, res) {
  const startedAt = performance.now();
  if (req.url === '/healthz') {
    const body = {
      ok: true,
      service: 'omni-http-gateway',
      mode: authenticator.mode,
      tenants: authenticator.tenants.length,
    };
    if (authenticator.mode === 'single-tenant') body.upstream = legacyUpstream.origin;
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
    return;
  }

  let auth = null;
  try {
    auth = await authenticate(req);
  } catch (error) {
    // A JWKS/IdP outage is an authentication dependency failure, not a 401.
    // Returning 503 tells clients to retry instead of discarding a good token.
    audit(tenantAuditRecord(null, req, 503, startedAt));
    sendError(res, 503, 'authentication unavailable', error.message, { 'retry-after': '5' });
    return;
  }
  if (!auth) {
    audit(tenantAuditRecord(null, req, 401, startedAt));
    res.writeHead(401, {
      'content-type': 'application/json; charset=utf-8',
      'www-authenticate': 'Bearer realm="omni-memory"',
      'cache-control': 'no-store',
    });
    res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
    return;
  }

  const upstream = upstreamFor(auth);
  const target = new URL(req.url ?? '/', upstream);
  const headers = stripHopByHop(req.headers);
  headers.host = upstream.host;
  headers.origin = upstream.origin;
  headers['x-omni-csrf'] = '1';
  headers['x-omni-tenant'] = auth.tenant.id;
  headers['x-forwarded-proto'] = certFile ? 'https' : 'http';
  headers['x-forwarded-host'] = String(req.headers.host ?? '');
  if (auth.subject) {
    // Never forward a raw subject to the data plane; the gateway's audit log is
    // the only place that needs identity, and it stores a hash.
    headers['x-omni-subject-hash'] = tenantAuditRecord(auth, req, 0, startedAt).subjectHash;
  }

  const request = (target.protocol === 'https:' ? httpsRequest : httpRequest)({
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port || (target.protocol === 'https:' ? 443 : 80),
    path: `${target.pathname}${target.search}`,
    method: req.method,
    headers,
  }, upstreamResponse => {
    const responseHeaders = {};
    for (const [key, value] of Object.entries(upstreamResponse.headers)) {
      if (['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'].includes(key.toLowerCase())) continue;
      responseHeaders[key] = value;
    }
    res.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders);
    upstreamResponse.pipe(res);
    upstreamResponse.on('end', () => audit(tenantAuditRecord(auth, req, upstreamResponse.statusCode ?? 502, startedAt)));
    upstreamResponse.on('error', error => {
      audit(tenantAuditRecord(auth, req, 502, startedAt));
      sendError(res, 502, 'upstream unavailable', error.message);
    });
  });
  request.on('error', error => {
    audit(tenantAuditRecord(auth, req, 502, startedAt));
    sendError(res, 502, 'upstream unavailable', error.message);
  });
  req.pipe(request);
}

const server = certFile
  ? createHttpsServer({ cert: readFileSync(certFile), key: readFileSync(keyFile) }, (req, res) => {
    handle(req, res).catch(error => {
      sendError(res, 500, 'internal gateway error', error.message);
    });
  })
  : createHttpServer((req, res) => {
    handle(req, res).catch(error => {
      sendError(res, 500, 'internal gateway error', error.message);
    });
  });

server.listen(port, bind, () => {
  const scheme = certFile ? 'https' : 'http';
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  console.error(`[omni-gateway] ${scheme}://${bind}:${actualPort} -> ${authenticator.mode} (${authenticator.tenants.length || 1} tenant${(authenticator.tenants.length || 1) === 1 ? '' : 's'})`);
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
