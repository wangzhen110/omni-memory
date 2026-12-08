// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.mjs';
import { closeStore, openStore, SCHEMA_VERSION } from '../lib/store.mjs';

test('schema 24 adds the relation contract columns without breaking cardinality', async () => {
  const app = await boot({ semantic: false });
  try {
    assert.equal(SCHEMA_VERSION, 24);
    const s = openStore();
    const columns = s.db.prepare('PRAGMA table_info(relations)').all().map(row => row.name);
    for (const name of ['cardinality', 'direction', 'subject_kind', 'object_kind', 'validity', 'description']) {
      assert.ok(columns.includes(name), `relations.${name} exists`);
    }
    s.db.prepare(`
      INSERT INTO relations(name, cardinality, updated_at, direction, subject_kind, object_kind, validity, description)
      VALUES ('测试关系', 'multi', 1, 'forward', 'object', 'value', 'history', 'test')
      ON CONFLICT(name) DO UPDATE SET cardinality = excluded.cardinality
    `).run();
    const row = s.db.prepare('SELECT * FROM relations WHERE name = ?').get('测试关系');
    assert.equal(row.cardinality, 'multi');
    assert.equal(row.subject_kind, 'object');
  } finally {
    closeStore();
    void app;
  }
});
