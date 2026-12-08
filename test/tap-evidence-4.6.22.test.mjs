import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GIT } from '../lib/git-bin.mjs';

// 4.6.22: the archived evidence must carry the TAP's own bytes hash, and the
// commit label plus its provenance must come from the generation call instead
// of being hand-edited after the push channel rewrites the SHA.
const root = path.resolve(import.meta.dirname, '..');
const script = path.join(root, 'scripts', 'tap-evidence.mjs');

const fixture = [
  '1..2',
  'ok 1 - first',
  'ok 2 - second',
  '# tests 2',
  '# pass 2',
  '# fail 0',
  '# cancelled 0',
  '# skipped 0',
  '# todo 0',
  '# duration_ms 12.345',
  '# 10k rows: seed=1ms p95=2ms max=3ms hitTotal=2 total=4ms',
  '# 1000-file cold 5ms · warm 4ms · budget 2000ms',
  '',
].join('\n');

const fixturePaths = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'omni-tapev-'));
  const tap = path.join(dir, 'fixture.tap');
  const out = path.join(dir, 'evidence.json');
  writeFileSync(tap, fixture);
  return { tap, out };
};

const run = (args, env) => {
  const { tap, out } = fixturePaths();
  execFileSync(process.execPath, [script, '--tap', tap, '--out', out, ...args], { cwd: root, stdio: 'pipe', env: env ?? process.env });
  return JSON.parse(readFileSync(out, 'utf8'));
};

const runResult = (args, env) => {
  const { tap, out } = fixturePaths();
  return spawnSync(process.execPath, [script, '--tap', tap, '--out', out, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: env ?? process.env,
  });
};

test('tap-evidence records the TAP byte hash so the archive can be re-verified', () => {
  const evidence = run([]);
  assert.equal(evidence.tapSha256, createHash('sha256').update(Buffer.from(fixture)).digest('hex'));
  assert.equal(evidence.tapBytes, Buffer.byteLength(fixture));
  assert.equal(evidence.summary.tests, 2);
});

test('tap-evidence defaults the commit label to the current HEAD and says so', () => {
  const evidence = run([]);
  const head = execFileSync(GIT, ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  assert.equal(evidence.commitSha, head);
  assert.equal(evidence.commitShaSource, 'git rev-parse HEAD');
  assert.match(evidence.commitSha, /^[0-9a-f]{40}$/);
});

test('tap-evidence accepts an explicit commit source instead of post-editing the file', () => {
  const evidence = run(['--commit', 'c7da8cfb56019e1eec8ab2d67e8210c8212d58b2', '--commit-source', 'flag (remote sha after push)']);
  assert.equal(evidence.commitSha, 'c7da8cfb56019e1eec8ab2d67e8210c8212d58b2');
  assert.equal(evidence.commitShaSource, 'flag (remote sha after push)');
});

test('tap-evidence keeps the plain flag when only --commit is given', () => {
  const evidence = run(['--commit', 'deadbeef']);
  assert.equal(evidence.commitSha, 'deadbeef');
  assert.equal(evidence.commitShaSource, 'flag');
});

test('tap-evidence defaults to a single-process duration note', () => {
  const evidence = run([]);
  assert.equal(evidence.shardCount, 1);
  assert.equal(evidence.durationLineNote, 'single-process TAP run; not a sum of shards');
});

test('tap-evidence records why a segmented duration is not a wall clock', () => {
  const note = 'sum of 8 --test-shard segments plus the docs gate; not a wall clock';
  const evidence = run(['--shard-count', '8', '--duration-note', note]);
  assert.equal(evidence.shardCount, 8);
  assert.equal(evidence.durationLine, '# duration_ms 12.345');
  assert.equal(evidence.durationLineNote, note);
});

test('tap-evidence rejects a non-positive shard count', () => {
  const result = runResult(['--shard-count', '0']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /shard count must be a positive integer/);
});

test('tap-evidence rejects a segmented run with the single-process default note', () => {
  const result = runResult(['--shard-count', '8']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /8-shard TAP must not use a single-process duration note/);
});

test('tap-evidence rejects a single-process run with a segmented note', () => {
  const result = runResult(['--duration-note', 'sum of 8 --test-shard segments']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /single-process TAP must use a duration note containing "single-process"/);
});

test('tap-evidence records an unresolved commit instead of inventing a SHA', () => {
  // 4.6.22 复核 P2-2: the third value of commitShaSource was never asserted, so
  // renaming 'unresolved' to anything else stayed green. Point GIT_BIN at a
  // non-git executable so the resolver has a real command that fails.
  const evidence = run([], { ...process.env, GIT_BIN: process.execPath });
  assert.equal(evidence.commitSha, null);
  assert.equal(evidence.commitShaSource, 'unresolved');
});
