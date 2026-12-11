# 全息记忆 4.9.37 整改记录（第十二轮）

日期：2026-12-11
对象：4.9.36（tag `v4.9.36`，源码提交 `8e050257fe60374a6a69734a1cbceaa5f6a7c6b8`，HEAD `532d515`）
报告：第十二轮《全息记忆 4.9.36 复核报告》

## 一、复核事实

### M30 · facts / edges 缺少活动 canonical 三元组唯一约束

报告称 facts 85 行只有 75 个唯一三元组、edges 85 行只有 74 个，并给出 5 组重复，其中 `全息记忆 · 仓库 = dsh-omni-memory` 4 份、`代码位置` 4 份、`接口手册` 4 份、`买卖好友 AppID` 2 份、`版本=4.9.36` 2 份。

生产库实测需要先纠正口径：

- facts 85 行、open 32；按 raw 三元组分组，重复为 3 组 12 行；按 canonical 三元组分组，重复为 4 组 14 行；edges 重复为 4 组 14 行。
- 除 `81/82` 外，这些行都已有 `valid_to`，是同一三元组在不同时间段的历史有效期区间，不是并发重复。
- 报告说 `仓库 4 份全部 valid_to IS NULL` 与实测不符：`dsh-omni-memory` 的 fact 2/5/9 已关闭，fact 12 也在 `1795569919391` 关闭；当前仓库地址 `https://github.com/wangzhen110/omni-memory` 是 fact 24（位置组），仍 open。
- 真正 active 的重复只有一组：fact 81 `当前发布版本=4.9.36` 与 fact 82 `当前版本=4.9.36`，归一后都是 `版本 -> 4.9.36`；对应 edge 81/82 也是唯一一组 active 重复边。

底层风险成立：facts / edges 没有唯一约束，写入路径按 raw relation 查重，两个历史写法可以各写一行。但不能按报告的 10+11 行直接删除历史行，否则会破坏双时态历史。

### M31 · relations 没有 canonical 行，canonical cardinality 没有承载物

复核成立：`relations` 31 行，`canonicalRelationRows=[]`，没有任何 canonical 行；`orphanEdgeRows=5`，ids 81/82/83（版本）、84/85（位置），其中 84 已关闭，81/82/83/85 open。`SELECT * FROM relations WHERE name='版本'` 无行。`relationCardinality()` / `setRelationCardinality()` 仍按 raw name 查写 `relations`，canonical 谓词的 cardinality 没有承载物。

没有采用“relations 只存 6 个 canonical”方案：保留历史写法行和用户自定义关系行，额外补 6 个 canonical 行。原因是 `喜欢` 这类用户自定义关系需要自己的 cardinality，`位置`/`属性` 等 canonical 是“类别”而不是单一谓词，收缩会丢失合法事实和配置。

### M32 · cardinality='single' 从未真正执行

核心问题成立，但报告“所有 canonical 都按 single”会误删合法事实。`canonicalOpenGroups >1` 共 6 组：

- `全息记忆 || 版本`：7 条，fact ids 52、64、72、74、81、82、83；对象分别为 4.8.1、4.9.22、473134204、473166884、4.9.36、4.9.36、v4.9.36 URL。
- `全息记忆 || 位置`：5 条，ids 11、13、19、24、85。
- `全息记忆 || 属性`：3 条，ids 21、27、39。
- `萌宠成长记 || 属性`：2 条，ids 35、58。
- `萌宠成长记 || 版本`：3 条，ids 49、54、57，对象 v0.16.24、v0.16.27、v0.16.32。
- `全息记忆事件层 || 属性`：2 条，ids 59、60。

根因在 `lib/tool-definitions.mjs:339-391`：`current` 查询使用 `subject=? AND relation=?`，只匹配 raw relation；写入 `当前版本` 时看不到 `当前发布版本` 的 open 值，因此两个别名可以同时保持 open。`insertSnapshotFacts`、`restoreMemory` 也只按 raw relation 做 single 检查。

裁决：只对真正的同义谓词组 `版本` 做跨别名 single；`位置`、`属性`、`主机`、`凭据`、`关联` 是类别组，按 multi 处理，具体写法自己的行仍保留 single。若把所有 canonical 都按 single，会关闭 `代码位置`/`仓库`/`接口手册`/`项目身份文件`/`最终main` 五条合法位置事实，以及三条不同属性事实，因此不采用。

### M33 · commit 白名单只放行 deadbeef

复核成立。旧规则下 `cafebabe`、`feedface`、`deadbee` 被判 object，`DEADBEEF` 反而判 commit。4.9.37 改为：7–11 位纯字母十六进制归入 commit，再用小排除表处理 `defaced`、`effaced`、`acceded`、`cabbaged` 等真实英文词；更长缩写仍要求含数字或大小写混合；40 位全号保持宽匹配。

### M34 · facts open 33/32 差异

已解释，不需要含糊处理。fact 84 `最终main=e28c1fb` 的 `valid_to=1796810101071`，与 fact 85 `最终main=532d515` 的 `valid_from=1796810101071` 完全相等。fact 84 是在写入 fact 85 时被同一 raw relation 的 single 逻辑正常关闭的，不是采集误差，也不是未知失效。

## 二、裁决

| 项 | 裁决 | 理由 |
|---|---|---|
| M30 | 做 | 活动重复是真实并发/别名写入风险；用 canonical 部分唯一索引兜底，历史行保留 |
| M31 | 做（补行，不收缩） | canonical cardinality 需要承载物；收缩 relations 会丢用户自定义关系与类别语义 |
| M32 | 做（部分采纳） | `版本` 组必须跨别名单值；类别组按 multi 才不误删合法位置/属性事实 |
| M33 | 做 | 结构化规则可回归，英文词排除表只处理已知短词 |
| M34 | 记录，关闭 | 时间戳完全衔接，已有 single 关闭解释，不再追查不存在的采集误差 |

## 三、否决的替代方案

- M30 按报告直接删除 10+11 行重复：会删掉已关闭的历史有效期区间，破坏双时态；改为只关闭 active 重复。
- M31 只补 6 个 canonical、把 relations 收缩成 6 行：会丢失 `喜欢` 等用户自定义关系和具体谓词的 cardinality；改为保留 31 行并补 6 行。
- M32 所有 canonical 都按 single：会关闭 5 条合法位置事实和 3 条不同属性事实；改为只对 `版本` 组 single。
- M33 维护纯十六进制英文词黑名单：词表永远补不全；改为 7–11 位纯字母规则加 4 个已知真实词排除。
- M34 继续按“采集时点不同”追查：时间戳已证明是写入关闭，不再扩大排查范围。

## 四、数据影响

隔离生产库副本迁移结果：

```json
{
  "schema": "26",
  "relations": 37,
  "canonical": 6,
  "facts": 85,
  "factsOpen": 24,
  "edges": 85,
  "edgesOpen": 24,
  "uniqueFacts": 1,
  "uniqueEdges": 1
}
```

active facts 从 32 降到 24，active edges 从 32 降到 24。关闭的旧版本包括 `生产版本 4.8.1`、`当前生产版本 4.9.22`、`4.9.29 Release`、`4.9.30 Release`、`当前发布版本 4.9.36`、`当前版本 4.9.36`、萌宠 `version v0.16.24`、`当前版本 v0.16.27`。这些行保留为历史，未删除；这是语义收敛，不是数据丢失。

迁移后 `canonicalOpenGroups` 只剩：

- `全息记忆 || 位置`：5 条（11、13、19、24、85）。
- `全息记忆 || 属性`：3 条（21、27、39）。
- `萌宠成长记 || 属性`：2 条（35、58）。
- `全息记忆事件层 || 属性`：2 条（59、60）。

版本组已收敛为单条 active；fact 83（`最新Release = v4.9.36 URL`）保持 active。fact 81/82 两条都被关闭，edges 81/82 也关闭；fact 84/85 的时间戳衔接未受迁移影响。

## 五、边界

- 4.9.37 有 schema 迁移，25 → 26；迁移前必须备份生产库。
- `位置`/`属性`/`关联` 类别组不做跨别名 single；该裁决已写入 `docs/RELATION-SCHEMA.md`，避免下一轮审计按“所有 canonical 都 single”重复提出。
- facts/edges canonical 唯一索引与实体合并的冲突已在 `linkEntity` 中加入逐行 UNIQUE 回退，并由 `review-4.9.37` 的合并冲突回归覆盖；仍需全量测试确认其他更新路径。
- `#8` store 单文件、`#13` docs 体量、`#15` lastSearchProfile、`#16` launcher 双错误契约、`#18` i18n、`M8` 归档 TAP shardCount、`#7`/`M17` 部分修未纳入本轮。
