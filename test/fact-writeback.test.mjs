// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.mjs';
import { applyReviewedFacts, reviewFactCandidate } from '../lib/fact-writeback.mjs';

async function writeNote(app, text, source = 'writeback-test') {
  const result = await app.call('memory_write', { kind: 'note', text, source });
  return Number(result.value.id);
}

function countFacts(app, subject) {
  return Number(app.mod.openStore().db.prepare('SELECT COUNT(*) AS n FROM facts WHERE subject = ? AND deleted_at IS NULL AND valid_to IS NULL').get(subject)?.n ?? 0);
}

test('review gate rejects noise, mismatched triples, and unapproved items', () => {
  const note = { id: 1, text: '全息记忆的当前版本是 4.9.32', source: 'test', scope: 'global' };
  const good = {
    noteId: 1,
    subject: '全息记忆',
    relation: '当前版本',
    object: '4.9.32',
    decision: 'approve',
    reviewer: 'wangzhen110',
  };
  assert.equal(reviewFactCandidate(good, note).ok, true);

  const mismatch = { ...good, object: '4.9.31' };
  assert.equal(reviewFactCandidate(mismatch, note).ok, false);

  const notApproved = { ...good, decision: 'reject' };
  assert.equal(reviewFactCandidate(notApproved, note).ok, false);

  const noiseNote = { ...note, text: 'D:\\xiangmu\\全息记忆 的 当前版本 是 4.9.32' };
  assert.equal(reviewFactCandidate({
    ...good,
    subject: 'D:\\xiangmu\\全息记忆',
  }, noiseNote).ok, false);
});

test('reviewed candidates are written to facts and edges, idempotently', async () => {
  const app = await boot();
  try {
    const noteId = await writeNote(app, '全息记忆的当前版本是 4.9.32');
    const review = {
      reviewer: 'wangzhen110',
      reviewedAt: '2026-12-08T00:00:00.000Z',
      items: [{
        noteId,
        subject: '全息记忆',
        relation: '当前版本',
        object: '4.9.32',
        decision: 'approve',
        reviewer: 'wangzhen110',
      }],
    };

    const dry = await applyReviewedFacts(app, review, { apply: false });
    assert.equal(dry.totals.wouldApply, 1);
    assert.equal(countFacts(app, '全息记忆'), 0, 'dry run must not write');

    const applied = await applyReviewedFacts(app, review, { apply: true });
    assert.equal(applied.totals.applied, 1);
    assert.equal(countFacts(app, '全息记忆'), 1);
    const row = app.mod.openStore().db.prepare(`
      SELECT id, source, scope FROM facts
      WHERE subject = '全息记忆' AND relation = '当前版本' AND object = '4.9.32'
    `).get();
    assert.equal(row.source, `shadow-review:${noteId}`);
    assert.equal(row.scope, 'global');
    const edge = app.mod.openStore().db.prepare(`
      SELECT id FROM edges WHERE src = '全息记忆' AND rel = '当前版本' AND dst = '4.9.32' AND valid_to IS NULL
    `).get();
    assert.ok(edge, 'promotion must create the graph edge too');

    const again = await applyReviewedFacts(app, review, { apply: true });
    assert.equal(again.totals.deduped, 1);
    assert.equal(countFacts(app, '全息记忆'), 1, 're-applying the same review must not duplicate');
  } finally {
    await app.cleanup();
  }
});

test('a different object is blocked unless the reviewer explicitly allows invalidation', async () => {
  const app = await boot();
  try {
    await app.call('memory_write', {
      kind: 'fact',
      subject: '全息记忆',
      relation: '当前版本',
      object: '4.9.31',
      source: 'baseline',
    });
    const noteId = await writeNote(app, '全息记忆的当前版本是 4.9.32');
    const base = {
      reviewer: 'wangzhen110',
      items: [{
        noteId,
        subject: '全息记忆',
        relation: '当前版本',
        object: '4.9.32',
        decision: 'approve',
        reviewer: 'wangzhen110',
      }],
    };
    const blocked = await applyReviewedFacts(app, base, { apply: true });
    assert.equal(blocked.totals.rejected, 1);
    assert.equal(blocked.results[0].status, 'blocked-invalidation');

    const allowed = await applyReviewedFacts(app, base, { apply: true, allowInvalidate: true });
    assert.equal(allowed.totals.applied, 1);
    assert.equal(allowed.results[0].invalidated, 1);
    const active = app.mod.openStore().db.prepare("SELECT object FROM facts WHERE subject = '全息记忆' AND relation = '当前版本' AND valid_to IS NULL AND deleted_at IS NULL").all();
    assert.deepEqual(active.map(row => row.object), ['4.9.32']);
  } finally {
    await app.cleanup();
  }
});

test('a missing note is rejected before any write', async () => {
  const app = await boot();
  try {
    const result = await applyReviewedFacts(app, {
      reviewer: 'wangzhen110',
      items: [{
        noteId: 999999,
        subject: '全息记忆',
        relation: '当前版本',
        object: '4.9.32',
        decision: 'approve',
        reviewer: 'wangzhen110',
      }],
    }, { apply: true });
    assert.equal(result.totals.rejected, 1);
    assert.equal(result.results[0].status, 'rejected');
    assert.match(result.results[0].reasons.join(' '), /note not found/);
  } finally {
    await app.cleanup();
  }
});

test('a candidate below the score floor is rejected even when approved', async () => {
  const app = await boot();
  try {
    const noteId = await writeNote(app, '全息记忆的当前版本是 4.9.32');
    const result = await applyReviewedFacts(app, {
      reviewer: 'wangzhen110',
      items: [{
        noteId,
        subject: '全息记忆',
        relation: '当前版本',
        object: '4.9.32',
        decision: 'approve',
        reviewer: 'wangzhen110',
      }],
    }, { apply: true, minScore: 1.01 });
    assert.equal(result.totals.rejected, 1);
    assert.match(result.results[0].reasons.join(' '), /below 1\.01/);
    assert.equal(countFacts(app, '全息记忆'), 0);
  } finally {
    await app.cleanup();
  }
});
