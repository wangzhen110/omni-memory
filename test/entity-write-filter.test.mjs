// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { boot } from './helpers.mjs';

test('fact writes keep noise out of the object graph at the write boundary', async () => {
  const app = await boot();
  await app.call('memory_write', {
    kind: 'fact',
    subject: '全息记忆',
    relation: '当前版本',
    object: '4.9.99',
    text: '全息记忆的当前版本是 4.9.99',
  });
  await app.call('memory_write', {
    kind: 'fact',
    subject: '每次任务都要先查记忆。',
    relation: '约定',
    object: '有效',
    text: '每次任务都要先查记忆。约定有效',
  });

  const db = new DatabaseSync(path.join(app.home, 'memory', 'omni.db'));
  const names = db.prepare('SELECT name FROM entities ORDER BY name').all().map(row => String(row.name));
  const facts = Number(db.prepare('SELECT COUNT(*) AS n FROM facts').get().n);
  db.close();

  assert.equal(facts, 2, 'facts stay retrievable even when their entity is noise');
  assert.ok(names.includes('全息记忆'), 'a real subject is still indexed');
  assert.ok(!names.includes('4.9.99'), 'version strings must not become entities');
  assert.ok(!names.includes('每次任务都要先查记忆。'), 'instruction sentences must not become entities');
});

test('commit hashes and relation aliases stay out of the object graph at the write boundary', async () => {
  const app = await boot();
  const commit = 'b7c2a13884f15b6f240578043e11f2436e0ee259';
  await app.call('memory_write', {
    kind: 'fact',
    subject: '全息记忆',
    relation: '最终main',
    object: commit,
    text: `全息记忆的最终main是 ${commit}`,
  });

  const db = new DatabaseSync(path.join(app.home, 'memory', 'omni.db'));
  const names = db.prepare('SELECT name FROM entities ORDER BY name').all().map(row => String(row.name));
  const fact = db.prepare('SELECT relation FROM facts ORDER BY id DESC LIMIT 1').get();
  const edge = db.prepare('SELECT rel FROM edges ORDER BY id DESC LIMIT 1').get();
  db.close();

  assert.ok(!names.includes(commit), 'commit hashes must not become entities');
  assert.equal(fact.relation, '最终main', 'the fact keeps the user spelling');
  assert.equal(edge.rel, '位置', 'the graph edge stores the canonical predicate');
});

test('link_entity rejects a noise canonical at the write boundary', async () => {
  const app = await boot();
  await assert.rejects(
    () => app.call('memory_link_entity', { alias: '随便', canonical: '4.9.99', apply: true }),
    /not a stable entity/,
  );
  const db = new DatabaseSync(path.join(app.home, 'memory', 'omni.db'));
  const names = db.prepare('SELECT name FROM entities ORDER BY name').all().map(row => String(row.name));
  const aliases = Number(db.prepare('SELECT COUNT(*) AS n FROM entity_aliases').get().n);
  db.close();
  assert.ok(!names.includes('4.9.99'), 'link_entity must not create a version entity');
  assert.equal(aliases, 0, 'rejected link_entity must not write an alias row');
});
