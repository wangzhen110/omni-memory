// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Entity quality is a read-time concern, not a deletion policy.
 *
 * The graph used to treat every row in `entities` as an object. That made
 * version strings, release ids, URLs and whole sentences into graph nodes, and
 * a query could seed on `4.9.30` as if it were a thing. Classification keeps
 * those rows for audit/backfill but removes them from graph traversal.
 */

const URL_RE = /^(?:https?|ftp):\/\/\S+$/i;
const WINDOWS_PATH_RE = /^(?:[a-z]:[\\/]|\\\\)/i;
const POSIX_PATH_RE = /^(?:\.{0,2}\/|~\/)[^\s]+$/;
const DOC_PATH_RE = /^(?:[a-z0-9_.-]+\/)+[a-z0-9_.-]+\.(?:md|markdown|json|jsonl|js|mjs|cjs|ts|tsx|html|css|yml|yaml|toml|sh|ps1|txt)$/i;
const VERSION_RE = /^v?\d+(?:\.\d+){1,3}(?:[-+][0-9a-z.-]+)?$/i;
const VERSION_PREFIX_RE = /^\d+(?:\.\d+){1,3}\s*[（(]/;
const VERSION_TOKEN_RE = /\b\d+\.\d+\.\d+\b/;
const RELEASE_ID_RE = /^\d{6,}$/;
const COMMIT_FULL_RE = /^[0-9a-f]{40}$/i;
const COMMIT_ABBREV_RE = /^[0-9a-f]{7,39}$/i;
// A 7–11 character all-letter hexadecimal token is much more likely to be a
// short git hash than a natural word. Keep a tiny exclusion list for the few
// English words that would otherwise be swallowed; longer abbreviations still
// need a digit or mixed case, where the signal is much stronger.
const COMMIT_SHORT_HEX_RE = /^[0-9a-f]{7,11}$/i;
const COMMIT_WORD_EXCLUSIONS = new Set(['defaced', 'effaced', 'acceded', 'cabbaged']);
// `deadbeef` is the conventional placeholder hash used in docs and tests.
const COMMIT_PLACEHOLDERS = new Set(['deadbeef']);

/**
 * Git hashes are hexadecimal, but hex-shaped English words are not hashes.
 * Full 40-character ids stay broad; 7–11 character all-hex tokens are accepted
 * unless they are in the small word exclusion list; longer abbreviations need
 * a digit or mixed case. This keeps `defaced`/`effaced` in the object graph
 * while catching `cafebabe`, `feedface`, `deadbee` and `DEADBEEF`.
 */
function isCommitHash(text) {
  if (COMMIT_FULL_RE.test(text)) return true;
  if (!COMMIT_ABBREV_RE.test(text)) return false;
  if (/\d/.test(text)) return true;
  if (/[a-f]/.test(text) && /[A-F]/.test(text)) return true;
  const lower = text.toLowerCase();
  if (COMMIT_PLACEHOLDERS.has(lower)) return true;
  return COMMIT_SHORT_HEX_RE.test(text) && !COMMIT_WORD_EXCLUSIONS.has(lower);
}
const RELEASE_TEXT_RE = /\b(?:release|tag)\s+v?\d|\btag\s+v\d|最终提交|实现提交|\btests?\b\s*\d/i;
const MEASUREMENT_RE = /(?:\d+(?:\.\d+)?\s*(?:ms|s|mib|mb|gb|%|tests?|notes?|facts?|条|个))|(?:\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?)/i;
const INSTRUCTION_RE = /^(?:每次|默认|不要|需要|必须|禁止|所有|一律|请|当|如果|若)/;
const SENTENCE_RE = /[。；;！？!?]/;

const KIND = Object.freeze({
  OBJECT: 'object',
  VERSION: 'version',
  RELEASE: 'release',
  COMMIT: 'commit',
  URL: 'url',
  PATH: 'path',
  MEASUREMENT: 'measurement',
  INSTRUCTION: 'instruction',
  BOOLEAN: 'boolean',
  LONG_TEXT: 'long-text',
  EMPTY: 'empty',
});

function normalized(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Return `{ name, kind, noise, reason }`.
 *
 * `noise` means "not a stable object node"; it does not mean the row is junk
 * or that it should be deleted. The name is preserved verbatim.
 */
export function classifyEntity(name) {
  const text = normalized(name);
  if (!text) return { name: text, kind: KIND.EMPTY, noise: true, reason: 'empty name' };

  if (URL_RE.test(text)) return { name: text, kind: KIND.URL, noise: true, reason: 'URL' };
  if (WINDOWS_PATH_RE.test(text) || POSIX_PATH_RE.test(text) || DOC_PATH_RE.test(text)) {
    return { name: text, kind: KIND.PATH, noise: true, reason: 'filesystem path' };
  }
  if (/^(?:true|false)$/i.test(text)) {
    return { name: text, kind: KIND.BOOLEAN, noise: true, reason: 'boolean literal' };
  }
  if (RELEASE_ID_RE.test(text)) {
    return { name: text, kind: KIND.RELEASE, noise: true, reason: 'release id' };
  }
  if (isCommitHash(text)) {
    return { name: text, kind: KIND.COMMIT, noise: true, reason: 'git commit hash' };
  }
  if (VERSION_RE.test(text) || VERSION_PREFIX_RE.test(text) || VERSION_TOKEN_RE.test(text) || RELEASE_TEXT_RE.test(text)) {
    return { name: text, kind: KIND.VERSION, noise: true, reason: 'version or release string' };
  }
  if (MEASUREMENT_RE.test(text) && text.length >= 12) {
    return { name: text, kind: KIND.MEASUREMENT, noise: true, reason: 'measurement or result vector' };
  }
  if (SENTENCE_RE.test(text) && text.length >= 20) {
    return { name: text, kind: KIND.LONG_TEXT, noise: true, reason: 'sentence' };
  }
  if (INSTRUCTION_RE.test(text) && text.length >= 8) {
    return { name: text, kind: KIND.INSTRUCTION, noise: true, reason: 'instruction text' };
  }
  if (text.length >= 48) {
    return { name: text, kind: KIND.LONG_TEXT, noise: true, reason: 'long text, not a stable object name' };
  }

  return { name: text, kind: KIND.OBJECT, noise: false, reason: 'object' };
}

export function isNoiseEntity(name) {
  return classifyEntity(name).noise;
}

/** Normalize an alias key without changing the display name. */
export function entityKey(name) {
  return normalized(name).toLowerCase();
}

/**
 * Follow up to five alias hops. `aliases` is a Map keyed by `entityKey`.
 * Returns the canonical display value, or the original name when no alias
 * exists. Cycles stop at the first repeated key.
 */
export function resolveEntityAlias(name, aliases) {
  let current = normalized(name);
  if (!(aliases instanceof Map)) return current;
  const seen = new Set();
  for (let depth = 0; depth < 5; depth += 1) {
    const key = entityKey(current);
    if (!key || seen.has(key)) break;
    seen.add(key);
    const next = aliases.get(key);
    if (!next || next === current) break;
    current = String(next).trim();
  }
  return current;
}

/** Summarize a list of entity names without mutating them. */
export function summarizeEntityQuality(names) {
  const items = (Array.isArray(names) ? names : [])
    .map(name => classifyEntity(typeof name === 'object' ? name?.name ?? name : name))
    .filter(item => item.name);
  const byKind = {};
  for (const item of items) byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
  const noise = items.filter(item => item.noise);
  return {
    total: items.length,
    kept: items.length - noise.length,
    noise: noise.length,
    byKind,
    items,
  };
}

export { KIND as ENTITY_KINDS };
