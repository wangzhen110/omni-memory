# 全息记忆 4.9.17 发布前全维度代码体检

评审日期 2026-12-03。主审汇编 architecture-reviewer、code-engineer-reviewer、qa-reviewer 三路独立审查结果。去重 1 组（两个成员同时命中宣传视频依赖问题），冲突 0 组。分级口径：P0 正确性/数据丢失/崩溃/漏测致事故；P1 功能缺陷/性能退化/泄露竞态/维护风险；P2 优化与规范。

## 基线与范围

- 项目根 `D:/xiangmu/全息记忆`，`package.json` 版本 **4.9.17**，分支 `main`，HEAD `cc8fa64`。
- 工作树不干净：`package.json` / `package-lock.json` / `AGENTS.md` 有改动；`docs/` 下 48 个历史 COMPLETION 与复核报告被删除；未跟踪 `docs/AUDIT-CHECKLIST.md`、`docs/REVIEW-4.9.14/15/16`、`宣传视频/`。**本次审的是当前工作树实际状态**。
- 规模：223 个自研 JS/MJS 文件约 3.38 万行（排除 `lib/vendor/*`、`models/*`、`宣传视频/*`）。热点：`lib/store.mjs` 3818、`lib/tool-definitions.mjs` 1955、`lib/search.mjs` 1829、`lib/project-index.mjs` 1545、`client.js` 1482。
- 覆盖维度按 [审计清单](AUDIT-CHECKLIST.md)：工程规范与架构、代码质量、业务契约、数据完整性、隐私与防御性、兼容性、性能、测试与 CI、发布与 UX。
- 三路均只读：未改项目文件、未跑 `npm test`、未触碰真实 `.db` 与 `.test-results.tap`。QA 线实跑 `npm pack --dry-run`、断链与 mtime 核查、源码静态核对；其余测试数字为引用留证，非本批实跑。
- 汇总：**P0 0 条、P1 4 条、P2 19 条（其中 4 条待验证）**。放行与否由老板决定，本清单不改任何代码。

## 分级总表

| 编号 | 级别 | 来源 | 问题 |
| --- | --- | --- | --- |
| OM-35 | P1 | QA-02 + 架构 P1-2 | 宣传视频工具链混入生产 dependencies，发布产物与安装回归受影响 |
| OM-36 | P1 | QA-01 | 4.9.17 无证据 JSON，且证据交叉门禁为空门 |
| OM-37 | P1 | CE-01 | 租约等待超时抛错时 `DatabaseSync` 句柄泄漏 |
| OM-38 | P1 | 架构 P1-1 | “天”的口径在热力图与时间线两套功能里不一致 |
| OM-39 | P2 | QA-03 | CI 未走 `verify` 链，TAP 真值门全程不触发 |
| OM-40 | P2 | QA-07 | 无 TAP 绑定当前 HEAD 与源码新鲜度的门禁 |
| OM-41 | P2 | QA-04 | docs 大批删除后 README/UPDATES 留有 5 个死链 |
| OM-42 | P2 | QA-05 | AGENTS.md 链接的审计清单被 files 白名单排除 |
| OM-43 | P2 | QA-06 | REVIEW 内部评审文档被 npm pack 打包外发 |
| OM-44 | P2 | CE-07 | 派生索引写入的 best-effort catch 静默吞异常 |
| OM-45 | P2 | CE-03 | apply 锁的建锁与写内容分两步，crash 窗口可误删他人锁 |
| OM-46 | P2 | CE-04 | `OMNI_SEMANTIC_BATCH` 非法值产生 NaN，语义召回静默失效 |
| OM-47 | P2 | CE-05 | rerank 非有限分值污染加权排序 |
| OM-48 | P2 | CE-06 | `execFileSync` 多处无 timeout，外部命令挂起会卡死诊断 |
| OM-49 | P2 | 架构 P2-3 | HOME 解析同一语义散落 11 处 |
| OM-50 | P2 | 架构 P2-4 | 手工 bind 符号清单与 configureStore 重置清单构成隐性契约 |
| OM-51 | P2 | 架构 P2-5 | REST 与 MCP 两套请求体读取实现，上限与失败语义不同 |
| OM-52 | P2 | 架构 P2-6 | scope 判定词表硬编码 Windows 盘符 |
| OM-53 | P2 | 架构 P2-7 | 宣传脚本硬编码绝对机路径 |
| OM-54 | P2 待验证 | CE-02 | 备份临时文件名的并发碰撞风险 |
| OM-55 | P2 待验证 | CE-08 | 静态资源缓存多版本常驻的内存风险 |
| OM-56 | P2 待验证 | CE-09 | 前端搜索防抖定时器未见清理 |
| OM-57 | P2 待验证 | QA-08 | `daily-sync-cli.test.mjs` 未隔离 DSH_HOME |

## P1 明细

### OM-35（P1）宣传视频工具链混入生产依赖

**影响面**：`package.json`、`package-lock.json`、签名 manifest、`test/install-smoke.test.mjs`、README、CI。

**证据**：`package.json:136-139` 将 `ffmpeg-static ^5.3.0`、`playwright-core ^1.65.2` 放入 `dependencies`。运行时代码（排除 `node_modules/`、`宣传视频/`）零引用，仅未跟踪的 `宣传视频/remotion-shorts/*.mjs` 使用。`package.json:77-113` 的 files 白名单不含 `宣传视频/`，发布包里没有使用者。`package-lock.json:131-137` 显示 `ffmpeg-static` 有 `hasInstallScript:true`、GPL-3.0，`node_modules/ffmpeg-static/install.js:169-174` 会从 GitHub 下载约 82MB 二进制；`verify-release.mjs:117-120` 已明确记录 GitHub 下载受阻场景。README 宣称的离线/零依赖卖点与此冲突。工作树 `package.json` 哈希与 manifest 记录（76c468…/282d9f…）均不同，当前工作树**不是已签名版本**。历史 4.9.8~4.9.11 刻意不提交这两项。

**复现**：`npm pack --dry-run` 检查包内无使用者；干净目录 `npm install --omit=dev` 会触发 ffmpeg 联网下载。

**建议改法**：从 `dependencies` 移除，降为 `devDependencies`，或让 `宣传视频/` 自带独立 `package.json` 管理；`install-smoke` 增加 `--ignore-scripts` 或断言无网络。**任何改动后必须重新生成签名 manifest**。

**验收**：离线目录 `npm install --offline` 成功且不出现 ffmpeg 下载；pack 产物不含 ffmpeg；签名 manifest 哈希与新 `package.json` 一致。

### OM-36（P1）证据链缺失且证据门禁为空门

**影响面**：`scripts/check-docs.mjs`、`docs/evidence/`、`docs/COMPLETION-4.9.17.md`、`docs/RELEASE-CHECKLIST.md`。

**证据**：`docs/evidence/4.9.17.json` 不存在（`git ls-files` 亦为空）。RELEASE-CHECKLIST 规定的 `commitSha`/`tapSha256`/`capturedAt` 落证缺失；`COMPLETION-4.9.17.md:98-134` 的 TAP 行为手工抄录，无归档可比对。`scripts/check-docs.mjs:180-191` 用 `if (existsSync(evidenceFile))` 包裹交叉校验：证据文件缺失时该检查根本不执行、不报 FAIL。

**复现**：删除任一版本 evidence JSON 后跑 `npm run check`，证据交叉校验静默跳过。

**建议改法**：补跑 `node scripts/tap-evidence.mjs` 生成 4.9.17 证据 JSON 并提交；把 `check-docs` 的门禁改为「缺 evidence 即 FAIL」，去掉 `existsSync` 包裹。

**验收**：`check-docs` 输出出现 "completion report quotes archived TAP evidence" 且 exit 0；证据 JSON 的 `summaryLine`/`durationLine` 与 COMPLETION 逐字一致。

### OM-37（P1）租约超时抛错时数据库连接泄漏

**影响面**：所有宿主启动路径（`index.js`、`client.js`、`hosts/*`）；`lib/store.mjs`。

**证据**：`lib/store.mjs:1076` 创建 `DatabaseSync`，`:1096-1105` 拿租约失败时直接 `throw`，未用 try/finally 包住 `db`。另一进程持有 `open-maintenance` 租约超过 `OPEN_LEASE_WAIT_MS`（默认 150s）时触发；`configureStore` 捕获异常后重试会累积泄漏连接。

**建议改法**：在 `:1103` 抛错分支先 `db.close()`（try/catch 包裹）再 throw。

**验收**：模拟另一进程持锁、缩短等待超时后重试 N 次，打开句柄数不随重试增长。

### OM-38（P1）“天”的口径在两套功能里不一致

**影响面**：`lib/search.mjs`、`lib/time-range.mjs`、`lib/read-routes.mjs`、`test/event-time.test.mjs`、用户文档。

**证据**：热力图 `dailyBuckets` 用 SQLite `date(ts/1000,'unixepoch','localtime')`（`index.js:427-434`，前端 `hosts/http/web/dashboard.js:258-286` 直接消费日键）；`memory_timeline` 的 day/month 分组用 UTC `new Date(row.at).toISOString().slice(0,10/7)`（`lib/search.mjs:1325-1326`），`lib/time-range.mjs:165-170` 的 `timeGroupKey` 同为 UTC。UTC+8 下 00:00–08:00 写入的记忆，热力图记入当天、时间线记入前一天，两套统计不可比。

**建议改法**：统一日界——让 `enumerateByTime` 分组改用与 `dailyBuckets` 相同的本地日键，或统一 UTC 并在 UI 明示。

**验收**：东八区 01:00 的样本断言两处日键一致。

## P2 明细

| 编号 | 证据与触发 | 建议改法 / 验收 |
| --- | --- | --- |
| OM-39 | `.github/workflows/ci.yml:27-35` 中 `npm run check`(:31) 先于 `npm test`(:33)；`package.json:38` 的 `verify` 才含 `check-test-results`；`.gitignore:6` 排除 TAP，CI checkout 无该文件，`check-docs.mjs:72-101` 回落声明计数模式。两条 TAP 真值检查在 CI 全程不触发。 | CI 在 `npm test` 后增加 `node scripts/check-test-results.mjs`，并把 `check` 移到测试后或直接用 `npm run verify`。验收：CI 日志出现 "TAP truth gate: 684 passed …"，人为制造重复 `# tests` 摘要时 CI 变红。 |
| OM-40 | `check-test-results.mjs:24-70` 只验 TAP 自洽；`check-docs.mjs:126-135` 只验完整性与计数，均不比对 commitSha/mtime。当前 TAP mtime 晚于 `package.json`，恰说明“绿”来自某次运行而非门禁证明属于当前 HEAD；4.9.17 又无 evidence（OM-36）。 | 增加门禁：TAP mtime ≥ 所有 `lib`/`test`/`scripts`/`package.json` 的最大 mtime，且 evidence.commitSha == `git rev-parse HEAD`。验收：故意用旧 TAP 跑 check → exit 1。 |
| OM-41 | `README.md:380-384`、`docs/UPDATES.md:10-14` 仍链接已删的 `COMPLETION-3.9.1~3.9.5`（实测 5 个 MISSING）；两者在 pack 白名单内，断链随产物外发。 | 改指现存文档（如 `COMPLETION-2026-11-21.md`），并在 `check-docs` 增加 md 内链存在性校验。验收：链接校验输出 0 broken。 |
| OM-42 | `AGENTS.md:45` 链接 `docs/AUDIT-CHECKLIST.md`，但 `package.json:107` 的 `!docs/AUDIT-*.md` 将其排除出 pack（实测 NOT in pack，且文件目前未跟踪）。 | 加入白名单例外并提交跟踪，或从发布版 AGENTS.md 移除「评审交付」段。验收：pack 内 AGENTS.md 的每个 docs/ 链接均有对应文件。 |
| OM-43 | `package.json:98,99-112` 未排除 `REVIEW-*`；`npm pack --dry-run` 实测打包 10 个 `REVIEW-4.9.6…4.9.16`（含未跟踪的 14/15/16）。内部基线 SHA、主机路径、问题清单外泄且包体膨胀；`GAP-REVIEW` 等已排除。 | files 增 `!docs/REVIEW-*.md`。验收：pack 后 grep REVIEW 无命中。 |
| OM-44 | `lib/store.mjs:2060,2083,2106,2261,2275,2433` 等派生索引写入用 `catch { /* best effort */ }` 静默吞异常。FTS5/向量/bigram 写入失败（磁盘满、schema 异常）时无任何日志，报障无法定位。 | 在 catch 中记录 `log('...: '+err.message)` 或计数入 semanticStatus/health。验收：注入写入失败后 health 可观测。 |
| OM-45 | `scripts/daily-sync.mjs:163-169` 用 `openSync('wx')` 建空锁后再 `writeFileSync` 写内容；`:186-192` 解析失败仍 `unlink`。两步之间被 SIGKILL 留下空文件，另一进程会误删。 | 生成内容后 `openSync('wx')+writeSync(fd)` 单步原子写，或校验 mtime/pid 后再删。验收：并发 apply 与中途 kill 后锁归属正确。 |
| OM-46 | `lib/semantic-embed.mjs:71` `batch: Math.max(1, Math.min(64, Number(env.OMNI_SEMANTIC_BATCH ?? 8)))`，非法字符串得 NaN，`slice(0,NaN)` 致嵌入静默返回空；`:138` 未做有限数校验。`lib/embed-provider.mjs:26-27` 的 batch/retries 同类隐患。 | 用 `Number.isFinite` 校验，非法值回退 8。验收：设为 `abc`/空串时语义召回正常。 |
| OM-47 | `lib/rerank-provider.mjs:55` scores 初始化后写入远端分值，`lib/search.mjs:1642` 仅校验 `scores.length` 未校验元素；远端返回 NaN/Infinity 会污染加权排序。 | 写入前 `Number.isFinite(score) ? score : 0`。验收：桩服务返回非数时排序不发散。 |
| OM-48 | `hosts/shared/doctor.mjs:68` `execFileSync` 有 maxBuffer 无 timeout，`:96` `run(schtasks,…)` 未传；`scripts/daily-sync.mjs:97` 的 `run` 同模式，`:441` verifySyntax 等未传超时（`:877-878` npm test 已传 180s）。 | `run()` 默认补 `timeout: 30_000`，npm test 保留 180s。验收：外部命令挂起时诊断在 30s 内返回错误。 |
| OM-49 | `OMNI_HOME \|\| DSH_HOME \|\| homedir()/.dsh` 散落 11 处：`index.js:40`、`lib/store.mjs:55,147`、`lib/version-check.mjs:53`、`lib/daily-sync.mjs:75`、`hosts/mcp/bin.mjs:50`、`hosts/shared/doctor.mjs:37`、`scripts/install-launcher.mjs:26`、`scripts/uninstall-launcher.mjs:19`、`scripts/reference-to-memory.mjs:155`、`scripts/sign-release.mjs:47`。 | 导出单一 `resolveHome()`。验收：grep 该表达式仅剩 1 处定义。与 OM-57 关联。 |
| OM-50 | `index.js:454-490` 手工向四个 bind 各传 40+ 符号；接收端 `let` 声明（`lib/store.mjs:42-46`、`lib/tool-definitions.mjs:14-22`、`lib/read-routes.mjs:13,18`），未绑定即静默 undefined；`configureStore`（`store.mjs:147-173`）另需手动清空 20+ 模块状态。模块图无环是既定取舍，此处只记录代价。 | 把 bind 依赖收拢为单个 runtime 对象集中声明；新增全局状态同步登记到 configureStore。验收：新增宿主只改 1 个清单文件。 |
| OM-51 | `index.js:342` `readJsonBody` 默认 8192、REST 传 64KB（`lib/read-routes.mjs:825,862,912,969`）、超限 `req.resume()` drain；`hosts/http/server.mjs:80` `readBody` 独立实现 4MB、超限 `req.destroy()`。同进程内两路径上限与失败语义不同。 | `/mcp` 复用 `readJsonBody` 并显式传 limit。验收：同尺寸超限返回同一状态码且不直接 destroy。 |
| OM-52 | `lib/store.mjs:497-504` `PROJECT_HINTS` 含 `'D:\\'`、`'C:\\'`，`classifyScope`(:506-518) 计分供 `decideScope`(:536-545) 决策。同一路径文本 Windows 命中项目层（confidence 0.85），macOS/Linux 不命中。 | 用平台无关特征（path.isAbsolute / 盘符正则）替代字面盘符。验收：同一文本在 win32/posix 下结果一致。与 OM-38 同属平台一致性。 |
| OM-53 | `宣传视频/.render-mp4.mjs:5-7`、`.motion-selfcheck.mjs:10`、`.perf-probe.mjs:2-3` 写死 `D:/xiangmu/全息记忆` 与 Edge 安装路径。目录未跟踪且不在 files 白名单，不影响用户安装。 | 改用 `import.meta.url` 相对定位与 env 覆盖。验收：脱离 D 盘可跑通 capture。 |

## 待验证项（不进修复批次，先补证据）

| 编号 | 现状与需补证据 |
| --- | --- |
| OM-54 | CE-02：`store.mjs:1011-1014` 备份临时名含 pid+uuid，`:1019` 探测存在性、`:1025` 仅未预存才 unlink。已是防碰撞设计，概率极低。建议保留代码，补一条并发迁移测试坐实，不做改动。 |
| OM-55 | CE-08：`hosts/http/server.mjs:30` `STATIC_CACHE` 为模块级 Map，`:141-149` 无淘汰。审查员自查后指出 key 是 file 路径，天然单条覆盖，不会多版本堆积。建议先用运行计数确认，暂不改。 |
| OM-56 | CE-09：`web/app.js:159`、`web/mobile.js:152`、`web/dashboard.js:59` 的 setTimeout 未见 cleanup；需前端运行时确认单页切换是否叠加请求，再决定是否 clearTimeout。 |
| OM-57 | QA-08：`test/daily-sync-cli.test.mjs:108,120,128-129` 只设 `OMNI_HOME` 未设 `DSH_HOME`，与审计清单第 9 行要求不符。需确认 daily-sync 子进程是否读 DSH_HOME；若是，在 runIn env 同时注入隔离值。验收：导出真实 DSH_HOME 后跑该测试，生产库 mtime 不变。与 OM-49 关联。 |

## 已核查未发现问题的维度

- **发布签名与验签链**（架构线）：`scripts/daily-sync.mjs:300-375` 验签→包哈希→谱系 merge-base(812-822)→ff-only→语法/测试→失败 reset(849/864/880)；公钥指纹锁定 `lib/update-signature.mjs:28-33,132-134`；test-mode 双条件守卫 `daily-sync.mjs:60-64`；`verify-release.mjs:16-30` 复用同一 lib。设计完整。
- **HTTP 信任边界**（架构线 + 代码线）：`hosts/shared/http-guard.mjs:14-81` host header + loopback + CSRF 统一，plugin 与 daemon 共用；`hosts/http/server.mjs:232-241,282-296,80-96` 独立核对一致，未见分叉。
- **MCP 跨传输一致性**：`hosts/mcp/server.mjs:34-173` 协议核心被 stdio 与 HTTP 复用，通知无 id、错误码、tools/list 字段一致。
- **多进程并发设计**：ADR-028 的 busy_timeout / BEGIN IMMEDIATE / 租约在 `lib/store.mjs:98-112,114-173` 有对应实现；语义 worker 的 seq 快照、租约续期、timer.unref（`:2125-2543`）与清理代次（`:2710-2750`）设计严谨。
- **SQLite 事务/迁移/备份/导入去重/墓碑**：`store.mjs:2664-2696` 嵌套 savepoint、`:1733-1850` 迁移、`:1002-1069` 备份、`:2952-3358` 去重与 mergeSnapshot、`:2221-2249` 墓碑清理，未发现确定性问题。
- **测试隔离正面例**：`test/helpers.mjs:81-85` 双 HOME + 清敏感 env、`test/temp-guard.mjs:21-47` 每进程独立 temp root、`test/install-smoke.test.mjs:205-307` 断言生产库 mtime 不变；`:271-303` 断言在 try 外、失败不被 fallback 吞掉。
- **敏感信息入日志**：关键路径有日志，未发现密钥/token 入日志；前端 `innerHTML` 动态值均经 `esc()`（`hosts/http/web/dashboard.js:8`）。
- **历史 OM-31~34**：`lib/project-index.mjs:97-111,173,470-483,1306-1310` 已用 `scan.complete` 阻止部分扫描写入，OM-31 失败路径已修复。OM-32/33/34 未做运行复测，标【待验证】。
- **版本与命令一致性**：`package.json:3` = 4.9.17，DESIGN.md、CHANGELOG.md、COMPLETION-4.9.17 对齐；README 的 684 项与 `.test-results.tap` 一致。
- **宣传视频未误打包**：`npm pack --dry-run` 实测该目录任何条目均不在包内。

## 执行批次建议

| 批次 | 内容 | 判据 |
| --- | --- | --- |
| 批次 1（发布前闭环） | OM-35、OM-36、OM-37、OM-38 | P1；OM-35 改动后必须重签；OM-36 需实际跑 evidence 生成与门禁 |
| 批次 2（门禁与产物硬化） | OM-39～OM-43、OM-44 | CI 真值门、TAP 新鲜度、断链、pack 白名单、日志可观测性 |
| 批次 3（健壮性与一致性） | OM-45～OM-53 | 锁原子写、NaN 校验、超时、HOME 单点、请求体统一、scope 平台无关 |
| 批次 4（先补证据） | OM-54～OM-57 | 隔离样本实测后再决定是否改码 |

修复者按编号领取，在提交或 PR 中回填验收证据；修复后按原编号复核，记录修复提交与复测命令。**评审阶段零改码，以上均待老板确认后执行。**

## 局限

- 本批未运行全量测试、未做隔离样本实测、未验证真实 DSH 宿主与 GitHub Release API；引用数字来自既有完成报告与 TAP 归档，非本批实跑。
- 所有“待验证”项在补证据前不作为确定缺陷。
- 工作树未提交的 docs 大批删除未逐份比对内容差异，仅核查了可观测的断链与打包后果。
