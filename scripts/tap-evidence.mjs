#!/usr/bin/env node
/**
 * Archive the measurements a release report is allowed to quote.
 *
 * Reports used to copy numbers from a different terminal run than the TAP
 * file on disk. This script turns `.test-results.tap` into a small tracked
 * JSON, and `check-docs` refuses a completion report that does not quote its
 * exact lines.
 */
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { GIT } from '../lib/git-bin.mjs';
import {
  durationNoteMatchesShardCount,
  parseShardCount,
  SINGLE_PROCESS_DURATION_NOTE,
} from '../lib/evidence-contract.mjs';

const root = path.resolve(import.meta.dirname, '..');
const arg = name => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};

const tapPath = path.resolve(root, arg('--tap') || '.test-results.tap');
const outPath = path.resolve(root, arg('--out') || `docs/evidence/${JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version}.json`);
const tapBytes = readFileSync(tapPath);
const text = tapBytes.toString('utf8');
// Hash of the TAP bytes themselves. A `--commit` label alone cannot prove the
// TAP belongs to a commit; this at least lets anyone re-hash the archived file
// and the on-disk one, and compares by content instead of mtime.
const tapSha256 = createHash('sha256').update(tapBytes).digest('hex');

const value = label => {
  const matches = [...text.matchAll(new RegExp(`^# ${label} (\\d+)$`, 'gm'))];
  if (matches.length !== 1) throw new Error(`TAP has ${matches.length} # ${label} lines`);
  return Number(matches[0][1]);
};
const line = pattern => {
  const match = text.match(pattern);
  return match ? match[0] : null;
};

const tests = value('tests');
const pass = value('pass');
const fail = value('fail');
const cancelled = value('cancelled');
const skipped = value('skipped') ?? 0;
const todo = value('todo') ?? 0;
const durationLine = line(/^# duration_ms [\d.]+$/m);
const planLine = line(/^1\.\.(\d+)$/m);
if (!durationLine) throw new Error('TAP has no # duration_ms line');
if (!planLine || Number(planLine.slice(3)) !== tests) throw new Error('TAP plan does not match # tests');

// Which commit this TAP belongs to. mtime comparisons were the only binding
// before 4.6.21 and they break the moment a docs commit lands after the run.
// When the API push channel rewrites the commit SHA, pass --commit-source so
// the archived file says where the value came from instead of being hand-edited
// after the fact.
const commitSourceFlag = arg('--commit-source');
const commitSha = (() => {
  const explicit = arg('--commit');
  if (explicit) return explicit.trim();
  try {
    return execFileSync(GIT, ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 30_000 }).trim();
  } catch {
    return null;
  }
})();
const commitShaSource = commitSourceFlag
  ? commitSourceFlag.trim()
  : commitSha
    ? (arg('--commit') ? 'flag' : 'git rev-parse HEAD')
    : 'unresolved';

// A TAP assembled from several `--test-shard` runs has a duration equal to the
// sum of the segments, not a single-process wall clock. `shardCount` is the
// machine-checkable half of that claim; the note remains the human explanation.
// A raw concatenation of shard TAPs also carries more than one TAP header, so
// refuse to archive it as single-process even when the caller forgot the flag.
const shardCount = parseShardCount(arg('--shard-count'));
const tapHeaderCount = (text.match(/^TAP version 13$/gm) ?? []).length;
if (shardCount === 1 && tapHeaderCount > 1) {
  throw new Error(`TAP contains ${tapHeaderCount} TAP headers; pass --shard-count for a merged run`);
}
const durationNote = arg('--duration-note')?.trim() || SINGLE_PROCESS_DURATION_NOTE;
if (!durationNoteMatchesShardCount(shardCount, durationNote)) {
  throw new Error(shardCount === 1
    ? 'a single-process TAP must use a duration note containing "single-process"'
    : `a ${shardCount}-shard TAP must not use a single-process duration note`);
}

const evidence = {
  version: JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version,
  tap: path.relative(root, tapPath).replaceAll('\\', '/'),
  tapSha256,
  tapBytes: tapBytes.length,
  commitSha,
  commitShaSource,
  capturedAt: statSync(tapPath).mtime.toISOString(),
  summary: { tests, pass, fail, cancelled, skipped, todo },
  summaryLine: `${tests} tests / ${pass} pass / ${fail} fail / ${cancelled} cancelled / ${skipped} skipped`,
  summaryLineNote: 'derived from the # tests/# pass/# fail/# cancelled/# skipped lines; not a literal TAP line',
  shardCount,
  durationLine,
  durationLineNote: durationNote,
  adrLines: [...text.matchAll(/^# (?:10k|100k) rows:.*$/gm)].map(match => match[0]),
  indexLine: line(/^# 1000-file .*$/m),
};
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ ok: true, out: outPath, tapSha256, commitSha, commitShaSource, summaryLine: evidence.summaryLine, shardCount, durationLine: evidence.durationLine, durationLineNote: evidence.durationLineNote, adrLines: evidence.adrLines, indexLine: evidence.indexLine }, null, 2));
