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

/** Chinese words that look like a 2-4 character name but are not people. */
const CJK_NAME_STOP = new Set([
  '今天', '昨天', '明天', '前天', '后天', '当天', '今年', '去年', '明年', '前年',
  '上周', '下周', '本周', '这周', '上个月', '下个月', '这个月', '周末', '周一',
  '周二', '周三', '周四', '周五', '周六', '周日', '星期', '上午', '下午',
  '中午', '晚上', '早上', '凌晨', '公司', '学校', '公园', '餐厅', '饭店',
  '医院', '机场', '车站', '酒店', '超市', '商场', '银行', '大学', '家里',
  '北京', '上海', '广州', '深圳', '杭州', '成都', '重庆', '武汉', '西安',
  '南京', '天津', '苏州', '长沙', '郑州', '青岛', '济南', '德州', '庆云',
]);

/**
 * Chinese person mentions are cue-driven: a bare 2-4 character run matches too
 * many places and common words. Only names after 和/跟/与/同/叫/… or at the
 * start of a sentence followed by a verb are accepted.
 */
const CJK_VERB = '去|来|说|问|讲|在|吃|喝|玩|看|买|卖|做|写|读|唱|跳|跑|走|坐|住|工作|学习|上班|下班|回家|开会|旅行|旅游|结婚|离婚|生病|笑|哭|等|找|送|带|接|帮|让|被|把|跟|和|与|同|喜欢|爱|想|要|会|能|开始|结束|完成|参加|举办|发生|去世|出生|一起|一块|吃饭';
const CJK_CUE = '和|跟|与|同|叫|是|找|给(?:了)?|帮|让|被';
const CJK_SURNAME_START = new Set('赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣邓郁单杭洪包诸左石崔吉钮龚'.split(''));
const CJK_PLACE_SUFFIX = /(?:市|省|县|区|镇|村|路|街|州|公园|公司|学校|医院|机场|车站|饭店|餐厅|酒店|超市|商场|大学|银行)$/u;

/** Capitalised verbs that often start a sentence but are not participants. */
const SENTENCE_VERB_STOP = new Set([
  'bought', 'went', 'got', 'had', 'did', 'made', 'took', 'saw', 'met', 'started',
  'stopped', 'moved', 'visited', 'joined', 'left', 'received', 'graduated',
  'married', 'divorced', 'changed', 'switched', 'adopted', 'won', 'lost',
  'found', 'built', 'cooked', 'ate', 'drank', 'read', 'wrote', 'called',
  'asked', 'told', 'said', 'thought', 'felt', 'knew', 'learned', 'worked',
  'played', 'watched', 'listened', 'looked', 'helped', 'tried', 'decided',
]);

const RELATIVE = /(?:\b(?:yesterday|today|tomorrow|last (?:night|week|month|year|summer|winter|spring|autumn|fall)|next (?:week|month|year)|this (?:morning|afternoon|evening|week|month|year)|the other day|a few days ago|recently|\d+ (?:days?|weeks?|months?|years?) ago)\b|前天|昨天|今天|明天|后天|大后天|上周|上星期|下星期|下周|上个月|上月|下个月|去年|前年|今年|明年|这周|本周|这个月|本月|前些天|最近|\d+\s*(?:天|周|星期|个月|年)(?:前|后))/i;

const DAY = 86_400_000;
/** Relative expression → offset in days from the day it was said. */
function relativeOffset(phrase) {
  const text = String(phrase ?? '').toLowerCase();
  const countedZh = /(\d+)\s*(个月|年|周|星期|天)\s*(前|后)/.exec(text);
  if (countedZh) {
    const n = Number(countedZh[1]) * (countedZh[3] === '前' ? -1 : 1);
    const unit = countedZh[2];
    if (unit === '天') return n;
    if (unit === '周' || unit === '星期') return 7 * n;
    if (unit === '个月') return 30 * n;
    return 365 * n;
  }
  if (/大后天/.test(text)) return 3;
  if (/后天/.test(text)) return 2;
  if (/前天/.test(text)) return -2;
  if (/昨天|昨儿/.test(text)) return -1;
  if (/今天|今儿/.test(text)) return 0;
  if (/明天|明儿/.test(text)) return 1;
  if (/上星期|上周/.test(text)) return -7;
  if (/下星期|下周/.test(text)) return 7;
  if (/这周|本周/.test(text)) return 0;
  if (/上个月|上月/.test(text)) return -30;
  if (/下个月/.test(text)) return 30;
  if (/这个月|本月/.test(text)) return 0;
  if (/前年/.test(text)) return -730;
  if (/去年/.test(text)) return -365;
  if (/今年/.test(text)) return 0;
  if (/明年/.test(text)) return 365;
  if (/前些天|最近/.test(text)) return -3;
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
    if (cjk && !CJK_NAME_STOP.has(cjk[1]) && !CJK_PLACE_SUFFIX.test(cjk[1])) names.push(cjk[1]);
  }
  return unique(names);
}

/** Named people mentioned inside the sentence, minus sentence-initial noise. */
function mentionedNames(body, exclude) {
  const text = String(body);
  const seen = new Set(exclude.filter(Boolean).map(name => String(name).toLowerCase()));
  const names = [];
  for (const match of text.matchAll(LATIN_NAME)) {
    const name = clean(match[2]);
    const key = name.toLowerCase();
    if (!name || NAME_STOP.has(key) || seen.has(key)) continue;
    if (/^(?:hi|hey|hello|thanks|thank|good|great|ok|okay|bye)\b/i.test(name)) continue;
    if (MONTH_WORDS.test(name)) continue;
    // "Bought a car" is a sentence-initial verb, not a person.
    const start = (match.index ?? 0) + String(match[1] ?? '').length;
    const sentenceStart = start === 0 || /[.!?。！？\n]\s*$/.test(text.slice(0, start));
    if (sentenceStart && SENTENCE_VERB_STOP.has(key)) continue;
    names.push(name);
    seen.add(key);
  }
  const trimCjk = name => {
    let value = name;
    const suffix = new RegExp(`(?:${CJK_VERB})$`, 'u');
    while (value.length > 2 && suffix.test(value)) value = value.slice(0, -1);
    // A three-character capture like 李四去 is 李四 + the verb 去.
    while (value.length > 3 && suffix.test(value)) value = value.slice(0, -1);
    return value;
  };
  const addCjk = name => {
    const cleaned = trimCjk(name);
    if (!cleaned || CJK_NAME_STOP.has(cleaned) || CJK_PLACE_SUFFIX.test(cleaned) || seen.has(cleaned)) return;
    names.push(cleaned);
    seen.add(cleaned);
  };
  const cued = new RegExp(`(?:${CJK_CUE})([\\u4e00-\\u9fa5]{2,3})(?=${CJK_VERB}|$|[，。,.!?！？\\s])`, 'gu');
  for (const match of text.matchAll(cued)) addCjk(match[1]);
  const leading = new RegExp(`^\\s*([\\u4e00-\\u9fa5]{2,3})(?=${CJK_VERB}|$|[，。,.!?！？\\s])`, 'u');
  const lead = leading.exec(text);
  if (lead && (CJK_SURNAME_START.has(lead[1][0]) || /^[小阿老]/u.test(lead[1]))) addCjk(lead[1]);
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
  // Achievement is more specific than "got": "got a promotion" is an
  // achievement, not a generic state change.
  if (ACHIEVEMENT.test(body)) return 'achievement';
  if (STATE_CHANGE.test(body)) return 'state_change';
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
  if (raw.length < 5) return null;

  const headerMatch = TURN_HEADER.exec(raw);
  const header = headerMatch ? headerMatch[1] : null;
  let body = (headerMatch ? raw.slice(headerMatch[0].length) : raw).trim();

  // Strip a leading timestamp phrase such as `1:25 pm on 9 July, 2023`.
  body = body
    .replace(/^\d{1,2}:\d{2}\s*(?:am|pm)?\s*(?:on\s+)?/i, '')
    .replace(/^(?:on\s+)?(?:\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{4}-\d{1,2}-\d{1,2})\s*/i, '')
    .trim();

  const speakers = speakerNames(body);
  const speaker = speakers[0] ?? null;
  const where = placeOf(body, speakers);
  const mentions = mentionedNames(body, [...speakers, where].filter(Boolean));
  // "Who took part" is not only the line speaker: "we had dinner with Jon"
  // involves both. Mentions found through person cues join the participant set,
  // while `speaker` keeps the original attribution.
  const participants = unique([...speakers, ...mentions]).slice(0, 12);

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
    const stated = /(\d{4}-\d{1,2}-\d{1,2}|\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/.exec(body);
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

