/**
 * Per-process test sandbox root.
 *
 * Loaded with `node --import ./test/temp-guard.mjs` by `npm test`. Every test
 * process gets its own `omni-run-*` directory under the OS temp root and points
 * TMP/TEMP/TMPDIR at it. All `mkdtempSync(tmpdir(), 'omni-...')` calls in that
 * process therefore land inside a root owned by this process.
 *
 * The guard deletes only that root. It never scans the shared temp directory or
 * removes another process's directory. `test/helpers.mjs` calls the registered
 * cleanup hook after closing SQLite stores, so Windows handles are released
 * before the recursive delete.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const RUN_MARKER = '.omni-test-run.json';

const originalTmp = tmpdir();
const runRoot = mkdtempSync(path.join(originalTmp, 'omni-run-'));
const runId = `${process.pid}-${randomUUID().slice(0, 8)}`;
writeFileSync(
  path.join(runRoot, RUN_MARKER),
  JSON.stringify({ kind: 'temp-guard', pid: process.pid, runId, startedAt: Date.now() }),
);
process.env.TMP = runRoot;
process.env.TEMP = runRoot;
process.env.TMPDIR = runRoot;

let cleaned = false;

/** Idempotent: the first caller may fail on an open Windows handle. */
export function cleanupRunRoot() {
  if (cleaned) return;
  try {
    rmSync(runRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    cleaned = true;
  } catch { /* leave the marked root for the next caller or the manual sweeper */ }
}

// helpers.mjs runs its exit hook after this one, closes stores, then calls this
// hook again. Keeping the callback on globalThis avoids importing this module
// from bench/demo scripts that do not use the guard.
globalThis[Symbol.for('omni.tempGuard.cleanup')] = cleanupRunRoot;
process.once('exit', cleanupRunRoot);

export { runRoot };
