// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Text boundaries shared by storage and every adapter.
 *
 * SQLite stores NUL bytes, but the JavaScript SQLite driver has changed how it
 * returns them: Node 22 truncates at the first NUL, Node 24 returns the whole
 * string. A memory row must read the same on every supported Node version, so
 * the application owns the rule instead of the driver:
 *
 *  - new writes reject NUL;
 *  - legacy rows are read as their prefix before the first NUL, which is the
 *    historical Node 22 behaviour and keeps the visible text deterministic.
 *
 * The second rule is deliberately applied at read boundaries, not as a
 * destructive migration: the original bytes stay auditable in SQLite.
 */

export const NUL = '\u0000';

export function hasNul(value) {
  return String(value ?? '').includes(NUL);
}

/** Legacy read rule: text ends where the first NUL begins. */
export function beforeNul(value) {
  const text = String(value ?? '');
  const at = text.indexOf(NUL);
  return at < 0 ? text : text.slice(0, at);
}

/** New-write rule: NUL is not valid memory text. */
export function assertNoNul(value, label = 'text') {
  if (hasNul(value)) {
    throw new Error(`${label} must not contain NUL (\\u0000); remove the binary byte before storing`);
  }
  return String(value ?? '');
}

/** Ingest paths accept arbitrary host payloads; replace NUL rather than fail a turn. */
export function replaceNul(value) {
  return String(value ?? '').replaceAll(NUL, '\uFFFD');
}
