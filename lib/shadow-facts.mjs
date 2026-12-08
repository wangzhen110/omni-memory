// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Shadow fact extraction.
 *
 * This is deliberately conservative and read-only. It proposes triples from
 * note text for human sampling; it never writes `facts` or `edges`. A future
 * promotion path must review these proposals first, otherwise a regex becomes
 * an unreviewed writer into the object layer.
 */

import { classifyEntity } from './entity-quality.mjs';

const EXPLICIT_RELATIONS = [
  '使用', '采用', '位于', '属于', '依赖', '包含', '指向', '导致', '影响',
  '发布', '维护', '提供', '支持', '替代', '迁移到', '接入',
];

function clean(value) {
  return String(value ?? '')
    .trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(/^(?:[-*•]\s+|\d+[.)、]\s+)/, '')
    .replace(/^>\s*/, '')
    .replace(/\*\*|`/g, '')
    .replace(/[。；;，,]+$/, '')
    .trim();
}

function usable(value, min = 1, max = 40) {
  const text = clean(value);
  if (text.length < min || text.length > max) return false;
  if (/[#：:、]/.test(text)) return false;
  if (/^[一二三四五六七八九十]+、/.test(text)) return false;
  const quality = classifyEntity(text);
  return !quality.noise && quality.kind === 'object';
}

/** A subject must name something, not start with a preposition or end as a modifier. */
function usableSubject(value) {
  const text = clean(value);
  if (!usable(text)) return false;
  if (/^(?:对|在|把|将|为|从|与|和|及|被|由|关于|针对|通过|使用|按照|根据)/.test(text)) return false;
  if (/的$/.test(text)) return false;
  return true;
}

/** Objects are values, not graph nodes: a version string is a valid value. */
function usableValue(value, min = 1, max = 80) {
  const text = clean(value);
  if (text.length < min || text.length > max) return false;
  if (/[#：:、]/.test(text)) return false;
  return true;
}

/**
 * Extract at most one high-signal triple from one note.
 * Patterns are intentionally narrow: `A 的 B 是 C` and `A 使用/依赖/... B`.
 * Long notes are split into lines and sentences so one title line does not hide
 * a usable statement further down.
 */
export function extractFactCandidate(text) {
  const lines = String(text ?? '')
    .split(/\r?\n|[。；;]/)
    .map(clean)
    .filter(line => line.length >= 4 && line.length <= 240);
  for (const line of lines) {
    if (/[|`]/.test(line)) continue;
    if (/[\[\]{}]/.test(line)) continue;
    const possessive = /^(.{1,40}?)的([^，。；;:：]{1,16}?)(?:是|为|：|:)\s*(.{1,80})$/.exec(line);
    if (possessive) {
      const [, subject, relation, object] = possessive;
      if (usableSubject(subject) && usable(relation, 1, 16) && usableValue(object)) {
        return {
          subject: clean(subject),
          relation: clean(relation),
          object: clean(object),
          confidence: 0.62,
          pattern: 'possessive',
          text: line,
        };
      }
    }

    for (const relation of EXPLICIT_RELATIONS) {
      const index = line.indexOf(relation);
      if (index <= 0) continue;
      const subject = line.slice(0, index);
      const object = line.slice(index + relation.length);
      if (!usableSubject(subject) || !usableValue(object, 1, 80)) continue;
      return {
        subject: clean(subject),
        relation,
        object: clean(object),
        confidence: 0.55,
        pattern: 'explicit-relation',
        text: line,
      };
    }
  }
  return null;
}

/**
 * Build a shadow report from note rows. No database handle is accepted on
 * purpose: callers pass plain rows, so this module cannot accidentally write.
 */
export function buildShadowReport(notes, limit = 20) {
  const rows = Array.isArray(notes) ? notes : [];
  const candidates = [];
  for (const row of rows) {
    const candidate = extractFactCandidate(row?.text ?? row);
    if (!candidate) continue;
    candidates.push({
      ...candidate,
      noteId: row?.id == null ? null : Number(row.id),
      scope: row?.scope ?? null,
    });
  }
  const sample = candidates.slice(0, Math.max(1, Number(limit) || 20));
  return {
    scanned: rows.length,
    candidates: candidates.length,
    sample,
    // A rough yield, not an accuracy claim. Precision is established only by
    // the human review sample in docs/OPEN-GAPS.md.
    yield: rows.length ? candidates.length / rows.length : 0,
  };
}
