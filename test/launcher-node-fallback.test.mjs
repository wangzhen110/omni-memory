import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const LAUNCHER = path.join(ROOT, 'scripts', 'launchers', 'omni-serve-7788.exe');

test('launcher resolves a deleted configured Node version through versions/current', t => {
  if (process.platform !== 'win32') {
    t.skip('launcher is Windows-only');
    return;
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-launcher-node-fallback-'));
  try {
    const versions = path.join(dir, 'versions');
    const liveVersion = path.join(versions, '22.23.4-6');
    mkdirSync(liveVersion, { recursive: true });
    const liveNode = path.join(liveVersion, 'node.exe');
    writeFileSync(liveNode, 'fake node');
    writeFileSync(path.join(versions, 'current'), '22.23.4-6\n');

    const executable = path.join(dir, 'launcher.exe');
    copyFileSync(LAUNCHER, executable);
    const mainLog = path.join(dir, 'omni-serve-7788.log');
    writeFileSync(path.join(dir, 'omni-serve-7788.json'), `${JSON.stringify({
      repo: dir,
      node: path.join(versions, '22.22.2-6', 'node.exe'),
      port: 7799,
      mainLog,
      errorLog: path.join(dir, 'omni-serve-7788.err.log'),
      stdoutLog: path.join(dir, 'omni-serve-7788.stdout.log'),
      stderrLog: path.join(dir, 'omni-serve-7788.stderr.log'),
      launcherErrorLog: path.join(dir, 'omni-serve-7788.launcher.err.log'),
    }, null, 2)}\n`);

    const output = path.join(dir, 'probe.txt');
    const result = spawnSync(executable, ['--probe-node', output], {
      cwd: dir,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10_000,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const actualNode = readFileSync(output, 'utf8').trim();
    assert.equal(path.basename(actualNode), 'node.exe');
    assert.equal(path.basename(path.dirname(actualNode)), '22.23.4-6');
    assert.ok(actualNode.includes('omni-launcher-node-fallback-'));
    assert.match(readFileSync(mainLog, 'utf8'), /configured node missing: .*22\.22\.2-6.*using .*22\.23\.4-6/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
