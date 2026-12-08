import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { designTestHookMatches } from '../lib/design-contract.mjs';
import { durationNoteMatchesShardCount, parseShardLedger, shardLedgerMatchesEvidence } from '../lib/evidence-contract.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dir = mkdtempSync(path.join(os.tmpdir(), 'omni-gates-'));
after(() => rmSync(dir, { recursive: true, force: true }));

let seq = 0;
function tapFile(body) {
  const file = path.join(dir, `tap-${seq++}.tap`);
  writeFileSync(file, body, 'utf8');
  return file;
}

function run(script, args = []) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

const valid = (count = 3) => `TAP version 13
1..${count}
${Array.from({ length: count }, (_, i) => `ok ${i + 1} - case ${i + 1}`).join('\n')}
# tests ${count}
# pass ${count}
# fail 0
# cancelled 0
# skipped 0
# duration_ms 1
`;

function declaredTestCount() {
  return readdirSync(path.join(root, 'test'))
    .filter(name => name.endsWith('.test.mjs'))
    .reduce((total, name) => total + (readFileSync(path.join(root, 'test', name), 'utf8').match(/^test\(/gm) ?? []).length, 0);
}

// The static count misses tests declared inside loops; use the published count
// for this gate, while check-docs keeps the static count as a lower bound.
function documentedTestCount() {
  const match = readFileSync(path.join(root, 'README.md'), 'utf8').match(/tests-(\d+)%2F/);
  return match ? Number(match[1]) : declaredTestCount();
}

test('check-test-results accepts a complete TAP summary', () => {
  const result = run('check-test-results.mjs', [tapFile(valid())]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /TAP truth gate: 3 passed/);
});

test('check-test-results rejects a repeated # tests summary', () => {
  const body = valid() + '\n# tests 3\n';
  const result = run('check-test-results.mjs', [tapFile(body)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /repeats # tests/);
});

test('check-test-results rejects a plan that disagrees with # tests', () => {
  const body = valid(4).replace('1..4', '1..5');
  const result = run('check-test-results.mjs', [tapFile(body)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /plan 1\.\.5 does not match # tests 4/);
});

test('check-test-results rejects multiple plan lines', () => {
  const body = valid() + '\n1..3\n';
  const result = run('check-test-results.mjs', [tapFile(body)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /exactly one plan line/);
});

test('check-docs refuses a TAP file with no # tests summary', () => {
  const body = valid().replace('# tests 3\n', '');
  const result = run('check-docs.mjs', ['--tap', tapFile(body)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr + result.stdout, /TAP summary is complete/);
  assert.match(result.stderr + result.stdout, /refusing to fall back/);
});

test('check-docs refuses a TAP run below the declared test count', () => {
  const result = run('check-docs.mjs', ['--tap', tapFile(valid(1))]);
  assert.equal(result.status, 1);
  assert.match(result.stderr + result.stdout, /TAP ran 1, but \d+ test declarations exist/);
});

test('check-docs refuses an explicit --tap path that does not exist', () => {
  const result = run('check-docs.mjs', ['--tap', path.join(dir, 'missing.tap')]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /TAP file missing:/);
});

test('check-docs normal mode does not bind a fresh TAP to the archived hash', () => {
  const result = run('check-docs.mjs', ['--tap', tapFile(valid(documentedTestCount()))]);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.doesNotMatch(result.stdout + result.stderr, /archived TAP evidence matches/);
});

test('DESIGN test hook contract rejects the old wording and accepts the current one', () => {
  assert.equal(designTestHookMatches('`NODE_TEST_CONTEXT` 存在时生效'), false);
  assert.equal(designTestHookMatches('`NODE_TEST_CONTEXT` 为 `child` / `child-vN` 时生效；这是防误设，不是抗篡改安全边界。'), true);
});

test('duration evidence contract pairs the shard count with the note wording', () => {
  assert.equal(durationNoteMatchesShardCount(1, 'single-process TAP run; not a sum of shards'), true);
  assert.equal(durationNoteMatchesShardCount(1, 'sum of 8 --test-shard segments'), false);
  assert.equal(durationNoteMatchesShardCount(8, 'sum of 8 --test-shard segments'), true);
  assert.equal(durationNoteMatchesShardCount(8, 'single-process TAP run; not a sum of shards'), false);
  assert.equal(durationNoteMatchesShardCount(0, 'single-process TAP run; not a sum of shards'), false);
});

const shardLedgerFixture = `4.9.30 sharded evidence
Node 24.23.0 shards:
1/2 tests=3 pass=3 fail=0 skipped=0 duration_ms=1.0001
2/2 tests=4 pass=4 fail=0 skipped=0 duration_ms=2.0002
TOTAL tests=7 pass=7 fail=0 skipped=0 duration_ms=3.0003
MERGED tap=.test-results-node24.tap bytes=101 sha256=${'a'.repeat(64)}

Node 22.23.4 shards:
1/2 tests=4 pass=4 fail=0 skipped=0 duration_ms=4.1001
2/2 tests=3 pass=3 fail=0 skipped=0 duration_ms=4.1001
TOTAL tests=7 pass=7 fail=0 skipped=0 duration_ms=8.2002
MERGED tap=.test-results.tap bytes=202 sha256=${'b'.repeat(64)}
`;

test('shard ledger parses every Node block and its totals', () => {
  const blocks = parseShardLedger(shardLedgerFixture);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].node, '24.23.0');
  assert.equal(blocks[0].shards.length, 2);
  assert.deepEqual(blocks[0].shards[0], {
    index: 1, count: 2, tests: 3, pass: 3, fail: 0, skipped: 0, durationMs: 1.0001,
  });
  assert.equal(blocks[0].total.tests, 7);
  assert.equal(blocks[1].total.durationMs, 8.2002);
  assert.equal(blocks[1].merged.bytes, 202);
  assert.equal(blocks[1].merged.sha256, 'b'.repeat(64));
});

test('shard ledger must account for the archived shard count, tests, duration, and TAP hash', () => {
  const blocks = parseShardLedger(shardLedgerFixture);
  const evidence = {
    shardCount: 2,
    durationLine: '# duration_ms 8.2002',
    summary: { tests: 7 },
    tapBytes: 202,
    tapSha256: 'b'.repeat(64),
  };
  const matched = shardLedgerMatchesEvidence(blocks, evidence);
  assert.equal(matched.ok, true, matched.reason);
  assert.equal(matched.block.node, '22.23.4');

  const wrongDuration = shardLedgerMatchesEvidence(blocks, {
    ...evidence, durationLine: '# duration_ms 9.9999',
  });
  assert.equal(wrongDuration.ok, false);
  assert.match(wrongDuration.reason, /no ledger block matches/);

  const wrongTests = shardLedgerMatchesEvidence(blocks, {
    ...evidence, summary: { tests: 8 },
  });
  assert.equal(wrongTests.ok, false);
  assert.match(wrongTests.reason, /summary\.tests=8/);

  const wrongHash = shardLedgerMatchesEvidence(blocks, {
    ...evidence, tapSha256: 'c'.repeat(64),
  });
  assert.equal(wrongHash.ok, false);
  assert.match(wrongHash.reason, /MERGED sha256/);

  const wrongCount = shardLedgerMatchesEvidence(blocks, {
    ...evidence, shardCount: 3,
  });
  assert.equal(wrongCount.ok, false);
  assert.match(wrongCount.reason, /shardCount=3/);
});
