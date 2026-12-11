// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { boot } from './helpers.mjs';

function factsOf(home) {
  const db = new DatabaseSync(path.join(home, 'memory', 'omni.db'));
  const rows = db.prepare(`
    SELECT id, subject, relation, relation_canonical, object, scope, valid_to, cardinality
    FROM facts ORDER BY id
  `).all();
  db.close();
  return rows;
}

test('schema 25 to 26 migration closes duplicate canonical rows without deleting history', async () => {
  const home = mkdtempSync(path.join(tmpdir(), 'omni-v26-'));
  try {
    const first = await boot({ home, semantic: false });
    await first.call('memory_profile');
    first.cleanup();

    const db = new DatabaseSync(path.join(home, 'memory', 'omni.db'));
    db.exec(`
      DROP INDEX IF EXISTS facts_active_canonical_triple;
      DROP INDEX IF EXISTS edges_active_canonical_triple;
      DROP INDEX IF EXISTS facts_relation_canonical_active;
      DROP INDEX IF EXISTS edges_rel_canonical_active;
    `);
    db.exec('ALTER TABLE facts DROP COLUMN relation_canonical');
    db.exec('ALTER TABLE edges DROP COLUMN rel_canonical');
    db.prepare("DELETE FROM relations WHERE name IN ('版本','位置','主机','凭据','属性','关联')").run();
    db.prepare(`
      INSERT INTO facts(subject, relation, object, text, valid_from, confidence, scope, cardinality)
      VALUES ('项目', '当前发布版本', '4.9.36', '项目 当前发布版本 4.9.36', 100, 0.7, 'global', 'single'),
             ('项目', '当前版本', '4.9.36', '项目 当前版本 4.9.36', 200, 0.7, 'global', 'single')
    `).run();
    db.prepare(`
      INSERT INTO edges(src, rel, dst, valid_from, scope)
      VALUES ('项目', '当前发布版本', '4.9.36', 100, 'global'),
             ('项目', '当前版本', '4.9.36', 200, 'global')
    `).run();
    db.prepare("UPDATE meta SET value = '25' WHERE key = 'schema_version'").run();
    db.close();

    const again = await boot({ home, semantic: false });
    await again.call('memory_profile');
    const check = new DatabaseSync(path.join(home, 'memory', 'omni.db'));
    try {
      assert.equal(check.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()?.value, '26');
      const facts = check.prepare('SELECT id, relation_canonical, valid_to FROM facts ORDER BY id').all();
      assert.equal(facts.length, 2);
      assert.equal(facts.filter(row => row.valid_to === null).length, 1);
      assert.equal(facts[0].relation_canonical, '版本');
      const edges = check.prepare('SELECT id, rel_canonical, valid_to FROM edges ORDER BY id').all();
      assert.equal(edges.filter(row => row.valid_to === null).length, 1);
      const canonical = check.prepare("SELECT COUNT(*) AS n FROM relations WHERE name IN ('版本','位置','主机','凭据','属性','关联')").get();
      assert.equal(Number(canonical.n), 6);
    } finally {
      check.close();
    }
    again.cleanup();
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('schema 26 adds canonical columns, indexes and canonical relation rows', async () => {
  const app = await boot({ semantic: false });
  await app.call('memory_profile');
  const db = new DatabaseSync(path.join(app.home, 'memory', 'omni.db'));
  try {
    const factColumns = db.prepare('PRAGMA table_info(facts)').all().map(row => row.name);
    const edgeColumns = db.prepare('PRAGMA table_info(edges)').all().map(row => row.name);
    assert.ok(factColumns.includes('relation_canonical'));
    assert.ok(edgeColumns.includes('rel_canonical'));
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map(row => row.name);
    assert.ok(indexes.includes('facts_active_canonical_triple'));
    assert.ok(indexes.includes('edges_active_canonical_triple'));
    const canonical = db.prepare("SELECT name, cardinality FROM relations WHERE name IN ('版本','位置','主机','凭据','属性','关联')").all();
    assert.equal(canonical.length, 6);
  } finally {
    db.close();
    app.cleanup();
  }
});

test('version aliases are one single-valued predicate across spellings', async () => {
  const app = await boot();
  try {
    const first = await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 当前发布版本 4.9.36',
      subject: '项目', relation: '当前发布版本', object: '4.9.36',
    });
    const second = await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 当前版本 4.9.37',
      subject: '项目', relation: '当前版本', object: '4.9.37',
    });
    assert.equal(second.value.invalidated, 1);
    const active = factsOf(app.home).filter(row => row.valid_to === null);
    assert.equal(active.length, 1);
    assert.equal(active[0].object, '4.9.37');
    assert.equal(active[0].relation_canonical, '版本');
    assert.notEqual(first.value.id, second.value.id);
  } finally {
    app.cleanup();
  }
});

test('the same canonical object under two version aliases is deduped, not duplicated', async () => {
  const app = await boot();
  try {
    const first = await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 当前发布版本 4.9.36',
      subject: '项目', relation: '当前发布版本', object: '4.9.36',
    });
    const same = await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 当前版本 4.9.36',
      subject: '项目', relation: '当前版本', object: '4.9.36',
    });
    assert.equal(same.value.deduped, true);
    assert.equal(same.value.id, first.value.id);
    const active = factsOf(app.home).filter(row => row.valid_to === null);
    assert.equal(active.length, 1);
  } finally {
    app.cleanup();
  }
});

test('location category keeps distinct location facts while each predicate stays single', async () => {
  const app = await boot();
  try {
    await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 代码位置 D:/a',
      subject: '项目', relation: '代码位置', object: 'D:/a',
    });
    await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 仓库 https://example.test/repo',
      subject: '项目', relation: '仓库', object: 'https://example.test/repo',
    });
    let active = factsOf(app.home).filter(row => row.valid_to === null);
    assert.equal(active.length, 2, 'different location predicates coexist');

    const replaced = await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 代码位置 D:/b',
      subject: '项目', relation: '代码位置', object: 'D:/b',
    });
    assert.equal(replaced.value.invalidated, 1);
    active = factsOf(app.home).filter(row => row.valid_to === null);
    assert.equal(active.filter(row => row.relation === '代码位置').length, 1);
    assert.equal(active.filter(row => row.relation === '仓库').length, 1);
  } finally {
    app.cleanup();
  }
});

test('restore refuses an old version while another version alias is active', async () => {
  const app = await boot();
  try {
    const old = await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 当前发布版本 4.9.36',
      subject: '项目', relation: '当前发布版本', object: '4.9.36',
    });
    await app.call('memory_forget', { kind: 'fact', id: old.value.id, scope: 'global' });
    await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 当前版本 4.9.37',
      subject: '项目', relation: '当前版本', object: '4.9.37',
    });
    const restored = await app.call('memory_restore', { kind: 'fact', id: old.value.id, scope: 'global' });
    assert.equal(restored.value.restored, false);
    assert.match(restored.value.reason, /single-valued relation/);
  } finally {
    app.cleanup();
  }
});

test('entity merge closes a canonical collision instead of aborting the merge', async () => {
  const app = await boot();
  try {
    await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '别名项目 代码位置 D:/same',
      subject: '别名项目', relation: '代码位置', object: 'D:/same',
    });
    await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '正式项目 仓库 D:/same',
      subject: '正式项目', relation: '仓库', object: 'D:/same',
    });
    const linked = await app.call('memory_link_entity', {
      alias: '别名项目', canonical: '正式项目', apply: true,
    });
    assert.equal(linked.value.applied, true);
    const active = factsOf(app.home).filter(row => row.valid_to === null);
    assert.equal(active.length, 1, 'the colliding active fact is closed as history');
    assert.equal(active[0].subject, '正式项目');
  } finally {
    app.cleanup();
  }
});

test('relation schema apply keeps a user-defined multi cardinality', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'omni-v26-relations-'));
  try {
    mkdirSync(path.join(home, 'memory'), { recursive: true });
    const db = new DatabaseSync(path.join(home, 'memory', 'omni.db'));
    db.exec(`
      CREATE TABLE IF NOT EXISTS relations (
        name TEXT PRIMARY KEY,
        cardinality TEXT NOT NULL DEFAULT 'single',
        aliases TEXT,
        updated_at INTEGER
      );
    `);
    db.prepare(`
      INSERT INTO relations(name, cardinality, aliases, updated_at)
      VALUES ('自定义关系', 'multi', '属性', 1)
    `).run();
    db.close();
    const result = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'scripts', 'apply-relation-schema.mjs'), '--apply'], {
      cwd: path.join(import.meta.dirname, '..'),
      env: { ...process.env, OMNI_HOME: home },
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const check = new DatabaseSync(path.join(home, 'memory', 'omni.db'));
    try {
      assert.equal(check.prepare("SELECT cardinality FROM relations WHERE name = '自定义关系'").get()?.cardinality, 'multi');
      assert.equal(check.prepare("SELECT COUNT(*) AS n FROM relations WHERE name IN ('版本','位置','主机','凭据','属性','关联')").get()?.n, 6);
    } finally {
      check.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('the active canonical triple unique index blocks a manual duplicate', async () => {
  const app = await boot();
  try {
    await app.call('memory_write', {
      kind: 'fact', scope: 'global', text: '项目 当前版本 4.9.36',
      subject: '项目', relation: '当前版本', object: '4.9.36',
    });
    const db = new DatabaseSync(path.join(app.home, 'memory', 'omni.db'));
    try {
      assert.throws(() => db.prepare(`
        INSERT INTO facts(subject, relation, relation_canonical, object, text, valid_from, confidence, scope, cardinality)
        VALUES ('项目', '当前发布版本', '版本', '4.9.36', '项目 当前发布版本 4.9.36', 1, 0.7, 'global', 'single')
      `).run(), /UNIQUE|constraint/i);
    } finally {
      db.close();
    }
  } finally {
    app.cleanup();
  }
});
