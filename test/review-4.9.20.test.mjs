// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const TIME_RANGE = pathToFileURL(path.join(ROOT, 'lib', 'time-range.mjs')).href;
const HELPERS = pathToFileURL(path.join(ROOT, 'test', 'helpers.mjs')).href;

function runNode(source, timezone) {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
    env: { ...process.env, TZ: timezone },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(String(result.stdout).trim().split('\n').at(-1));
}

test('1900/2199 date edges survive UTC+8 and UTC-5 local calendars', () => {
  const source = `
    import { parseEventAt, normalizeTimeRange } from ${JSON.stringify(TIME_RANGE)};
    const start = parseEventAt('1900-01-01');
    const range = normalizeTimeRange({ to: '2199-12-31' });
    let outOfRangeRejected = false;
    try { parseEventAt('2200-01-01'); } catch { outOfRangeRejected = true; }
    const startDate = new Date(start);
    console.log(JSON.stringify({
      start,
      startLocal: [startDate.getFullYear(), startDate.getMonth() + 1, startDate.getDate()],
      toMs: range.toMs,
      outOfRangeRejected,
    }));
  `;
  for (const timezone of ['Asia/Shanghai', 'America/New_York']) {
    const result = runNode(source, timezone);
    assert.ok(Number.isFinite(result.start), `${timezone}: 1900-01-01 must parse`);
    assert.deepEqual(result.startLocal, [1900, 1, 1], `${timezone}: start keeps the local date`);
    assert.ok(Number.isFinite(result.toMs), `${timezone}: 2199-12-31 must have an inclusive end`);
    assert.equal(result.outOfRangeRejected, true, `${timezone}: 2200-01-01 must still be rejected`);
  }
});

test('memory_timeline and memory_search render and filter a local 01:00 note', () => {
  const source = `
    import { DatabaseSync } from 'node:sqlite';
    import path from 'node:path';
    import { boot } from ${JSON.stringify(HELPERS)};
    const app = await boot();
    try {
      const at = new Date(2026, 0, 1, 1, 0, 0).getTime();
      const written = await app.call('memory_write', {
        kind: 'note', text: '时区边界笔记 2026-01-01 凌晨一点', eventAt: '2026-01-01',
      });
      const db = new DatabaseSync(path.join(app.home, 'memory', 'omni.db'));
      try {
        db.prepare('UPDATE notes SET ts = ?, event_at = ? WHERE id = ?').run(at, at, written.value.id);
      } finally {
        db.close();
      }
      const timeline = await app.call('memory_timeline', { entity: '时区边界', scope: 'all' });
      const search = await app.call('memory_search', {
        query: '时区边界', scope: 'all', timeRange: { from: '2026-01-01', to: '2026-01-01' },
      });
      console.log(JSON.stringify({
        text: timeline.text,
        groups: search.value.groups?.length ?? 0,
        hits: (search.value.groups ?? []).reduce((sum, group) => sum + group.hits.length, 0),
        firstLabel: search.value.groups?.[0]?.label ?? null,
      }));
    } finally {
      app.cleanup();
    }
  `;
  const result = runNode(source, 'Asia/Shanghai');
  assert.match(result.text, /2026-01-01/, 'timeline must render the local calendar day');
  assert.doesNotMatch(result.text, /2025-12-31/);
  assert.ok(result.hits >= 1, 'the local 01:00 note must fall inside its local day window');
  assert.match(String(result.firstLabel ?? ''), /2026-01-01/, 'the enumerate group must use the local day');
});

test('the release wrapper refuses to sign when the release gate fails', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-release-gate-'));
  try {
    const result = spawnSync(process.execPath, [
      path.join(ROOT, 'scripts', 'publish-release.mjs'),
      '--dir', dir, '--version', '9.9.9', '--skip-upload',
    ], { cwd: ROOT, encoding: 'utf8', timeout: 120_000, windowsHide: true });
    assert.equal(result.status, 1);
    assert.match(`${result.stdout}${result.stderr}`, /\[publish\] release gate/);
    assert.equal(existsSync(path.join(dir, 'omni-update-manifest-v2.json')), false,
      'a failed gate must not produce a signed manifest');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
