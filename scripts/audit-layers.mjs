#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * `npm run audit:layers` — read-only L1/L2/L3 health report.
 *
 * Usage:
 *   npm run audit:layers
 *   node scripts/audit-layers.mjs --json
 *   node scripts/audit-layers.mjs --db C:\path\to\omni.db --out docs/LAYER-AUDIT.json --json
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { auditLayers, auditStrictViolations, defaultDbPath, renderLayerAudit } from '../lib/layer-audit.mjs';

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
  return value;
}

function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('usage: node scripts/audit-layers.mjs [--db <path>] [--json] [--out <file>] [--sample <n>] [--strict]');
    return;
  }
  const dbPath = argValue('--db') ?? defaultDbPath();
  const sampleLimit = Number(argValue('--sample') ?? 20);
  const report = auditLayers({ dbPath, sampleLimit });
  const json = process.argv.includes('--json');
  const output = json ? `${JSON.stringify(report, null, 2)}\n` : `${renderLayerAudit(report)}\n`;
  const out = argValue('--out');
  if (out) {
    const target = path.resolve(out);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, output, 'utf8');
    console.log(`wrote ${target}`);
  } else {
    process.stdout.write(output);
  }
  if (process.argv.includes('--strict')) {
    const violations = auditStrictViolations(report);
    if (violations.length) {
      for (const violation of violations) console.error(`strict: ${violation}`);
      process.exitCode = 1;
    }
  }
}

try {
  main();
} catch (error) {
  console.error(`audit:layers failed: ${error?.message ?? error}`);
  process.exitCode = 1;
}
