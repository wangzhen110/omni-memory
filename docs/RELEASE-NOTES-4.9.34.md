# 全息记忆 4.9.34

发布日期：2026-12-09

4.9.34 是第九轮审查整改版，关闭 M18–M22，记录 M23；不改变 schema，不重写事实，不删除生产数据。

## 修复

- **发布门禁不再对受控删除失明（M18）**：`check-docs --release` 要求工作树没有 tracked 变更、没有受控删除、`docs` 没有未提交变更。4.9.33 遗留的 106 个历史文档删除已提交，作为 #13 收口。
- **关系别名写实（M19）**：`apply-relation-schema.mjs` 为每一行写入 canonical，包括 canonical 自身；生产库 29/29 `relations.aliases` 非空。「关联」组仍为零命中，审计会显式列出。
- **`link_entity` 拒绝噪声实体（M20）**：`canonical` 是版本号、路径、URL、指令句等非稳定实体时直接拒绝，不写 `entities`，也不写 `entity_aliases`。
- **关系审计三口径（M21）**：同时报告定义 canonical 数、命中数、零命中名单。当前定义 6、命中 5、零命中「关联」。
- **flag 证据源码断言（M22）**：`commitShaSource=flag` 时，source commit 到 evidence commit 的源码路径必须无 diff。
- **生产快照带时间戳（M23）**：证据 JSON 记录生产库计数与 `capturedAt`，避免完成报告与库状态相隔数小时后被当成矛盾。

## 升级说明

- 无 schema 迁移；数据库保持 schema 25。
- 生产库已执行一次关系别名回填：`scripts/apply-relation-schema.mjs --apply`，29 行更新。
- 本版不改变检索、写入、网关和安装器的外部行为；升级后可直接替换旧版。

## 验证

- Node 24 全量：753 tests / 753 pass / 0 fail / 0 cancelled / 0 skipped，`duration_ms 596206.9117`。
- 定向回归：关系 schema、实体质量、实体写入过滤、层审计 15/15。
- 生产库：facts 77（open 31）、edges 77（open 30）、entities 68、entity_aliases 9、relations 29、aliases 非空 29。
