// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.11-task-'));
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

const KEY_A = 'proj:alpha#aaaaaa';
const KEY_B = 'proj:beta#bbbbbb';
const dirA = path.join(home, 'alpha');
const dirB = path.join(home, 'beta');
mkdirSync(dirA, { recursive: true });
mkdirSync(dirB, { recursive: true });
writeFileSync(path.join(dirA, '.omni-project'), JSON.stringify({ key: KEY_A, name: 'alpha' }));
writeFileSync(path.join(dirB, '.omni-project'), JSON.stringify({ key: KEY_B, name: 'beta' }));

const call = async (booted, name, args = {}) => {
  const tool = booted.host.tools.get(name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool.execute(args, booted.toolContext);
};

test('memory_task start/update/get keeps a full handoff and merges incrementally', async (t) => {
  const booted = await bootHost({ workdir: dirA, sessionId: 'task-a', projectSource: '.omni-project' });
  t.after(() => booted.host.dispose?.());

  const started = await call(booted, 'memory_task', {
    action: 'start',
    title: '完成 4.11 任务连续性包',
    goal: '新会话一分钟恢复任务全貌',
    baselineCommit: 'abc1234',
    subtasks: [
      { id: 's1', description: '实现 memory_task' },
      { id: 's2', description: '注入 context 摘要', status: 'in_progress' },
    ],
    decisions: ['摘要上限 240 字'],
    blockers: ['等待全量回归'],
    nextAction: '补测试',
  });
  assert.match(started.taskId, /^task:/);
  assert.equal(started.scope, KEY_A);
  assert.equal(started.status, 'active');
  assert.equal(started.subtasks.length, 2);
  assert.equal(started.subtasks[0].status, 'pending');
  assert.deepEqual(started.decisions, ['摘要上限 240 字']);
  assert.equal(started.nextAction, '补测试');

  await new Promise(resolve => setTimeout(resolve, 5));
  const updated = await call(booted, 'memory_task', {
    action: 'update',
    taskId: started.taskId,
    subtasks: [
      { id: 's1', description: '实现 memory_task', status: 'completed', commit: 'def5678' },
      { id: 's3', description: '写发版说明' },
    ],
    decisions: ['摘要上限 240 字', '只增不减'],
    blockers: ['等待全量回归', '等待云主机同步'],
    nextAction: '写发版说明',
  });
  assert.equal(updated.title, '完成 4.11 任务连续性包', 'omitted fields stay unchanged');
  assert.equal(updated.goal, '新会话一分钟恢复任务全貌');
  assert.equal(updated.baselineCommit, 'abc1234');
  assert.equal(updated.status, 'active');
  assert.deepEqual(updated.subtasks.map(item => item.id), ['s1', 's2', 's3']);
  assert.equal(updated.subtasks[0].status, 'completed');
  assert.equal(updated.subtasks[0].commit, 'def5678');
  assert.equal(updated.subtasks[1].status, 'in_progress');
  assert.deepEqual(updated.decisions, ['摘要上限 240 字', '只增不减']);
  assert.deepEqual(updated.blockers, ['等待全量回归', '等待云主机同步']);
  assert.ok(updated.updatedAt >= started.updatedAt);
  assert.ok(updated.updatedAt > started.createdAt || updated.updatedAt === started.createdAt);

  const got = await call(booted, 'memory_task', { action: 'get', taskId: started.taskId });
  assert.deepEqual(got, updated);
  assert.equal(Array.isArray(got.subtasks), true);
  assert.equal(Array.isArray(got.decisions), true);
  assert.equal(Array.isArray(got.blockers), true);

  // Truly partial subtask update by id only changes supplied fields.
  const partial = await call(booted, 'memory_task', {
    action: 'update', taskId: started.taskId, subtasks: [{ id: 's2', status: 'completed' }],
  });
  assert.equal(partial.subtasks.find(item => item.id === 's2').description, '注入 context 摘要');
  assert.equal(partial.subtasks.find(item => item.id === 's2').status, 'completed');

  await assert.rejects(() => call(booted, 'memory_task', { action: 'start', title: '' }), /title/);
  await assert.rejects(() => call(booted, 'memory_task', { action: 'update', taskId: started.taskId, status: 'bogus' }), /status/);
  await assert.rejects(() => call(booted, 'memory_task', { action: 'get', taskId: 'task:missing' }), /not found/i);
  await assert.rejects(() => call(booted, 'memory_task', { action: 'start', title: 'x', scope: 'all' }), /all/);
});

test('memory_context injects the active task, stays under budget, isolates scopes, and is byte-identical without a task', async (t) => {
  const dir = path.join(home, 'context-project');
  mkdirSync(dir, { recursive: true });
  const key = 'proj:ctx-task#cccccc';
  writeFileSync(path.join(dir, '.omni-project'), JSON.stringify({ key, name: 'ctx-task' }));
  const booted = await bootHost({ workdir: dir, sessionId: 'task-ctx', projectSource: '.omni-project' });
  t.after(() => booted.host.dispose?.());

  await call(booted, 'memory_write', { kind: 'note', text: 'TaskContextKeyword 该项目的长期约定是结论必须附证据。' });
  const baseline = await call(booted, 'memory_context', { query: 'TaskContextKeyword 长期约定', semantic: false });
  assert.equal(baseline.text.includes('## 当前任务'), false);

  const started = await call(booted, 'memory_task', {
    action: 'start',
    title: '任务摘要注入测试',
    subtasks: [
      { id: 'a', description: '第一步', status: 'completed' },
      { id: 'b', description: '第二步' },
    ],
    decisions: ['先做安全审查'],
    nextAction: '继续实现并回归',
  });
  await call(booted, 'memory_task', {
    action: 'update', taskId: started.taskId, decisions: ['再加一条最近决策'], nextAction: '完成后推送 GitHub main',
  });

  const withTask = await call(booted, 'memory_context', { query: 'TaskContextKeyword 长期约定', semantic: false });
  assert.ok(withTask.text.includes('## 当前任务'));
  assert.ok(withTask.text.length <= 1800);
  const taskBlock = withTask.text.slice(withTask.text.indexOf('## 当前任务')).split('\n\n')[0];
  assert.ok(taskBlock.length <= 240, `task block ${taskBlock.length} exceeds 240`);
  assert.match(taskBlock, /标题：任务摘要注入测试/);
  assert.match(taskBlock, /进度 1\/2/);
  assert.match(taskBlock, /下一步：完成后推送 GitHub main/);
  assert.match(taskBlock, /最近决策：再加一条最近决策/);
  assert.equal(withTask.hits, baseline.hits, 'hits stay consistent when the task section fits');
  assert.ok(withTask.text.includes('- [note#'), 'normal hit lines remain present');

  // Another project must not see this task in context nor by taskId.
  const other = await bootHost({ workdir: dirB, sessionId: 'task-ctx-b', projectSource: '.omni-project' });
  t.after(() => other.host.dispose?.());
  const otherContext = await call(other, 'memory_context', { query: 'TaskContextKeyword', semantic: false });
  assert.equal(otherContext.text.includes('## 当前任务'), false);
  assert.equal(otherContext.text.includes('任务摘要注入测试'), false);
  await assert.rejects(() => call(other, 'memory_task', { action: 'get', taskId: started.taskId }), /not found/i);

  // Marking done removes the active task section.
  await call(booted, 'memory_task', { action: 'update', taskId: started.taskId, status: 'done' });
  const afterDone = await call(booted, 'memory_context', { query: 'TaskContextKeyword 长期约定', semantic: false });
  assert.equal(afterDone.text.includes('## 当前任务'), false);
  assert.equal(afterDone.text, baseline.text, 'no active task restores the exact baseline output');
});