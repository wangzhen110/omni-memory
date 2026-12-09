// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { auditLayers, auditStrictViolations, renderLayerAudit } from '../lib/layer-audit.mjs';

function withAuditDb(fn) {
  const home = mkdtempSync(path.join(tmpdir(), 'omni-layer-audit-'));
  const dbPath = path.join(home, 'memory', 'omni.db');
  try {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE notes (id INTEGER PRIMARY KEY, ts INTEGER, scope TEXT, text TEXT, deleted_at INTEGER, superseded_by INTEGER, contested INTEGER DEFAULT 0);
      CREATE TABLE facts (id INTEGER PRIMARY KEY, subject TEXT, relation TEXT, object TEXT, valid_from INTEGER, valid_to INTEGER, deleted_at INTEGER, scope TEXT);
      CREATE TABLE edges (id INTEGER PRIMARY KEY, src TEXT, rel TEXT, dst TEXT, valid_from INTEGER, valid_to INTEGER, scope TEXT);
      CREATE TABLE entities (id INTEGER PRIMARY KEY, name TEXT UNIQUE, kind TEXT);
      CREATE TABLE entity_aliases (alias TEXT PRIMARY KEY, canonical TEXT, updated_at INTEGER);
      CREATE TABLE relations (name TEXT PRIMARY KEY, cardinality TEXT);
      CREATE TABLE note_candidates (id INTEGER PRIMARY KEY, status TEXT);
      CREATE TABLE events (id INTEGER PRIMARY KEY);
      CREATE TABLE vectors (id INTEGER PRIMARY KEY);
      CREATE TABLE semantic_vectors (kind TEXT, owner_id INTEGER, model TEXT, vec BLOB);
      CREATE TABLE bigrams (layer TEXT, owner_id INTEGER, gram TEXT);
      CREATE TABLE code_symbols (id INTEGER PRIMARY KEY);
      CREATE TABLE code_edges (id INTEGER PRIMARY KEY);
    `);
    db.prepare("INSERT INTO meta(key, value) VALUES ('schema_version', '23')").run();
    db.prepare("INSERT INTO notes(id, ts, scope, text, deleted_at, superseded_by, contested) VALUES (1, 1, 'proj:x', '全息记忆的当前版本是 4.9.30', NULL, NULL, 0)").run();
    db.prepare("INSERT INTO notes(id, ts, scope, text, deleted_at, superseded_by, contested) VALUES (2, 2, 'proj:x', '已删除的笔记', 3, NULL, 0)").run();
    db.prepare("INSERT INTO facts(id, subject, relation, object, valid_from, valid_to, deleted_at, scope) VALUES (1, '全息记忆', '当前发布版本', '4.9.30', 1, NULL, NULL, 'proj:x')").run();
    db.prepare("INSERT INTO edges(id, src, rel, dst, valid_from, valid_to, scope) VALUES (1, '全息记忆', '当前发布版本', '4.9.30', 1, NULL, 'proj:x')").run();
    db.prepare("INSERT INTO entities(id, name, kind) VALUES (1, '全息记忆', NULL), (2, '4.9.30', NULL), (3, 'docs/REFERENCE.md', NULL)").run();
    db.prepare("INSERT INTO entity_aliases(alias, canonical, updated_at) VALUES ('omni-memory', '全息记忆', 1)").run();
    db.prepare("INSERT INTO relations(name, cardinality) VALUES ('当前发布版本', 'single')").run();
    db.prepare("INSERT INTO note_candidates(id, status) VALUES (1, 'pending')").run();
    db.close();
    return fn(dbPath);
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

test('layer audit separates object nodes from version/path noise', () => {
  withAuditDb(dbPath => {
    const report = auditLayers({ dbPath, sampleLimit: 5 });
    assert.equal(report.schemaVersion, 23);
    assert.equal(report.counts.notesActive, 1);
    assert.equal(report.counts.factsActive, 1);
    assert.equal(report.counts.edgesActive, 1);
    assert.equal(report.entities.total, 3);
    assert.equal(report.entities.kept, 1, 'only 全息记忆 is a stable object');
    assert.equal(report.entities.noise, 2);
    assert.equal(report.aliases.total, 1);
    assert.equal(report.aliases.coverage, 1);
    assert.equal(report.relation.coverage, 1);
    assert.equal(report.relation.canonicalTotal, 6);
    assert.equal(report.relation.canonicalHitTotal, 1);
    assert.equal(report.relation.zeroHitCanonicals.length, 5);
    assert.equal(report.relation.aliasCount, 1);
    assert.equal(report.relation.unmapped, 0);
    assert.equal(report.relation.edgeTotal, 1);
    assert.equal(report.relation.edgeCanonicalRows, 0, 'the stored edge still uses the historical spelling');
    assert.equal(report.relation.edgeAliasRows, 1);
    assert.equal(report.relation.edgeUnknownRows, 0);
    assert.equal(report.relation.edgeCanonicalRatio, 0);
    assert.match(renderLayerAudit(report), /谓词归一：定义 6 个 canonical，命中 1 个，零命中 5 个/);
    assert.match(renderLayerAudit(report), /字典覆盖：1 个写法中 1 个历史写法已登记，0 个未登记/);
    assert.match(renderLayerAudit(report), /库内归一：edges\.rel 为 canonical 0\/1（0\.0%）/);
    assert.equal(report.shadow.candidates, 1);
    assert.match(renderLayerAudit(report), /L3 对象与关系/);
  });
});

test('strict audit reports unmapped relation predicates', () => {
  withAuditDb(dbPath => {
    const db = new DatabaseSync(dbPath);
    db.prepare("INSERT INTO edges(id, src, rel, dst, valid_from, valid_to, scope) VALUES (2, '全息记忆', '未登记谓词', '值', 1, NULL, 'proj:x')").run();
    db.close();
    const report = auditLayers({ dbPath, sampleLimit: 5 });
    assert.equal(report.relation.unmapped, 1);
    assert.equal(report.relation.edgeUnknownRows, 1);
    const violations = auditStrictViolations(report);
    assert.equal(violations.length, 1);
    assert.match(violations[0], /not registered/);
  });
});

test('layer audit never writes entity kinds', () => {
  withAuditDb(dbPath => {
    auditLayers({ dbPath });
    const db = new DatabaseSync(dbPath);
    const kinds = db.prepare('SELECT name, kind FROM entities ORDER BY name').all();
    db.close();
    assert.equal(kinds.find(row => row.name === '4.9.30')?.kind, null, 'audit must not apply classification');
  });
});
