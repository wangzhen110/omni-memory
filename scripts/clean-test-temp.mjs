#!/usr/bin/env node
/**
 * Remove Omni test sandboxes from the OS temp directory.
 *
 * Tests create isolated homes with `mkdtempSync(tmpdir(), 'omni-...')`.
 * `test/helpers.mjs` now reaps the homes it creates at process exit, and
 * `npm test` sweeps stale leftovers before starting. This script is the manual
 * escape hatch for a machine that already accumulated tens of thousands of
 * directories.
 *
 * Dry-run by default. Pass `--apply` to delete.
 */
import { readdirSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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

export function parseArgs(argv = []) {
  const out = {
    root: os.tmpdir(),
    prefix: 'omni-',
    olderThanHours: 2,
    apply: false,
    concurrency: 16,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--apply') out.apply = true;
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
  const olderThanHours = options.olderThanHours ?? 2;
  const cutoff = Date.now() - olderThanHours * 60 * 60 * 1000;
  const entries = readdirSync(root, { withFileTypes: true });
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
    const full = path.join(root, entry.name);
    let stat;
    try { stat = statSync(full); } catch { continue; }
    if (stat.mtimeMs > cutoff) continue;
    candidates.push({ name: entry.name, full, bytes: sizeOf(full), mtimeMs: stat.mtimeMs });
  }
  return { root, prefix, olderThanHours, cutoff, candidates };
}

export async function cleanTestTemp(options = {}) {
  const started = Date.now();
  const { root, prefix, olderThanHours, candidates } = listCandidates(options);
  const bytes = candidates.reduce((total, item) => total + item.bytes, 0);
  const result = {
    root,
    prefix,
    olderThanHours,
    apply: Boolean(options.apply),
    matched: candidates.length,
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
    process.stderr.write('dry-run only; pass --apply to delete these directories\n');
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
