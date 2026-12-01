// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DEFAULT_DATA, allQuestions, capAnswerHits, extractiveAnswer, isRetryableStatus, mergeEventRankedHits, parseSubQueries, pickFinalAnswer, readDataset, searchPaged, ruleJudge, subsetQuestions, tokenF1, withRetry } from '../bench/locomo-lib.mjs';

// The corpus is gitignored (2.8 MB, fetched with `node bench/fetch-public.mjs`),
// so a fresh clone must skip the sampling tests instead of failing to load.
const hasData = existsSync(DEFAULT_DATA);
const data = hasData ? readDataset() : null;
const needData = hasData ? {} : { skip: 'bench/data/locomo10.json not fetched' };

test('subsetQuestions is deterministic for a fixed seed and keeps the exact size', needData, () => {
  const rows = allQuestions(data, { granularity: 'turn' });
  const a = subsetQuestions(rows, { size: 120, seed: 42 });
  const b = subsetQuestions(rows, { size: 120, seed: 42 });
  assert.equal(a.length, 120);
  assert.deepEqual(a.map(row => row.question), b.map(row => row.question));
  const c = subsetQuestions(rows, { size: 120, seed: 43 });
  assert.notDeepEqual(a.map(row => row.question), c.map(row => row.question));
});

test('subsetQuestions keeps every category represented', needData, () => {
  const rows = allQuestions(data, { granularity: 'turn' });
  const subset = subsetQuestions(rows, { size: 120, seed: 42 });
  const allCategories = new Set(rows.map(row => row.category));
  assert.deepEqual(new Set(subset.map(row => row.category)), allCategories);
});

test('mergeEventRankedHits switches primary order without changing membership', () => {
  const events = [
    { kind: 'event', id: 10, ownerKind: 'note', ownerId: 1, source: 's1', text: 'event one' },
    { kind: 'event', id: 12, ownerKind: 'note', ownerId: 3, source: 's3', text: 'event three' },
  ];
  const ranked = [
    { kind: 'note', id: 2, source: 's2', text: 'ranked two' },
    { kind: 'note', id: 1, source: 's1', text: 'ranked one' },
  ];
  const eventFirst = mergeEventRankedHits(events, ranked, { hydrate: true, order: 'events-first' });
  const rankedFirst = mergeEventRankedHits(events, ranked, { hydrate: true, order: 'ranked-first' });
  assert.deepEqual(eventFirst.map(hit => hit.text), ['event one', 'event three', 'ranked two']);
  assert.deepEqual(rankedFirst.map(hit => hit.text), ['ranked two', 'event one', 'event three']);
  assert.equal(eventFirst.length, rankedFirst.length, 'both orders keep the same membership');
  const key = hit => (hit.ownerKind ? `${hit.ownerKind}#${hit.ownerId}` : `${hit.kind}#${hit.id}`);
  assert.deepEqual(new Set(eventFirst.map(key)), new Set(rankedFirst.map(key)));
  assert.throws(() => mergeEventRankedHits(events, ranked, { order: 'unknown' }), /unknown event order/);
});

test('capAnswerHits keeps the full event budget unless explicitly capped', () => {
  const hits = Array.from({ length: 22 }, (_, i) => ({ kind: 'event', id: i, text: `event ${i}` }));
  assert.equal(capAnswerHits(hits, 0).length, 22);
  assert.equal(capAnswerHits(hits, 10).length, 10);
  assert.equal(capAnswerHits(hits, 0)[0].id, 0);
  assert.equal(capAnswerHits(null, 0).length, 0);
});

test('extractiveAnswer prefers a date for "when" questions', () => {
  const hits = [
    { text: 'Alice: I visited the museum on 7 May 2023 with Bob.' },
    { text: 'Bob: The museum was crowded.' },
  ];
  const answer = extractiveAnswer('When did Alice visit the museum?', hits);
  assert.match(answer, /May 2023/);
});

test('extractiveAnswer prefers a number for "how many" questions', () => {
  const hits = [{ text: 'Alice: We bought 3 tickets for the concert.' }];
  const answer = extractiveAnswer('How many tickets did they buy?', hits);
  assert.match(answer, /\b3\b/);
});

test('ruleJudge accepts verbatim containment but rejects a different answer', () => {
  assert.equal(ruleJudge('She moved on 7 May 2023.', '7 May 2023').correct, true);
  assert.equal(ruleJudge('Alice', '7 May 2023').correct, false);
  assert.equal(ruleJudge('Alice', 'alice').correct, true);
  assert.equal(tokenF1('Alice bought a piano', 'Alice bought a piano'), 1);
});

test('isRetryableStatus retries transient failures but not auth or balance errors', () => {
  for (const status of [0, 408, 429, 500, 502, 503]) assert.equal(isRetryableStatus(status), true, String(status));
  for (const status of [400, 401, 403, 404, 422]) assert.equal(isRetryableStatus(status), false, String(status));
});

test('withRetry backs off and gives up after the attempt budget', async () => {
  const delays = [];
  const sleep = async ms => { delays.push(ms); };
  let calls = 0;
  const value = await withRetry(async () => {
    calls += 1;
    if (calls < 3) throw new Error('transient');
    return 'ok';
  }, { attempts: 3, baseDelayMs: 100, sleep });
  assert.equal(value, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);

  const fatal = Object.assign(new Error('no balance'), { retryable: false });
  let attempts = 0;
  await assert.rejects(withRetry(async () => { attempts += 1; throw fatal; }, { attempts: 3, baseDelayMs: 10, sleep }), /no balance/);
  assert.equal(attempts, 1);
});

test('pickFinalAnswer prefers the tagged answer line, then the last line', () => {
  assert.equal(pickFinalAnswer('She moved twice.\nAnswer: 2022'), '2022');
  assert.equal(pickFinalAnswer('reasoning\n2022'), '2022');
  assert.equal(pickFinalAnswer('答案：巴黎'), '巴黎');
  assert.equal(pickFinalAnswer('   '), '');
});

test('parseSubQueries strips numbering and filler and caps the count', () => {
  assert.deepEqual(parseSubQueries('1. Melanie pottery\n2. "camping photos"\n3. third one', 2), ['Melanie pottery', 'camping photos']);
  assert.deepEqual(parseSubQueries('- none\n- n/a'), []);
  assert.deepEqual(parseSubQueries(''), []);
});

test('searchPaged pages past the 30-hit cap and drops repeats', async () => {
  const calls = [];
  const fake = {
    call: async (name, args) => {
      calls.push({ name, limit: args.limit, offset: args.offset });
      const rows = Math.max(0, Math.min(args.limit, 60 - args.offset));
      return {
        value: {
          hits: Array.from({ length: rows }, (_, i) => ({ kind: 'note', source: `locomo:s:${args.offset + i}`, text: `t${args.offset + i}` })),
        },
      };
    },
  };
  const hits = await searchPaged(fake, { query: 'q', scope: 's', k: 60 });
  assert.equal(hits.length, 60);
  assert.deepEqual(calls.map(call => call.offset), [0, 30]);
  assert.equal(new Set(hits.map(hit => hit.source)).size, 60);
});