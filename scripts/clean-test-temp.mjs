#!/usr/bin/env node
/**
 * Inspect or remove Omni test sandbox roots.
 *
 * New test processes use a per-process `omni-run-*` root with a
 * `.omni-test-run.json` marker (see test/temp-guard.mjs). This script only
 * deletes marked roots whose owning process is no longer alive. Unmarked
 * `omni-*` directories are legacy leftovers: they are counted in the preview but
 * require the explicit `--include-legacy` flag before they can be deleted.
 *
 * Dry-run by default. Pass `--apply` to delete eligible directories.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const RUN_MARKER = '.omni-test-run.json';

function sizeOf(dir) {
  let bytes = 0;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) bytes += sizeOf(full);
      else if (entry.isFile()) bytes += statSync(full).size;
    } catch { /* a file may disappear while a test exits; ignore it */ }
  }
  return bytes;
}

function readRunMarker(dir) {
  try {
    const marker = JSON.parse(readFileSync(path.join(dir, RUN_MARKER), 'utf8'));
    if (marker && marker.kind === 'temp-guard' && Number.isInteger(marker.pid) && marker.pid > 0) return marker;
  } catch { /* not a marked sandbox */ }
  return null;
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export function parseArgs(argv = []) {
  const out = {
    root: os.tmpdir(),
    prefix: 'omni-',
    olderThanHours: 2,
    apply: false,
    includeLegacy: false,
    concurrency: 16,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--apply') out.apply = true;
    else if (arg === '--include-legacy') out.includeLegacy = true;
    else if (arg === '--root') out.root = argv[++index];
    else if (arg === '--prefix') out.prefix = argv[++index];
    else if (arg === '--older-than-hours') out.olderThanHours = Number(argv[++index]);
    else if (arg === '--concurrency') out.concurrency = Number(argv[++index]);
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!Number.isFinite(out.olderThanHours) || out.olderThanHours < 0) {
    throw new Error('--older-than-hours must be a non-negative number');
  }
  if (!Number.isInteger(out.concurrency) || out.concurrency < 1 || out.concurrency > 64) {
    throw new Error('--concurrency must be an integer between 1 and 64');
  }
  return out;
}

export function listCandidates(options = {}) {
  const root = path.resolve(options.root ?? os.tmpdir());
  const prefix = options.prefix ?? 'omni-';
  const includeLegacy = Boolean(options.includeLegacy);
  const olderThanHours = options.olderThanHours ?? 2;
  const cutoff = Date.now() - olderThanHours * 60 * 60 * 1000;
  const entries = readdirSync(root, { withFileTypes: true });
  const candidates = [];
  const legacy = [];
  const protectedDirs = [];
  for (const entry of entries) {
    if (!entry.name.startsWith(prefix) || entry.isSymbolicLink()) continue;
    if (!entry.isDirectory()) continue;
    const full = path.join(root, entry.name);
    let stat;
    try { stat = statSync(full); } catch { continue; }
    const marker = readRunMarker(full);
    if (marker) {
      if (processAlive(marker.pid)) {
        protectedDirs.push({ name: entry.name, full, reason: 'owner-running', pid: marker.pid });
        continue;
      }
      if (stat.mtimeMs > cutoff) {
        protectedDirs.push({ name: entry.name, full, reason: 'fresh', pid: marker.pid });
        continue;
      }
      candidates.push({ name: entry.name, full, bytes: sizeOf(full), mtimeMs: stat.mtimeMs, kind: 'owned', marker });
      continue;
    }
    if (!includeLegacy) {
      legacy.push({ name: entry.name, full, bytes: sizeOf(full), mtimeMs: stat.mtimeMs });
      continue;
    }
    if (stat.mtimeMs > cutoff) {
      protectedDirs.push({ name: entry.name, full, reason: 'fresh-unmarked' });
      continue;
    }
    candidates.push({ name: entry.name, full, bytes: sizeOf(full), mtimeMs: stat.mtimeMs, kind: 'legacy' });
  }
  return { root, prefix, olderThanHours, cutoff, includeLegacy, candidates, legacy, protectedDirs };
}

export async function cleanTestTemp(options = {}) {
  const started = Date.now();
  const listing = listCandidates(options);
  const { root, prefix, olderThanHours, includeLegacy, candidates, legacy, protectedDirs } = listing;
  const bytes = candidates.reduce((total, item) => total + item.bytes, 0);
  const result = {
    root,
    prefix,
    olderThanHours,
    includeLegacy,
    apply: Boolean(options.apply),
    matched: candidates.length,
    owned: candidates.filter(item => item.kind === 'owned').length,
    legacyMatched: candidates.filter(item => item.kind === 'legacy').length,
    legacyCount: legacy.length,
    legacyBytes: legacy.reduce((total, item) => total + item.bytes, 0),
    protectedCount: protectedDirs.length,
    protectedSamples: protectedDirs.slice(0, 5).map(item => ({ name: item.name, reason: item.reason })),
    bytes,
    mb: Number((bytes / 1024 / 1024).toFixed(2)),
    deleted: 0,
    failed: 0,
    freedBytes: 0,
    elapsedMs: 0,
  };
  if (!options.apply) {
    result.elapsedMs = Date.now() - started;
    return result;
  }

  let next = 0;
  let done = 0;
  const concurrency = options.concurrency ?? 16;
  const report = options.report ?? (() => {});
  async function worker() {
    while (true) {
      const index = next;
      next += 1;
      const item = candidates[index];
      if (!item) return;
      try {
        await rm(item.full, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        result.deleted += 1;
        result.freedBytes += item.bytes;
      } catch {
        result.failed += 1;
      }
      done += 1;
      if (done % 5000 === 0) report({ done, total: candidates.length, deleted: result.deleted, failed: result.failed });
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, candidates.length)) }, worker));
  result.elapsedMs = Date.now() - started;
  return result;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = await cleanTestTemp({
    ...options,
    report: progress => process.stderr.write(`cleaned ${progress.done}/${progress.total}\n`),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.apply) {
    process.stderr.write('dry-run only; pass --apply to delete eligible directories\n');
  }
  if (!result.includeLegacy && result.legacyCount > 0) {
    process.stderr.write(`${result.legacyCount} unmarked legacy director(ies) listed for preview only; pass --include-legacy to delete them\n`);
  }
}

const invokedDirectly = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) {
  main().catch(error => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exitCode = 1;
  });
}
