# 全息记忆 4.9.35 完成报告

日期：2026-12-09
基准：4.9.34（`ac41c97`）
源码提交：`e6501a75e4e45b8cac12ee6b5434aa8fd4280afd`
证据提交：`687d2f1`（`docs/evidence/4.9.35.json` 的唯一一次提交）

## 范围

第十轮审查报告统计 47 条累计、34 已关闭、4 部分修、7 开放、2 记录，P0/P1 为 0/0，新增 M24、M25。4.9.35 关闭 M24、M25 与 M20 残留；不新增 schema 迁移，不重写历史事实，不删除生产数据。

## 代码改动

- `lib/relation-aliases.json`：「位置」增加「最终main」，「版本」增加「最新Release」，历史写法 37 → 39 条。
- `lib/entity-quality.mjs`：新增 `COMMIT_RE=/^[0-9a-f]{7,40}$/i` 与 `KIND.COMMIT='commit'`，在 release id 后、version 前判定，reason 为 `git commit hash`。
- `lib/tool-definitions.mjs`：`insertFact` 保持 `facts.relation` 为用户原写法，边写入 `canonicalRelationName(relation)`；事实失效时边更新同时匹配原写法与 canonical。
- `lib/store.mjs`：`planImportEdges` 跳过噪声端点并计入 `stats.skipped`；`planImportMeta` 跳过噪声实体和别名；`insertSnapshotEdges` 写入前 canonical 化；`insertSnapshotMeta` 对实体再加噪声守卫；`restoreFact` 用 canonical 查边并兼容历史边，缺失时插入 canonical 边。
- `lib/layer-audit.mjs`：新增 `auditStrictViolations(report)`，只对 `relation.unmapped > 0` 报 `relation predicates are not canonical: N unmapped of M`。
- `scripts/audit-layers.mjs`：新增 `--strict`，有违规时输出到 stderr 并 `process.exitCode=1`。
- `lib/relation-schema.mjs`：新增 `relationNamesForCanonical(name)`，由 `relation-aliases.json` 构建别名组。
- `lib/fact-writeback.mjs`：写回后查边同时接受原写法和 canonical。
- `lib/search.mjs`：图检索从 canonical edge 回查事实时，用别名组展开全部写法，避免 `rel='版本'` 找不到 `facts.relation='当前版本'`。
- 测试：`entity-quality` 增加 commit 分类与 canonical 断言；`entity-write-filter` 新增 commit 不入实体、fact 保留原写法、edge 写 `位置` 回归；`backup-edge` 新增 restore 丢弃噪声实体/别名/边；`layer-audit` 新增 strict 回归；`fact-writeback` 的边断言改为 canonical `版本`。
- 版本：`package.json` / `package-lock.json` → 4.9.35；README、DESIGN、CHANGELOG、RELATION-SCHEMA 同步。

## 测试证据

归档 TAP：`docs/evidence/4.9.35-tap.txt`，157,986 bytes，sha256 `7970e54c3657432f408f70c37b6e4e492cc243c75e5c2a12c516154956d92e3f`。

```text
756 tests / 756 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 589366.9957
single-process TAP run; not a sum of shards
# 10k rows: seed=468ms p95=38.9ms max=39ms hitTotal=200 total=1391ms
# 100k rows: seed=5520ms p95=66.3ms max=72.4ms hitTotal=200 total=7067ms
# 1000-file cold 159ms · warm 112ms · budget 2000ms
```

定向回归：`entity-quality`、`entity-write-filter`、`backup-edge`、`layer-audit`、`fact-writeback` 共 19/19 通过，`duration_ms 1675.3226`。

Node 22 全量：756 tests / 756 pass / 0 fail / 0 cancelled / 0 skipped，`duration_ms 515030.0089`。

云主机 Node 22.23.4 全量：756 tests / 749 pass / 0 fail / 7 skipped，`duration_ms 121431.514766`。7 条为平台限定：Windows launcher 3、LoCoMo 数据 2、大小写路径 1、Windows ACL 1。

## 生产库

- 路径：`C:\Users\Administrator\.dsh\memory\omni.db`，schema 25。
- 回填前备份：`C:\Users\Administrator\.dsh\memory\backups\omni-before-4.9.35-relations-20261209.db`，52,084,736 bytes。
- 关系回填：`total=31`、`aliasesWritten=31`、`aliased=31`、`canonicalDefinedTotal=6`、`canonicalHitTotal=5`、`zeroHitCanonicals=["关联"]`。
- 当前计数：facts 80（open 32）、edges 80（open 32）、entities 69、relations 31；`relations.aliases` 非空 31/31；edges 不同 `rel` 31；facts 不同 `relation` 31。
- `audit:layers --strict` 生产库 exit 0：31 个写法中 31 个已映射，0 个未映射。
- strict 失败夹具：生产库副本插入「未登记谓词」后 exit 1，输出 `strict: relation predicates are not canonical: 1 unmapped`；副本只复制主库文件、未带 WAL，分母随快照为 30。夹具已删除。
- `b7c2a138...` 实体行仍在 rowid 168；本版未删除历史行，分类器现在判 commit 噪声，读路径过滤。

## 门禁

- `npm run check` 通过：756 tests、28 core tools / 30 MCP tools、26 routes、15 OpenAPI paths、32 ADRs、version 4.9.35。
- `check-docs --release` 在干净 HEAD 上复跑；证据文件已提交、字节一致、历史只有一个提交，证据提交后源码路径无变更。
- README 756/756、DESIGN 文档版本与插件版本 4.9.35、最后更新 2026-12-09、NFR-10 756/756。
- CHANGELOG 增加 4.9.35 条目；RELATION-SCHEMA 更新为 39 条历史写法、版本 9、位置 5、生产库 31/31 映射，并记录 strict 与 canonical edge 约定。

## 边界

- Windows 安装器仍使用测试证书，签名链因根证书未受信任而显示 `UnknownError`；没有伪造为 `Valid`。
- macOS pkg 仍为 ad-hoc 签名，`pkgutil` 显示 `Status: no signature`。
- Linux deb 的 GPG 签名有效，但签名公钥未受信任。
- 云主机 7 条平台限定 skipped 仍存在；不是 4.9.35 引入。
- `relations` 表与 `edges` 关系层保留；整体退休的迁移成本高于收益，本轮不扩大范围。
