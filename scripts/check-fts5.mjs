#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Report whether the running Node's bundled SQLite has FTS5.
 * `--require` turns a missing FTS5 build into a non-zero exit.
 */

import { DatabaseSync } from 'node:sqlite';

const requireFts5 = process.argv.includes('--require');
const db = new DatabaseSync(':memory:');
let fts5 = false;
let error = null;
try {
  db.exec("CREATE VIRTUAL TABLE temp.fts5_probe USING fts5(text)");
  fts5 = true;
} catch (cause) {
  error = String(cause?.message ?? cause);
} finally {
  db.close();
}
const report = {
  node: process.version,
  sqlite: process.versions.sqlite,
  fts5,
  ...(error ? { error } : {}),
};
console.log(JSON.stringify(report, null, 2));
if (requireFts5 && !fts5) process.exitCode = 1;
