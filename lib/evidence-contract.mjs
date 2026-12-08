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
