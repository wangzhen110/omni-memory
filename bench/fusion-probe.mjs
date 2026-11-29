// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Multi-query fusion probe (coverage only, no LLM, no tokens).
 *
 * `public-retrieval.mjs` measures one query per question. This measures what
 * happens when the same question is issued as several cheap local variants and
 * the ranked lists are fused with reciprocal rank fusion (RRF). It exists to
 * answer one question with numbers instead of opinion: does asking the same
 * thing in 3-4 ways put more gold evidence inside the budget we can afford to
 * feed a generator?
 *
 * Usage:
 *   node bench/fusion-probe.mjs --limit 500 --seed 42 --k 10 --at 10
 *   node bench/fusion-probe.mjs --limit 500 --at 8,10,12 --variants content,names,clauses
 *
 * Output: per-category recall / full-coverage / zero-coverage inside the fused
 * top-N, plus the same numbers for the single-query baseline of the same run.
 */
import path from 'node:path';
import { boot } from '../test/helpers.mjs';
import { DEFAULT_DATA, allQuestions, readDataset, subsetQuestions, writeCorpus } from './locomo-lib.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const dataPath = path.resolve(option('--data', DEFAULT_DATA));
const limit = Math.max(0, Number(option('--limit', 500)));
const seed = Number(option('--seed', 42));
const K = Math.max(1, Number(option('--k', 10)));
const w0 = Math.max(1, Number(option('--w0', 3)));
const cuts = String(option('--at', '10')).split(',').map(value => Math.max(1, Number(value)));
const variantsWanted = new Set(String(option('--variants', 'content,names,clauses')).split(','));

const STOP = new Set(`a an the and or but if then than that this these those there here of to in on at for from by with about into over after before between during without within i you he she it we they me him her them my your his its our their is are was were be been being do does did done have has had having will would can could should may might must not no yes what when where who whom whose why how which many much more most some any all each other such same so very just also only again further once out up down off then once`.split(/\s+/).filter(Boolean));

function tokens(text) {
  return String(text).toLowerCase().match(/[a-z0-9']+/g) ?? [];
}

/** Content words only: drops function words and question words. */
function contentVariant(question) {
  const kept = tokens(question).filter(token => !STOP.has(token) && token.length > 1);
  return kept.length >= 2 ? kept.join(' ') : question;
}

/** Proper nouns, numbers and month names — the anchors multi-hop questions need. */
function namesVariant(question) {
  const words = String(question).match(/\b[A-Z][a-z]{2,}\b|\b\d{4}\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/g) ?? [];
  const unique = [...new Set(words)];
  return unique.length >= 2 ? unique.join(' ') : null;
}

/** Split a multi-hop question on its conjunction and ask each half separately. */
function clauseVariants(question) {
  const parts = String(question)
    .split(/\b(?:and|before|after|while|when|then)\b|\?|,|;/i)
    .map(part => part.trim())
    .filter(part => tokens(part).length >= 3);
  const ordered = parts.sort((a, b) => tokens(b).length - tokens(a).length).slice(0, 2);
  return ordered.length >= 2 ? ordered : [];
}

function buildQueries(question) {
  const queries = [question];
  if (variantsWanted.has('content')) queries.push(contentVariant(question));
  if (variantsWanted.has('names')) {
    const names = namesVariant(question);
    if (names) queries.push(names);
  }
  if (variantsWanted.has('clauses')) queries.push(...clauseVariants(question));
  return [...new Set(queries.filter(Boolean))];
}

const data = readDataset(dataPath);
const app = await boot({ semantic: false });
await app.call('memory_profile');
const { notes } = await writeCorpus(app, data, { granularity: 'turn', contextWindow: 2 });

const questions = subsetQuestions(allQuestions(data, { granularity: 'turn' }), { size: limit, seed });

async function sourcesFor(query, item, size) {
  const result = await app.call('memory_search', { query, limit: size, scope: item.scope, expand: true });
  return (result.value?.hits ?? [])
    .filter(hit => hit.kind === 'note' && String(hit.source ?? '').startsWith('locomo:'))
    .map(hit => String(hit.source));
}

/** Reciprocal rank fusion over several ranked lists; the first list can be weighted up. */
function fuse(lists, cut, firstWeight = 1) {
  const score = new Map();
  lists.forEach((list, listIndex) => {
    const weight = listIndex === 0 ? firstWeight : 1;
    list.forEach((source, rank) => {
      score.set(source, (score.get(source) ?? 0) + weight / (60 + rank + 1));
    });
  });
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, cut).map(([source]) => source);
}

function scoreAgainst(hits, relevant) {
  const found = new Set(hits.filter(source => relevant.has(source)));
  return { recall: found.size / relevant.size, full: found.size >= relevant.size, zero: found.size === 0 };
}

const rows = [];
for (const [index, item] of questions.entries()) {
  const relevant = new Set(item.sources);
  const queries = buildQueries(item.question);
  const lists = [];
  for (const query of queries) lists.push(await sourcesFor(query, item, K));
  const baseline = scoreAgainst(lists[0], relevant);
  const fused = {};
  for (const cut of cuts) fused[cut] = scoreAgainst(fuse(lists, cut, w0), relevant);
  rows.push({ index, category: item.category, adversarial: item.adversarial, queries: queries.length, baseline, fused });
  if ((index + 1) % 100 === 0) console.error(`progress ${index + 1}/${questions.length}`);
}

function summarize(select) {
  const scored = rows.filter(row => !row.adversarial);
  const mean = values => values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(4)) : 0;
  const out = {
    questions: scored.length,
    baseline: {
      recall: mean(scored.map(row => row.baseline.recall)),
      full: scored.filter(row => row.baseline.full).length,
      zero: scored.filter(row => row.baseline.zero).length,
    },
  };
  for (const cut of cuts) {
    out[`fused@${cut}`] = {
      recall: mean(scored.map(row => row.fused[cut].recall)),
      full: scored.filter(row => row.fused[cut].full).length,
      zero: scored.filter(row => row.fused[cut].zero).length,
    };
  }
  return out;
}

function summarizeRows(subset) {
  const mean = values => values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(4)) : 0;
  const entry = {
    questions: subset.length,
    baseline_recall: mean(subset.map(row => row.baseline.recall)),
    baseline_full: subset.filter(row => row.baseline.full).length,
    baseline_zero: subset.filter(row => row.baseline.zero).length,
  };
  for (const cut of cuts) {
    entry[`fused${cut}_recall`] = mean(subset.map(row => row.fused[cut].recall));
    entry[`fused${cut}_full`] = subset.filter(row => row.fused[cut].full).length;
    entry[`fused${cut}_zero`] = subset.filter(row => row.fused[cut].zero).length;
  }
  return entry;
}

const report = {
  dataset: 'LoCoMo',
  probe: 'multi-query fusion (RRF)',
  granularity: 'turn',
  contextWindow: 2,
  expand: true,
  perQueryK: K,
  cuts,
  variants: [...variantsWanted],
  notes,
  subset: { size: questions.length, seed, sampling: 'stratified-by-category' },
  overall: summarize(),
  byCategory: Object.fromEntries(['1', '2', '3', '4'].map(category => [
    category,
    summarizeRows(rows.filter(row => row.category === category && !row.adversarial)),
  ])),
  perQuestion: rows.map(row => ({ index: row.index, category: row.category, queries: row.queries, baseline: row.baseline, fused: row.fused })),
  capturedAt: new Date().toISOString(),
};

console.log(JSON.stringify(report, null, 2));

