// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { boot, backupPathOf } from './helpers.mjs';

function dbOf(home) {
  const db = new DatabaseSync(path.join(home, 'memory', 'omni.db'));
  db.exec('PRAGMA busy_timeout = 3000');
  return db;
}

async function bootIsolated(t) {
  const app = await boot({ semantic: false });
  t.after(() => {
    try { app.mod.openStore().db.close(); } catch { /* already closed */ }
    app.cleanup();
  });
  return app;
}

function idsOf(home, sql) {
  const db = dbOf(home);
  const rows = db.prepare(sql).all();
  db.close();
  return rows;
}

async function exportSeed(app, name) {
  const file = backupPathOf(app, name);
  await app.call('memory_export', { path: path.basename(file) });
  return { file, snapshot: JSON.parse(readFileSync(file, 'utf8')) };
}

test('M35 restores a fact that was closed after the backup was taken', async (t) => {
  const app = await bootIsolated(t);
  const write = await app.call('memory_write', {
    kind: 'fact', scope: 'global', subject: '附件', relation: 'CURRENT_RELEASE', object: '9.9.9',
    text: '附件 CURRENT_RELEASE 9.9.9',
  });
  const { file } = await exportSeed(app, 'closed-fact.json');

  const db = dbOf(app.home);
  db.prepare('UPDATE facts SET valid_to = ? WHERE id = ?').run(Date.now() + 1_000, write.value.id);
  db.close();
  assert.equal(idsOf(app.home, 'SELECT id FROM facts WHERE valid_to IS NULL AND deleted_at IS NULL').length, 0);

  const applied = await app.call('memory_import', { path: path.basename(file), dryRun: false });
  assert.equal(applied.value.facts, 1, 'apply 必须回报实际写入的一条');
  const active = idsOf(app.home, 'SELECT id FROM facts WHERE valid_to IS NULL AND deleted_at IS NULL');
  assert.equal(active.length, 1, '关闭过的同三元组事实必须能从备份恢复为 active');

  const again = await app.call('memory_import', { path: path.basename(file), dryRun: false });
  assert.equal(again.value.facts, 0, '同一备份重复恢复不得重复插入');
  assert.equal(idsOf(app.home, 'SELECT id FROM facts').length, 2, '原关闭行与恢复行都保留');
});

test('M35 restores an edge that was closed after the backup was taken', async (t) => {
  const app = await bootIsolated(t);
  await app.call('memory_write', {
    kind: 'fact', scope: 'global', subject: '附件边', relation: 'CURRENT_RELEASE', object: '复核态甲',
    text: '附件边 CURRENT_RELEASE 复核态甲',
  });
  const { file } = await exportSeed(app, 'closed-edge.json');

  const db = dbOf(app.home);
  db.prepare("UPDATE edges SET valid_to = ? WHERE src = '附件边'").run(Date.now() + 1_000);
  db.close();
  assert.equal(idsOf(app.home, 'SELECT id FROM edges WHERE valid_to IS NULL').length, 0);

  const applied = await app.call('memory_import', { path: path.basename(file), dryRun: false });
  assert.equal(applied.value.edges, 1);
  const active = idsOf(app.home, 'SELECT id FROM edges WHERE valid_to IS NULL');
  assert.equal(active.length, 1, '关闭过的同三元组边必须能从备份恢复为 active');
});

test('M35 restores a note tombstoned after the backup was taken', async (t) => {
  const app = await bootIsolated(t);
  const write = await app.call('memory_write', {
    kind: 'note', scope: 'global', text: 'M35 关闭后恢复 note 9.9.9',
  });
  const { file } = await exportSeed(app, 'closed-note.json');

  const db = dbOf(app.home);
  db.prepare('UPDATE notes SET deleted_at = ? WHERE id = ?').run(Date.now() + 1_000, write.value.id);
  db.close();
  assert.equal(idsOf(app.home, 'SELECT id FROM notes WHERE deleted_at IS NULL AND superseded_by IS NULL').length, 0);

  const applied = await app.call('memory_import', { path: path.basename(file), dryRun: false });
  assert.equal(applied.value.notes, 1);
  const active = idsOf(app.home, 'SELECT id FROM notes WHERE deleted_at IS NULL AND superseded_by IS NULL');
  assert.equal(active.length, 1, '删除过的同一 note 必须能从备份恢复为 active');
});

test('M36 does not report a planned alias row when the canonical active row already exists', async (t) => {
  const app = await bootIsolated(t);
  await app.call('memory_write', {
    kind: 'fact', scope: 'global', subject: '发布线', relation: '当前发布版本', object: '1.0',
    text: '发布线 当前发布版本 1.0',
  });
  const { file, snapshot } = await exportSeed(app, 'alias-seed.json');
  const aliasSnapshot = {
    ...snapshot,
    facts: snapshot.facts.map(fact => ({ ...fact, relation: '当前版本' })),
  };
  writeFileSync(file, `${JSON.stringify(aliasSnapshot, null, 2)}\n`, 'utf8');

  const dry = await app.call('memory_import', { path: path.basename(file) });
  assert.equal(dry.value.facts, 0, 'dry-run 必须看到 canonical 下的同名 active 对象');
  const applied = await app.call('memory_import', { path: path.basename(file), dryRun: false });
  assert.equal(applied.value.facts, 0, 'apply 不能把计划数当成写入数');
  const rows = idsOf(app.home, "SELECT id FROM facts WHERE subject = '发布线' AND valid_to IS NULL AND deleted_at IS NULL");
  assert.equal(rows.length, 1, '别名同对象不应产生第二行');
});

test('M36 insertSnapshotFacts returns the number of rows actually inserted', async (t) => {
  const app = await bootIsolated(t);
  const store = app.mod.openStore();
  const facts = [
    {
      subject: '计数线', relation: '版本', object: '1.0', text: '计数线 版本 1.0',
      valid_from: 100, scope: 'global', cardinality: 'single',
    },
    {
      subject: '计数线', relation: '当前版本', object: '1.0', text: '计数线 当前版本 1.0',
      valid_from: 200, scope: 'global', cardinality: 'single',
    },
  ];
  const inserted = app.mod.insertSnapshotFacts(store, facts);
  assert.equal(inserted, 1, '第二条同 canonical 同对象应在插入层跳过，并如实计数');
  store.db.close();
});
