# 4.9.20 完成报告（2026-12-04）

4.9.20 处理 `REVIEW-4.9.19-2026-12-04.md` 的 **2 条 P1、全部 P2、4 条 P3** 与 2 项引用留证。复核汇总行记 P2 9 条，正文另列 P-07/C/G；本报告按正文逐条收口。复核基线为 4.9.19 代码提交 `27f6970`、最终 main `4604695`；本轮代码提交 `b6ab709`。按“评审/整改无需二次确认，按裁决直接修并走完整发版流程”执行。

## 裁决与落地

| 编号 | 级别 | 问题 | 裁决 | 落地 |
|---|---|---|---|---|
| N-04 | P1 | MCP batch 数组被共享读取器的 strict 对象校验拒绝，`server.mjs:184` 成死代码 | 修 | `readJsonBody` 新增 `allowArray`，仅 `/mcp` 开启；2 条请求返回 2 条 reply，空批与嵌套数组 `-32600`，REST 仍拒绝数组且保持 `{ok:false}` |
| E2 | P1 | `check:release` 全仓无调用方，release gate 未接入发布动作 | 修 | 新增 `scripts/publish-release.mjs` / `npm run release:publish`，固定 gate → sign → GitHub Release/资产上传；gate 失败不签名、不上传；新增 `release-verify` workflow 在 Release 后用 `verify:release` 复核 |
| N-01 | P2 | `MIN_MS/MAX_MS` 为 UTC 1900/2200，UTC+8 的 1900-01-01、UTC-5 的 2199-12-31 会失败 | 修 | 边界各放宽一天，日期构造仍限 1900–2199；新增 UTC+8/UTC-5 双时区子进程断言 |
| N-02 | P2 | `.stale-*` 隔离锁无清理路径，崩溃后永久残留 | 修 | 新增 `cleanupStaleApplyLocks`，每次取锁前清扫 30 分钟以上的隔离文件；新增回归 |
| N-03 | P2 | 隔离锁还原用 `rename` 可能覆盖新 owner；release 在 ENOENT 时清 token | 修 | 还原改为无覆盖 `link + unlink`；read 失败直接返回，确认 unlink 自己的锁后才清空 token |
| P-01 | P2 | `memory_timeline` / `memory_search` 缺东八区 01:00 集成断言 | 修 | 新增 `test/review-4.9.20.test.mjs` 子进程集成断言：timeline 本地日、search enumerate 分组本地日 |
| P-02 | P2 | 4.9.18 evidence 无 `tapArchived`/`verification`，README 口径冲突 | 修 | 4.9.18.json 补两项标注；README 改为“当前版本仅发布工作站可复核，历史版本为自述” |
| P-03 | P2 | `.omni-project` 打包且是项目身份文件，但不在源码 diff 白名单 | 修 | `scripts/check-docs.mjs` 的 `sourcePaths` 加入 `.omni-project`；DESIGN 6.26/6.27 同步 |
| P-04 | P2 | evidence 可在证据提交后修改，信任锚可变 | 修（有限） | release 要求 evidence 已 `git ls-files` 跟踪且 `git diff HEAD` 为空；未提交修改即 FAIL。历史 blob 绑定未做，原因见“取舍” |
| P-05 | P2 | 链接扫描排除全部 `AUDIT-`，与打包规则不一致 | 修 | 只排除 `AUDIT-2*/TOOLING/TOOLS/YASA`；`docs/AUDIT-CHECKLIST.md` 恢复检查且 0 断链 |
| P-06 | P2 | 5 个脚本子进程无超时 | 修 | `build-launcher` 120s、`check-launcher` 180s、`check-retrieval-gate` 900s、`check-syntax` 30s、`qa` 900s |
| P-07 | P2 | DESIGN 6.26 把 `-32600` 写成 REST 也适用 | 修文档 | 6.26 改为 `-32600` 仅 MCP JSON-RPC 路径，REST 维持 `{ok:false,error}`；完成报告同步 |
| C | P2 | release 下 TAP 缺失时哈希比对整体跳过 | 修 | `releaseGate` 下 TAP 缺失即 FAIL，不再静默跳过 |
| G | P2 | 干净检出无 TAP 时用静态 691 对比 README 695，4 条 mismatch | 修 | 无 TAP 时使用 README 声明数并打印 `counts unverified`；有 TAP 时声明数仍是下界；README/DESIGN 计数按 700 更新 |
| P3-01 | P3 | 4.9.19 报告称 `no such table` 仍忽略，但新接入路径无过滤 | 修 | 更正为“仅既存两处保留忽略” |
| P3-02 | P3 | 4.9.19 报告称无盘符/UNC 时置信度低，与 0.85 不符 | 修 | 更正为“单段 POSIX 按 0.85 计入项目信号” |
| P3-03 | P3 | 4.9.19 报告称 http-security 覆盖空体，实际在 entry-body | 修 | 更正空体断言位置 |
| P3-04 | P3 | `lib/store.mjs:2078` 注释仍写 `semanticStatus().lastError` | 修 | 改为 `semanticState().derivedLastError` |

## 验证

- **Node 22.23.2 全量**：700 tests / 700 pass / 0 fail / 0 cancelled / 0 skipped，`# duration_ms 497350.7124`；TAP `tapSha256=7862a3bbcb3c56580e4a94ab07832296aa3bb2305fbc41d2805063932cb3cbc2`，162649 bytes。
- **Node 24.23.0 全量**：700 tests / 700 pass / 0 fail / 0 cancelled / 0 skipped，`# duration_ms 569651.1771`。
- **定向**：`http-security` 新增 MCP batch（2 条 reply、空批/嵌套数组拒绝）；`review-4.9.20` 三条（双时区边界、timeline/search 东八区 01:00、release gate 失败不签名）；`daily-sync-cli` 新增隔离锁清扫。
- **门禁**：`npm run check` 在 `b6ab709` 上 exit 0，`documentation is consistent`；`check-syntax` 97 files；`check-launcher` 输出 `d7ba3e76…`、15360 bytes；`check-retrieval-gate` recall@10 session 0.7424 / turn 0.5218。
- **代码检索基准**：20/20，top1 100.0%、top5 100.0%、MRR 1.000、p95 36ms。
- **打包**：干净 worktree `b6ab709` 复跑 `npm pack --dry-run --json` 为 408 files / 22900570 bytes，原始输出归档 `docs/evidence/4.9.20-pack.json`；原报的 368 files / 22811409 bytes 无法在干净检出复现，已作废。`docs/AUDIT-CHECKLIST.md` 在包内，`REVIEW-*` 0 个。
- **云主机**：`/home/user/omni-memory-vm` 已快进到 `3785fb5`；Node 22.23.4；`npm test` 为 **700 tests / 695 pass / 0 fail / 5 skipped**，`duration_ms 112381.894496`；TAP `tapSha256=1d7f67a880354b5e5ef249113b495697b55f652d889e8aaf418e45e738d7188f`、159924 bytes；doctor 6 ok / 2 warn / 0 fail（headless 无 7788 与 Windows 启动器）。
- **本机 7788**：`OmniMemory7788` 重启后 `/health` 为 `version=4.9.20`、`tools=30`、`project=proj:全息记忆#30534c`；`/omni-memory/status`、`/overview`、`/search` 正常；doctor **8 项全 ok**，DB 50.2 MiB / schema 23 / 2415 notes / 61 facts。
- **发布**：tag `v4.9.20` → `b6ab709`；Release `468772402`，资产 `omni-update-manifest-v2.json` id `830820073`、632 bytes；`npm run verify:release -- --tag v4.9.20` 输出 `OK: signature, package hash, and launcher hash are consistent`；package hash `1d9b8b02…`、launcher `d7ba3e76…` / 15360 bytes。

## 证据引用

`docs/evidence/4.9.20.json` 记录：

700 tests / 700 pass / 0 fail / 0 cancelled / 0 skipped

# duration_ms 497350.7124

# 10k rows: seed=503ms p95=48.7ms max=56ms hitTotal=200 total=1601ms

# 100k rows: seed=5411ms p95=57.8ms max=58.5ms hitTotal=200 total=6781ms

# 1000-file cold 166ms · warm 124ms · budget 2000ms

运行态与发布原始输出另见 `docs/evidence/4.9.20-vm.txt`、`docs/evidence/4.9.20-release-api.txt`。

## 取舍

- **E2 不进普通 CI**：`check:release` 依赖归档 TAP 哈希，CI 的 `npm test` 必然重写 TAP；把它塞进 test 矩阵只会制造假红。门禁放在唯一发布动作 `release:publish` 内，并在 Release 后用 `verify:release` 做独立复核。代价是本地发布必须使用该命令，手工 `sign-release` 仍可绕过门禁，但不在受支持路径内。
- **P-04 不做历史 blob 绑定**：`evidence.commitSha` 是代码提交，evidence 文件本身在后续 docs 提交才落盘，要求 `git cat-file ${commitSha}:${evidenceFile}` 会永远失败。当前实现要求 evidence 已跟踪且与 HEAD 字节一致，能挡住“改 evidence 不提交”的篡改；新增 docs 提交仍可更新 evidence，这是发布流程的合法动作，不能靠自引用哈希消除。
- **N-01 用边界放宽而非重写日历**：`utcMs`/`localMs` 仍按本地日历构造，只在 UTC 毫秒边界各放宽一天以覆盖 ±14 小时时区；1899/2200 的日期仍被年份检查拒绝，避免把边界放宽变成范围放宽。
- **N-03 保留 30 分钟 TTL**：隔离清扫只处理超过 30 分钟的 `.stale-*`；新鲜隔离文件可能是另一个 owner 正在还原的锁，不能抢删。
- **P-05 只对齐打包规则**：没有扩大为扫描全部 `docs` 内部评审，因为 `REVIEW-*` 不在包内且允许指向未发布文件；只修 `AUDIT-CHECKLIST.md` 这一实际打包却漏检的缺口。
- **发布 API 的 tag 传播窗口**：`release:publish` 的 gate 与签名成功，但 Node `fetch` 的 `POST /releases` 在 tag 刚推送时返回 404；同一 token 随后可正常 `GET`/`PATCH`，判断为 GitHub 对新建 tag 的短暂传播延迟。改用 API 手动创建 release `468772402`、`PATCH` 正式说明并上传资产 `830820073`，`verify:release` 通过。脚本未对 `POST 404` 自动重试，后续版本应补“404/422 短重试 + 已存在时转 PATCH”；本轮不改代码，避免破坏已归档 TAP/evidence。
