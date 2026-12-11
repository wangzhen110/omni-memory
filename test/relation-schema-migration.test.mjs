// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.mjs';
import { closeStore, openStore, SCHEMA_VERSION } from '../lib/store.mjs';

test('schema 26 keeps alias metadata and adds canonical relation rows', async () => {
  const app = await boot({ semantic: false });
  try {
    assert.equal(SCHEMA_VERSION, 26);
    const s = openStore();
    const columns = s.db.prepare('PRAGMA table_info(relations)').all().map(row => row.name);
    for (const name of ['cardinality', 'aliases', 'updated_at']) {
      assert.ok(columns.includes(name), `relations.${name} exists`);
    }
    for (const name of ['direction', 'subject_kind', 'object_kind', 'validity', 'description']) {
      assert.ok(!columns.includes(name), `relations.${name} is not persisted`);
    }
    const canonical = s.db.prepare("SELECT name, cardinality FROM relations WHERE name IN ('版本','位置','主机','凭据','属性','关联') ORDER BY name").all();
    assert.equal(canonical.length, 6);
    assert.equal(canonical.find(row => row.name === '版本')?.cardinality, 'single');
    assert.equal(canonical.find(row => row.name === '位置')?.cardinality, 'multi');
    s.db.prepare(`
      INSERT INTO relations(name, cardinality, aliases, updated_at)
      VALUES ('测试关系', 'multi', '属性', 1)
      ON CONFLICT(name) DO UPDATE SET cardinality = excluded.cardinality
    `).run();
    const row = s.db.prepare('SELECT * FROM relations WHERE name = ?').get('测试关系');
    assert.equal(row.cardinality, 'multi');
    assert.equal(row.aliases, '属性');
  } finally {
    closeStore();
    void app;
  }
});
