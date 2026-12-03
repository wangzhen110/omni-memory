import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { fork } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { boot } from './helpers.mjs';
import { cleanTestTemp, RUN_MARKER } from '../scripts/clean-test-temp.mjs';

const repo = path.resolve('.');
const guard = pathToFileURL(path.join(repo, 'test', 'temp-guard.mjs')).href;
const worker = path.join(repo, 'test', 'fixtures', 'temp-guard-worker.mjs');

function writeMarker(dir, pid) {
  writeFileSync(path.join(dir, RUN_MARKER), JSON.stringify({
    kind: 'temp-guard',
    pid,
    runId: `test-${pid}`,
    startedAt: Date.now(),
  }));
}

function markOld(dir) {
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  utimesSync(dir, old, old);
}

function waitForMessage(child) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child did not report ready')), 10_000);
    child.once('message', message => {
      clearTimeout(timer);
      if (message?.type !== 'ready') reject(new Error(`unexpected child message: ${JSON.stringify(message)}`));
      else resolve(message);
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`child exited before ready: ${code}`));
    });
  });
}

function waitForExit(child) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child did not exit')), 10_000);
    child.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
}

async function waitUntil(predicate, label) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting for ${label}`);
}

test('OM-22: one test process exit preserves another process run root', { timeout: 30_000 }, async (t) => {
  const shared = mkdtempSync(path.join(tmpdir(), 'omni-dual-'));
  const env = { ...process.env, TMP: shared, TEMP: shared, TMPDIR: shared };
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        try { child.send({ type: 'exit' }); } catch { /* already gone */ }
        await Promise.race([waitForExit(child), new Promise(resolve => setTimeout(resolve, 2_000))]);
      }
    }
    rmSync(shared, { recursive: true, force: true });
  });

  const start = () => {
    const child = fork(worker, [], {
      cwd: repo,
      env,
      execArgv: ['--import', guard],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    children.push(child);
    return child;
  };
  const a = start();
  const b = start();
  const [aReady, bReady] = await Promise.all([waitForMessage(a), waitForMessage(b)]);
  assert.notEqual(aReady.dir, bReady.dir);
  assert.ok(aReady.dir.startsWith(shared));
  assert.ok(bReady.dir.startsWith(shared));

  a.send({ type: 'exit' });
  assert.equal(await waitForExit(a), 0);
  await waitUntil(() => !existsSync(aReady.dir), 'A run root cleanup');
  assert.equal(existsSync(bReady.dir), true, 'B run root must survive A exit');
  assert.equal(readFileSync(path.join(bReady.dir, 'alive.txt'), 'utf8'), 'alive');

  b.send({ type: 'exit' });
  assert.equal(await waitForExit(b), 0);
  await waitUntil(() => !existsSync(bReady.dir), 'B run root cleanup');
});

test('OM-23: default cleanup keeps unmarked projects and running owners', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'omni-clean-review-'));
  const owned = path.join(root, 'omni-test-ended');
  const project = path.join(root, 'omni-local-project');
  const running = path.join(root, 'omni-test-running');
  const link = path.join(root, 'omni-test-link');
  let linked = false;
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of [owned, project, running]) {
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'keep.txt'), dir);
  }
  writeMarker(owned, 999_999);
  writeMarker(running, process.pid);
  for (const dir of [owned, project, running]) markOld(dir);
  try {
    symlinkSync(project, link, 'junction');
    linked = true;
  } catch { /* Windows without junction support: the prefix and marker checks still run */ }

  const preview = await cleanTestTemp({ root, olderThanHours: 1, apply: false });
  assert.equal(preview.matched, 1);
  assert.equal(preview.owned, 1);
  assert.equal(preview.legacyCount, 1);
  assert.ok(preview.protectedCount >= 1);
  assert.equal(existsSync(owned), true);
  assert.equal(existsSync(project), true);
  assert.equal(existsSync(running), true);

  const applied = await cleanTestTemp({ root, olderThanHours: 1, apply: true });
  assert.equal(applied.deleted, 1);
  assert.equal(existsSync(owned), false);
  assert.equal(existsSync(project), true, 'unmarked same-prefix project must survive');
  assert.equal(existsSync(running), true, 'running owner must survive');
  if (linked) assert.equal(existsSync(link), true, 'symlink must not be followed or removed');

  const legacyApplied = await cleanTestTemp({ root, olderThanHours: 1, apply: true, includeLegacy: true });
  assert.equal(legacyApplied.deleted, 1);
  assert.equal(existsSync(project), false, 'explicit --include-legacy may remove an old unmarked directory');
  assert.equal(existsSync(running), true, 'running owner must still survive');
  if (linked) assert.equal(lstatSync(link).isSymbolicLink(), true, 'legacy deletion must not remove the link itself');
});

test('OM-24: cleaning an old boot leaves the current store usable', async (t) => {
  const a = await boot();
  const b = await boot();
  await b.call('memory_write', { kind: 'note', text: 'B survives A cleanup' });
  const db = b.mod.openStore().db;
  t.after(() => {
    try { db.close(); } catch { /* already closed */ }
    try { a.cleanup(); } catch { /* already cleaned */ }
    try { b.cleanup(); } catch { /* already cleaned */ }
  });
  assert.equal(db.prepare('SELECT 1 AS n').get().n, 1);
  a.cleanup();
  assert.equal(db.prepare('SELECT 1 AS n').get().n, 1, 'A cleanup must not close B store');
  a.cleanup();

  const callerHome = mkdtempSync(path.join(tmpdir(), 'omni-caller-'));
  t.after(() => rmSync(callerHome, { recursive: true, force: true }));
  const c = await boot({ home: callerHome });
  c.cleanup();
  assert.equal(existsSync(callerHome), true, 'caller-owned home must not be deleted');
  c.cleanup();
});

test('OM-25: reusing one caller home keeps B own connection alive', async (t) => {
  const callerHome = mkdtempSync(path.join(tmpdir(), 'omni-caller-reuse-'));
  const a = await boot({ home: callerHome });
  const b = await boot({ home: callerHome });
  await b.call('memory_write', { kind: 'note', text: 'B survives same-home A cleanup' });
  const db = b.mod.openStore().db;
  t.after(() => {
    try { db.close(); } catch { /* B cleanup may have closed it */ }
    try { a.cleanup(); } catch { /* already cleaned */ }
    try { b.cleanup(); } catch { /* already cleaned */ }
    rmSync(callerHome, { recursive: true, force: true });
  });
  assert.equal(db.prepare('SELECT 1 AS n').get().n, 1);
  a.cleanup();
  assert.equal(db.prepare('SELECT 1 AS n').get().n, 1, 'A cleanup must not close B same-home store');
  a.cleanup();
  assert.equal(existsSync(callerHome), true, 'caller-owned home must not be deleted');
  b.cleanup();
  assert.throws(() => db.prepare('SELECT 1 AS n'), /not open|closed/i, 'B cleanup must close its own connection');
  assert.equal(existsSync(callerHome), true, 'B cleanup must not delete the caller home');
});
