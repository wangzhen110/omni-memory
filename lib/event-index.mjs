// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * Event layer: the derived index that answers "who did what, when, where".
 *
 * `notes` keeps the record verbatim; `events` keeps one tuple per record so
 * recall can filter by participant, place or window without re-reading bodies,
 * and can hand the answer path a real date instead of burying it in prose.
 *
 * The table is derived: dropping it loses no source data and
 * `backfillEvents()` rebuilds it from `notes` / `chunks`.
 */

import { extractEvent, resolveRelativeDate } from './event-extract.mjs';
import { localDateKey } from './time-range.mjs';
import { beforeNul } from './text.mjs';

export function ensureEventSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      scope TEXT NOT NULL DEFAULT 'global',
      kind TEXT NOT NULL,
      owner_id INTEGER NOT NULL,
      source TEXT,
      speaker TEXT,
      participants TEXT,
      mentions TEXT,
      what TEXT NOT NULL,
      when_at INTEGER,
      when_text TEXT,
      when_kind TEXT,
      resolved_at INTEGER,
      where_text TEXT,
      event_type TEXT,
      confidence REAL NOT NULL DEFAULT 0.5,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS events_owner ON events(kind, owner_id);
    CREATE INDEX IF NOT EXISTS events_when ON events(when_at) WHERE when_at IS NOT NULL;
    CREATE INDEX IF NOT EXISTS events_scope_when ON events(scope, when_at);
  `);
}

function tableReady(db) {
  try {
    return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='events'").get());
  } catch {
    return false;
  }
}

function jsonList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * (Re)build the event tuple for one source row. Called from every write path
 * through reindexRow, so a note and its event cannot drift apart.
 */
export function indexEventForOwner(db, { kind, ownerId, text, scope = 'global', source = null, eventAt = null, ts = null }) {
  if (!tableReady(db) || !['note', 'chunk'].includes(String(kind))) return null;
  const id = Number(ownerId);
  if (!Number.isFinite(id) || id <= 0) return null;
  db.prepare('DELETE FROM events WHERE kind = ? AND owner_id = ?').run(String(kind), id);
  const event = extractEvent(text, { eventAt });
  if (!event) return null;
  const anchor = event.whenAt;
  const resolvedAt = event.whenKind === 'relative' && event.whenText && anchor != null
    ? resolveRelativeDate(anchor, event.whenText)
    : null;
  const info = db.prepare(`
    INSERT INTO events(
      ts, scope, kind, owner_id, source, speaker, participants, mentions,
      what, when_at, when_text, when_kind, resolved_at, where_text, event_type, confidence
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(ts ?? Date.now()), String(scope ?? 'global'), String(kind), id, source,
    event.speaker, JSON.stringify(event.participants), JSON.stringify(event.mentions),
    event.what, anchor, event.whenText, event.whenKind, resolvedAt, event.where, event.type,
    event.confidence,
  );
  return { id: Number(info.lastInsertRowid), ...event };
}

/** Remove the derived rows for a source row that was tombstoned or superseded. */
export function dropEventRows(db, kind, ownerId) {
  if (!tableReady(db)) return;
  try {
    db.prepare('DELETE FROM events WHERE kind = ? AND owner_id = ?').run(String(kind), Number(ownerId));
  } catch { /* best effort, same policy as the other derived indexes */ }
}

function scopeFragment(scope) {
  if (scope == null || scope === 'all') return { sql: '', params: [] };
  if (scope === 'global') return { sql: "AND (scope = 'global' OR scope IS NULL)", params: [] };
  return { sql: 'AND (scope = ? OR scope = ?)', params: [String(scope), 'global'] };
}

/**
 * Faceted event recall. Rows are narrowed in SQL (scope, window, participant,
 * type) and only then scored against the query terms, so a narrow facet never
 * has to scan the whole table.
 *
 * @param {object} opts
 * @param {string[]} opts.terms  lowercase tokens (latin words + CJK bigrams)
 */
export function searchEvents(db, {
  scope = null, range = null, participants = [], types = [], terms = [], limit = 8, offset = 0, pool = 2000, hydrate = false,
} = {}) {
  if (!tableReady(db)) return { total: 0, hits: [], returned: 0, truncated: false };
  const where = ['deleted_at IS NULL'];
  const params = [];
  const scopePart = scopeFragment(scope);
  if (scopePart.sql) {
    where.push(scopePart.sql.replace(/^AND\s+/, ''));
    params.push(...scopePart.params);
  }
  if (range?.fromMs != null) {
    where.push('COALESCE(resolved_at, when_at, ts) >= ?');
    params.push(Number(range.fromMs));
  }
  if (range?.toMs != null) {
    where.push('COALESCE(resolved_at, when_at, ts) <= ?');
    params.push(Number(range.toMs));
  }
  const people = (Array.isArray(participants) ? participants : [participants])
    .map(name => String(name ?? '').trim()).filter(Boolean).slice(0, 8);
  for (const name of people) {
    // JSON arrays, not `LIKE %name%`: Ann must not match Anna. `json_each`
    // keeps the comparison to whole stored values and handles CJK names.
    where.push('(EXISTS (SELECT 1 FROM json_each(events.participants) WHERE value = ?) OR EXISTS (SELECT 1 FROM json_each(events.mentions) WHERE value = ?) OR speaker = ?)');
    params.push(name, name, name);
  }
  const kinds = (Array.isArray(types) ? types : [types]).map(v => String(v ?? '').trim()).filter(Boolean).slice(0, 6);
  if (kinds.length) {
    where.push(`event_type IN (${kinds.map(() => '?').join(', ')})`);
    params.push(...kinds);
  }
  const words = (Array.isArray(terms) ? terms : []).map(term => String(term).toLowerCase()).filter(Boolean);
  // Score in SQL before the pool LIMIT. The old order (date DESC, then score in
  // JS) meant a 2,005-row store could drop the one old row that contained the
  // query term. Relevance-first ordering keeps matching rows eligible.
  const scoreSql = words.length
    ? `(${words.map(() => '(CASE WHEN instr(lower(what), ?) > 0 OR instr(lower(participants), ?) > 0 OR instr(lower(mentions), ?) > 0 OR instr(lower(where_text), ?) > 0 THEN 1 ELSE 0 END)').join(' + ')})`
    : '';
  const scoreParams = words.flatMap(word => [word, word, word, word]);
  const rows = db.prepare(`
    SELECT id, ts, scope, kind, owner_id, source, speaker, participants, mentions,
      what, when_at, when_text, when_kind, resolved_at, where_text, event_type, confidence
    FROM events
    WHERE ${where.join(' AND ')}
    ORDER BY ${scoreSql ? `${scoreSql} DESC,` : ''} COALESCE(resolved_at, when_at, ts) DESC, id DESC
    LIMIT ?
  `).all(...params, ...scoreParams, Math.min(5000, Math.max(1, Number(pool) || 2000)));

  const scored = rows.map(row => {
    const haystack = `${row.what} ${row.participants ?? ''} ${row.mentions ?? ''} ${row.where_text ?? ''}`.toLowerCase();
    let score = 0;
    for (const word of words) {
      if (!haystack.includes(word)) continue;
      score += 2;
      if (String(row.what ?? '').toLowerCase().includes(word)) score += 1;
    }
    return { row, score };
  });
  const ranked = words.length
    ? scored.filter(item => item.score > 0).sort((a, b) => b.score - a.score)
    : scored;
  const sliced = ranked.slice(Number(offset) || 0, (Number(offset) || 0) + Math.max(1, Math.min(50, Number(limit) || 8)));
  const hits = sliced.map(({ row, score }) => {
    const anchorAt = row.when_at == null ? null : Number(row.when_at);
    const computedResolved = row.when_kind === 'relative' && row.when_text && anchorAt != null
      ? resolveRelativeDate(anchorAt, row.when_text)
      : null;
    const resolvedAt = row.resolved_at == null ? computedResolved : Number(row.resolved_at);
    const eventAt = resolvedAt ?? anchorAt ?? Number(row.ts);
    return {
      kind: 'event',
      id: Number(row.id),
      at: Number(eventAt ?? row.ts),
      eventAt,
      anchorAt,
      resolvedAt,
      date: eventAt == null ? null : localDateKey(eventAt),
      whenText: row.when_text == null ? null : beforeNul(row.when_text),
      whenKind: row.when_kind ?? null,
      what: beforeNul(String(row.what ?? '')),
      participants: jsonList(row.participants),
      mentions: jsonList(row.mentions),
      speaker: row.speaker == null ? null : beforeNul(row.speaker),
      where: row.where_text == null ? null : beforeNul(row.where_text),
      eventType: row.event_type ?? null,
      confidence: Number(row.confidence ?? 0.5),
      ownerKind: row.kind,
      ownerId: Number(row.owner_id),
      source: beforeNul(row.source ?? ''),
      scope: row.scope,
      score: Number(score.toFixed(2)),
    };
  });
  if (hydrate) hydrateEventHits(db, hits);
  return {
    total: ranked.length,
    returned: sliced.length,
    truncated: (Number(offset) || 0) + sliced.length < ranked.length,
    hits,
  };
}

/**
 * Event rows are summaries; the answer path needs the original wording. Hydrate
 * each event hit from its owner row (note/chunk) in one query per kind, so an
 * event can locate a memory without becoming the memory itself.
 */
function hydrateEventHits(db, hits) {
  const byKind = new Map();
  for (const hit of hits) {
    const kind = String(hit.ownerKind);
    if (!['note', 'chunk'].includes(kind)) continue;
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push(hit);
  }
  for (const [kind, group] of byKind) {
    const table = kind === 'note' ? 'notes' : 'chunks';
    const ids = [...new Set(group.map(hit => Number(hit.ownerId)).filter(id => Number.isFinite(id) && id > 0))];
    if (!ids.length) continue;
    const rows = db.prepare(`
      SELECT id, text FROM ${table}
      WHERE deleted_at IS NULL AND id IN (${ids.map(() => '?').join(', ')})
    `).all(...ids);
    const textById = new Map(rows.map(row => [Number(row.id), beforeNul(row.text)]));
    for (const hit of group) {
      const text = textById.get(Number(hit.ownerId));
      if (text != null) {
        hit.text = text;
        hit.hydrated = true;
      }
    }
  }
}

/**
 * Attach the event facets to ranked hits. Retrieval still ranks on the source
 * text; the tuple only adds the fields the answer path needs (`eventAt`,
 * `participants`, `eventWhat`), so a caller can render `<t:date>` without
 * re-reading the row.
 */
export function attachEventFacts(db, hits) {
  if (!tableReady(db) || !Array.isArray(hits) || !hits.length) return hits;
  const byKey = new Map(hits.map(hit => [`${hit.kind}:${Number(hit.id)}`, hit]));
  const pairs = [...byKey.keys()].filter(key => !key.startsWith('fact:'));
  if (!pairs.length) return hits;
  const clauses = pairs.map(() => '(kind = ? AND owner_id = ?)').join(' OR ');
  const params = pairs.flatMap(key => key.split(':'));
  try {
    const rows = db.prepare(`
      SELECT kind, owner_id, what, when_at, when_text, when_kind, resolved_at, participants, mentions, where_text, event_type
      FROM events WHERE deleted_at IS NULL AND (${clauses})
    `).all(...params);
    for (const row of rows) {
      const hit = byKey.get(`${row.kind}:${Number(row.owner_id)}`);
      if (!hit) continue;
      const anchorAt = row.when_at == null ? null : Number(row.when_at);
      const computedResolved = row.when_kind === 'relative' && row.when_text && anchorAt != null
        ? resolveRelativeDate(anchorAt, row.when_text)
        : null;
      const resolvedAt = row.resolved_at == null ? computedResolved : Number(row.resolved_at);
      hit.eventAt = resolvedAt ?? anchorAt ?? (hit.eventAt ?? null);
      hit.anchorAt = anchorAt;
      hit.resolvedAt = resolvedAt;
      hit.participants = jsonList(row.participants);
      hit.eventWhat = String(row.what ?? '');
      hit.eventType = row.event_type ?? null;
      if (row.where_text) hit.eventWhere = row.where_text;
      if (hit.eventAt) hit.at = Number(hit.eventAt);
    }
  } catch { /* an older database without the table simply gets no facets */ }
  return hits;
}

/**
 * Rebuild the event index for rows that predate it. Batched so a 100k store can
 * be converted without one long write transaction.
 *
 * `rebuild: true` re-extracts every live source row and replaces its tuple; use
 * it after changing the extractor so existing notes do not keep stale fields.
 */
export function backfillEvents(db, { batch = 500, limit = Infinity, rebuild = false } = {}) {
  if (!tableReady(db)) return { notes: 0, chunks: 0, scanned: 0 };
  const report = { notes: 0, chunks: 0, scanned: 0 };
  const missing = rebuild
    ? ''
    : 'AND NOT EXISTS (SELECT 1 FROM events e WHERE e.kind = ? AND e.owner_id = t.id)';
  for (const [kind, table, extra] of [
    ['note', 'notes', 'AND t.superseded_by IS NULL'],
    ['chunk', 'chunks', ''],
  ]) {
    let lastId = 0;
    for (;;) {
      if (report.notes + report.chunks >= Number(limit)) return report;
      const rows = db.prepare(`
        SELECT t.id, t.text, t.scope, t.source, t.event_at, t.ts
        FROM ${table} t
        WHERE t.deleted_at IS NULL ${extra} AND t.id > ?
          ${missing}
        ORDER BY t.id ASC LIMIT ?
      `).all(lastId, ...(rebuild ? [] : [kind]), Number(batch) || 500);
      if (!rows.length) break;
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of rows) {
          indexEventForOwner(db, {
            kind, ownerId: row.id, text: beforeNul(row.text), scope: row.scope ?? 'global',
            source: beforeNul(row.source ?? ''), eventAt: row.event_at, ts: row.ts,
          });
          report[kind === 'note' ? 'notes' : 'chunks'] += 1;
          report.scanned += 1;
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      lastId = Number(rows[rows.length - 1].id);
    }
  }
  return report;
}

/** Coverage counters for `doctor` / tests. */
export function eventStats(db) {
  if (!tableReady(db)) return { events: 0, dated: 0, withParticipants: 0, table: false };
  const row = db.prepare(`
    SELECT COUNT(*) AS events,
      SUM(CASE WHEN when_at IS NOT NULL THEN 1 ELSE 0 END) AS dated,
      SUM(CASE WHEN participants IS NOT NULL AND participants != '[]' THEN 1 ELSE 0 END) AS withParticipants
    FROM events WHERE deleted_at IS NULL
  `).get();
  return {
    table: true,
    events: Number(row?.events ?? 0),
    dated: Number(row?.dated ?? 0),
    withParticipants: Number(row?.withParticipants ?? 0),
  };
}
