// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Environment numbers were read with `Number(...)` directly. A typo such as
 * `OMNI_SEMANTIC_BATCH=abc` produced NaN and silently disabled a whole route.
 * Keep every optional numeric setting bounded and fall back on bad input.
 */
export function boundedInt(value, fallback, min, max) {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw == null || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

/** Same fallback/clamp contract for fractional settings such as boosts. */
export function boundedNumber(value, fallback, min, max) {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw == null || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}
