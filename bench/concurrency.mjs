#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Two-process write + search load benchmark.
 *
 * Unlike concurrency.test.mjs (correctness only), this records throughput,
 * p95, busy errors and lost rows. It always uses a throwaway OMNI_HOME.
 *
 *   node bench/concurrency.mjs [durationMs]
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORKER = path.join(ROOT, 'test', 'fixtures', 'concurrency-load-worker.mjs');
const DURATION = Math.max(1000, Number(process.argv[2] ?? 5000));
const home = mkdtempSync(path.join(tmpdir(), 'omni-concurrency-load-'));
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function run(label) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--no-warnings', WORKER, label, String(DURATION)], {
      cwd: ROOT,
      env: {
        ...process.env,
        OMNI_HOME: home,
        DSH_HOME: home,
        OMNI_DISABLE_SEMANTIC: '1',
        OMNI_DISABLE_GRAPH: '1',
        OMNI_VERSION_CHECK_DISABLED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('exit', code => {
      if (code !== 0) return reject(new Error(`${label} exited ${code}: ${stderr.slice(-1000)}`));
      const line = stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
      try { resolve(JSON.parse(line)); } catch { reject(new Error(`${label} returned no JSON: ${stdout.slice(-1000)}`)); }
    });
  });
}

try {
  const results = await Promise.all([run('a'), run('b')]);
  const db = new DatabaseSync(path.join(home, 'memory', 'omni.db'), { readOnly: true });
  const rows = db.prepare(`
    SELECT SUBSTR(text, 1, 6) AS prefix, COUNT(*) AS n
    FROM notes WHERE deleted_at IS NULL AND text LIKE 'load-%'
    GROUP BY prefix
  `).all();
  db.close();
  const expected = results.reduce((sum, item) => sum + item.writes, 0);
  const stored = rows.reduce((sum, item) => sum + Number(item.n), 0);
  const p95 = values => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
  };
  const report = {
    version: pkg.version,
    durationMs: DURATION,
    workers: results,
    expectedWrites: expected,
    storedRows: stored,
    lostRows: Math.max(0, expected - stored),
    busy: results.reduce((sum, item) => sum + item.busy, 0),
    errors: results.reduce((sum, item) => sum + item.errors, 0),
    writeP95: p95(results.map(item => item.writeP95)),
    searchP95: p95(results.map(item => item.searchP95)),
    pass: expected > 0 && stored === expected && results.every(item => item.errors === 0),
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exitCode = 1;
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
