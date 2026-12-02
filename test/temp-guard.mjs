/**
 * Process-level guard for test sandboxes.
 *
 * Loaded with `node --import ./test/temp-guard.mjs` by `npm test`. It snapshots
 * the Omni directories that already exist when the test process starts and
 * removes only directories created during this process. This catches tests that
 * call `mkdtempSync(tmpdir(), 'omni-...')` directly instead of going through
 * `boot()` in test/helpers.mjs.
 *
 * Never deletes a directory that predates the process. Failures are ignored:
 * the pretest sweep and scripts/clean-test-temp.mjs are the backstop.
 */
import { readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const startedAt = Date.now();
const preexisting = new Set();
try {
  for (const entry of readdirSync(tmpdir(), { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('omni')) preexisting.add(entry.name);
  }
} catch { /* temp dir unreadable; nothing to guard */ }

function cleanupNewTempDirs() {
  let entries;
  try { entries = readdirSync(tmpdir(), { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('omni') || preexisting.has(entry.name)) continue;
    const full = path.join(tmpdir(), entry.name);
    try {
      const stat = statSync(full);
      // A directory recreated under a preexisting name is also fair game only
      // when it is clearly from this process; names are random, so this is
      // mostly a belt-and-braces check.
      if (stat.mtimeMs < startedAt - 2_000) continue;
      rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch { /* a test may still hold a Windows handle; leave it to the sweeper */ }
  }
}

process.once('exit', cleanupNewTempDirs);
