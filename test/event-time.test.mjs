// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import assert from 'node:assert/strict';
import test from 'node:test';
import { boot } from './helpers.mjs';
import { localDateKey } from '../lib/time-range.mjs';

const call = async (app, name, args) => {
  const envelope = await app.call(name, args);
  return envelope?.value ?? envelope;
};

test('eventAt is stored and a time window finds only that period', async () => {
  const app = await boot({ semantic: false });
  try {
    const old = await call(app, 'memory_write', {
      kind: 'note',
      text: '吃了顿火锅，老板送了一盘毛肚',
      eventAt: '2023-05-08',
      scope: 'global',
    });
    const recent = await call(app, 'memory_write', {
      kind: 'note',
      text: '中午吃了牛肉面，加了两份牛肉',
      eventAt: '2026-11-20',
      scope: 'global',
    });
    assert.ok(old.id > 0 && recent.id > 0);

    const may = await call(app, 'memory_search', {
      mode: 'enumerate',
      timeRange: { from: '2023-05-01', to: '2023-05-31' },
      scope: 'global',
    });
    const ids = may.groups.flatMap(group => group.hits.map(hit => hit.id));
    assert.deepEqual(ids, [old.id]);
    assert.equal(may.mode, 'enumerate');
    assert.equal(may.timeRange.from, '2023-05-01');
    assert.equal(may.timeRange.to, '2023-05-31');

    const empty = await call(app, 'memory_search', {
      timeRange: { from: '2024-01-01', to: '2024-12-31' },
      scope: 'global',
    });
    assert.equal(empty.total, 0);
  } finally {
    await app.close?.();
  }
});

test('timeRange implies enumerate; mode=ranked still filters by event time', async () => {
  const app = await boot({ semantic: false });
  try {
    const note = await call(app, 'memory_write', {
      kind: 'note',
      text: '在山里露营，晚上烤了玉米',
      eventAt: '2023-08-14',
      scope: 'global',
    });
    const ranked = await call(app, 'memory_search', {
      query: '露营 玉米',
      mode: 'ranked',
      timeRange: { from: '2023-08-01', to: '2023-08-31' },
      scope: 'global',
      limit: 10,
    });
    assert.equal(ranked.mode, 'ranked');
    assert.deepEqual(ranked.hits.map(hit => hit.id), [note.id]);
    assert.equal(localDateKey(ranked.hits[0].at), '2023-08-14');

    const outside = await call(app, 'memory_search', {
      query: '露营 玉米',
      mode: 'ranked',
      timeRange: { from: '2026-01-01', to: '2026-01-31' },
      scope: 'global',
      limit: 10,
    });
    assert.equal(outside.hits.length, 0);
  } finally {
    await app.close?.();
  }
});

test('Chinese eventAt and Chinese timeRange dates are accepted', async () => {
  const app = await boot({ semantic: false });
  try {
    const note = await call(app, 'memory_write', {
      kind: 'note', text: '去看了樱花，天气很好', eventAt: '2023年5月8日', scope: 'global',
    });
    const may = await call(app, 'memory_search', {
      mode: 'enumerate',
      timeRange: { from: '2023年5月1日', to: '2023年5月31日' },
      scope: 'global',
    });
    assert.equal(may.total, 1);
    assert.equal(may.groups[0].hits[0].id, note.id);
  } finally {
    await app.close?.();
  }
});

test('a date inside the text is used when the host supplies no eventAt', async () => {
  const app = await boot({ semantic: false });
  try {
    const note = await call(app, 'memory_write', {
      kind: 'note',
      text: '1:56 pm on 8 May, 2023 Caroline: I went to a pottery class and loved it',
      scope: 'global',
    });
    const may = await call(app, 'memory_search', {
      mode: 'enumerate',
      timeRange: { from: '2023-05-01', to: '2023-05-31' },
      scope: 'global',
    });
    assert.deepEqual(may.groups.flatMap(group => group.hits.map(hit => hit.id)), [note.id]);
  } finally {
    await app.close?.();
  }
});

test('invalid dates and inverted windows are rejected instead of stored', async () => {
  const app = await boot({ semantic: false });
  try {
    await assert.rejects(
      () => app.call('memory_write', { kind: 'note', text: '随便写点有内容的东西', eventAt: '2023-02-31', scope: 'global' }),
      /eventAt/,
    );
    await assert.rejects(
      () => app.call('memory_write', { kind: 'note', text: '随便写点有内容的东西', eventAt: '昨天', scope: 'global' }),
      /eventAt/,
    );
    // Numeric epoch must use the same calendar range as date strings. The old
    // path only checked the widened millisecond bounds, so the two UTC edge
    // days (1899-12-31 and 2200-01-01) slipped through.
    for (const eventAt of [Date.UTC(1899, 11, 31), Date.UTC(2200, 0, 1)]) {
      await assert.rejects(
        () => app.call('memory_write', { kind: 'note', text: `边界外的时间戳 ${eventAt}`, eventAt, scope: 'global' }),
        /eventAt/,
      );
    }
    await assert.rejects(
      () => app.call('memory_search', { timeRange: { from: '2024-01-01', to: '2023-01-01' }, scope: 'global' }),
      /timeRange/,
    );
    await assert.rejects(
      () => app.call('memory_search', { mode: 'enumerate', scope: 'global' }),
      /timeRange/,
    );
  } finally {
    await app.close?.();
  }
});

test('enumerate groups by source and caps items per group', async () => {
  const app = await boot({ semantic: false });
  try {
    const first = [];
    for (let i = 0; i < 3; i += 1) {
      first.push(await call(app, 'memory_write', {
        kind: 'note',
        text: `五月第${i + 1}次去瑜伽课，老师换了动作`,
        eventAt: `2023-05-0${i + 1}`,
        source: `conv-a:D1:${i + 1}`,
        scope: 'global',
      }));
    }
    await call(app, 'memory_write', {
      kind: 'note',
      text: '六月去了陶艺工作坊，捏了个碗',
      eventAt: '2023-06-02',
      source: 'conv-a:D2:1',
      scope: 'global',
    });

    const grouped = await call(app, 'memory_search', {
      mode: 'enumerate',
      groupBy: 'source',
      timeRange: { from: '2023-05-01', to: '2023-05-31' },
      scope: 'global',
      limit: 2,
    });
    // Three items in one session with limit 2: two blocks of 2 and 1, never a
    // dropped tail.
    assert.equal(grouped.groupCount, 2);
    assert.equal(grouped.total, 3);
    assert.equal(grouped.groups[0].key, 'conv-a:D1#1');
    assert.equal(grouped.groups[0].count, 2);
    assert.equal(grouped.groups[0].hits.length, 2);
    assert.equal(grouped.groups[1].count, 1);
    const allIds = grouped.groups.flatMap(group => group.hits.map(hit => hit.id)).sort((a, b) => a - b);
    assert.deepEqual(allIds, first.map(note => note.id).sort((a, b) => a - b));

    const byDay = await call(app, 'memory_search', {
      mode: 'enumerate',
      groupBy: 'day',
      timeRange: { from: '2023-05-01', to: '2023-05-31' },
      scope: 'global',
      limit: 5,
    });
    assert.equal(byDay.groupCount, 3);
    assert.deepEqual(byDay.groups.map(group => group.key), ['2023-05-01', '2023-05-02', '2023-05-03']);
    assert.deepEqual(byDay.groups[0].hits.map(hit => hit.id), [first[0].id]);
  } finally {
    await app.close?.();
  }
});

test('a fact written with eventAt uses it as valid_from and is enumerable', async () => {
  const app = await boot({ semantic: false });
  try {
    const fact = await call(app, 'memory_write', {
      kind: 'fact',
      subject: 'Caroline',
      relation: 'attended',
      object: 'a pottery class',
      eventAt: '2023-05-08',
      scope: 'global',
    });
    const window = await call(app, 'memory_search', {
      mode: 'enumerate',
      kind: 'fact',
      timeRange: { from: '2023-05-01', to: '2023-05-31' },
      scope: 'global',
    });
    assert.equal(window.total, 1);
    const hit = window.groups[0].hits[0];
    assert.equal(hit.kind, 'fact');
    assert.equal(hit.id, fact.id);
    assert.equal(localDateKey(hit.at), '2023-05-08');
  } finally {
    await app.close?.();
  }
});

test('a note written twice keeps one row and the newest event time', async () => {
  const app = await boot({ semantic: false });
  try {
    const text = '这段结论要能被时间窗口找到，且重复写入不产生第二条';
    const first = await call(app, 'memory_write', { kind: 'note', text, eventAt: '2023-05-01', scope: 'global' });
    const second = await call(app, 'memory_write', { kind: 'note', text, eventAt: '2023-06-01', scope: 'global' });
    assert.equal(second.id, first.id);
    assert.equal(second.deduped, true);
    const june = await call(app, 'memory_search', {
      mode: 'enumerate',
      timeRange: { from: '2023-06-01', to: '2023-06-30' },
      scope: 'global',
    });
    assert.deepEqual(june.groups.flatMap(group => group.hits.map(hit => hit.id)), [first.id]);
  } finally {
    await app.close?.();
  }
});
