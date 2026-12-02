// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

// OM-03 negative control: if the fixture expects evidence the store does not
// contain, the product gate must exit non-zero instead of printing OK.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const script = path.join(root, 'scripts', 'check-product-retrieval.mjs');

test('product gate: a deliberately wrong evidence expectation fails', () => {
  const result = spawnSync(process.execPath, [script, '--expect-mismatch'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0, 'the gate must not pass when expected evidence is absent');
  assert.match(result.stderr, /deliberate wrong evidence/);
});

test('product gate: ranked filler cannot satisfy the hydrated-event assertion', () => {
  const result = spawnSync(process.execPath, [script, '--expect-ranked-only'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0, 'ranked-only hits must fail the event-hydration assertion');
  assert.match(result.stderr, /hybrid must return a hydrated event hit/);
});
