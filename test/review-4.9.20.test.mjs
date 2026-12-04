// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const TIME_RANGE = pathToFileURL(path.join(ROOT, 'lib', 'time-range.mjs')).href;
const HELPERS = pathToFileURL(path.join(ROOT, 'test', 'helpers.mjs')).href;

function runNode(source, timezone) {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
    env: { ...process.env, TZ: timezone },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(String(result.stdout).trim().split('\n').at(-1));
}

test('1900/2199 date edges survive UTC+8 and UTC-5 local calendars', () => {
  const source = `
    import { parseEventAt, normalizeTimeRange } from ${JSON.stringify(TIME_RANGE)};
    const start = parseEventAt('1900-01-01');
    const range = normalizeTimeRange({ to: '2199-12-31' });
    let outOfRangeRejected = false;
    try { parseEventAt('2200-01-01'); } catch { outOfRangeRejected = true; }
    const startDate = new Date(start);
    console.log(JSON.stringify({
      start,
      startLocal: [startDate.getFullYear(), startDate.getMonth() + 1, startDate.getDate()],
      toMs: range.toMs,
      outOfRangeRejected,
    }));
  `;
  for (const timezone of ['Asia/Shanghai', 'America/New_York']) {
    const result = runNode(source, timezone);
    assert.ok(Number.isFinite(result.start), `${timezone}: 1900-01-01 must parse`);
    assert.deepEqual(result.startLocal, [1900, 1, 1], `${timezone}: start keeps the local date`);
    assert.ok(Number.isFinite(result.toMs), `${timezone}: 2199-12-31 must have an inclusive end`);
    assert.equal(result.outOfRangeRejected, true, `${timezone}: 2200-01-01 must still be rejected`);
  }
});

test('memory_timeline and memory_search render and filter a local 01:00 note', () => {
  const source = `
    import { DatabaseSync } from 'node:sqlite';
    import path from 'node:path';
    import { boot } from ${JSON.stringify(HELPERS)};
    const app = await boot();
    try {
      const at = new Date(2026, 0, 1, 1, 0, 0).getTime();
      const written = await app.call('memory_write', {
        kind: 'note', text: '时区边界笔记 2026-01-01 凌晨一点', eventAt: '2026-01-01',
      });
      const db = new DatabaseSync(path.join(app.home, 'memory', 'omni.db'));
      try {
        db.prepare('UPDATE notes SET ts = ?, event_at = ? WHERE id = ?').run(at, at, written.value.id);
      } finally {
        db.close();
      }
      const timeline = await app.call('memory_timeline', { entity: '时区边界', scope: 'all' });
      const search = await app.call('memory_search', {
        query: '时区边界', scope: 'all', timeRange: { from: '2026-01-01', to: '2026-01-01' },
      });
      console.log(JSON.stringify({
        text: timeline.text,
        groups: search.value.groups?.length ?? 0,
        hits: (search.value.groups ?? []).reduce((sum, group) => sum + group.hits.length, 0),
        firstLabel: search.value.groups?.[0]?.label ?? null,
      }));
    } finally {
      app.cleanup();
    }
  `;
  const result = runNode(source, 'Asia/Shanghai');
  assert.match(result.text, /2026-01-01/, 'timeline must render the local calendar day');
  assert.doesNotMatch(result.text, /2025-12-31/);
  assert.ok(result.hits >= 1, 'the local 01:00 note must fall inside its local day window');
  assert.match(String(result.firstLabel ?? ''), /2026-01-01/, 'the enumerate group must use the local day');
});

test('publish-release gate failure never creates a manifest or calls GitHub, even without --skip-upload', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-release-gate-'));
  const evidence = path.join(dir, 'docs', 'evidence');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(path.join(evidence, '9.9.9.json'), JSON.stringify({ commitSha: 'a'.repeat(40) }));
  let fetches = 0;
  try {
    const { publishRelease } = await import('../scripts/publish-release.mjs');
    await assert.rejects(
      publishRelease({
        workdir: dir,
        version: '9.9.9',
        commit: 'a'.repeat(40),
        repo: 'owner/repo',
        token: 'test-token',
      }, {
        verifyCommit: () => {},
        runGate: () => { throw new Error('gate failed'); },
        signRelease: () => { throw new Error('sign must not run after a failed gate'); },
        fetchImpl: async () => { fetches += 1; throw new Error('network must not be touched'); },
        sleep: async () => {},
      }),
      /gate failed/,
    );
    assert.equal(fetches, 0, 'a failed gate must not reach any GitHub call');
    assert.equal(existsSync(path.join(dir, 'omni-update-manifest-v2.json')), false,
      'a failed gate must not produce a signed manifest');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('publish-release drafts first, uploads the asset, then publishes', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-release-order-'));
  const evidence = path.join(dir, 'docs', 'evidence');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(path.join(evidence, '9.9.9.json'), JSON.stringify({ commitSha: 'a'.repeat(40) }));
  const manifest = path.join(dir, 'omni-update-manifest-v2.json');
  writeFileSync(manifest, '{}');
  const calls = [];
  try {
    const { publishRelease } = await import('../scripts/publish-release.mjs');
    const result = await publishRelease({
      workdir: dir,
      version: '9.9.9',
      commit: 'a'.repeat(40),
      repo: 'owner/repo',
      token: 'test-token',
    }, {
      verifyCommit: () => {},
      runGate: () => {},
      signRelease: () => ({ ok: true, manifest }),
      fetchImpl: async (url, init = {}) => {
        calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
        if (url.endsWith('/releases/tags/v9.9.9')) return jsonResponse({ message: 'Not Found' }, 404);
        if (url.endsWith('/releases') && init.method === 'POST') {
          return jsonResponse({ id: 7, tag_name: 'v9.9.9', draft: true, html_url: 'https://example.test/r/7' });
        }
        if (url.includes('/releases/7/assets?per_page=')) return jsonResponse([]);
        if (url.includes('/releases/7/assets?name=')) {
          return jsonResponse({ id: 8, name: 'omni-update-manifest-v2.json', size: 2 });
        }
        if (url.endsWith('/releases/7') && init.method === 'PATCH') {
          return jsonResponse({ id: 7, tag_name: 'v9.9.9', draft: false, html_url: 'https://example.test/r/7' });
        }
        return jsonResponse({ message: `unexpected ${init.method} ${url}` }, 500);
      },
      sleep: async () => {},
    });
    assert.equal(result.ok, true);
    assert.equal(result.uploaded.id, 8);
    const create = calls.find(call => call.method === 'POST' && call.url.endsWith('/releases'));
    assert.equal(create.body.draft, true, 'the release must start as a draft');
    assert.equal(create.body.target_commitish, 'a'.repeat(40));
    const upload = calls.findIndex(call => call.url.includes('uploads.github.com'));
    const publish = calls.findIndex(call => call.method === 'PATCH' && call.url.endsWith('/releases/7'));
    assert.ok(upload > 0, 'the manifest must be uploaded');
    assert.ok(publish > upload, 'the release must be published only after the asset upload');
    assert.deepEqual(calls[publish].body, { draft: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('publish-release refuses a commit that differs from the evidence commit', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-release-commit-'));
  const evidence = path.join(dir, 'docs', 'evidence');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(path.join(evidence, '9.9.9.json'), JSON.stringify({ commitSha: 'a'.repeat(40) }));
  try {
    const { publishRelease } = await import('../scripts/publish-release.mjs');
    await assert.rejects(
      publishRelease({ workdir: dir, version: '9.9.9', commit: 'b'.repeat(40) }, {
        runGate: () => { throw new Error('gate must not run'); },
      }),
      /does not match evidence/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('publish-release retries a 404 release create and pins target_commitish', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-release-404-'));
  const evidence = path.join(dir, 'docs', 'evidence');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(path.join(evidence, '9.9.9.json'), JSON.stringify({ commitSha: 'a'.repeat(40) }));
  const manifest = path.join(dir, 'omni-update-manifest-v2.json');
  writeFileSync(manifest, '{}');
  let creates = 0;
  try {
    const { publishRelease } = await import('../scripts/publish-release.mjs');
    const result = await publishRelease({
      workdir: dir, version: '9.9.9', commit: 'a'.repeat(40), repo: 'owner/repo', token: 't',
    }, {
      verifyCommit: () => {},
      runGate: () => {},
      signRelease: () => ({ ok: true, manifest }),
      sleep: async () => {},
      fetchImpl: async (url, init = {}) => {
        if (url.endsWith('/releases/tags/v9.9.9')) return jsonResponse({ message: 'Not Found' }, 404);
        if (url.endsWith('/releases') && init.method === 'POST') {
          creates += 1;
          if (creates === 1) return jsonResponse({ message: 'Not Found' }, 404);
          const body = JSON.parse(init.body);
          assert.equal(body.target_commitish, 'a'.repeat(40));
          return jsonResponse({ id: 7, tag_name: 'v9.9.9', draft: true, html_url: 'https://example.test/r/7' });
        }
        if (url.includes('/releases/7/assets?per_page=')) return jsonResponse([]);
        if (url.includes('/releases/7/assets?name=')) return jsonResponse({ id: 8, name: 'omni-update-manifest-v2.json', size: 2 });
        if (url.endsWith('/releases/7') && init.method === 'PATCH') {
          return jsonResponse({ id: 7, tag_name: 'v9.9.9', draft: false, html_url: 'https://example.test/r/7' });
        }
        return jsonResponse({ message: `unexpected ${init.method} ${url}` }, 500);
      },
    });
    assert.equal(result.ok, true);
    assert.equal(creates, 2, 'a 404 during tag propagation must be retried once');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a failed asset upload never deletes the previous signed manifest', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'omni-release-asset-'));
  const evidence = path.join(dir, 'docs', 'evidence');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(path.join(evidence, '9.9.9.json'), JSON.stringify({ commitSha: 'a'.repeat(40) }));
  const manifest = path.join(dir, 'omni-update-manifest-v2.json');
  writeFileSync(manifest, '{}');
  let deletes = 0;
  try {
    const { publishRelease } = await import('../scripts/publish-release.mjs');
    await assert.rejects(
      publishRelease({
        workdir: dir, version: '9.9.9', commit: 'a'.repeat(40), repo: 'owner/repo', token: 't',
      }, {
        verifyCommit: () => {},
        runGate: () => {},
        signRelease: () => ({ ok: true, manifest }),
        fetchImpl: async (url, init = {}) => {
          if (url.endsWith('/releases/tags/v9.9.9')) {
            return jsonResponse({ id: 7, tag_name: 'v9.9.9', draft: true, html_url: 'https://example.test/r/7' });
          }
          if (url.includes('/releases/7/assets?per_page=')) {
            return jsonResponse([{ id: 9, name: 'omni-update-manifest-v2.json' }]);
          }
          if (url.includes('uploads.github.com') && init.method === 'POST') {
            return jsonResponse({ message: 'upload failed' }, 500);
          }
          if (url.includes('/releases/7/assets/') && init.method === 'DELETE') {
            deletes += 1;
            return new Response(null, { status: 204 });
          }
          return jsonResponse({ message: `unexpected ${init.method} ${url}` }, 500);
        },
      }),
      /asset upload failed/,
    );
    assert.equal(deletes, 0, 'the old asset must survive a failed replacement upload');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
