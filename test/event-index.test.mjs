// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import assert from 'node:assert/strict';
import test from 'node:test';
import { boot } from './helpers.mjs';
import { extractEvent, resolveRelativeDate } from '../lib/event-extract.mjs';
import { backfillEvents, eventStats, openStore, SCHEMA_VERSION } from '../lib/store.mjs';

const call = async (app, name, args) => {
  const envelope = await app.call(name, args);
  return envelope?.value ?? envelope;
};

const TRANSCRIPT = '[D1:3] 1:25 pm on 9 July, 2023 Caroline: Hey Mel! I started learning marketing yesterday at the office with Jon.';

test('extractEvent reads the tuple out of a transcript turn', () => {
  const event = extractEvent(TRANSCRIPT, { eventAt: null });
  assert.ok(event);
  assert.equal(event.speaker, 'Caroline');
  assert.deepEqual(event.participants, ['Caroline']);
  assert.ok(event.mentions.includes('Jon'));
  assert.equal(new Date(event.whenAt).toISOString().slice(0, 10), '2023-07-09');
  assert.equal(event.whenKind, 'relative');
  assert.equal(event.whenText, 'yesterday');
  // The stored anchor is the recording day; the shifted day is only produced on
  // explicit request, never by overwriting the anchor.
  assert.equal(new Date(resolveRelativeDate(event.whenAt, event.whenText)).toISOString().slice(0, 10), '2023-07-08');
  assert.equal(event.type, 'state_change');
  assert.ok(!event.what.startsWith('Caroline:'), 'speaker prefix is stripped from what');
  assert.ok(event.confidence >= 0.7);
});

test('unknown date stays unknown instead of borrowing the write clock', () => {
  const event = extractEvent('中午吃了牛肉面，加了两份牛肉，味道不错');
  assert.equal(event.whenAt, null);
  assert.equal(event.whenKind, 'none');
  assert.equal(event.type, 'action');
});

test('schema 22 creates the events table and writes one tuple per note', async () => {
  const app = await boot({ semantic: false });
  try {
    assert.equal(SCHEMA_VERSION, 22);
    const note = await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: TRANSCRIPT, source: 'locomo:conv-26:D1:3',
    });
    const s = openStore();
    const row = s.db.prepare('SELECT * FROM events WHERE kind = ? AND owner_id = ?').get('note', note.id);
    assert.ok(row, 'event tuple exists for the note');
    assert.equal(row.event_type, 'state_change');
    assert.equal(new Date(row.when_at).toISOString().slice(0, 10), '2023-07-09');

    const found = await call(app, 'memory_search', { mode: 'events', query: 'learning marketing', scope: 'global' });
    assert.equal(found.mode, 'events');
    assert.equal(found.hits.length, 1);
    assert.equal(found.hits[0].date, '2023-07-09');
    assert.equal(found.hits[0].ownerId, note.id);
    assert.ok(found.hits[0].what.includes('learning marketing'));
  } finally {
    await app.close?.();
  }
});

test('events mode filters by participant and event type', async () => {
  const app = await boot({ semantic: false });
  try {
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: '[D2:1] 9 May, 2023 Melanie: I moved to Berlin in April with Caroline.', source: 'locomo:conv-26:D2:1',
    });
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: '[D3:1] 10 May, 2023 Caroline: We had dinner with Jon at the beach.', source: 'locomo:conv-26:D3:1',
    });
    const moved = await call(app, 'memory_search', {
      mode: 'events', participants: ['Melanie'], eventTypes: ['state_change'], scope: 'global',
    });
    assert.equal(moved.total, 1);
    assert.match(moved.hits[0].what, /moved to Berlin/);
    assert.equal(moved.hits[0].date, '2023-05-09');

    const social = await call(app, 'memory_search', {
      mode: 'events', eventTypes: ['social'], scope: 'global',
    });
    assert.equal(social.total, 1);
    assert.match(social.hits[0].what, /dinner/);
  } finally {
    await app.close?.();
  }
});

test('participant facet also narrows ranked hits, and eventAt rides along', async () => {
  const app = await boot({ semantic: false });
  try {
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: '[D2:1] 9 May, 2023 Melanie: I moved to Berlin in April with Caroline.', source: 'locomo:conv-26:D2:1',
    });
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: '[D3:1] 10 May, 2023 Caroline: We had dinner with Jon at the beach.', source: 'locomo:conv-26:D3:1',
    });
    const hit = await call(app, 'memory_search', { query: 'moved to Berlin', participants: ['Melanie'], scope: 'global' });
    assert.equal(hit.hits.length, 1);
    assert.equal(new Date(hit.hits[0].eventAt).toISOString().slice(0, 10), '2023-05-09');
    assert.deepEqual(hit.hits[0].participants, ['Melanie']);
  } finally {
    await app.close?.();
  }
});

test('hydrate returns the original wording behind an event hit', async () => {
  const app = await boot({ semantic: false });
  try {
    const original = '[D2:1] 9 May, 2023 Melanie: I moved to Berlin in April with Caroline.';
    await call(app, 'memory_write', { kind: 'note', scope: 'global', text: original, source: 'locomo:conv-26:D2:1' });
    const summary = await call(app, 'memory_search', { mode: 'events', participants: ['Melanie'], scope: 'global' });
    assert.equal(summary.hits[0].text, undefined);
    const hydrated = await call(app, 'memory_search', {
      mode: 'events', participants: ['Melanie'], scope: 'global', hydrate: true,
    });
    assert.equal(hydrated.hits[0].text, original);
    assert.equal(hydrated.hits[0].hydrated, true);
    assert.equal(hydrated.hits[0].ownerKind, 'note');
  } finally {
    await app.close?.();
  }
});

test('backfill rebuilds dropped tuples from the source rows', async () => {
  const app = await boot({ semantic: false });
  try {
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: '[D1:1] 9 July, 2023 Caroline: I got a new job at Google.', source: 'locomo:conv-26:D1:1',
    });
    const s = openStore();
    s.db.prepare('DELETE FROM events').run();
    assert.equal(eventStats(s.db).events, 0);
    const report = backfillEvents(s.db, { batch: 10 });
    assert.ok(report.notes >= 1);
    const stats = eventStats(s.db);
    assert.ok(stats.events >= 1);
    assert.ok(stats.dated >= 1);
    assert.ok(stats.withParticipants >= 1);
  } finally {
    await app.close?.();
  }
});
