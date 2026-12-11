// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyEntity, entityKey, resolveEntityAlias, summarizeEntityQuality } from '../lib/entity-quality.mjs';
import { describeRelation, summarizeRelationSchema } from '../lib/relation-schema.mjs';
import { extractFactCandidate } from '../lib/shadow-facts.mjs';

test('entity classifier keeps object names and flags version/path noise', () => {
  assert.equal(classifyEntity('全息记忆').noise, false);
  assert.equal(classifyEntity('4.9.30').kind, 'version');
  assert.equal(classifyEntity('4.9.23（tag v4.9.23）').kind, 'version');
  assert.equal(classifyEntity('https://github.com/wangzhen110/omni-memory').kind, 'url');
  assert.equal(classifyEntity('D:\\xiangmu\\全息记忆').kind, 'path');
  assert.equal(classifyEntity('true').kind, 'boolean');
  assert.equal(classifyEntity('每次任务都要先查记忆。').kind, 'instruction');
  assert.equal(classifyEntity('b7c2a13884f15b6f240578043e11f2436e0ee259').kind, 'commit');
  assert.equal(classifyEntity('b7c2a13884f15b6f240578043e11f2436e0ee259').noise, true);
  assert.equal(classifyEntity('deadbeef').kind, 'commit');
  assert.equal(classifyEntity('cafebabe').kind, 'commit');
  assert.equal(classifyEntity('feedface').kind, 'commit');
  assert.equal(classifyEntity('deadbee').kind, 'commit');
  assert.equal(classifyEntity('DEADBEEF').kind, 'commit');
  assert.equal(classifyEntity('defaced').kind, 'object', 'hex-shaped English words are not commits');
  assert.equal(classifyEntity('defaced').noise, false);
  assert.equal(classifyEntity('effaced').kind, 'object');
  assert.equal(classifyEntity('acceded').kind, 'object');
  assert.equal(classifyEntity('473166884').kind, 'release', 'numeric release ids keep their own kind');
});

test('entity quality summary preserves every row and reports ratios', () => {
  const summary = summarizeEntityQuality(['全息记忆', '4.9.30', 'docs/REFERENCE.md', '萌宠成长记']);
  assert.equal(summary.total, 4);
  assert.equal(summary.kept, 2);
  assert.equal(summary.noise, 2);
  assert.equal(summary.byKind.object, 2);
});

test('alias resolution follows safe hops and stops on cycles', () => {
  const aliases = new Map([
    [entityKey('omni-memory'), '全息记忆'],
    [entityKey('omni'), 'omni-memory'],
    [entityKey('loop-a'), 'loop-b'],
    [entityKey('loop-b'), 'loop-a'],
  ]);
  assert.equal(resolveEntityAlias('omni', aliases), '全息记忆');
  assert.equal(resolveEntityAlias('unknown', aliases), 'unknown');
  assert.ok(['loop-a', 'loop-b'].includes(resolveEntityAlias('loop-a', aliases)));
});

test('relation registry classifies known predicates and leaves unknown names valid', () => {
  assert.equal(describeRelation('当前发布版本').category, 'version');
  assert.equal(describeRelation('代码位置').category, 'location');
  assert.equal(describeRelation('主机名').category, 'host');
  assert.equal(describeRelation('mystery predicate').known, false);
  const summary = summarizeRelationSchema(['当前发布版本', '代码位置', 'mystery predicate']);
  assert.equal(summary.total, 3);
  assert.equal(summary.known, 2);
  assert.equal(summary.coverage, 0.6667);
});

test('relation aliases collapse historical spellings into canonical predicates', () => {
  assert.equal(describeRelation('当前发布版本').canonical, '版本');
  assert.equal(describeRelation('version').canonical, '版本');
  assert.equal(describeRelation('4.9.30 Release').canonical, '版本');
  assert.equal(describeRelation('4.9.33 Release').canonical, '版本', 'future release labels map without editing the alias file');
  assert.equal(describeRelation('4.9.33').canonical, '版本', 'bare version labels map to the same predicate');
  assert.equal(describeRelation('仓库').canonical, '位置');
  assert.equal(describeRelation('最终main').canonical, '位置');
  assert.equal(describeRelation('最新Release').canonical, '版本');
  assert.equal(describeRelation('7788运行启动器').canonical, '主机');
  assert.equal(describeRelation('state').canonical, 'state', 'unknown names stay themselves');
  const summary = summarizeRelationSchema(['当前发布版本', 'version', '仓库', '主机名', 'mystery predicate']);
  assert.equal(summary.total, 5);
  assert.equal(summary.canonicalTotal, 6);
  assert.equal(summary.canonicalHitTotal, 3);
  assert.deepEqual(summary.zeroHitCanonicals, ['凭据', '属性', '关联']);
  assert.equal(summary.aliasCount, 4);
  assert.equal(summary.unmapped, 1);
});

test('shadow extraction accepts a possessive triple and rejects headings', () => {
  const good = extractFactCandidate('全息记忆的当前版本是 4.9.30');
  assert.deepEqual(
    { subject: good.subject, relation: good.relation, object: good.object },
    { subject: '全息记忆', relation: '当前版本', object: '4.9.30' },
  );
  assert.equal(extractFactCandidate('## 四、关键结论：这是一段标题'), null);
});
