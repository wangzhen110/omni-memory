// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { boot } from './helpers.mjs';

const SCOPE_A = 'proj:refs#aaaaaa';
const SCOPE_B = 'proj:refs#bbbbbb';

function fixtureProject(name = 'refs') {
  const root = mkdtempSync(path.join(tmpdir(), `omni-${name}-`));
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: `@fixture/${name}` }));
  const authSource = `export function verifyToken(token) {\n  return String(token).startsWith('ok');\n}\n`;
  writeFileSync(path.join(root, 'src', 'auth.js'), authSource);
  return { root, authSource };
}

async function bootIsolated(t) {
  const app = await boot({ semantic: false });
  t.after(() => app.cleanup());
  return app;
}

function dbOf(home) {
  const db = new DatabaseSync(path.join(home, 'memory', 'omni.db'));
  db.exec('PRAGMA busy_timeout = 3000');
  return db;
}

test('schema 27 creates reference/skill/task structures and re-opens idempotently', async (t) => {
  const app = await bootIsolated(t);
  await app.call('memory_write', { kind: 'note', text: '初始化 schema 27 数据库。' });
  let db = dbOf(app.home);
  const columns = db.prepare('PRAGMA table_info(notes)').all().map(row => row.name);
  assert.ok(columns.includes('subtype'));
  assert.ok(columns.includes('struct_json'));
  for (const table of ['memory_refs', 'task_states']) {
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(table), table);
  }
  assert.equal(Number(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value), 27);
  db.close();
  // A second store open must not fail or lose data.
  await app.call('memory_write', { kind: 'note', text: '二次打开 schema 27 仍可正常写入。' });
  db = dbOf(app.home);
  assert.equal(Number(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value), 27);
  db.close();
});

test('a schema 26 database upgrades to 27 with data intact', async (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'omni-schema26-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const first = await boot({ home, semantic: false });
  const written = await first.call('memory_write', { kind: 'note', text: '旧库迁移必须保留这条笔记。' });
  const raw = dbOf(home);
  raw.exec('DROP TABLE IF EXISTS memory_refs; DROP TABLE IF EXISTS task_states;');
  raw.exec('ALTER TABLE notes DROP COLUMN subtype;');
  raw.exec('ALTER TABLE notes DROP COLUMN struct_json;');
  raw.prepare("UPDATE meta SET value = '26' WHERE key = 'schema_version'").run();
  raw.close();
  first.cleanup();

  const second = await boot({ home, semantic: false });
  try {
    const got = await second.call('memory_get', { items: [{ kind: 'note', id: written.value.id }], scope: 'all' });
    assert.equal(got.value.items.length, 1);
    assert.match(got.value.items[0].text, /旧库迁移必须保留/);
    const check = dbOf(home);
    try {
      assert.equal(Number(check.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value), 27);
      const cols = check.prepare('PRAGMA table_info(notes)').all().map(row => row.name);
      assert.ok(cols.includes('subtype') && cols.includes('struct_json'));
      assert.ok(check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_refs'").get());
      assert.ok(check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='task_states'").get());
    } finally {
      check.close();
    }
  } finally {
    second.cleanup();
  }
});

test('notes bind to indexed files/symbols, stale when code changes, recover after restore', async (t) => {
  const app = await bootIsolated(t);
  const { root, authSource } = fixtureProject();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sync = await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  assert.equal(sync.value.ok, true);
  assert.ok(sync.value.symbols >= 1);

  const source = `排查登录失败时先看 \`src/auth.js\` 里的 \`verifyToken\` 实现，确认 token 前缀判断。`;
  const written = await app.call('memory_write', { kind: 'note', text: source, scope: SCOPE_A });
  const noteId = written.value.id;

  let db = dbOf(app.home);
  const refs = db.prepare("SELECT ref_type, ref_key, bound_sha FROM memory_refs WHERE owner_kind='note' AND owner_id = ? ORDER BY ref_type, ref_key").all(noteId);
  db.close();
  assert.ok(refs.some(ref => ref.ref_type === 'file' && ref.ref_key === 'src/auth.js' && ref.bound_sha));
  assert.ok(refs.some(ref => ref.ref_type === 'symbol' && ref.ref_key === 'verifyToken' && ref.bound_sha));

  const first = await app.call('memory_search', { query: 'verifyToken 登录失败', scope: SCOPE_A, semantic: false, limit: 5 });
  const before = first.value.hits.find(hit => hit.kind === 'note' && hit.id === noteId);
  assert.ok(before, 'note must be searchable');
  assert.equal(before.staleRefs, undefined, 'fresh binding has no staleRefs');
  const scoreBefore = before.score;

  // Change the referenced file and refresh the index.
  writeFileSync(path.join(root, 'src', 'auth.js'), `${authSource}\nexport const extra = 1;\n`);
  await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  const second = await app.call('memory_search', { query: 'verifyToken 登录失败', scope: SCOPE_A, semantic: false, limit: 5 });
  const stale = second.value.hits.find(hit => hit.kind === 'note' && hit.id === noteId);
  assert.ok(stale, 'stale note stays visible');
  assert.ok(Array.isArray(stale.staleRefs) && stale.staleRefs.length > 0, 'staleRefs must be present');
  assert.ok(stale.staleRefs.every(ref => ['file-changed', 'file-missing', 'symbol-missing'].includes(ref.reason)));
  assert.ok(stale.staleRefs.some(ref => ref.reason === 'file-changed'));
  assert.ok(stale.score < scoreBefore, 'stale note must be penalized');

  // Restore the original bytes and refresh the index: staleness disappears.
  writeFileSync(path.join(root, 'src', 'auth.js'), authSource);
  await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  const third = await app.call('memory_search', { query: 'verifyToken 登录失败', scope: SCOPE_A, semantic: false, limit: 5 });
  const recovered = third.value.hits.find(hit => hit.kind === 'note' && hit.id === noteId);
  assert.ok(recovered);
  assert.equal(recovered.staleRefs, undefined, 'restoring code clears the stale mark');
});

test('missing files and symbols report their own stale reasons', async (t) => {
  const app = await bootIsolated(t);
  const { root } = fixtureProject('missing');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  const note = await app.call('memory_write', {
    kind: 'note', scope: SCOPE_A,
    text: '入口文件 src/auth.js 里的 verifyToken 需要保留校验。',
  });
  unlinkSync(path.join(root, 'src', 'auth.js'));
  await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  const found = await app.call('memory_search', { query: 'verifyToken 校验', scope: SCOPE_A, semantic: false, limit: 5 });
  const hit = found.value.hits.find(item => item.kind === 'note' && item.id === note.value.id);
  assert.ok(hit?.staleRefs?.length);
  assert.ok(hit.staleRefs.some(ref => ref.reason === 'file-missing'));
  assert.ok(hit.staleRefs.some(ref => ref.reason === 'symbol-missing'));
});

test('global notes and unindexed projects are not bound; stale state is scope isolated', async (t) => {
  const app = await bootIsolated(t);
  const a = fixtureProject('iso-a');
  const b = fixtureProject('iso-b');
  t.after(() => rmSync(a.root, { recursive: true, force: true }));
  t.after(() => rmSync(b.root, { recursive: true, force: true }));
  await app.call('project_sync', { root: a.root, scope: SCOPE_A, ctags: false });
  await app.call('project_sync', { root: b.root, scope: SCOPE_B, ctags: false });

  const globalNote = await app.call('memory_write', { kind: 'note', scope: 'global', text: '全局规则里提到 src/auth.js 与 verifyToken 只是示例。' });
  const noteA = await app.call('memory_write', { kind: 'note', scope: SCOPE_A, text: 'A 项目排查 src/auth.js verifyToken 的入口。' });
  const noteB = await app.call('memory_write', { kind: 'note', scope: SCOPE_B, text: 'B 项目排查 src/auth.js verifyToken 的入口。' });

  let db = dbOf(app.home);
  const rows = db.prepare('SELECT owner_id, scope FROM memory_refs').all();
  db.close();
  assert.ok(!rows.some(row => row.owner_id === globalNote.value.id), 'global note must not bind');
  assert.ok(rows.filter(row => row.owner_id === noteA.value.id).every(row => row.scope === SCOPE_A));
  assert.ok(rows.filter(row => row.owner_id === noteB.value.id).every(row => row.scope === SCOPE_B));

  writeFileSync(path.join(a.root, 'src', 'auth.js'), 'export function verifyToken() { return false; }\n');
  await app.call('project_sync', { root: a.root, scope: SCOPE_A, ctags: false });

  const searchB = await app.call('memory_search', { query: 'verifyToken 排查', scope: SCOPE_B, semantic: false, limit: 5 });
  const hitB = searchB.value.hits.find(item => item.kind === 'note' && item.id === noteB.value.id);
  assert.ok(hitB);
  assert.equal(hitB.staleRefs, undefined, 'project A changes must not mark project B notes');

  // Unindexed project: binding is skipped silently.
  const unindexed = await app.call('memory_write', { kind: 'note', scope: 'proj:none#cccccc', text: '未建索引项目提到 src/auth.js。' });
  db = dbOf(app.home);
  const count = db.prepare("SELECT COUNT(*) AS n FROM memory_refs WHERE owner_id = ?").get(unindexed.value.id).n;
  db.close();
  assert.equal(count, 0);
});

test('OMNI_STALE_PENALTY=0 disables the score penalty but keeps staleRefs', async (t) => {
  const app = await bootIsolated(t);
  const { root } = fixtureProject('penalty');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  const note = await app.call('memory_write', { kind: 'note', scope: SCOPE_A, text: '排查 src/auth.js 的 verifyToken。' });
  const first = await app.call('memory_search', { query: 'verifyToken', scope: SCOPE_A, semantic: false, limit: 5 });
  const scoreBefore = first.value.hits.find(hit => hit.id === note.value.id).score;

  writeFileSync(path.join(root, 'src', 'auth.js'), 'export function verifyToken() { return null; }\n');
  await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  const previous = process.env.OMNI_STALE_PENALTY;
  process.env.OMNI_STALE_PENALTY = '0';
  t.after(() => {
    if (previous === undefined) delete process.env.OMNI_STALE_PENALTY;
    else process.env.OMNI_STALE_PENALTY = previous;
  });
  const second = await app.call('memory_search', { query: 'verifyToken', scope: SCOPE_A, semantic: false, limit: 5 });
  const hit = second.value.hits.find(item => item.id === note.value.id);
  assert.ok(hit.staleRefs?.length, 'staleRefs visible even when penalty is off');
  assert.ok(Math.abs(hit.score - scoreBefore) < 0.002, `score stays close: ${scoreBefore} vs ${hit.score}`);
});


test('amend rebinds references from the new revision text', async (t) => {
  const app = await bootIsolated(t);
  const { root } = fixtureProject('amend');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await app.call('project_sync', { root, scope: SCOPE_A, ctags: false });
  const note = await app.call('memory_write', { kind: 'note', scope: SCOPE_A, text: '初步结论：问题出在 src/auth.js。' });
  const amended = await app.call('memory_amend', { id: note.value.id, scope: 'all', text: '修订结论：问题出在 verifyToken 的前缀判断。' });
  let db = dbOf(app.home);
  const oldRefs = db.prepare("SELECT ref_key FROM memory_refs WHERE owner_id = ?").all(note.value.id);
  const newRefs = db.prepare("SELECT ref_key FROM memory_refs WHERE owner_id = ?").all(amended.value.id);
  db.close();
  assert.ok(oldRefs.length >= 1, 'old revision keeps its audit bindings');
  assert.ok(newRefs.some(row => row.ref_key === 'verifyToken'));
  assert.ok(!newRefs.some(row => row.ref_key === 'src/auth.js'), 'new revision only binds what it mentions');
});