#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Persist the canonical predicate alias for each relation name.
 *
 * Schema 24's direction/kind/validity columns are derived from the registry;
 * writing them again would create a cache that silently drifts when a rule
 * changes. This script only records the durable alias (`relations.aliases`) and
 * leaves the derived columns to `describeRelation()` at read time. It never
 * rewrites facts or edges, and default is dry-run.
 */

import { openStore } from '../lib/store.mjs';
import { describeRelation } from '../lib/relation-schema.mjs';

const apply = process.argv.includes('--apply');
const s = openStore();

const names = new Set();
for (const row of s.db.prepare('SELECT name FROM relations').all()) names.add(String(row.name));
for (const row of s.db.prepare('SELECT DISTINCT relation AS name FROM facts WHERE deleted_at IS NULL').all()) names.add(String(row.name));
for (const row of s.db.prepare('SELECT DISTINCT rel AS name FROM edges WHERE valid_to IS NULL').all()) names.add(String(row.name));
const items = [...names].filter(Boolean).map(describeRelation).filter(item => item.name);

if (!apply) {
  console.log(JSON.stringify({ apply: false, total: items.length, items }, null, 2));
  process.exit(0);
}

const upsert = s.db.prepare(`
  INSERT INTO relations(name, cardinality, aliases, updated_at)
  VALUES (?, 'single', ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    aliases = COALESCE(excluded.aliases, relations.aliases),
    updated_at = excluded.updated_at
`);
s.db.exec('BEGIN IMMEDIATE');
try {
  for (const item of items) {
    upsert.run(item.name, item.aliased ? item.canonical : null, Date.now());
  }
  s.db.exec('COMMIT');
} catch (error) {
  try { s.db.exec('ROLLBACK'); } catch { /* no transaction */ }
  throw error;
}
console.log(JSON.stringify({
  apply: true,
  total: items.length,
  canonicalTotal: new Set(items.map(item => item.canonical)).size,
  aliased: items.filter(item => item.aliased).length,
}, null, 2));
