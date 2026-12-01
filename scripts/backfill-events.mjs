#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Backfill the derived event index for rows that predate schema 22, and
 * recompute `resolved_at` for rows that predate schema 23.
 *
 *   node scripts/backfill-events.mjs            # convert everything pending
 *   node scripts/backfill-events.mjs --limit 500
 *   node scripts/backfill-events.mjs --rebuild  # re-extract every live row
 *   node scripts/backfill-events.mjs --stats
 *
 * The table is derived from `notes` / `chunks`; this script can be re-run at
 * any time. Without `--rebuild` it only touches rows that have no event tuple
 * yet; with it, every live row is re-extracted and its old tuple replaced.
 */
import { backfillEvents, eventStats, openStore } from '../lib/store.mjs';

const args = process.argv.slice(2);
const flag = name => process.argv.includes(name);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) ? value : fallback;
};

const s = openStore();
if (flag('--stats')) {
  console.log(JSON.stringify(eventStats(s.db), null, 2));
  process.exit(0);
}

const started = Date.now();
const report = backfillEvents(s.db, {
  batch: Math.min(5000, Math.max(1, option('--batch', 500))),
  limit: option('--limit', Infinity),
  rebuild: flag('--rebuild'),
});
console.log(JSON.stringify({
  ...report,
  remaining: (() => {
    const row = s.db.prepare(`
      SELECT COUNT(*) AS n FROM notes t
      WHERE t.deleted_at IS NULL AND t.superseded_by IS NULL
        AND NOT EXISTS (SELECT 1 FROM events e WHERE e.kind = 'note' AND e.owner_id = t.id)
    `).get();
    return Number(row?.n ?? 0);
  })(),
  stats: eventStats(s.db),
  elapsedMs: Date.now() - started,
}, null, 2));
