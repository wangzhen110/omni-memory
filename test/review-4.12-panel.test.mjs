// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.12-panel-'));
const root = path.join(home, 'project');
mkdirSync(path.join(root, 'src'), { recursive: true });
writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@fixture/panel' }));
writeFileSync(path.join(root, '.omni-project'), JSON.stringify({ key: 'proj:panel#dddddd', name: 'panel' }));
const authPath = path.join(root, 'src', 'auth.js');
writeFileSync(authPath, "export function verifyToken(token) {\n  return String(token).startsWith('ok');\n}\n");

process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

const { startHttpServer } = await import('../hosts/http/server.mjs');

const server = await startHttpServer({ workdir: root, port: 0, version: 'test', log: () => {} });
const base = server.url;

after(async () => {
  try { await server.close(); } catch { /* best effort */ }
  try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows may hold the temp DB briefly */ }
});

const toolContext = {
  project: server.project,
  scope: { id: server.sessionId },
  session: { id: server.sessionId, cwd: root },
};
const callHost = async (name, args = {}) => {
  const tool = server.host.tools.get(name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool.execute(args, toolContext);
};

const postTool = (name, args, { csrf = true, origin = true } = {}) => fetch(`${base}/omni-memory/tool`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    ...(csrf ? { 'x-omni-csrf': '1' } : {}),
    ...(origin ? { origin: base } : {}),
  },
  body: JSON.stringify({ name, arguments: args }),
});

const getJson = async (pathname) => {
  const response = await fetch(`${base}${pathname}`);
  assert.equal(response.status, 200, `${pathname} should return 200`);
  return response.json();
};

test('panel edit flow: memory_amend over the CSRF-protected tool bridge creates a new revision', async () => {
  const written = await (await postTool('memory_write', {
    kind: 'note',
    text: 'PanelAmendKeyword 旧结论：登录入口先检查 verifyToken 前缀。',
  })).json();
  assert.equal(written.ok, true);
  const noteId = Number(written.value.id);

  // Missing CSRF header must be rejected before any write happens.
  const blocked = await postTool('memory_amend', { id: noteId, text: 'PanelAmendKeyword 不应写入的内容。' }, { csrf: false });
  assert.equal(blocked.status, 403);
  const stillOld = await getJson('/omni-memory/list?scope=project');
  assert.ok(stillOld.notes.some(row => row.id === noteId && !row.superseded_by));

  const amended = await (await postTool('memory_amend', {
    id: noteId,
    text: 'PanelAmendKeyword 新结论：登录入口改为 verifySession，并先校验会话签名。',
    reason: '面板修订测试',
  })).json();
  assert.equal(amended.ok, true);
  const newId = Number(amended.value.id);
  assert.equal(Number(amended.value.superseded), noteId);
  assert.equal(Number(amended.value.revision), 2);

  // Ordinary list only shows the new active row; audit shows the old row superseded.
  const live = await getJson('/omni-memory/list?scope=project');
  assert.equal(live.notes.some(row => row.id === noteId), false);
  const fresh = live.notes.find(row => row.id === newId);
  assert.ok(fresh);
  assert.equal(Number(fresh.revision), 2);
  assert.equal(fresh.contested, 0, 'a fresh revision starts with contested=0');
  const audit = await getJson('/omni-memory/list?scope=project&audit=1');
  const oldRow = audit.notes.find(row => row.id === noteId);
  assert.ok(oldRow, 'superseded row is visible in audit view');
  assert.equal(Number(oldRow.superseded_by), newId);

  // Search sees the new revision text, not the old row.
  const searched = await getJson('/omni-memory/search?q=PanelAmendKeyword&scope=project');
  const ids = (searched.hits ?? []).map(hit => Number(hit.id));
  assert.ok(ids.includes(newId));
  assert.equal(ids.includes(noteId), false);
  assert.ok((searched.hits ?? []).find(hit => Number(hit.id) === newId).text.includes('verifySession'));

  // The panel ships the revision dialog and CSRF header.
  const html = await (await fetch(`${base}/panel.html`)).text();
  assert.match(html, /id="review"/);
  assert.match(html, /id="amend-modal"/);
  const js = await (await fetch(`${base}/app.js`)).text();
  assert.match(js, /x-omni-csrf/);
  assert.match(js, /memory_amend/);
  assert.match(js, /源码已变（/);
  const css = await (await fetch(`${base}/style.css`)).text();
  assert.match(css, /\.badge\.stale/);
});

test('review filter returns contested or stale-bound notes, with stale marks appearing and disappearing', async () => {
  const sync = await callHost('project_sync', { root, ctags: false });
  assert.equal(sync.ok, true);

  // Plain note bound to src/auth.js and verifyToken.
  const bound = await callHost('memory_write', {
    kind: 'note',
    scope: server.project,
    text: 'ReviewFilterKeyword 登录排查：src/auth.js 的 verifyToken 是入口。',
  });
  const plain = await callHost('memory_write', {
    kind: 'note',
    scope: server.project,
    text: 'ReviewFilterKeyword 普通笔记，没有绑定代码也没有争议。',
  });
  const contested = await callHost('memory_write', {
    kind: 'note',
    scope: server.project,
    text: 'ReviewFilterKeyword 争议笔记：旧结论说 verifyToken 永远返回真。',
  });
  const flagging = await callHost('memory_write', {
    kind: 'note',
    scope: server.project,
    text: 'ReviewFilterKeyword 新结论：verifyToken 只在 token 以 ok 开头时返回真。',
    contradicts: [contested.id],
  });
  assert.ok(flagging.contestedWith.includes(contested.id));

  // Before the source file changes, before-review returns only contested notes.
  const before = await getJson('/omni-memory/list?scope=project&review=1');
  const beforeIds = before.notes.map(row => row.id);
  assert.ok(beforeIds.includes(contested.id));
  assert.equal(beforeIds.includes(bound.id), false, 'fresh bound note is not stale yet');
  assert.equal(beforeIds.includes(plain.id), false, 'plain note is not in review');
  assert.equal(before.page.totalNotes, before.notes.length);
  for (const row of before.notes) {
    assert.equal(Number(row.contested) === 1 || (row.staleRefs?.length ?? 0) > 0, true);
  }

  // Change the referenced file and resync: the bound note becomes stale and enters review.
  writeFileSync(authPath, 'export function verifyToken(token) { return false; }\n');
  await callHost('project_sync', { root, ctags: false });
  const staleReview = await getJson('/omni-memory/list?scope=project&review=1');
  const staleRow = staleReview.notes.find(row => row.id === bound.id);
  assert.ok(staleRow, 'stale bound note must appear under review=1');
  assert.ok(staleRow.staleRefs.length >= 1);
  assert.equal(staleReview.notes.some(row => row.id === plain.id), false);

  // Normal list marks stale refs too, and stays unchanged in shape (notes/facts still present).
  const normal = await getJson('/omni-memory/list?scope=project');
  assert.ok(normal.notes.some(row => row.id === bound.id && row.staleRefs?.length >= 1));
  assert.ok(Array.isArray(normal.facts));
  const search = await getJson('/omni-memory/search?q=ReviewFilterKeyword&scope=project');
  const staleHit = (search.hits ?? []).find(hit => Number(hit.id) === bound.id && hit.kind === 'note');
  assert.ok(staleHit?.staleRefs?.length >= 1, 'search hit carries staleRefs');

  // Revert the file and resync: stale mark disappears and the note leaves review.
  writeFileSync(authPath, "export function verifyToken(token) {\n  return String(token).startsWith('ok');\n}\n");
  await callHost('project_sync', { root, ctags: false });
  const cleared = await getJson('/omni-memory/list?scope=project&review=1');
  assert.equal(cleared.notes.some(row => row.id === bound.id), false);
  const plainNow = await getJson('/omni-memory/list?scope=project');
  const boundNow = plainNow.notes.find(row => row.id === bound.id);
  assert.equal(boundNow.staleRefs, undefined);
});

test('panel marks skill notes in search results and list', async () => {
  const skill = await callHost('memory_write', {
    kind: 'note',
    scope: server.project,
    subtype: 'skill',
    text: 'PanelSkillKeyword 面板展示技能卡。',
    struct: { trigger: '需要展示技能标记时', steps: ['搜索关键词'], boundaries: ['仅面板展示'] },
  });
  assert.equal(skill.subtype, 'skill');
  const list = await getJson('/omni-memory/list?scope=project');
  assert.equal(list.notes.find(row => row.id === skill.id).subtype, 'skill');
  const search = await getJson('/omni-memory/search?q=PanelSkillKeyword&scope=project');
  const hit = (search.hits ?? []).find(item => Number(item.id) === skill.id);
  assert.equal(hit?.subtype, 'skill');
  const js = await (await fetch(`${base}/app.js`)).text();
  assert.match(js, /技能/);
});