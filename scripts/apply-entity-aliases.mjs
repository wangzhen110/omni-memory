#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Apply a reviewed alias map. Default is dry-run; `--apply` calls the same
 * `linkEntity` transaction used by `memory_link_entity`, so facts and edges
 * move with the alias instead of only inserting a registry row.
 *
 *   npm run link:entities -- --file docs/entity-aliases.json
 *   npm run link:entities -- --file docs/entity-aliases.json --apply
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { openStore } from '../lib/store.mjs';
import { linkEntity } from '../lib/search.mjs';

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  return process.argv[index + 1];
}

const file = path.resolve(argValue('--file') ?? 'docs/entity-aliases.json');
const apply = process.argv.includes('--apply');
let mappings;
try {
  mappings = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`cannot read alias map ${file}: ${error?.message ?? error}`);
  process.exit(1);
}
if (!Array.isArray(mappings)) {
  console.error('alias map must be a JSON array');
  process.exit(1);
}

const s = openStore();
const results = [];
for (const item of mappings) {
  const alias = String(item?.alias ?? '').trim();
  const canonical = String(item?.canonical ?? '').trim();
  if (!alias || !canonical) continue;
  try {
    results.push({
      ...linkEntity(s, alias, canonical, { apply }),
      reason: item?.reason ?? null,
    });
  } catch (error) {
    results.push({ alias, canonical, applied: false, error: String(error?.message ?? error) });
  }
}
console.log(JSON.stringify({ file, apply, results }, null, 2));
