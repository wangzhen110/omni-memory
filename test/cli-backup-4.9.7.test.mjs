// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * OM-04 contract: the CLI must expose the same backup/restore path as the
 * tools, with a preview by default. This is a real two-home round trip, not a
 * unit test of the merge planner: export from A, copy the file into B's backup
 * directory, preview (no write), apply, then apply again (dedupe).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'hosts', 'cli.mjs');

function run(home, projectDir, args) {
  const result = spawnSync(process.execPath, [cli, ...args, '--dir', projectDir], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      OMNI_HOME: home,
      DSH_HOME: home,
      OMNI_VERSION_CHECK_DISABLED: '1',
      OMNI_DISABLE_SEMANTIC: '1',
    },
  });
  assert.equal(result.status, 0, `omni ${args.join(' ')} failed:\n${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

test('CLI export/import: preview is read-only, apply is idempotent, scope/source/tombstone survive', () => {
  const homeA = mkdtempSync(path.join(tmpdir(), 'omni-cli-a-'));
  const homeB = mkdtempSync(path.join(tmpdir(), 'omni-cli-b-'));
  const projectDir = path.join(homeA, 'project-demo');
  mkdirSync(projectDir, { recursive: true });
  writeFileSync(path.join(projectDir, '.omni-project'), JSON.stringify({ key: 'proj:demo#abc123', name: 'Demo' }));
  const backupName = 'roundtrip.json';
  try {
    const active = JSON.parse(run(homeA, projectDir, [
      'write', '--kind', 'note', '--source', 'fixture/cli-backup', '--text', 'CLI备份往返活跃笔记',
    ]));
    const tomb = JSON.parse(run(homeA, projectDir, [
      'write', '--kind', 'note', '--source', 'fixture/cli-tombstone', '--text', 'CLI备份往返墓碑笔记',
    ]));
    run(homeA, projectDir, ['forget', '--kind', 'note', '--id', String(tomb.id)]);
    run(homeA, projectDir, ['export', '--path', backupName]);

    const sourceBackup = path.join(homeA, 'memory', 'backups', backupName);
    assert.ok(existsSync(sourceBackup), 'export must create the named backup');
    const targetDir = path.join(homeB, 'memory', 'backups');
    mkdirSync(targetDir, { recursive: true });
    copyFileSync(sourceBackup, path.join(targetDir, backupName));

    // Preview: no rows may land in B.
    const preview = run(homeB, projectDir, ['import', '--path', backupName]);
    assert.match(preview, /would import 2 notes/);
    let db = new DatabaseSync(path.join(homeB, 'memory', 'omni.db'));
    try {
      assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM notes').get().n), 0, 'preview must not write');
    } finally {
      db.close();
    }

    const applied = run(homeB, projectDir, ['import', '--path', backupName, '--apply']);
    assert.match(applied, /imported 2 notes/);
    run(homeB, projectDir, ['import', '--path', backupName, '--apply']);

    db = new DatabaseSync(path.join(homeB, 'memory', 'omni.db'));
    try {
      const rows = db.prepare('SELECT text, scope, source, deleted_at FROM notes ORDER BY id').all();
      assert.equal(rows.length, 2, 'a repeated apply must deduplicate by content');
      const activeRow = rows.find(row => row.text === 'CLI备份往返活跃笔记');
      const tombRow = rows.find(row => row.text === 'CLI备份往返墓碑笔记');
      assert.equal(activeRow.scope, 'proj:demo#abc123');
      assert.equal(activeRow.source, 'fixture/cli-backup');
      assert.equal(activeRow.deleted_at, null);
      assert.equal(tombRow.scope, 'proj:demo#abc123');
      assert.equal(tombRow.source, 'fixture/cli-tombstone');
      assert.ok(Number(tombRow.deleted_at) > 0, 'tombstone state must survive export/import');
    } finally {
      db.close();
    }
  } finally {
    rmSync(homeA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    rmSync(homeB, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
