#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Persist the inferred relation contract into `relations`.
 *
 * Adds metadata only: direction, subject/object kind, validity policy and a
 * description. It never rewrites facts or edges, and it never changes existing
 * cardinality. Default is dry-run.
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
  INSERT INTO relations(name, cardinality, updated_at, direction, subject_kind, object_kind, validity, description)
  VALUES (?, 'single', ?, ?, ?, ?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    updated_at = excluded.updated_at,
    direction = excluded.direction,
    subject_kind = excluded.subject_kind,
    object_kind = excluded.object_kind,
    validity = excluded.validity,
    description = excluded.description
`);
s.db.exec('BEGIN IMMEDIATE');
try {
  for (const item of items) {
    upsert.run(item.name, Date.now(), item.direction, item.subjectKind, item.objectKind, item.validity, item.description);
  }
  s.db.exec('COMMIT');
} catch (error) {
  try { s.db.exec('ROLLBACK'); } catch { /* no transaction */ }
  throw error;
}
console.log(JSON.stringify({ apply: true, total: items.length }, null, 2));
