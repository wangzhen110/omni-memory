// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Review 4.9.9 regressions:
 * OM-16 text-keyed snapshot tables must not collapse distinct legacy keys on Node 22;
 * OM-17 JSON null and structured ids must not become project identities;
 * OM-18 a broken identity file must not block a Git-root fallback;
 * OM-19 scope+cwd must validate the requested checkout when the keys match.
 */

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { backupPathOf, boot, copyBackup } from './helpers.mjs';

const home = mkdtempSync(path.join(tmpdir(), 'omni-review-4.9.9-'));
const extraHomes = [];
process.env.OMNI_HOME = home;
process.env.DSH_HOME = home;
process.env.OMNI_VERSION_CHECK_DISABLED = '1';
process.env.OMNI_DISABLE_SEMANTIC = '1';

const { bootHost } = await import('../hosts/shared/boot.mjs');
const { openStore } = await import('../index.js');

after(() => {
  for (const dir of [home, ...extraHomes]) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch { /* Windows may hold the temp DB briefly; never fail a product test for cleanup */ }
  }
});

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

test('OM-17: JSON null and non-scalar ids are not project identities', async () => {
  const validKey = 'proj:om17-parent#aaaaaa';
  const parent = makeProject('om17-parent', validKey);
  const child = path.join(parent, 'child');
  mkdirSync(child, { recursive: true });
  writeFileSync(path.join(child, '.omni-project'), '{broken json');

  const nullDir = makeProject('om17-null', null, 'null');
  const objectId = makeProject('om17-object-id', null, JSON.stringify({ id: { bad: true } }));
  const arrayId = makeProject('om17-array-id', null, JSON.stringify({ id: ['bad'] }));
  const legacy = makeProject('om17-legacy', null, 'FixtureLegacyProject');
  const broken = makeProject('om17-broken', null, '{broken json');

  const booted = await bootHost({ workdir: legacy, sessionId: 'om17', projectSource: '.omni-project' });
  try {
    for (const dir of [nullDir, objectId, arrayId, broken]) {
      const result = await call(booted, 'memory_context', { cwd: dir, query: 'fixture', semantic: false });
      assert.equal(result.scope, 'global', `${path.basename(dir)} must fall back to global`);
      assert.match(result.scopeSource, /cwd 未识别项目，回退 global/);
    }

    const inherited = await call(booted, 'memory_context', { cwd: child, query: 'fixture', semantic: false });
    assert.equal(inherited.scope, validKey, 'a valid parent identity must survive an invalid child');
    assert.match(inherited.scopeSource, /\.omni-project/);

    const legacyResult = await call(booted, 'memory_context', { cwd: legacy, query: 'fixture', semantic: false });
    assert.notEqual(legacyResult.scope, 'global', 'a legacy plain-text id remains supported');
    assert.match(legacyResult.scope, /^proj:.+#[a-f0-9]{6}$/);
    assert.match(legacyResult.scopeSource, /\.omni-project/);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-18: a broken identity file does not block a Git-root fallback', async () => {
  const gitRoot = mkdtempSync(path.join(home, 'om18-git-'));
  mkdirSync(path.join(gitRoot, '.git'), { recursive: true });
  writeFileSync(path.join(gitRoot, '.omni-project'), '{broken json');

  const ordinary = makeProject('om18-ordinary', null, '{broken json');
  const validKey = 'proj:om18-parent#bbbbbb';
  const parent = makeProject('om18-parent', validKey);
  const child = path.join(parent, 'child');
  mkdirSync(child, { recursive: true });
  writeFileSync(path.join(child, '.omni-project'), '{broken json');

  const booted = await bootHost({ workdir: parent, sessionId: 'om18', projectSource: '.omni-project' });
  try {
    const git = await call(booted, 'memory_context', { cwd: gitRoot, query: 'fixture', semantic: false });
    assert.notEqual(git.scope, 'global', 'a Git root must produce a project key even with a broken identity file');
    assert.match(git.scope, /^proj:.+#[a-f0-9]{6}$/);
    assert.match(git.scopeSource, /\.git 根/);

    const ordinaryResult = await call(booted, 'memory_context', { cwd: ordinary, query: 'fixture', semantic: false });
    assert.equal(ordinaryResult.scope, 'global');
    assert.match(ordinaryResult.scopeSource, /cwd 未识别项目，回退 global/);

    const inherited = await call(booted, 'memory_context', { cwd: child, query: 'fixture', semantic: false });
    assert.equal(inherited.scope, validKey);
    assert.match(inherited.scopeSource, /\.omni-project/);
  } finally {
    booted.host.dispose?.();
  }
});

test('OM-19: scope and a matching cwd validate the requested checkout', async () => {
  const key = 'proj:om19-same#cccccc';
  const dirA = makeProject('om19-a', key);
  const dirB = makeProject('om19-b', key);
  mkdirSync(path.join(dirA, 'src'), { recursive: true });
  mkdirSync(path.join(dirB, 'src'), { recursive: true });
  writeFileSync(path.join(dirA, 'src', 'fixture.mjs'), 'export const sharedSymbol = 1;\n');
  const fileB = path.join(dirB, 'src', 'fixture.mjs');
  writeFileSync(fileB, 'export const sharedSymbol = 1;\n');

  const booted = await bootHost({ workdir: dirB, sessionId: 'om19', projectSource: '.omni-project' });
  try {
    await call(booted, 'project_sync', { root: dirA, ctags: false });
    writeFileSync(fileB, 'export const sharedSymbol = 2;\nexport const changed = true;\n');

    const onlyCwd = await call(booted, 'memory_context', {
      cwd: dirB, query: 'sharedSymbol', semantic: false,
    });
    assert.equal(onlyCwd.scope, key);
    assert.equal(onlyCwd.project?.stale, 1, 'cwd-only must validate the B checkout');

    const both = await call(booted, 'memory_context', {
      scope: key, cwd: dirB, query: 'sharedSymbol', semantic: false,
    });
    assert.equal(both.scope, key);
    assert.equal(both.project?.stale, 1, 'scope+cwd must validate B, not the indexed A root');

    const scopeOnly = await call(booted, 'memory_context', {
      scope: key, query: 'sharedSymbol', semantic: false,
    });
    assert.equal(scopeOnly.scope, key);
    assert.equal(scopeOnly.project?.stale, 0, 'scope-only must keep using the indexed A root');

    const mismatch = await call(booted, 'memory_context', {
      scope: 'proj:om19-other#dddddd', cwd: dirB, query: 'sharedSymbol', semantic: false,
    });
    assert.equal(mismatch.scope, 'proj:om19-other#dddddd');
    assert.match(mismatch.scopeSource, /不一致/);
    assert.equal(mismatch.project, null, 'a mismatched cwd must not be used for the code packet');
  } finally {
    booted.host.dispose?.();
  }
});

// Keep this last: boot() re-imports index.js with a fresh OMNI_HOME.
test('OM-16: export preserves distinct text keys for persona, relations, aliases and entities', async () => {
  const sourceHome = mkdtempSync(path.join(tmpdir(), 'omni-om16-source-'));
  const targetHome = mkdtempSync(path.join(tmpdir(), 'omni-om16-target-'));
  extraHomes.push(sourceHome, targetHome);
  const source = await boot({ home: sourceHome });
  const sourceDb = source.mod.openStore().db;
  const one = 'Fixture\u0000one';
  const two = 'Fixture\u0000two';
  sourceDb.prepare('INSERT INTO persona(key, value, updated_at) VALUES (?, ?, ?)').run(one, 'Value One', null);
  sourceDb.prepare('INSERT INTO persona(key, value, updated_at) VALUES (?, ?, ?)').run(two, 'Value Two', 1);
  sourceDb.prepare('INSERT INTO relations(name, cardinality, aliases, updated_at) VALUES (?, ?, ?, ?)').run(`${one}rel`, 'single', null, null);
  sourceDb.prepare('INSERT INTO relations(name, cardinality, aliases, updated_at) VALUES (?, ?, ?, ?)').run(`${two}rel`, 'single', '', 2);
  sourceDb.prepare('INSERT INTO entity_aliases(alias, canonical, updated_at) VALUES (?, ?, ?)').run(`${one}alias`, 'CanonicalOne', null);
  sourceDb.prepare('INSERT INTO entity_aliases(alias, canonical, updated_at) VALUES (?, ?, ?)').run(`${two}alias`, 'CanonicalTwo', 3);
  sourceDb.prepare('INSERT INTO entities(name) VALUES (?)').run(`${one}entity`);
  sourceDb.prepare('INSERT INTO entities(name) VALUES (?)').run(`${two}entity`);
  sourceDb.prepare('INSERT INTO notes(ts, scope, text, importance, source) VALUES (?, ?, ?, ?, NULL)')
    .run(Date.now(), 'global', '', 0.5);
  sourceDb.prepare('INSERT INTO notes(ts, scope, text, importance, source) VALUES (?, ?, ?, ?, ?)')
    .run(Date.now(), 'global', `${one}note`, 0.5, null);

  const file = backupPathOf(source, 'om16.json');
  const sourcePersona = sourceDb.prepare('SELECT hex(key) AS k, value FROM persona ORDER BY key').all();
  const sourceRelations = sourceDb.prepare("SELECT hex(name) AS k, aliases FROM relations WHERE instr(name, char(0)) > 0 ORDER BY name").all();
  const sourceAliases = sourceDb.prepare('SELECT hex(alias) AS k, canonical FROM entity_aliases ORDER BY alias').all();
  const sourceEntities = sourceDb.prepare('SELECT hex(name) AS k FROM entities ORDER BY name').all();
  assert.deepEqual(sourcePersona.map(row => row.k.toLowerCase()).sort(), [hexOf(one), hexOf(two)].sort());
  assert.deepEqual(sourceRelations.map(row => row.k.toLowerCase()).sort(), [hexOf(`${one}rel`), hexOf(`${two}rel`)].sort());
  assert.deepEqual(sourceAliases.map(row => row.k.toLowerCase()).sort(), [hexOf(`${one}alias`), hexOf(`${two}alias`)].sort());
  assert.deepEqual(sourceEntities.map(row => row.k.toLowerCase()).sort(), [hexOf(`${one}entity`), hexOf(`${two}entity`)].sort());
  await source.call('memory_export', { path: path.basename(file) });
  const snapshot = JSON.parse(readFileSync(file, 'utf8'));
  const personaKeys = snapshot.persona.map(row => row.key).sort();
  assert.deepEqual(personaKeys, [one, two].sort(), 'both persona keys must survive export');
  assert.equal(snapshot.persona.length, 2, 'persona count must not collapse');
  assert.deepEqual(
    snapshot.relations.map(row => row.name).filter(name => name.includes('\u0000')).sort(),
    [`${one}rel`, `${two}rel`].sort(),
  );
  assert.deepEqual(
    snapshot.entityAliases.map(row => row.alias).filter(alias => alias.includes('\u0000')).sort(),
    [`${one}alias`, `${two}alias`].sort(),
  );
  assert.deepEqual(
    snapshot.entities.filter(name => name.includes('\u0000')).sort(),
    [`${one}entity`, `${two}entity`].sort(),
  );
  assert.equal(snapshot.notes.filter(note => note.text === '').length, 1, 'empty text must stay empty');
  assert.equal(snapshot.notes.find(note => note.text === '')?.source, null, 'SQL NULL must stay null');
  assert.ok(snapshot.notes.some(note => hexOf(note.text) === hexOf(`${one}note`)));
  assert.ok(snapshot.notes.every(note => Number.isInteger(Number(note.id))), 'integer note ids stay integer');
  assert.equal(snapshot.relations.find(row => row.name === `${one}rel`).aliases, null);
  assert.equal(snapshot.relations.find(row => row.name === `${two}rel`).aliases, '');
  assert.equal(snapshot.entityAliases.find(row => row.alias === `${one}alias`).updated_at, null);
  sourceDb.close();

  const target = await boot({ home: targetHome });
  const targetDb = target.mod.openStore().db;
  try {
    const shared = copyBackup(source, target, 'om16.json');
    const applied = await target.call('memory_import', { path: path.basename(shared), dryRun: false });
    assert.equal(applied.value.persona, 2);
    assert.equal(applied.value.relations, 8, '6 canonical rows plus the two fixture relations');
    assert.equal(applied.value.entityAliases, 2);
    const persona = targetDb.prepare('SELECT hex(key) AS k, value FROM persona ORDER BY key').all();
    assert.equal(persona.length, 2, 'the restored store must keep both persona rows');
    assert.deepEqual(persona.map(row => row.k.toLowerCase()).sort(), [hexOf(one), hexOf(two)].sort());
    assert.deepEqual(persona.map(row => row.value).sort(), ['Value One', 'Value Two']);
    const relations = targetDb.prepare("SELECT hex(name) AS k, aliases FROM relations WHERE instr(name, char(0)) > 0 ORDER BY name").all();
    assert.deepEqual(relations.map(row => row.k.toLowerCase()).sort(), [hexOf(`${one}rel`), hexOf(`${two}rel`)].sort());
    assert.equal(relations.find(row => row.k.toLowerCase() === hexOf(`${one}rel`)).aliases, null);
    assert.equal(relations.find(row => row.k.toLowerCase() === hexOf(`${two}rel`)).aliases, '');
    const aliases = targetDb.prepare('SELECT hex(alias) AS k, canonical FROM entity_aliases ORDER BY alias').all();
    assert.deepEqual(aliases.map(row => row.k.toLowerCase()).sort(), [hexOf(`${one}alias`), hexOf(`${two}alias`)].sort());
    assert.deepEqual(aliases.map(row => row.canonical).sort(), ['CanonicalOne', 'CanonicalTwo']);
  } finally {
    try { targetDb.close(); } catch { /* already closed by a failed assertion */ }
  }
});
