# 4.9.35 第十轮审查整改记录

基准：4.9.34（tag `v4.9.34` → `ac41c97`）。审查报告日期 2026-12-09，累计 47 条，34 条已关闭、4 条部分修、7 条开放、2 条记录，P0/P1 为 0/0，新增 M24、M25。

## 复核结论

报告的核心事实可复现：生产库 `edges` 80 行、31 个不同 `rel`，`facts` 80 行、31 个不同 `relation`，`relations` 表当时 29 行；差集为「最终main」与「最新Release」，均不在 37 条别名也不在 `relations` 表，`audit-layers` 报「31 个写法中 29 个已映射，2 个未映射」。`entities` 69 行，rowid 168 为 `b7c2a13884f15b6f240578043e11f2436e0ee259`，原判 `object/noise=false`；`deadbeef` 也漏判。`lib/store.mjs` 的 `insertSnapshotMeta` 对 `meta.entities` 裸插，restore 路径没有 `isNoiseEntity` 守卫。

关系谓词归一在 4.9.34 回填后约一小时又出现 2 个新写法，说明只补别名、只在审计里报告，下一次摄入仍会漂移。提交号漏判说明原分类器只覆盖了部分十六进制形态，7 位短号与 40 位全号需要同一条规则。

## 逐项裁决

| 项 | 裁决 | 处理 |
|---|---|---|
| M24 关系谓词写入后继续漂移 | 做根修 | 补 2 条别名；`edges.rel` 在写入点 canonical 归一；restore 与 invalidation 兼容历史写法与 canonical；`audit:layers --strict` 未映射时非零退出 |
| M25 提交号未被判噪声 | 做 | 新增 7–40 位十六进制 commit 规则，`kind='commit'`、`noise=true`；保留 Release id 纯数字规则优先级 |
| M20 restore 可带回噪声实体与边 | 做 | `planImportEdges` 跳过噪声端点；`planImportMeta` 跳过噪声实体与别名；`insertSnapshotEdges` 写入前 canonical 化；`insertSnapshotMeta` 再设实体噪声守卫；`restoreFact` 兼容历史边 |

## 为什么否决三个替代方案

**只补别名 + 只报告**：4.9.34 已经补过一轮别名，回填后一小时又出现 2 个新写法。没有写入点归一，下一次摄入仍会产生新写法；审计只能事后发现，不能阻止漂移。

**把 `facts.relation` 全部 canonical 化**：会把 31 个具体谓词压成 6 个概念，改变 `single` 基数的失效语义。例如「当前版本」与「当前生产版本」被压成「版本」后，一个 subject 只能保留一个值，历史版本事实会被错误失效。本版保留 `facts.relation` 原写法，只把 `edges.rel` 作为图层的 canonical 索引。

**整体退休 `relations`/`edges` 关系层**：需要迁移 `relations`、审计查询、图检索、工具输出与测试，收益只是少一层小表；迁移成本与回归风险高于收益。`relations` 仍承载 `name/cardinality/aliases/updated_at`，是 durable predicate 与审计输入。

## 落地后的口径

- 历史写法：39 条；生产库活跃写法 31 条，31 条全部映射。
- canonical：定义 6 个，命中 5 个，零命中「关联」；零命中是死配置，不是错误映射，审计显式列出。
- `edges.rel`：从本版起写 canonical；旧边保留，读路径按别名组展开。
- `facts.relation`：保留用户原写法；`single` 失效语义不变。
- 噪声实体：commit 号与既有版本号、路径、URL、指令句一样在写入与恢复两侧过滤；历史行不删除。

## 未扩大改动

存量 #8 `store.mjs` 行数、#13 文档体量、#15、#16、M8 仍按观察处理；#7/M11/M17 仍为部分修。第十轮没有 P0/P1，4.9.35 不引入 schema 变更，不重写历史事实，不删除生产数据。
