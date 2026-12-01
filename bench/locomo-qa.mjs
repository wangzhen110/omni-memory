// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * LoCoMo end-to-end QA harness (answer layer).
 *
 * `public-retrieval.mjs` answers "did the right turn come back". This answers
 * "did the memory produce the right answer", which is the number people compare
 * against mem0 / Zep style tables. Two halves are pluggable:
 *
 *   generation  extractive (default, deterministic, no network) | llm (OpenAI-compatible)
 *   judging     rule (default, deterministic)                    | llm
 *
 * The local-only path (extractive + rule) is honest but not equivalent to the
 * official LoCoMo judge, and the JSON says so (`mode: 'local-qa'`). With an
 * endpoint configured (`OMNI_QA_API_KEY` + optional `OMNI_QA_BASE_URL`,
 * `OMNI_QA_MODEL`, `OMNI_QA_JUDGE_MODEL`) the same script runs the LLM path and
 * records the token bill in `tokenAccounting`.
 *
 * Usage:
 *   node bench/locomo-qa.mjs --limit 500 --seed 42 --out docs/evidence/locomo-qa-4.7.0.json
 *   node bench/locomo-qa.mjs --limit 500 --generator llm --judge llm   # needs a key
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { boot } from '../test/helpers.mjs';
import { inferEventAt } from '../lib/time-range.mjs';
import { DEFAULT_DATA, allQuestions, capAnswerHits, datasetSha256, extractiveAnswer, isRetryableStatus, parseSubQueries, pickFinalAnswer, readDataset, ruleJudge, searchPaged, subsetQuestions, tokenF1, withRetry, writeCorpus } from './locomo-lib.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const dataPath = path.resolve(option('--data', DEFAULT_DATA));
const limit = Math.max(0, Number(option('--limit', 500)));
const seed = Number(option('--seed', 42));
const K = Math.max(1, Number(option('--k', 10)));
// Independent answer-layer cap. 0 (default) means "feed everything retrieval
// returned"; set a positive value only when intentionally comparing unequal
// context budgets.
const answerK = Math.max(0, Number(option('--answer-k', 0)));
const generator = option('--generator', 'extractive');
const judge = option('--judge', 'rule');
const outPath = option('--out', '');
const resume = process.argv.includes('--resume');
const checkpoint = Math.max(1, Number(option('--checkpoint', 50)));
const contextWindow = Math.max(0, Math.min(2, Number(option('--ctx', 2))));
const promptVersion = String(option('--prompt', 'v1'));
const decompose = process.argv.includes('--decompose');
const granularity = String(option('--granularity', 'turn'));
const snippetChars = Math.max(120, Number(option('--snippet', 420)));
const timeMode = String(option('--time-mode', 'off'));
const timeCap = Math.max(K, Number(option('--time-cap', 60)));
const timePages = Math.max(1, Number(option('--time-pages', 4)));
const anchorDate = process.argv.includes('--anchor-date');
const anchorSource = String(option('--anchor-source', 'event'));
const eventArm = String(option('--event-arm', 'off'));
const eventK = Math.max(4, Number(option('--event-k', 24)));
const entityFilter = process.argv.includes('--entity-filter');
const hydrateEvents = process.argv.includes('--hydrate-events');
const concurrency = Math.max(1, Math.min(16, Number(option('--concurrency', 1)) || 1));

/** Capitalised names in the question: the facet a conversation search should honour. */
function questionEntities(question) {
  const stop = new Set(['when', 'what', 'where', 'who', 'why', 'how', 'which', 'did', 'does', 'was', 'were', 'has', 'have', 'the', 'and', 'for', 'with', 'from', 'that', 'this']);
  const names = [];
  for (const match of String(question).matchAll(/(^|[^\p{L}])([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15})?)(?=$|[^\p{L}])/gu)) {
    const name = match[2];
    if (!stop.has(name.toLowerCase())) names.push(name);
  }
  return [...new Set(names)].slice(0, 3);
}
const subK = Math.max(0, Number(option('--subk', 0)));
const onlyCategories = String(option('--only-categories', ''))
  .split(',')
  .map(value => value.trim())
  .filter(Boolean)
  .map(Number);

if (!['v1', 'v2', 'v3', 'v4'].includes(promptVersion)) throw new Error(`unknown --prompt ${promptVersion}`);
if (!['turn', 'session'].includes(granularity)) throw new Error(`unknown --granularity ${granularity}`);
if (!['off', 'expand'].includes(timeMode)) throw new Error(`unknown --time-mode ${timeMode}`);
if (!['off', 'events', 'events+ranked'].includes(eventArm)) throw new Error(`unknown --event-arm ${eventArm}`);
if (onlyCategories.some(value => !Number.isFinite(value))) throw new Error(`unknown --only-categories ${option('--only-categories', '')}`);

if (!['extractive', 'llm'].includes(generator)) throw new Error(`unknown --generator ${generator}`);
if (!['rule', 'llm'].includes(judge)) throw new Error(`unknown --judge ${judge}`);
if ((generator === 'llm' || judge === 'llm') && !process.env.OMNI_QA_API_KEY) {
  throw new Error('LLM generation/judging needs OMNI_QA_API_KEY (OpenAI-compatible endpoint)');
}

const QA_BASE_URL = String(process.env.OMNI_QA_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
const QA_MODEL = String(process.env.OMNI_QA_MODEL ?? 'gpt-4o-mini');
const QA_JUDGE_MODEL = String(process.env.OMNI_QA_JUDGE_MODEL ?? QA_MODEL);
const tokenAccounting = { prompt: 0, completion: 0, total: 0, calls: 0 };

async function llmComplete(model, messages, { temperature = 0 } = {}) {
  return withRetry(async () => {
    const response = await fetch(`${QA_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.OMNI_QA_API_KEY}`,
      },
      body: JSON.stringify({ model, messages, temperature }),
      signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) {
      const body = (await response.text()).slice(0, 300);
      const error = new Error(`LLM ${response.status}: ${body}`);
      error.status = response.status;
      error.retryable = isRetryableStatus(response.status);
      throw error;
    }
    const payload = await response.json();
    const usage = payload.usage ?? {};
    tokenAccounting.prompt += Number(usage.prompt_tokens ?? 0);
    tokenAccounting.completion += Number(usage.completion_tokens ?? 0);
    tokenAccounting.total += Number(usage.total_tokens ?? 0);
    tokenAccounting.calls += 1;
    return String(payload.choices?.[0]?.message?.content ?? '').trim();
  }, { attempts: 3, baseDelayMs: 1000, onRetry: ({ attempt, error }) => console.error(`retry ${attempt}: ${error.message}`) });
}

async function llmAnswer(question, hits) {
  const memories = hits.map((hit, index) => {
    const source = hit.source ? `[${hit.source}]` : '';
    return `${index + 1}. ${hit._date ? `<t:${hit._date}> ` : ''}${source} ${String(hit.text ?? hit.snippet ?? '').replace(/\s+/g, ' ').slice(0, snippetChars)}`;
  }).join('\n');
  const reply = await llmComplete(QA_MODEL, [
    { role: 'system', content: 'You answer questions from retrieved memories only. Reply with a short answer (a few words), or 未知 if the memories do not contain it. Do not explain.' },
    { role: 'user', content: `Memories:\n${memories}\n\nQuestion: ${question}\nAnswer:` },
  ]);
  return reply.split('\n')[0].trim();
}

/**
 * v2 answer prompt: the v1 prompt lets the model answer "未知", which is never a
 * correct answer on LoCoMo and silently converts an uncertain guess into a wrong
 * one. v2 forces a best guess, allows one short reasoning line, and keeps the
 * answer on its own final line so extraction stays deterministic.
 */
async function llmAnswerV2(question, hits) {
  const memories = hits.map((hit, index) => {
    const source = hit.source ? `[${hit.source}]` : '';
    return `${index + 1}. ${hit._date ? `<t:${hit._date}> ` : ''}${source} ${String(hit.text ?? hit.snippet ?? '').replace(/\s+/g, ' ').slice(0, snippetChars)}`;
  }).join('\n');
  const reply = await llmComplete(QA_MODEL, [
    {
      role: 'system',
      content: [
        'You answer a question about a long personal conversation, using the retrieved memories plus ordinary world knowledge.',
        'Rules:',
        '- Always give your single best concrete answer. Never reply 未知, "unknown", "not mentioned" or "cannot determine".',
        '- If the memories only partly cover the question, answer from the part they do cover and from the most plausible reading of it.',
        '- For counting questions answer with a number; for time questions answer with the date or relative time the memories imply.',
        '- Think at most two short sentences, then write the final answer alone on the last line.',
      ].join('\n'),
    },
    { role: 'user', content: `Memories:\n${memories}\n\nQuestion: ${question}` },
  ]);
  return pickFinalAnswer(reply);
}

/**
 * Multi-hop retrieval aid: ask the model for the 1-2 extra look-ups a
 * multi-hop question needs ("who did X travel with" -> "X travel", "companion").
 * The original question always keeps the first slot, so a bad decomposition can
 * only cost budget, never the baseline query. Returns [] when the reply yields
 * nothing usable, and the caller falls back to single-query retrieval.
 */
async function llmDecompose(question) {
  let reply = '';
  try {
    reply = await llmComplete(QA_MODEL, [
      {
        role: 'system',
        content: [
          'You write extra search queries for a memory retrieval system that stores short turns of a long personal conversation.',
          'Given a question, write at most 2 additional queries that would help find the supporting turns.',
          'Each query must be a short literal phrase (2-6 words) likely to appear in the conversation text, e.g. a person name, a place, an event, a month.',
          'Write one query per line, no numbering, no explanation, no quotes. If the question needs no extra look-up, output nothing.',
        ].join('\n'),
      },
      { role: 'user', content: `Question: ${question}` },
    ]);
  } catch {
    return [];
  }
  return parseSubQueries(reply, 2);
}

/**
 * v3 = v2 + "the answer is often a union of facts spread over several memories".
 * Inspecting the 4.7.2 multi-hop failures shows they are not chaining failures but
 * coverage failures: gold is a list ("pottery, camping, painting, swimming") and the
 * model returns only the subset it happened to read. v3 makes the union explicit.
 */
async function llmAnswerV3(question, hits) {
  const memories = hits.map((hit, index) => {
    const source = hit.source ? `[${hit.source}]` : '';
    return `${index + 1}. ${hit._date ? `<t:${hit._date}> ` : ''}${source} ${String(hit.text ?? hit.snippet ?? '').replace(/\s+/g, ' ').slice(0, snippetChars)}`;
  }).join('\n');
  const reply = await llmComplete(QA_MODEL, [
    {
      role: 'system',
      content: [
        'You answer a question about a long personal conversation, using the retrieved memories plus ordinary world knowledge.',
        'Rules:',
        '- Always give your single best concrete answer. Never reply 未知, "unknown", "not mentioned" or "cannot determine".',
        '- If the memories only partly cover the question, answer from the part they do cover and from the most plausible reading of it.',
        '- The expected answer is often a LIST of items mentioned in different memories. Read every memory, collect all items that the question asks about, and answer with their union as one comma-separated list.',
        '- Never stop at the first item you find; a second memory often adds another one.',
        '- For counting questions count every distinct instance across all memories and answer with a number; for time questions answer with the date or relative time the memories imply.',
        '- Think at most two short sentences, then write the final answer alone on the last line.',
      ].join('\n'),
    },
    { role: 'user', content: `Memories:\n${memories}\n\nQuestion: ${question}` },
  ]);
  return pickFinalAnswer(reply);
}

/**
 * v4 = v2 + a date protocol. The `<t:...>` tag is a structured field, not prose;
 * a when-question should copy it instead of re-deriving a date from "yesterday"
 * or "last week". This is the cheapest form of neuro-symbolic time handling:
 * the model selects evidence, the tag supplies the value.
 */
async function llmAnswerV4(question, hits) {
  const memories = hits.map((hit, index) => {
    const source = hit.source ? `[${hit.source}]` : '';
    return `${index + 1}. ${hit._date ? `<t:${hit._date}> ` : ''}${source} ${String(hit.text ?? hit.snippet ?? '').replace(/\s+/g, ' ').slice(0, snippetChars)}`;
  }).join('\n');
  const reply = await llmComplete(QA_MODEL, [
    {
      role: 'system',
      content: [
        'You answer a question about a long personal conversation, using the retrieved memories plus ordinary world knowledge.',
        'Rules:',
        '- Always give your single best concrete answer. Never reply 未知, "unknown", "not mentioned" or "cannot determine".',
        '- Each memory line begins with <t:YYYY-MM-DD>, the day that memory was recorded. It is authoritative.',
        '- If the question asks when something happened, find the memory that states it and answer with its <t:...> date, written as "D Month YYYY" (for example "9 July 2023"). Do not convert words like yesterday or last week yourself; the tag already anchors them.',
        '- If the memory states an explicit different date in its text (for example "on 5 May"), prefer that stated date.',
        '- For non-time questions answer the fact itself; for lists answer the union of all memories.',
        '- Think at most two short sentences, then write the final answer alone on the last line.',
      ].join('\n'),
    },
    { role: 'user', content: `Memories:\n${memories}\n\nQuestion: ${question}` },
  ]);
  return pickFinalAnswer(reply);
}

async function llmJudge(candidate, gold) {
  const reply = await llmComplete(QA_JUDGE_MODEL, [
    { role: 'system', content: 'Compare a candidate answer with the gold answer. They match if they state the same fact, even with different wording. Reply exactly YES or NO.' },
    { role: 'user', content: `Gold: ${gold}\nCandidate: ${candidate}` },
  ]);
  return { correct: /^\s*yes/i.test(reply), contained: false, f1: Number(tokenF1(candidate, gold).toFixed(4)) };
}

const data = readDataset(dataPath);
const app = await boot({ semantic: false });
await app.call('memory_profile');
const { turns, notes } = await writeCorpus(app, data, { granularity, contextWindow: granularity === 'turn' ? contextWindow : 0 });

// Ranked hits do not expose `event_at`, so session expansion reads the dates
// straight from the dataset: `locomo:conv-26:D1` is `session_1` of `conv-26`.
const sessionDates = new Map();
for (const sample of data) {
  const sampleId = String(sample.sample_id ?? 'unknown');
  const conversation = sample.conversation ?? {};
  for (const key of Object.keys(conversation)) {
    if (!/^session_\d+$/.test(key)) continue;
    const ms = inferEventAt(String(conversation[`${key}_date_time`] ?? ''));
    if (ms == null) continue;
    sessionDates.set(`locomo:${sampleId}:D${key.slice(8)}`, new Date(ms).toISOString().slice(0, 10));
  }
}

const questionsAll = subsetQuestions(allQuestions(data, { granularity }), { size: limit, seed });
const questions = onlyCategories.length > 0
  ? questionsAll.filter(item => onlyCategories.includes(Number(item.category)))
  : questionsAll;
const records = [];
const resumedFrom = { records: 0, tokens: { prompt: 0, completion: 0, total: 0, calls: 0 } };
if (resume && outPath && existsSync(path.resolve(outPath))) {
  const saved = JSON.parse(readFileSync(path.resolve(outPath), 'utf8'));
  if (Array.isArray(saved.records) && saved.subset?.size === questions.length && saved.subset?.seed === seed) {
    for (const row of saved.records) {
      const index = Number(row.index);
      if (Number.isFinite(index) && questions[index]?.question === row.question) records.push(row);
    }
    if (records.length > 0) {
      Object.assign(tokenAccounting, saved.tokenAccounting ?? {});
      resumedFrom.records = records.length;
      resumedFrom.tokens = { prompt: tokenAccounting.prompt, completion: tokenAccounting.completion, total: tokenAccounting.total, calls: tokenAccounting.calls };
    }
  }
}
const done = new Set(records.map(row => row.index));
const started = performance.now();

function writeCheckpoint() {
  if (!outPath) return;
  writeFileSync(path.resolve(outPath), `${JSON.stringify({
    partial: true,
    dataset: 'LoCoMo',
    mode: generator === 'llm' || judge === 'llm' ? 'llm-qa' : 'local-qa',
    subset: { size: questions.length, seed, sampling: 'stratified-by-category' },
    generator: { type: generator, model: generator === 'llm' ? QA_MODEL : 'deterministic-span-extraction' },
    judge: { type: judge, model: judge === 'llm' ? QA_JUDGE_MODEL : 'rule:verbatim+containment+f1>=0.6' },
    tokenAccounting,
    records,
    capturedAt: new Date().toISOString(),
  }, null, 2)}\n`);
}

function usableHits(result) {
  return (result.value?.hits ?? []).filter(hit => hit.kind === 'note' && String(hit.source ?? '').startsWith('locomo:'));
}

/**
 * Session expansion: a ranked hit only carries the few turns that matched the
 * question, but personal-conversation answers usually need the neighbours of
 * that turn. For every distinct session the top-K hits came from, ask the store
 * to enumerate that session's day in full (`mode=enumerate`, `groupBy=source`)
 * and merge the turns back in. Costs no LLM tokens, so the recall delta is
 * measured without any model in the loop.
 *
 * Ranked hits do not carry `event_at`, so the session → date map is built from
 * the dataset itself (source `locomo:conv-26:D1:3` belongs to `…:D1`, which is
 * `session_1` and has its own `_date_time`).
 */
async function expandBySession(item, hits, sessionDates) {
  const sessions = [...new Set(hits
    .map(hit => String(hit.source ?? ''))
    .filter(source => source.startsWith('locomo:'))
    .map(source => source.replace(/:\d+$/, '')))];
  const days = [...new Set(sessions.map(session => sessionDates.get(session)).filter(Boolean))];
  const merged = [...hits];
  const seen = new Set(hits.map(hit => `${String(hit.source)}|${String(hit.text ?? '').slice(0, 60)}`));
  let pages = 0;
  for (const day of days) {
    for (let page = 0; page < timePages; page += 1) {
      const result = await app.call('memory_search', {
        query: item.question,
        scope: item.scope,
        mode: 'enumerate',
        timeRange: { from: day, to: day },
        groupBy: 'source',
        limit: 30,
        offset: page * 12,
      });
      pages += 1;
      const value = result?.value ?? result;
      for (const group of value?.groups ?? []) {
        for (const hit of group.hits ?? []) {
          const key = `${String(hit.source)}|${String(hit.text ?? '').slice(0, 60)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(hit);
        }
      }
      if (!value?.truncated) break;
    }
  }
  return { hits: merged.slice(0, timeCap), ranked: hits.length, sessions: sessions.length, days: days.length, pages };
}

/**
 * Event-index retrieval: ask the derived event layer directly for "who did
 * what, when". Each hit already carries a date, so the answer path never has to
 * infer one from prose.
 */
async function retrieveEvents(item) {
  const result = await app.call('memory_search', {
    query: item.question,
    scope: item.scope,
    mode: 'events',
    limit: eventK,
    ...(hydrateEvents ? { hydrate: true } : {}),
  });
  const value = result?.value ?? result;
  return (value?.hits ?? []).map(hit => ({
    kind: 'event',
    id: hit.id,
    source: hit.source,
    text: hydrateEvents && hit.text
      ? hit.text
      : `${hit.participants?.length ? `${hit.participants.join(', ')}: ` : ''}${hit.what}`,
    _date: hit.date ?? '',
    eventAt: hit.eventAt,
    eventWhat: hit.what,
    ownerKind: hit.ownerKind,
    ownerId: hit.ownerId,
    hydrated: Boolean(hit.hydrated),
  }));
}

/**
 * One search per question, unless --decompose, where the question is split into
 * sub-queries and each gets an equal slice of the same total K budget. Evidence
 * recall is measured on the merged list, so the comparison stays budget-neutral.
 */
async function retrieve(item, sessionDates) {
  if (eventArm === 'events') {
    return { hits: await retrieveEvents(item), subQueries: [] };
  }
  if (eventArm === 'events+ranked') {
    const budget = K + Math.max(K, eventK);
    const events = await retrieveEvents(item);
    const ranked = await searchPaged(app, { query: item.question, scope: item.scope, k: hydrateEvents ? budget : K });
    const identity = hit => (hit.ownerKind ? `${hit.ownerKind}#${hit.ownerId}` : `${hit.kind}#${hit.id}`);
    const seen = new Set(events.map(hit => (hydrateEvents ? identity(hit) : `${hit.source}|${String(hit.text).slice(0, 40)}`)));
    const merged = [...events];
    for (const hit of ranked) {
      const key = hydrateEvents ? identity(hit) : `${hit.source}|${String(hit.text ?? '').slice(0, 40)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(hit);
    }
    return { hits: merged.slice(0, budget), subQueries: [] };
  }
  if (!decompose) {
    const entities = entityFilter ? questionEntities(item.question) : [];
    const hits = await searchPaged(app, { query: item.question, scope: item.scope, k: K, participants: entities });
    if (timeMode === 'expand') {
      const expanded = await expandBySession(item, hits, sessionDates);
      return { hits: expanded.hits, subQueries: [], time: expanded };
    }
    return { hits, subQueries: [] };
  }
  const extra = await llmDecompose(item.question);
  const subQueries = [item.question, ...extra];
  const auto = Math.max(4, Math.floor(K / subQueries.length));
  const perQuery = Math.min(K, subK > 0 ? subK : auto);
  const merged = [];
  const seen = new Set();
  for (const query of subQueries) {
    const batch = await searchPaged(app, { query, scope: item.scope, k: perQuery });
    for (const hit of batch) {
      const key = `${String(hit.source)}|${String(hit.text ?? hit.snippet ?? '').slice(0, 60)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(hit);
    }
  }
  return { hits: merged.slice(0, K), subQueries };
}

async function answerQuestion(index, item) {
  if (done.has(index)) return;
  const latencyStart = performance.now();
  const { hits, subQueries, time } = await retrieve(item, sessionDates);
  if (anchorDate) {
    for (const hit of hits) {
      if (hit._date) continue;
      if (anchorSource === 'event' && hit.eventAt) {
        hit._date = new Date(Number(hit.eventAt)).toISOString().slice(0, 10);
        continue;
      }
      const session = String(hit.source ?? '').replace(/:\d+$/, '');
      hit._date = sessionDates.get(session) ?? '';
    }
  }
  const hitSources = hits.map(hit => String(hit.source));
  const evidenceFound = new Set(hitSources.filter(source => item.sources.includes(source)));
  const firstGoldIndex = hitSources.findIndex(source => item.sources.includes(source));
  const goldRank = firstGoldIndex >= 0 ? firstGoldIndex + 1 : 0;
  const answerHits = capAnswerHits(hits, answerK);
  const answer = generator === 'llm' ? await (promptVersion === 'v4' ? llmAnswerV4 : promptVersion === 'v3' ? llmAnswerV3 : promptVersion === 'v2' ? llmAnswerV2 : llmAnswer)(item.question, answerHits) : extractiveAnswer(item.question, answerHits, answerHits.length);
  const scored = !item.adversarial;
  let verdict = { correct: false, contained: false, f1: 0 };
  if (scored) verdict = judge === 'llm' ? await llmJudge(answer, item.answer) : ruleJudge(answer, item.answer);
  records.push({
    index,
    question: item.question,
    category: item.category,
    adversarial: item.adversarial,
    scored,
    gold: item.answer,
    answer,
    correct: verdict.correct,
    contained: verdict.contained,
    f1: verdict.f1,
    evidence: item.sources,
    hits: hitSources,
    evidenceRecall: Number((evidenceFound.size / item.sources.length).toFixed(4)),
    goldRank,
    reciprocalRank: goldRank ? Number((1 / goldRank).toFixed(4)) : 0,
    hitCount: hits.length,
    promptHitCount: answerHits.length,
    eventHits: hits.filter(hit => hit.kind === 'event').length,
    promptEventHits: answerHits.filter(hit => hit.kind === 'event').length,
    hydratedEventHits: hits.filter(hit => hit.kind === 'event' && hit.hydrated).length,
    latencyMs: Number((performance.now() - latencyStart).toFixed(1)),
    ...(time ? { time } : {}),
    subQueries,
  });
  if (records.length % checkpoint === 0) {
    writeCheckpoint();
    console.error(`checkpoint: ${records.length}/${questions.length} (tokens ${tokenAccounting.total})`);
  }
}

// Sequential by default. `--concurrency N` only overlaps network waits; every
// question keeps its own retrieval, prompt and verdict, and records are sorted
// by index before scoring, so the reported metrics do not depend on scheduling.
const pendingQuestions = questions
  .map((item, index) => ({ item, index }))
  .filter(({ index }) => !done.has(index));
let nextQuestion = 0;
const workerCount = Math.min(concurrency, pendingQuestions.length || 1);
await Promise.all(Array.from({ length: workerCount }, async () => {
  while (true) {
    const slot = nextQuestion++;
    if (slot >= pendingQuestions.length) return;
    const { item, index } = pendingQuestions[slot];
    await answerQuestion(index, item);
  }
}));

records.sort((a, b) => a.index - b.index);
const scored = records.filter(row => row.scored);
const mean = key => Number((scored.reduce((sum, row) => sum + Number(row[key] ?? 0), 0) / Math.max(1, scored.length)).toFixed(4));
const rate = predicate => Number((scored.filter(predicate).length / Math.max(1, scored.length)).toFixed(4));
const latencyValues = records.map(row => Number(row.latencyMs)).filter(Number.isFinite).sort((a, b) => a - b);
const percentile = p => {
  if (!latencyValues.length) return 0;
  const index = Math.min(latencyValues.length - 1, Math.max(0, Math.ceil((p / 100) * latencyValues.length) - 1));
  return Number(latencyValues[index].toFixed(1));
};
const latencyMean = latencyValues.length
  ? Number((latencyValues.reduce((sum, value) => sum + value, 0) / latencyValues.length).toFixed(1))
  : 0;
const perCategory = new Map();
for (const row of scored) {
  const bucket = perCategory.get(row.category) ?? { count: 0, correct: 0, f1: 0 };
  bucket.count += 1;
  bucket.correct += row.correct ? 1 : 0;
  bucket.f1 += row.f1;
  perCategory.set(row.category, bucket);
}
const failures = records.filter(row => row.scored && !row.correct).slice(0, 30).map(row => ({
  question: row.question,
  gold: row.gold,
  answer: row.answer,
  category: row.category,
  hits: row.hits.slice(0, 3),
}));

const report = {
  dataset: 'LoCoMo',
  mode: generator === 'llm' && judge === 'llm' ? 'llm-qa' : 'local-qa',
  dataPath,
  dataSha256: datasetSha256(dataPath),
  samples: data.length,
  turns,
  notes,
  granularity,
  contextWindow,
  expand: true,
  k: K,
  answerK,
  concurrency,
  eventArm,
  eventK,
  hydrateEvents,
  anchorDate,
  anchorSource,
  entityFilter,
  prompt: promptVersion,
  decompose: decompose ? { enabled: true, subK: subK > 0 ? subK : 'auto', extraQueries: 2 } : { enabled: false },
  onlyCategories,
  subset: { size: questions.length, seed, sampling: 'stratified-by-category', filteredFrom: questionsAll.length },
  generator: { type: generator, model: generator === 'llm' ? QA_MODEL : 'deterministic-span-extraction', prompt: promptVersion },
  judge: { type: judge, model: judge === 'llm' ? QA_JUDGE_MODEL : 'rule:verbatim+containment+f1>=0.6' },
  metrics: {
    accuracy: mean('correct'),
    contained: mean('contained'),
    tokenF1: mean('f1'),
    evidenceRecall: mean('evidenceRecall'),
    mrr: mean('reciprocalRank'),
    goldAt1: rate(row => row.goldRank === 1),
    goldAt3: rate(row => row.goldRank > 0 && row.goldRank <= 3),
    hitCount: mean('hitCount'),
    promptHitCount: mean('promptHitCount'),
    eventHits: mean('eventHits'),
    promptEventHits: mean('promptEventHits'),
    hydratedEventHits: mean('hydratedEventHits'),
    latencyMs: { p50: percentile(50), p95: percentile(95), mean: latencyMean },
  },
  excluded: {
    adversarial: records.length - scored.length,
    reason: 'LoCoMo category 5 is scored against adversarial_answer; a rule judge cannot decide refusal, so it stays out of accuracy and is reported separately.',
  },
  byCategory: Object.fromEntries([...perCategory.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([category, bucket]) => [
    category,
    {
      questions: bucket.count,
      accuracy: Number((bucket.correct / bucket.count).toFixed(4)),
      tokenF1: Number((bucket.f1 / bucket.count).toFixed(4)),
    },
  ])),
  tokenAccounting: generator === 'llm' || judge === 'llm' ? { ...tokenAccounting, resumedFrom } : { ...tokenAccounting, note: 'no LLM call: deterministic path' },
  failures,
  records,
  elapsedMs: Number((performance.now() - started).toFixed(1)),
  capturedAt: new Date().toISOString(),
};

if (outPath) writeFileSync(path.resolve(outPath), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
