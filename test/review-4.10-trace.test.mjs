// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.10-trace-'));
process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

const { bootHost } = await import('../hosts/shared/boot.mjs');
const REASONS = new Set(['problem-key', 'lexical', 'semantic', 'graph', 'event', 'profile', 'code', 'stale', 'contested']);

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

test('trace defaults off and only appears when requested', async () => {
  const booted = await bootHost({ workdir: home, sessionId: 'trace', projectSource: '.omni-project' });
  try {
    await call(booted, 'memory_write', { kind: 'note', text: 'TraceFixture 登录失败时先检查 verifyToken 的前缀判断。' });
    const plain = await call(booted, 'memory_context', { query: 'TraceFixture verifyToken', semantic: false });
    assert.equal('compileTrace' in plain, false, 'default call must not gain a compileTrace key');

    const traced = await call(booted, 'memory_context', { query: 'TraceFixture verifyToken', semantic: false, trace: true });
    assert.ok(traced.compileTrace, 'trace:true returns compileTrace');
    const trace = traced.compileTrace;
    assert.deepEqual(Object.keys(trace).sort(), ['budget', 'compileMs', 'droppedCount', 'included']);
    assert.equal(trace.budget.total, 1800);
    assert.equal(trace.budget.used, traced.text.length);
    assert.ok(trace.budget.used <= 1800);
    assert.equal(trace.included.length, traced.hits);
    assert.equal(trace.droppedCount, traced.hitsFound - traced.hits);
    assert.ok(trace.included.length > 0);
    for (const item of trace.included) {
      assert.equal(typeof item.kind, 'string');
      assert.equal(typeof item.id, 'number');
      assert.ok(REASONS.has(item.reason), `unexpected reason ${item.reason}`);
    }
    assert.ok(Number.isInteger(trace.compileMs) && trace.compileMs >= 0);

    const again = await call(booted, 'memory_context', { query: 'TraceFixture verifyToken', semantic: false, trace: true });
    assert.deepEqual(again.compileTrace.included.map(item => item.id), trace.included.map(item => item.id));
  } finally {
    booted.host.dispose?.();
  }
});

test('trace counts dropped hits when the budget hides some', async () => {
  const booted = await bootHost({ workdir: home, sessionId: 'trace-budget', projectSource: '.omni-project' });
  try {
    for (let index = 0; index < 10; index += 1) {
      const body = `TraceBudgetKeyword 第${index}条记录，排查步骤与边界说明${index}。`.repeat(10);
      await call(booted, 'memory_write', { kind: 'note', text: body });
    }
    const traced = await call(booted, 'memory_context', { query: 'TraceBudgetKeyword', limit: 10, semantic: false, trace: true });
    assert.ok(traced.hitsFound >= 5);
    assert.ok(traced.hits < traced.hitsFound, 'long hit lines must overflow the hit budget');
    assert.equal(traced.compileTrace.included.length, traced.hits);
    assert.equal(traced.compileTrace.droppedCount, traced.hitsFound - traced.hits);
    assert.equal(traced.compileTrace.budget.used, traced.text.length);
    assert.ok(traced.text.length <= 1800);
  } finally {
    booted.host.dispose?.();
  }
});