#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Install a launcher binary from a signed commit without ever overwriting a
 * running executable. The task points at a content-addressed copy
 * (`omni-serve-7788-<sha8>.exe`), so an update can stage the new binary while
 * the old service keeps serving; `--restart` switches the scheduled task.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveHome } from '../lib/home.mjs';

const UPDATE_LAUNCHER_PATH = 'scripts/launchers/omni-serve-7788.exe';
const UPDATE_PACKAGE_NAME = '@local/omni-memory';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GIT_CANDIDATES = [process.env.GIT_BIN, 'C:\\Program Files\\Git\\cmd\\git.exe', 'git'].filter(Boolean);
const GIT = GIT_CANDIDATES.find(candidate => candidate === 'git' || existsSync(candidate)) || 'git';
const SCHTASKS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe');
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const DEFAULT_HOME = resolveHome();
const DEFAULT_TASK = process.env.OMNI_SERVICE_TASK || 'OmniMemory7788';
const LAUNCHER_BINARY = /^omni-serve-7788(?:-[0-9a-f]{8})?\.exe$/i;
const LAUNCHER_ARTIFACT = /^(?:omni-serve-7788(?:[.-].*)?\.(?:cs|vbs|ps1)|omni-serve-7788.*\.(?:bak|legacy)-)/i;
// Match both Windows and POSIX separators. The launcher is Windows-only, but
// the path policy is also exercised by the Linux CI runner; relying on
// `path.sep` made the same Windows path pass on Windows and fail on Linux.
const MANAGED_NODE_MARKERS = [
  '/sandbox_runtime/bases/',
  '/.workbuddy/binaries/node/versions/',
];

/**
 * A scheduled task must survive application upgrades. Node shipped inside a
 * third-party sandbox changes its hash-named directory when that app updates;
 * persisting that absolute path guarantees a silent boot failure later. Only
 * standalone Node installs or version managers are accepted.
 */
export function unstableNodePathReason(nodePath, env = process.env) {
  const normalize = value => path.resolve(String(value || '')).replaceAll('\\', '/');
  const resolved = normalize(nodePath);
  const localAppData = String(env.LOCALAPPDATA || '').trim();
  if (localAppData) {
    const base = normalize(localAppData);
    // The standalone per-user installer owns this exact runtime directory.
    // Unlike a third-party sandbox, its path does not change when an unrelated
    // application updates, so a scheduled task may safely persist it.
    const appOwned = `${base}/Programs/OmniMemory/runtime`;
    if (resolved === appOwned || resolved.startsWith(`${appOwned}/`)) return null;
    if (resolved === base || resolved.startsWith(`${base}/`)) {
      const standalone = `${base}/Programs/nodejs`;
      if (resolved !== standalone && !resolved.startsWith(`${standalone}/`)) {
        return 'it lives under LOCALAPPDATA, which is owned by a third-party app';
      }
    }
  }
  const lower = resolved.toLowerCase();
  for (const marker of MANAGED_NODE_MARKERS) {
    if (lower.includes(marker)) {
      return 'it lives in an application-managed runtime directory';
    }
  }
  return null;
}

export function assertStableNodePath(nodePath, env = process.env) {
  const reason = unstableNodePathReason(nodePath, env);
  if (reason) {
    throw new Error(
      `refusing to bind the 7788 service to ${path.resolve(String(nodePath))}: ${reason}. `
      + 'Install a standalone Node 22.13+ into %LOCALAPPDATA%\\Programs\\nodejs or any directory outside %LOCALAPPDATA%, then rerun setup with that node.exe.',
    );
  }
  return path.resolve(String(nodePath));
}

/**
 * Content-addressed binaries are intentionally immutable, but previous
 * versions still consume disk after an upgrade. Keep the current target and
 * remove generated launcher artifacts older than `maxAgeDays` (default 7):
 * hash/plain executables, legacy `.cs`/`.vbs`/`.ps1` sources, `.bak-*` and
 * `.legacy-*` files. The sidecar, current logs and unrelated user files are
 * never touched.
 */
export function cleanupOldLaunchers(home, currentTarget, options = {}) {
  const dir = path.resolve(home);
  const rawMaxAge = Number(options.maxAgeDays ?? 7);
  const maxAgeDays = Number.isFinite(rawMaxAge) && rawMaxAge >= 0 ? rawMaxAge : 7;
  const rawNow = Number(options.now);
  const now = Number.isFinite(rawNow) ? rawNow : Date.now();
  const cutoffMs = now - maxAgeDays * 24 * 60 * 60 * 1000;
  const current = path.basename(path.resolve(String(currentTarget || ''))).toLowerCase();
  if (!existsSync(dir)) return { maxAgeDays, cutoffMs, kept: [], removed: [], errors: [] };
  const kept = [];
  const removed = [];
  const errors = [];
  for (const name of readdirSync(dir)) {
    if (name.toLowerCase() === current) continue;
    if (!LAUNCHER_BINARY.test(name) && !LAUNCHER_ARTIFACT.test(name)) continue;
    const file = path.join(dir, name);
    let info;
    try {
      info = statSync(file);
    } catch (error) {
      errors.push({ file, error: String(error?.message ?? error) });
      continue;
    }
    if (info.mtimeMs >= cutoffMs) {
      kept.push(file);
      continue;
    }
    try {
      rmSync(file, { force: true });
      removed.push(file);
    } catch (error) {
      errors.push({ file, error: String(error?.message ?? error) });
    }
  }
  return { maxAgeDays, cutoffMs, kept, removed, errors };
}

function run(command, args, options = {}) {
  try {
    return { ok: true, stdout: execFileSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true, timeout: 30_000, ...options }).trim() };
  } catch (error) {
    return { ok: false, stdout: String(error?.stdout ?? '').trim(), stderr: String(error?.stderr ?? error?.message ?? error).trim() };
  }
}

/**
 * `schtasks` writes its diagnostics in the Windows OEM code page. Decoding the
 * bytes as UTF-8 turns a localized "task not found" into mojibake and makes the
 * caller guess. Decode as GBK when available, with UTF-8 as the fallback.
 */
function decodeWindowsOutput(buffer) {
  if (buffer === undefined || buffer === null) return '';
  if (typeof buffer === 'string') return buffer.trim();
  try {
    return new TextDecoder('gbk').decode(buffer).trim();
  } catch {
    return Buffer.from(buffer).toString('utf8').trim();
  }
}

function runBuffer(command, args, options = {}) {
  try {
    return {
      ok: true,
      stdout: decodeWindowsOutput(execFileSync(command, args, { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024, windowsHide: true, timeout: 30_000, ...options })),
      stderr: '',
    };
  } catch (error) {
    return {
      ok: false,
      stdout: decodeWindowsOutput(error?.stdout),
      stderr: decodeWindowsOutput(error?.stderr) || String(error?.message ?? error).trim(),
    };
  }
}

function gitShow(repo, commit, file) {
  return execFileSync(GIT, ['show', `${commit}:${file}`], { cwd: repo, maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function launcherTargetPath(home, sha256Hex) {
  return path.join(home, `omni-serve-7788-${sha256Hex.slice(0, 8)}.exe`);
}

function writeConfig(home, config) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = path.join(home, 'omni-serve-7788.json');
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  if (existsSync(file)) rmSync(file, { force: true });
  renameSync(temporary, file);
  return file;
}

function taskQuery(taskName) {
  const result = runBuffer(SCHTASKS, ['/Query', '/TN', taskName, '/XML']);
  if (result.ok) {
    const xml = result.stdout;
    const match = xml.match(/<Command>(.*?)<\/Command>/is);
    return {
      state: 'present',
      command: match ? match[1].replaceAll('&quot;', '"').trim() : null,
      error: null,
    };
  }
  const message = [result.stderr, result.stdout].filter(Boolean).join(' ').trim();
  const lower = message.toLowerCase();
  // `schtasks` uses different localized strings, but a missing task is still a
  // definitive answer. A permissions/security-policy failure is not: treating
  // it as "missing" used to create a second task in restricted environments.
  if (/cannot find|not exist|not found|no such|找不到|不存在|没有找到/.test(lower)) {
    return { state: 'missing', command: null, error: null };
  }
  return {
    state: 'unknown',
    command: null,
    error: message || 'schtasks /Query failed without a diagnostic',
  };
}

function stopTask(taskName) {
  return run(SCHTASKS, ['/End', '/TN', taskName]);
}

function startTask(taskName) {
  return run(SCHTASKS, ['/Run', '/TN', taskName]);
}

function psQuote(value) {
  return String(value).replaceAll("'", "''");
}

function changeTaskCommand(taskName, target, home) {
  // `schtasks /Change /TR` asks for the run-as password on some Windows builds
  // even for an Interactive token. Set-ScheduledTask updates the same action
  // without that prompt, and windowsHide keeps the helper invisible.
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$action = New-ScheduledTaskAction -Execute '${psQuote(target)}' -WorkingDirectory '${psQuote(home)}'`,
    `Set-ScheduledTask -TaskName '${psQuote(taskName)}' -Action $action | Out-Null`,
  ].join('; ');
  return run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]);
}

function createTask(taskName, target) {
  // A fresh checkout has no OmniMemory7788 task. `/SC ONLOGON` is enough for a
  // user-level memory daemon: it starts when the user logs in, in the user's
  // own token, and the launcher reads its config from the executable's folder.
  // The path is quoted for schtasks; `/F` makes an interrupted previous run
  // recoverable without a password prompt.
  return run(SCHTASKS, [
    '/Create', '/SC', 'ONLOGON', '/TN', taskName,
    '/TR', `"${target}"`, '/RL', 'LIMITED', '/F',
  ]);
}

export function installLauncherFromCommit(options = {}) {
  const repo = path.resolve(options.repo || ROOT);
  const home = path.resolve(options.home || DEFAULT_HOME);
  const taskName = options.task || DEFAULT_TASK;
  const releaseVerified = Boolean(options.releaseVerified);
  const commit = String(options.commit || run(GIT, ['rev-parse', 'HEAD'], { cwd: repo }).stdout || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`invalid commit: ${commit}`);
  const pkgBytes = gitShow(repo, commit, 'package.json');
  const packageHash = sha256(pkgBytes);
  const expectedPackageHash = String(options.expectedPackageJsonSha256 || '').toLowerCase();
  if (expectedPackageHash && packageHash !== expectedPackageHash) {
    throw new Error(`package.json at ${commit} does not match the signed release manifest: ${packageHash} != ${expectedPackageHash}`);
  }
  const pkg = JSON.parse(pkgBytes.toString('utf8').replace(/^\uFEFF/, ''));
  if (pkg.name !== UPDATE_PACKAGE_NAME) throw new Error(`package.json name is ${pkg.name}`);
  const declared = String(pkg.omni?.launcher?.sha256 || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(declared)) throw new Error('package.json has no valid omni.launcher.sha256');
  if (pkg.omni?.launcher?.path !== UPDATE_LAUNCHER_PATH) throw new Error(`package.json launcher path is ${pkg.omni?.launcher?.path}`);
  const bytes = gitShow(repo, commit, UPDATE_LAUNCHER_PATH);
  const actual = sha256(bytes);
  if (actual !== declared) throw new Error(`launcher hash mismatch: package ${declared}, commit ${actual}`);
  const expectedLauncherHash = String(options.expectedLauncherSha256 || '').toLowerCase();
  if (expectedLauncherHash && actual !== expectedLauncherHash) {
    throw new Error(`launcher at ${commit} does not match the signed release manifest: ${actual} != ${expectedLauncherHash}`);
  }
  const target = path.resolve(options.target || launcherTargetPath(home, actual));
  const configFile = path.join(home, 'omni-serve-7788.json');
  const node = assertStableNodePath(options.node || process.execPath);
  const config = {
    repo,
    node,
    port: Number(options.port || 7788),
    mainLog: path.join(home, 'omni-serve-7788.log'),
    errorLog: path.join(home, 'omni-serve-7788.err.log'),
    stdoutLog: path.join(home, 'omni-serve-7788.stdout.log'),
    stderrLog: path.join(home, 'omni-serve-7788.stderr.log'),
    launcherErrorLog: path.join(home, 'omni-serve-7788.launcher.err.log'),
  };
  const apply = Boolean(options.apply);
  const restart = Boolean(options.restart);
  const requestedNoTask = Boolean(options.noTask);
  const taskState = requestedNoTask
    ? { state: 'skipped', command: null, error: null }
    : (options.taskQuery || taskQuery)(taskName);
  const taskMissing = taskState.state === 'missing';
  const taskUnknown = taskState.state === 'unknown';
  const createTaskIfMissing = Boolean(options.createTask);
  const noTask = requestedNoTask || (taskMissing && !createTaskIfMissing);
  if (taskUnknown && apply && !requestedNoTask) {
    throw new Error(
      `cannot determine whether scheduled task ${taskName} exists: ${taskState.error}; `
      + 'refusing to create or change it. Fix schtasks access, or rerun with --no-task.',
    );
  }
  const installed = existsSync(target) && sha256(readFileSync(target)) === actual;
  if (!apply) {
    return {
      ok: true,
      dryRun: true,
      commit,
      sha256: actual,
      packageJsonSha256: packageHash,
      manifestHashMatched: Boolean(expectedPackageHash && expectedLauncherHash),
      target,
      configFile,
      node,
      installed,
      task: taskName,
      noTask,
      taskMissing,
      taskUnknown,
      taskState: taskState.state,
      taskError: taskState.error,
      taskWillBeCreated: taskMissing && createTaskIfMissing && !noTask,
      launcherIntegrity: releaseVerified ? 'release-manifest-v2' : 'sha256-in-commit',
      releaseSignatureVerified: releaseVerified,
    };
  }
  if (process.platform !== 'win32') throw new Error('launcher installation is Windows-only');
  writeConfig(home, config);
  if (!installed) {
    const temporary = `${target}.${process.pid}.tmp`;
    writeFileSync(temporary, bytes, { mode: 0o755 });
    renameSync(temporary, target);
  }
  if (!noTask) {
    if (taskMissing && createTaskIfMissing) {
      const created = createTask(taskName, target);
      if (!created.ok) return {
        ok: false, commit, sha256: actual, target, configFile, installed: true, noTask,
        error: created.stderr || created.stdout || 'schtasks /Create failed',
      };
    } else {
      const changed = changeTaskCommand(taskName, target, home);
      if (!changed.ok) return {
        ok: false, commit, sha256: actual, target, configFile, installed: true, noTask,
        error: changed.stderr || changed.stdout || 'schtasks /Change failed',
      };
    }
    if (restart) {
      stopTask(taskName);
      const started = startTask(taskName);
      if (!started.ok) return {
        ok: false, commit, sha256: actual, target, configFile, installed: true, noTask,
        error: started.stderr || started.stdout || 'schtasks /Run failed',
      };
    }
  }
  const cleanup = cleanupOldLaunchers(home, target);
  return {
    ok: true,
    dryRun: false,
    commit,
    sha256: actual,
    packageJsonSha256: packageHash,
    manifestHashMatched: Boolean(expectedPackageHash && expectedLauncherHash),
    target,
    configFile,
    node,
    cleanup,
    installed: true,
    task: taskName,
    noTask,
    taskMissing,
    taskUnknown,
    taskState: taskState.state,
    taskError: taskState.error,
    taskWillBeCreated: taskMissing && createTaskIfMissing && !noTask,
    restart,
    launcherIntegrity: releaseVerified ? 'release-manifest-v2' : 'sha256-in-commit',
    releaseSignatureVerified: releaseVerified,
  };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: node scripts/install-launcher.mjs [--repo <dir>] [--commit <sha>] [--home <dir>] [--task <name>] [--target <exe>] [--node <node.exe>] [--port <port>] [--apply] [--restart] [--no-task] [--create-task]');
    console.log('Without --apply it only prints the planned content-addressed target.');
    console.log('--create-task creates the scheduled task when it does not exist; without it a missing task is reported as noTask.');
    return;
  }
  const value = name => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const result = installLauncherFromCommit({
    repo: value('--repo'),
    commit: value('--commit'),
    home: value('--home'),
    task: value('--task'),
    target: value('--target'),
    node: value('--node'),
    port: value('--port'),
    apply: argv.includes('--apply'),
    restart: argv.includes('--restart'),
    noTask: argv.includes('--no-task'),
    createTask: argv.includes('--create-task'),
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 2;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('install-launcher.mjs')) {
  try {
    main();
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: String(error?.message ?? error) }, null, 2));
    process.exitCode = 2;
  }
}
