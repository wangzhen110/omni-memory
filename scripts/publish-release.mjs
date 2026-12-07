// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * The only supported release action: gate -> sign -> upload -> publish.
 *
 * `check:release` compares the archived TAP hash, so it cannot run in ordinary
 * CI (a fresh `npm test` rewrites the TAP bytes). It must run on the release
 * workstation immediately before the signed manifest exists. Keeping the gate,
 * signing and upload in one script means a manual `sign-release` or asset
 * upload cannot skip the gate.
 *
 * The release is created as a draft and only published after the signed
 * manifest asset is present, so the `release: published` workflow never races
 * the asset upload.
 *
 * Usage:
 *   set GITHUB_TOKEN=...            (PowerShell: $env:GITHUB_TOKEN="...")
 *   node scripts/publish-release.mjs --version 4.9.21 --commit <sha> --tag v4.9.21 \
 *     --notes-file docs/RELEASE-NOTES-4.9.21.md
 *
 * `--skip-upload` still runs the gate and signs; it only omits the GitHub call.
 * `--draft` uploads the asset but leaves the release as a draft.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GIT } from '../lib/git-bin.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = path.resolve(SCRIPT_DIR, '..');
const SOURCE_PATHS = [
  'package.json', 'package-lock.json', 'index.js', 'client.js', 'lib', 'test', 'scripts',
  'hosts', 'models', 'locale', 'cordis.patch.yml', 'icon.svg', 'Dockerfile', '.github', '.omni-project',
];
const API_ROOT = 'https://api.github.com';
const UPLOAD_ROOT = 'https://uploads.github.com';

function argValue(argv, index, name) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
  return value;
}

function parseArgs(argv) {
  const options = {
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
    if (arg === '--version') { options.version = argValue(argv, index, arg); index += 1; }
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

function git(repo, args) {
  return execFileSync(GIT, args, {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 30_000,
    windowsHide: true,
  }).trim();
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

function readEvidence(repo, version) {
  const file = `docs/evidence/${version}.json`;
  const full = path.join(repo, file);
  if (!existsSync(full)) throw new Error(`missing release evidence: ${file}`);
  return JSON.parse(readFileSync(full, 'utf8'));
}

function verifyCommit(repo, commit, head) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`invalid commit: ${commit}`);
  git(repo, ['cat-file', '-e', `${commit}^{commit}`]);
  try {
    git(repo, ['merge-base', '--is-ancestor', commit, head]);
  } catch {
    throw new Error(`commit ${commit} is not an ancestor of HEAD ${head}`);
  }
  const changed = git(repo, ['diff', '--name-only', `${commit}..${head}`, '--', ...SOURCE_PATHS]);
  if (changed) throw new Error(`source changed after the signed commit: ${changed.split('\n').slice(0, 8).join(', ')}`);
}

function ensureLocalTag(repo, tag, commit) {
  const existing = git(repo, ['tag', '--list', tag]).trim();
  if (existing) {
    const at = git(repo, ['rev-parse', `${tag}^{commit}`]).trim();
    if (at.toLowerCase() !== commit.toLowerCase()) {
      throw new Error(`local tag ${tag} points at ${at}, expected ${commit}`);
    }
    return { created: false, tag, commit };
  }
  git(repo, ['tag', tag, commit]);
  return { created: true, tag, commit };
}

function signRelease(repo, version, tag, commit) {
  const raw = runNode(repo, [
    'scripts/sign-release.mjs', '--version', version, '--tag', tag, '--commit', commit,
  ], { timeout: 120_000 });
  const signed = JSON.parse(raw);
  if (signed.ok !== true) throw new Error(`sign-release failed: ${signed.error ?? raw}`);
  return signed;
}

function checkFetchTimeout(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    throw new Error(`GitHub request timed out: ${error.message}`);
  }
  throw error;
}

async function github(fetchImpl, repo, token, method, urlPath, body, timeoutMs = 30_000) {
  let response;
  try {
    response = await fetchImpl(`${API_ROOT}/repos/${repo}${urlPath}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'omni-memory-release',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    checkFetchTimeout(error);
  }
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

async function uploadNamed(fetchImpl, repo, token, releaseId, name, bytes) {
  let response;
  try {
    response = await fetchImpl(
      `${UPLOAD_ROOT}/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'content-type': 'application/octet-stream',
          'user-agent': 'omni-memory-release',
        },
        body: bytes,
        signal: AbortSignal.timeout(300_000),
      },
    );
  } catch (error) {
    checkFetchTimeout(error);
  }
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = { raw: text }; }
  if (!response.ok) throw new Error(`asset upload failed: ${payload?.message || payload?.raw || response.status}`);
  return { id: payload.id, name: payload.name, size: payload.size };
}

/**
 * Upload the new bytes under a temporary asset name first. The old signed
 * manifest stays downloadable if the upload fails; only after a successful
 * upload is the old asset removed and the new one renamed into its public name.
 */
async function uploadAsset(fetchImpl, repo, token, releaseId, file) {
  const name = path.basename(file);
  const bytes = readFileSync(file);
  const assets = await github(fetchImpl, repo, token, 'GET', `/releases/${releaseId}/assets?per_page=100`);
  const old = (assets ?? []).find(asset => asset.name === name);
  if (!old) return uploadNamed(fetchImpl, repo, token, releaseId, name, bytes);

  const temporary = `${name}.tmp-${Date.now()}-${process.pid}`;
  const uploaded = await uploadNamed(fetchImpl, repo, token, releaseId, temporary, bytes);
  try {
    await github(fetchImpl, repo, token, 'DELETE', `/releases/${releaseId}/assets/${old.id}`);
  } catch (error) {
    await github(fetchImpl, repo, token, 'DELETE', `/releases/${releaseId}/assets/${uploaded.id}`).catch(() => {});
    throw error;
  }
  try {
    await github(fetchImpl, repo, token, 'PATCH', `/releases/${releaseId}/assets/${uploaded.id}`, { name });
  } catch (error) {
    throw new Error(`asset ${uploaded.id} uploaded as ${temporary} but rename failed: ${error.message}`);
  }
  return { id: uploaded.id, name, size: uploaded.size };
}

async function findRelease(fetchImpl, repo, token, tag) {
  try {
    return await github(fetchImpl, repo, token, 'GET', `/releases/tags/${encodeURIComponent(tag)}`);
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

async function createRelease(fetchImpl, repo, token, options, sleepImpl) {
  const body = {
    tag_name: options.tag,
    target_commitish: options.commit,
    name: `v${options.version}`,
    body: options.notes,
    draft: true,
    prerelease: false,
  };
  let last;
  for (const delayMs of [0, 2_000, 5_000]) {
    if (delayMs) await sleepImpl(delayMs);
    try {
      return await github(fetchImpl, repo, token, 'POST', '/releases', body);
    } catch (error) {
      last = error;
      if (error.status !== 404 && error.status !== 422) throw error;
      const existing = await findRelease(fetchImpl, repo, token, options.tag).catch(() => null);
      if (existing) return existing;
    }
  }
  throw last;
}

/**
 * Injectable for tests: gate failure must never reach the upload branch.
 * `fetchImpl` is a fetch-compatible function; `runGate`/`signRelease`/`verifyCommit`
 * are replaced by deterministic stubs in unit tests.
 */
export async function publishRelease(options = {}, deps = {}) {
  const repoDir = path.resolve(options.workdir ?? DEFAULT_REPO);
  const version = String(options.version ?? '').trim().replace(/^[vV]/, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('--version is required');
  const tag = String(options.tag || `v${version}`).trim();
  if (tag !== `v${version}`) throw new Error(`tag ${tag} does not match version ${version}`);

  const evidence = (deps.readEvidence ?? readEvidence)(repoDir, version);
  const evidenceCommit = String(evidence?.commitSha ?? '').toLowerCase();
  const commit = String(options.commit || evidenceCommit).toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`invalid commit: ${commit}`);
  if (evidenceCommit && commit !== evidenceCommit) {
    throw new Error(`--commit ${commit} does not match evidence ${evidenceCommit}`);
  }
  if (deps.verifyCommit) deps.verifyCommit(repoDir, commit);
  else verifyCommit(repoDir, commit, git(repoDir, ['rev-parse', 'HEAD']));
  const localTag = deps.ensureLocalTag
    ? deps.ensureLocalTag(repoDir, tag, commit)
    : (deps.verifyCommit ? null : ensureLocalTag(repoDir, tag, commit));

  // The gate is not advisory. Running it here, after the TAP evidence commit and
  // before signing, is the only place the archived hash is meaningful.
  console.log(`[publish] release gate: node scripts/check-docs.mjs --release`);
  if (deps.runGate) deps.runGate(repoDir);
  else runNode(repoDir, ['scripts/check-docs.mjs', '--release'], { inherit: true, timeout: 300_000 });

  const signed = deps.signRelease
    ? await deps.signRelease(repoDir, version, tag, commit)
    : signRelease(repoDir, version, tag, commit);
  if (signed.ok !== true) throw new Error(`sign-release failed: ${signed.error ?? JSON.stringify(signed)}`);
  console.log(`[publish] signed ${signed.manifest}`);

  if (options.skipUpload) {
    return { ok: true, gate: true, signed, localTag, uploaded: null, release: null };
  }
  if (!options.token) throw new Error('GITHUB_TOKEN or GH_TOKEN is required for upload (or pass --skip-upload)');
  if (!existsSync(signed.manifest)) throw new Error(`signed manifest not found: ${signed.manifest}`);

  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleepImpl = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const notes = options.notesFile
    ? readFileSync(path.resolve(repoDir, options.notesFile), 'utf8')
    : `Release ${version}`;
  const releaseOptions = { version, tag, commit, notes };
  let release = await findRelease(fetchImpl, options.repo, options.token, tag);
  if (!release) release = await createRelease(fetchImpl, options.repo, options.token, releaseOptions, sleepImpl);
  const asset = await uploadAsset(fetchImpl, options.repo, options.token, release.id, signed.manifest);
  if (!options.draft && release.draft !== false) {
    release = await github(fetchImpl, options.repo, options.token, 'PATCH', `/releases/${release.id}`, { draft: false });
  }
  return {
    ok: true,
    gate: true,
    signed,
    localTag,
    release: { id: release.id, tag: release.tag_name, url: release.html_url, draft: release.draft },
    uploaded: asset,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node scripts/publish-release.mjs --version <v> --commit <sha> [--tag v<v>] [--notes-file f] [--skip-upload] [--draft]');
    console.log('The commit must match docs/evidence/<v>.json commitSha; the release is drafted until its manifest is uploaded.');
    return;
  }
  const result = await publishRelease(options);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
    process.exitCode = 1;
  }
}
