// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Reviewed shadow-fact write-back.
 *
 * `lib/shadow-facts.mjs` is deliberately read-only: regex candidates have poor
 * precision (5% direct-use in the 4.9.31 sample). This module is the missing
 * write half, but it never promotes a candidate on its own. A human reviewer
 * must name the exact note, triple and decision in a review file. The writer
 * then re-extracts the candidate from the note, checks that the reviewed triple
 * still matches, applies the same entity/relation guards as the object layer,
 * and only then calls `memory_write(kind=fact)`.
 *
 * The review file is the audit record: it survives independently of the
 * database, and every applied item is echoed into the output report with the
 * resulting fact id, edge check and idempotency verdict.
 */

import { classifyEntity } from './entity-quality.mjs';
import { canonicalRelationName, describeRelation } from './relation-schema.mjs';
import { extractFactCandidate } from './shadow-facts.mjs';

const NEGATION = /(?:^|[，。；;、\s])(?:不|未|没|没有|无|非|禁止|不得|无法|不能|不应|不要)(?:[\u4e00-\u9fa5A-Za-z]|$)/;
const QUESTION = /[?？]\s*$/;
const INSTRUCTION = /^(?:请|必须|应当|需要|建议|记得|注意|规则|要求|步骤|方法|做法)[：:\s]/;

function clean(value) {
  return String(value ?? '').trim();
}

function sameTriple(left, right) {
  return clean(left?.subject) === clean(right?.subject)
    && clean(left?.relation) === clean(right?.relation)
    && clean(left?.object) === clean(right?.object);
}

/**
 * Score one reviewed candidate. Reviewer approval is necessary but not
 * sufficient: a typo in the review file must not become an object-layer fact.
 */
export function reviewFactCandidate(item, note, options = {}) {
  const reasons = [];
  const subject = clean(item?.subject);
  const relation = clean(item?.relation);
  const object = clean(item?.object);
  const extracted = note ? extractFactCandidate(note.text) : null;
  if (!subject || !relation || !object) reasons.push('triple is incomplete');
  if (!extracted) reasons.push('note no longer yields a shadow candidate');
  else if (!sameTriple({ subject, relation, object }, extracted)) reasons.push('reviewed triple does not match the note');
  if (note?.deleted_at != null || note?.superseded_by != null) reasons.push('note is deleted or superseded');
  if (note?.contested) reasons.push('note is contested');

  const subjectQuality = classifyEntity(subject);
  const objectQuality = classifyEntity(object);
  if (subjectQuality.noise) reasons.push(`subject is ${subjectQuality.kind} noise`);
  if (!subjectQuality.noise && subjectQuality.kind !== 'object') reasons.push(`subject kind is ${subjectQuality.kind}`);
  if (objectQuality.kind === 'empty') reasons.push('object is empty');
  if (object.length > 80) reasons.push('object is longer than 80 characters');
  if (relation.length > 16) reasons.push('relation is longer than 16 characters');
  if (RELATION_STOP.has(relation)) reasons.push(`relation ${relation} is a stopword`);
  if (NEGATION.test(`${subject} ${relation} ${object}`)) reasons.push('triple contains a negation');
  if (QUESTION.test(`${subject} ${relation} ${object}`)) reasons.push('triple looks like a question');
  if (INSTRUCTION.test(`${subject} ${relation} ${object}`)) reasons.push('triple looks like an instruction');

  const relationInfo = describeRelation(relation);
  if (!relationInfo.known) reasons.push(`relation ${relation} is not in the object-layer schema`);
  if (item?.decision !== 'approve') reasons.push('reviewer did not approve this item');

  let score = 0.45;
  if (relationInfo.known) score += 0.15;
  if (subjectQuality.kind === 'object' && !subjectQuality.noise) score += 0.12;
  if (object.length <= 40) score += 0.05;
  if (extracted && sameTriple({ subject, relation, object }, extracted)) score += 0.13;
  if (item?.reviewer && String(item.reviewer).trim()) score += 0.05;
  if (note?.source) score += 0.03;
  score = Number(Math.min(1, score).toFixed(2));
  const minScore = Number(options.minScore ?? 0.9);
  if (score < minScore) reasons.push(`score ${score} is below ${minScore}`);
  return {
    ok: reasons.length === 0,
    score,
    reasons: [...new Set(reasons)],
    extracted,
  };
}

const RELATION_STOP = new Set(['是', '为', '的', '和', '与', '及', '或', '在', '有', '用', '把', '被']);

/**
 * Apply one review document to a running Omni Memory app.
 *
 * @param {object} app result of `boot()` / any object with `call` and `mod.openStore`
 * @param {{reviewer?: string, items?: object[]}} review
 * @param {{apply?: boolean, minScore?: number, allowInvalidate?: boolean, now?: number}} options
 */
export async function applyReviewedFacts(app, review, options = {}) {
  const items = Array.isArray(review?.items) ? review.items : [];
  const apply = options.apply === true;
  const store = app.mod.openStore();
  const db = store.db;
  const results = [];

  for (const item of items) {
    const noteId = Number(item?.noteId);
    const note = Number.isInteger(noteId) && noteId > 0
      ? db.prepare('SELECT id, text, source, scope, deleted_at, superseded_by, contested FROM notes WHERE id = ?').get(noteId)
      : null;
    if (!note) {
      results.push({ noteId: Number.isFinite(noteId) ? noteId : null, status: 'rejected', reasons: ['note not found'] });
      continue;
    }
    const verdict = reviewFactCandidate(item, note, options);
    if (!verdict.ok) {
      results.push({
        noteId,
        status: item?.decision === 'reject' ? 'rejected-by-reviewer' : 'rejected',
        score: verdict.score,
        reasons: verdict.reasons,
        triple: { subject: clean(item?.subject), relation: clean(item?.relation), object: clean(item?.object) },
      });
      continue;
    }

    const subject = clean(item.subject);
    const relation = clean(item.relation);
    const object = clean(item.object);
    const scope = item.scope ?? note.scope ?? 'global';
    const relationCanonical = canonicalRelationName(relation);
    const active = db.prepare(`
      SELECT id, object FROM facts
      WHERE subject = ? AND relation_canonical = ? AND valid_to IS NULL AND deleted_at IS NULL
        AND (scope = ? OR (scope IS NULL AND ? = 'global'))
    `).all(subject, relationCanonical, scope, scope);
    const duplicate = active.find(row => String(row.object ?? '') === object);
    if (duplicate) {
      results.push({
        noteId,
        status: 'deduped',
        factId: Number(duplicate.id),
        score: verdict.score,
        triple: { subject, relation, object },
      });
      continue;
    }
    if (active.length > 0 && !options.allowInvalidate) {
      results.push({
        noteId,
        status: 'blocked-invalidation',
        score: verdict.score,
        reasons: [`active ${relation} already has a different object; pass allowInvalidate to supersede it`],
        triple: { subject, relation, object },
        active: active.map(row => ({ id: Number(row.id), object: row.object })),
      });
      continue;
    }

    if (!apply) {
      results.push({
        noteId,
        status: 'would-apply',
        score: verdict.score,
        triple: { subject, relation, object },
        scope,
      });
      continue;
    }

    const write = await app.call('memory_write', {
      kind: 'fact',
      subject,
      relation,
      object,
      text: `${subject} ${relation} ${object}`,
      source: `shadow-review:${noteId}`,
      scope,
      ...(item.cardinality === 'single' || item.cardinality === 'multi' ? { cardinality: item.cardinality } : {}),
    });
    const factId = Number(write?.value?.id ?? 0);
    const persisted = factId ? db.prepare('SELECT id, subject, relation, object, source, scope FROM facts WHERE id = ?').get(factId) : null;
    const edgeRelation = canonicalRelationName(relation);
    const edge = persisted ? db.prepare('SELECT id FROM edges WHERE src = ? AND rel_canonical = ? AND dst = ? AND valid_to IS NULL LIMIT 1').get(subject, edgeRelation, object) : null;
    results.push({
      noteId,
      status: persisted && edge ? 'applied' : 'write-unverified',
      factId: factId || null,
      edgeId: edge ? Number(edge.id) : null,
      score: verdict.score,
      triple: { subject, relation, object },
      scope,
      reviewSource: persisted?.source ?? null,
      deduped: Boolean(write?.value?.deduped),
      invalidated: Number(write?.value?.invalidated ?? 0),
    });
  }

  return {
    reviewer: String(review?.reviewer ?? ''),
    reviewedAt: String(review?.reviewedAt ?? ''),
    apply,
    minScore: Number(options.minScore ?? 0.9),
    totals: {
      items: results.length,
      applied: results.filter(row => row.status === 'applied').length,
      wouldApply: results.filter(row => row.status === 'would-apply').length,
      deduped: results.filter(row => row.status === 'deduped').length,
      rejected: results.filter(row => row.status.startsWith('rejected') || row.status === 'blocked-invalidation' || row.status === 'write-unverified').length,
    },
    results,
  };
}
