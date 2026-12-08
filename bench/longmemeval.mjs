// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * LongMemEval-S (oracle) harness.
 *
 * The official LongMemEval release ships 500 questions and the evidence
 * sessions. This harness ingests every question's haystack into its own scope,
 * asks the real memory_search path for the top-K turns/sessions, and reports:
 *
 *   - recall_any@K : did any gold answer session appear in the top K?
 *   - mrr          : reciprocal rank of the first gold session
 *   - tokenF1      : deterministic extractive answer vs gold (secondary)
 *
 * It does not call an external LLM judge. That is reported explicitly as
 * `judge.mode = "local-token-f1"`; the retrieval numbers are the comparable,
 * model-free axis. With a future answer endpoint, `--generator llm` can be
 * added without changing the retrieval contract.
 *
 * Usage:
 *   node bench/longmemeval.mjs --limit 500 --k 5 \
 *     --data bench/data/longmemeval_oracle.json \
 *     --out docs/evidence/4.9.32-longmemeval.json
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { boot } from '../test/helpers.mjs';
import { extractiveAnswer, tokenF1 } from './locomo-lib.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const dataPath = path.resolve(option('--data', 'bench/data/longmemeval_oracle.json'));
const limit = Math.max(0, Number(option('--limit', 500)));
const K = Math.max(1, Number(option('--k', 5)));
const outPath = option('--out', '');
const officialOut = option('--official-out', '');
const chunkSize = Math.max(500, Number(option('--chunk', 3500)));

if (!existsSync(dataPath)) throw new Error(`dataset missing: ${dataPath}`);
const raw = readFileSync(dataPath);
const dataSha256 = createHash('sha256').update(raw).digest('hex');
const data = JSON.parse(raw.toString('utf8'));
if (!Array.isArray(data) || data.length === 0) throw new Error('dataset must be a non-empty array');

const samples = limit > 0 ? data.slice(0, limit) : data;
const app = await boot({ semantic: false });
await app.call('memory_profile');

const started = performance.now();
let notes = 0;
let turns = 0;

function sessionText(turnsRows) {
  return turnsRows
    .filter(turn => turn && typeof turn.content === 'string' && turn.content.trim())
    .map(turn => `${turn.role === 'assistant' ? 'Assistant' : 'User'}: ${turn.content.replace(/\s+/g, ' ').trim()}`)
    .join('\n');
}

for (const sample of samples) {
  const qid = String(sample.question_id ?? 'unknown');
  const scope = `proj:longmem#${qid}`;
  const sessions = Array.isArray(sample.haystack_sessions) ? sample.haystack_sessions : [];
  const sessionIds = Array.isArray(sample.haystack_session_ids) ? sample.haystack_session_ids : [];
  const dates = Array.isArray(sample.haystack_dates) ? sample.haystack_dates : [];
  for (let index = 0; index < sessions.length; index += 1) {
    const text = sessionText(sessions[index]);
    if (!text) continue;
    const sessionId = String(sessionIds[index] ?? `session_${index}`);
    const date = String(dates[index] ?? '').slice(0, 10);
    for (let offset = 0; offset < text.length; offset += chunkSize) {
      await app.call('memory_write', {
        kind: 'note',
        scope,
        text: `[${sessionId}]${date ? ` ${date}` : ''} ${text.slice(offset, offset + chunkSize)}`,
        source: `longmem:${qid}:${sessionId}:part${Math.floor(offset / chunkSize) + 1}`,
      });
      notes += 1;
    }
    turns += sessions[index].length;
  }
}

const records = [];
for (const sample of samples) {
  const qid = String(sample.question_id ?? 'unknown');
  const scope = `proj:longmem#${qid}`;
  const question = String(sample.question ?? '');
  const goldSessions = new Set((sample.answer_session_ids ?? []).map(String));
  const seen = new Set();
  const hits = [];
  for (let offset = 0; offset < K; offset += 30) {
    const result = await app.call('memory_search', {
      query: question,
      scope,
      limit: Math.min(30, K - offset),
      offset,
      expand: false,
    });
    const page = (result?.value?.hits ?? result?.hits ?? []).filter(hit => String(hit.source ?? '').startsWith('longmem:'));
    for (const hit of page) {
      const key = `${hit.id ?? hit.source}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(hit);
    }
    if (page.length === 0) break;
  }
  const sources = hits.map(hit => String(hit.source ?? ''));
  const hitSessions = sources.map(source => source.split(':')[2] ?? '');
  const firstGold = hitSessions.findIndex(session => goldSessions.has(session));
  const answer = extractiveAnswer(question, hits, hits.length);
  const f1 = Number(tokenF1(answer, String(sample.answer ?? '')).toFixed(4));
  records.push({
    questionId: qid,
    questionType: String(sample.question_type ?? 'unknown'),
    question,
    gold: String(sample.answer ?? ''),
    goldSessions: [...goldSessions],
    answer,
    hitSessions,
    hitSources: sources,
    recallAny: firstGold >= 0,
    goldRank: firstGold >= 0 ? firstGold + 1 : 0,
    reciprocalRank: firstGold >= 0 ? Number((1 / (firstGold + 1)).toFixed(4)) : 0,
    tokenF1: f1,
    latencyMs: 0,
  });
}

const mean = key => Number((records.reduce((sum, row) => sum + Number(row[key] ?? 0), 0) / Math.max(1, records.length)).toFixed(4));
const byType = new Map();
for (const row of records) {
  const bucket = byType.get(row.questionType) ?? { questions: 0, recall: 0, f1: 0 };
  bucket.questions += 1;
  bucket.recall += row.recallAny ? 1 : 0;
  bucket.f1 += row.tokenF1;
  byType.set(row.questionType, bucket);
}

function officialMetrics(row, k) {
  const sessions = row.hitSessions.slice(0, k);
  const all = row.goldSessions.every(session => sessions.includes(session));
  const rank = sessions.findIndex(session => row.goldSessions.includes(session));
  return {
    recall_all: all ? 1 : 0,
    ndcg_any: rank >= 0 ? Number((1 / Math.log2(rank + 2)).toFixed(6)) : 0,
  };
}

const officialLines = records.map(row => {
  const metrics = {};
  for (const k of [5, 10, 50]) {
    const value = officialMetrics(row, k);
    metrics[`recall_all@${k}`] = value.recall_all;
    metrics[`ndcg_any@${k}`] = value.ndcg_any;
  }
  return {
    question_id: row.questionId,
    question_type: row.questionType,
    retrieval_results: { metrics: { session: metrics } },
  };
});

const report = {
  benchmark: 'LongMemEval-S (oracle)',
  dataset: dataPath,
  dataSha256,
  samples: records.length,
  datasetSamples: data.length,
  notes,
  turns,
  k: K,
  mode: 'retrieval+extractive',
  judge: {
    mode: 'local-token-f1',
    official: false,
    reason: 'No external answer/judge endpoint is configured; retrieval recall is model-free and directly comparable, token F1 is reported as a secondary deterministic signal.',
  },
  metrics: {
    recallAnyAtK: mean('recallAny'),
    mrr: mean('reciprocalRank'),
    tokenF1: mean('tokenF1'),
    avgGoldRank: Number((records.filter(row => row.goldRank > 0).reduce((sum, row) => sum + row.goldRank, 0) / Math.max(1, records.filter(row => row.goldRank > 0).length)).toFixed(4)),
  },
  byQuestionType: Object.fromEntries([...byType.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([type, bucket]) => [
    type,
    {
      questions: bucket.questions,
      recallAnyAtK: Number((bucket.recall / bucket.questions).toFixed(4)),
      tokenF1: Number((bucket.f1 / bucket.questions).toFixed(4)),
    },
  ])),
  failures: records.filter(row => !row.recallAny).slice(0, 20).map(row => ({
    questionId: row.questionId,
    questionType: row.questionType,
    question: row.question,
    goldSessions: row.goldSessions,
    hitSessions: row.hitSessions,
  })),
  records,
  elapsedMs: Number((performance.now() - started).toFixed(1)),
  capturedAt: new Date().toISOString(),
};

if (outPath) writeFileSync(path.resolve(outPath), `${JSON.stringify(report, null, 2)}\n`);
if (officialOut) {
  writeFileSync(path.resolve(officialOut), officialLines.map(line => JSON.stringify(line)).join('\n') + '\n');
}
console.log(JSON.stringify({ ...report, records: report.records.slice(0, 5) }, null, 2));
