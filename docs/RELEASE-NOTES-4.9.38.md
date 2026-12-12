# 全息记忆 4.9.38 发版说明

日期：2026-12-12

## 重点

- **M35（P1）**：备份恢复的计划层现在和插入层使用同一套 active 口径。关闭过的事实、边，以及被 tombstone 的 note，都能从包含它们的快照恢复为 active；历史行保留，不删除。
- **M36（P3）**：`memory_import` 的 apply 返回实际写入数，不再把计划数组长度当写入数。别名写法与既有 canonical active 行冲突时，dry-run 和 apply 都返回 0，避免“成功导入但没写”。
- **M37（P3）**：不改 schema。`版本` 保持 single canonical，发版只写一条 `当前发布版本` fact，Release URL/id/资产/证据写 note；约定已写入发版清单和关系 schema 文档。

## 升级

- 无 schema 变更，无需迁移生产库。
- 直接覆盖安装后，`doctor`、`audit:layers --strict` 与既有 7788 服务按原方式运行。
- Windows/Linux/macOS 安装包与 Release 资产见 GitHub Release `v4.9.38`。

## 验证

- 新增 `test/review-4.9.38.test.mjs` 5 例：关闭 fact/edge/note 后恢复、别名同对象 dry-run/apply、插入函数实际计数；修复前 5/5 失败，修复后 5/5 通过。
- 全量测试、Node22/24 双跑、云主机与生产库验证结果见 `docs/COMPLETION-4.9.38-2026-12-12.md` 与 `docs/evidence/4.9.38*`。
