# 4.9.34 第九轮审查整改记录

基准：4.9.33（tag `v4.9.33` → `33e00ab`）。审查报告日期 2026-12-09，累计 45 条，28 条已关闭、4 条部分修、10 条开放，P0/P1 为 0/0，新增 M18–M23。

## 复核结论

报告的核心事实可复现：`git ls-files -d` 106 条、`git status --porcelain` 107 条；生产库 `relations.aliases` 29/29 为 NULL、`cardinality` 29/29 为 `single`；`linkEntity()` 的 entities 写入未过滤 canonical；`canonicalTotal` 只统计命中项；4.9.33 证据 `commitShaSource=flag`。M23 的生产库计数漂移来自期间正常摄入一条事实，不是迁移损坏。

## 逐项裁决

| 项 | 裁决 | 处理 |
|---|---|---|
| M18 受控删除未被门禁发现 | 做 | 提交 106 个历史文档删除，作为 #13 收口；`check-docs --release` 增加 tracked 变更、受控删除、`docs` 脏树三条断言 |
| M19 `relations.aliases` 全空 | 做 | `apply-relation-schema.mjs` 改为所有行写 canonical；生产库执行 `--apply`，29/29 非空；保留 `relations` 表，不整体退休 |
| M20 `link_entity` 写噪声实体 | 做 | `linkEntity()` 写 entities/aliases 前调用 `isNoiseEntity(canonical)`；新增拒绝回归 |
| M21 canonical 口径混用 | 做 | 同时输出定义数 6、命中数 5、零命中「关联」；审计渲染与缺口文本同步 |
| M22 flag 证据可验证性下降 | 做 | `check-docs` 在 `commitShaSource=flag` 时断言 source commit 到 evidence commit 的源码 diff 为空 |
| M23 生产快照漂移 | 记录 | 4.9.34 证据 JSON 增加 `productionSnapshot.capturedAt` 与只读计数；不改运行逻辑 |

## 为什么保留 relations 表

`relations` 仍承载 `name/cardinality/aliases/updated_at`，是 `audit:layers` 的输入，也是关系谓词归一的 durable 层。整体退休需要迁移 `relations`、审计查询、工具输出与测试，收益只是少一张小表，风险高于收益。M19 选择把别名写实，而不是拆表。

## 为什么先提交 106 个删除

这些文件是 65 份历史完成报告、26 份历史发版汇总、12 份复核报告和 3 份其他归档。它们已由 4.9.33 及更早版本交付，git 历史完整保留；继续留在工作树会让 `check-docs` 的“全绿”掩盖受控文件消失。提交删除比恢复更符合 #13 的收口方向，也比让门禁长期失效更安全。

## 未扩大改动

存量 #8 `store.mjs` 行数、#13 文档体量、#15、#16、M8 仍按观察处理；#7/M11/M17 仍为部分修。第九轮没有 P0/P1，4.9.34 不引入 schema 变更，不重写历史事实，不删除生产数据。
