// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.10-context-'));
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

test('memory_context marks stale hits and keeps the 1800-char budget', async () => {
  const key = 'proj:ctxrefs#aaaaaa';
  const root = path.join(home, 'ctx-project');
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, '.omni-project'), JSON.stringify({ key, name: 'ctx-project' }));
  writeFileSync(path.join(root, 'src', 'auth.js'), "export function verifyToken(token) {\n  return String(token).startsWith('ok');\n}\n");

  const booted = await bootHost({ workdir: root, sessionId: 'ctxrefs', projectSource: '.omni-project' });
  try {
    const sync = await call(booted, 'project_sync', { root, ctags: false });
    assert.equal(sync.ok, true);
    await call(booted, 'memory_write', {
      kind: 'note',
      text: '登录故障排查：src/auth.js 的 verifyToken 是入口，先看前缀判断。',
    });

    const fresh = await call(booted, 'memory_context', { query: '登录 verifyToken 故障', semantic: false });
    assert.ok(fresh.text.length <= 1800);
    assert.ok(fresh.hits >= 1);
    assert.doesNotMatch(fresh.text, /源码已变/);

    writeFileSync(path.join(root, 'src', 'auth.js'), 'export function verifyToken() { return 0; }\n');
    await call(booted, 'project_sync', { root, ctags: false });
    const stale = await call(booted, 'memory_context', { query: '登录 verifyToken 故障', semantic: false });
    assert.ok(stale.text.length <= 1800, `context text ${stale.text.length} exceeds 1800`);
    assert.match(stale.text, /源码已变/);
    assert.ok(stale.hits >= 1);
  } finally {
    booted.host.dispose?.();
  }
});