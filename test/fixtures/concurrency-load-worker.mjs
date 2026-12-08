// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * One concurrent load worker. Parent sets OMNI_HOME to a throwaway directory.
 *
 *   node concurrency-load-worker.mjs <label> <durationMs>
 */

import { bootHost } from '../../hosts/shared/boot.mjs';

const label = process.argv[2] ?? 'w';
const durationMs = Math.max(200, Number(process.argv[3] ?? 5000));
const booted = await bootHost({ workdir: process.cwd() });
const write = booted.host.tools.get('memory_write');
const search = booted.host.tools.get('memory_search');
if (!write || !search) throw new Error('memory_write/memory_search missing');

const writeSamples = [];
const searchSamples = [];
let writes = 0;
let searches = 0;
let busy = 0;
let errors = 0;
const startedAt = performance.now();
let index = 0;

try {
  while (performance.now() - startedAt < durationMs) {
    const text = `load-${label}-${index}`;
    const before = performance.now();
    try {
      await write.execute(
        { kind: 'note', text, scope: 'global', importance: 0.1, source: `load:${label}` },
        booted.toolContext,
      );
      writes += 1;
      writeSamples.push(performance.now() - before);
    } catch (error) {
      errors += 1;
      if (/SQLITE_BUSY|database is locked/i.test(String(error?.message ?? error))) busy += 1;
    }

    if (index % 3 === 0) {
      const searchStart = performance.now();
      try {
        await search.execute({ query: `load-${label}`, limit: 10, scope: 'global' }, booted.toolContext);
        searches += 1;
        searchSamples.push(performance.now() - searchStart);
      } catch (error) {
        errors += 1;
        if (/SQLITE_BUSY|database is locked/i.test(String(error?.message ?? error))) busy += 1;
      }
    }
    index += 1;
  }
} finally {
  booted.host.dispose();
}

const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
};

console.log(JSON.stringify({
  label,
  durationMs,
  writes,
  searches,
  busy,
  errors,
  writeP50: Number(percentile(writeSamples, 0.5).toFixed(1)),
  writeP95: Number(percentile(writeSamples, 0.95).toFixed(1)),
  searchP95: Number(percentile(searchSamples, 0.95).toFixed(1)),
}));
