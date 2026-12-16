// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { createProtocol } from '../hosts/mcp/server.mjs';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.11-annotations-'));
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

const READ_ONLY = [
  'memory_search', 'memory_get', 'memory_profile', 'memory_timeline',
  'memory_dream_proposals', 'project_status', 'project_search', 'project_context',
  'project_impact', 'memory_context', 'memory_rules',
];
const DESTRUCTIVE = [
  'memory_forget', 'memory_compact', 'memory_dream_replace', 'memory_dream_rollback',
  'memory_import', 'memory_restore', 'memory_amend', 'memory_consolidate',
];

test('all 31 tools carry valid MCP annotations and riskLevel', async (t) => {
  const booted = await bootHost({ workdir: home, sessionId: 'annotations', projectSource: '.omni-project' });
  t.after(() => booted.host.dispose?.());
  const tools = booted.host.tools.list();
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  assert.equal(tools.length, 31, `expected 31 tools, got ${tools.length}`);
  for (const tool of tools) {
    const ann = tool.annotations;
    assert.ok(ann && typeof ann === 'object', `${tool.name} is missing annotations`);
    for (const key of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
      assert.equal(typeof ann[key], 'boolean', `${tool.name}.annotations.${key} must be boolean`);
    }
    assert.equal(ann.openWorldHint, false, `${tool.name} must stay local-only`);
    assert.ok(['L0', 'L1', 'L2'].includes(tool.riskLevel), `${tool.name} has invalid riskLevel ${tool.riskLevel}`);
    if (tool.riskLevel === 'L0') assert.equal(ann.readOnlyHint, true, `${tool.name} is L0 and must be readOnlyHint`);
    if (ann.destructiveHint === true) {
      assert.equal(DESTRUCTIVE.includes(tool.name), true, `${tool.name} must not be marked destructive`);
      assert.equal(tool.riskLevel, 'L2', `${tool.name} destructive tool must be L2`);
    }
  }
  for (const name of READ_ONLY) {
    const tool = byName.get(name);
    assert.ok(tool, `missing ${name}`);
    assert.equal(tool.riskLevel, 'L0', `${name} should be L0`);
    assert.equal(tool.annotations.readOnlyHint, true, `${name} should be readOnlyHint`);
    assert.equal(tool.annotations.destructiveHint, false, `${name} should not be destructive`);
  }
  for (const name of DESTRUCTIVE) {
    assert.equal(byName.get(name).annotations.destructiveHint, true, `${name} should be destructiveHint`);
    assert.equal(byName.get(name).riskLevel, 'L2', `${name} should be L2`);
  }
  for (const name of ['project_sync', 'memory_reindex', 'memory_export']) {
    assert.equal(byName.get(name).riskLevel, 'L1', `${name} should be L1`);
    assert.equal(byName.get(name).annotations.readOnlyHint, false, `${name} touches disk and is not read-only`);
    assert.equal(byName.get(name).annotations.destructiveHint, false, `${name} should not be destructive`);
  }
  // Memory candidate includes accept/reject writes despite its list action.
  assert.equal(byName.get('memory_candidate').annotations.readOnlyHint, false);
});

test('MCP tools/list passes annotations through to clients', async (t) => {
  const booted = await bootHost({ workdir: home, sessionId: 'annotations-mcp', projectSource: '.omni-project' });
  t.after(() => booted.host.dispose?.());
  const protocol = createProtocol({
    host: booted.host,
    toolContext: booted.toolContext,
    serverInfo: { name: 'omni-memory', version: 'test' },
  });
  const response = await protocol.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  const listed = response.result.tools;
  assert.equal(listed.length, 31);
  const search = listed.find(tool => tool.name === 'memory_search');
  assert.deepEqual(search.annotations, {
    readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
  });
  const forget = listed.find(tool => tool.name === 'memory_forget');
  assert.equal(forget.annotations.destructiveHint, true);
  for (const tool of listed) {
    assert.ok(tool.annotations, `${tool.name} annotations missing from tools/list`);
  }
});