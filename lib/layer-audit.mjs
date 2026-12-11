// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Read-only layer audit.
 *
 * This is the executable baseline for L1 (retrieval), L2 (event/wiki) and L3
 * (object/relation) quality. It opens the database with `readOnly: true` and
 * never calls `openStore()`, so running it cannot migrate, backfill or write.
 */

import { DatabaseSync } from 'node:sqlite';
import { existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { summarizeEntityQuality } from './entity-quality.mjs';
import { summarizeRelationSchema, isCanonicalRelationName, isKnownRelationName } from './relation-schema.mjs';
import { buildShadowReport } from './shadow-facts.mjs';

export function defaultDbPath(env = process.env) {
  const home = env.OMNI_HOME || env.DSH_HOME || path.join(os.homedir(), '.dsh');
  return path.join(home, 'memory', 'omni.db');
}

function tableExists(db, name) {
  try {
    return Boolean(db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
  } catch {
    return false;
  }
}

function count(db, sql, ...params) {
  try {
    return Number(db.prepare(sql).get(...params)?.n ?? 0);
  } catch {
    return 0;
  }
}

function rows(db, sql, ...params) {
  try {
    return db.prepare(sql).all(...params);
  } catch {
    return [];
  }
}

function ratio(numerator, denominator) {
  return denominator ? Number((numerator / denominator).toFixed(4)) : 0;
}

function layerStatus(report) {
  const l1 = report.counts.notesActive >= 1000 && report.counts.vectors > 0 ? 'thick'
    : report.counts.notesActive > 0 ? 'partial' : 'empty';
  const l2 = report.counts.factsActive >= 50 && report.counts.aliases > 0 ? 'partial'
    : report.counts.factsActive > 0 ? 'thin' : 'empty';
  const l3 = report.relation.coverage >= 0.8 && report.entities.noiseRatio < 0.3 ? 'partial'
    : report.counts.edgesActive > 0 ? 'thin' : 'empty';
  return { l1, l2, l3 };
}

function buildGaps(report) {
  const gaps = [];
  if (report.entities.noise > 0) {
    gaps.push(`历史实体噪声 ${report.entities.noise}/${report.entities.total}（${(report.entities.noiseRatio * 100).toFixed(1)}%）已通过 kind 分类与读时过滤移出图谱；数据库行保留，无需删除`);
  }
  if (report.counts.aliases === 0) {
    gaps.push('别名层为空：写时归一化存在，但读时没有别名覆盖');
  }
  if (report.relation.unclassified > 0) {
    gaps.push(`关系 schema 未覆盖 ${report.relation.unclassified}/${report.relation.total} 个关系名`);
  }
  if (report.relation.unmapped > 0) {
    gaps.push(`关系谓词未登记 ${report.relation.unmapped}/${report.relation.total} 个（定义 ${report.relation.canonicalTotal} 个 canonical，命中 ${report.relation.canonicalHitTotal} 个）`);
  }
  if (report.relation.zeroHitCanonicals?.length) {
    gaps.push(`关系谓词零命中：${report.relation.zeroHitCanonicals.join('、')} 在活跃关系名中没有写法`);
  }
  if (report.counts.factsActive < 50) {
    gaps.push(`活跃事实仅 ${report.counts.factsActive} 条，L3 对象层仍薄`);
  }
  if (report.counts.candidatesPending > 0) {
    gaps.push(`待审候选 ${report.counts.candidatesPending} 条，写回回路仍需人工复核`);
  }
  return gaps;
}

/**
 * @param {{dbPath?: string, sampleLimit?: number, now?: number}} options
 */
export function auditLayers(options = {}) {
  const dbPath = path.resolve(options.dbPath || defaultDbPath());
  if (!existsSync(dbPath)) throw new Error(`database not found: ${dbPath}`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec('PRAGMA query_only = ON');
    const metaSchema = rows(db, "SELECT value FROM meta WHERE key = 'schema_version'")[0]?.value ?? null;

    const counts = {
      notes: count(db, 'SELECT COUNT(*) AS n FROM notes'),
      notesActive: count(db, 'SELECT COUNT(*) AS n FROM notes WHERE deleted_at IS NULL AND superseded_by IS NULL'),
      facts: count(db, 'SELECT COUNT(*) AS n FROM facts'),
      factsActive: count(db, 'SELECT COUNT(*) AS n FROM facts WHERE deleted_at IS NULL AND valid_to IS NULL'),
      candidates: count(db, 'SELECT COUNT(*) AS n FROM note_candidates'),
      candidatesPending: count(db, 'SELECT COUNT(*) AS n FROM note_candidates WHERE status = \'pending\''),
      events: count(db, 'SELECT COUNT(*) AS n FROM events'),
      entities: count(db, 'SELECT COUNT(*) AS n FROM entities'),
      aliases: count(db, 'SELECT COUNT(*) AS n FROM entity_aliases'),
      relations: count(db, 'SELECT COUNT(*) AS n FROM relations'),
      edges: count(db, 'SELECT COUNT(*) AS n FROM edges'),
      edgesActive: count(db, 'SELECT COUNT(*) AS n FROM edges WHERE valid_to IS NULL'),
      vectors: count(db, 'SELECT COUNT(*) AS n FROM vectors'),
      semanticVectors: count(db, 'SELECT COUNT(*) AS n FROM semantic_vectors'),
      bigrams: count(db, 'SELECT COUNT(*) AS n FROM bigrams'),
      codeSymbols: count(db, 'SELECT COUNT(*) AS n FROM code_symbols'),
      codeEdges: count(db, 'SELECT COUNT(*) AS n FROM code_edges'),
      contestedNotes: count(db, 'SELECT COUNT(*) AS n FROM notes WHERE contested = 1 AND deleted_at IS NULL'),
    };

    const entityRows = rows(db, 'SELECT name, kind FROM entities ORDER BY name');
    const entitySummary = summarizeEntityQuality(entityRows.map(row => row.name));
    const entityKindByName = new Map(entityRows.map(row => [String(row.name), row.kind ?? null]));
    const entityItems = entitySummary.items.map(item => ({
      ...item,
      storedKind: entityKindByName.get(item.name) ?? null,
    }));
    const entityNoiseRatio = ratio(entitySummary.noise, entitySummary.total);

    const aliasRows = rows(db, 'SELECT alias, canonical FROM entity_aliases ORDER BY alias');
    const canonicalCovered = new Set(aliasRows.map(row => String(row.canonical ?? '').trim()).filter(Boolean));
    const keptNames = new Set(entityItems.filter(item => !item.noise).map(item => item.name));
    const aliasCoverage = ratio([...canonicalCovered].filter(name => keptNames.has(name)).length, keptNames.size);

    const relationRows = rows(db, 'SELECT name, cardinality FROM relations ORDER BY name');
    const factRelationNames = rows(db, 'SELECT DISTINCT relation FROM facts WHERE deleted_at IS NULL').map(row => row.relation);
    const edgeRelationNames = rows(db, 'SELECT DISTINCT rel FROM edges WHERE valid_to IS NULL').map(row => row.rel);
    // Coverage is measured on the spellings actually stored in facts/edges. The
    // registry now contains a row for each canonical predicate too; including
    // those rows here would make every canonical look "hit" by construction and
    // hide a real zero-hit predicate.
    const relationNames = [...new Set([
      ...factRelationNames,
      ...edgeRelationNames,
    ].filter(Boolean))];
    const relationSummary = summarizeRelationSchema(relationNames);
    const registryCanonicalNames = relationRows
      .map(row => String(row.name ?? ''))
      .filter(name => isCanonicalRelationName(name));

    // `mapped` answers "is this name in the dictionary", not "is the stored
    // edge value already canonical". Track the migration itself separately so
    // a 31/31 dictionary coverage cannot be mistaken for 31/31 normalized rows.
    const allEdgeRelations = rows(db, 'SELECT rel FROM edges').map(row => String(row.rel ?? ''));
    const edgeCanonicalRows = allEdgeRelations.filter(name => isCanonicalRelationName(name)).length;
    const edgeUnknownRows = allEdgeRelations.filter(name => !isKnownRelationName(name)).length;
    const edgeAliasRows = allEdgeRelations.length - edgeCanonicalRows - edgeUnknownRows;

    const activeSourceEntities = count(db, 'SELECT COUNT(DISTINCT src) AS n FROM edges WHERE valid_to IS NULL');
    const activeDstEntities = count(db, 'SELECT COUNT(DISTINCT dst) AS n FROM edges WHERE valid_to IS NULL');
    const relationCardinality = Object.fromEntries(relationRows.map(row => [row.name, row.cardinality]));

    const recentNotes = rows(db, `
      SELECT id, text, scope FROM notes
      WHERE deleted_at IS NULL AND superseded_by IS NULL
      ORDER BY id DESC LIMIT 2000
    `);
    const shadow = buildShadowReport(recentNotes, options.sampleLimit ?? 20);

    const report = {
      generatedAt: new Date(options.now ?? Date.now()).toISOString(),
      dbPath,
      dbBytes: statSync(dbPath).size,
      schemaVersion: metaSchema == null ? null : Number(metaSchema),
      counts,
      entities: {
        total: entitySummary.total,
        kept: entitySummary.kept,
        noise: entitySummary.noise,
        noiseRatio: entityNoiseRatio,
        byKind: entitySummary.byKind,
        items: entityItems,
      },
      aliases: {
        total: counts.aliases,
        coverage: aliasCoverage,
        rows: aliasRows,
      },
      relation: {
        total: relationSummary.total,
        known: relationSummary.known,
        unclassified: relationSummary.unclassified,
        coverage: relationSummary.coverage,
        canonicalTotal: relationSummary.canonicalTotal,
        canonicalDefinedTotal: relationSummary.canonicalDefinedTotal,
        canonicalHitTotal: relationSummary.canonicalHitTotal,
        zeroHitCanonicals: relationSummary.zeroHitCanonicals,
        aliasCount: relationSummary.aliasCount,
        unmapped: relationSummary.unmapped,
        edgeTotal: allEdgeRelations.length,
        edgeCanonicalRows,
        edgeAliasRows,
        edgeUnknownRows,
        edgeCanonicalRatio: ratio(edgeCanonicalRows, allEdgeRelations.length),
        byCategory: relationSummary.byCategory,
        byCanonical: relationSummary.byCanonical,
        items: relationSummary.items,
        registryRows: relationRows.length,
        registryCanonicalRows: registryCanonicalNames.length,
        registryCanonicalNames,
        cardinality: relationCardinality,
        activeSourceEntities,
        activeDstEntities,
      },
      shadow,
    };
    report.layers = layerStatus(report);
    report.gaps = buildGaps(report);
    return report;
  } finally {
    db.close();
  }
}

export function auditStrictViolations(report) {
  const violations = [];
  const edgeUnknown = Number(report?.relation?.edgeUnknownRows ?? 0);
  if (edgeUnknown > 0) {
    violations.push(`edge relation predicates are not registered: ${edgeUnknown} edge rows`);
  }
  if (Number(report?.relation?.unmapped ?? 0) > 0 && edgeUnknown === 0) {
    violations.push(`relation predicates are not canonical: ${report.relation.unmapped} unmapped of ${report.relation.total}`);
  }
  return violations;
}

export function renderLayerAudit(report) {
  const lines = [];
  const pct = value => `${(Number(value ?? 0) * 100).toFixed(1)}%`;
  lines.push('# 全息记忆分层体检', '');
  lines.push(`- 数据库：\`${report.dbPath}\``);
  lines.push(`- schema：${report.schemaVersion ?? 'unknown'} · 文件 ${(report.dbBytes / 1024 ** 2).toFixed(1)} MiB`);
  lines.push(`- 生成时间：${report.generatedAt}`);
  lines.push('');
  lines.push('## 分层状态', '');
  lines.push(`- L1 检索：**${report.layers.l1}** · notes ${report.counts.notesActive} / vectors ${report.counts.vectors} / bigrams ${report.counts.bigrams}`);
  lines.push(`- L2 事件与 Wiki：**${report.layers.l2}** · facts ${report.counts.factsActive} / edges ${report.counts.edgesActive} / aliases ${report.counts.aliases}`);
  lines.push(`- L3 对象与关系：**${report.layers.l3}** · entities ${report.entities.kept}/${report.entities.total} 可用 / relation schema ${report.relation.known}/${report.relation.total}`);
  lines.push('');
  lines.push('## 计数', '');
  lines.push('| 表 | 总数 | 活跃/待处理 |');
  lines.push('|---|---:|---:|');
  lines.push(`| notes | ${report.counts.notes} | ${report.counts.notesActive} |`);
  lines.push(`| facts | ${report.counts.facts} | ${report.counts.factsActive} |`);
  lines.push(`| edges | ${report.counts.edges} | ${report.counts.edgesActive} |`);
  lines.push(`| entities | ${report.counts.entities} | ${report.entities.kept} 可用 |`);
  lines.push(`| entity_aliases | ${report.counts.aliases} | 覆盖 ${pct(report.aliases.coverage)} |`);
  lines.push(`| note_candidates | ${report.counts.candidates} | ${report.counts.candidatesPending} pending |`);
  lines.push(`| events | ${report.counts.events} | — |`);
  lines.push(`| semantic_vectors | ${report.counts.semanticVectors} | — |`);
  lines.push(`| code_symbols / code_edges | ${report.counts.codeSymbols} / ${report.counts.codeEdges} | — |`);
  lines.push('');
  lines.push('## 实体质量', '');
  lines.push(`- 对象 ${report.entities.byKind.object ?? 0} · 噪声 ${report.entities.noise}/${report.entities.total}（${pct(report.entities.noiseRatio)}）`);
  for (const [kind, n] of Object.entries(report.entities.byKind).sort((a, b) => b[1] - a[1])) {
    if (kind === 'object') continue;
    lines.push(`- ${kind}：${n}`);
  }
  lines.push('');
  lines.push('## 关系 schema', '');
  lines.push(`- 已分类 ${report.relation.known}/${report.relation.total}（${pct(report.relation.coverage)}）`);
  lines.push(`- 谓词归一：定义 ${report.relation.canonicalTotal} 个 canonical，命中 ${report.relation.canonicalHitTotal} 个，零命中 ${report.relation.zeroHitCanonicals.length} 个${report.relation.zeroHitCanonicals.length ? `（${report.relation.zeroHitCanonicals.join('、')}）` : ''}`);
  lines.push(`- 字典覆盖：${report.relation.total} 个写法中 ${report.relation.aliasCount} 个历史写法已登记，${report.relation.unmapped} 个未登记；这是名字是否在字典中，不代表库内值已归一`);
  lines.push(`- 库内归一：edges.rel 为 canonical ${report.relation.edgeCanonicalRows}/${report.relation.edgeTotal}（${pct(report.relation.edgeCanonicalRatio)}），历史别名 ${report.relation.edgeAliasRows} 行，未登记 ${report.relation.edgeUnknownRows} 行`);
  for (const [canonical, n] of Object.entries(report.relation.byCanonical).sort((a, b) => b[1] - a[1])) {
    lines.push(`- ${canonical}：${n} 个写法`);
  }
  for (const [category, n] of Object.entries(report.relation.byCategory).sort((a, b) => b[1] - a[1])) {
    lines.push(`- ${category}：${n}`);
  }
  lines.push(`- 活跃边源实体 ${report.relation.activeSourceEntities} / 目标实体 ${report.relation.activeDstEntities}`);
  lines.push('');
  lines.push('## 影子候选', '');
  lines.push(`- 扫描最近 ${report.shadow.scanned} 条 notes，产出 ${report.shadow.candidates} 条候选（yield ${pct(report.shadow.yield)}）`);
  for (const item of report.shadow.sample.slice(0, 10)) {
    lines.push(`- note#${item.noteId ?? '?'} · ${item.subject} · ${item.relation} · ${item.object}（${item.confidence}）`);
  }
  if (!report.shadow.sample.length) lines.push('- 最近 2000 条没有命中保守三元组模式；不是“无事实”，只是当前样本未触发。');
  lines.push('');
  lines.push('## 缺口', '');
  if (!report.gaps.length) lines.push('- 当前体检未发现结构性缺口。');
  else for (const gap of report.gaps) lines.push(`- ${gap}`);
  return lines.join('\n');
}
