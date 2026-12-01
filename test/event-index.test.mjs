// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { boot } from './helpers.mjs';
import { extractEvent, resolveRelativeDate } from '../lib/event-extract.mjs';
import { backfillEvents, closeStore, eventStats, openStore, SCHEMA_VERSION, searchEvents } from '../lib/store.mjs';
import { mergeHybridHits } from '../lib/tool-definitions.mjs';

const call = async (app, name, args) => {
  const envelope = await app.call(name, args);
  return envelope?.value ?? envelope;
};

const TRANSCRIPT = '[D1:3] 1:25 pm on 9 July, 2023 Caroline: Hey Mel! I started learning marketing yesterday at the office with Jon.';

test('extractEvent reads the tuple out of a transcript turn', () => {
  const event = extractEvent(TRANSCRIPT, { eventAt: null });
  assert.ok(event);
  assert.equal(event.speaker, 'Caroline');
  assert.deepEqual(event.participants, ['Caroline', 'Jon']);
  assert.deepEqual(event.mentions, ['Jon']);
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

test('Chinese dates, relative time and cued names become an event tuple', () => {
  const anchored = extractEvent('2023年5月8日和张三去北京开会', { eventAt: Date.UTC(2023, 4, 9) });
  assert.equal(anchored.whenKind, 'absolute');
  assert.equal(anchored.whenText, '2023年5月8日');
  assert.equal(new Date(anchored.whenAt).toISOString().slice(0, 10), '2023-05-08');
  assert.ok(anchored.participants.includes('张三'));

  const relative = extractEvent('昨天和李四一起吃饭', { eventAt: Date.UTC(2023, 4, 9) });
  assert.equal(relative.whenKind, 'relative');
  assert.equal(relative.whenText, '昨天');
  assert.equal(new Date(resolveRelativeDate(relative.whenAt, relative.whenText)).toISOString().slice(0, 10), '2023-05-08');
  assert.ok(relative.participants.includes('李四'));

  const today = extractEvent('今天和小王去公园', { eventAt: Date.UTC(2023, 4, 9) });
  assert.equal(today.whenText, '今天');
  assert.ok(today.participants.includes('小王'));
});

test('field labels and technical words are not participants', () => {
  const cases = [
    ['同步支持 task、skill 和 codex 三个入口', '步支持'],
    ['事件层是定位器，回答时回填原文', '定位器'],
    ['对照买家 masterUid 和目标 uid', '目标'],
    ['说明：本接口需要 requestId 和 token', '说明'],
    ['根因和解法如下', '解法'],
    ['路径的长度按 3 米计算', '路径'],
    ['时效为 24 小时', '时效'],
    ['计算书里写明了载荷', '计算书'],
  ];
  for (const [text, wrong] of cases) {
    const event = extractEvent(text);
    assert.ok(event);
    assert.equal(event.participants.includes(wrong), false, `${wrong} must not be a participant`);
  }
  const latin = extractEvent('Task Skill Name Keys Direction Collection Codex CloudBase');
  assert.ok(latin);
  for (const wrong of ['Task', 'Skill', 'Name', 'Keys', 'Direction', 'Collection', 'Codex', 'CloudBase']) {
    assert.equal(latin.participants.includes(wrong), false, `${wrong} must not be a participant`);
  }
});

test('Chinese city names are captured without an administrative suffix', () => {
  const event = extractEvent('昨天和李四去了北京，吃了烤鸭', { eventAt: Date.UTC(2023, 4, 9) });
  assert.equal(event.where, '北京');
  assert.ok(event.participants.includes('李四'));
});

test('Chinese event-type cues are classified', () => {
  assert.equal(extractEvent('今天上线了 4.9.3').type, 'achievement');
  assert.equal(extractEvent('v4.9.3 已发布').type, 'achievement');
  assert.equal(extractEvent('修复了登录问题').type, 'state_change');
  assert.equal(extractEvent('部署成功了').type, 'state_change');
  assert.equal(extractEvent('明天准备评审').type, 'plan');
  assert.equal(extractEvent('明天上线 4.9.4').type, 'plan');
  assert.equal(extractEvent('发布订阅消息的接口说明').type, 'action');
  assert.equal(extractEvent('暂缓上线决定').type, 'action');
  assert.equal(extractEvent('本季度目标未达成').type, 'action');
  const meeting = extractEvent('和张三开会讨论');
  assert.equal(meeting.type, 'social');
  assert.ok(meeting.participants.includes('张三'), 'a two-character verb must not swallow the name');
});

test('dotted and slashed dates are accepted as event dates', () => {
  for (const stamp of ['2026.12.01', '2026/12/01']) {
    const event = extractEvent(`${stamp} 发布 4.9.3`);
    assert.equal(event.whenKind, 'absolute');
    assert.equal(event.whenText, stamp);
    assert.equal(new Date(event.whenAt).toISOString().slice(0, 10), '2026-12-01');
  }
});

test('achievement wins over the generic "got" state-change verb', () => {
  const event = extractEvent('Caroline: I got a promotion yesterday.', { eventAt: Date.UTC(2023, 6, 9) });
  assert.equal(event.type, 'achievement');
});

test('unknown date stays unknown instead of borrowing the write clock', () => {
  const event = extractEvent('中午吃了牛肉面，加了两份牛肉，味道不错');
  assert.equal(event.whenAt, null);
  assert.equal(event.whenKind, 'none');
  assert.equal(event.type, 'action');
});

test('schema 23 creates the events table and writes one tuple per note', async () => {
  const app = await boot({ semantic: false });
  try {
    assert.equal(SCHEMA_VERSION, 23);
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
    assert.equal(found.hits[0].date, '2023-07-08');
    assert.equal(new Date(found.hits[0].anchorAt).toISOString().slice(0, 10), '2023-07-09');
    assert.equal(found.hits[0].resolvedAt != null, true);
    assert.equal(found.hits[0].ownerId, note.id);
    assert.ok(found.hits[0].what.includes('learning marketing'));

    // "yesterday" is resolved relative to the 9 July anchor: the event window
    // must find it on 8 July and not on the anchor day.
    const previousDay = await call(app, 'memory_search', {
      mode: 'events', timeRange: { from: '2023-07-08', to: '2023-07-08' }, scope: 'global',
    });
    assert.equal(previousDay.total, 1);
    assert.equal(previousDay.hits[0].date, '2023-07-08');
    const anchorDay = await call(app, 'memory_search', {
      mode: 'events', timeRange: { from: '2023-07-09', to: '2023-07-09' }, scope: 'global',
    });
    assert.equal(anchorDay.total, 0);
  } finally {
    await app.close?.();
  }
});

test('schema 23 migrates a v22 events table and backfills relative rows', async () => {
  const app = await boot({ semantic: false });
  try {
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: TRANSCRIPT, source: 'locomo:conv-26:D1:3',
    });
    const before = openStore();
    const original = before.db.prepare('SELECT when_at, when_text, resolved_at FROM events LIMIT 1').get();
    assert.ok(original);
    assert.ok(original.resolved_at != null, 'fresh schema 23 writes resolved_at');
    closeStore();

    const dbPath = path.join(app.home, 'memory', 'omni.db');
    const raw = new DatabaseSync(dbPath);
    raw.exec('DROP INDEX IF EXISTS events_resolved');
    raw.exec('ALTER TABLE events DROP COLUMN resolved_at');
    raw.prepare("UPDATE meta SET value = '22' WHERE key = 'schema_version'").run();
    raw.close();

    const reopened = openStore();
    const columns = reopened.db.prepare('PRAGMA table_info(events)').all();
    assert.ok(columns.some(column => column.name === 'resolved_at'), 'v23 adds resolved_at');
    const migrated = reopened.db.prepare('SELECT when_at, when_text, resolved_at FROM events LIMIT 1').get();
    assert.ok(migrated.resolved_at != null, 'v23 backfills relative rows');
    const expected = resolveRelativeDate(Number(migrated.when_at), migrated.when_text);
    assert.equal(Number(migrated.resolved_at), Number(expected));
    assert.equal(SCHEMA_VERSION, 23);
  } finally {
    closeStore();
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
    assert.deepEqual(hit.hits[0].participants, ['Melanie', 'Caroline']);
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

test('hybrid hydrates event hits, fills from ranked, and caps the budget', async () => {
  const app = await boot({ semantic: false });
  try {
    const tail = 'TAIL-MUST-SURVIVE-RENDER';
    const original = `[D2:2] 10 May, 2023 Melanie: I moved to Berlin in April with Caroline. ${'context '.repeat(80)}${tail}`;
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: original, source: 'locomo:conv-26:D2:2',
    });
    await call(app, 'memory_write', {
      kind: 'fact', scope: 'global', subject: 'Berlin', relation: 'trip', object: 'April 2023',
    });
    const found = await call(app, 'memory_search', {
      mode: 'hybrid', query: 'Berlin', scope: 'global', limit: 2,
    });
    assert.equal(found.mode, 'hybrid');
    assert.equal(found.hits.length, 2, 'budget is capped at limit');
    assert.equal(found.eventHits, 1);
    assert.equal(found.hydratedEventHits, 1);
    const event = found.hits.find(hit => hit.kind === 'event');
    assert.equal(event.text, original);
    assert.equal(event.hydrated, true);
    const identities = found.hits.map(hit => hit.ownerKind ? `${hit.ownerKind}#${hit.ownerId}` : `${hit.kind}#${hit.id}`);
    assert.equal(new Set(identities).size, identities.length, 'event and ranked hit are deduped by owner');
    assert.equal(found.citationOrder.length, found.hits.length, 'citation order covers the returned window');
    assert.ok(found.hits.every(hit => Number.isInteger(hit.citationRank)), 'every returned hybrid hit carries a citation rank');
    assert.deepEqual(found.citationOrder, found.hits.slice().sort((a, b) => a.citationRank - b.citationRank).map(hit => hit.ownerKind ? `${hit.ownerKind}#${hit.ownerId}` : `${hit.kind}#${hit.id}`));
    const rendered = await app.call('memory_search', {
      mode: 'hybrid', query: 'Berlin', scope: 'global', limit: 2,
    });
    assert.ok(rendered.text.includes(tail), 'hybrid render keeps hydrated text beyond the old 420-char cap');
    const factsOnly = await call(app, 'memory_search', {
      mode: 'hybrid', query: 'Berlin', scope: 'global', kind: 'fact', limit: 5,
    });
    assert.ok(factsOnly.hits.every(hit => hit.kind === 'fact'), 'kind filter still excludes event hits');
  } finally {
    await app.close?.();
  }
});

test('hybrid ranked order drives both answer context and citation order', () => {
  const eventA = { kind: 'event', id: 10, ownerKind: 'note', ownerId: 1, text: 'event one', hydrated: true };
  const eventOnly = { kind: 'event', id: 11, ownerKind: 'note', ownerId: 3, text: 'event three', hydrated: true };
  const rankedTwo = { kind: 'note', id: 2, source: 's2', text: 'ranked two' };
  const rankedOne = { kind: 'note', id: 1, source: 's1', text: 'ranked one' };
  const merged = mergeHybridHits([eventA, eventOnly], [rankedTwo, rankedOne], 10, 0);
  assert.equal(merged.total, 3);
  assert.deepEqual(merged.hits.map(hit => hit.text), ['ranked two', 'event one', 'event three'], 'answer order follows ranked position');
  assert.equal(merged.hits[0].citationRank, 1, 'ranked hit keeps rank');
  assert.equal(merged.hits[1].citationRank, 2, 'event hit inherits owner rank');
  assert.equal(merged.hits[2].citationRank, 3, 'event-only hit ranks after ranked evidence');
  assert.deepEqual(merged.citationOrder, ['note#2', 'note#1', 'note#3']);
  assert.deepEqual(merged.hits.map(hit => hit.ownerKind ? `${hit.ownerKind}#${hit.ownerId}` : `${hit.kind}#${hit.id}`), merged.citationOrder);

  const page = mergeHybridHits([eventA, eventOnly], [rankedTwo, rankedOne], 2, 1);
  assert.deepEqual(page.hits.map(hit => hit.text), ['ranked two', 'event three'], 'pagination keeps the event-first page membership, then sorts it');
  assert.deepEqual(page.citationOrder, ['note#2', 'note#3']);
});

test('participant facet is whole-name, so Ann does not match Anna', async () => {
  const app = await boot({ semantic: false });
  try {
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: 'Ann: I moved to Berlin.', source: 'locomo:conv-ann:D1:1',
    });
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: 'Anna: I moved to Paris.', source: 'locomo:conv-anna:D1:1',
    });
    const found = await call(app, 'memory_search', {
      mode: 'events', participants: ['Ann'], scope: 'global',
    });
    assert.equal(found.total, 1);
    assert.match(found.hits[0].what, /Berlin/);
  } finally {
    await app.close?.();
  }
});

test('events mode accepts a bare timeRange', async () => {
  const app = await boot({ semantic: false });
  try {
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: '五月去看了樱花，天气很好', eventAt: '2023-05-08',
    });
    const found = await call(app, 'memory_search', {
      mode: 'events', timeRange: { from: '2023-05-01', to: '2023-05-31' }, scope: 'global',
    });
    assert.equal(found.total, 1);
    assert.equal(found.hits[0].date, '2023-05-08');
  } finally {
    await app.close?.();
  }
});

test('event pool ranks matching rows before the date cutoff', async () => {
  const app = await boot({ semantic: false });
  try {
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: 'needle in a very old note', eventAt: '2023-01-01',
    });
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: 'new unrelated note one', eventAt: '2026-01-01',
    });
    await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: 'new unrelated note two', eventAt: '2026-01-02',
    });
    const s = openStore();
    const found = searchEvents(s.db, { terms: ['needle'], pool: 2 });
    assert.equal(found.hits.length, 1);
    assert.match(found.hits[0].what, /needle/);
  } finally {
    await app.close?.();
  }
});

test('the default 2,000-row pool still finds an old matching event', async () => {
  const app = await boot({ semantic: false });
  try {
    const s = openStore();
    const insert = s.db.prepare(`
      INSERT INTO events(ts, scope, kind, owner_id, what, when_at, when_kind, confidence)
      VALUES (?, 'global', 'note', ?, ?, ?, 'absolute', 0.8)
    `);
    s.db.exec('BEGIN');
    try {
      insert.run(Date.UTC(2023, 0, 1), 900001, 'needle in the oldest event', Date.UTC(2023, 0, 1));
      for (let i = 0; i < 2005; i += 1) {
        insert.run(Date.UTC(2026, 0, 1) + i, 900002 + i, `unrelated event ${i}`, Date.UTC(2026, 0, 1) + i);
      }
      s.db.exec('COMMIT');
    } catch (error) {
      s.db.exec('ROLLBACK');
      throw error;
    }
    const found = searchEvents(s.db, { terms: ['needle'] });
    assert.equal(found.hits.length, 1);
    assert.match(found.hits[0].what, /needle/);
  } finally {
    await app.close?.();
  }
});

test('rebuild replaces a stale event tuple instead of skipping it', async () => {
  const app = await boot({ semantic: false });
  try {
    const note = await call(app, 'memory_write', {
      kind: 'note', scope: 'global', text: TRANSCRIPT, source: 'locomo:conv-26:D1:3',
    });
    const s = openStore();
    s.db.prepare("UPDATE events SET participants = ? WHERE kind = 'note' AND owner_id = ?")
      .run(JSON.stringify(['Task']), note.id);
    const report = backfillEvents(s.db, { batch: 10, rebuild: true });
    assert.ok(report.notes >= 1);
    const row = s.db.prepare("SELECT participants FROM events WHERE kind = 'note' AND owner_id = ?").get(note.id);
    assert.deepEqual(JSON.parse(row.participants), ['Caroline', 'Jon']);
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
