// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { boundedNumber } from '../lib/env.mjs';
import { classifyScope, noteDerivedFailure, semanticState } from '../lib/store.mjs';
import {
  describeTimeRange, localDateKey, localMs, normalizeTimeRange, parseEventAt, timeGroupKey,
} from '../lib/time-range.mjs';

test('local calendar days include a local 01:00 note on both window edges', () => {
  const at = new Date(2026, 0, 1, 1, 0, 0).getTime();
  const range = normalizeTimeRange({ from: '2026-01-01', to: '2026-01-01' });
  assert.equal(range.fromMs, new Date(2026, 0, 1, 0, 0, 0).getTime());
  assert.equal(range.toMs, new Date(2026, 0, 1, 23, 59, 59, 999).getTime());
  assert.ok(at >= range.fromMs && at <= range.toMs);
  assert.equal(parseEventAt('2026-01-01'), new Date(2026, 0, 1).getTime());
  assert.equal(localDateKey(at), '2026-01-01');
  assert.equal(timeGroupKey(at, 'day'), '2026-01-01');
  assert.match(describeTimeRange(range), /2026-01-01/);
  assert.equal(localMs(2026, 1, 1), new Date(2026, 0, 1).getTime());
});

test('local day windows survive month/year edges and reject impossible dates', () => {
  for (const [date, start, end] of [
    ['2026-02-28', [2026, 1, 28], [2026, 1, 28, 23, 59, 59, 999]],
    ['2026-12-31', [2026, 11, 31], [2026, 11, 31, 23, 59, 59, 999]],
    ['2027-01-01', [2026, 11, 32], [2027, 0, 1, 23, 59, 59, 999]],
  ]) {
    const range = normalizeTimeRange({ from: date, to: date });
    const expectedStart = new Date(...start).getTime();
    const expectedEnd = new Date(...end).getTime();
    assert.equal(range.fromMs, expectedStart, date);
    assert.equal(range.toMs, expectedEnd, date);
  }
  assert.throws(() => parseEventAt('2026-02-31'), /real date/);
});

test('a malformed day key never leaks NaN into a group label', () => {
  assert.equal(localDateKey(Number.NaN), '1970-01-01');
  assert.equal(timeGroupKey(Number.NaN, 'month'), '1970-01');
});

test('UNC and single-segment POSIX paths count as project signals', () => {
  for (const text of [
    '这个偏好放在 \\\\server\\share\\notes',
    '\\\\abc\\mod\\notes',
    '看一下 /tmp',
    '改一下 D:/x',
  ]) {
    assert.equal(classifyScope(text, 'proj:demo').scope, 'proj:demo', text);
  }
});

test('derived-index failures have their own bounded status field', () => {
  const db = new DatabaseSync(':memory:');
  const store = { db };
  try {
    noteDerivedFailure(store, 'vector', new Error('x'.repeat(5000)));
    const state = semanticState(store);
    assert.equal(state.derivedFailureCount, 1);
    assert.ok(state.derivedLastError.length <= 2000);
    assert.equal(state.lastError, '', 'semantic worker error must not be overwritten');
    noteDerivedFailure(store, 'fts', new Error('disk full'));
    assert.equal(state.derivedFailureCount, 2);
    assert.match(state.derivedLastError, /^fts: disk full$/);
  } finally {
    db.close();
  }
});

test('fractional environment values are bounded without integer truncation', () => {
  assert.equal(boundedNumber('abc', 0.3, 0.1, 1), 0.3);
  assert.equal(boundedNumber('0', 0.3, 0.1, 1), 0.1);
  assert.equal(boundedNumber('0.55', 0.3, 0.1, 1), 0.55);
});
