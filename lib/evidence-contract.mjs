/**
 * Shared contract for archived TAP evidence.
 *
 * `durationLineNote` is prose, so on its own the gate can only check that a
 * report quoted it. `shardCount` turns "how many segments produced this TAP"
 * into a value the gate can compare, so the single-process default cannot be
 * paired with a segmented run.
 */
export const SINGLE_PROCESS_DURATION_NOTE = 'single-process TAP run; not a sum of shards';

export function parseShardCount(value) {
  if (value === undefined || value === null || String(value).trim() === '') return 1;
  const text = String(value).trim();
  if (!/^[1-9]\d*$/.test(text)) {
    throw new Error(`shard count must be a positive integer, got ${JSON.stringify(value)}`);
  }
  const count = Number(text);
  if (!Number.isSafeInteger(count)) {
    throw new Error(`shard count is outside the safe integer range: ${text}`);
  }
  return count;
}

export function durationNoteMatchesShardCount(shardCount, durationLineNote) {
  if (!Number.isInteger(shardCount) || shardCount < 1) return false;
  const note = String(durationLineNote ?? '').trim().toLowerCase();
  const claimsSingleProcess = note.includes('single-process');
  return shardCount === 1 ? claimsSingleProcess : !claimsSingleProcess;
}

const SHARD_ROW = /^(\d+)\/(\d+)\s+tests=(\d+)\s+pass=(\d+)\s+fail=(\d+)\s+skipped=(\d+)\s+duration_ms=([\d.]+)$/;
const TOTAL_ROW = /^TOTAL\s+tests=(\d+)\s+pass=(\d+)\s+fail=(\d+)\s+skipped=(\d+)\s+duration_ms=([\d.]+)$/;
const MERGED_ROW = /^MERGED\s+tap=(.+?)\s+bytes=(\d+)\s+sha256=([0-9a-f]{64})$/;
const DURATION_TOLERANCE_MS = 1e-6;

function sumShardRows(rows, key) {
  return rows.reduce((total, row) => total + row[key], 0);
}

function nearlyEqual(left, right) {
  return Math.abs(left - right) < DURATION_TOLERANCE_MS;
}

/**
 * Parse the human-readable shard ledger that accompanies a merged TAP:
 *
 *   Node 22.23.4 shards:
 *   1/8 tests=99 pass=99 fail=0 skipped=0 duration_ms=60682.5526
 *   ...
 *   TOTAL tests=727 pass=727 fail=0 skipped=0 duration_ms=508864.6113
 *   MERGED tap=.test-results.tap bytes=169058 sha256=...
 *
 * The ledger is allowed to contain more than one Node block. The archive still
 * names exactly one block by its tests/duration/TAP hash.
 */
export function parseShardLedger(text) {
  const blocks = [];
  let current = null;
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    const header = /^Node\s+(.+?)\s+shards:$/.exec(line);
    if (header) {
      current = { node: header[1], shards: [], total: null, merged: null };
      blocks.push(current);
      continue;
    }
    if (!current) continue;
    const shard = SHARD_ROW.exec(line);
    if (shard) {
      current.shards.push({
        index: Number(shard[1]),
        count: Number(shard[2]),
        tests: Number(shard[3]),
        pass: Number(shard[4]),
        fail: Number(shard[5]),
        skipped: Number(shard[6]),
        durationMs: Number(shard[7]),
      });
      continue;
    }
    const total = TOTAL_ROW.exec(line);
    if (total) {
      current.total = {
        tests: Number(total[1]),
        pass: Number(total[2]),
        fail: Number(total[3]),
        skipped: Number(total[4]),
        durationMs: Number(total[5]),
      };
      continue;
    }
    const merged = MERGED_ROW.exec(line);
    if (merged) {
      current.merged = { tap: merged[1], bytes: Number(merged[2]), sha256: merged[3] };
    }
  }
  return blocks;
}

function validateLedgerBlock(block, evidence, shardCount, targetDuration, targetTests) {
  if (!block.total) return 'has no TOTAL row';
  if (block.shards.length !== shardCount) {
    return `has ${block.shards.length} shard rows, expected ${shardCount}`;
  }
  const indices = new Set();
  for (const row of block.shards) {
    if (row.count !== shardCount) {
      return `shard ${row.index} declares ${row.count} segments, expected ${shardCount}`;
    }
    if (row.index < 1 || row.index > shardCount || indices.has(row.index)) {
      return `shard index ${row.index} is duplicated or outside 1..${shardCount}`;
    }
    indices.add(row.index);
  }
  if (indices.size !== shardCount) return `is missing ${shardCount - indices.size} shard row(s)`;
  for (const key of ['tests', 'pass', 'fail', 'skipped']) {
    const measured = sumShardRows(block.shards, key);
    if (block.total[key] !== measured) {
      return `TOTAL.${key}=${block.total[key]} does not equal the shard sum ${measured}`;
    }
  }
  const measuredDuration = sumShardRows(block.shards, 'durationMs');
  if (!nearlyEqual(block.total.durationMs, measuredDuration)) {
    return `TOTAL.duration_ms=${block.total.durationMs} does not equal the shard sum ${measuredDuration}`;
  }
  if (block.total.tests !== targetTests) {
    return `tests=${block.total.tests} does not match archived summary.tests=${targetTests}`;
  }
  if (!nearlyEqual(block.total.durationMs, targetDuration)) {
    return `duration_ms=${block.total.durationMs} does not match archived duration_ms=${targetDuration}`;
  }
  if (block.merged) {
    if (evidence.tapBytes !== undefined && block.merged.bytes !== evidence.tapBytes) {
      return `MERGED bytes=${block.merged.bytes} does not match archived tapBytes=${evidence.tapBytes}`;
    }
    if (evidence.tapSha256 && block.merged.sha256 !== evidence.tapSha256) {
      return 'MERGED sha256 does not match archived tapSha256';
    }
  }
  return null;
}

/**
 * A multi-shard archive is only self-consistent when the shard ledger accounts
 * for every segment: row count, per-row test counts, the duration sum, and the
 * merged TAP hash must all agree with the JSON evidence. The JSON's shardCount
 * is still a declaration, but it can no longer contradict the ledger silently.
 */
export function shardLedgerMatchesEvidence(blocks, evidence) {
  const shardCount = evidence.shardCount ?? 1;
  if (shardCount === 1) {
    return { ok: true, block: null, reason: 'single-process evidence does not require a shard ledger' };
  }
  const durationText = String(evidence.durationLine ?? '').replace(/^# duration_ms\s+/, '');
  const targetDuration = Number(durationText);
  const targetTests = evidence.summary?.tests;
  if (!Number.isFinite(targetDuration)) {
    return { ok: false, reason: 'durationLine has no numeric duration_ms value' };
  }
  if (!Number.isInteger(targetTests)) {
    return { ok: false, reason: 'summary.tests is missing' };
  }
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return { ok: false, reason: 'no Node shard blocks were parsed' };
  }
  const matching = [];
  const failures = [];
  for (const block of blocks) {
    const reason = validateLedgerBlock(block, evidence, shardCount, targetDuration, targetTests);
    if (reason) failures.push(`${block.node ?? 'unknown node'}: ${reason}`);
    else matching.push(block);
  }
  if (matching.length === 1) return { ok: true, block: matching[0], reason: '' };
  if (matching.length > 1) {
    return { ok: false, reason: `${matching.length} ledger blocks match the archive; keep exactly one` };
  }
  return {
    ok: false,
    reason: `no ledger block matches shardCount=${shardCount}, tests=${targetTests}, duration_ms=${targetDuration} (${failures.join('; ')})`,
  };
}
