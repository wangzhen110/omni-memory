// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * The only supported release action: gate -> sign -> upload.
 *
 * `check:release` compares the archived TAP hash, so it cannot run in ordinary
 * CI (a fresh `npm test` rewrites the TAP bytes). It must run on the release
 * workstation immediately before the signed manifest exists. Keeping the three
 * steps in one script means a manual `sign-release` or asset upload can no
 * longer skip the gate.
 *
 * Usage:
 *   set GITHUB_TOKEN=...            (PowerShell: $env:GITHUB_TOKEN="...")
 *   node scripts/publish-release.mjs --version 4.9.20 --commit <sha> --tag v4.9.20 \
 *     --notes-file docs/RELEASE-NOTES-4.9.20.md
 *
 * `--skip-upload` still runs the gate and signs; it only omits the GitHub call.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = path.resolve(SCRIPT_DIR, '..');

function argValue(argv, index, name) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
  return value;
}

function parseArgs(argv) {
  const options = {
    dir: DEFAULT_REPO,
    version: null,
    commit: null,
    tag: null,
    notesFile: null,
    repo: 'wangzhen110/omni-memory',
    token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '',
    skipUpload: false,
    draft: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dir') { options.dir = argValue(argv, index, arg); index += 1; }
    else if (arg === '--version') { options.version = argValue(argv, index, arg); index += 1; }
    else if (arg === '--commit') { options.commit = argValue(argv, index, arg); index += 1; }
    else if (arg === '--tag') { options.tag = argValue(argv, index, arg); index += 1; }
    else if (arg === '--notes-file') { options.notesFile = argValue(argv, index, arg); index += 1; }
    else if (arg === '--repo') { options.repo = argValue(argv, index, arg); index += 1; }
    else if (arg === '--token') { options.token = argValue(argv, index, arg); index += 1; }
    else if (arg === '--skip-upload') { options.skipUpload = true; }
    else if (arg === '--draft') { options.draft = true; }
    else if (arg === '--help' || arg === '-h') { options.help = true; }
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function runNode(repo, args, options = {}) {
  return execFileSync(process.execPath, args, {
    cwd: repo,
    encoding: 'utf8',
    timeout: options.timeout ?? 180_000,
    windowsHide: true,
    stdio: options.inherit ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
  });
}

async function github(repo, token, method, urlPath, body) {
  const response = await fetch(`https://api.github.com/repos/${repo}${urlPath}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'omni-memory-release',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = { raw: text }; }
  if (!response.ok) {
    const message = payload?.message || payload?.raw || `${response.status} ${response.statusText}`;
    const error = new Error(`GitHub ${method} ${urlPath} failed: ${message}`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function uploadAsset(repo, token, releaseId, file) {
  const name = path.basename(file);
  const assets = await github(repo, token, 'GET', `/releases/${releaseId}/assets?per_page=100`);
  for (const asset of assets ?? []) {
    if (asset.name === name) {
      await github(repo, token, 'DELETE', `/releases/${releaseId}/assets/${asset.id}`);
    }
  }
  const bytes = readFileSync(file);
  const response = await fetch(
    `https://uploads.github.com/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/octet-stream',
        'user-agent': 'omni-memory-release',
      },
      body: bytes,
    },
  );
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = { raw: text }; }
  if (!response.ok) throw new Error(`asset upload failed: ${payload?.message || payload?.raw || response.status}`);
  return { id: payload.id, name: payload.name, size: payload.size };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node scripts/publish-release.mjs --version <v> --commit <sha> [--tag v<v>] [--notes-file f] [--skip-upload]');
    return;
  }
  const repo = path.resolve(options.dir);
  const version = String(options.version ?? '').trim().replace(/^[vV]/, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('--version is required');
  const tag = String(options.tag || `v${version}`).trim();
  if (tag !== `v${version}`) throw new Error(`tag ${tag} does not match version ${version}`);

  // The gate is not advisory. Running it here, after the TAP evidence commit and
  // before signing, is the only place the archived hash is meaningful.
  console.log(`[publish] release gate: node scripts/check-docs.mjs --release`);
  runNode(repo, ['scripts/check-docs.mjs', '--release'], { inherit: true, timeout: 300_000 });

  const signArgs = ['scripts/sign-release.mjs', '--version', version, '--tag', tag];
  if (options.commit) signArgs.push('--commit', options.commit);
  const signedText = runNode(repo, signArgs, { timeout: 120_000 });
  const signed = JSON.parse(signedText);
  if (signed.ok !== true) throw new Error(`sign-release failed: ${signed.error ?? signedText}`);
  console.log(`[publish] signed ${signed.manifest}`);

  if (options.skipUpload) {
    console.log(JSON.stringify({ ok: true, gate: true, signed, uploaded: null }, null, 2));
    return;
  }
  if (!options.token) throw new Error('GITHUB_TOKEN or GH_TOKEN is required for upload (or pass --skip-upload)');
  if (!existsSync(signed.manifest)) throw new Error(`signed manifest not found: ${signed.manifest}`);

  const notes = options.notesFile
    ? readFileSync(path.resolve(repo, options.notesFile), 'utf8')
    : `Release ${version}`;
  let release;
  try {
    release = await github(repo, options.token, 'GET', `/releases/tags/${tag}`);
  } catch (error) {
    if (error.status !== 404) throw error;
    release = await github(repo, options.token, 'POST', '/releases', {
      tag_name: tag,
      name: `v${version}`,
      body: notes,
      draft: options.draft,
      prerelease: false,
    });
  }
  const asset = await uploadAsset(repo, options.token, release.id, signed.manifest);
  console.log(JSON.stringify({
    ok: true,
    gate: true,
    signed,
    release: { id: release.id, tag: release.tag_name, url: release.html_url },
    uploaded: asset,
  }, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
  process.exitCode = 1;
}
