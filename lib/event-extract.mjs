// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * Deterministic event extraction.
 *
 * A memory row is a *record*; what recall actually needs is the *event* inside
 * it: who took part, what happened, when, where. This module turns one row's
 * text into one event tuple without a model call, so it can run on every write
 * and over an existing store without a per-row bill.
 *
 * Design rules:
 *  - unknown stays unknown; no field is guessed to fill a slot
 *  - every field is traceable to a substring of the source text
 *  - the tuple is a derived index: re-extracting over `notes` must reproduce it
 */

import { inferEventAt } from './time-range.mjs';

/** Words that look like names at a sentence start but are not participants. */
const NAME_STOP = new Set([
  'i', 'we', 'you', 'he', 'she', 'they', 'it', 'the', 'a', 'an', 'and', 'but', 'so',
  'if', 'when', 'what', 'why', 'how', 'where', 'who', 'my', 'our', 'your', 'his',
  'her', 'their', 'this', 'that', 'these', 'those', 'there', 'here', 'oh', 'yeah',
  'yes', 'no', 'well', 'also', 'then', 'now', 'today', 'yesterday', 'tomorrow',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'just', 'like', 'really',
  'maybe', 'sure', 'thanks', 'thank', 'hi', 'hey', 'hello', 'good', 'great',
  'ok', 'okay', 'not', 'do', 'did', 'does', 'is', 'are', 'was', 'were', 'be',
  'have', 'has', 'had', 'can', 'could', 'would', 'should', 'will', 'shall',
  'one', 'two', 'three', 'some', 'all', 'every', 'after', 'before', 'because',
]);

const RELATIVE = /\b(yesterday|today|tomorrow|last (?:night|week|month|year|summer|winter|spring|autumn|fall)|next (?:week|month|year)|this (?:morning|afternoon|evening|week|month|year)|the other day|a few days ago|recently|\d+ (?:days?|weeks?|months?|years?) ago)\b/i;

const DAY = 86_400_000;
/** Relative expression → offset in days from the day it was said. */
function relativeOffset(phrase) {
  const text = String(phrase ?? '').toLowerCase();
  const counted = /(\d+)\s+(days?|weeks?|months?|years?)\s+ago/.exec(text);
  if (counted) {
    const n = Number(counted[1]);
    const unit = counted[2];
    if (/day/.test(unit)) return -n;
    if (/week/.test(unit)) return -7 * n;
    if (/month/.test(unit)) return -30 * n;
    return -365 * n;
  }
  if (/a few days ago/.test(text)) return -4;
  if (/yesterday|last night/.test(text)) return -1;
  if (/today|this (morning|afternoon|evening)/.test(text)) return 0;
  if (/last week/.test(text)) return -7;
  if (/last month/.test(text)) return -30;
  if (/last year/.test(text)) return -365;
  if (/last (summer|winter|spring|autumn|fall)/.test(text)) return -180;
  if (/the other day|recently/.test(text)) return -3;
  if (/tomorrow/.test(text)) return 1;
  if (/next week/.test(text)) return 7;
  if (/next month/.test(text)) return 30;
  if (/next year/.test(text)) return 365;
  return null;
}

const STATE_CHANGE = /\b(started|stopped|began|quit|moved|bought|sold|got|received|graduated|married|divorced|broke up|changed|switched|joined|left|adopted|passed away|died)\b/i;
const PLAN = /\b(will|going to|plan(?:ning)?|intend|next (?:week|month|year)|tomorrow|soon|hope to|want to)\b/i;
const SOCIAL = /\b(met|meet|met up|visited|visit|party|dinner|lunch|breakfast|coffee|wedding|birthday|concert|trip|travel(?:led|ed)?)\b/i;
const ROUTINE = /\b(usually|every (?:day|week|morning|night)|often|always|sometimes|routine)\b/i;
const ACHIEVEMENT = /\b(won|award|prize|promoted|promotion|graduated|degree|medal|champion|record)\b/i;

const MONTH_WORDS = /\b(january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;

/** `[D1:3] 1:25 pm on 9 July, 2023 ` — benchmark and transcript headers. */
const TURN_HEADER = /^\s*\[([^\]\n]{1,64})\]\s*/;

const LATIN_NAME = /(^|[^\p{L}])([A-Z][a-z]{1,15}(?:\s+[A-Z][a-z]{1,15}){0,2})(?=$|[^\p{L}])/gu;

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

/** Participants declared by `Name:` / `名字：` line prefixes. */
function speakerNames(body) {
  const names = [];
  for (const line of String(body).split('\n')) {
    const latin = /^\s*([A-Z][\p{L}'’.-]*(?:\s+[A-Z][\p{L}'’.-]*){0,2})\s*:/u.exec(line);
    if (latin && !NAME_STOP.has(latin[1].toLowerCase())) names.push(clean(latin[1]));
    const cjk = /^\s*([\u4e00-\u9fa5]{2,4})\s*[:：]/.exec(line);
    if (cjk) names.push(cjk[1]);
  }
  return unique(names);
}

/** Capitalised names mentioned inside the sentence, minus sentence-initial noise. */
function mentionedNames(body, exclude) {
  const seen = new Set(exclude.map(name => name.toLowerCase()));
  const names = [];
  for (const match of String(body).matchAll(LATIN_NAME)) {
    const name = clean(match[2]);
    const key = name.toLowerCase();
    if (!name || NAME_STOP.has(key) || seen.has(key)) continue;
    if (/^(?:hi|hey|hello|thanks|thank|good|great|ok|okay|bye)\b/i.test(name)) continue;
    if (MONTH_WORDS.test(name)) continue;
    names.push(name);
    seen.add(key);
  }
  return unique(names).slice(0, 8);
}

function placeOf(body, exclude) {
  const latin = /\b(?:in|at|to|from|near|visit(?:ed|ing)?)\s+(?:the\s+)?([A-Z][\p{L}'’.-]+(?:\s+[A-Z][\p{L}'’.-]+){0,2})\b/u.exec(body);
  if (latin) {
    const place = clean(latin[1]);
    const lower = place.toLowerCase();
    const blocked = exclude.some(name => name.toLowerCase() === lower)
      || NAME_STOP.has(lower) || MONTH_WORDS.test(place);
    if (!blocked && place.length >= 3) return place;
  }
  const cjk = /(?:在|去|到|从)([\u4e00-\u9fa5]{2,12}?(?:市|省|县|区|镇|村|公园|餐厅|酒店|公司|学校|医院|机场|车站))/.exec(body);
  return cjk ? cjk[1] : null;
}

function typeOf(body) {
  if (STATE_CHANGE.test(body)) return 'state_change';
  if (ACHIEVEMENT.test(body)) return 'achievement';
  if (PLAN.test(body)) return 'plan';
  if (SOCIAL.test(body)) return 'social';
  if (ROUTINE.test(body)) return 'routine';
  return 'action';
}

/**
 * Extract one event tuple from a row's text.
 *
 * @param {string} text  the stored memory body
 * @param {{ eventAt?: number|null, source?: string|null }} [options]
 * @returns {null|{what:string, participants:string[], mentions:string[], speaker:string|null,
 *   whenAt:number|null, whenText:string|null, whenKind:string, where:string|null,
 *   type:string, header:string|null, confidence:number}}
 */
export function extractEvent(text, { eventAt = null } = {}) {
  const raw = String(text ?? '').trim();
  if (raw.length < 8) return null;

  const headerMatch = TURN_HEADER.exec(raw);
  const header = headerMatch ? headerMatch[1] : null;
  let body = (headerMatch ? raw.slice(headerMatch[0].length) : raw).trim();

  // Strip a leading timestamp phrase such as `1:25 pm on 9 July, 2023`.
  body = body
    .replace(/^\d{1,2}:\d{2}\s*(?:am|pm)?\s*(?:on\s+)?/i, '')
    .replace(/^(?:on\s+)?(?:\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{4}-\d{1,2}-\d{1,2})\s*/i, '')
    .trim();

  const participants = speakerNames(body);
  const speaker = participants[0] ?? null;
  const mentions = mentionedNames(body, participants);
  const where = placeOf(body, participants);

  const what = clean(body
    .split('\n')
    .map(line => line.replace(/^\s*(?:[A-Z][\p{L}'’.-]*(?:\s+[A-Z][\p{L}'’.-]*){0,2}|[\u4e00-\u9fa5]{2,4})\s*[:：]\s*/u, ''))
    .join(' '))
    .slice(0, 240);
  if (!what) return null;

  const anchor = eventAt != null && Number.isFinite(Number(eventAt)) ? Number(eventAt) : null;
  let whenAt = null;
  let whenText = null;
  let whenKind = 'none';

  // 1. A date stated inside the sentence outranks the record's own date.
  const bodyDate = inferEventAt(body);
  if (bodyDate != null) {
    whenAt = bodyDate;
    const stated = /(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/.exec(body);
    whenText = stated ? clean(stated[1]) : null;
    whenKind = 'absolute';
  } else {
    const relative = RELATIVE.exec(body);
    // 2. A relative phrase is kept verbatim and the record's own date becomes
    //    the anchor. The resolved day is deliberately NOT stored: "yesterday"
    //    is relative to the speaker's day, and overwriting the anchor with an
    //    offset silently shifts every month/year answer by one unit.
    if (anchor != null) {
      whenAt = anchor;
      whenText = relative ? clean(relative[0]) : null;
      whenKind = relative ? 'relative' : 'absolute';
    } else if (inferEventAt(raw) != null) {
      // 3. No host-supplied date, but the record itself carries one (a
      //    transcript header such as `1:25 pm on 9 July, 2023`).
      whenAt = inferEventAt(raw);
      whenText = relative ? clean(relative[0]) : null;
      whenKind = relative ? 'relative' : 'absolute';
    } else if (relative) {
      whenText = clean(relative[0]);
      whenKind = 'relative';
    }
  }

  const confidence = Number((
    0.4
    + (whenAt != null ? 0.2 : 0)
    + (participants.length ? 0.2 : 0)
    + (mentions.length || where ? 0.1 : 0)
    + (what.length >= 24 ? 0.1 : 0)
  ).toFixed(2));

  return {
    what,
    participants,
    mentions,
    speaker,
    whenAt,
    whenText,
    whenKind,
    where,
    type: typeOf(body),
    header,
    confidence: Math.min(0.95, confidence),
  };
}

/** Explicit resolution for a caller that asked for the shifted day. */
export function resolveRelativeDate(anchorMs, phrase) {
  const offset = relativeOffset(phrase);
  if (offset == null || anchorMs == null) return null;
  return Number(anchorMs) + offset * DAY;
}

