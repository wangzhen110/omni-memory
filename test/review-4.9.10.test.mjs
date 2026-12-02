// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Review 4.9.10 regressions:
 * OM-20 long project keys must not crowd out hit text or the mismatch notice;
 * OM-21 a nested Git checkout must not validate a parent project against the child root.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.9.10-'));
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

const makeProject = (name, key, payload = null) => {
  const dir = path.join(home, name);
  mkdirSync(dir, { recursive: true });
  if (key || payload !== null) {
    writeFileSync(path.join(dir, '.omni-project'), payload ?? JSON.stringify({ key, name }));
  }
  return dir;
};

test('OM-20: a long cwd project key leaves the hit body and mismatch notice visible', async () => {
  const keyA = 'proj:om20-a#aaaaaa';
  const longKey = `proj:${'b'.repeat(1770)}#abcdef`;
  const dirA = makeProject('om20-a', keyA);
  const dirB = makeProject('om20-b', longKey);
  const dirC = makeProject('om20-c', 'proj:om20-c#cccccc');

  const booted = await bootHost({ workdir: dirA, sessionId: 'om20', projectSource: '.omni-project' });
  try {
    await call(booted, 'memory_write', {
      kind: 'note',
      text: 'BUDGET_FIXTURE evidence should remain visible',
    });

    const plain = await call(booted, 'memory_context', {
      scope: keyA, query: 'BUDGET_FIXTURE', semantic: false,
    });
    assert.equal(plain.hits, 1, 'the baseline query must show the only hit');
    assert.match(plain.text, /BUDGET_FIXTURE evidence should remain visible/);

    const mismatch = await call(booted, 'memory_context', {
      scope: keyA, cwd: dirB, query: 'BUDGET_FIXTURE', semantic: false,
    });
    assert.ok(mismatch.text.length <= 1800, `context text must stay within budget, got ${mismatch.text.length}`);
    assert.match(mismatch.text, /项目键不一致/);
    assert.match(mismatch.text, /未用于代码校验/);
    assert.match(mismatch.text, /BUDGET_FIXTURE evidence should remain visible/);
    assert.equal(mismatch.hits, 1);
    assert.equal(mismatch.hitsFound, 1);
    assert.equal(mismatch.project, null);
    assert.ok(mismatch.text.length < 1800 - 10, 'the long key must not consume the whole 1800-char ceiling');

    const shortMismatch = await call(booted, 'memory_context', {
      scope: keyA, cwd: dirC, query: 'BUDGET_FIXTURE', semantic: false,
    });
    assert.match(shortMismatch.text, /项目键不一致/);
    assert.match(shortMismatch.text, /BUDGET_FIXTURE evidence should remain visible/);
    assert.equal(shortMismatch.hits, 1);
    assert.equal(shortMismatch.project, null);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-21: a nested Git checkout does not validate a parent project against the child root', async () => {
  const parentKey = 'proj:om21-parent#abcdef';
  const parent = makeProject('om21-parent', parentKey);
  writeFileSync(path.join(parent, 'fixture.mjs'), 'export const scopeProbe = 1;\n');
  const child = path.join(parent, 'child');
  mkdirSync(path.join(child, '.git'), { recursive: true });
  writeFileSync(path.join(child, '.omni-project'), '{broken json');

  const booted = await bootHost({ workdir: parent, sessionId: 'om21', projectSource: '.omni-project' });
  try {
    await call(booted, 'project_sync', { root: parent, ctags: false });

    const base = await call(booted, 'memory_context', {
      cwd: parent, query: 'scopeProbe', semantic: false,
    });
    assert.equal(base.scope, parentKey);
    assert.equal(base.project?.stale, 0);
    assert.match(base.scopeSource, /\.omni-project/);

    const nested = await call(booted, 'memory_context', {
      cwd: child, query: 'scopeProbe', semantic: false,
    });
    assert.equal(nested.scope, parentKey, 'a valid parent identity must win over the child Git root');
    assert.equal(nested.project?.stale, 0, 'the parent checkout is unchanged; the child root must not be used');
    assert.match(nested.scopeSource, /\.omni-project/);
    assert.doesNotMatch(nested.scopeSource, /\.git 根/);

    const both = await call(booted, 'memory_context', {
      scope: parentKey, cwd: child, query: 'scopeProbe', semantic: false,
    });
    assert.equal(both.scope, parentKey);
    assert.equal(both.project?.stale, 0);
    assert.match(both.scopeSource, /\.omni-project/);
    assert.doesNotMatch(both.scopeSource, /不一致/);

    const standalone = path.join(home, 'om21-standalone');
    mkdirSync(path.join(standalone, '.git'), { recursive: true });
    writeFileSync(path.join(standalone, '.omni-project'), '{broken json');
    const independent = await call(booted, 'memory_context', {
      cwd: standalone, query: 'scopeProbe', semantic: false,
    });
    assert.notEqual(independent.scope, 'global');
    assert.match(independent.scope, /^proj:.+#[a-f0-9]{6}$/);
    assert.match(independent.scopeSource, /\.git 根/);
  } finally {
    booted.host.dispose?.();
  }
});
