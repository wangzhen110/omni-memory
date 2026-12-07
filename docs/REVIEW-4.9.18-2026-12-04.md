# 全息记忆 4.9.18 整改独立复核

复核日期 2026-12-04。主审汇编 architecture-reviewer、code-engineer-reviewer、qa-reviewer 三路独立复核结果。复核对象：[4.9.18 完成报告](COMPLETION-4.9.18-2026-12-03.md) 对 [4.9.17 体检报告](REVIEW-4.9.17-2026-12-03.md) 23 条问题的裁决与落地。去重 2 组（OM-38 残留两路命中、注释漂移两路命中），无冲突结论。

## 结论

**完成报告「4 条 P1 已全部修复」不成立。** 4 条 P1 中只有 OM-35 真闭环；OM-36 部分修复且引入新问题、OM-37 同源残留、OM-38 核心逻辑已改但对外输出与时间窗仍不一致。另有一处整改引入的确定性回归：**CI 必红**（OM-36+OM-39 组合）。

- 本轮发现：P0 0 条、**P1 4 条**、P2 12 条（含 3 条文档口径 / 2 条既存范围外）。
- 已发布事实：tag `v4.9.18` → `59a57b5`，Release 已建、云主机与本机 7788 已部署。签名链与 manifest 实测通过，**发布物本身未发现不一致**。
- 风险集中在**门禁可信度**：本机三条门禁全绿的前提是磁盘上恰好放着与 evidence 逐字节相同的归档 TAP；CI 重跑 `npm test` 会重生成 TAP，哈希必变，门禁必红。这不是「CI 绿」的证据。

## 基线与范围

- `package.json` 版本 4.9.18；HEAD `e70d785`（docs 提交）；代码提交 `59a57b5`；tag `v4.9.18` → `59a57b5`。被审 12 个代码文件 `git status` 为空，与 `59a57b5` 一致。
- 工作树不干净：docs 大批历史文档删除；未跟踪 `docs/REVIEW-4.9.14~17`、`宣传视频/`、`.workbuddy/memory/2026-12-03.md`。
- `.test-results.tap` 137829 字节，mtime `2026-12-03 16:51:32 +0800` = `08:51:32Z`；evidence `4.9.18.json` 记 `tapSha256=89920d4…`、`capturedAt=08:51:32.695Z`、688/688。三路独立核对哈希、字节、mtime、逐字引用均一致。
- 三路均只读：未改项目文件、未跑 `npm test`（会删 `.test-results.tap`）、未碰真实 `.db`。可独立核查项与只能引用留证项在文末分开列出。

## 23 条裁决核对总表

| 编号 | 完成报告裁决 | 复核结论 | 本轮编号 |
| --- | --- | --- | --- |
| OM-35 | 修 | 代码与产物真修复；声称「安装回归改 --ignore-scripts」与代码不符 | R-08（文档） |
| OM-36 | 修 | **部分修复**：4.9.17 证据不可自证；组合引入 CI 必红 | **R-01（P1）**、R-05 |
| OM-37 | 修 | **部分修复**：同源早期失败路径仍漏关 | **R-02（P1）** |
| OM-38 | 修 | **部分修复**：分组键已统一，timeline 输出与时间窗仍 UTC | **R-03（P1）**、R-09 |
| OM-39 | 修 | 顺序已改，但与 OM-36 组合致 CI 必红 | 并入 R-01 |
| OM-40 | 修 | 真修复有缺口：diff 白名单漏入口文件、不比工作树、空 catch | R-06、R-11、R-12 |
| OM-41 | 修 | 部分修复：5 死链已消，链接检查只覆盖 5 个文件 | R-07 |
| OM-42 | 修 | 真修复，`npm pack --dry-run` 实测 CHECKLIST 在包内 | — |
| OM-43 | 修 | 真修复，包内 REVIEW 命中 0 | — |
| OM-44 | 修 | **部分修复 + 引入新缺陷**：无界累积、字段共用被抹、两处仍静默 | R-04、R-10 |
| OM-45 | 修 | 真修复；残留既存锁竞态 | R-13（既存） |
| OM-46 | 修 | 真修复有漏网：两个检索 env 仍裸 `Number()` | R-14 |
| OM-47 | 已成立、不改 | 免改判定成立，有回归测试坐实 | — |
| OM-48 | 修 | 真修复；范围外同步命令无超时仅记录 | R-15（范围外） |
| OM-49 | 修 | 真修复；一处注释漂移 | R-08（文档） |
| OM-50 | 缓做 | 免改判定成立，理由表述略强 | R-08（文档） |
| OM-51 | 修 | 部分修复：共享粒度低于声明，limit/错误码未统一 | R-16 |
| OM-52 | 修 | **部分修复 + 引入残余缺陷**：UNC 判定错、POSIX 单段漏判 | **R-17（P1）** |
| OM-53 | 不做 | 免改判定成立 | — |
| OM-54 | 已成立、不新增测试 | 免改判定基本成立 | — |
| OM-55 | 不成立 | 免改判定成立 | — |
| OM-56 | 不成立 | 免改判定成立 | — |
| OM-57 | 修 | 真修复，双 HOME 隔离已落地 | — |

## P1 明细

### R-01（P1，新引入）CI 必红：TAP 哈希门禁与重生成 TAP 冲突

**影响面**：`scripts/check-docs.mjs`、`scripts/check-test-results.mjs`、`.github/workflows/ci.yml`、`package.json`；所有 push/PR 的 CI。

**证据**：`check-docs.mjs:219-223` 无条件把磁盘 TAP 的 sha256 与冻结在 evidence 里的 `89920d4…` 比对，无 `releaseGate` 守卫。`ci.yml:30-35` 顺序为 `npm test` → TAP gate → `npm run check`；`package.json:32-33` 的 `pretest` 删除 TAP，`:33` 重生成。TAP 含 `# duration_ms 576741.7015`（`:4180`）与基准墙钟行，字节每次必变，sha256 必不匹配。架构线本机实测 `check-docs.mjs --release` exit 0，前提是磁盘上恰好放着归档 TAP；QA 线验证「改 1 字节 → sha256 全变」。

**触发**：任何干净 checkout 上跑 `npm test && npm run check`。当前分支已发布，但 CI 门禁实际不可用。

**裁决差异**：完成报告 `:24` 称 CI 顺序改好、TAP 门禁触发；实际门禁组合后自相矛盾。

**建议改法**：把哈希比对移入 `if (releaseGate)`，或 CI 的 `check` 改为 `--no-tap` / 仅 release 校验。

**验收**：干净 checkout 跑 `npm test && npm run check` exit 0；CI 日志出现 `TAP truth gate` 且 check 绿。【待验证：本批未实跑 CI，但为确定性代码路径】

### R-02（P1，OM-37 残留）早期失败路径仍漏关数据库句柄

**影响面**：`lib/store.mjs`；所有宿主启动路径。

**证据**：`store.mjs:1108-1113`、`:1205-1215` 已补 `db.close()`；但 `:1081` 创建 `DatabaseSync` 后、`:1085-1094` 的 5 条 `db.exec`（含 `PRAGMA journal_mode=WAL`、`CREATE TABLE meta`）仍在 try/finally 之外，抛错即漏关原生句柄。与 OM-37 同触发场景：并发宿主启动撞锁或建表失败。

**裁决差异**：完成报告 `:22` 称「失败路径先关 DatabaseSync」属实但不完整。属既存缺陷，非本轮引入。

**建议改法**：把 `:1085-1094` 纳入统一 try，catch 中 `db.close()` 后重抛。

**验收**：注入 `exec` 抛错后重试 N 次，打开句柄数不增长。

### R-03（P1，OM-38 残留）时间口径三处不一致

**影响面**：`lib/tool-definitions.mjs`、`lib/time-range.mjs`、`test/event-time.test.mjs`、`docs/DESIGN.md`、完成报告。

**证据**：核心分组已改本地日键（`lib/time-range.mjs:155-162,173-179`、`lib/search.mjs:1325-1329,1365`、SQLite 侧 `index.js:358-365` 保持 localtime）。残留三处：
1. `lib/tool-definitions.mjs:1640,1643-1645` 的 `memory_timeline` 输出仍 `toISOString().slice(0,10)`（UTC）；
2. `lib/time-range.mjs:27-33,55-59,137-146` 仍以 `Date.UTC` 解析日期与 from/to：UTC+8 下本地 01:00 记入 `2026-01-01` 桶，却被 `timeRange.from=2026-01-01` 过滤掉；
3. `lib/time-range.mjs:155-160` 的 `localDateKey(NaN)` 返回字面量 `"NaN-NaN-NaN"`（旧 `toISOString` 抛 RangeError），异常日键会进入分组键与工具输出。

`test/hardening-4.9.18.test.mjs:37-42` 只测 `timeGroupKey`，未测两处输出一致与窗口边界。DESIGN `:657` 与完成报告 `:23,86` 点名「memory_timeline 统一」，与代码不符。

**裁决差异**：完成报告 `:23` 称已统一，实际只是分组层统一。

**建议改法**：把 `memory_timeline` 渲染与 `normalizeTimeRange` 日界改本地日键；非法 ms 回退 0 或抛明确错误。或修正 DESIGN/报告措辞并注明时间窗仍 UTC（功能缺陷仍在）。

**验收**：东八区 01:00 样本的热力图日键、enumerate 桶键、timeline 输出、`timeRange.from` 命中四者一致；跨月/跨年/DST 各一例；非法输入不产生 `NaN-NaN-NaN`。

### R-17（P1，OM-52 改出新问题）UNC 路径判定正则缺陷

**影响面**：`lib/store.mjs`、`test/hardening-4.9.18.test.mjs`、`docs/DESIGN.md` 6.26；影响 `memory_write` 的 scope 判定。

**证据**：`lib/store.mjs:508` 正则 `\\\\[^\\s/]+[\\/][^\\s]+` 的字符类 `[^\\s/]` 实为「非反斜杠、非字母 s、非斜杠」——`\s` 被写成了字面 `s` 与反斜杠。实测 `\\host\dir` = false、`\\srv\d` = false、`\\abc\dir` = true。同类文本 `这个偏好放在 \\server\share\notes` → global/0.8，`\\abc\mod\notes` → project/0.85。POSIX 单段 `/tmp` 也不命中，而 `D:/x` 命中。`test/hardening-4.9.18.test.mjs:31-35` 只覆盖盘符与多级 POSIX，UNC 未测。完成报告 `:37` 与 DESIGN `:661` 称「覆盖盘符、UNC、POSIX」不成立。

**影响**：同一类 UNC 路径落进不同 scope 层，用户可见的归类错误；且属整改引入的回归，比原 P2（Windows 盘符硬编码）更严重。

**建议改法**：两处类改为「非反斜杠+非空白」`[^\\\s/]`，POSIX 分支允许单段，并补 UNC/单段回归。

**验收**：`\\server\share\notes` 与 `\\abc\mod\notes` 同判 project/0.85；`/tmp` 与 `D:/x` 同置信；普通文本无误命中。

## P2 明细

| 编号 | 问题与证据 | 建议改法 / 验收 |
| --- | --- | --- |
| R-04（新引入） | OM-44：`store.mjs:2077` `state.lastError = state.lastError ? \`${state.lastError}; ${message}\` : message` 每次追加不清零，`:2603` 原样外抛。语义关闭或 hashed 后端持续失败时，长驻进程内存与 health 响应体无限膨胀。 | 只保留最近一条或截断（`slice(-2000)`）；循环触发 1000 次失败后长度有上限。 |
| R-05 | OM-36：4.9.17 evidence 的 `tapSha256=73fdfb99…`（137775B）不可自证——该 TAP 已被 4.9.18 覆盖，git 全史无归档（`git log --all -- '*4.9.17*.tap'` 空），`check-docs.mjs:206` 只校验当前版本。完成报告头部「4 条 P1 全修复」措辞偏强。 | 归档 4.9.17 TAP 并增历史版本哈希校验；无法补则标注「4.9.17 证据自述、不可复核」。 |
| R-06 | OM-40：`check-docs.mjs:239` diff 白名单仅 `package.json lib test scripts hosts`，漏 `index.js`/`client.js`/`models`/`locale`/manifest；对比 `check-test-results.mjs:95` 含入口文件。旧证据配新入口代码可过 `check:release`。 | 白名单补齐入口与静态资源目录，或 `check:release` 串联 `check-test-results.mjs`。验收：改 `index.js` 保留归档 TAP 跑 `check:release` 应为 1。 |
| R-07 | OM-41：`check-docs.mjs:198` 链接检查只查 README/AGENTS/UPDATES/AUDIT-CHECKLIST/MCP README 5 个文件；已发包的 `DESIGN.md:167`、`PUBLIC-QA.md:51`、`QUICKSTART.md:76,98` 仍有 4 条断链（指向不存在的 `ADR/017-http-security.md`、`docs/docs/BENCHMARKS.md` 等）。 | 链接检查遍历 pack 白名单全部 md，修 4 条相对路径。验收：全仓 md 链接扫描 0 broken。 |
| R-09 | OM-38 代码线补充：`localDateKey(NaN)` 产生 `"NaN-NaN-NaN"`（已并入 R-03，此处仅记录双路命中）。 | 同 R-03。 |
| R-10 | OM-44 部分修复：`store.mjs:2192,2199` 的 `lastError` 与语义 worker 共用，被 `noteSemanticFailure`/`clearSemanticFailure` 覆盖抹掉；`:1926` `catch { /* backfill is best effort */ }`、`:2691` `catch { errors+=1 }` 仍纯静默。DESIGN 6.26「派生索引失败必须可见」未完全满足。 | 派生失败存独立字段 `derivedLastError`；1926/2691 接 `noteDerivedFailure`。 |
| R-11 | OM-40：`check-docs.mjs:239` 只比 `commitSha..HEAD` 已提交历史，不比工作树；脏树中未提交的入口/库改动不被发现（当前工作树 clean，非现时故障）。 | 增加工作树 `git diff --name-only` 对白名单路径的非空检查。 |
| R-12 | `check-docs.mjs:224-227` 用 `catch{}` 静默吞 `git rev-parse HEAD` 失败；release 模式无 `.git` 时祖先/源码检查整段跳过，仍可能 exit 0 打出「documentation is consistent」。 | releaseGate 下 HEAD 取不到显式 FAIL。 |
| R-13（既存） | OM-45 残留：`daily-sync.mjs:198-201` releaseApplyLock 先 read 校验 pid 后 unlink，两步间若租约被判陈旧（`:184-186`，30 分钟 TTL）并被新进程抢占，会删新 owner 的锁。 | 带 owner 校验的原子删除，或记录 fd/inode 比对后删。 |
| R-14 | OM-46 漏网：`lib/search.mjs:1680-1681` 的 `OMNI_SEARCH_EXPAND_SEEDS/BOOST` 仍裸 `Number()`，非法值 → NaN → `slice(0,NaN)` 空切片，上下文扩展静默失效。另 `boundedInt`（`lib/env.mjs:14`）把 `OMNI_EMBED_TIMEOUT_MS` 钳到 500..300000，改变原合法值语义（属有意硬化，需确认）。 | `search.mjs:1680-1681` 改 `boundedInt(...,48,1,48)` / `(...,0.3,0.1,1)`。 |
| R-15（范围外） | OM-48 只覆盖 doctor/daily-sync；其余同步子进程仍无 timeout：`scripts/check-docs.mjs:226,231,239`、`check-update-log.mjs:23`、`update-log.mjs:22`、`tap-evidence.mjs:61`、`install-launcher.mjs:31,56,69`、`uninstall-launcher.mjs:25`、`install.mjs:102`、`sign-release.mjs:89,93,103,118`。非本次引入。 | 若需全覆盖，统一经带默认 timeout 的 `run()` 包装。 |
| R-16 | OM-51：`lib/http-body.mjs:20-87` 单读体实现真新增，但 `hosts/http/server.mjs:26,81-83,168-175` 只复用 `readBodyText`，仍自带 JSON.parse/错误映射，limit 4MB vs REST 64KB（`lib/read-routes.mjs:825`）。DESIGN `:660` 称「超限统一 413 + -32600」，REST `:830` 返回 `{ok:false,error}` 不带 -32600；非 strict 端点经 `http-body.mjs:67-70` 把超限吞为 `{}`。 | `serveMcp` 直接调 `readJsonBody(req, limit, {strict:true,allowMissing:false})` 统一映射；或收敛 DESIGN 措辞、显式列出各路径 limit 与 lenient 语义。 |
| R-08（文档口径，3 项合并） | ①`test/install-smoke.test.mjs:242` 是 `--omit=dev` 未加 `--ignore-scripts`，`Dockerfile:16` 同理，与报告 `:20`/DESIGN `:653` 逐字不符（当前因运行时依赖为空而安全）；②`scripts/reference-to-memory.mjs:77-78` 注释仍称「空字符串是 falsy，index.js 回落 ~/.dsh」，但 `:76` 已赋绝对路径；③完成报告 `:35` 称「评审本身只要求记录代价」，REVIEW `:103` 实际给了改法与验收「新增宿主只改 1 个清单文件」。 | 三条安装路径命令一致；删改过时注释；报告改为「评审建议重构，本版基于风险裁决缓做，验收项顺延」。 |

## 已核查未发现问题

- **签名与发布契约**（架构线 + QA 线）：`omni-update-manifest-v2.json` schema/commitSha/tag/版本与 `package.json` 一致；`packageJsonSha256=52a2694f…`、`launcherSha256=d7ba3e76…`（15360B）本地重算一致；固定公钥验签 ok；`node scripts/verify-release.mjs --tag v4.9.18` 远端 OK；tag→`59a57b5`；DESIGN/CHANGELOG/REFERENCE 版本均 4.9.18。
- **依赖归零与打包**：`package.json` 无 `dependencies`，ffmpeg/playwright 仅在 devDependencies；`npm pack --dry-run --json` 实测 361 文件、宣传视频 0、REVIEW 0、AUDIT-CHECKLIST 在包内；运行时代码零引用成立。
- **HOME 收敛**：`lib/home.mjs:12-15` 单点定义，10 个调用点全部收敛；与 `cc8fa64` 逐点 diff，`OMNI_HOME→DSH_HOME→~/.dsh` 优先级未变。
- **锁获取与安全**：`daily-sync.mjs:163-192` 单 fd、`fd!==undefined` 才 unlink、EEXIST 不误删；租约 token 比对（`:2745-2787`）未发现关闭他人句柄。
- **请求体数据流**：`lib/http-body.mjs` 客户端中途断连以 `body_unavailable` reject、超限 `resume` drain、strict/allowMissing 矩阵与旧实现语义等价；`test/entry-body-4.6.7` 与 `http-security` 断言存在且与代码一致。
- **免改判定**：OM-47（`rerank-provider.mjs:61` 写入前 `Number.isFinite`，`search.mjs:1612/1644/1650` 三层拦截 + `test/hardening-4.9.18.test.mjs:44-52`）、OM-54（`test/migration.test.mjs:199` 并发首开 + 备份校验）、OM-55（STATIC_CACHE 以绝对路径为 key 单条覆盖）、OM-56（三处 setTimeout 均紧邻 clearTimeout）——四条判定依据属实。
- **OM-57**：`test/daily-sync-cli.test.mjs:15-24` runIn 同时注入隔离 `OMNI_HOME` 与 `DSH_HOME`。
- **无越层调用**：`lib/**` 中无 import 指向 `index.js` 或 `hosts/`，符合既定无环取舍。

## 执行顺序建议

| 批次 | 内容 | 判据 |
| --- | --- | --- |
| 批次 1（阻断 CI / P1） | R-01、R-02、R-03、R-17 | R-01 必须先修并重跑一次真实 CI；R-17 是整改引入的回归；R-02/R-03 是上轮 P1 残留 |
| 批次 2（门禁可信度） | R-05、R-06、R-11、R-12 | 补 4.9.17 证据或标自述；白名单补齐入口；工作树与无 .git 场景堵空门 |
| 批次 3（代码健壮性） | R-04、R-10、R-13、R-14、R-16 | 新引入缺陷优先（R-04），其余为残留与漏网 |
| 批次 4（文档与记录） | R-07、R-08、R-15 | 断链、口径对齐、范围外 timeout 记录 |

**评审阶段零改码，以上均待老板确认后执行。**

## 局限

- 三路均未跑 `npm test`、未实跑 CI、未做离线安装与 20 题基准、未验证真实 DSH 宿主与云端部署。
- **本批可独立核查**：688/688 与 TAP 一致、50 项定向声明数、TAP/evidence 哈希字节 mtime、完成报告逐字引用 5 行、pack 内容、manifest 两个哈希与 `verify-release`、祖先关系、标签指向。
- **只能引用留证**：Node 22/24 全量实跑与耗时、离线安装结果、20 题检索基准（不在 TAP 中）、GitHub Release 线上状态、云主机与 7788 部署。
- R-01 为静态确定性代码路径推导，未实跑 CI；需在真实 push/PR 矩阵确认。
- 工作树大批 docs 删除未逐份比对内容差异，仅核查可观测的断链与打包后果。
