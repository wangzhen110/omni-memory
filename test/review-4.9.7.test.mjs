// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Review 4.9.7 regressions: OM-07 (global must not inherit the startup project's
 * code packet), OM-08 (cwd must use real project identity), OM-09 (long scope
 * labels must not hide hits or lie about visibility), and OM-10 (all public
 * event/enumerate/get paths apply the legacy NUL prefix rule).
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.9.7-'));
process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

const { bootHost } = await import('../hosts/shared/boot.mjs');
const { openStore } = await import('../index.js');

after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const call = async (booted, name, args = {}) => {
  const tool = booted.host.tools.get(name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool.execute(args, booted.toolContext);
};

const makeProject = (name, key) => {
  const dir = path.join(home, name);
  mkdirSync(dir, { recursive: true });
  if (key) writeFileSync(path.join(dir, '.omni-project'), JSON.stringify({ key, name }));
  return dir;
};

test('OM-07: an explicit global context never includes the startup project code packet', async () => {
  const key = 'proj:om07#aaaaaa';
  const dir = makeProject('om07', key);
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'src', 'auth.js'), 'export function projectOnlyNumber() { return 42; }\n');
  const booted = await bootHost({ workdir: dir, sessionId: 'om07', projectSource: '.omni-project' });
  try {
    await call(booted, 'project_sync', { root: dir, ctags: false });
    const global = await call(booted, 'memory_context', {
      scope: 'global', query: 'projectOnlyNumber', semantic: false,
    });
    assert.equal(global.scope, 'global');
    assert.equal(global.project, null, 'global must not report a project packet');
    assert.doesNotMatch(global.text, /项目代码索引|projectOnlyNumber|code:src\/auth\.js/);

    const project = await call(booted, 'memory_context', {
      scope: key, query: 'projectOnlyNumber', semantic: false,
    });
    assert.equal(project.scope, key);
    assert.match(project.text, /项目代码索引/);
    assert.match(project.text, /projectOnlyNumber/);
    assert.ok(project.project && project.project.chars > 0);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-08: cwd resolution reuses project-root detection and falls back to global', async () => {
  const identityKey = 'proj:om08#bbbbbb';
  const identityDir = makeProject('om08-identity', identityKey);
  const bare = path.join(home, 'om08-bare');
  mkdirSync(bare, { recursive: true });
  const repo = path.join(home, 'om08-repo');
  mkdirSync(path.join(repo, 'src'), { recursive: true });
  mkdirSync(path.join(repo, '.git'), { recursive: true });
  const booted = await bootHost({ workdir: identityDir, sessionId: 'om08', projectSource: '.omni-project' });
  try {
    const ordinary = await call(booted, 'memory_context', {
      cwd: bare, query: '任何任务', semantic: false,
    });
    assert.equal(ordinary.scope, 'global');
    assert.match(ordinary.scopeSource, /cwd 未识别项目，回退 global/);

    const missing = await call(booted, 'memory_context', {
      cwd: path.join(home, 'om08-missing', 'deep'), query: '任何任务', semantic: false,
    });
    assert.equal(missing.scope, 'global');
    assert.match(missing.scopeSource, /cwd 未识别项目，回退 global/);

    const identity = await call(booted, 'memory_context', {
      cwd: identityDir, query: '任何任务', semantic: false,
    });
    assert.equal(identity.scope, identityKey);
    assert.match(identity.scopeSource, /\.omni-project/);

    const repoSubdir = await call(booted, 'memory_context', {
      cwd: path.join(repo, 'src'), query: '任何任务', semantic: false,
    });
    assert.match(repoSubdir.scope, /^proj:/);
    assert.match(repoSubdir.scopeSource, /\.git 根/);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-09: a very long scope label is bounded and does not hide its visible hit', async () => {
  const key = `proj:${'A'.repeat(1760)}#abcdef`;
  const dir = makeProject('om09', key);
  const booted = await bootHost({ workdir: dir, sessionId: 'om09', projectSource: '.omni-project' });
  try {
    const written = await call(booted, 'memory_write', {
      kind: 'note', text: 'LONGSCOPEMARKER 长范围正文必须仍然可见。', source: 'fixture/om09',
    });
    assert.ok(written.id > 0);
    const context = await call(booted, 'memory_context', {
      scope: key, query: 'LONGSCOPEMARKER', semantic: false,
    });
    assert.equal(context.scope, key);
    assert.equal(context.hitsFound, 1);
    assert.equal(context.hits, 1, 'the hit must remain visible after final assembly');
    assert.ok(context.text.length <= 1800, `context length ${context.text.length}`);
    assert.match(context.text, /LONGSCOPEMARKER/, `len=${context.text.length} hits=${context.hits} found=${context.hitsFound}`);
    assert.match(context.text, /展示 1 条/);
    assert.match(context.text, /…/);
    assert.match(context.text, /#abcdef/);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-10: ranked, hybrid, events hydrate, enumerate and get all hide a legacy NUL suffix', async () => {
  const key = 'proj:om10#cccccc';
  const dir = makeProject('om10', key);
  const booted = await bootHost({ workdir: dir, sessionId: 'om10', projectSource: '.omni-project' });
  try {
    const prefix = '2023年5月8日，蓝鲸计划启动，合同编号 BLUE-7788。';
    const suffix = '不应出现的后缀';
    const written = await call(booted, 'memory_write', {
      kind: 'note', text: prefix, source: 'fixture/om10',
    });
    const rawText = `${prefix}\u0000${suffix}`;
    openStore().db.prepare('UPDATE notes SET text = ? WHERE id = ?').run(rawText, written.id);

    const ranked = await call(booted, 'memory_search', {
      query: '蓝鲸计划 合同编号', scope: key, semantic: false, limit: 10,
    });
    const rankedHit = (ranked.hits ?? []).find(hit => hit.id === written.id);
    assert.ok(rankedHit);
    assert.ok(String(rankedHit.text).includes(prefix));
    assert.ok(!String(rankedHit.text).includes(suffix));
    assert.ok(!String(rankedHit.snippet ?? '').includes(suffix));

    const hybrid = await call(booted, 'memory_search', {
      query: '蓝鲸计划 合同编号', mode: 'hybrid', scope: key, semantic: false, limit: 10,
    });
    const hybridHit = (hybrid.hits ?? []).find(hit => hit.id === written.id && hit.kind === 'event');
    assert.ok(hybridHit, 'the event branch must return the hydrated event');
    assert.ok(String(hybridHit.text).includes(prefix));
    assert.ok(!String(hybridHit.text).includes(suffix));

    const events = await call(booted, 'memory_search', {
      query: '蓝鲸计划 合同编号', mode: 'events', hydrate: true, scope: key, semantic: false, limit: 10,
    });
    const eventHit = (events.hits ?? []).find(hit => hit.id === written.id);
    assert.ok(eventHit, 'events mode must return the event');
    assert.ok(String(eventHit.text).includes(prefix));
    assert.ok(!String(eventHit.text).includes(suffix));

    const enumerated = await call(booted, 'memory_search', {
      mode: 'enumerate', scope: key, timeRange: { from: '2023-05-01', to: '2023-05-31' }, limit: 10,
    });
    const enumerateHits = (enumerated.groups ?? []).flatMap(group => group.hits ?? []);
    const enumerateHit = enumerateHits.find(hit => hit.id === written.id);
    assert.ok(enumerateHit, 'enumerate must return the note');
    assert.ok(String(enumerateHit.text).includes(prefix));
    assert.ok(!String(enumerateHit.text).includes(suffix));

    const loaded = await call(booted, 'memory_get', {
      items: [{ kind: 'note', id: written.id }], scope: key,
    });
    const got = (loaded.items ?? []).find(item => item.id === written.id);
    assert.ok(got);
    assert.ok(String(got.text).includes(prefix));
    assert.ok(!String(got.text).includes(suffix));

    const rawHex = openStore().db.prepare('SELECT hex(text) AS hex FROM notes WHERE id = ?').get(written.id).hex;
    assert.equal(rawHex.toLowerCase(), Buffer.from(rawText, 'utf8').toString('hex'), 'the original bytes must stay on disk');
    assert.match(rawHex, /00/i);
  } finally {
    booted.host.dispose?.();
  }
});
