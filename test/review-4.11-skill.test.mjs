// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.11-skill-'));
process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

const { bootHost } = await import('../hosts/shared/boot.mjs');

after(() => {
  try {
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch { /* Windows may hold the temp DB briefly; never fail a product test for cleanup */ }
});

const call = async (booted, name, args = {}) => {
  const tool = booted.host.tools.get(name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool.execute(args, booted.toolContext);
};

const SAMPLE_STRUCT = {
  trigger: 'Windows 测试 teardown 删除临时目录报 EBUSY 或 EPERM',
  whenNot: ['Linux 容器内权限不足导致的 EACCES'],
  steps: ['先调用 app.cleanup() 关闭 SQLite 连接', '再 rmSync 并带 maxRetries 重试'],
  boundaries: ['仅适用于测试进程内持有连接句柄的场景'],
  tests: ['node --test 连续运行两次无 EBUSY'],
};

test('skill write validation rejects malformed cards without storing them', async (t) => {
  const booted = await bootHost({ workdir: home, sessionId: 'skill-validation', projectSource: '.omni-project' });
  t.after(() => booted.host.dispose?.());

  const bad = [
    [{ kind: 'fact', subject: 'a', relation: 'b', object: 'c', subtype: 'skill', struct: SAMPLE_STRUCT }, /subtype is note-only|note-only/i],
    [{ kind: 'note', text: '只有 subtype 没有 struct 的经验。', subtype: 'skill' }, /requires struct/i],
    [{ kind: 'note', text: '普通笔记不允许带结构。', struct: SAMPLE_STRUCT }, /subtype=skill/i],
    [{ kind: 'note', text: '未知子类型必须被拒绝。', subtype: 'recipe' }, /subtype must be skill/i],
    [{ kind: 'note', text: '触发词超长。', subtype: 'skill', struct: { ...SAMPLE_STRUCT, trigger: '长'.repeat(201) } }, /trigger/i],
    [{ kind: 'note', text: '触发词为空。', subtype: 'skill', struct: { ...SAMPLE_STRUCT, trigger: '   ' } }, /trigger/i],
    [{ kind: 'note', text: '步骤为空。', subtype: 'skill', struct: { ...SAMPLE_STRUCT, steps: [] } }, /steps/i],
    [{ kind: 'note', text: '步骤超量。', subtype: 'skill', struct: { ...SAMPLE_STRUCT, steps: Array.from({ length: 11 }, (_, i) => `步骤${i}`) } }, /steps/i],
    [{ kind: 'note', text: '步骤含空串。', subtype: 'skill', struct: { ...SAMPLE_STRUCT, steps: ['ok', ' '] } }, /steps/i],
    [{ kind: 'note', text: '缺边界数组。', subtype: 'skill', struct: { trigger: 't', steps: ['s'] } }, /boundaries/i],
    [{ kind: 'note', text: '边界超量。', subtype: 'skill', struct: { ...SAMPLE_STRUCT, boundaries: Array.from({ length: 11 }, (_, i) => `边界${i}`) } }, /boundaries/i],
    [{ kind: 'note', text: '序列化超长。', subtype: 'skill', struct: { ...SAMPLE_STRUCT, boundaries: ['长'.repeat(9000)] } }, /too large|8000/i],
  ];
  for (const [args, pattern] of bad) {
    await assert.rejects(() => call(booted, 'memory_write', args), pattern);
  }
  const found = await call(booted, 'memory_search', { query: '触发词 步骤 边界 经验', subtype: 'skill', semantic: false });
  assert.equal(found.hits.length, 0, 'rejected writes must not leave skill rows behind');
});

test('a real skill card is stored, filtered, hydrated, and shown in context while a decoy note is not', async (t) => {
  const booted = await bootHost({ workdir: home, sessionId: 'skill-main', projectSource: '.omni-project' });
  t.after(() => booted.host.dispose?.());

  const decoy = await call(booted, 'memory_write', {
    kind: 'note',
    text: 'Windows 下删除临时目录可能报 EBUSY，记得先关掉占用它的程序。',
  });
  const written = await call(booted, 'memory_write', {
    kind: 'note',
    text: 'Windows 下测试清理临时目录报 EBUSY 时，先关闭 SQLite 连接再带重试删除。',
    subtype: 'skill',
    struct: SAMPLE_STRUCT,
    problemKey: 'ebusy: 删除临时目录失败',
    solutionStatus: 'verified',
    evidence: '连续两次定向测试通过',
  });
  assert.equal(written.kind, 'note');
  assert.equal(written.subtype, 'skill');

  // subtype filter returns only the skill; the decoy with nearly identical wording is excluded.
  const onlySkills = await call(booted, 'memory_search', { query: 'Windows 删除临时目录 EBUSY', subtype: 'skill', semantic: false, limit: 10 });
  assert.ok(onlySkills.hits.length >= 1);
  assert.ok(onlySkills.hits.every(hit => hit.kind === 'note' && hit.subtype === 'skill'));
  assert.equal(onlySkills.hits.some(hit => hit.id === decoy.id), false, 'decoy note must not appear under subtype=skill');
  const skillHit = onlySkills.hits.find(hit => hit.id === written.id);
  assert.equal(skillHit.trigger, SAMPLE_STRUCT.trigger);

  // Without the filter both are reachable; non-skill notes should not gain subtype fields.
  const unfiltered = await call(booted, 'memory_search', { query: 'Windows 删除临时目录 EBUSY', semantic: false, limit: 10 });
  assert.ok(unfiltered.hits.some(hit => hit.id === written.id));
  assert.ok(unfiltered.hits.some(hit => hit.id === decoy.id));
  const decoyHit = unfiltered.hits.find(hit => hit.id === decoy.id);
  assert.equal('subtype' in decoyHit, false);

  // memory_get returns the parsed struct only for skill notes.
  const got = await call(booted, 'memory_get', { items: [{ kind: 'note', id: written.id }, { kind: 'note', id: decoy.id }] });
  const skillItem = got.items.find(item => item.id === written.id);
  const decoyItem = got.items.find(item => item.id === decoy.id);
  assert.equal(skillItem.subtype, 'skill');
  assert.deepEqual(skillItem.struct, SAMPLE_STRUCT);
  assert.equal('struct' in decoyItem, false);

  // memory_context prefixes the skill with 【技能】+trigger, and does not prefix the decoy.
  const context = await call(booted, 'memory_context', { query: 'Windows 删除临时目录 EBUSY', semantic: false, limit: 10 });
  assert.ok(context.text.length <= 1800);
  assert.match(context.text, new RegExp(`- \\[note#${written.id}\\] 【技能】Windows 测试 teardown`));
  assert.doesNotMatch(context.text, new RegExp(`- \\[note#${decoy.id}\\] 【技能】`));
  assert.ok(context.text.includes(`[note#${decoy.id}]`), 'decoy remains a normal hit');
  const prefixStart = context.text.indexOf(`[note#${written.id}]`);
  const shownTrigger = context.text.slice(prefixStart).split('\n')[0];
  assert.ok(shownTrigger.length < 200, 'trigger in context is clipped to 60 chars');

  // Reusing a skill goes through the existing solution report loop.
  const reported = await call(booted, 'memory_solution_report', { id: written.id, outcome: 'success', evidence: '再次复用成功' });
  assert.equal(reported.solutionStatus, 'verified');
  assert.ok(reported.reuseCount >= 1);

  // Amending a skill card keeps its subtype and structured payload.
  const amended = await call(booted, 'memory_amend', { id: written.id, text: 'Windows 下测试清理临时目录报 EBUSY 时，先关闭 SQLite 连接再带重试删除；不要强删进程。', reason: '补充边界' });
  const amendedItem = (await call(booted, 'memory_get', { items: [{ kind: 'note', id: amended.id }] })).items[0];
  assert.equal(amendedItem.subtype, 'skill');
  assert.deepEqual(amendedItem.struct, SAMPLE_STRUCT);
});