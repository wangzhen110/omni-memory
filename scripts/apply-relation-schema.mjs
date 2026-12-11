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
import { describeRelation, RELATION_CANONICALS, RELATION_CANONICAL_CARDINALITIES } from '../lib/relation-schema.mjs';

const apply = process.argv.includes('--apply');
const s = openStore();

const names = new Set();
const existingCardinality = new Map();
for (const row of s.db.prepare('SELECT name, cardinality FROM relations').all()) {
  names.add(String(row.name));
  existingCardinality.set(String(row.name), row.cardinality === 'multi' ? 'multi' : 'single');
}
for (const row of s.db.prepare('SELECT DISTINCT relation AS name FROM facts WHERE deleted_at IS NULL').all()) names.add(String(row.name));
for (const row of s.db.prepare('SELECT DISTINCT rel AS name FROM edges WHERE valid_to IS NULL').all()) names.add(String(row.name));
const byName = new Map();
for (const name of names) {
  if (!name) continue;
  const item = describeRelation(name);
  if (item.name) byName.set(item.name, { ...item, cardinality: RELATION_CANONICAL_CARDINALITIES[item.name] ?? existingCardinality.get(item.name) ?? 'single' });
}
// The registry needs a row for each canonical predicate itself, not only for
// historical spellings. Without it `关系 版本 的 cardinality` has no row and a
// single-valued write can only enforce the exact alias that was used.
for (const canonical of RELATION_CANONICALS) {
  const existing = byName.get(canonical);
  byName.set(canonical, {
    ...(existing ?? describeRelation(canonical)),
    name: canonical,
    canonical,
    aliased: false,
    cardinality: RELATION_CANONICAL_CARDINALITIES[canonical] === 'multi' ? 'multi' : 'single',
  });
}
const items = [...byName.values()];

if (!apply) {
  console.log(JSON.stringify({ apply: false, total: items.length, items }, null, 2));
  process.exit(0);
}

const upsert = s.db.prepare(`
  INSERT INTO relations(name, cardinality, aliases, updated_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    cardinality = excluded.cardinality,
    aliases = COALESCE(excluded.aliases, relations.aliases),
    updated_at = excluded.updated_at
`);
s.db.exec('BEGIN IMMEDIATE');
try {
  for (const item of items) {
    // Every row records its canonical target, including a canonical spelling
    // that maps to itself. A NULL here means "not normalized yet", not "this
    // row is already canonical".
    upsert.run(item.name, item.cardinality, item.canonical, Date.now());
  }
  s.db.exec('COMMIT');
} catch (error) {
  try { s.db.exec('ROLLBACK'); } catch { /* no transaction */ }
  throw error;
}
console.log(JSON.stringify({
  apply: true,
  total: items.length,
  canonicalRegistryRows: RELATION_CANONICALS.length,
  canonicalDefinedTotal: RELATION_CANONICALS.length,
  canonicalHitTotal: RELATION_CANONICALS.filter(canonical => items.some(item => item.canonical === canonical)).length,
  zeroHitCanonicals: RELATION_CANONICALS.filter(canonical => !items.some(item => item.canonical === canonical)),
  aliasesWritten: items.length,
  aliased: items.filter(item => item.aliased).length,
}, null, 2));
