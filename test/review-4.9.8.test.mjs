// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Review 4.9.8 regressions:
 * OM-12 export must preserve legacy NUL bytes on every supported Node version;
 * OM-13 fact fields must use the same public prefix rule as their text;
 * OM-14 a broken identity file must not become a path-derived project;
 * OM-15 a cross-project context must validate files against the requested root.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.9.8-'));
process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

const { bootHost } = await import('../hosts/shared/boot.mjs');
const { openStore } = await import('../index.js');

after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const call = async (booted, name, args = {}) => {
  const tool = booted.host.tools.get(name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool.execute(args, booted.toolContext);
};

const makeProject = (name, key, payload = null) => {
  const dir = path.join(home, name);
  mkdirSync(dir, { recursive: true });
  if (key || payload !== null) {
    writeFileSync(path.join(dir, '.omni-project'), payload ?? JSON.stringify({ key, name }));
  }
  return dir;
};

const hexOf = value => Buffer.from(String(value ?? ''), 'utf8').toString('hex');

test('OM-12: export preserves original NUL bytes for note, fact and chunk text', async () => {
  const key = 'proj:om12#aaaaaa';
  const dir = makeProject('om12', key);
  const booted = await bootHost({ workdir: dir, sessionId: 'om12', projectSource: '.omni-project' });
  try {
    const note = await call(booted, 'memory_write', {
      kind: 'note', scope: key, text: 'Fixture backup prefix', source: 'fixture/om12-note',
    });
    const fact = await call(booted, 'memory_write', {
      kind: 'fact', scope: key, subject: 'FixtureAlpha', relation: 'has', object: 'Beta',
      source: 'fixture/om12-fact',
    });
    const chunk = await call(booted, 'memory_write', {
      kind: 'episode', scope: key, text: 'Fixture chunk prefix', source: 'fixture/om12-chunk',
    });
    const db = openStore().db;
    const noteText = 'Fixture backup prefix\u0000Fixture suffix';
    const factObject = 'Fixture Beta\u0000Fixture suffix';
    const chunkText = 'Fixture chunk prefix\u0000Fixture suffix';
    db.prepare('UPDATE notes SET text = ? WHERE id = ?').run(noteText, note.id);
    db.prepare('UPDATE facts SET object = ? WHERE id = ?').run(factObject, fact.id);
    db.prepare('UPDATE chunks SET text = ? WHERE id = ?').run(chunkText, chunk.id);
    db.prepare("INSERT INTO notes(ts, scope, text, importance, source) VALUES (?, ?, '', 0.5, NULL)")
      .run(Date.now(), key);

    const exported = await call(booted, 'memory_export', { path: 'om12-export.json' });
    const snapshot = JSON.parse(readFileSync(exported.path, 'utf8'));
    const exportedNote = snapshot.notes.find(row => Number(row.id) === Number(note.id));
    const exportedFact = snapshot.facts.find(row => Number(row.id) === Number(fact.id));
    const exportedChunk = snapshot.chunks.find(row => Number(row.id) === Number(chunk.id));
    const exportedEmpty = snapshot.notes.find(row => row.text === '');
    assert.ok(exportedNote && exportedFact && exportedChunk);
    assert.ok(exportedEmpty, 'an empty TEXT value must stay an empty string');
    assert.equal(exportedEmpty.source, null, 'a SQL NULL text value must stay null');
    assert.equal(hexOf(exportedNote.text), hexOf(noteText), 'note text bytes must survive export');
    assert.equal(hexOf(exportedFact.object), hexOf(factObject), 'fact object bytes must survive export');
    assert.equal(hexOf(exportedChunk.text), hexOf(chunkText), 'chunk text bytes must survive export');
    assert.match(hexOf(exportedNote.text), /00/);
    assert.match(hexOf(exportedFact.object), /00/);
    assert.match(hexOf(exportedChunk.text), /00/);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-13: fact fields use the public NUL prefix rule on get, enumerate, ranked and timeline', async () => {
  const key = 'proj:om13#bbbbbb';
  const dir = makeProject('om13', key);
  const booted = await bootHost({ workdir: dir, sessionId: 'om13', projectSource: '.omni-project' });
  try {
    const fact = await call(booted, 'memory_write', {
      kind: 'fact', scope: key, subject: 'FixtureAlpha', relation: 'has', object: 'Fixture Beta',
      source: 'fixture/om13',
    });
    const suffix = 'Fixture suffix';
    const db = openStore().db;
    db.prepare('UPDATE facts SET object = ?, subject = ?, relation = ?, text = ?, source = ? WHERE id = ?')
      .run(`Fixture Beta\u0000${suffix}`, `fixturealpha\u0000${suffix}`, `has\u0000${suffix}`,
        `Fixture Beta\u0000${suffix}`, `fixture/om13\u0000${suffix}`, fact.id);

    const loaded = await call(booted, 'memory_get', {
      items: [{ kind: 'fact', id: fact.id }], scope: key,
    });
    const got = (loaded.items ?? []).find(item => item.id === fact.id);
    assert.ok(got);
    assert.equal(got.subject, 'fixturealpha');
    assert.equal(got.relation, 'has');
    assert.equal(got.object, 'Fixture Beta');
    assert.equal(got.source, 'fixture/om13');

    const ranked = await call(booted, 'memory_search', {
      query: 'Fixture Beta', scope: key, semantic: false, limit: 10,
    });
    const rankedFact = (ranked.hits ?? []).find(hit => hit.kind === 'fact' && hit.id === fact.id);
    assert.ok(rankedFact);
    assert.equal(rankedFact.object, 'Fixture Beta');
    assert.equal(rankedFact.source, 'fixture/om13');

    const enumerated = await call(booted, 'memory_search', {
      mode: 'enumerate', kind: 'fact', scope: key,
      timeRange: { from: '2020-01-01', to: '2030-01-01' }, limit: 20,
    });
    const enumFact = (enumerated.groups ?? []).flatMap(group => group.hits ?? [])
      .find(hit => hit.kind === 'fact' && hit.id === fact.id);
    assert.ok(enumFact);
    assert.equal(enumFact.subject, 'fixturealpha');
    assert.equal(enumFact.relation, 'has');
    assert.equal(enumFact.object, 'Fixture Beta');
    assert.equal(enumFact.source, 'fixture/om13');

    const timeline = await call(booted, 'memory_timeline', { entity: 'FixtureAlpha', scope: key });
    const timelineFact = (timeline.entries ?? [])
      .find(entry => entry.kind === 'fact' && entry.subject === 'fixturealpha' && entry.relation === 'has');
    assert.ok(timelineFact);
    assert.equal(timelineFact.subject, 'fixturealpha');
    assert.equal(timelineFact.relation, 'has');
    assert.equal(timelineFact.object, 'Fixture Beta');
    assert.equal(timelineFact.source, 'fixture/om13');

    const raw = db.prepare('SELECT hex(subject) AS s, hex(relation) AS r, hex(object) AS o, hex(source) AS src FROM facts WHERE id = ?').get(fact.id);
    assert.equal(raw.s.toLowerCase(), hexOf(`fixturealpha\u0000${suffix}`));
    assert.equal(raw.r.toLowerCase(), hexOf(`has\u0000${suffix}`));
    assert.equal(raw.o.toLowerCase(), hexOf(`Fixture Beta\u0000${suffix}`));
    assert.equal(raw.src.toLowerCase(), hexOf(`fixture/om13\u0000${suffix}`));
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-14: broken identity files fall back to global or the valid parent identity', async () => {
  const validKey = 'proj:om14-parent#cccccc';
  const parent = makeProject('om14-parent', validKey);
  const child = path.join(parent, 'child');
  mkdirSync(child, { recursive: true });
  writeFileSync(path.join(child, '.omni-project'), '{broken json');
  const missingKey = makeProject('om14-no-key', null, JSON.stringify({ name: 'no key' }));
  const badKey = makeProject('om14-bad-key', null, JSON.stringify({ key: 'not-a-project-key' }));
  const valid = makeProject('om14-valid', 'proj:om14-valid#dddddd');
  const booted = await bootHost({ workdir: valid, sessionId: 'om14', projectSource: '.omni-project' });
  try {
    const broken = await call(booted, 'memory_context', { cwd: child, query: '任何任务', semantic: false });
    assert.equal(broken.scope, validKey, 'an invalid child must use the valid parent identity');
    assert.match(broken.scopeSource, /\.omni-project/);

    const noKey = await call(booted, 'memory_context', { cwd: missingKey, query: '任何任务', semantic: false });
    assert.equal(noKey.scope, 'global');
    assert.match(noKey.scopeSource, /cwd 未识别项目，回退 global/);

    const invalidKey = await call(booted, 'memory_context', { cwd: badKey, query: '任何任务', semantic: false });
    assert.equal(invalidKey.scope, 'global');
    assert.match(invalidKey.scopeSource, /cwd 未识别项目，回退 global/);

    const validContext = await call(booted, 'memory_context', { cwd: valid, query: '任何任务', semantic: false });
    assert.equal(validContext.scope, 'proj:om14-valid#dddddd');
    assert.match(validContext.scopeSource, /\.omni-project/);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-15: context validates the requested project root, not the startup root', async () => {
  const keyA = 'proj:om15-a#eeeeee';
  const keyB = 'proj:om15-b#ffffff';
  const dirA = makeProject('om15-a', keyA);
  const dirB = makeProject('om15-b', keyB);
  mkdirSync(path.join(dirB, 'src'), { recursive: true });
  mkdirSync(path.join(dirA, 'src'), { recursive: true });
  const fileB = path.join(dirB, 'src', 'fixture.mjs');
  writeFileSync(fileB, 'export const uniqueBSymbol = 1;\n');
  writeFileSync(path.join(dirA, 'src', 'fixture.mjs'), 'export const uniqueASymbol = 1;\n');
  const booted = await bootHost({ workdir: dirA, sessionId: 'om15', projectSource: '.omni-project' });
  try {
    await call(booted, 'project_sync', { root: dirB, ctags: false });
    const first = await call(booted, 'memory_context', {
      cwd: dirB, query: 'uniqueBSymbol', semantic: false,
    });
    assert.equal(first.scope, keyB);
    assert.ok(first.project, 'context must include the project packet');
    assert.equal(first.project.stale, 0, 'the unchanged B file must not be stale');
    assert.match(first.text, /uniqueBSymbol/);

    const direct = await call(booted, 'project_context', {
      ref: 'uniqueBSymbol', scope: keyB, root: dirB,
    });
    assert.equal(direct.stale, 0);
    const indexedRootOnly = await call(booted, 'project_context', {
      ref: 'uniqueBSymbol', scope: keyB,
    });
    assert.equal(indexedRootOnly.stale, 0, 'an explicit scope must use its indexed root');

    writeFileSync(fileB, 'export const uniqueBSymbol = 2;\nexport const changed = true;\n');
    const second = await call(booted, 'memory_context', {
      cwd: dirB, query: 'uniqueBSymbol', semantic: false,
    });
    assert.equal(second.scope, keyB);
    assert.ok(second.project);
    assert.equal(second.project.stale, 1, 'the changed B file must be stale');
  } finally {
    booted.host.dispose?.();
  }
});
