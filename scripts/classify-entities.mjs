#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Apply the reviewed entity-kind map. This only writes `entities.kind`; it
 * never deletes an entity or rewrites a fact/edge. Default is dry-run.
 *
 *   npm run classify:entities
 *   npm run classify:entities -- --apply
 */

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { auditLayers, defaultDbPath } from '../lib/layer-audit.mjs';

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  return process.argv[index + 1];
}

const apply = process.argv.includes('--apply');
const dbPath = path.resolve(argValue('--db') ?? defaultDbPath());
if (!existsSync(dbPath)) {
  console.error(`database not found: ${dbPath}`);
  process.exit(1);
}

const report = auditLayers({ dbPath });
const changes = report.entities.items.filter(item => item.storedKind !== item.kind);
if (!apply) {
  console.log(JSON.stringify({
    dbPath,
    apply: false,
    wouldChange: changes.length,
    changes,
  }, null, 2));
  process.exit(0);
}

const db = new DatabaseSync(dbPath);
try {
  db.exec('PRAGMA busy_timeout = 5000');
  const update = db.prepare('UPDATE entities SET kind = ? WHERE name = ?');
  db.exec('BEGIN IMMEDIATE');
  let changed = 0;
  for (const item of changes) changed += Number(update.run(item.kind, item.name).changes);
  db.exec('COMMIT');
  console.log(JSON.stringify({ dbPath, apply: true, changed }, null, 2));
} catch (error) {
  try { db.exec('ROLLBACK'); } catch { /* no open transaction */ }
  console.error(`classify:entities failed: ${error?.message ?? error}`);
  process.exitCode = 1;
} finally {
  db.close();
}
