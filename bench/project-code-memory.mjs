#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * 20-question project-code-memory benchmark.
 *
 * It indexes the current checkout into an in-memory derived index, then asks
 * the same questions a developer would ask before changing a module. The
 * benchmark never writes the production memory database.
 *
 * Usage:
 *   node bench/project-code-memory.mjs [--root <dir>] [--json] [--strict]
 */
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

import { createProjectIndexSchema } from '../lib/project-schema.mjs';
import { indexProject, projectContext, projectImpact, projectSearch } from '../lib/project-index.mjs';

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const valueOf = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith('--') ? args[index + 1] : fallback;
};

const root = path.resolve(valueOf('root', process.cwd()));
const scope = `bench:code-memory:${path.basename(root)}`;
const json = flag('json');
const strict = flag('strict');
const shouldIndex = !flag('no-index');

function makeDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  createProjectIndexSchema(db);
  return db;
}

function searchRank(result, fields, predicate) {
  let rank = 0;
  for (const field of fields) {
    for (const row of result[field] ?? []) {
      rank += 1;
      if (predicate(row)) return rank;
    }
  }
  return Infinity;
}

function contextPass(value, needles) {
  if (!value?.ok) return false;
  return needles.every(needle => String(value.text).includes(needle));
}

function main() {
  const db = makeDb();
  const indexStarted = Date.now();
  const index = shouldIndex ? indexProject(db, root, { scope, ctags: false, full: true }) : null;
  const indexMs = Date.now() - indexStarted;
  if (!index && !shouldIndex) {
    throw new Error('--no-index requires an already-populated database; this benchmark uses an in-memory DB');
  }

  const symbolRow = name => db.prepare('SELECT path, start_line FROM code_symbols WHERE scope = ? AND name = ? ORDER BY start_line LIMIT 1').get(scope, name);
  const projectContextLine = symbolRow('projectContext')?.start_line ?? 1;
  const closeStoreLine = symbolRow('closeStore')?.start_line ?? 1;

  const questions = [
    {
      id: 'q01', kind: 'search', query: 'projectContext', fields: ['symbols'], label: 'exact symbol projectContext',
      match: row => row.name === 'projectContext' && row.path === 'lib/project-index.mjs',
    },
    {
      id: 'q02', kind: 'search', query: 'indexProject', fields: ['symbols'], label: 'exact symbol indexProject',
      match: row => row.name === 'indexProject' && row.path === 'lib/project-index.mjs',
    },
    {
      id: 'q03', kind: 'search', query: 'configureStore', fields: ['symbols'], label: 'exact symbol configureStore',
      match: row => row.name === 'configureStore' && row.path === 'lib/store.mjs',
    },
    {
      id: 'q04', kind: 'search', query: 'closeStore', fields: ['symbols'], label: 'exact symbol closeStore',
      match: row => row.name === 'closeStore' && row.path === 'lib/store.mjs',
    },
    {
      id: 'q05', kind: 'search', query: 'project context', fields: ['symbols', 'files'], label: 'natural language project context',
      match: row => row.path === 'lib/project-index.mjs' && (row.name === 'projectContext' || row.path === 'lib/project-index.mjs'),
    },
    {
      id: 'q06', kind: 'search', query: 'read routes', fields: ['symbols', 'files'], label: 'natural language read routes',
      match: row => row.path === 'lib/read-routes.mjs',
    },
    {
      id: 'q07', kind: 'search', query: 'project search memory_context', fields: ['symbols', 'files'], label: 'three-word tool lookup',
      match: row => row.path === 'lib/project-index.mjs' || row.path === 'hosts/shared/context-tool.mjs',
    },
    {
      id: 'q08', kind: 'search', query: 'context tool', fields: ['files', 'symbols'], label: 'memory_context entry file',
      match: row => row.path === 'hosts/shared/context-tool.mjs',
    },
    {
      id: 'q09', kind: 'search', query: 'GET /omni-memory/status', fields: ['apis'], label: 'real route status',
      match: row => row.route === '/omni-memory/status' && row.method === 'GET',
    },
    {
      id: 'q10', kind: 'search', query: '/omni-memory/project/context', fields: ['apis'], label: 'real route project context',
      match: row => row.route === '/omni-memory/project/context' && row.method === 'GET',
    },
    {
      id: 'q11', kind: 'context', ref: 'module:root', label: 'root module card',
      needles: ['模块卡', '负责:', '公开面:', '代码位置:'],
    },
    {
      id: 'q12', kind: 'context', ref: 'dir:lib/project-adapters', label: 'directory module card',
      needles: ['模块卡', '身份: 目录级模块', '入口与公开面:', '变更影响:', '怎么改:'],
    },
    {
      id: 'q13', kind: 'context', ref: 'dir:lib/project-adapters', includeCode: true, maxLines: 40, label: 'directory code slice',
      needles: ['代码原文:', 'lib/project-adapters/js.mjs:1-'],
    },
    {
      id: 'q14', kind: 'context', ref: 'lib/store.mjs', includeCode: true, startLine: closeStoreLine, endLine: closeStoreLine + 4, label: 'line-addressable store slice',
      needles: [`${closeStoreLine} |`],
    },
    {
      id: 'q15', kind: 'context', ref: 'projectContext', includeCode: true, startLine: projectContextLine, endLine: projectContextLine + 4, label: 'line-addressable projectContext slice',
      needles: [`${projectContextLine} |`],
    },
    {
      id: 'q16', kind: 'context', ref: 'no-such-project-symbol-xyz', label: 'unknown reference stays unresolved',
      expectOk: false,
    },
    {
      id: 'q17', kind: 'context', ref: 'dir:..', label: 'directory traversal is rejected',
      expectOk: false,
    },
    {
      id: 'q18', kind: 'impact', ref: 'lib/project-index.mjs', label: 'impact of project index',
      importers: ['hosts/cli.mjs', 'lib/read-routes.mjs'], tests: ['test/project-index.test.mjs'],
    },
    {
      id: 'q19', kind: 'impact', ref: 'dir:lib/project-adapters', label: 'impact of adapter directory',
      importers: ['lib/project-index.mjs'], tests: ['test/project-index.test.mjs'],
    },
    {
      id: 'q20', kind: 'context', ref: 'dir:lib', label: 'freshness is visible on a directory card',
      needles: ['新鲜度:', 'stale ', 'missing '],
    },
  ];

  const results = [];
  const queryTimes = [];
  for (const question of questions) {
    const started = Date.now();
    let rank = Infinity;
    let detail = '';
    let ok = false;
    if (question.kind === 'search') {
      const result = projectSearch(db, question.query, { scope, root, limit: 8 });
      rank = searchRank(result, question.fields, question.match);
      ok = Number.isFinite(rank);
      detail = ok ? `rank ${rank}` : 'not found';
    } else if (question.kind === 'context') {
      const result = projectContext(db, question.ref, {
        scope, root, budget: 4000, includeCode: question.includeCode === true,
        startLine: question.startLine, endLine: question.endLine, maxLines: question.maxLines,
        sync: false,
      });
      ok = question.expectOk === false ? result.ok === false : contextPass(result, question.needles ?? []);
      rank = ok ? 1 : Infinity;
      detail = ok ? 'card ok' : `ok=${result.ok}`;
    } else {
      const result = projectImpact(db, question.ref, { scope, root, depth: 3 });
      const importerOk = (question.importers ?? []).every(item => result.importers.includes(item));
      const testOk = (question.tests ?? []).every(item => result.tests.some(test => test.path === item));
      ok = Boolean(result.ok && importerOk && testOk);
      rank = ok ? 1 : Infinity;
      detail = ok ? 'impact ok' : `importers=${result.importers?.length ?? 0} tests=${result.tests?.length ?? 0}`;
    }
    const elapsedMs = Date.now() - started;
    queryTimes.push(elapsedMs);
    results.push({ id: question.id, label: question.label, kind: question.kind, ok, rank, elapsedMs, detail });
  }

  const winsTop1 = results.filter(item => item.rank === 1).length;
  const winsTop5 = results.filter(item => item.rank <= 5).length;
  const mrr = results.reduce((sum, item) => sum + (Number.isFinite(item.rank) ? 1 / item.rank : 0), 0) / results.length;
  const sorted = [...queryTimes].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
  const report = {
    ok: results.every(item => item.ok),
    root, scope, indexMs, index: index ? {
      files: index.files, symbols: index.symbols, apis: index.apis, modules: index.modules, edges: index.edges,
    } : null,
    questions: results.length, top1: winsTop1 / results.length, top5: winsTop5 / results.length, mrr, p95,
    results,
  };

  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`project-code-memory · ${root}\n`);
    process.stdout.write(`index ${report.index?.files ?? 0} files · ${report.index?.symbols ?? 0} symbols · ${report.index?.apis ?? 0} APIs · ${report.index?.edges ?? 0} edges · ${indexMs}ms\n`);
    for (const item of results) {
      process.stdout.write(`${item.ok ? 'PASS' : 'FAIL'} ${item.id} ${item.label} · ${item.detail} · ${item.elapsedMs}ms\n`);
    }
    process.stdout.write(`top1 ${(report.top1 * 100).toFixed(1)}% · top5 ${(report.top5 * 100).toFixed(1)}% · MRR ${report.mrr.toFixed(3)} · p95 ${p95}ms\n`);
  }

  if (strict && (report.top1 < 0.8 || report.top5 < 0.95 || report.mrr < 0.85 || p95 > 200)) {
    process.exitCode = 1;
  }
}

main();
