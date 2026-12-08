#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Apply a human-reviewed shadow-fact file to the object layer.
 *
 * The review file is the authorization boundary. This CLI only loads the app,
 * checks every item against the current note text, and calls the same
 * `memory_write` tool a user would call. It is intentionally not an automatic
 * extractor: see docs/SHADOW-REVIEW-4.9.31.md for why the regex candidate
 * precision is too low to promote without review.
 *
 * Usage:
 *   node scripts/apply-fact-review.mjs --file docs/reviews/4.9.32-facts.json
 *   node scripts/apply-fact-review.mjs --file ... --apply --out docs/evidence/4.9.32-writeback.json
 *   node scripts/apply-fact-review.mjs --file ... --apply --allow-invalidate
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { applyReviewedFacts } from '../lib/fact-writeback.mjs';

function option(name, fallback = '') {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const file = option('--file');
const out = option('--out');
const apply = process.argv.includes('--apply');
const allowInvalidate = process.argv.includes('--allow-invalidate');
const minScore = Number(option('--min-score', '0.9'));
if (!file) {
  console.error('usage: node scripts/apply-fact-review.mjs --file <review.json> [--apply] [--out <report.json>] [--allow-invalidate] [--min-score 0.9]');
  process.exit(2);
}

const home = path.resolve(process.env.OMNI_HOME || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'));
process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

const review = JSON.parse(readFileSync(path.resolve(file), 'utf8'));

// Minimal host surface: enough for index.js to register its tools without a
// web server or an LLM. This is the same shape test/helpers.mjs uses, kept
// local so a packaged install does not need the test directory.
const tools = new Map();
const ctx = {
  agent: { id: 'fact-review-cli' },
  session: { id: 'fact-review-cli', cwd: process.cwd() },
  scope: { id: 'fact-review-cli' },
  tools: {
    register(definition) {
      tools.set(definition.name, definition);
      return () => tools.delete(definition.name);
    },
  },
  on() { return () => {}; },
  get() { return undefined; },
  effect(fn) {
    const dispose = fn();
    return typeof dispose === 'function' ? dispose : () => {};
  },
};
const mod = await import(`../index.js?fact-review=${Date.now()}`);
mod.apply(ctx);
const call = async (name, args = {}) => {
  const tool = tools.get(name);
  if (!tool) throw new Error(`missing tool ${name}`);
  const value = await tool.execute(args, { agent: { id: 'fact-review-cli' }, session: { id: 'fact-review-cli' } });
  return { value, text: tool.output.render(args, value).map(block => block.text).join('\n') };
};

const report = await applyReviewedFacts({ call, mod }, review, {
  apply,
  allowInvalidate,
  minScore,
});
report.file = path.resolve(file);
report.home = home;
report.capturedAt = new Date().toISOString();

const text = `${JSON.stringify(report, null, 2)}\n`;
if (out) {
  mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  writeFileSync(path.resolve(out), text);
}
console.log(text);
