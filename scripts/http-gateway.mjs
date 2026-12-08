#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Bearer-token reverse proxy for the loopback-only panel.
 *
 * The core server deliberately refuses non-loopback peers. Instead of weakening
 * that guard, this gateway is the only process that listens on a remote
 * interface: it authenticates a bearer token, rewrites Host/Origin to the
 * loopback upstream, and forwards the request. TLS can terminate here
 * (`OMNI_GATEWAY_TLS_CERT` + `OMNI_GATEWAY_TLS_KEY`) or at an outer proxy.
 *
 * Single-tenant by design. It is not a multi-user authorization layer.
 */

import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https';
import { readFileSync, existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';

const upstream = new URL(process.env.OMNI_UPSTREAM || 'http://127.0.0.1:7788');
const port = Number(process.env.OMNI_GATEWAY_PORT || 7789);
const bind = process.env.OMNI_GATEWAY_BIND || '127.0.0.1';
const tokenFile = process.env.OMNI_GATEWAY_TOKEN_FILE;
const token = String(process.env.OMNI_GATEWAY_TOKEN || (tokenFile ? readFileSync(tokenFile, 'utf8') : '')).trim();
const certFile = process.env.OMNI_GATEWAY_TLS_CERT;
const keyFile = process.env.OMNI_GATEWAY_TLS_KEY;
const loopback = new Set(['127.0.0.1', '::1', 'localhost']);

if (!token) {
  console.error('refusing to start: OMNI_GATEWAY_TOKEN or OMNI_GATEWAY_TOKEN_FILE is required');
  process.exit(1);
}
if (!loopback.has(bind) && !process.env.OMNI_GATEWAY_INSECURE) {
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

function authorized(req) {
  const header = String(req.headers?.authorization ?? '');
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  const given = Buffer.from(match[1]);
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function proxy(req, res) {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, service: 'omni-http-gateway', upstream: upstream.origin }));
    return;
  }
  if (!authorized(req)) {
    res.writeHead(401, {
      'content-type': 'application/json; charset=utf-8',
      'www-authenticate': 'Bearer',
      'cache-control': 'no-store',
    });
    res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
    return;
  }

  const target = new URL(req.url ?? '/', upstream);
  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (['authorization', 'host', 'origin', 'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'].includes(key.toLowerCase())) continue;
    headers[key] = value;
  }
  headers.host = upstream.host;
  headers.origin = upstream.origin;
  headers['x-omni-csrf'] = '1';
  headers['x-forwarded-proto'] = certFile ? 'https' : 'http';
  headers['x-forwarded-host'] = String(req.headers.host ?? '');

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
  });
  request.on('error', error => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: `upstream unavailable: ${error.message}` }));
  });
  req.pipe(request);
}

const server = certFile
  ? createHttpsServer({ cert: readFileSync(certFile), key: readFileSync(keyFile) }, proxy)
  : createHttpServer(proxy);

server.listen(port, bind, () => {
  const scheme = certFile ? 'https' : 'http';
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  console.error(`[omni-gateway] ${scheme}://${bind}:${actualPort} -> ${upstream.origin} (single-tenant bearer auth)`);
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
