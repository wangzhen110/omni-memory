# 全息记忆 4.9.30 完成报告

日期：2026-12-08
版本：4.9.30
基线：4.9.29（`518fdac532572e011dd1345fbd1c2249d510aa8d`，tag `v4.9.29 = 771ab5ae`）
状态：M8 分片账目门禁、双 Node 八段全量、证据归档与发布门禁已完成

## 1. 复核结论与裁决

第七轮复核统计 31 条：22 条关闭、2 条部分修、5 条开放，P0/P1 为 0/0。M7 已由 4.9.29 关闭；本轮新增：

- **M8（P3）**：归档 TAP 被归一化为单摘要，`shardCount` 与 `durationLineNote` 仍是一对自报字段，门禁只能证明两者彼此自洽。`docs/evidence/4.9.29-shards.txt` 有完整分片账目，但没有任何代码读取它。
- **M9（记录）**：云主机 10k p95 首跑 458.6ms > 300ms，未改代码重跑通过；这是门禁稳定性/环境负载的记录项，不是代码缺陷。

4.9.30 只处理 M8，并把 M9 的处置写成明确契约；#8、#15、#16、#18 继续开放，#7、#13 维持部分修。

## 2. 修复

`lib/evidence-contract.mjs`：

- 新增 `parseShardLedger()`：解析 `docs/evidence/<version>-shards.txt` 的多个 `Node ... shards:` 块、逐段行、`TOTAL` 与 `MERGED` 行。
- 新增 `shardLedgerMatchesEvidence()`：`shardCount > 1` 时要求恰好一个块的段数、`tests`、`duration_ms` 与归档 JSON 匹配；块内校验分段索引覆盖 `1..shardCount`、逐段 `tests/pass/fail/skipped/duration_ms` 之和等于 `TOTAL`，并在账目带 `MERGED` 时核对 bytes/sha256 与证据的 `tapBytes`/`tapSha256`。
- `shardCount === 1` 不要求账目；历史证据不受影响。

`scripts/check-docs.mjs`：

- 新增 `TAP shard ledger accounts for every segment` 断言。当前版本证据存在且 `shardCount > 1` 时，必须能从账目找到唯一匹配块，否则门禁失败。
- 4.9.29 已有合法账目，新门禁在 4.9.30 发布前就对 4.9.29 归档实跑通过；4.9.29 的 TAP、JSON、shards 文件不改写。

`test/gates-4.6.4.test.mjs`：

- 新增 2 条用例：多 Node 块账目解析；账目与归档的 shardCount/tests/duration/TAP hash 四要素匹配，以及 duration、tests、hash、shardCount 四类拒绝路径。
- TAP 总数从 727 增至 729。

## 3. 测试

Windows Node 24.23.0：

- 8 个 `--test-shard` 合计 `729 tests / 729 pass / 0 fail / 0 cancelled / 0 skipped`。
- 八段 `duration_ms` 之和 `580410.0157`；合并 TAP `152634` bytes，sha256 `de3fc10c5322f86632dd9831e6e53d50dabba29de022c9ba97d73825c80c2009`。

Windows Node 22.23.4：

- 8 个 `--test-shard` 合计 `729 tests / 729 pass / 0 fail / 0 cancelled / 0 skipped`。
- 八段 `duration_ms` 之和 `507116.0294`；合并 TAP `169593` bytes，sha256 `be3f67d55e57dc89c03814a11bf7cb2dd56dae9214e6a86647cab47a1c86ab4e`。

说明：Windows 单进程全量超过宿主单次命令时限，继续使用 8 段 `--test-shard`；上面的 duration 是八段之和，不是单进程墙钟。`docs/evidence/4.9.30-shards.txt` 记录了两个 Node 版本的十六段明细与合并 TAP 哈希。

Linux 云主机（Node v22.23.4，代码提交 `9a7ea86`；VM HEAD `99c377e`，仅含 docs/evidence）：

- 全量 `729 tests / 722 pass / 7 skip / 0 fail / 0 cancelled`，`duration_ms 114762.434798`；TAP `/tmp/4.9.30-vm.tap`，`166593` bytes，sha256 `2b07362cc3c53fdf2cce6b5097044180c4304346e16d4c6aba74ec5f8a66853a`。
- 10k p95 `197.2ms`，低于 ADR-020 的 300ms 预算；本轮首跑即通过，没有复现 4.9.29 的 458.6ms 超预算。
- 7 个 skip：3 个 launcher Windows-only、2 个 LoCoMo 语料未下载、1 个大小写路径仅 Windows/macOS、1 个 Windows 备份 ACL。
- 云主机 `check-docs` 输出 `729 tests (TAP), ... version 4.9.30` 与 `documentation is consistent`。

## 4. 证据

以下行与 `docs/evidence/4.9.30.json` 逐字一致：

```text
729 tests / 729 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 507116.0294
sum of 8 --test-shard segments; not a wall clock
# 10k rows: seed=483ms p95=43.6ms max=43.6ms hitTotal=200 total=1502ms
# 100k rows: seed=5289ms p95=57.2ms max=57.7ms hitTotal=200 total=6668ms
# 1000-file cold 219ms · warm 158ms · budget 2000ms
```

`docs/evidence/4.9.30.json` 记录 `shardCount=8`，TAP sha256 `be3f67d55e57dc89c03814a11bf7cb2dd56dae9214e6a86647cab47a1c86ab4e`，`169593` bytes，绑定代码提交 `9a7ea8609809b298db61712c87218ebe703162f1`。

双 Node 分片明细见 `docs/evidence/4.9.30-shards.txt`。云主机证据见 `docs/evidence/4.9.30-vm.txt`。

## 5. 发布与运行态

发布后回填 Release、本机 7788 安装与云主机最终同步事实。
