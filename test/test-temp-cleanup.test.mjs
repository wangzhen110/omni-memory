import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { boot } from './helpers.mjs';
import { cleanTestTemp, RUN_MARKER } from '../scripts/clean-test-temp.mjs';

test('boot cleanup closes the store and removes its sandbox', async () => {
  const booted = await boot();
  assert.equal(existsSync(booted.home), true);
  booted.cleanup();
  assert.equal(existsSync(booted.home), false);
  booted.cleanup();
});

test('clean-test-temp deletes only old owned directories by default', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'omni-clean-test-'));
  const oldDir = path.join(root, 'omni-test-old');
  const newDir = path.join(root, 'omni-test-new');
  const otherDir = path.join(root, 'keep-me');
  try {
    for (const dir of [oldDir, newDir, otherDir]) {
      mkdirSync(dir);
      writeFileSync(path.join(dir, 'memory.db'), 'x');
    }
    writeFileSync(path.join(oldDir, RUN_MARKER), JSON.stringify({
      kind: 'temp-guard', pid: 999_999, runId: 'test', startedAt: Date.now(),
    }));
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(oldDir, old, old);
    utimesSync(otherDir, old, old);

    const dry = await cleanTestTemp({ root, olderThanHours: 0.5, apply: false });
    assert.equal(dry.matched, 1);
    assert.equal(dry.owned, 1);
    assert.equal(dry.legacyCount, 1, 'unmarked fresh sibling is preview-only, not deleted');
    assert.equal(existsSync(oldDir), true);
    assert.equal(existsSync(newDir), true);

    const applied = await cleanTestTemp({ root, olderThanHours: 0.5, apply: true });
    assert.equal(applied.matched, 1);
    assert.equal(applied.deleted, 1);
    assert.equal(existsSync(oldDir), false);
    assert.equal(existsSync(newDir), true);
    assert.equal(existsSync(otherDir), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
