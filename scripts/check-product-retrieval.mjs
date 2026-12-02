#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Product-entry retrieval regression (review OM-03).
 *
 * Unlike the LoCoMo harness, this uses a tiny, distributable Chinese corpus and
 * calls the same `memory_search` / `memory_context` tools a host calls. It needs
 * no model API key and no downloaded dataset, so `npm run check` can run it on a
 * clean checkout. The assertions cover the four cases that drifted in 4.9.6:
 * same-name projects, exact problemKey, event time, and source original text.
 *
 * Metrics are printed as `product-gate ...` lines so the product path and the
 * offline LoCoMo numbers stay visibly separate in CI logs.
 */

import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const home = mkdtempSync(path.join(tmpdir(), 'omni-product-gate-'));
const workspaces = path.join(home, 'workspaces');
const projectA = path.join(workspaces, 'a', '同名项目');
const projectB = path.join(workspaces, 'b', '同名项目');
const keyA = 'proj:同名项目#aaaaaa';
const keyB = 'proj:同名项目#bbbbbb';

process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

for (const dir of [projectA, projectB]) mkdirSync(dir, { recursive: true });
writeFileSync(path.join(projectA, '.omni-project'), JSON.stringify({ key: keyA, name: '同名项目 A' }));
writeFileSync(path.join(projectB, '.omni-project'), JSON.stringify({ key: keyB, name: '同名项目 B' }));

const { bootHost } = await import('../hosts/shared/boot.mjs');
const booted = await bootHost({ workdir: projectA, sessionId: 'product-gate', projectSource: '.omni-project' });
const call = async (name, args = {}) => {
  const def = booted.host.tools.get(name);
  if (!def) throw new Error(`missing tool ${name}`);
  return def.execute(args, booted.toolContext);
};
const textOf = value => String(value?.text ?? '');

/**
 * A hybrid hit must come from the event branch and be hydrated from its owner.
 * A ranked row that happens to contain the same words is not enough: allowing
 * that made the gate green even when event hydration was broken (OM-11).
 */
function assertHydratedEvent(hits, expectedOwnerId, expectedSource) {
  const hydrated = (hits ?? []).find(hit =>
    hit.kind === 'event' && String(hit.text ?? '').includes('BLUE-7788'));
  assert.ok(hydrated, 'hybrid must return a hydrated event hit, not only a ranked fallback');
  assert.equal(hydrated.hydrated, true, 'the event hit must carry hydrated=true');
  assert.equal(hydrated.ownerKind, 'note', 'the hydrated event must point at its note owner');
  assert.equal(hydrated.ownerId, expectedOwnerId, 'the hydrated event must point at the signing note');
  assert.equal(hydrated.source, expectedSource, 'event source provenance must survive hydration');
  return hydrated;
}

const started = Date.now();
try {
  // A deliberately large profile and persona: both must yield to the task hit.
  const longRule = '用户长期规则：所有交付必须先核对证据，再给结论，不得凭记忆下判断。\n';
  await call('memory_write', {
    kind: 'note', scope: 'global', importance: 1,
    text: longRule.repeat(30), source: 'fixture/product-profile',
  });
  await call('memory_persona', {
    action: 'set',
    values: { 长期规则: '用户要求先核对证据再回答。'.repeat(55) },
  });

  const globalNote = await call('memory_write', {
    kind: 'note', scope: 'global',
    text: '全局规则：蓝鲸计划必须先审批，再执行。',
    source: 'fixture/global-rule',
  });
  assert.ok(globalNote.id > 0);

  await call('memory_write', {
    kind: 'note', scope: keyA,
    text: '同名项目 A 的私有结论：蓝鲸计划采用甲方案。',
    source: 'fixture/project-a',
  });
  await call('memory_write', {
    kind: 'note', scope: keyB,
    text: '同名项目 B 的私有结论：蓝鲸计划采用乙方案。',
    source: 'fixture/project-b',
  });

  const fingerprint = await call('memory_write', {
    kind: 'note', scope: keyB, importance: 0.9,
    problemKey: '蓝鲸启动失败',
    solutionStatus: 'verified',
    text: '蓝鲸启动失败：先检查 7788 端口占用，再重启服务。',
    source: 'fixture/blue-runbook',
  });
  await call('memory_write', {
    kind: 'note', scope: keyB,
    problemKey: '蓝鲸启动失败-旧尝试',
    text: '蓝鲸启动失败的历史尝试：直接重启即可。',
    source: 'fixture/blue-old',
  });

  const sourceNote = await call('memory_write', {
    kind: 'note', scope: keyB, importance: 0.8,
    text: '蓝鲸计划原始证据：合同编号 BLUE-7788，交付日期 2023-06-01。',
    source: 'fixture/blue-contract.md',
  });
  const signingNote = await call('memory_write', {
    kind: 'note', scope: keyB, importance: 0.9,
    text: '2023年6月1日，蓝鲸计划合同签署，合同编号 BLUE-7788。',
    source: 'fixture/blue-signing',
  });
  await call('memory_write', {
    kind: 'note', scope: keyB,
    text: '2023年5月8日，蓝鲸计划在北京启动。',
    source: 'fixture/blue-launch',
  });

  const crossProject = await call('memory_search', {
    query: '蓝鲸计划 私有结论', scope: keyB, semantic: false, limit: 10,
  });
  const crossHits = crossProject.hits ?? [];
  assert.ok(crossHits.some(hit => hit.id && String(hit.text).includes('乙方案')),
    'project B must see its own note');
  assert.ok(!crossHits.some(hit => String(hit.text).includes('甲方案')),
    'project B must not see the same-name project A note');

  const exact = await call('memory_search', {
    query: '蓝鲸启动失败', problemKey: '蓝鲸启动失败', scope: keyB, semantic: false, limit: 10,
  });
  assert.equal(exact.hits?.[0]?.id, fingerprint.id,
    'an exact problemKey must win even when a similar note exists');

  const events = await call('memory_search', {
    query: '蓝鲸计划 启动', mode: 'events', scope: keyB, semantic: false, limit: 10,
  });
  const eventHit = (events.hits ?? []).find(hit => String(hit.text ?? hit.what ?? '').includes('蓝鲸计划'));
  assert.ok(eventHit, 'event search must return the launch event');
  assert.equal(eventHit.date, '2023-05-08', 'event time must be the date in the source text, not the write date');

  const hybrid = await call('memory_search', {
    query: 'BLUE-7788 合同编号', mode: 'hybrid', scope: keyB, semantic: false, limit: 10,
  });
  const hydrated = assertHydratedEvent(hybrid.hits, signingNote.id, 'fixture/blue-signing');
  assert.ok((hybrid.hydratedEventHits ?? 0) >= 1, 'hybrid must report at least one hydrated event');
  if (process.argv.includes('--expect-ranked-only')) {
    // Negative control: emulate a broken event branch by keeping only the ranked
    // filler. The same assertion must reject it instead of silently passing.
    assertHydratedEvent((hybrid.hits ?? []).filter(hit => hit.kind !== 'event'), signingNote.id, 'fixture/blue-signing');
  }

  const context = await call('memory_context', {
    query: 'BLUE-7788 合同编号', scope: keyB, semantic: false,
  });
  assert.equal(context.scope, keyB);
  assert.ok(context.hits >= 1, `long profile must not crowd out the hit (got ${context.hits})`);
  assert.ok(textOf(context).includes('BLUE-7788'), 'context must visibly contain the task evidence');
  assert.ok(textOf(context).length <= 1800, `context must stay within its ceiling (got ${textOf(context).length})`);
  assert.ok(textOf(context).includes('展示 1 条') || textOf(context).includes('展示 2 条'),
    'context must state how many hits are actually visible');
  if (process.argv.includes('--expect-mismatch')) {
    assert.ok(textOf(context).includes('BLUE-0000'),
      'deliberate wrong evidence must fail the product gate');
  }

  const elapsed = Date.now() - started;
  console.log(`product-gate cross-project first=${crossHits[0]?.id ?? 'none'} hits=${crossHits.length}`);
  console.log(`product-gate problemKey first=${exact.hits?.[0]?.id ?? 'none'} expected=${fingerprint.id}`);
  console.log(`product-gate event date=${eventHit.date} source=${eventHit.source ?? 'none'}`);
  console.log(`product-gate hydrated id=${hydrated.id} source=${hydrated.source}`);
  console.log(`product-gate context hits=${context.hits}/${context.hitsFound} chars=${textOf(context).length} elapsed=${elapsed}ms`);
  console.log(`product-gate sourceNote=${sourceNote.id} gestures=ok`);
  console.log('product-gate OK');
} finally {
  try { booted.host.dispose(); } catch { /* best effort */ }
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
