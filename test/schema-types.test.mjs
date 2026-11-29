// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSingleTypes, findTypeArrays, inspectToolDefinitions } from '../lib/schema-guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// DeepSeek Harness rejects `type: [...]` outright and aborts the whole plugin
// mount, so a single stray array costs every memory_* tool. These tests keep
// that shape out of the tree.

test('assertSingleTypes rejects a type array with the field path', () => {
  const schema = { type: 'object', properties: { indexedAt: { type: ['number', 'null'] } } };
  assert.throws(() => assertSingleTypes(schema), /properties\.indexedAt\.type must be a single type string/);
});

test('assertSingleTypes walks oneOf branches, items and additionalProperties', () => {
  assert.throws(
    () => assertSingleTypes({ oneOf: [{ type: 'object' }, { type: ['string', 'null'] }] }),
    /oneOf\[1\]\.type/,
  );
  assert.throws(() => assertSingleTypes({ type: 'array', items: { type: ['number', 'null'] } }), /items\.type/);
  assert.throws(
    () => assertSingleTypes({ additionalProperties: { type: ['object', 'null'] } }),
    /additionalProperties\.type/,
  );
});

test('nullable schemas written as oneOf pass the guard', () => {
  const schema = {
    type: 'object',
    properties: {
      project: { oneOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] },
      indexedAt: { oneOf: [{ type: 'number' }, { type: 'null' }] },
      hits: { type: 'number' },
    },
  };
  assert.deepEqual(findTypeArrays(schema), []);
  assert.doesNotThrow(() => assertSingleTypes(schema));
});

test('inspectToolDefinitions reports parameters and output.schema by tool name', () => {
  const problems = inspectToolDefinitions([
    { name: 'memory_ok', parameters: { type: 'object' }, output: { schema: { type: 'object' } } },
    { name: 'memory_bad', parameters: { type: 'object', properties: { at: { type: ['string', 'null'] } } } },
    { name: 'memory_bad_output', output: { schema: { type: 'object', properties: { at: { type: ['number', 'null'] } } } } },
  ]);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^memory_bad: parameters\.properties\.at\.type/);
  assert.match(problems[1], /^memory_bad_output: output\.schema\.properties\.at\.type/);
});

test('no shipping source file declares a JSON Schema type array', () => {
  const offenders = [];
  const roots = ['lib', 'hosts', 'scripts', 'bench'];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(mjs|cjs|js|ts)$/.test(entry.name)) continue;
      const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;
        if (/type\s*:\s*\[/.test(line)) offenders.push(`${path.relative(ROOT, full)}:${index + 1}: ${line.trim()}`);
      });
    }
  };
  for (const root of roots) {
    const full = path.join(ROOT, root);
    if (fs.existsSync(full)) walk(full);
  }
  const entry = path.join(ROOT, 'index.js');
  if (fs.existsSync(entry)) {
    fs.readFileSync(entry, 'utf8').split(/\r?\n/).forEach((line, index) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/type\s*:\s*\[/.test(line)) offenders.push(`index.js:${index + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, [], `type arrays must be rewritten as oneOf:\n${offenders.join('\n')}`);
});
