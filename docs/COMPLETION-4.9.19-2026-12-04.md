# 4.9.19 完成报告（2026-12-04）

## 结论

4.9.19 处理 4.9.18 独立复核的 **4 条 P1、12 条 P2**，按“先复核事实、收益、风险、替代方案，再裁决”的规则直接修复，并重跑双 Node 全量、基准、门禁、离线安装与发布链。复核单基线为 `e70d785`（4.9.18 docs 提交）、代码提交 `59a57b5`；本轮代码提交 `27f6970`。

本轮没有 P0。4 条 P1 全部收口：CI 不再把新 TAP 与冻结哈希绑定；`openStore` 早期 `db.exec` 失败先关句柄；日期型时间窗、timeline 输出、事件 `date` 全部统一宿主本地日历日；UNC 与 POSIX 单段绝对路径同判。P2 中 9 条修代码/门禁，3 条修文档口径，R-15 为范围外但一并补超时，R-09 并入 R-03。

## 复核基线与裁决口径

- 复核单：`docs/REVIEW-4.9.18-2026-12-04.md`；原始统计 P0 0 / P1 4 / P2 12（含 3 条文档口径、2 条既存范围外）。
- 基线：HEAD `e70d785`；代码 `59a57b5`；tag `v4.9.18` → `59a57b5`。
- 复核顺序：先查全息记忆 `problem-key` 与踩坑，再对照源码、测试、官方文档与实测；每条先列事实、收益、风险、替代方案，再裁决。
- 本轮不改变普通写读语义，不新增运行时依赖；所有改动围绕门禁可信度、时间/路径一致性、失败可见性、锁竞态与请求体边界。

## 复核与裁决

| 编号 | 级别 | 复核事实 | 裁决 | 落地 |
|---|---|---|---|---|
| R-01 | P1 | `check-docs` 无条件比对 TAP SHA；`npm test` 每次重生成 TAP，干净 checkout 的 CI 必红 | 修 | 哈希比对只在 `--release` / `OMNI_RELEASE_GATE=1` 执行；普通 CI 仍校验 TAP 完整性、失败数、声明测试数 |
| R-02 | P1 | `openStore` 创建 `DatabaseSync` 后的 5 条 `PRAGMA` / `CREATE TABLE meta` 仍在 try 外，抛错漏关原生句柄 | 修 | 早期 `db.exec` 全部纳入 try；失败先 `db.close()` 再重抛 |
| R-03 | P1 | 分组键已本地化，但 `memory_timeline` 输出、`timeRange` 日界、事件 `date` 仍 UTC；`localDateKey(NaN)` 产生 `NaN-NaN-NaN` | 修 | 新增 `localMs`/`dateOnlyParts`；日期型窗口按本地日解析，`to` 取次日本地零点减 1ms；timeline、`rangeOut`、事件 `date` 统一 `localDateKey`；非法毫秒回退 `1970-01-01` |
| R-04 | P2 | `lastError` 每次追加不清零，长驻进程与 health 响应体可无限膨胀 | 修 | `derivedLastError` 只保留最近一条并截断 2000 字；新增 `derivedFailureCount`、`derivedLastFailureAt` |
| R-05 | P2 | 4.9.17 evidence 的 TAP 已被 4.9.18 覆盖，git 全史无归档，哈希不可自证 | 标注 | 不伪造 TAP；`docs/evidence/4.9.17.json` 写 `tapArchived:false` 与 `verification` 自述；新增 `docs/evidence/README.md`；4.9.18 报告加复核更正 |
| R-06 | P2 | `check:release` 源码 diff 白名单漏 `index.js`/`client.js`/`models`/`locale`/`package-lock.json` 等，旧证据可配新入口 | 修 | 白名单补入口、静态资源、`package-lock.json`、`Dockerfile`、`.github`；保留 30s git 超时 |
| R-07 | P2 | 链接检查只覆盖 5 个文件；`DESIGN`、`PUBLIC-QA`、`QUICKSTART` 仍有 4 条断链 | 修 | 递归扫描发布包内全部 Markdown（排除内部 REVIEW/AUDIT 与 vendored model card）；修 4 条相对路径，当前 0 broken |
| R-08 | P2 | 安装 smoke / Dockerfile 未带 `--ignore-scripts`；`reference-to-memory` 有过时 HOME 注释；OM-50 措辞过强 | 修文档 | 两条安装命令补 `--ignore-scripts`；删除过时注释；OM-50 改为“评审建议重构，本版裁决缓做，验收项顺延” |
| R-09 | P2 | `localDateKey(NaN)` 与 R-03 双路命中 | 并入 R-03 | 同 R-03，不单列代码改动 |
| R-10 | P2 | 派生索引 `lastError` 与语义 worker 共用会被覆盖；两处 `catch` 仍纯静默 | 修 | `indexBigrams`、`backfillBigrams`、hashed `backfillVectors` 接入 `noteDerivedFailure`；新接入路径不再过滤 `no such table`，仅既存两处保留忽略 |
| R-11 | P2 | `check:release` 只比已提交历史，脏工作树的源码改动不被发现 | 修 | 增加 `git status --porcelain` 对白名单路径的检查，未提交源码直接失败 |
| R-12 | P2 | 无 `.git` 时 `git rev-parse HEAD` 失败被 `catch{}` 吞掉，release 模式可空门通过 | 修 | release 模式取不到 HEAD 显式 FAIL；祖先/源码/工作树检查不再静默跳过 |
| R-13 | P2 | apply 锁先读 pid 再 `unlink`，陈旧锁被新 owner 抢占后会误删新锁 | 修 | 锁内容加随机 token；释放校验 pid+token；陈旧锁先 rename 到隔离名，复核 mtime/owner，发现新 owner 则还原，最后才删除 |
| R-14 | P2 | `OMNI_SEARCH_EXPAND_SEEDS/BOOST` 仍裸 `Number()`，非法值产生 NaN 空切片 | 修 | seeds 走 `boundedInt(...,1,48)`，boost 走新增 `boundedNumber(...,0.1,1)`；小数不截断，空值/非法值回退默认 |
| R-15 | P2（范围外） | 发布/安装同步子进程无统一超时，异常时可无限挂起 | 修 | `check-update-log`、`update-log`、`tap-evidence`、`install-launcher`、`uninstall-launcher`、`install`、`sign-release` 补 30s（大 blob 60s）超时；`check-docs` git 调用 30s |
| R-16 | P2 | `serveMcp` 仍自带 `JSON.parse`，与 REST 两套请求体读取；limit/错误码未统一 | 修 | MCP 改用 `readJsonBody(req, 4MB, {strict:true, allowMissing:false})`；413 + `-32600`，非法对象 `-32600`，空体/坏 JSON `-32700`；REST 保留 64KB 与既有 strict/lenient 语义，DESIGN 6.27 写明“同一读取器、不同上限” |
| R-17 | P1 | `ABSOLUTE_PATH_HINT` 的 `[^\\s/]` 被写成字面 `s` 与反斜杠，UNC 不命中；POSIX 单段 `/tmp` 漏判 | 修 | 正则改为 `[^\\\s/]` 语义，覆盖 `\\server\share`、`//server/share`、`/tmp`、`D:/x`；补 UNC/POSIX 回归 |

## 主要代码变更

- **门禁**：`scripts/check-docs.mjs` 的 TAP 哈希只 release 校验；证据提交/源码 diff/工作树/无 `.git` 四条 release 检查补齐；链接扫描覆盖发布包 Markdown。
- **时间**：`lib/time-range.mjs` 新增 `localMs`、`dateOnlyParts`；`lib/tool-definitions.mjs` 的 timeline 与 `rangeOut`、`lib/event-index.mjs` 的事件 `date` 统一本地日。
- **存储**：`lib/store.mjs` 早期 `db.exec` 失败关库；UNC/POSIX 正则修正；派生错误独立有界；bigram/向量回填失败可见。
- **锁与子进程**：`scripts/daily-sync.mjs` 的 apply 锁加 owner token 与隔离清理；7 个发布/安装脚本补外部命令超时。
- **HTTP**：`hosts/http/server.mjs` 的 MCP 复用 `readJsonBody`，统一 JSON-RPC 错误映射；REST 保持 64KB 上限。
- **测试**：新增 `test/review-4.9.19.test.mjs` 6 项；`event-time`/`event-index` 断言改本地日；`gates-4.6.4` 新增“普通 check 不绑定 fresh TAP 哈希”；`install-smoke` 改 `--ignore-scripts`。
- **文档**：`DESIGN` 6.27 固化新契约；`CHANGELOG` 增 4.9.19；`REFERENCE` 更新时间窗本地日语义；`README` 计数按 TAP 真值改为 695。

## 验证

### 定向回归

- `test/review-4.9.19.test.mjs`：本地日窗口、跨月/跨年、本地 01:00 归属、非法日键、UNC/POSIX、派生错误有界、fractional env，**6/6 通过**。
- `test/event-time.test.mjs` + `test/event-index.test.mjs`：**29/29 通过**。
- `test/gates-4.6.4.test.mjs`：**9/9 通过**，含“普通 check-docs 不绑定归档 TAP 哈希”。
- `test/http-security.test.mjs`：MCP 坏 JSON/4MB 超限用例通过；空体断言在 `test/entry-body-4.6.7.test.mjs:79`。
- 5 文件联合定向 **53/53 通过**（review、event-time、event-index、gates、http-security）。

### 双 Node 全量

| 运行时 | 结果 | 耗时 |
|---|---|---|
| Node 22.23.2 | 695 tests / 695 pass / 0 fail / 0 cancelled / 0 skipped | 495117.935ms |
| Node 24.23.0 | 695 tests / 695 pass / 0 fail / 0 cancelled / 0 skipped | 570461.6549ms |

Node 22 全量在提交 `27f6970` 上重跑，TAP 与 `docs/evidence/4.9.19.json` 逐字节对应。

### 基准与安装

- 20 题代码检索基准：**20/20 PASS**，top1 100.0%、top5 100.0%、MRR 1.000、p95 39ms；索引 591 files / 1772 symbols / 34 APIs / 1101 edges，cold 307ms。
- ADR-020：`# 10k rows: seed=486ms p95=45.8ms max=48.3ms hitTotal=200 total=1501ms`；`# 100k rows: seed=5439ms p95=62.1ms max=62.9ms hitTotal=200 total=6824ms`。
- 1,000 文件索引：`# 1000-file cold 196ms · warm 151ms · budget 2000ms`。
- 离线安装：`npm pack` 后在空目录 `npm install --offline --omit=dev --ignore-scripts`，运行时依赖 0；`install-smoke` 在 Node 22 全量中通过。
- 包内容：`npm pack --dry-run` 不含 `REVIEW-*`，含 `docs/AUDIT-CHECKLIST.md`，不含 `宣传视频/`。

## 设计契约

已写入 `docs/DESIGN.md` 6.27：

- TAP 哈希只在 `check:release` 校验；普通 CI 只校验 TAP 完整性与新鲜度。
- `check:release` 校验证据提交祖先、证据后源码 diff、工作树干净；无 `.git` 时必须显式失败。
- 日期型 `eventAt`/`timeRange`、timeline、事件 `date`、enumerate 分组、热力图统一宿主本地日历日。
- 绝对路径判定覆盖盘符、UNC（反斜杠/正斜杠）、POSIX 多段与单段。
- 派生索引失败写独立 `derivedLastError`，不覆盖语义 worker 的 `lastError`。
- apply 锁带 `pid + token`；陈旧锁隔离复核后清理。
- REST 64KB、MCP 4MB，共用 `lib/http-body.mjs` 的 strict 读取与 413 语义。
- 历史 evidence 无法归档时标注 `tapArchived:false`，报告不得把自述值写成可独立复核。

## 发布与部署

- **GitHub**：`main` 已推送至 `34da33c`（代码 `27f6970` + docs `8d6e3e7` + update-log `34da33c`）；标签 `v4.9.19` 指向代码提交 `27f69706aef4789cc70a2015d5bbf6698c833f3b`。
- **Release**：已创建 `v4.9.19`，release_id `468555818`，地址 `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.19`；资产 `omni-update-manifest-v2.json`，asset_id `829863320`，632 bytes。
- **签名清单**：package hash `f1561b20d59af10100fadf7469839139bd542333894d75c12fd1cdf20b49cfc2`；launcher 未改，仍为 `d7ba3e7696b2113c24c2f22f8f535b27ae38e7dd5e6cf5f7df237d0d4bb6dce4`（15360 bytes）。`scripts/verify-release.mjs --tag v4.9.19` 返回 `OK: signature, package hash, and launcher hash are consistent`。
- **云主机**：`/home/user/omni-memory-vm` 已快进到 `34da33c`；`npm test` 为 **695 tests / 690 pass / 0 fail / 5 skipped**（Windows 启动器 2 项、locomo 数据缺失 2 项、大小写路径 1 项按设计跳过），`duration_ms 118164.417207`；`check-test-results` 与 `npm run check` 通过，doctor 0 错误 2 警告（headless 无 7788、Windows 启动器）。
- **本机 7788**：计划任务 `OmniMemory7788` 保持 `omni-serve-7788-d7ba3e76.exe`；重启后 `/health` 为 `version=4.9.19`、`tools=30`、`project=proj:全息记忆#30534c`；`/omni-memory/status`、`/overview`、`/search?q=4.9.19&limit=3` 均正常；doctor 0 错误 0 警告（DB 50.2 MiB / schema 23 / 2413 notes / 61 facts）。
- **部署结果**：代码、docs、tag、Release、manifest、云主机、7788 与证据链均已落地；记忆回写与合并汇总见同日发版汇总。

## 取舍与遗留

- **R-05 不伪造 TAP**：4.9.17 的 TAP 已被 4.9.18 覆盖，补造归档会制造假证据；本版改为标注不可复核，并把 4.9.18 报告的过强结论改回事实。
- **R-06 白名单不是全覆盖**：发布门禁覆盖源码、入口、模型、locale、Dockerfile 与 CI；`README`/`docs` 属于证据提交后的允许变更，不纳入源码 diff。
- **R-13 保留 30 分钟 TTL**：隔离 rename 解决删除竞态，但 TTL 仍是“陈旧”的唯一判据；跨机时钟偏差场景需后续用锁内容时间戳进一步收紧。
- **R-15 只补同步子进程**：未把所有异步 `spawn` 统一包装，避免扩大改动面；已有 30s/60s 超时覆盖发布与安装主链。
- **R-16 不统一 limit**：REST 64KB 是既有契约，MCP 4MB 是批量需要；强行统一会破坏 REST 兼容性，因此统一的是读取器与错误映射，不统一上限。
- **R-17 正则仍不是路径解析器**：目标是 scope 判定的保守提示，不是文件系统校验；普通文本含 `/` 仍可能被提示为绝对路径，单段 POSIX 路径按 0.85 计入项目信号，不能被描述成“低置信度”。
- **无 TAP 的独立 `npm run check`**：正式发布流程要求先 `npm test` 生成 TAP 再 `check`；全新克隆若直接 `npm run check`，`check-docs` 会以静态声明下界 691 对比 README 695，产生 4 条 README/DESIGN mismatch。该缺口不影响带 TAP 的 CI 与发布链，4.9.20 已改为无 TAP 时使用 README 声明数并打印 `counts unverified`，有 TAP 时声明数仍是下界。

## 证据

`docs/evidence/4.9.19.json` 记录：

- `tapSha256=9037eb8ef1f89dabb9d8f71e6dddf890dc3ca1342bc653b2559a59c14bef39a0`
- `commitSha=27f6970`
- `695 tests / 695 pass / 0 fail / 0 cancelled / 0 skipped`
- `# duration_ms 495117.935`
- `# 10k rows: seed=486ms p95=45.8ms max=48.3ms hitTotal=200 total=1501ms`
- `# 100k rows: seed=5439ms p95=62.1ms max=62.9ms hitTotal=200 total=6824ms`
- `# 1000-file cold 196ms · warm 151ms · budget 2000ms`
