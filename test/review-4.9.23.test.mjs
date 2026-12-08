import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createProjectIndexSchema } from '../lib/project-schema.mjs';
import { ctagsCandidateFiles, indexProject } from '../lib/project-index.mjs';
import { describeHeadDelta } from '../scripts/release-delta.mjs';
import { hardenBackupDirectory, projectByAgent, resolveBackupPrincipal } from '../lib/store.mjs';

function projectDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
  createProjectIndexSchema(db);
  return db;
}

test('ctags input excludes languages already parsed in-process', () => {
  const files = [
    { path: 'src/a.js', lang: 'javascript' },
    { path: 'src/b.ts', lang: 'typescript' },
    { path: 'openapi.yaml', lang: 'openapi' },
    { path: 'schema.graphql', lang: 'graphql' },
    { path: 'src/a.py', lang: 'python' },
    { path: 'src/A.java', lang: 'java' },
  ];
  assert.deepEqual(ctagsCandidateFiles(files).map(file => file.path), ['src/a.py', 'src/A.java']);
});

test('a missing ctags binary is visible as a degraded index, not a silent empty symbol set', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'omni-ctags-degraded-'));
  const old = process.env.OMNI_CTAGS_BIN;
  try {
    mkdirSync(path.join(root, 'src'), { recursive: true });
    writeFileSync(path.join(root, 'src', 'worker.py'), 'def run(value):\n    return value\n');
    process.env.OMNI_CTAGS_BIN = path.join(root, 'missing-ctags');
    const report = indexProject(projectDb(), root, { scope: 'proj:ctags-degraded', ctags: true });
    assert.equal(report.ok, true);
    assert.equal(report.ctags.available, false);
    assert.equal(report.degraded, true);
    assert.deepEqual(report.degradedReasons, ['ctags-unavailable']);
  } finally {
    if (old === undefined) delete process.env.OMNI_CTAGS_BIN;
    else process.env.OMNI_CTAGS_BIN = old;
    rmSync(root, { recursive: true, force: true });
  }
});

test('the generated release manifest is an allowed post-release metadata delta', () => {
  const runGit = (_repo, args) => {
    if (args[0] === 'rev-list') return '1';
    if (args[0] === 'merge-base') return '';
    if (args[0] === 'diff') return 'docs/COMPLETION-4.9.23.md\nomni-update-manifest-v2.json';
    throw new Error(`unexpected git call: ${args.join(' ')}`);
  };
  const delta = describeHeadDelta(runGit, '/tmp/repo', 'a'.repeat(40), 'b'.repeat(40));
  assert.equal(delta.allowed, true);
  assert.equal(delta.reason, 'docs-only-descendant');
  assert.deepEqual(delta.files, ['docs/COMPLETION-4.9.23.md', 'omni-update-manifest-v2.json']);
});

test('session and agent caches are bounded', () => {
  projectByAgent.clear();
  try {
    for (let index = 0; index < 1100; index += 1) projectByAgent.set(`agent-${index}`, 'proj:bounded');
    assert.equal(projectByAgent.size, 1024);
    assert.equal(projectByAgent.has('agent-0'), false);
    assert.equal(projectByAgent.has('agent-1099'), true);
  } finally {
    projectByAgent.clear();
  }
});

test('backup principal keeps the domain qualifier when the OS user is bare', () => {
  assert.equal(
    resolveBackupPrincipal({
      userInfo: () => ({ username: 'Administrator' }),
      env: { USERDOMAIN: 'PC-20261022JWAL', USERNAME: 'Administrator' },
    }),
    'PC-20261022JWAL\\Administrator',
  );
  assert.equal(
    resolveBackupPrincipal({
      userInfo: () => ({ username: 'Administrator' }),
      env: { USERDOMAIN: 'CORP', USERNAME: 'Administrator' },
    }),
    'CORP\\Administrator',
  );
});

test('backup principal stays bare when no domain is available', () => {
  assert.equal(
    resolveBackupPrincipal({ userInfo: () => ({ username: 'Administrator' }), env: {} }),
    'Administrator',
  );
});

test('backup principal does not double-qualify an already qualified user', () => {
  assert.equal(
    resolveBackupPrincipal({
      userInfo: () => ({ username: 'CORP\\Administrator' }),
      env: { USERDOMAIN: 'CORP' },
    }),
    'CORP\\Administrator',
  );
  assert.equal(
    resolveBackupPrincipal({
      userInfo: () => { throw new Error('no os user'); },
      env: { USERDOMAIN: 'CORP', USERNAME: 'backup' },
    }),
    'CORP\\backup',
  );
});

test('Windows backup ACL hardening survives a missing USERNAME', { skip: process.platform !== 'win32' }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-backup-acl-'));
  const oldUser = process.env.USERNAME;
  const oldDomain = process.env.USERDOMAIN;
  try {
    writeFileSync(path.join(dir, 'snapshot.json'), '{}\n');
    delete process.env.USERNAME;
    delete process.env.USERDOMAIN;
    const resolved = resolveBackupPrincipal();
    assert.ok(resolved.length > 0, 'os.userInfo() must provide a fallback principal');
    assert.equal(resolveBackupPrincipal({ principal: ' TEST\\backup ' }), 'TEST\\backup');
    hardenBackupDirectory(dir, { principal: resolved });
    const icacls = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
    const acl = execFileSync(icacls, [path.join(dir, 'snapshot.json')], { encoding: 'utf8', windowsHide: true });
    assert.doesNotMatch(acl, /CodexSandboxUsers/i, 'sandbox readers must not remain on the backup file');
    assert.doesNotMatch(acl, /BUILTIN\\Users|Authenticated Users/i, 'generic local users must not remain on the backup file');
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'snapshot.json'), 'utf8')), {});
  } finally {
    if (oldUser === undefined) delete process.env.USERNAME;
    else process.env.USERNAME = oldUser;
    if (oldDomain === undefined) delete process.env.USERDOMAIN;
    else process.env.USERDOMAIN = oldDomain;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('npm installs do not run dependency lifecycle scripts by default', () => {
  const text = readFileSync(new URL('../.npmrc', import.meta.url), 'utf8');
  assert.match(text, /^ignore-scripts=true$/m);
});
