// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Compare two or more locomo-qa JSON runs on the same question set.
 *
 * Usage:
 *   node bench/compare-qa.mjs \
 *     --reference B=docs/evidence/qa-b.json \
 *     --arm D=docs/evidence/qa-d.json \
 *     --arm E=docs/evidence/qa-e.json \
 *     --out docs/evidence/compare.json
 *
 * The harness records are paired by `index`; this script refuses to compare
 * runs whose question indices or question text disagree.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function option(name, fallback = '') {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}
function options(name) {
  const values = [];
  for (let i = 0; i < process.argv.length; i += 1) {
    if (process.argv[i] !== name) continue;
    const value = process.argv[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`${name} needs a value`);
    values.push(value);
  }
  return values;
}
function loadArm(spec) {
  const at = spec.indexOf('=');
  if (at <= 0) throw new Error(`arm must be name=path, got ${spec}`);
  const name = spec.slice(0, at);
  const file = path.resolve(spec.slice(at + 1));
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data.records)) throw new Error(`${file}: no records array`);
  return { name, file, data };
}
function mean(values) {
  return Number((values.reduce((sum, value) => sum + Number(value || 0), 0) / Math.max(1, values.length)).toFixed(4));
}
function rate(values) {
  return Number((values.filter(Boolean).length / Math.max(1, values.length)).toFixed(4));
}
function percentile(values, p) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[at].toFixed(1));
}
function comb(n, k) {
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = (result * (n - i + 1)) / i;
  return result;
}
function mcnemarExact(onlyA, onlyB) {
  const n = onlyA + onlyB;
  if (n === 0) return { onlyA, onlyB, p: 1 };
  let tail = 0;
  const k = Math.min(onlyA, onlyB);
  for (let i = 0; i <= k; i += 1) tail += comb(n, i);
  return { onlyA, onlyB, p: Number(Math.min(1, (2 * tail) / 2 ** n).toFixed(6)) };
}
function armMetrics(rows) {
  const latencies = rows.map(row => Number(row.latencyMs)).filter(Number.isFinite);
  return {
    questions: rows.length,
    accuracy: rate(rows.map(row => row.correct)),
    tokenF1: mean(rows.map(row => row.f1)),
    evidenceRecall: mean(rows.map(row => row.evidenceRecall)),
    mrr: mean(rows.map(row => row.reciprocalRank ?? (row.goldRank ? 1 / row.goldRank : 0))),
    goldAt1: rate(rows.map(row => row.goldRank === 1)),
    goldAt3: rate(rows.map(row => row.goldRank > 0 && row.goldRank <= 3)),
    hitCount: mean(rows.map(row => row.hitCount)),
    promptHitCount: mean(rows.map(row => row.promptHitCount)),
    eventHits: mean(rows.map(row => row.eventHits)),
    hydratedEventHits: mean(rows.map(row => row.hydratedEventHits)),
    latencyMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95), mean: mean(latencies) },
  };
}
function byCategory(rows) {
  const categories = [...new Set(rows.map(row => String(row.category)))].sort();
  return Object.fromEntries(categories.map(category => {
    const group = rows.filter(row => String(row.category) === category);
    return [category, {
      questions: group.length,
      accuracy: rate(group.map(row => row.correct)),
      mrr: mean(group.map(row => row.reciprocalRank ?? (row.goldRank ? 1 / row.goldRank : 0))),
      goldAt3: rate(group.map(row => row.goldRank > 0 && row.goldRank <= 3)),
      evidenceRecall: mean(group.map(row => row.evidenceRecall)),
    }];
  }));
}

const referenceSpec = option('--reference');
const armSpecs = options('--arm');
if (!referenceSpec || armSpecs.length === 0) throw new Error('usage: --reference name=path --arm name=path [--arm ...]');
const reference = loadArm(referenceSpec);
const arms = [reference, ...armSpecs.map(loadArm)];
const outPath = option('--out', '');

const referenceByIndex = new Map(reference.data.records.map(row => [Number(row.index), row]));
for (const arm of arms) {
  if (arm.data.records.length !== reference.data.records.length) {
    throw new Error(`${arm.name}: ${arm.data.records.length} records, expected ${reference.data.records.length}`);
  }
  for (const row of arm.data.records) {
    const base = referenceByIndex.get(Number(row.index));
    if (!base || String(base.question) !== String(row.question)) {
      throw new Error(`${arm.name}: question mismatch at index ${row.index}`);
    }
  }
}

const summary = {
  reference: reference.name,
  arms: Object.fromEntries(arms.map(arm => [arm.name, {
    file: arm.file,
    metadata: {
      model: arm.data.generator?.model ?? null,
      judge: arm.data.judge?.model ?? null,
      k: arm.data.k,
      answerK: arm.data.answerK,
      eventArm: arm.data.eventArm,
      eventK: arm.data.eventK,
      eventOrder: arm.data.eventOrder ?? null,
      hydrateEvents: arm.data.hydrateEvents,
      prompt: arm.data.prompt,
      subset: arm.data.subset,
    },
    tokens: arm.data.tokenAccounting ?? null,
    elapsedMs: arm.data.elapsedMs ?? null,
    metrics: armMetrics(arm.data.records),
    byCategory: byCategory(arm.data.records),
  }])),
  comparisons: {},
};

for (const arm of arms.slice(1)) {
  const pairs = arm.data.records.map(row => {
    const base = referenceByIndex.get(Number(row.index));
    return { base, arm: row };
  });
  const bothCorrect = pairs.filter(pair => pair.base.correct && pair.arm.correct).length;
  const onlyReference = pairs.filter(pair => pair.base.correct && !pair.arm.correct).length;
  const onlyArm = pairs.filter(pair => !pair.base.correct && pair.arm.correct).length;
  const bothWrong = pairs.filter(pair => !pair.base.correct && !pair.arm.correct).length;
  const cat = {};
  for (const category of [...new Set(pairs.map(pair => String(pair.base.category)))].sort()) {
    const group = pairs.filter(pair => String(pair.base.category) === category);
    const onlyRefCat = group.filter(pair => pair.base.correct && !pair.arm.correct).length;
    const onlyArmCat = group.filter(pair => !pair.base.correct && pair.arm.correct).length;
    cat[category] = {
      questions: group.length,
      referenceAccuracy: rate(group.map(pair => pair.base.correct)),
      armAccuracy: rate(group.map(pair => pair.arm.correct)),
      delta: Number((rate(group.map(pair => pair.arm.correct)) - rate(group.map(pair => pair.base.correct))).toFixed(4)),
      onlyReference: onlyRefCat,
      onlyArm: onlyArmCat,
      mcnemar: mcnemarExact(onlyRefCat, onlyArmCat),
    };
  }
  summary.comparisons[`${arm.name} vs ${reference.name}`] = {
    bothCorrect,
    onlyReference,
    onlyArm,
    bothWrong,
    discordant: onlyReference + onlyArm,
    accuracyDelta: Number((summary.arms[arm.name].metrics.accuracy - summary.arms[reference.name].metrics.accuracy).toFixed(4)),
    mrrDelta: Number((summary.arms[arm.name].metrics.mrr - summary.arms[reference.name].metrics.mrr).toFixed(4)),
    goldAt3Delta: Number((summary.arms[arm.name].metrics.goldAt3 - summary.arms[reference.name].metrics.goldAt3).toFixed(4)),
    mcnemar: mcnemarExact(onlyReference, onlyArm),
    byCategory: cat,
  };
}

if (outPath) writeFileSync(path.resolve(outPath), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
