# 全息记忆 4.9.23 完成报告

日期：2026-12-07
版本：4.9.23
基线：4.9.22（代码 `5c316d53cd4d8cf46c2bc343c61873c6a64c450a`，tag `v4.9.22`）
状态：已发布（tag `v4.9.23`，Release id `471792170`）

## 1. 输入与复核口径

本版本处理 `全息记忆-审查报告.html` 中的 18 条审查项。报告基于 4.9.22 发布前工作树，其中关于 tag 缺失、测试数量、脏文件数量的结论在 4.9.22 收口后已过期，因此没有照单全改，而是逐条对照当前 HEAD、源码和实测复核。

4 条 P1 全部成立并修复；9 条 P2 中 6 条落地、3 条明确缓做；5 条 P3 中 1 条落地、4 条明确缓做。缓做项写入 `docs/DESIGN.md` 6.31，附理由与重新评估条件。

## 2. P1 修复

### 2.1 ctags 扫描边界

原实现执行 `ctags --output-format=json --fields=+n -R -f - .`。在 Windows 上 `.` 会被解释为盘符根，`-R` 会遍历整个检出；项目级 `.ctags` 还可用 `--exclude=*` 使符号静默为空。

现在只把内置解析器未覆盖的语言文件（非 JavaScript/TypeScript/OpenAPI/GraphQL）通过 `-L -` 换行列表交给 ctags，不再使用 `-R .`。没有候选文件时跳过并记录 `skipped:'no-supported-files'`；ctags 失败时报告 `degraded:true`、`degradedReasons:['ctags-unavailable']`。本机未安装 ctags，因此用缺失二进制回归验证降级可见，真实 Python/Java 符号数量需在装有 ctags 的机器上复测。

### 2.2 写入路由严格解析

`/consolidate`、`/candidate`、`/dream/replace`、`/dream/rollback`、`/restore`、`/forget`、`/project/sync` 原来使用宽松 `readJsonBody(req)`，畸形 JSON 被当成 `{}` 后继续执行。现在统一走 `readStrictBody()`（`strict:true`）；允许 query-only 的端点保留 `allowMissing`，但 parse/stream 错误返回 400。新增 REST 畸形 body 回归。

### 2.3 发布链与官方安装

发布后生成的 `omni-update-manifest-v2.json` 是根目录文件，曾被 `release-delta` 判成 `non-doc-change`，导致签名 Release 后的 `main` 无法走官方安装。`scripts/release-delta.mjs` 现在把该文件与旧名 `omni-update-manifest.json` 作为允许的发布元数据差集；`scripts/publish-release.mjs` 增加 `ensureLocalTag()`，签名前创建/校验本地 tag，解决“远端有 v4.9.21/v4.9.22、本地 tag 缺失”。

### 2.4 Windows 备份 ACL

备份目录在 Windows 上继承父目录 ACL，生产目录实测包含 `PC-20261022JWAL\CodexSandboxUsers:(I)(OI)(CI)(RX)`，同机其他账户可读数据库备份。新增 `hardenBackupDirectory()`：Windows 导出前用 `icacls` 执行 `/inheritance:r`，只授予当前用户、SYSTEM、Administrators；失败则导出抛错。生产目录已现场执行，返回 `{"ok":true,"platform":"win32","applied":true}`，现有备份文件的 `CodexSandboxUsers` 已消失；7788 计划任务以 `Administrator` 运行，ACL 不阻断服务。

## 3. P2/P3 裁决

已修：

- 四个 session/agent Map 改为 1024 上限的 `BoundedMap`，防止长进程无界增长。
- 路由注册失败不再静默吞掉，`/status` 的 `routes` 会带 `failed/errors`，状态为 `degraded`。
- `.npmrc` 默认 `ignore-scripts=true`；`.dockerignore` 排除 `宣传视频/` 与临时测试输出。
- judge 的 4 秒超时定时器移入 `finally` 清理。
- 写路由错误统一经 `publicError()` 去掉路径、SQLite、堆栈。
- 非 loopback 的 `OMNI_HTTP_BIND` 在监听前强制回落到 `127.0.0.1`。
- `.workbuddy/` 已加入 `.gitignore` 并从索引移除，本地文件保留。

缓做：

- `store.mjs` 拆分：大范围结构重构，收益不足以覆盖当前回归风险。
- docs 包白名单化：当前 `npm pack` 未发现内部 REVIEW 泄漏。
- 默认版本外联策略：版本检查是产品提醒能力，改为默认关闭会改变产品行为。
- `lastSearchProfile` 会话隔离：诊断字段需要会话身份，当前不属于可跨会话共享的数据。
- launcher 错误契约统一：CLI 已捕获 launcher 异常，统一契约留待 launcher 重构。
- locale 文件重命名：会破坏现有导出兼容。

以上缓做项均写入 `docs/DESIGN.md` 6.31。

## 4. 版本与文档

- `package.json`、`package-lock.json`：4.9.23。
- `README.md`：badge、`npm test` 提示与通过数改为 715。
- `docs/DESIGN.md`：版本与插件版本 4.9.23，NFR-10 改为 `715/715`，新增 6.31。
- `docs/REFERENCE.md`：4.9.23。
- `docs/CHANGELOG.md`：新增 4.9.23 条目。
- `docs/RELEASE-NOTES-4.9.23.md`：已创建。
- `scripts/check-docs.mjs`：注释从 704/708 改为 711/715。

## 5. 测试与证据

Node 22 全量 TAP：

```text
715 tests / 715 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 77322.6895
```

首轮全量唯一失败是 `check-docs normal mode does not bind a fresh TAP to the archived hash`：4.9.23 的 evidence 与完成报告尚未生成时，`check-docs` 按设计拒绝通过。补齐 `docs/evidence/4.9.23.json` 与本报告后重跑，全量达到 715/715，exit 0。

Node 24 全量：`715 tests / 715 pass / 0 fail / 0 cancelled / 0 skipped`，`# duration_ms 78182.0008`，exit 0。

云主机全量（`/home/user/omni-memory-vm`，提交 `b1e2d7e`，串行）：`715 tests / 708 pass / 0 fail / 0 cancelled / 7 skipped`，`# duration_ms 116270.234969`；TAP 163,764 bytes，sha256 `f329dc9cd0e340d1d8681685f546ab9da93706902966155f854020f7ceb9d4fd`。7 条 skip 为 Windows-only 用例，非失败。

其他归档测量：

```text
# 10k rows: seed=487ms p95=47.7ms max=47.8ms hitTotal=200 total=1573ms
# 100k rows: seed=5537ms p95=58.5ms max=58.6ms hitTotal=200 total=6973ms
# 1000-file cold 193ms · warm 137ms · budget 2000ms
```

定向回归：

- `release-delta-4.6.9/4.6.10 + http-security + project-index`：60 pass。
- `productization + install-launcher + backup-edge + review-4.9.20`：21 pass。
- `review-4.9.23 + http-security`：18 pass。

新增测试：

- `test/review-4.9.23.test.mjs`（6 条）。
- `test/http-security.test.mjs` 新增 REST 畸形 body 用例（1 条）。

## 6. 门禁与发布

- `npm run check`：exit 0，文档与产品/检索门一并通过。
- `node scripts/check-docs.mjs --release`：`documentation is consistent`，evidence 提交、祖先关系与干净源码树均通过。
- 干净 worktree `npm pack --dry-run --json`：435 files / 23,045,024 bytes，`unpackedSize` 59,269,313；未打入 `宣传视频/`、REVIEW 或测试输出。
- tag `v4.9.23` 指向代码提交 `f431e44698c738fe0d7469aed73ebeae0bd39d31`；本地 tag 由 `publish-release` 创建并已推送远端。
- GitHub Release：id `471792170`，`draft=false`，https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.23
- Release 资产：`omni-update-manifest-v2.json` id `843775617`，632 bytes，digest `sha256:bc1c6ad39a8ed0ed96ab86ad40484fe9dd21b601814207b948bb2e4c25056d50`。
- `npm run verify:release -- --tag v4.9.23`：签名、`package.json` SHA-256、launcher SHA-256 全部一致；launcher `39710f85…`，17,408 bytes。
- `npm run setup:dry:release` 在 4.9.23 发布前因 Release 404 失败，属预期；提交签名 manifest 后复测通过：`HEAD 领先发布提交 2 个 docs-only 提交`，安装对象仍取 `f431e446`，doctor `0 错误 / 0 警告`。
- `npm run setup` 首次遇到一次 `fetch failed`（GitHub API 瞬时网络错误，服务未变更）；原命令重试通过并完成 4.9.23 安装。
- 7788 运行态：`/health` 返回 `ok=true`、`version=4.9.23`、`tools=30`；`/omni-memory/status` 的 `routes.status=registered`、`count=26`、`failed=0`。
- 备份目录 ACL：仅 `BUILTIN\Administrators`、`NT AUTHORITY\SYSTEM`、`PC-20261022JWAL\Administrator`，无继承沙箱账户。
- `docs/UPDATES.md` 与 `docs/全息记忆-4.9.23-发版汇总-2026-12-07.md` 已生成并推送。

## 7. 产物

- `lib/project-index.mjs`
- `lib/read-routes.mjs`
- `lib/store.mjs`
- `scripts/release-delta.mjs`
- `scripts/publish-release.mjs`
- `hosts/http/server.mjs`
- `.npmrc`
- `.dockerignore`
- `.gitignore`
- `test/review-4.9.23.test.mjs`
- `test/http-security.test.mjs`
- `README.md`
- `docs/DESIGN.md`
- `docs/REFERENCE.md`
- `docs/CHANGELOG.md`
- `docs/RELEASE-NOTES-4.9.23.md`
- `scripts/check-docs.mjs`
- `docs/evidence/4.9.23.json`
- `docs/evidence/4.9.23-pack.json`
- `docs/evidence/4.9.23-release-api.txt`
- `docs/全息记忆-4.9.23-发版汇总-2026-12-07.md`
