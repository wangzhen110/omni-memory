#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * Answer-level evaluation harness (docs/PUBLIC-QA.md track B).
 *
 * For every question it compiles the same `memory_context` package a host
 * receives, then asks a judge model (OpenAI-compatible chat completions) for
 * faithfulness, contextRecall and contextPrecision. The judge endpoint is
 * configured exclusively through OMNI_EVAL_API_URL / OMNI_EVAL_API_KEY /
 * OMNI_EVAL_MODEL. Without them the script exits 2 and never writes scores.
 *
 * Usage:
 *   node scripts/eval-qa-judge.mjs --limit 50 --out docs/evidence/eval/2026-12-16.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROMPT_PATH = path.join(ROOT, 'docs', 'eval', 'judge-prompt-v1.txt');
const QUESTIONS_PATH = path.join(ROOT, 'docs', 'eval', 'questions-50.jsonl');
const PROMPT_VERSION = 'v1';

function usage() {
  return 'usage: node scripts/eval-qa-judge.mjs [--limit <n>] [--out <file.json>] [--questions <file.jsonl>]';
}

function parseArgs(argv) {
  const options = { limit: 50, out: '', questions: QUESTIONS_PATH };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      process.stdout.write(`${usage()}\n`);
      process.exit(0);
    }
    if (arg === '--limit') {
      const value = Number(argv[index + 1]);
      if (!Number.isFinite(value) || value < 1) {
        process.stderr.write(`invalid --limit: ${argv[index + 1] ?? '(missing)'}\n`);
        process.exit(2);
      }
      options.limit = Math.floor(value);
      index += 1;
    } else if (arg === '--out') {
      options.out = String(argv[index + 1] ?? '');
      if (!options.out) {
        process.stderr.write('missing value for --out\n');
        process.exit(2);
      }
      index += 1;
    } else if (arg === '--questions') {
      options.questions = String(argv[index + 1] ?? '');
      if (!options.questions) {
        process.stderr.write('missing value for --questions\n');
        process.exit(2);
      }
      index += 1;
    } else {
      process.stderr.write(`unknown argument: ${arg}\n${usage()}\n`);
      process.exit(2);
    }
  }
  return options;
}

function missingJudgeEnv() {
  return ['OMNI_EVAL_API_URL', 'OMNI_EVAL_API_KEY', 'OMNI_EVAL_MODEL']
    .filter(name => !String(process.env[name] ?? '').trim());
}

function readQuestions(file) {
  if (!existsSync(file)) throw new Error(`questions file not found: ${file}`);
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const questions = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new Error(`invalid JSON on questions line ${index + 1}`);
    }
    if (!row || typeof row.question !== 'string' || !row.question.trim()) {
      throw new Error(`questions line ${index + 1} has no question`);
    }
    questions.push(row);
  }
  if (!questions.length) throw new Error('questions file is empty');
  return questions;
}

function extractJsonObject(text) {
  const raw = String(text ?? '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : raw;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('judge response has no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}

function scoreOf(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) {
    throw new Error(`judge returned invalid ${name}: ${JSON.stringify(value)}`);
  }
  return Number(number.toFixed(4));
}

async function judgeOne({ url, key, model, prompt, question }) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: prompt },
        {
          role: 'user',
          content: [
            `问题：${question.question}`,
            `参考答案：${String(question.reference ?? '')}`,
            `记忆上下文：\n${question.context}`,
          ].join('\n\n'),
        },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`judge HTTP ${response.status}: ${body.slice(0, 200)}`);
  }
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('judge returned empty content');
  const parsed = extractJsonObject(content);
  return {
    answer: String(parsed.answer ?? '').slice(0, 500),
    faithfulness: scoreOf(parsed.faithfulness, 'faithfulness'),
    contextRecall: scoreOf(parsed.contextRecall, 'contextRecall'),
    contextPrecision: scoreOf(parsed.contextPrecision, 'contextPrecision'),
  };
}

function mean(rows, key) {
  if (!rows.length) return 0;
  const total = rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  return Number((total / rows.length).toFixed(4));
}

function renderMarkdown(report) {
  const lines = [
    '# 自建 50 题回答评测（非官方榜单）',
    '',
    `- 日期：${report.date}`,
    `- 模型：${report.model}`,
    `- prompt 版本：${report.promptVersion}（temperature=0）`,
    `- 题数：${report.total}`,
    '',
    '| 指标 | 均值 |',
    '|---|---|',
    `| faithfulness | ${report.summary.faithfulness} |`,
    `| contextRecall | ${report.summary.contextRecall} |`,
    `| contextPrecision | ${report.summary.contextPrecision} |`,
    '',
    '| 题号 | 分类 | faithfulness | contextRecall | contextPrecision | 字符数 |',
    '|---|---|---|---|---|---|',
  ];
  for (const row of report.questions) {
    lines.push(`| ${row.id} | ${row.category ?? ''} | ${row.faithfulness} | ${row.contextRecall} | ${row.contextPrecision} | ${row.contextChars} |`);
  }
  lines.push('', '说明：本题集为自建，judge 分数受模型影响，不是官方榜单提交。', '');
  return lines.join('\n');
}

const options = parseArgs(process.argv.slice(2));
const missing = missingJudgeEnv();
if (missing.length) {
  process.stderr.write(`eval-qa-judge: judge 未配置，缺少环境变量：${missing.join(', ')}。未运行评测，未生成任何分数。\n`);
  process.exit(2);
}

const url = String(process.env.OMNI_EVAL_API_URL).trim();
const key = String(process.env.OMNI_EVAL_API_KEY).trim();
const model = String(process.env.OMNI_EVAL_MODEL).trim();
const prompt = readFileSync(PROMPT_PATH, 'utf8');
const questions = readQuestions(options.questions).slice(0, options.limit);
if (!questions.length) {
  process.stderr.write('eval-qa-judge: no questions selected\n');
  process.exit(2);
}

const { bootHost } = await import('../hosts/shared/boot.mjs');
const booted = await bootHost({ workdir: process.cwd(), sessionId: 'eval-qa-judge', projectSource: '.omni-project' });
const rows = [];
try {
  const contextTool = booted.host.tools.get('memory_context');
  if (!contextTool) throw new Error('memory_context tool is unavailable');
  for (const question of questions) {
    const args = { query: question.question, limit: 8, semantic: false };
    if (question.scope === 'global') args.scope = 'global';
    else if (question.scope && question.scope !== 'project') args.scope = String(question.scope);
    const context = await contextTool.execute(args, booted.toolContext);
    const contextText = String(context?.text ?? '');
    const scores = await judgeOne({
      url, key, model, prompt,
      question: { ...question, context: contextText },
    });
    rows.push({
      id: String(question.id ?? `q-${rows.length + 1}`),
      category: String(question.category ?? ''),
      question: question.question,
      reference: String(question.reference ?? ''),
      contextChars: contextText.length,
      hits: Number(context?.hits ?? 0),
      ...scores,
    });
  }
} catch (error) {
  process.stderr.write(`eval-qa-judge failed: ${error?.message ?? error}\n`);
  process.exitCode = 1;
} finally {
  booted.host.dispose?.();
}

if (!process.exitCode) {
  const report = {
    generatedAt: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    model,
    promptVersion: PROMPT_VERSION,
    total: rows.length,
    summary: {
      faithfulness: mean(rows, 'faithfulness'),
      contextRecall: mean(rows, 'contextRecall'),
      contextPrecision: mean(rows, 'contextPrecision'),
    },
    questions: rows,
  };
  const jsonText = `${JSON.stringify(report, null, 2)}\n`;
  if (options.out) {
    const outPath = path.resolve(process.cwd(), options.out);
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, jsonText, 'utf8');
    const mdPath = outPath.endsWith('.json') ? `${outPath.slice(0, -5)}.md` : `${outPath}.md`;
    writeFileSync(mdPath, renderMarkdown(report), 'utf8');
  } else {
    process.stdout.write(jsonText);
  }
  process.stdout.write(`eval-qa-judge: n=${report.total} faithfulness=${report.summary.faithfulness} contextRecall=${report.summary.contextRecall} contextPrecision=${report.summary.contextPrecision} model=${model}\n`);
}