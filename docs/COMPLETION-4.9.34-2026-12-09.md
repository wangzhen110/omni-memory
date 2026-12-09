# 全息记忆 4.9.34 完成报告

日期：2026-12-09
基准：4.9.33（`33e00ab`）
源码提交：`ac41c97`（本报告与证据随后单独提交）

## 范围

第九轮审查报告新增 M18–M23。4.9.34 关闭 M18、M19、M20、M21、M22，记录 M23；不新增 schema 迁移，不重写历史事实，不删除生产数据。

## 代码改动

- `scripts/check-docs.mjs`：`--release` 新增 tracked 变更、受控删除、`docs` 脏树三条断言；`SOURCE_PATHS` 提升为模块常量；`commitShaSource === 'flag'` 时增加 source commit 到 evidence commit 的源码 diff 断言。
- `lib/search.mjs`：`linkEntity()` 在写 entities/aliases 前调用 `isNoiseEntity(canonical)`，噪声 canonical 直接拒绝。
- `lib/relation-schema.mjs`：导出 `RELATION_CANONICALS`；`summarizeRelationSchema()` 输出定义数、命中数、零命中名单。
- `lib/layer-audit.mjs`：输出 `canonicalDefinedTotal`、`canonicalHitTotal`、`zeroHitCanonicals`，缺口与渲染文本同步。
- `scripts/apply-relation-schema.mjs`：所有关系行写入 canonical；输出定义/命中/零命中。
- 版本：`package.json` / `package-lock.json` → 4.9.34；README、DESIGN、CHANGELOG、RELATION-SCHEMA、REFERENCE 同步。

## 测试证据

归档 TAP：`docs/evidence/4.9.34-tap.txt`，157,364 bytes，sha256 `499571bc13a869c70be54ae0483e1b9cfbae97b4b7ac6681329d757292b9077a`。

```text
753 tests / 753 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 596206.9117
single-process TAP run; not a sum of shards
# 10k rows: seed=599ms p95=58.2ms max=65.5ms hitTotal=200 total=1843ms
# 100k rows: seed=7759ms p95=90.8ms max=94.6ms hitTotal=200 total=9742ms
# 1000-file cold 223ms · warm 197ms · budget 2000ms
```

定向回归：`entity-quality`、`layer-audit`、`entity-write-filter`、`entity-alias`、`relation-schema-migration` 共 15/15 通过，新增 `link_entity` 拒绝噪声 canonical 回归。

Node 22 全量：753 tests / 753 pass / 0 fail / 0 cancelled / 0 skipped，`duration_ms 528564.4013`。云主机 Node 22.23.4 全量：753 tests / 746 pass / 0 fail / 7 skipped，`duration_ms 125057.429115`；7 条为平台限定（Windows launcher 3 条、LoCoMo 数据 2 条、大小写路径 1 条、Windows ACL 1 条）。云主机使用归档证据复跑 `check-docs --release --tap docs/evidence/4.9.34-tap.txt`，exit 0。

## 生产库

只读快照 `capturedAt=2026-12-09T09:11:14+08:00`：schema 25；facts 77（open 31）；edges 77（open 30）；entities 68；entity_aliases 9；relations 29；`relations.aliases` 非空 29/29；cardinality 29×single。备份：`C:\Users\Administrator\.dsh\memory\backups\omni-before-4.9.34-relations-20261209.db`。

## 门禁

- `check-docs` 普通模式通过：753 tests、28 core tools / 30 MCP tools、26 routes、15 OpenAPI paths、32 ADRs、version 4.9.34。
- `check-docs --release` 在脏工作树时按预期失败，新增三条工作树断言可见；提交源码与证据后在干净 HEAD 上复跑。
- `commitShaSource=flag` 的 4.9.33 证据通过新增源码 diff 断言。

## 边界

- Windows 安装器仍使用测试证书，macOS pkg 仍为 ad-hoc 签名；不是公共受信任签名。
- 云主机平台限定 7 条 skipped 仍存在；不是 4.9.34 引入。
- `relations` 表保留，未按 M19 的替代方案整体退休；理由见 REVIEW-CLOSURE。
