// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { boot } from './helpers.mjs';

const SCRIPT = path.resolve(import.meta.dirname, '..', 'scripts', 'eval-qa-judge.mjs');

function runScript(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
}

test('eval-qa-judge exits 2 with no judge env and writes nothing', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-eval-unconfigured-'));
  try {
    const env = { ...process.env, OMNI_HOME: dir, DSH_HOME: dir, OMNI_DISABLE_SEMANTIC: '1', OMNI_VERSION_CHECK_DISABLED: '1' };
    for (const name of ['OMNI_EVAL_API_URL', 'OMNI_EVAL_API_KEY', 'OMNI_EVAL_MODEL']) delete env[name];
    const out = path.join(dir, 'unused.json');
    const result = await runScript(['--limit', '1', '--out', out], env);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /OMNI_EVAL_API_URL/);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('eval-qa-judge scores with a stub judge and writes stable JSON plus Markdown', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-eval-stub-'));
  const home = path.join(dir, 'home');
  let app = null;
  let server = null;
  try {
    app = await boot({ home });
    await app.call('memory_write', { kind: 'note', scope: 'global', text: '测试偏好：用户偏好蓝色。' });
    app.cleanup();
    app = null;

    const requestBodies = [];
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        requestBodies.push(JSON.parse(body));
        const content = JSON.stringify({ answer: '用户偏好蓝色。', faithfulness: 0.9, contextRecall: 0.8, contextPrecision: 0.7 });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    const questions = path.join(dir, 'q.jsonl');
    writeFileSync(questions, `${JSON.stringify({ id: 't-1', category: 'basic', scope: 'global', question: '用户偏好什么颜色？', reference: '用户偏好蓝色。' })}\n`);
    const out = path.join(dir, 'out', 'eval.json');
    const env = {
      ...process.env,
      OMNI_HOME: home,
      DSH_HOME: home,
      OMNI_DISABLE_SEMANTIC: '1',
      OMNI_VERSION_CHECK_DISABLED: '1',
      OMNI_EVAL_API_URL: `http://127.0.0.1:${port}/v1/chat/completions`,
      OMNI_EVAL_API_KEY: 'test-key',
      OMNI_EVAL_MODEL: 'stub-model',
    };
    const result = await runScript(['--limit', '1', '--questions', questions, '--out', out], env);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(requestBodies.length, 1);
    assert.equal(requestBodies[0].temperature, 0);
    assert.equal(requestBodies[0].model, 'stub-model');
    assert.match(requestBodies[0].messages[0].content, /faithfulness/);

    const report = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(report.model, 'stub-model');
    assert.equal(report.promptVersion, 'v1');
    assert.equal(report.total, 1);
    assert.deepEqual(report.summary, { faithfulness: 0.9, contextRecall: 0.8, contextPrecision: 0.7 });
    assert.equal(report.questions[0].id, 't-1');
    assert.equal(report.questions[0].hits, 1);
    assert.ok(report.questions[0].contextChars > 0);
    assert.match(report.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal('context' in report.questions[0], false, 'full recalled context must not be stored in the report');
    const markdown = readFileSync(out.replace(/\.json$/, '.md'), 'utf8');
    assert.match(markdown, /faithfulness/);
    assert.match(markdown, /\| t-1 \|/);
  } finally {
    if (app) app.cleanup();
    if (server) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});