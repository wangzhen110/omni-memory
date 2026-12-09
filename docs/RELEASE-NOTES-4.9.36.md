# 全息记忆 4.9.36

发布日期：2026-12-09

4.9.36 是第十一轮审查整改版，关闭 M26、M27，并把 M28/M29 从“口头指标”变成可复现的脚本证据；不新增 schema，不重写历史事实，不删除生产数据。

## 修复

- **恢复查重口径（M26）**：`planImportEdges` 同时用历史写法与 canonical 查重，并在计划内按 canonical 三元组去重；旧快照恢复不会因为库内已有 canonical 行而重复建边。修复与同文件 `restoreFact` 的 `rel IN (?, ?)` 口径对齐。
- **commit 误伤（M27）**：40 位全号保持宽匹配；7–39 位缩写必须含数字、大小写混合，或为约定的 `deadbeef` 占位符。`defaced`、`effaced`、`acceded` 等十六进制形态英文词不再被静默移出对象图；Release id 与版本号优先级不变。
- **库内归一指标（M29）**：`audit:layers` 新增 `edges.rel` 的 canonical 行数、历史别名行数、未登记行数；字典覆盖率与库内归一率分开展示。`--strict` 对未登记边谓词非零退出，历史别名不会被误判为错误。
- **数字证据（M28）**：定向回归直接引用 `node --test` 的 `# tests` 行；生产库快照由 `audit-layers --json` 生成并归档，不再手抄。
- **检索版本比较读放大（验证期）**：`finalizeHits` 原来每命中一次就重读 `package.json`；改为每个结果集读一次当前版本。云主机网络盘上 p95 从约 700ms 回到约 20ms，避免检索延迟被文件系统放大。

## 升级说明

- 无 schema 迁移；数据库保持 schema 25。
- 生产库 `edges.rel` 仍是迁移期状态：0/80 canonical、80 行历史别名、0 行未登记；这是迁移进度，不是错误。新边写入后该数字会自然上升。
- 不改变检索、写入、网关和安装器的外部接口。

## 验证

- 定向回归：`entity-quality`、`entity-write-filter`、`backup-edge`、`layer-audit`、`fact-writeback` 共 26/26。
- Node 24 与 Node 22 全量各 758/758；云主机 Node 22.23.4 结果见完成报告。
- 生产库：schema 25；facts 80（open 32）、edges 80（open 32）、entities 69、relations 31；字典覆盖 31/31，库内归一 0/80，未登记 0；`audit:layers --strict` exit 0。
- Windows/Linux/macOS 三平台包与签名边界见发版汇总。
