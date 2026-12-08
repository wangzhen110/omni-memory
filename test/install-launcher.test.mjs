import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertStableNodePath, cleanupOldLaunchers, installLauncherFromCommit, launcherTargetPath, unstableNodePathReason } from '../scripts/install-launcher.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const GIT = ['C:\\Program Files\\Git\\cmd\\git.exe', 'git'].find(candidate => candidate === 'git' || existsSync(candidate)) || 'git';
const STABLE_NODE = 'C:\\Program Files\\nodejs\\node.exe';

function gitIn(dir, args) {
  const result = spawnSync(GIT, ['-C', dir, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test('launcher node validation rejects application-managed runtimes', () => {
  const local = 'C:\\Users\\Test\\AppData\\Local';
  assert.match(
    unstableNodePathReason(path.join(local, 'Doubao', 'sandbox_runtime', 'bases', 'abc', 'node', 'node.exe'), { LOCALAPPDATA: local }),
    /LOCALAPPDATA/,
  );
  assert.match(
    unstableNodePathReason('C:\\Users\\Test\\.workbuddy\\binaries\\node\\versions\\22.23.4-6\\node.exe', { LOCALAPPDATA: local }),
    /application-managed/,
  );
  assert.equal(unstableNodePathReason(path.join(local, 'Programs', 'nodejs', 'node.exe'), { LOCALAPPDATA: local }), null);
  assert.equal(unstableNodePathReason(path.join(local, 'Programs', 'OmniMemory', 'runtime', 'node.exe'), { LOCALAPPDATA: local }), null);
  assert.equal(unstableNodePathReason('D:\\Tools\\node-v24.23.0-win-x64\\node.exe', { LOCALAPPDATA: local }), null);
  let message = '';
  try {
    assertStableNodePath(path.join(local, 'Doubao', 'node.exe'), { LOCALAPPDATA: local });
  } catch (error) {
    message = String(error.message);
  }
  assert.match(message, /LOCALAPPDATA/);
  assert.match(message, /Programs\\nodejs/);
  assert.doesNotMatch(message, /version manager/);
});

test('launcher cleanup keeps the current build and removes stale artifacts by age', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'omni-launcher-cleanup-'));
  try {
    const now = Date.UTC(2026, 11, 7, 12, 0, 0);
    const day = 24 * 60 * 60 * 1000;
    const current = path.join(home, 'omni-serve-7788-aaaaaaaa.exe');
    const recent = path.join(home, 'omni-serve-7788-bbbbbbbb.exe');
    const old = path.join(home, 'omni-serve-7788-cccccccc.exe');
    const stale = [
      'omni-serve-7788.exe',
      'omni-serve-7788-launcher.cs',
      'omni-serve-7788.vbs',
      'omni-serve-7788-3.9.5-20261123-083535.ps1',
      'omni-serve-7788.exe.bak-3.11.6-powershell',
      'omni-serve-7788.ps1.bak-3.11.6-powershell',
      'omni-serve-7788.log.legacy-20261123-131709',
      'omni-serve-7788.stderr.log.legacy-20261123-131709',
      'omni-serve-7788.stdout.log.legacy-20261123-131709',
    ].map(name => path.join(home, name));
    const keep = [
      'omni-serve-7788.json',
      'omni-serve-7788.log',
      'notes.txt',
    ].map(name => path.join(home, name));
    for (const file of [current, recent, old, ...stale, ...keep]) writeFileSync(file, 'launcher');
    utimesSync(current, new Date(now - 60 * day), new Date(now - 60 * day));
    utimesSync(recent, new Date(now - 1 * day), new Date(now - 1 * day));
    for (const file of [old, ...stale, ...keep]) utimesSync(file, new Date(now - 30 * day), new Date(now - 30 * day));
    const result = cleanupOldLaunchers(home, current, { maxAgeDays: 7, now });
    assert.equal(result.maxAgeDays, 7);
    assert.deepEqual(
      result.removed.map(file => path.basename(file)).sort(),
      [old, ...stale].map(file => path.basename(file)).sort(),
    );
    assert.equal(existsSync(old), false);
    assert.equal(existsSync(recent), true);
    assert.equal(existsSync(current), true);
    for (const file of stale) assert.equal(existsSync(file), false);
    for (const file of keep) assert.equal(existsSync(file), true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('install-launcher stages a content-addressed binary and a sidecar config', t => {
  if (process.platform !== 'win32') {
    t.skip('launcher installation is Windows-only');
    return;
  }
  const repo = mkdtempSync(path.join(tmpdir(), 'omni-install-launcher-repo-'));
  const home = mkdtempSync(path.join(tmpdir(), 'omni-install-launcher-home-'));
  try {
    const launcher = Buffer.from('content addressed launcher');
    const sha256 = createHash('sha256').update(launcher).digest('hex');
    mkdirSync(path.join(repo, 'scripts', 'launchers'), { recursive: true });
    writeFileSync(path.join(repo, 'scripts', 'launchers', 'omni-serve-7788.exe'), launcher);
    writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify({
      name: '@local/omni-memory',
      version: '3.11.8',
      omni: { launcher: { path: 'scripts/launchers/omni-serve-7788.exe', sha256 } },
    }, null, 2)}\n`);
    gitIn(repo, ['init', '-q']);
    gitIn(repo, ['config', 'user.email', 'test@example.com']);
    gitIn(repo, ['config', 'user.name', 'Test']);
    gitIn(repo, ['add', 'package.json', 'scripts/launchers/omni-serve-7788.exe']);
    gitIn(repo, ['commit', '-q', '-m', 'release']);
    const commit = gitIn(repo, ['rev-parse', 'HEAD']);

    const plan = installLauncherFromCommit({ repo, commit, home, node: STABLE_NODE, task: 'NoSuchTask', noTask: true });
    assert.equal(plan.ok, true);
    assert.equal(plan.dryRun, true);
    assert.equal(plan.target, launcherTargetPath(home, sha256));
    assert.equal(existsSync(plan.target), false);

    const applied = installLauncherFromCommit({ repo, commit, home, node: STABLE_NODE, task: 'NoSuchTask', noTask: true, apply: true });
    assert.equal(applied.ok, true, applied.error);
    assert.equal(applied.dryRun, false);
    assert.equal(applied.launcherIntegrity, 'sha256-in-commit');
    assert.equal(applied.releaseSignatureVerified, false);
    assert.equal(readFileSync(applied.target).equals(launcher), true);
    const sidecar = JSON.parse(readFileSync(applied.configFile, 'utf8'));
    assert.equal(sidecar.repo, repo);
    assert.equal(sidecar.port, 7788);
    assert.ok(path.isAbsolute(sidecar.node));

    const again = installLauncherFromCommit({ repo, commit, home, node: STABLE_NODE, task: 'NoSuchTask', noTask: true, apply: true });
    assert.equal(again.ok, true, again.error);
    assert.equal(again.installed, true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test('install-launcher refuses a commit whose package hash disagrees with the bytes', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'omni-install-launcher-bad-'));
  const home = mkdtempSync(path.join(tmpdir(), 'omni-install-launcher-bad-home-'));
  try {
    const launcher = Buffer.from('launcher payload');
    mkdirSync(path.join(repo, 'scripts', 'launchers'), { recursive: true });
    writeFileSync(path.join(repo, 'scripts', 'launchers', 'omni-serve-7788.exe'), launcher);
    writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify({
      name: '@local/omni-memory',
      version: '3.11.8',
      omni: { launcher: { path: 'scripts/launchers/omni-serve-7788.exe', sha256: '0'.repeat(64) } },
    }, null, 2)}\n`);
    gitIn(repo, ['init', '-q']);
    gitIn(repo, ['config', 'user.email', 'test@example.com']);
    gitIn(repo, ['config', 'user.name', 'Test']);
    gitIn(repo, ['add', 'package.json', 'scripts/launchers/omni-serve-7788.exe']);
    gitIn(repo, ['commit', '-q', '-m', 'bad release']);
    const commit = gitIn(repo, ['rev-parse', 'HEAD']);
    assert.throws(
      () => installLauncherFromCommit({ repo, commit, home, node: STABLE_NODE, task: 'NoSuchTask', noTask: true, apply: true }),
      /launcher hash mismatch/,
    );
    assert.equal(existsSync(path.join(home, 'omni-serve-7788.json')), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});
