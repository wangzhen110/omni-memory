# 4.9.18 完成报告（2026-12-03）

> 4.9.19 复核更正：4.9.18 发布后独立复核发现 4 条 P1 仍有残留（R-01 CI 哈希门禁、R-02 早期失败路径、R-03 时间输出与时间窗、R-17 UNC 正则），本报告“4 条 P1 已全部修复”的措辞过强。准确表述应为“4 条 P1 已落地首轮修复，4.9.19 继续收口”；证据 4.9.17 的 TAP 也无法复核，详见 `REVIEW-4.9.18-2026-12-04.md` 与 `docs/evidence/README.md`。

## 结论

4.9.17 发布前全维度体检的 4 条 P1 已落地首轮修复，19 条 P2 中 13 条修复、4 条经复核判定为已成立或不存在，OM-50、OM-53 两条架构/开发脚本项按“记录代价、暂不重构”裁决，未做代码改动。代码基线为 `59a57b5`，Node 22 与 Node 24 全量均为 688/688 通过，20 题代码检索基准 20/20，发布包离线安装通过。

本轮没有 P0。所有改动围绕发布链、资源生命周期、本地时间口径、跨平台路径、请求体边界和可观测性，不改变普通写读语义。

## 评审基线与复核口径

- 评审单：`docs/REVIEW-4.9.17-2026-12-03.md`
- 基线：`cc8fa64`，工作树版本 4.9.17，P0 0 / P1 4 / P2 19（含 4 条待验证）。
- 复核顺序：先查全息记忆 problemKey 与踩坑，再对照源码、测试、官方文档与实测；每条先列事实、收益、风险、替代方案，再裁决。
- 版本号：`package.json` / `package-lock.json` 已升到 4.9.18；设计文档、参考手册、变更记录同步。

## 复核与裁决

| 编号 | 级别 | 复核事实 | 裁决 | 落地 |
|---|---|---|---|---|
| OM-35 | P1 | `ffmpeg-static` / `playwright-core` 只在未跟踪 `宣传视频/` 使用，运行时代码零引用；`files` 白名单不含宣传视频 | 修 | 移入 `devDependencies`，运行时依赖归零；CI 与安装回归改 `--ignore-scripts` |
| OM-36 | P1 | 4.9.17 evidence 不存在，`check-docs` 用 `existsSync` 静默跳过 | 修 | 补 4.9.17/4.9.18 evidence；缺证据即 FAIL，逐字校验报告引用、TAP SHA、release 证据祖先 |
| OM-37 | P1 | `openStore` 租约等待失败直接 throw，迁移/回填失败不关句柄 | 修 | 失败路径先关 `DatabaseSync`；迁移 `finally` 先释放租约、后关库 |
| OM-38 | P1 | 热力图用 SQLite `localtime`，timeline day/month 用 UTC 截断 | 修 | `localDateKey` / `timeGroupKey` 统一宿主本地日历日 |
| OM-39 | P2 | CI 先 `check` 后 `test`，TAP 被 gitignore，TAP 门禁从不触发 | 修 | CI 顺序改为 test → TAP gate → check；安装 `npm ci --ignore-scripts` |
| OM-40 | P2 | `check-test-results` 不校验 TAP 新鲜度；evidence 无提交绑定 | 修 | 默认 TAP mtime 新鲜度；`check:release` 校验证据提交祖先与证据后源码无变更，普通 PR 不强制预交证据 |
| OM-41 | P2 | README/UPDATES 的 3.9 报告死链 | 修 | 合并到 `COMPLETION-2026-11-21.md`；新增本地 Markdown 链接检查 |
| OM-42 | P2 | `docs/AUDIT-CHECKLIST.md` 被 `files` 排除但 AGENTS 引用 | 修 | 精确排除历史 AUDIT 文档，重新包含 CHECKLIST；已用 `npm pack --dry-run` 验证 |
| OM-43 | P2 | 内部 REVIEW 文档进入发布包 | 修 | `files` 排除 `docs/REVIEW-*.md` 与 `docs/*REVIEW-*.md`；包内无内部评审 |
| OM-44 | P2 | 派生索引失败被 best-effort catch 静默吞掉 | 修 | 写 stderr 并记录 `semanticState.lastError`；`no such table` 仍按预期忽略 |
| OM-45 | P2 | apply 锁先建空文件再写，多一步可观测窗口 | 修 | 同一 `openSync('wx')` 句柄 `writeSync` + `fsyncSync`，失败只清理自建 inode |
| OM-46 | P2 | 数值 env 直接 `Number()`，非法值可产生 NaN | 修 | `boundedInt` 统一语义/嵌入 batch、后端 timeout/batch/retries、rerank timeout |
| OM-47 | P2 | 非有限 rerank 分值可能污染排序 | 已成立 | `rerank-provider` 与 `normalizeScoreVector` 已拒绝非有限值；新增回归测试坐实 |
| OM-48 | P2 | doctor / daily-sync 外部命令可能无限挂起 | 修 | `run()` 默认 30s 超时，`gitBlob` 30s；npm test 保留 180s |
| OM-49 | P2 | `OMNI_HOME` / `DSH_HOME` 解析分散在 11 处 | 修 | 新增 `lib/home.mjs`，统一 `resolveHome()`，全局只剩一处定义 |
| OM-50 | P2 | bind 40+ 符号、configureStore 20+ 清理是隐性契约 | 缓做 | 评审建议重构；本版基于回归风险裁决缓做，验收项顺延，代价写入 DESIGN 6.26 与本文“取舍” |
| OM-51 | P2 | REST/MCP 各有一套请求体读取，MCP 超限直接 destroy | 修 | 新增 `lib/http-body.mjs`；MCP 超限 413 + `-32600`；strict 流错误保持 400 |
| OM-52 | P2 | `PROJECT_HINTS` 只认 `C:\` / `D:\` | 修 | 平台无关绝对路径正则，覆盖盘符、UNC、POSIX；Windows/POSIX 文本同判 |
| OM-53 | P2 | `宣传视频/` 脚本硬编码 `D:/xiangmu/全息记忆` 与 Edge 路径 | 不做 | 目录未跟踪、不在发布包、不影响用户安装；记录为开发脚本限制 |
| OM-54 | P2 | 备份临时名含 pid+uuid，清理可能误删并发文件 | 已成立 | 现有并发迁移测试覆盖“单迁移 owner + 校验备份”；不新增代码 |
| OM-55 | P2 | STATIC_CACHE 可能按版本堆积 | 不成立 | key 是文件路径，单条覆盖，不按版本堆积；不改 |
| OM-56 | P2 | 前端定时器未见 cleanup | 不成立 | `app.js` / `mobile.js` / `dashboard.js` 每次 `setTimeout` 前均 `clearTimeout`；不改 |
| OM-57 | P2 | daily-sync-cli 测试继承真实 DSH home | 修 | `runIn` 同时注入隔离的 `OMNI_HOME` 与 `DSH_HOME` |

## 主要代码变更

- **依赖与产物**：`package.json` 运行时依赖为空，`ffmpeg-static` / `playwright-core` 仅在 `devDependencies`；`package-lock` 根清单同步；`files` 精确控制 AUDIT/REVIEW。
- **证据与门禁**：`scripts/tap-evidence.mjs` 生成 `docs/evidence/4.9.18.json`；`check-docs` 增加证据必填、逐字引用、TAP SHA、链接检查；`check-test-results` 增加 TAP 新鲜度；CI 顺序改为 test → TAP gate → check。
- **存储生命周期**：`lib/store.mjs` 修租约/迁移失败关库；派生索引失败可见。
- **时间与平台**：`lib/time-range.mjs`、`lib/search.mjs` 本地日历键；`lib/store.mjs` 绝对路径正则；`lib/home.mjs` 统一 HOME。
- **请求体与超时**：`lib/http-body.mjs` 单实现；`hosts/http/server.mjs` 与 `index.js` 复用；MCP 超限 413；doctor/daily-sync 30s。
- **数值边界**：`lib/env.mjs` 的 `boundedInt` 接入语义、嵌入、后端、rerank。
- **测试**：新增 `test/hardening-4.9.18.test.mjs`；修 `entry-body-4.6.7` 的 stream error 语义；`http-security` 断言 413；`daily-sync-cli` 双 HOME 隔离。

## 验证

### 定向回归

7 个文件 50 项：`hardening-4.9.18`、`entry-body-4.6.7`、`rerank`、`open-lease-wait`、`event-time`、`daily-sync-cli`、`http-security`，结果 **50 pass / 0 fail**，耗时 24.6s。

其中 `strict: a stream error is body_unavailable / 400` 在首轮暴露：新 `readJsonBody` 把真实流错误误当成 `allowMissing` 可容忍。修正为“只有预检不可读（无 `on`、`complete===true`、`readable===false`）才在 `allowMissing` 下返回 `{}`；真实流错误在 strict 下继续抛”，复跑通过。

### 双 Node 全量

| 运行时 | 结果 | 耗时 |
|---|---|---|
| Node 22.22.2 | 688 tests / 688 pass / 0 fail / 0 cancelled / 0 skipped | 503576.1307ms |
| Node 24（npx node@24） | 688 tests / 688 pass / 0 fail / 0 cancelled / 0 skipped | 576741.7015ms |

Node 24 首轮 `install-smoke` 因 npx 的 Node 目录没有相邻 `npm-cli.js` 失败；设置 `npm_execpath` 指向本机 npm CLI 后整轮重跑通过，不是产品代码失败。

### 基准与安装

- 20 题代码检索基准：top1 100.0%、top5 100.0%、MRR 1.000、p95 33ms，20/20 PASS。
- ADR-020：10k rows p95 47.7ms、max 49.7ms；100k rows p95 83.4ms、max 91ms，均低于 300ms 预算。
- 1,000 文件索引：cold 195ms · warm 152ms · budget 2000ms。
- 发布包离线安装：`npm pack` 后在空目录 `npm install --offline --omit=dev --ignore-scripts`，added 1 package、0 vulnerabilities；安装包 `dependencies` 为 0，`ffmpeg-static` / `playwright-core` 均不存在。
- `npm pack --dry-run`：`docs/AUDIT-CHECKLIST.md` 在包内，`docs/REVIEW-*.md` 不在包内，`docs/REVIEW-` 命中 0。

## 设计契约

已写入 `docs/DESIGN.md` 6.26：

- 运行时依赖为空；生产安装不得触发 ffmpeg 下载。
- 当前版本 evidence 必填；普通 CI 只跑默认检查，`check:release` 才校验证据提交祖先与证据后源码无变更。
- store 失败关闭顺序：先释放租约、后关句柄。
- 本地日历日统一热力图与 timeline 分组。
- 绝对路径判定跨 Windows/UNC/POSIX；HOME 解析统一。
- 请求体单实现，超限 413，strict 流错误 400。
- 派生索引失败必须可见。
- bind/configureStore 显式契约与宣传脚本绝对路径为已知代价，留待后续版本集中治理。

## 发布与部署

- **GitHub**：代码提交 `59a57b5`，文档/证据提交 `4cb8d22`，已推送 `main`；标签 `v4.9.18` 指向 `59a57b5`。
- **Release**：已创建 `v4.9.18` Release，上传 `omni-update-manifest-v2.json`；`verify-release.mjs` 校验签名、package hash 与 launcher hash 全部一致。
- **签名清单**：schema `omni-update-manifest-v2`，commit `59a57b5a707b1fc6471e8f620dfbe02855cc1d9c`，package hash `52a2694f…`，launcher hash `d7ba3e76…`（15360 bytes）。
- **云主机**：`/home/user/omni-memory-vm` 已快进到 `4cb8d22`，`npm ci --ignore-scripts` 安装 23 个包；`npm run doctor` 报 4.9.18、schema 23、DB integrity ok，0 错误 2 警告（headless 无 7788/Windows 启动器，属预期）。
- **本机 7788**：`OmniMemory7788` 计划任务已切到 `omni-serve-7788-d7ba3e76.exe`；`/health` 返回 `version=4.9.18`、`tools=30`；`hosts/cli.mjs doctor` 为 0 错误 0 警告（http v4.9.18、launcher 已绑定）。

## 取舍与遗留

- **OM-50 缓做**：把 40+ bind 与 20+ 状态清理改成自动注册会动到宿主装配核心，回归面大且没有现时故障；本版只把契约写进 DESIGN 与报告，后续如新增宿主再集中重构。
- **OM-53 不做**：`宣传视频/` 未跟踪、不进入 `files`，只是本机开发脚本；把绝对路径参数化不会改善用户安装，反而扩大本轮范围。
- **OM-55/56 不改**：复核确认原判断不成立，避免为“看起来像问题”的代码引入无收益改动。
- **OM-54 不新增测试**：现有 `P0 concurrent first opens share one migration owner and keep a verified backup` 已覆盖并发备份与单迁移 owner；本轮不再堆叠同类测试。
- **证据口径**：`commitSha=59a57b5` 是代码提交；evidence 与完成报告在随后的 docs 提交中归档。`check:release` 用“证据提交是 HEAD 祖先 + 证据后 `package.json/lib/test/scripts/hosts` 无变更”验证，而不是要求 `commitSha == HEAD`；这是为 docs 收口提交保留的工程化口径。

## 证据

`docs/evidence/4.9.18.json` 记录：

- `tapSha256=89920d41826e8a1d42006282bda869f0f9193b18932b024275e3f330a3b661ed`
- `commitSha=59a57b5`
- `688 tests / 688 pass / 0 fail / 0 cancelled / 0 skipped`
- `# duration_ms 576741.7015`
- `# 10k rows: seed=483ms p95=47.7ms max=49.7ms hitTotal=200 total=1457ms`
- `# 100k rows: seed=6689ms p95=83.4ms max=91ms hitTotal=200 total=8312ms`
- `# 1000-file cold 195ms · warm 152ms · budget 2000ms`
