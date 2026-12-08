// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Multi-tenant authentication for the remote HTTP gateway.
 *
 * A gateway tenant is an authorization boundary, not a label: every tenant
 * must point at its own loopback upstream (which owns its own SQLite file).
 * The gateway therefore never forwards a tenant id as the only isolation
 * mechanism. It authenticates the caller first, then chooses the upstream from
 * the authenticated tenant record.
 *
 * Supported credential types, in order:
 *   1. JWT access token validated against a tenant JWKS (RS/ES/PS family).
 *   2. Opaque access token validated by OAuth 2.0 token introspection.
 *   3. Optional per-tenant static token for bootstrap/testing.
 *
 * The module is deliberately dependency-free: `node:crypto` verifies signatures
 * and `fetch` retrieves JWKS/introspection responses.
 */

import { createPublicKey, createHash, timingSafeEqual, verify as cryptoVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const MAX_TOKEN_LENGTH = 8192;
const CLOCK_SKEW_SEC = 60;
const JWKS_TTL_MS = 5 * 60 * 1000;
const INTROSPECTION_TTL_MS = 15 * 1000;

function fail(message) {
  throw new Error(message);
}

function isLoopbackHost(hostname) {
  return LOOPBACK_HOSTS.has(String(hostname).toLowerCase());
}

function assertLoopbackUpstream(value, tenantId) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    fail(`tenant ${tenantId}: upstream must be an absolute URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    fail(`tenant ${tenantId}: upstream must use http or https`);
  }
  if (!isLoopbackHost(url.hostname)) {
    fail(`tenant ${tenantId}: upstream must be loopback; remote upstreams belong behind another gateway`);
  }
  return url;
}

function assertHttpUrl(value, label) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    fail(`${label} must be an absolute URL`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) {
    fail(`${label} must use https (http is allowed only for loopback test endpoints)`);
  }
  return url;
}

function normalizeScopes(value) {
  if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean);
  return String(value ?? '').split(/\s+/).map(item => item.trim()).filter(Boolean);
}

function timingSafeStringEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}

function base64UrlDecode(value) {
  return Buffer.from(String(value).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function decodeJsonSegment(value, label) {
  let parsed;
  try {
    parsed = JSON.parse(base64UrlDecode(value).toString('utf8'));
  } catch {
    fail(`${label} is not valid base64url JSON`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(`${label} must be a JSON object`);
  return parsed;
}

function audienceMatches(audience, expected) {
  if (Array.isArray(audience)) return audience.map(String).includes(String(expected));
  return String(audience ?? '') === String(expected);
}

function signatureAlgorithm(header) {
  const alg = String(header?.alg ?? '');
  if (['RS256', 'RS384', 'RS512'].includes(alg)) return { alg, hash: alg.slice(2) };
  if (['ES256', 'ES384', 'ES512'].includes(alg)) return { alg, hash: alg.slice(2), dsaEncoding: 'ieee-p1363' };
  if (['PS256', 'PS384', 'PS512'].includes(alg)) return { alg, hash: alg.slice(2), padding: 'pss' };
  return null;
}

/**
 * Load and validate `OMNI_GATEWAY_TENANTS_FILE`.
 * The returned object is immutable enough for the proxy: it contains only data,
 * no request state.
 */
export function loadTenantConfig(file) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const tenantsInput = Array.isArray(raw) ? raw : raw?.tenants;
  if (!Array.isArray(tenantsInput) || tenantsInput.length === 0) fail('tenant config must contain a non-empty tenants array');

  const defaults = {
    issuer: raw?.issuer ? String(raw.issuer) : null,
    jwksUri: raw?.jwksUri ? assertHttpUrl(raw.jwksUri, 'jwksUri').toString() : null,
    introspection: raw?.introspection ?? null,
    tenantClaim: String(raw?.tenantClaim ?? 'tenant_id'),
    requiredScope: raw?.requiredScope ?? null,
  };
  if (defaults.introspection) {
    if (!defaults.introspection.endpoint) fail('introspection.endpoint is required');
    assertHttpUrl(defaults.introspection.endpoint, 'introspection.endpoint');
    if (!defaults.introspection.clientId || !defaults.introspection.clientSecret) {
      fail('introspection.clientId and introspection.clientSecret are required');
    }
  }

  const tenants = [];
  const byId = new Map();
  const upstreamOrigins = new Map();
  for (const input of tenantsInput) {
    const id = String(input?.id ?? '').trim();
    if (!id || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) fail(`invalid tenant id: ${JSON.stringify(input?.id)}`);
    if (byId.has(id)) fail(`duplicate tenant id: ${id}`);
    const upstream = assertLoopbackUpstream(input?.upstream, id);
    const origin = upstream.origin;
    if (upstreamOrigins.has(origin)) {
      fail(`tenants ${upstreamOrigins.get(origin)} and ${id} share upstream ${origin}; each tenant needs its own database/upstream`);
    }
    upstreamOrigins.set(origin, id);

    const audience = String(input?.audience ?? '').trim();
    const issuer = input?.issuer ? String(input.issuer) : defaults.issuer;
    if (issuer) assertHttpUrl(issuer, `tenant ${id} issuer`);
    const jwksUri = input?.jwksUri ? assertHttpUrl(input.jwksUri, `tenant ${id} jwksUri`).toString() : defaults.jwksUri;
    const requiredScope = input?.requiredScope ?? defaults.requiredScope;
    const staticToken = input?.staticToken ? String(input.staticToken) : '';
    const introspection = input?.introspection ?? defaults.introspection;
    const tokenSource = [issuer && jwksUri, staticToken, introspection].filter(Boolean).length;
    if (tokenSource === 0) fail(`tenant ${id}: configure issuer+jwksUri, introspection, or staticToken`);
    if (issuer && !jwksUri) fail(`tenant ${id}: issuer requires jwksUri`);
    if (jwksUri && !issuer) fail(`tenant ${id}: jwksUri requires issuer`);

    const tenant = {
      id,
      upstream,
      issuer,
      audience,
      jwksUri,
      requiredScope,
      scopes: normalizeScopes(requiredScope),
      staticToken,
      introspection: input?.introspection ?? defaults.introspection,
      tenantClaim: String(input?.tenantClaim ?? defaults.tenantClaim),
    };
    tenants.push(tenant);
    byId.set(id, tenant);
  }

  // Introspection is configured globally or per tenant. When global, tenant
  // discovery uses the response audience/tenant claim. When per tenant, the
  // gateway probes each endpoint until one returns active=true.
  const introspectionTenants = tenants.filter(tenant => tenant.introspection);
  return {
    mode: 'multi-tenant',
    tenants,
    byId,
    introspectionTenants,
    tenantClaim: defaults.tenantClaim,
    staticTokenCount: tenants.filter(tenant => tenant.staticToken).length,
    jwtTenantCount: tenants.filter(tenant => tenant.issuer && tenant.jwksUri).length,
  };
}

/** Small cache with a hard TTL; no unbounded growth by URL. */
class TimedCache {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
    this.entries = new Map();
  }

  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (Date.now() - entry.at > this.ttlMs) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value) {
    if (this.entries.size >= 64) this.entries.delete(this.entries.keys().next().value);
    this.entries.set(key, { at: Date.now(), value });
  }
}

const jwksCache = new TimedCache(JWKS_TTL_MS);
const introspectionCache = new TimedCache(INTROSPECTION_TTL_MS);

async function fetchJwks(uri, { force = false } = {}) {
  if (!force) {
    const cached = jwksCache.get(uri);
    if (cached) return cached;
  }
  const response = await fetch(uri, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`JWKS ${response.status} from ${uri}`);
  const payload = await response.json();
  if (!Array.isArray(payload?.keys)) throw new Error(`JWKS at ${uri} has no keys array`);
  jwksCache.set(uri, payload.keys);
  return payload.keys;
}

function findJwk(keys, header) {
  const kid = header?.kid == null ? null : String(header.kid);
  const alg = String(header?.alg ?? '');
  const candidates = keys.filter(key => key && typeof key === 'object' && (!key.use || key.use === 'sig'));
  if (kid != null) {
    const exact = candidates.find(key => String(key.kid ?? '') === kid);
    if (exact) return exact;
    return null;
  }
  return candidates.find(key => !key.alg || String(key.alg) === alg) ?? candidates[0] ?? null;
}

async function verifyJwt(tenant, token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const header = decodeJsonSegment(parts[0], 'JWT header');
  const payload = decodeJsonSegment(parts[1], 'JWT payload');
  const algorithm = signatureAlgorithm(header);
  if (!algorithm) throw new Error(`unsupported JWT alg: ${header.alg}`);
  if (header.crit != null) throw new Error('JWT crit header is not supported');

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp != null && Number(payload.exp) + CLOCK_SKEW_SEC < now) return null;
  if (payload.nbf != null && Number(payload.nbf) - CLOCK_SKEW_SEC > now) return null;
  if (payload.iat != null && Number(payload.iat) - CLOCK_SKEW_SEC > now) return null;
  if (tenant.issuer && String(payload.iss ?? '') !== String(tenant.issuer)) return null;
  if (tenant.audience && !audienceMatches(payload.aud, tenant.audience)) return null;
  const tenantClaim = payload[tenant.tenantClaim];
  if (tenantClaim != null && String(tenantClaim) !== tenant.id) return null;

  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii');
  const signature = base64UrlDecode(parts[2]);
  let keys;
  try {
    keys = await fetchJwks(tenant.jwksUri);
  } catch (error) {
    throw new Error(`JWKS unavailable for tenant ${tenant.id}: ${error.message}`);
  }
  let jwk = findJwk(keys, header);
  if (!jwk) {
    // A rotated key can appear after our TTL; one forced refresh is cheap and
    // bounded, and a missing kid must not turn into an unauthenticated request.
    keys = await fetchJwks(tenant.jwksUri, { force: true });
    jwk = findJwk(keys, header);
  }
  if (!jwk) return null;
  let publicKey;
  try {
    publicKey = createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    return null;
  }
  const hash = `sha${algorithm.hash}`;
  const verifyOptions = algorithm.padding
    ? { key: publicKey, padding: 6, saltLength: Number(algorithm.hash) / 8 }
    : algorithm.dsaEncoding
      ? { key: publicKey, dsaEncoding: algorithm.dsaEncoding }
      : publicKey;
  const ok = cryptoVerify(hash, signingInput, verifyOptions, signature);
  if (!ok) return null;
  return {
    tenant,
    subject: String(payload.sub ?? ''),
    scopes: [...new Set([...normalizeScopes(payload.scope), ...normalizeScopes(payload.scp)])],
    expiresAt: payload.exp == null ? null : Number(payload.exp),
    credential: 'jwt',
  };
}

function basicAuth(clientId, clientSecret) {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64')}`;
}

async function introspect(tenant, token) {
  const config = tenant.introspection;
  const body = new URLSearchParams({ token, token_type_hint: 'access_token' });
  const response = await fetch(config.endpoint, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
      authorization: basicAuth(config.clientId, config.clientSecret),
    },
    body,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  const payload = await response.json();
  if (payload?.active !== true) return null;
  if (payload.exp != null && Number(payload.exp) + CLOCK_SKEW_SEC < Math.floor(Date.now() / 1000)) return null;
  if (tenant.issuer && payload.iss && String(payload.iss) !== String(tenant.issuer)) return null;
  if (tenant.audience && payload.aud != null && !audienceMatches(payload.aud, tenant.audience)) return null;
  const claim = payload[tenant.tenantClaim];
  if (claim != null && String(claim) !== tenant.id) return null;
  return {
    tenant,
    subject: String(payload.sub ?? ''),
    scopes: normalizeScopes(payload.scope),
    expiresAt: payload.exp == null ? null : Number(payload.exp),
    credential: 'introspection',
  };
}

function scopeAllowed(tenant, scopes) {
  if (!tenant.requiredScope) return true;
  const granted = new Set(scopes);
  return tenant.scopes.every(scope => granted.has(scope));
}

/**
 * @param {{tenantConfig: ReturnType<typeof loadTenantConfig>, staticToken?: string, audit?: Function}} options
 */
export function createAuthenticator({ tenantConfig, staticToken = '', audit = null } = {}) {
  const singleTenant = !tenantConfig;
  if (singleTenant && !staticToken) fail('single-tenant gateway requires a static token');
  if (singleTenant) {
    return {
      mode: 'single-tenant',
      tenants: [],
      async authenticate(req) {
        const header = String(req.headers?.authorization ?? '');
        const match = /^Bearer\s+(.+)$/i.exec(header);
        if (!match || !timingSafeStringEqual(match[1], staticToken)) return null;
        return { tenant: { id: 'default', upstream: null }, subject: '', scopes: [], credential: 'static' };
      },
    };
  }

  return {
    mode: 'multi-tenant',
    tenants: tenantConfig.tenants,
    async authenticate(req) {
      const header = String(req.headers?.authorization ?? '');
      const match = /^Bearer\s+(.+)$/i.exec(header);
      if (!match) return null;
      const token = match[1].trim();
      if (!token || token.length > MAX_TOKEN_LENGTH) return null;

      // Static tokens are an explicit bootstrap path, not a fallback that can
      // silently authenticate a malformed JWT.
      for (const tenant of tenantConfig.tenants) {
        if (tenant.staticToken && timingSafeStringEqual(token, tenant.staticToken)) {
          return { tenant, subject: '', scopes: [], credential: 'static' };
        }
      }

      if (token.split('.').length === 3) {
        for (const tenant of tenantConfig.tenants) {
          if (!tenant.issuer || !tenant.jwksUri) continue;
          const result = await verifyJwt(tenant, token);
          if (result && scopeAllowed(result.tenant, result.scopes)) {
            audit?.(result);
            return result;
          }
        }
        // A syntactically valid JWT that fails every tenant is a hard 401. Do
        // not fall through to introspection: some providers return opaque
        // tokens that happen to contain dots, but trying both widens the attack
        // surface and hides configuration mistakes.
        return null;
      }

      // Opaque token: try the configured introspection endpoints. A global
      // endpoint is shared; per-tenant endpoints are probed in order.
      const seen = new Set();
      for (const tenant of tenantConfig.introspectionTenants) {
        const endpoint = tenant.introspection.endpoint;
        if (seen.has(`${tenant.id}|${endpoint}`)) continue;
        seen.add(`${tenant.id}|${endpoint}`);
        const cacheKey = `${tenant.id}|${createHash('sha256').update(token).digest('hex')}`;
        const cached = introspectionCache.get(cacheKey);
        if (cached) {
          audit?.(cached);
          return cached;
        }
        let result = null;
        try {
          result = await introspect(tenant, token);
        } catch {
          result = null;
        }
        if (result && scopeAllowed(result.tenant, result.scopes)) {
          introspectionCache.set(cacheKey, result);
          audit?.(result);
          return result;
        }
      }
      return null;
    },
  };
}

export function tenantAuditRecord(result, req, status, startedAt) {
  return {
    at: new Date().toISOString(),
    tenant: result?.tenant?.id ?? null,
    subjectHash: result?.subject ? createHash('sha256').update(result.subject).digest('hex').slice(0, 16) : null,
    credential: result?.credential ?? null,
    method: String(req.method ?? 'GET'),
    path: String(req.url ?? '/').split('?')[0].slice(0, 300),
    status: Number(status ?? 0),
    durationMs: Number((performance.now() - startedAt).toFixed(1)),
  };
}
