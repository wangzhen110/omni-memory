// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * One request-body reader for REST and MCP. The old split had REST at 64KB with
 * a drain and MCP at 4MB with `req.destroy()`, so the same oversized request got
 * a different status and connection outcome depending on the path.
 *
 * Oversized bodies are drained, not destroyed: the caller still gets a JSON
 * response, and the status is always 413. `readJsonBody` keeps the historical
 * lenient mode used by the REST handlers; strict callers get typed errors.
 */
export function httpBodyError(code, message, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

export function readBodyText(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    if (!req || typeof req.on !== 'function' || req.complete === true || req.readable === false) {
      reject(httpBodyError('body_unavailable', 'request body is not readable', 400));
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (code, message, status = 400) => {
      if (settled) return;
      settled = true;
      reject(httpBodyError(code, message, status));
    };
    req.on('data', chunk => {
      if (settled) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      chunks.push(buffer);
      size += buffer.length;
      if (size > limit) {
        fail('body_too_large', `request body exceeds ${limit} bytes`, 413);
        if (typeof req.resume === 'function') {
          try { req.resume(); } catch { /* best effort drain */ }
        }
      }
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', () => fail('body_unavailable', 'request body could not be read', 400));
  });
}

/** Read a small JSON request body; never trusts its size or shape. */
export async function readJsonBody(req, limit = 8192, options = {}) {
  const strict = options.strict === true;
  const allowMissing = options.allowMissing !== false;
  // JSON-RPC 2.0 batches are arrays. Only the MCP entry point opts in; REST
  // bodies stay object-only so an array can never be mistaken for a write.
  const allowArray = options.allowArray === true;
  const unreadable = !req || typeof req.on !== 'function' || req.complete === true || req.readable === false;
  if (unreadable) {
    if (strict && !allowMissing) throw httpBodyError('body_unavailable', 'request body is not readable', 400);
    return {};
  }
  let text;
  try {
    text = await readBodyText(req, limit);
  } catch (error) {
    if (!strict) return {};
    throw error;
  }
  if (!text.length) {
    if (strict) throw httpBodyError('body_empty', 'request body is empty', 400);
    return {};
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    if (strict) throw httpBodyError('body_invalid_json', 'request body must be valid JSON', 400);
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || (Array.isArray(parsed) && !allowArray)) {
    if (strict) {
      throw httpBodyError('body_invalid_object',
        allowArray ? 'request body must be a JSON object or batch array' : 'request body must be a JSON object', 400);
    }
    return {};
  }
  return parsed;
}
