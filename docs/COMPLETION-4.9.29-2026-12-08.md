# 全息记忆 4.9.29 完成报告

日期：2026-12-08
版本：4.9.29
基线：4.9.28（代码 `61d7413349ea7a155b5b403c46709937a1d4b52e`，tag `v4.9.28 = f7c136514f330740ef4f6469dc6bb70772c60372`）
状态：M7 修复、Windows 双 Node 分片全量、Linux 云主机全量、证据归档与发布门禁已完成

## 1. 复核结论与裁决

《全息记忆 4.9.27 复核报告：28 条审查项的收口账》之后的第六轮复核统计 29 条：21 条关闭、2 条部分修、5 条开放，P0/P1 为 0/0。报告用真机确认 M5、M6 已关闭，同时新增一条 P3：

- **M7**：`durationLineNote` 由执行者自报，`check-docs` 只检查它“被完成报告逐字引用”，不检查它“与 TAP 的实际分段方式一致”。分段跑全量却忘了传 `--duration-note` 时，证据会写下单进程假话，报告照抄，门禁仍然全绿。

4.9.29 只处理 M7，不扩大改动面；#7、#13 维持部分修，#8、#15、#16、#18 继续开放，#8 仍是下一优先项。

## 2. 修复

`lib/evidence-contract.mjs`（新增）：

- 集中定义单进程 note 常量、`parseShardCount()` 与 `durationNoteMatchesShardCount()`。
- `shardCount` 只接受正安全整数；单进程 note 必须包含 `single-process`，多段 note 不得包含。

`scripts/tap-evidence.mjs`：

- 证据 JSON 新增 `shardCount`，默认 1，`--shard-count` 覆盖；控制台输出同步包含。
- 生成时先校验 `shardCount` 与 note：分段跑使用单进程默认 note 直接失败，单进程写分段 note 也直接失败。
- 原始 TAP 出现多个 `TAP version 13` 头时，若 `shardCount` 仍为 1，拒绝按单进程归档并提示传 `--shard-count`。

`scripts/check-docs.mjs`：

- 对当前版本证据增加 `TAP evidence shard count matches its duration note` 断言：`shardCount > 1` 时 note 不得含 `single-process`，`shardCount === 1` 时必须含。
- 4.9.28 证据没有 `shardCount`，按 1 兼容读取；4.9.27、4.9.28 的证据文件保持原字节，不回填。

`test/tap-evidence-4.6.22.test.mjs` / `test/gates-4.6.4.test.mjs`：

- 新增 3 条 tap-evidence 用例：非法 `shardCount`、分段默认 note 拒绝、单进程分段 note 拒绝。
- 新增 1 条契约双向断言：单进程/多段与 note 的四种组合，加上非法 `shardCount`。
- TAP 总数从 723 增至 727。

## 3. 测试

Windows Node 24.23.0：

- 按 8 个 `--test-shard` 执行，`727 tests / 727 pass / 0 fail / 0 cancelled / 0 skipped`。
- 八段 `duration_ms` 之和 `578614.9358`；合并 TAP `152000` bytes，sha256 `ef6d1d2a8de08760013c0a0b0a6f0c68f9dd7d925532fbc26d42a6093283d2ab`。

Windows Node 22.23.4：

- 按 8 个 `--test-shard` 执行，`727 tests / 727 pass / 0 fail / 0 cancelled / 0 skipped`。
- 八段 `duration_ms` 之和 `508864.6113`；合并 TAP `169058` bytes，sha256 `ab459fc79da598793869812bd501bccf998727ef62b9d51d1e7c8a63d11662d0`。

Linux 云主机（Node v22.23.4，HEAD `771ab5a`）：

- 全量 `727 tests / 720 pass / 7 skip / 0 fail / 0 cancelled`，`duration_ms 120780.865417`。
- 7 个 skip：3 个 launcher Windows-only、2 个 LoCoMo 语料未下载、1 个大小写路径仅 Windows/macOS、1 个 Windows 备份 ACL。
- 第一次全量在 ADR-020 的 10k p95 预算上失败（458.6ms > 300ms），未改代码，立即重跑通过；归档的是通过的那次，VM 瞬时负载仍是风险注记。

说明：Windows 单进程全量需要 500 秒以上，超过宿主单次命令时限；4.9.27 已采用分段执行。本次继续用 8 段，但首次把 `shardCount=8` 与“八段之和、不是墙钟”的 note 写进证据，门禁按机器可比对的方式校验，不再依赖散文自证。

## 4. 证据

以下行与 `docs/evidence/4.9.29.json` 逐字一致：

```text
727 tests / 727 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 508864.6113
sum of 8 --test-shard segments; not a wall clock
# 10k rows: seed=490ms p95=41.2ms max=41.9ms hitTotal=200 total=1453ms
# 100k rows: seed=5318ms p95=54.8ms max=55.1ms hitTotal=200 total=6658ms
# 1000-file cold 223ms · warm 181ms · budget 2000ms
```

`docs/evidence/4.9.29.json` 记录 `shardCount=8`，TAP sha256 `ab459fc79da598793869812bd501bccf998727ef62b9d51d1e7c8a63d11662d0`，`169058` bytes，绑定代码提交 `771ab5ae176c9398377f835d551de72ce82ca589`。

双 Node 分片明细见 `docs/evidence/4.9.29-shards.txt`。云主机证据见 `docs/evidence/4.9.29-vm.txt`：HEAD `771ab5ae176c9398377f835d551de72ce82ca589`，TAP sha256 `f87f46db12f163eb351f967243e729892fde23898baa6be5440eae0f73432ddc`，`166204` bytes，`check-docs` 输出 `documentation is consistent`。

## 5. 发布与运行态

- tag `v4.9.29` 指向代码提交 `771ab5ae176c9398377f835d551de72ce82ca589`，远端 tag 已确认。
- GitHub Release id `473134204`，URL `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.29`，`draft=false`；签名资产 `omni-update-manifest-v2.json` id `848284130`，632 bytes，GitHub 侧 sha256 `c0df3e60770dc3eb9af067515f014871b7f0f8b297241cfe085d3ef138273bc9`。
- `verify:release --tag v4.9.29` 输出 `OK: signature, package hash, and launcher hash are consistent`；manifest key `omni-ed25519-2026-01`，package.json SHA-256 `a9bdcaa67b4a516ad91457c2bbf7e05adca840d2a52edb3fa44ece0a6ccf4465`，launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes。
- 打包证据：`docs/evidence/4.9.29-pack.json`，`entryCount=478`、`size=23126141`、`unpackedSize=59699969`，文件名 `local-omni-memory-4.9.29.tgz`，shasum `ecfeed87169fa2f2f1ee8f54d0601c73873b3a8d`；Release API 原始返回见 `docs/evidence/4.9.29-release-api.txt`。
- 本机 7788 已安装 4.9.29：启动器 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`，计划任务 `OmniMemory7788`；`/health` 返回 `ok=true`、`version=4.9.29`、`tools=30`；`/omni-memory/status` 返回 `routes.status=registered`、26 条、`failed=0`。
- `scripts/install.mjs --apply --start --require-release` 的 doctor 结果：Node 24.23.0、数据库 51.6 MiB / schema 23 / 2463 notes / 70 facts、HTTP 127.0.0.1:7788 up、launcher 任务与 dsh-plugin 全部通过（0 错误、0 警告）；安装对象取发布提交 `771ab5a`，安装时 HEAD 领先发布提交 2 个 docs-only 提交。
- 云主机初始同步到 `771ab5a` 并完成 4.9.29 全量；最终同步证据见 `docs/evidence/4.9.29-vm-sync.txt`。同步提交属 docs-only，不改变 `771ab5a` 的源码。
