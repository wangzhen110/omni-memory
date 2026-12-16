// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * Memory-to-code references (schema 27, FR-75).
 *
 * A note can name a file (`lib/store.mjs`) or a symbol (`memory_search`). Those
 * names are bound to the project code index at write time. When the indexed
 * file/symbol changes later, recall marks the note with `staleRefs` and applies
 * a configurable score penalty instead of presenting stale advice as current.
 *
 * This module touches only the passed database handle, so both store.mjs (the
 * write path) and search.mjs (the read path) can import it without a cycle.
 */

const MAX_REFS = 20;
const MAX_FILE_REFS = 10;
const MAX_SYMBOL_REFS = 10;
const MAX_STALE_PER_HIT = 3;
const DEFAULT_STALE_PENALTY = 0.85;
const FILE_EXT = '(?:mjs|js|cjs|ts|tsx|jsx|json|md|css|html|py|go|rs|java|kt|swift|dart|php|rb|vue|svelte|sql|yml|yaml|sh|ps1)';
const PATH_TOKEN = new RegExp(`[A-Za-z0-9_@.\\-\\/]+\\.${FILE_EXT}\\b`, 'gi');
const IDENT_TOKEN = /[A-Za-z_$][A-Za-z0-9_$]{3,}/g;
const BACKTICK_TOKEN = /`([^`\n]{2,160})`/g;
const SCOPE_PREFIX = 'proj:';

function normalizePathKey(value) {
  return String(value ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/{2,}/g, '/');
}

function isProjectScope(scope) {
  return typeof scope === 'string' && scope.startsWith(SCOPE_PREFIX);
}

function indexedFiles(db, scope) {
  try {
    return db.prepare('SELECT path, sha256 FROM code_files WHERE scope = ?').all(scope);
  } catch {
    return [];
  }
}

function indexedSymbols(db, scope) {
  try {
    return db.prepare('SELECT name, path, sha256 FROM code_symbols WHERE scope = ?').all(scope);
  } catch {
    return [];
  }
}

/**
 * Extract file and symbol references that actually exist in the scope's code
 * index. Unknown paths/identifiers are ignored: a false binding would make a
 * correct note look stale.
 */
export function extractMemoryRefs(db, { scope, text } = {}) {
  if (!isProjectScope(scope)) return [];
  const body = String(text ?? '');
  if (!body) return [];
  const refs = new Map();
  const add = (refType, refKey, boundSha) => {
    if (!refKey || !boundSha || refs.size >= MAX_REFS) return;
    const key = `${refType}:${refKey}`;
    if (!refs.has(key)) refs.set(key, { refType, refKey, boundSha });
  };

  const files = indexedFiles(db, scope);
  if (files.length) {
    const byPath = new Map(files.map(row => [normalizePathKey(row.path), row]));
    const normalizedBody = body.replace(/\\/g, '/');
    const fileHits = [];
    // Direct substring match first: it handles paths with CJK characters and
    // nested directories that the token regex deliberately does not cover.
    for (const [key, row] of byPath) {
      if (key.length >= 4 && normalizedBody.includes(key)) fileHits.push(row);
    }
    // Token scan catches shorter paths such as `a.js` that substring matching
    // skipped above and normalizes `./lib/x.mjs` to `lib/x.mjs`.
    for (const match of normalizedBody.matchAll(PATH_TOKEN)) {
      const row = byPath.get(normalizePathKey(match[0]));
      if (row && !fileHits.includes(row)) fileHits.push(row);
    }
    for (const row of fileHits.slice(0, MAX_FILE_REFS)) add('file', normalizePathKey(row.path), row.sha256);
  }

  const symbols = indexedSymbols(db, scope);
  if (symbols.length) {
    const byName = new Map();
    for (const row of symbols) {
      const name = String(row.name ?? '');
      if (name.length < 4) continue;
      const list = byName.get(name) ?? [];
      list.push(row);
      byName.set(name, list);
    }
    const candidates = new Set();
    for (const match of body.matchAll(BACKTICK_TOKEN)) {
      const inner = String(match[1] ?? '').trim();
      const bare = inner.replace(/\(\)$/, '').trim();
      if (byName.has(bare)) candidates.add(bare);
      for (const token of inner.match(IDENT_TOKEN) ?? []) {
        if (byName.has(token)) candidates.add(token);
      }
    }
    for (const token of body.matchAll(IDENT_TOKEN)) {
      if (byName.has(token[0])) candidates.add(token[0]);
    }
    let count = 0;
    for (const name of candidates) {
      if (count >= MAX_SYMBOL_REFS) break;
      // Prefer the newest indexed occurrence of the symbol; the bound sha is
      // the file sha at binding time, so a later edit to that file flags it.
      const row = byName.get(name).slice().sort((a, b) => String(a.path).localeCompare(String(b.path)))[0];
      add('symbol', name, row.sha256);
      count += 1;
    }
  }
  return [...refs.values()];
}

/**
 * Replace the bindings for one note. Best-effort: a missing code index or an
 * old database without schema 27 must never fail the memory write itself.
 */
export function bindMemoryRefs(db, { noteId, scope, text, now = Date.now() } = {}) {
  try {
    const id = Number(noteId);
    if (!Number.isFinite(id) || id <= 0) return [];
    const refs = extractMemoryRefs(db, { scope, text });
    db.prepare("DELETE FROM memory_refs WHERE owner_kind = 'note' AND owner_id = ?").run(id);
    if (!refs.length) return [];
    const insert = db.prepare(`
      INSERT OR IGNORE INTO memory_refs(owner_kind, owner_id, scope, ref_type, ref_key, bound_sha, bound_at)
      VALUES ('note', ?, ?, ?, ?, ?, ?)
    `);
    for (const ref of refs) insert.run(id, scope, ref.refType, ref.refKey, ref.boundSha, Number(now) || Date.now());
    return refs;
  } catch {
    return [];
  }
}

/** Rebind only when a note actually mentions something in the code index; cheap prefilter for backfill. */
export function noteNeedsBind(db, { noteId } = {}) {
  try {
    const row = db.prepare("SELECT 1 AS present FROM memory_refs WHERE owner_kind = 'note' AND owner_id = ? LIMIT 1").get(Number(noteId));
    return !row;
  } catch {
    return true;
  }
}

/** Parse OMNI_STALE_PENALTY; 0 disables the score penalty while keeping staleRefs visible. */
export function stalePenalty() {
  const raw = process.env.OMNI_STALE_PENALTY;
  if (raw == null || String(raw).trim() === '') return DEFAULT_STALE_PENALTY;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) return DEFAULT_STALE_PENALTY;
  return value;
}

/**
 * Validate the references of a set of note hits against the current code index.
 * Returns Map<noteId, Array<{refType, refKey, reason}>>. Notes with no stale
 * references are omitted from the map. Some note hits can belong to different
 * scopes (global + project), so every reference is checked under its own scope.
 */
export function staleRefsForNotes(db, notes = []) {
  const result = new Map();
  try {
    const noteIds = [...new Set((notes ?? [])
      .filter(hit => hit && hit.kind === 'note')
      .map(hit => Number(hit.id))
      .filter(id => Number.isFinite(id) && id > 0))];
    if (!noteIds.length) return result;
    const placeholders = noteIds.map(() => '?').join(',');
    const refs = db.prepare(`
      SELECT owner_id, scope, ref_type, ref_key, bound_sha
      FROM memory_refs
      WHERE owner_kind = 'note' AND owner_id IN (${placeholders})
      ORDER BY id ASC
    `).all(...noteIds);
    if (!refs.length) return result;

    const filesCache = new Map();
    const symbolsCache = new Map();
    const filesOf = scope => {
      if (!filesCache.has(scope)) {
        const map = new Map();
        try {
          for (const row of db.prepare('SELECT path, sha256 FROM code_files WHERE scope = ?').all(scope)) {
            map.set(normalizePathKey(row.path), row.sha256);
          }
        } catch { /* code index absent */ }
        filesCache.set(scope, map);
      }
      return filesCache.get(scope);
    };
    const symbolsOf = scope => {
      if (!symbolsCache.has(scope)) {
        const map = new Map();
        try {
          for (const row of db.prepare('SELECT name, sha256 FROM code_symbols WHERE scope = ?').all(scope)) {
            const name = String(row.name ?? '');
            const set = map.get(name) ?? new Set();
            set.add(String(row.sha256 ?? ''));
            map.set(name, set);
          }
        } catch { /* code index absent */ }
        symbolsCache.set(scope, map);
      }
      return symbolsCache.get(scope);
    };

    for (const ref of refs) {
      const noteId = Number(ref.owner_id);
      let reason = null;
      if (ref.ref_type === 'file') {
        const current = filesOf(String(ref.scope)).get(normalizePathKey(ref.ref_key));
        if (current === undefined) reason = 'file-missing';
        else if (!ref.bound_sha || current !== ref.bound_sha) reason = 'file-changed';
      } else if (ref.ref_type === 'symbol') {
        const shas = symbolsOf(String(ref.scope)).get(String(ref.ref_key));
        if (!shas || !shas.size) reason = 'symbol-missing';
        else if (!ref.bound_sha || !shas.has(String(ref.bound_sha))) reason = 'file-changed';
      } else {
        continue;
      }
      if (!reason) continue;
      const list = result.get(noteId) ?? [];
      if (list.length < MAX_STALE_PER_HIT) list.push({ refType: ref.ref_type, refKey: ref.ref_key, reason });
      result.set(noteId, list);
    }
  } catch { /* an old database without schema 27 simply has no stale marks */ }
  return result;
}