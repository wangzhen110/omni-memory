# 全息记忆 4.9.35

发布日期：2026-12-09

4.9.35 是第十轮审查整改版，关闭 M24、M25 与 M20 残留；不新增 schema，不重写历史事实，不删除生产数据。

## 修复

- **关系谓词写入归一（M24）**：关系别名从 37 条补到 39 条，新增「最终main」与「最新Release」。`edges.rel` 在边写入点归一为 canonical，`facts.relation` 保留用户原写法；图检索按别名组回查事实，恢复与失效路径同时接受历史写法与 canonical。`audit:layers --strict` 在存在未映射谓词时非零退出，把归一从一次性回填变成写入期不变量。
- **提交号噪声分类（M25）**：实体质量新增 7–40 位十六进制 commit 规则，`kind=commit`、`noise=true`，排在 Release id 纯数字规则之后、版本规则之前。`b7c2a138...` 这类提交号不再进入图谱种子。
- **备份恢复噪声守卫（M20 残留）**：`/restore` 在实体、别名、边计划与插入点过滤噪声，历史噪声不会被一次恢复原样带回。

## 升级说明

- 无 schema 迁移；数据库保持 schema 25。
- 生产库已执行一次关系别名回填：`scripts/apply-relation-schema.mjs --apply`，31 个写法全部映射。
- `edges.rel` 从现在起写 canonical；旧边仍可读，图检索按别名组展开，不需要一次性重写历史边。
- 不改变检索、写入、网关和安装器的外部接口。

## 验证

- Node 24 全量：756 tests / 756 pass / 0 fail / 0 cancelled / 0 skipped，`duration_ms 589366.9957`。
- Node 22 全量：756 tests / 756 pass / 0 fail / 0 cancelled / 0 skipped，`duration_ms 515030.0089`。
- 云主机 Node 22.23.4：756 tests / 749 pass / 0 fail / 7 skipped，`duration_ms 121431.514766`；7 条为平台限定。
- 生产库：schema 25；facts 80（open 32）、edges 80（open 32）、entities 69、relations 31；31 个写法全部映射，`audit:layers --strict` exit 0。
- strict 失败夹具：插入一条未登记谓词后 exit 1，报 `1 unmapped`。
