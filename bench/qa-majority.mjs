#!/usr/bin/env node
/**
 * Majority-of-N aggregation for LoCoMo cat2 runs.
 *
 * Usage:
 *   node bench/qa-majority.mjs --dir docs/evidence --prefix qa-cat2-321 --arms a,b,c --runs 3
 *
 * Every arm must contain the same question set in every run. Accuracy is
 * reported per run, as the mean, and as majority vote (a question counts only
 * when more than half of the runs judged it correct). Pairwise comparisons use
 * the majority labels with an exact McNemar test on discordant pairs.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const dir = option('--dir', 'docs/evidence');
const prefix = option('--prefix', 'qa-cat2-321');
const arms = String(option('--arms', 'a,b,c')).split(',').map(value => value.trim()).filter(Boolean);
const runs = Math.max(2, Number(option('--runs', 3)));
const outPath = option('--out', '');

function load(arm, run) {
  const file = path.join(dir, `${prefix}-${arm}-r${run}.json`);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const map = new Map();
  for (const row of data.records ?? []) map.set(row.question, row);
  return { data, map, file };
}

function wilson(k, n, z = 1.96) {
  if (!n) return [0, 0];
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

// Exact two-sided McNemar: binomial on discordant pairs, no chi-square approximation.
function mcnemarExact(onlyA, onlyB) {
  const n = onlyA + onlyB;
  if (n === 0) return { onlyA, onlyB, p: 1 };
  let tail = 0;
  const k = Math.min(onlyA, onlyB);
  for (let i = 0; i <= k; i += 1) tail += comb(n, i);
  const p = Math.min(1, (2 * tail) / 2 ** n);
  return { onlyA, onlyB, p: Number(p.toFixed(4)) };
}

function comb(n, k) {
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = (result * (n - i + 1)) / i;
  return result;
}

const data = {};
for (const arm of arms) data[arm] = Array.from({ length: runs }, (_, i) => load(arm, i + 1));

const reference = data[arms[0]][0].map;
const questions = [...reference.keys()];
for (const arm of arms) {
  for (const { map, file } of data[arm]) {
    if (map.size !== questions.length) throw new Error(`${file}: ${map.size} questions, expected ${questions.length}`);
    for (const q of questions) if (!map.has(q)) throw new Error(`${file}: missing question ${q}`);
  }
}

const votes = {};
for (const arm of arms) {
  votes[arm] = new Map(questions.map(q => [
    q,
    data[arm].filter(({ map }) => map.get(q)?.correct).length,
  ]));
}

const summary = { questions: questions.length, runs, arms: {} };
for (const arm of arms) {
  const perRun = data[arm].map(({ map }) => questions.filter(q => map.get(q)?.correct).length);
  const majority = questions.filter(q => votes[arm].get(q) * 2 > runs).length;
  const temporal = questions.filter(q => /^when\b/i.test(q));
  const temporalMajority = temporal.filter(q => votes[arm].get(q) * 2 > runs).length;
  const tokens = data[arm].reduce((sum, { data: run }) => sum + (run.tokenAccounting?.total ?? 0), 0);
  const ms = data[arm].reduce((sum, { data: run }) => sum + (run.elapsedMs ?? 0), 0);
  const f1 = data[arm].reduce((sum, { data: run }) => sum + (run.metrics?.tokenF1 ?? 0), 0) / runs;
  summary.arms[arm] = {
    model: data[arm][0].data.generator?.model,
    k: data[arm][0].data.k,
    eventArm: data[arm][0].data.eventArm ?? null,
    perRunCorrect: perRun,
    perRunAccuracy: perRun.map(k => Number((k / questions.length).toFixed(4))),
    meanAccuracy: Number((perRun.reduce((a, b) => a + b, 0) / runs / questions.length).toFixed(4)),
    majorityCorrect: majority,
    majorityAccuracy: Number((majority / questions.length).toFixed(4)),
    majorityCI95: wilson(majority, questions.length).map(v => Number(v.toFixed(4))),
    meanTokenF1: Number(f1.toFixed(4)),
    whenQuestions: temporal.length,
    whenMajorityCorrect: temporalMajority,
    whenMajorityAccuracy: temporal.length ? Number((temporalMajority / temporal.length).toFixed(4)) : null,
    tokens,
    minutes: Number((ms / 60000).toFixed(1)),
  };
}

const comparisons = {};
for (let i = 0; i < arms.length; i += 1) {
  for (let j = i + 1; j < arms.length; j += 1) {
    const left = arms[i];
    const right = arms[j];
    let onlyLeft = 0;
    let onlyRight = 0;
    for (const q of questions) {
      const leftOk = votes[left].get(q) * 2 > runs;
      const rightOk = votes[right].get(q) * 2 > runs;
      if (leftOk && !rightOk) onlyLeft += 1;
      if (!leftOk && rightOk) onlyRight += 1;
    }
    comparisons[`${left} vs ${right}`] = mcnemarExact(onlyLeft, onlyRight);
  }
}
summary.comparisons = comparisons;

const report = { prefix, generatedAt: new Date().toISOString(), summary };
if (outPath) writeFileSync(path.resolve(outPath), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
