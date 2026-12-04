# 4.9.21 完成报告（2026-12-04）

4.9.21 处理 `docs/REVIEW-4.9.20-2026-12-04.md` 的 **13 条 P2、4 条 P3**：复核基线为 4.9.20 代码提交 `b6ab709`、最终 main `876ec89`；本轮代码提交与证据提交见文末。按“评审/整改无需二次确认，按裁决直接修并走完整发版流程”执行，没有用文档口径替代代码修复。

## 逐项裁决

| 编号 | 级别 | 问题 | 裁决 | 落地 |
|---|---|---|---|---|
| E2-a | P2 | `sign-release` 可绕过 gate，`UPDATE-SIGNING.md` 仍教手工发布 | 修 | `publish-release` 内置 gate→sign；文档只保留 `release:publish`，手工签名入口标为禁止 |
| E2-b | P2 | Release 先发布后上传资产，workflow 无 `GITHUB_TOKEN` | 修 | 先建 draft，资产上传成功才 PATCH published；workflow 注入 token 并等待资产 |
| E2-c | P2 | POST `/releases` 无 `target_commitish`/重试；verify 不校验 tag 指向 | 修 | 增加 `target_commitish`、404/422 短重试、GET/PATCH 转已存在；verify 解析 tag ref/annotated tag 并绑定 commit |
| E2-d | P2 | gate 检查 cwd 仓库，sign 可传另一 commit | 修 | `--commit` 必须等于 evidence `commitSha`，且 `commit..HEAD` 源码为空；gate 与 sign 同用 `lib/git-bin.mjs` |
| QA-04 | P2 | gate 失败零上传只静态成立 | 修 | 新增非 `--skip-upload` 单测：fetch 0 次、无 manifest；覆盖 draft→upload→publish、404 重试、旧资产保留 |
| C-01/N-01 | P2 | 数字 epoch `1899-12-31`、`2200-01-01` 仍可解析 | 修 | 数字与纯数字字符串增加 UTC 年份检查；字符串路径不变；新增回归 |
| C-02 | P2 | GitHub fetch 无超时 | 修 | API 30s、资产上传 300s 的 `AbortSignal.timeout`，超时错误显式报出 |
| QA-01 | P2 | 4.9.19 evidence 缺 `tapArchived`/`verification`，README 漏 4.9.19 | 修 | 补字段与自述；README 例外段加入 4.9.19 |
| QA-02 | P2 | `4.9.20-vm.txt` 只是摘要，不是完整 TAP | 修 | 归档 `docs/evidence/4.9.20-vm.tap`，159924B，sha256 `1d7f67a8…`；摘要文件保留 |
| QA-03 | P2 | pack 368/22811409 与实测 413/22913052 不一致 | 修 | 干净 worktree `b6ab709` 复跑并归档 `4.9.20-pack.json`：408 files / 22900570 bytes；两个旧数字均不再引用 |
| P-04 | P2 | evidence 创建后仍可被后续 docs 提交改写 | 修 | `check:release` 要求 evidence 只有一条提交历史；release 同时要求已跟踪、与 HEAD 一致 |
| P-05 | P2 | 扫描集合漏 `models/`，`MODEL-CARD.md` 断链 | 修 | 链接扫描纳入 `models/`；修复 3 处本地断链 |
| P3-GIT | P3 | `check-docs` 直接 `git`，`sign-release` 有 `GIT_BIN` 回退 | 修 | 新增 `lib/git-bin.mjs`，gate/sign/verify 共用同一解析 |
| C-03 | P3 | 先 DELETE 旧资产再上传，失败留中间态 | 修 | 先上传临时资产名，成功后才删旧名并 PATCH 改名；失败保留旧资产 |
| C-04 | P3 | `qa`/`build-launcher` 超时丢 `result.error.message` | 修 | 两处失败信息保留 `error.message` |
| QA-05 | P3 | REST 写路由拒数组缺端到端回归 | 修 | `http-security` 新增数组 body 返回 400 且不 ingest |
| QA-06 | P3 | `check-docs` 注释仍写 691/695 | 修 | 注释同步为 703 声明 / 707 TAP，README/DESIGN 同步 |

## 测试与证据

Node 22 / Node 24 全量：

- `707 tests / 707 pass / 0 fail / 0 cancelled / 0 skipped`
- `# duration_ms 504687.2865`（Node 22）
- `# duration_ms 571332.4754`（Node 24）
- `# 10k rows: seed=495ms p95=56.5ms max=57.3ms hitTotal=200 total=1800ms`
- `# 100k rows: seed=5322ms p95=71.4ms max=73.7ms hitTotal=200 total=6998ms`
- `# 1000-file cold 211ms · warm 161ms · budget 2000ms`

云主机：`dff0958` 上 `707 tests / 702 pass / 0 fail / 5 skipped`，完整 TAP 归档为 `docs/evidence/4.9.21-vm.tap`，摘要 `4.9.21-vm.txt`；本机 7788 已重启验证 `version=4.9.21`、30 tools、doctor 8/8 ok。`npm run check:release` exit 0，`npm run verify:release -- --tag v4.9.21` 校验签名、package hash、launcher hash 一致；Release 原始回执见 `4.9.21-release-api.txt`。

## 主要取舍

- **不把 `sign-release` 删掉**：它仍是底层签名器，但文档和 `package.json` 不再暴露为发布入口；`publish-release` 是唯一带 gate 的入口。
- **draft 发布**：比“发布后补资产”多一次 PATCH，但消除了 workflow 与资产上传的竞态；旧 Release 已 published 时脚本仍可直接上传资产。
- **资产替换**：临时名上传会短暂出现两个资产，但任何失败都不会让旧签名清单消失。
- **evidence 单提交**：比 blob hash 绑定更简单，且能阻止“后续 docs 提交改写 evidence”；历史上 4.9.17/4.9.18/4.9.19 的例外已在 README 明示，不追溯改写。

## 交付

- 代码：`b9a9742b567b234efe4d66a890ced1b4d94bd9ba`
- 证据/报告：本提交（`docs/evidence/4.9.21.json` 与本文同提交）
- tag：`v4.9.21`（指向 `b9a9742`）
- Release：id `468840186`，https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.21
- Release 资产：`omni-update-manifest-v2.json` id `831080754`，632 bytes，sha256 `cc11378a2dea94e8bca33697b7e3dd610a7b7a405f52a0662c97b9f70d0c3f2e`
- 汇总：`docs/全息记忆-4.9.21-发版汇总-2026-12-04.md`
- 证据：`docs/evidence/4.9.21.json`、`4.9.21-vm.tap`、`4.9.21-vm.txt`、`4.9.21-pack.json`、`4.9.21-release-api.txt`
