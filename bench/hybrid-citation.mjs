// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * 4.9.6 ranked-first probe.
 *
 * The hybrid answer path now uses the same ranked order for `hits` and
 * `citationRank`; this probe measures that the product path indeed returns
 * ranked-first evidence and that `citationOrder` matches the `hits` window.
 *
 * No model calls: one `memory_search(mode:"hybrid")` per question, then compare
 * the first gold source in `hits` vs. the same hits sorted by `citationRank`.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { boot } from '../test/helpers.mjs';
import {
  DEFAULT_DATA, allQuestions, datasetSha256, readDataset, subsetQuestions, writeCorpus,
} from './locomo-lib.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const dataPath = path.resolve(option('--data', DEFAULT_DATA));
const limit = Math.max(0, Number(option('--limit', 815)));
const seed = Number(option('--seed', 42));
const answerLimit = Math.max(1, Number(option('--limit-hits', 22)));
const onlyCategories = String(option('--only-categories', '1,3,4'))
  .split(',').map(value => value.trim()).filter(Boolean).map(Number);
const outPath = option('--out', 'docs/evidence/4.9.6-citation-order.json');

const keyOf = hit => (hit?.ownerKind
  ? `${hit.ownerKind}#${Number(hit.ownerId)}`
  : `${hit?.kind}#${Number(hit?.id)}`);

const mean = values => Number((values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)).toFixed(4));
const rate = values => Number((values.filter(Boolean).length / Math.max(1, values.length)).toFixed(4));
const rankOf = (hits, evidence) => {
  const index = hits.findIndex(hit => evidence.has(String(hit.source)));
  return index < 0 ? 0 : index + 1;
};
const metricsFor = rows => {
  const ranks = rows.map(row => row.rank);
  return {
    mrr: mean(ranks.map(rank => (rank ? 1 / rank : 0))),
    goldAt1: rate(ranks.map(rank => rank === 1)),
    goldAt3: rate(ranks.map(rank => rank > 0 && rank <= 3)),
    evidenceRecall: mean(rows.map(row => row.evidenceRecall)),
  };
};

const data = readDataset(dataPath);
const app = await boot({ semantic: false });
try {
  await app.call('memory_profile');
  await writeCorpus(app, data, { granularity: 'turn', contextWindow: 2 });
  const all = subsetQuestions(allQuestions(data, { granularity: 'turn' }), { size: limit, seed });
  const questions = onlyCategories.length
    ? all.filter(item => onlyCategories.includes(Number(item.category)))
    : all;

  const records = [];
  for (const [index, item] of questions.entries()) {
    const envelope = await app.call('memory_search', {
      query: item.question,
      scope: item.scope,
      mode: 'hybrid',
      limit: answerLimit,
    });
    const value = envelope?.value ?? envelope;
    const hits = Array.isArray(value?.hits) ? value.hits : [];
    const evidence = new Set(item.sources ?? []);
    const citationHits = hits.slice().sort((a, b) => Number(a.citationRank ?? 1e9) - Number(b.citationRank ?? 1e9));
    const hitSources = new Set(hits.map(hit => String(hit.source)).filter(source => evidence.has(source)));
    const citationKeys = citationHits.map(keyOf);
    const expectedKeys = (value.citationOrder ?? []).map(String);
    records.push({
      index,
      category: item.category,
      question: item.question,
      evidence: item.sources,
      hitRank: rankOf(hits, evidence),
      citationRank: rankOf(citationHits, evidence),
      evidenceRecall: Number((hitSources.size / Math.max(1, evidence.size)).toFixed(4)),
      hitCount: hits.length,
      eventHits: Number(value?.eventHits ?? 0),
      citationOrderLength: Array.isArray(value?.citationOrder) ? value.citationOrder.length : 0,
      citationOrderMatches: JSON.stringify(citationKeys) === JSON.stringify(expectedKeys),
    });
  }

  const hitMetrics = metricsFor(records.map(row => ({ ...row, rank: row.hitRank })));
  const citationMetrics = metricsFor(records.map(row => ({ ...row, rank: row.citationRank })));
  const report = {
    version: '4.9.6',
    kind: 'citation-order-probe',
    dataset: {
      path: dataPath,
      samples: data.length,
      sha256: datasetSha256(dataPath),
    },
    subset: {
      size: records.length,
      seed,
      filteredFrom: all.length,
      categories: Object.fromEntries([...new Set(records.map(row => String(row.category)))].sort().map(category => [
        category,
        records.filter(row => String(row.category) === category).length,
      ])),
    },
    method: {
      mode: 'hybrid',
      answerLimit,
      hitOrder: 'ranked-first (answer and citation order)',
      citationOrder: 'citationRank ascending; event owner inherits ranked rank; event-only after ranked',
      modelCalls: 0,
    },
    metrics: {
      hits: hitMetrics,
      citations: citationMetrics,
      delta: {
        mrr: Number((citationMetrics.mrr - hitMetrics.mrr).toFixed(4)),
        goldAt1: Number((citationMetrics.goldAt1 - hitMetrics.goldAt1).toFixed(4)),
        goldAt3: Number((citationMetrics.goldAt3 - hitMetrics.goldAt3).toFixed(4)),
        evidenceRecall: Number((citationMetrics.evidenceRecall - hitMetrics.evidenceRecall).toFixed(4)),
      },
      citationOrderMismatches: records.filter(row => !row.citationOrderMatches).length,
      averageHits: mean(records.map(row => row.hitCount)),
      averageEventHits: mean(records.map(row => row.eventHits)),
    },
    records,
  };
  writeFileSync(path.resolve(outPath), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ out: path.resolve(outPath), metrics: report.metrics }, null, 2));
} finally {
  await app.close?.();
}
