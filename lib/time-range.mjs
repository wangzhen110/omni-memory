// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * Event-time parsing for time-scoped recall.
 *
 * `ts` is when a row was written. It is not when the thing happened: importing a
 * 2023 transcript today must not make every memory look like it happened today.
 * `event_at` carries the real date, and these helpers turn the several ways a
 * host may supply it (ISO date, epoch ms, "8 May, 2023") into one number.
 */

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
  dec: 11, december: 11,
};

/**
 * 1900-01-01 .. 2200-01-01 in the host's calendar. The UTC bounds are widened
 * by one day on each side: a local midnight in UTC+14 / UTC-12 can fall on the
 * previous or next UTC day, and the exact UTC range must not reject a valid
 * local date at the edge. Date constructors separately enforce the year range,
 * so the margin never admits 1899 or 2200 calendar dates.
 */
const MIN_MS = Date.UTC(1899, 11, 31);
const MAX_MS = Date.UTC(2200, 0, 2);
const MIN_YEAR = 1900;
const MAX_YEAR = 2199;

function plausible(ms) {
  return Number.isFinite(ms) && ms >= MIN_MS && ms < MAX_MS ? ms : null;
}

/**
 * Epoch input carries no calendar intent, so its UTC year is the only stable
 * range check. Keep `plausible()` widened for local calendar dates: a valid
 * 1900-01-01 in UTC+8 starts on 1899-12-31 UTC and must still parse.
 */
function epochMs(value) {
  const ms = plausible(value);
  if (ms == null) return null;
  const year = new Date(ms).getUTCFullYear();
  return year >= MIN_YEAR && year <= MAX_YEAR ? ms : null;
}

export function utcMs(year, month, day) {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  const ms = Date.UTC(year, month - 1, day);
  // Date.UTC rolls 31 February into March; reject instead of silently shifting.
  return new Date(ms).getUTCDate() === day ? plausible(ms) : null;
}

/**
 * Midnight (or the last millisecond of the day) in the host's calendar.
 * `Date.UTC` made a local 01:00 note fall into the previous UTC day, so a
 * `timeRange.from` equal to that local date excluded the note it was meant to
 * include. Calendar-day inputs are local by definition here.
 */
export function localMs(year, month, day, endOfDay = false) {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  if (endOfDay) date.setDate(date.getDate() + 1);
  return plausible(endOfDay ? date.getTime() - 1 : date.getTime());
}

/** Components of a bare calendar date, or null when the text is not one. */
function dateOnlyParts(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
  match = /^(\d{4})[./](\d{1,2})[./](\d{1,2})$/.exec(raw);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
  match = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?$/.exec(raw);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
  match = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(raw);
  if (match && MONTHS[match[2].toLowerCase()] != null) return [Number(match[3]), MONTHS[match[2].toLowerCase()] + 1, Number(match[1])];
  match = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(raw);
  if (match && MONTHS[match[1].toLowerCase()] != null) return [Number(match[3]), MONTHS[match[1].toLowerCase()] + 1, Number(match[2])];
  return null;
}


/**
 * Parse an explicit event time. Accepts epoch milliseconds, `YYYY-MM-DD`,
 * `YYYY/MM/DD`, a full ISO timestamp, and `8 May, 2023` / `May 8, 2023`.
 * Returns null when the value is empty; throws when it is present but unusable,
 * so a typo never becomes silently missing data.
 */
export function parseEventAt(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    const ms = epochMs(value);
    if (ms == null) throw new Error('eventAt must be epoch milliseconds or a date string');
    return ms;
  }
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d{11,14}$/.test(raw)) {
    const ms = epochMs(Number(raw));
    if (ms == null) throw new Error('eventAt is out of the supported range (1900-2200)');
    return ms;
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(raw);
  if (iso) {
    const ms = localMs(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (ms == null) throw new Error(`eventAt is not a real date: ${raw}`);
    return ms;
  }
  const slash = /^(\d{4})[./](\d{1,2})[./](\d{1,2})$/.exec(raw);
  if (slash) {
    const ms = localMs(Number(slash[1]), Number(slash[2]), Number(slash[3]));
    if (ms == null) throw new Error(`eventAt is not a real date: ${raw}`);
    return ms;
  }
  const cjk = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?$/.exec(raw);
  if (cjk) {
    const ms = localMs(Number(cjk[1]), Number(cjk[2]), Number(cjk[3]));
    if (ms == null) throw new Error(`eventAt is not a real date: ${raw}`);
    return ms;
  }
  const dmy = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(raw);
  if (dmy && MONTHS[dmy[2].toLowerCase()] != null) {
    const ms = localMs(Number(dmy[3]), MONTHS[dmy[2].toLowerCase()] + 1, Number(dmy[1]));
    if (ms == null) throw new Error(`eventAt is not a real date: ${raw}`);
    return ms;
  }
  const mdy = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(raw);
  if (mdy && MONTHS[mdy[1].toLowerCase()] != null) {
    const ms = localMs(Number(mdy[3]), MONTHS[mdy[1].toLowerCase()] + 1, Number(mdy[2]));
    if (ms == null) throw new Error(`eventAt is not a real date: ${raw}`);
    return ms;
  }
  if (/^\d{4}$/.test(raw)) {
    return plausible(localMs(Number(raw), 1, 1));
  }
  throw new Error('eventAt must be YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD, YYYY年M月D日, "8 May, 2023", "May 8, 2023", YYYY, or epoch ms');
}

/**
 * Best-effort date found in the text itself. Transcripts and imported notes often
 * say "1:56 pm on 8 May, 2023"; when the host cannot supply eventAt, that header
 * is still far better evidence of when something happened than the write time.
 * Only the first unambiguous date is used, and only when it parses cleanly.
 */
export function inferEventAt(text) {
  const body = String(text ?? '');
  if (!body) return null;
  const iso = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(body);
  if (iso) {
    const ms = localMs(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (ms != null) return ms;
  }
  const cjk = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(body);
  if (cjk) {
    const ms = localMs(Number(cjk[1]), Number(cjk[2]), Number(cjk[3]));
    if (ms != null) return ms;
  }
  const dotted = /(\d{4})[./](\d{1,2})[./](\d{1,2})/.exec(body);
  if (dotted) {
    const ms = localMs(Number(dotted[1]), Number(dotted[2]), Number(dotted[3]));
    if (ms != null) return ms;
  }
  const dmy = /(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})/.exec(body);
  if (dmy && MONTHS[dmy[2].toLowerCase()] != null) {
    const ms = localMs(Number(dmy[3]), MONTHS[dmy[2].toLowerCase()] + 1, Number(dmy[1]));
    if (ms != null) return ms;
  }
  const mdy = /([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/.exec(body);
  if (mdy && MONTHS[mdy[1].toLowerCase()] != null) {
    const ms = localMs(Number(mdy[3]), MONTHS[mdy[1].toLowerCase()] + 1, Number(mdy[2]));
    if (ms != null) return ms;
  }
  return null;
}

/**
 * Normalize a {from, to} window. Both ends are inclusive dates; `to` as a bare
 * date covers the whole day. A missing end is open-ended on that side.
 */
export function normalizeTimeRange(input) {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('timeRange must be an object such as {from:"2023-05-01", to:"2023-05-31"}');
  }
  const fromMs = parseEventAt(input.from);
  let toMs = parseEventAt(input.to);
  if (toMs != null) {
    // A date-only upper bound means "through that day", not "midnight at its
    // start". Use the next local midnight so DST changes cannot shift the end.
    const parts = dateOnlyParts(input.to);
    if (parts) toMs = localMs(parts[0], parts[1], parts[2], true);
  }
  if (fromMs == null && toMs == null) return null;
  if (fromMs != null && toMs != null && fromMs > toMs) {
    throw new Error('timeRange.from must not be after timeRange.to');
  }
  return { fromMs, toMs };
}

/** Local calendar day key, matching SQLite `date(...,'localtime')`. */
export function localDateKey(ms) {
  const value = Number(ms);
  // A malformed timestamp must not enter a bucket key as "NaN-NaN-NaN".
  const date = new Date(Number.isFinite(value) ? value : 0);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Human label for a window, used in tool output. */
export function describeTimeRange(range) {
  if (!range) return 'all time';
  const day = ms => (ms == null ? null : localDateKey(ms));
  if (range.fromMs != null && range.toMs != null) return `${day(range.fromMs)} .. ${day(range.toMs)}`;
  if (range.fromMs != null) return `from ${day(range.fromMs)}`;
  return `through ${day(range.toMs)}`;
}

/** Bucket key for enumerate grouping. */
export function timeGroupKey(ms, groupBy = 'day') {
  const day = localDateKey(ms);
  if (groupBy === 'month') return day.slice(0, 7);
  if (groupBy === 'year') return day.slice(0, 4);
  return day;
}
