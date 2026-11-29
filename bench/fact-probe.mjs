// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * 架构验证：区间枚举 vs 现在的时间无关检索。
 *
 * 目的不是跑分，是回答一个具体问题——“三年前我吃过什么”这类题，
 * 现在这套 top-k 检索是不是结构性做不到？
 *
 * 实验 1（架构归因）在同一份真实语料上比三种取数方式：
 *   A 现状：memory_search 直接取（候选池上限 60，时间只做 recency 加分）
 *   B 折中：同样先拿 60 条，再按事件日期过滤
 *   C 目标：按事件日期区间过滤 + 区间内全枚举
 * 指标是“区间内应得事件”的覆盖率，gold 用可复现规则定义（区间 + 活动词表）。
 *
 * 实验 2（可行性）验证抽取器能否把带日期的原话压成
 *   (valid_from, subject, relation, object) 四元组。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { boot } from '../test/helpers.mjs';
import { DEFAULT_DATA, readDataset, writeCorpus } from './locomo-lib.mjs';

const option = (name, fallback = '') => {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : fallback;
};

const DATA = path.resolve(option('--data', DEFAULT_DATA));
const SAMPLE = Number(option('--sample', 0));
const OUT = option('--out', '');
const SEMANTIC = option('--semantic', '1') !== '0';
const EXTRACT = option('--extract', '1') !== '0';
const EXTRACT_N = Number(option('--extract-n', 24));

const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];

/** "1:56 pm on 8 May, 2023" → UTC 毫秒；解析不出返回 null。 */
function parseDate(text) {
  const m = /(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})/.exec(String(text ?? ''));
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase());
  if (month < 0) return null;
  return Date.UTC(Number(m[3]), month, Number(m[1]));
}

const iso = ms => (ms == null ? null : new Date(ms).toISOString().slice(0, 10));

/** 活动类词表：用可复现的规则定义 gold，而不是人工标注。 */
const ACTIVITY_WORDS = [
  'yoga','pottery','painting','camping','swimming','hiking','running','concert','festival',
  'museum','movie','dinner','party','book club','volunteer','church','beach','class','workshop',
  'gym','walk','trip','travel','game','show','exhibition','bake','cook','dance','sing','paint',
  'climb','bike','picnic','brunch','coffee','meetup','support group','protest','market',
];

function activityHits(text) {
  const lower = String(text ?? '').toLowerCase();
  return ACTIVITY_WORDS.filter(word => lower.includes(word));
}

/** 会话 → 日期；dia_id（D1:3）→ 会话序号。 */
function indexSample(sample) {
  const conversation = sample.conversation;
  const sessionKeys = Object.keys(conversation)
    .filter(key => /^session_\d+$/.test(key))
    .sort((a, b) => Number(a.slice(8)) - Number(b.slice(8)));
  const sessionDate = new Map();
  const sessionOfDia = new Map();
  const turns = [];
  for (const key of sessionKeys) {
    const ordinal = Number(key.slice(8));
    const dateMs = parseDate(conversation[`${key}_date_time`]);
    sessionDate.set(ordinal, dateMs);
    for (const turn of conversation[key] ?? []) {
      if (!turn?.dia_id) continue;
      sessionOfDia.set(String(turn.dia_id), ordinal);
      turns.push({
        dia: String(turn.dia_id),
        session: ordinal,
        dateMs,
        speaker: turn.speaker ?? '',
        text: String(turn.text ?? ''),
      });
    }
  }
  return { sessionKeys, sessionDate, sessionOfDia, turns };
}

async function searchPaged(app, query, scope, { pages = 2, pageSize = 30 } = {}) {
  const hits = [];
  const seen = new Set();
  for (let page = 0; page < pages; page += 1) {
    const envelope = await app.call('memory_search', {
      query,
      scope,
      limit: pageSize,
      offset: page * pageSize,
    });
    const result = envelope?.value ?? envelope;
    const rows = result?.hits ?? [];
    if (!rows.length) break;
    for (const hit of rows) {
      const key = `${hit.source ?? ''}|${String(hit.text ?? '').slice(0, 60)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(hit);
    }
  }
  return hits;
}

function diaOfSource(source) {
  const m = /:([Dd]\d+:\d+)/.exec(String(source ?? ''));
  return m ? m[1] : null;
}

async function llmExtract(line, dated) {
  const body = {
    model: process.env.OMNI_QA_MODEL || 'gpt-6.2-sol',
    temperature: 0,
    messages: [
      {
        role: 'system',
        content:
          'Extract exactly one atomic fact from a dated diary line. Answer with JSON only, no code fence: ' +
          '{"valid_from":"YYYY-MM-DD","subject":"who","relation":"verb phrase","object":"what"}. ' +
          'Use the date given by the line header as valid_from. Keep subject and object short noun phrases.',
      },
      { role: 'user', content: line },
    ],
  };
  const res = await fetch(`${(process.env.OMNI_QA_BASE_URL || '').replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.OMNI_QA_API_KEY ?? ''}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`llm ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const raw = String(data?.choices?.[0]?.message?.content ?? '').trim();
  const json = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const parsed = JSON.parse(json);
  return { raw, parsed, expected: dated };
}

const main = async () => {
  const data = readDataset(DATA);
  const sample = data[SAMPLE];
  const sampleId = String(sample.sample_id ?? `sample${SAMPLE}`);
  const scope = `proj:locomo#${sampleId}`;
  const { sessionDate, turns } = indexSample(sample);
  const dates = [...sessionDate.values()].filter(Boolean).sort((a, b) => a - b);

  console.log(`sample ${sampleId} · ${turns.length} turns · ${sessionDate.size} sessions`);
  console.log(`date span ${iso(dates[0])} .. ${iso(dates.at(-1))}`);

  const app = await boot({ semantic: SEMANTIC });
  await app.call('memory_profile');
  const { notes } = await writeCorpus(app, [sample], { granularity: 'turn', contextWindow: 0 });
  console.log(`indexed ${notes} notes (semantic=${SEMANTIC})`);

  // 三个区间：按月切，避开边界会话的歧义。
  const intervals = [
    { name: '2023-05', from: Date.UTC(2023, 4, 1), to: Date.UTC(2023, 5, 1), label: 'May 2023' },
    { name: '2023-06..07', from: Date.UTC(2023, 5, 1), to: Date.UTC(2023, 7, 1), label: 'June and July 2023' },
    { name: '2023-08..10', from: Date.UTC(2023, 7, 1), to: Date.UTC(2023, 10, 1), label: 'from August to October 2023' },
  ];

  const results = [];
  for (const interval of intervals) {
    const inRange = turns.filter(t => t.dateMs != null && t.dateMs >= interval.from && t.dateMs < interval.to);
    const gold = inRange.filter(t => activityHits(t.text).length);
    const goldDias = new Set(gold.map(t => t.dia));

    const query = `What activities did Caroline take part in in ${interval.label}?`;
    const hitsA = await searchPaged(app, query, scope, { pages: 2, pageSize: 30 });
    const diasA = new Set(hitsA.map(h => diaOfSource(h.source)).filter(Boolean));
    const coverA = [...goldDias].filter(d => diasA.has(d));

    const hitsB = hitsA.filter(h => {
      const dia = diaOfSource(h.source);
      const turn = turns.find(t => t.dia === dia);
      return turn && turn.dateMs != null && turn.dateMs >= interval.from && turn.dateMs < interval.to;
    });
    const diasB = new Set(hitsB.map(h => diaOfSource(h.source)).filter(Boolean));
    const coverB = [...goldDias].filter(d => diasB.has(d));

    // D: the shipped enumerate path, through the real tool contract.
    const enumEnvelope = await app.call('memory_search', {
      mode: 'enumerate',
      timeRange: { from: iso(interval.from), to: iso(interval.to - 86_400_000) },
      scope,
      limit: 30,
    });
    const enumValue = enumEnvelope?.value ?? enumEnvelope;
    const diasD = new Set((enumValue.groups ?? [])
      .flatMap(group => group.hits)
      .map(h => diaOfSource(h.source))
      .filter(Boolean));
    const coverD = [...goldDias].filter(d => diasD.has(d));

    // D2: same shipped path, paged by day until the window is exhausted. This is
    // the operating recipe for a wide window: narrow groups, then page.
    const diasD2 = new Set();
    let pages = 0;
    for (let pageOffset = 0; pageOffset <= 96; pageOffset += 12) {
      const envelope = await app.call('memory_search', {
        mode: 'enumerate',
        groupBy: 'day',
        timeRange: { from: iso(interval.from), to: iso(interval.to - 86_400_000) },
        scope,
        limit: 30,
        offset: pageOffset,
      });
      const value = envelope?.value ?? envelope;
      pages += 1;
      for (const group of value.groups ?? []) {
        for (const hit of group.hits) {
          const dia = diaOfSource(hit.source);
          if (dia) diasD2.add(dia);
        }
      }
      if (!value.truncated) break;
    }
    const coverD2 = [...goldDias].filter(d => diasD2.has(d));

    const sessionsInRange = new Set(inRange.map(t => t.session)).size;
    results.push({
      interval: interval.name,
      sessionsInRange,
      label: interval.label,
      turnsInRange: inRange.length,
      goldSize: goldDias.size,
      goldDias: [...goldDias],
      a: { returned: hitsA.length, inRange: hitsA.filter(h => {
        const dia = diaOfSource(h.source);
        const turn = turns.find(t => t.dia === dia);
        return turn && turn.dateMs != null && turn.dateMs >= interval.from && turn.dateMs < interval.to;
      }).length, covered: coverA.length, missing: [...goldDias].filter(d => !diasA.has(d)) },
      b: { returned: hitsB.length, covered: coverB.length },
      c: { returned: inRange.length, covered: goldDias.size, groups: sessionsInRange },
      d: {
        returned: Number(enumValue.total ?? 0),
        groups: Number(enumValue.groupCount ?? 0),
        covered: coverD.length,
        missing: [...goldDias].filter(d => !diasD.has(d)),
      },
      d2: { pages, covered: coverD2.length, missing: [...goldDias].filter(d => !diasD2.has(d)) },
    });

    console.log(
      `\n[${interval.name}] inRange=${inRange.length} gold=${goldDias.size}\n` +
      `  A 现状     返回 ${hitsA.length} 条，其中落在区间内 ${results.at(-1).a.inRange} 条，覆盖 ${coverA.length}/${goldDias.size}\n` +
      `  B 60 条再过滤 返回 ${hitsB.length} 条，覆盖 ${coverB.length}/${goldDias.size}\n` +
      `  D 线上枚举  返回 ${enumValue.total} 条 / ${enumValue.groupCount} 组，覆盖 ${coverD.length}/${goldDias.size}\n` +
      `  D2 线上枚举+分页 ${pages} 次调用，覆盖 ${coverD2.length}/${goldDias.size}\n` +
      `  C 数据集上限 返回 ${inRange.length} 条（${sessionsInRange} 个会话可分组），覆盖 ${goldDias.size}/${goldDias.size}`,
    );
  }

  let extraction = null;
  if (EXTRACT) {
    const withDate = turns.filter(t => t.dateMs != null && t.text.length > 40);
    const activity = withDate.filter(t => activityHits(t.text).length);
    const plain = withDate.filter(t => !activityHits(t.text).length);
    const pick = [];
    for (let i = 0; i < EXTRACT_N; i += 1) {
      const source = i % 2 === 0 ? activity : plain;
      const item = source[Math.floor(i / 2) % Math.max(1, source.length)];
      if (item && !pick.includes(item)) pick.push(item);
    }
    const rows = [];
    for (const turn of pick) {
      const line = `[${iso(turn.dateMs)}] ${turn.speaker}: ${turn.text}`;
      try {
        const { parsed, raw } = await llmExtract(line, iso(turn.dateMs));
        const dateOk = String(parsed.valid_from ?? '') === iso(turn.dateMs);
        const complete = ['valid_from', 'subject', 'relation', 'object']
          .every(key => String(parsed[key] ?? '').trim().length > 0);
        rows.push({ dia: turn.dia, expected: iso(turn.dateMs), parsed, dateOk, complete, raw: raw.slice(0, 200) });
      } catch (error) {
        rows.push({ dia: turn.dia, expected: iso(turn.dateMs), error: String(error.message ?? error) });
      }
    }
    const ok = rows.filter(r => r.dateOk).length;
    const full = rows.filter(r => r.complete).length;
    extraction = {
      attempted: rows.length,
      dateCorrect: ok,
      complete: full,
      dateAccuracy: rows.length ? Number((ok / rows.length).toFixed(3)) : 0,
      completeRate: rows.length ? Number((full / rows.length).toFixed(3)) : 0,
      failures: rows.filter(r => r.error || !r.dateOk).slice(0, 6),
      sample: rows.filter(r => r.parsed).slice(0, 6),
    };
    console.log(
      `\n[抽取] ${rows.length} 条 · 日期正确 ${ok} · 四元组完整 ${full} ` +
      `(${extraction.dateAccuracy} / ${extraction.completeRate})`,
    );
  }

  const report = {
    generatedAt: new Date().toISOString(),
    dataPath: DATA,
    sample: sampleId,
    semantic: SEMANTIC,
    corpus: { turns: turns.length, sessions: sessionDate.size, notes },
    intervals: results,
    extraction,
  };
  if (OUT) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`\nreport → ${OUT}`);
  }
  await app.close?.();
};

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
