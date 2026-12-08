# 全息记忆 4.9.30

## 修复

- **分片账目进入门禁**：`lib/evidence-contract.mjs` 新增 `parseShardLedger()` 与 `shardLedgerMatchesEvidence()`；`scripts/check-docs.mjs` 新增 `TAP shard ledger accounts for every segment` 断言。
- `shardCount > 1` 时，必须从 `docs/evidence/<version>-shards.txt` 找到恰好一个 Node 块，其分段数、`tests`、`duration_ms`、`MERGED` bytes/sha256 与归档 JSON 一致；块内逐段索引必须覆盖 `1..shardCount`，逐段计数与耗时之和必须等于 `TOTAL`。
- 4.9.29 已有账目，新门禁在 4.9.30 发布前即对历史归档实跑通过；4.9.29 的 TAP、JSON 与 shards 文件不改写。
- **M9 记录**：云主机 10k p95 首跑 458.6ms > 300ms、未改代码重跑通过，保留为环境负载风险注记；继续使用 ADR-020 的单次 p95 预算，避免改变预算语义与跨版本可比性。

## 验证

- Windows Node 24.23.0 / Node 22.23.4 各 8 段：`729 tests / 729 pass / 0 fail / 0 cancelled / 0 skipped`。
- Linux 云主机 Node v22.23.4：`729 tests / 722 pass / 7 skip / 0 fail / 0 cancelled`。
- `test/gates-4.6.4.test.mjs` 新增 2 条账目解析与四要素匹配用例。
- 证据：`docs/evidence/4.9.30.json`、`docs/evidence/4.9.30-shards.txt`、`docs/evidence/4.9.30-vm.txt`。
