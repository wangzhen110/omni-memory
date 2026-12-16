#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * One-time backfill for memory-to-code references (schema 27, FR-75).
 *
 *   node scripts/memory-refs.mjs --backfill [--scope <proj:...>] [--limit 5000]   # dry-run
 *   node scripts/memory-refs.mjs --backfill --apply [--scope <proj:...>]
 *
 * Only active notes in a project scope are considered; notes whose scope has no
 * code index simply bind nothing. Dry-run is the default and prints counts only.
 */
import { openStore } from '../lib/store.mjs';
import { bindMemoryRefs, extractMemoryRefs } from '../lib/memory-refs.mjs';

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  return value === undefined || value.startsWith('--') ? fallback : value;
};

if (!flag('--backfill') && !flag('--help') && !flag('-h')) {
  console.error('usage: node scripts/memory-refs.mjs --backfill [--scope <proj:...>] [--apply] [--limit <n>]');
  process.exit(2);
}
const apply = flag('--apply');
const scopeArg = option('--scope', '');
const limitRaw = Number(option('--limit', 5000));
const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : 5000;

const s = openStore();
const scopes = scopeArg
  ? [scopeArg]
  : s.db.prepare("SELECT DISTINCT scope FROM notes WHERE scope LIKE 'proj:%' AND deleted_at IS NULL").all().map(row => row.scope);

let scanned = 0;
let boundNotes = 0;
let boundRefs = 0;
for (const scope of scopes) {
  const rows = s.db.prepare(`
    SELECT id, text FROM notes
    WHERE scope = ? AND deleted_at IS NULL AND superseded_by IS NULL
    ORDER BY id ASC LIMIT ?
  `).all(scope, limit);
  for (const row of rows) {
    scanned += 1;
    if (apply) {
      const refs = bindMemoryRefs(s.db, { noteId: Number(row.id), scope, text: String(row.text ?? ''), now: Date.now() });
      if (refs.length) {
        boundNotes += 1;
        boundRefs += refs.length;
      }
    } else {
      const refs = extractMemoryRefs(s.db, { scope, text: String(row.text ?? '') });
      if (refs.length) {
        boundNotes += 1;
        boundRefs += refs.length;
      }
    }
  }
}

process.stdout.write(`${JSON.stringify({ apply, scopes: scopes.length, scanned, boundNotes, boundRefs }, null, 2)}\n`);