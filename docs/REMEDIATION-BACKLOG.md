# 整改取舍与延后清单

> 本文件记录外部评审项的最终取舍，不是问题清单的复制。
> 每一项必须先回答：事实是否成立、用户收益、 blast radius、替代方案、验证方式、落在哪个版本。
> 结论只有三种：`本轮做`、`延后`、`不采纳`。
> 来源：`docs/全面体检报告-2026-11-26.md`、`docs/整改复核报告-2026-11-26.md` 与当前 v4.6.x 源码/实测复核。

## 决策闸门

1. 先复核当前代码、当前测试、当前生产；评审结论不能直接当事实。
2. 安全与数据正确性优先；文档美观、行数、命名靠后。
3. 优先选小修复、共享守卫、启动校验、兼容层；不为了“干净”做大爆炸重构。
4. 补丁版只放低风险修复；schema、结构改造进次版本。
5. 延后项必须写触发条件和复查版本；不采纳项必须写替代方案。

## 4.6.22 复核后处置

裁决为 P0 0 / P1 0 / P2 7，且明确本版可定稿、不升 4.6.23。本轮只做文字与落证，不动代码、不改测试数：

- **完成报告正向补齐（架构 P2-1，做）**：`COMPLETION-4.6.22` §8 补上「此后 main 追加了哪些 docs 提交 + 跨版 diff 为空 + 各时点 check 结果」，不再只用一句「不对最终 HEAD 下结论」。
- **CHANGELOG 边界半句（架构 P2-3，做）**：明写 `tapSha256` 只证明文件同一性、不构成提交归属证明。
- **4.6.21 报告引号内非逐字（架构 P2-2，做）**：去掉引号，改成转述。
- **回传链状态码落证（QA P2-2，做）**：`4.6.22-release-api.txt` 追加 deploy key 201/204、ref 204、Contents API 200 与解码字节数，并标注「只记状态行、未存响应体」。
- **unresolved 分支无测试（工程 P2-2，延后到 4.7.0）**：把 `'unresolved'` 改成 `'bogus'` 仍全绿，说明第三值未锁。补测会让测试数从 589 变 591，必须整套重跑并出新证据，不属「文字修正」范围。触发条件：下次改 `tap-evidence.mjs` 或测试数本身要变。
- **`update(tapBytes)` 与 `update(text)` 不可区分（工程 P2-1，不采纳为缺陷）**：Node 对合法 UTF-8 的 string 与 Buffer 哈希字节等价，fixture 结构上写不出非法 UTF-8 字节；属实现等价，记一笔不修。
- **`4.6.22-vm.txt` 未列未跟踪文件（QA P2-1，延后到下一版）**：4.6.21 曾列 `?? docs/evidence/...`，本版没列。改它会动归档证据，与「不事后编辑归档」原则冲突，随下一版 vm.txt 模板收口。

## 4.6.22 本轮处理

- **完成报告写死最终 HEAD（P1，做）**：4.6.21 报告把发行提交 `c9cda483` 写成「最终远端 main」，两笔 docs 提交后即过期。改为时点表述 + 跨版 `git diff` 为空；清单新增第 5 节，明确完成报告同样禁止写「最终 HEAD」。
- **evidence commit 标签事后手改（P2，做）**：`tap-evidence.mjs` 加 `--commit-source`，来源随生成写入；加 `tapSha256` / `tapBytes` 做 TAP 字节指纹（文件同一性，非提交的密码学绑定）。补 4 条用例。
- **install 落证缺口（P2，做一次，不回溯）**：本版 `npm run setup` 输出与 `/health` 落 `docs/evidence/4.6.22-install-release.txt`；4.6.21 缺文件不补造。
- **报告指向不存在的汇总文本（P2，做）**：P2-L6 改成与归档文本一致的实计表述。
- **汇总口径未限定版本（P2，做）**：本版汇总补版本限定。
- **TAP→提交的密码学绑定（延后到 4.7.0）**：需要签 git note 或对 TAP 做签名，属结构改造；本轮只做字节哈希。触发条件：复核再次把 `commitSha` 当作绑定证明。

## 4.6.21 本轮处理

- **install 用例 2 假阳性（P1，做）**：断言改为只取第一次出现的安装摘要行并整行相等，`doctor.home` 用不同值，补 `doesNotMatch(/undefined/)`；变异复验（删 `plan.home` 回退）转红。
- **`计划任务` 回退无锁（P2，做）**：补一条四输入用例（`result.task` / `plan.task` / `noTask` / 都缺），锁 `human()` 纯函数防御。口径写明：CLI 路径上 `plan.task` 不可达，这是测试缺口而非线上 bug。
- **清单规则 3 不可执行（P1，做）**：改按类型指定出处（`evidence/<版本>.json`、`-pack.json`、`-release-api.txt`），并补归档 4.6.20 的 Release/资产/tag 原始 JSON。
- **清单规则 1 与同版措辞冲突（P1，做）**：删掉「最终 HEAD `<sha>`」模板，只保留时点表述与 `git diff` 为空。
- **发布 HEAD 门禁红（P1，做）**：把 push → `reset --hard origin/main` → update-log → 提交 → 最终 HEAD `check` exit 0 写进清单第 4 节，并在本版自身执行。
- **P2 五条（做）**：CHANGELOG 可选链、`summaryLineNote`、evidence `commitSha`、4.6.20 release-api 归档、口径收窄；两次 `boot()` 保留（合并会让失败信号粘连）。

## 4.6.20 本轮处理

- **P2-Q1 install 回退分支无回归锁（做，补测试）**：`数据根目录` 三级回退（`home` → `plan.home` → “未解析”）补 3 条用例，另加 fact 四条报错文案逐字断言（含一条合法写入防止文案锁死拦掉正常路径）。`scripts/install.mjs` 加 `export { human }` 与直接执行守卫，`npm run setup` 行为不变。同批修 `计划任务: undefined`。
- **mtime 倒挂判据（延后，不采纳为自动检查）**：本轮只做 `git hash-object` 人工核对（与 `f95d088` 一致、内容零变化）。做成自动判据会在 docs-only 提交上误报，且复核只要求“回退分支有测试”。触发条件：mtime 再次被拿来当“测过”的证据。
- **云主机落证与汇总措辞（做，工程化）**：新增 `docs/RELEASE-CHECKLIST.md`，把两件事写成固定步骤（VM 必须实跑 `git rev-parse HEAD` 并落进 evidence；跑测提交与最终 HEAD 不一致时 `git diff` 必须为空）。

## 4.6.1 本轮处理

> 状态：已完成（2026-11-26，`npm test` 483/483，`npm run check` 通过）。以下条目已进仓库；发布与生产升级由 #77 收口。

- 只读 HTTP 路由统一 Host 校验；`/export` 限定 GET；403 带 `error`。
- 安全校验从 `index.js` 与 `hosts/http/server.mjs` 收拢到共享模块。
- HTTP `/tool` 注入服务启动时的项目/会话上下文；显式 `scope` 仍优先。
- `project_search` 的 `limit` 加下限、有限数校验，禁止负数触发全表。
- 跨 scope 审计失败写 stderr 告警，不阻断写入。
- `OMNI_TEST_*` 测试钩子要求 `OMNI_TEST_MODE=1`，生产环境忽略并告警。
- `HOST-ADAPTERS.md` 工具数、路由数、OpenAPI path 数、规则文本口径同步。
- 增加 `npm run verify`（测试 + 文档/语法检查），作为发布前真值门。

## 4.6.2 本轮处理

> 状态：已完成（2026-11-26，`npm test` 486/486，TAP 0 fail，`npm run check` 通过）。复核报告的 6 项事实问题均处理；其“483/483 全绿失真”的总体结论在发布机上不成立，按“本机未复现”记录，未降低产品预算。

- 插件侧读路由对缺失 Host 也 fail-closed，与 standalone 服务端一致；测试请求显式注入 Host。
- stdio/HTTP `initialize.instructions` 统一为完整 `RULES_TEXT`，删除摘要副本。
- `OMNI_TEST_MODE=1` 增加 `NODE_TEST_CONTEXT` 第二道门，防止部署误设替换验签链。
- `npm test` 输出 TAP，`npm run verify` 用 `scripts/check-test-results.mjs` 校验真实 pass/fail/cancelled；超时提到 120s。
- Linux 项目路径用例改用 OS 临时目录；`schtasks` 不可用时明确 skip；1000 文件 warm sync 改为相对预算并输出诊断。
- README 规则口径、REFERENCE REST `limit` 与 persona `clear` 归属、测试环境变量名修正；`check-docs` 扩展 HOST-ADAPTERS/REFERENCE/OpenAPI/规则/persona/limit/变量名。

## 4.6.3 本轮处理

> 状态：已完成（2026-11-26）。只收口测试门禁与平台条件，不改 schema、不改检索权重。

- **3.1 漏跑检测**：`check-docs` 增加 `tap.tests >= declaredTests` 下界；测试文件未被 runner 发现时直接失败，不再只看 `fail=0`。
- **3.3 重复摘要**：`check-test-results` 要求摘要标签唯一、只有一个 `1..N` plan 且与 `# tests` 一致。
- **3.2 定性**：`NODE_TEST_CONTEXT` 收紧为 `child` / `child-vN`；文档改称“防误设”，明确不是抗篡改安全边界。
- **3.4 macOS**：`property-scope-alias` 改用语义变量 `platform` 判断大小写别名差异。
- **缺文档诊断**：`check-docs` 对缺失必需文档输出明确错误，不再抛 `ENOENT`。
- **数字勘误**：4.6.2 完成报告的测试口径改为 `486 tests / 482 pass / 2 fail`。

## 4.6.4 本轮处理

> 状态：已完成（2026-11-26，`npm test` 492/492，TAP 0 fail，`npm run check` 通过）。只收口 4.6.3 复核提出的文档口径与门禁盲区，不改 schema、不改检索权重、不放宽 ADR-020 预算。

- **3.1 DESIGN 自相矛盾**：测试钩子段落改为 `child` / `child-vN`；`check-docs` 增加语义校验，旧的“存在时生效”会失败。
- **3.2 截断 TAP 静默回退**：TAP 存在但缺 `# tests` 时 `check-docs` 直接失败；新增 `--tap` 供快照回归。
- **3.3 负向门禁无回归**：新增 `test/gates-4.6.4.test.mjs`，覆盖重复摘要、plan 不一致、多 plan、缺 `# tests`、低于声明数与完整摘要放行。
- **验证段数字**：4.6.3 报告的 30.2s 改 30.63s；1000 文件索引改回 TAP 原文 9445/6229/18890；全绿加 14:39:57 快照限定，并并列记录并发 484/486。
- **p95 443.9ms**：维持 ADR-020 预算 300ms，不因争用假失败放宽；隔离复跑与历史单文件结果仍作为性能口径，并发全量结果按带时间戳的观测记录。
- **4.6.1 TAP 483/483**：继续标 TBD；本轮 486/492 证据不能反推 4.6.1。

## 4.6.5 本轮处理

> 状态：已完成（2026-11-26，`npm test` 494/494，TAP 0 fail，`npm run check` 通过）。治本目标是让报告里的测量值只来自可追溯 TAP 证据。

- **报告数字手抄**：新增 `tap-evidence` 与 `docs/evidence/<version>.json`；`check-docs` 校验完成报告逐字引用证据文件的汇总、时长、ADR 与 1000 文件行。
- **2.9 `--tap` 回退**：显式路径不存在时直接失败；摘要不完整不再输出“0 failure(s)”。
- **2.10 语义门无回归**：抽出 `designTestHookMatches()`，补旧措辞拒绝与当前措辞放行两条自动化断言。
- **2.7 对外正文**：4.6.4 Release 正文的测试口径按 TAP 快照修正，不再把一次瞬时全绿写成无条件 0 fail 0 skip。
- **p95 环境敏感**：维持 300ms 预算；并发全量失败继续按带时间戳的观测记录，隔离复跑作为性能口径。
- **4.6.1 TAP**：继续 TBD。

## 4.6.6 本轮处理

> 状态：已完成（2026-11-26）。只修测试调度，不改产品预算。

- **p95 连续两轮 456ms 假失败**：串行运行测试文件，消除并发争用；ADR-020 仍为 300ms，10k/100k 均稳定通过。
- **耗时代价**：全量约 99s；`--test-concurrency=1` 是可复现性成本，不是产品降级。
- **`--tap` 边界**：已在 4.6.5 修复并实测 exit 1；本轮无需再改。

## 4.6.19 本轮处理

> 状态：已完成（2026-11-28）。来源是 4.6.18 的外部复核（P0 0 / P1 4 / P2 13，去重后 P1 四条）。评审结论先逐条复核事实，再按裁决直接修。

**4.6.19 复核收口（2026-11-28，不出新版本）**

> 输入 `review/4.6.19/CONSOLIDATED-REVIEW.md`：P0 0 / P1 1 / P2 5。四条上轮 P1 被判真修（主理人独立探针 + 变异验证逐项对上），唯一 P1 是本轮汇总自己新写的“云主机已 reset 到 `2617a5aa`”无落证——与 QA-01 同型第三次。

- **P1-1 QA-01'（做，补落证）**：VM 实跑 `git rev-parse HEAD` + `git log -1 --format` + `git status --porcelain`，输出追加在 `docs/evidence/4.6.19-vm.txt` 末尾（HEAD=`2617a5aa`、status 空）。汇总同句改为引用该证据。此后只追加 docs 提交，不改内容。
- **P2-A1 报错文案失配（做，改文档）**：`REFERENCE.md` 5.3 按代码分支逐字列出四条文案；缺 subject 不带括号、符号 subject 带括号、缺 object 带 `(pass object or a non-empty text)`。
- **P2-A2 漏列 persona notes（做）**：DESIGN §6.24 与 COMPLETION-4.6.19 的“四类源”改“五处取数”，补 persona notes 40/40。
- **P2-A3/Q2 note#1315 旧口径（做）**：DESIGN §6.24、COMPLETION-4.6.17 第 20/50 行、COMPLETION-4.6.18 第 36 行统一改成“仍在库中、单字查询不进 top-5、不声称可搜”。
- **P2-Q3 SKIP 措辞（做）**：汇总不再把三条跳过统称 Windows 专用；356 是 Windows/macOS 路径键。
- **P2-Q1 install.mjs mtime 与回退路径无回归锁（排 4.6.20）**：mtime 晚于 TAP 属于形式判据（`git hash-object` 与 f95d088 一致、内容零变化），本轮不动；`数据根目录` 回退分支需要一条测试锁，归入 4.6.20 代码批次，不在 docs 批次里塞测试（4.6.20 已补，见文首 4.6.20 段）。

- **E-18-02 回归恒真（P1，做）**：原植入串 `a00..a59` 原文字长 3，被 SQL `length(trim(text))>=4` 预筛排除，把分页循环改回单页仍全绿。改法：植入 `★★★★`（raw 4 / 内容字符 0），`59/60/61/200` 参数化并断言首屏 60 行；变异验证已做，单页变异使 60/61/200 三条转红。
- **E-18-01 facts 饥饿（P1，做）**：`profileFactLines` 40、persona facts 80、utterances 100 全部改为页式过滤（页 40/40/100），排序补 `id DESC`；新增“40 条 3 字符 high-confidence fact 不清空真 fact”用例。
- **QA-01 云主机 reset 无落证（P1，做）**：`docs/evidence/4.6.18-vm.txt` 追加最终 HEAD 与干净状态；COMPLETION-4.6.18 §9 改为已覆盖。
- **A-01 subject 契约（P1，做，危害收窄）**：`subject` 加内容字符校验；实测它能入库也能进画像，不是“永不进画像”，文档不再夸大。
- **A-04 note#1315 可搜（P2，做，改口径不补 stdout）**：实测单字查询不进 top-5；保留只读 retention probe（行仍在表里、`text='x'` 计数 1），三处表述改为“仍在库中（按 id）、不声称可搜”。
- **P2 文档类（做）**：契约清单统一到实际校验；BENCHMARKS 分类表分版本标注并补 4.6.18 `byCategory`；LoCoMo 归档改由 `bench/public-retrieval.mjs` 自产 `capturedAt`；DESIGN §6.24 标题补到 4.6.19；install 数据根目录 fallback；`OMNI_PROFILE_DEBUG` 诊断日志。
- **P2 #4 NUL 截断（不成立，不改语义）**：SQLite 保留 NUL 字节，但读取与 `length()` 都在 NUL 处截断，模型看到的仍是 `ab`；SQL 预筛照删，JS 过滤为唯一口径。
- **P2 #5/#6 分页 O(N²) 与页间快照（排 4.7.0）**：与 keyset 分页、只读事务同根，本轮只修文档措辞（“读页次数线性、扫描量随行号增长”），不半改。
- **P2 #11 云主机 TAP 原文（做）**：4.6.19 起 VM TAP 原文 + sha256 随证据提交。

## 4.6.18 本轮处理

> 状态：已完成（2026-11-27）。来源是 4.6.17 的外部复核（P0 0 / P1 5 / P2 13）。先复核事实再动手：主路径（写入/amend/候选/画像/persona 五处门槛）被确认落地，但同类缺陷仍有确定性旁路。

- **P1-01 字符计数漏 `Cf/S/M`（做）**：只剥空白/标点/分隔符，零宽空格、ZWJ、emoji、`★★★★`、`￥￥￥￥` 都能过门槛；生产探针植入后画像前四行全是垃圾。改为只计 `[\p{L}\p{N}]`。收益：门槛定义与“信息量”一致；风险：极短但合法的纯数字规则（如 `404`）仍算 3 字符，写入可过、画像不可入——与设计一致。
- **P1-02 过滤晚于 `LIMIT`（做）**：画像原 `LIMIT 60` 后过滤，persona 原 `LIMIT 40` 后过滤；60 条 3 字符 legacy 行即可清空画像（复核 `E02_REPRODUCED`）。改为分页扫描（每页 60）逐页过滤、凑够合格数为止；persona notes 同样分页到 40。风险：多读页数随垃圾比例上升，最坏以 60 行为步长线性；已补 60 行回归锁住。
- **P1-03 facts 空 object（做）**：facts 豁免的前提不成立，空 object 会渲染成 `- 实体 · is：` 并占预算。写侧补 `relation/object` 必填；画像侧跳过空 subject/object 或三元组 <4 字符的 legacy 行。风险：老库空事实不再渲染（数据不删），需人工判断是否补值。
- **P1-04 生产复验无落证（做，口径收窄）**：落 `docs/evidence/4.6.17-context.txt`（命令、库路径、SHA-256、全文、抓取时间），并明确是 4.6.18 时的补采、不是安装当时输出；CHANGELOG 改为“画像无 `- x`、note 仍在库”。
- **P1-05 包数错位一档（做，文档）**：干净快照 `npm pack` 实测发布提交 `7b8c0ad`=220、最终 HEAD `0dd49cd`=222；工作树 224 因两份未跟踪 preview 被计入。4.6.17 报告与汇总按 220/222 更正。
- **P2 文档类（本轮做）**：#3 LoCoMo 数字标 3.12.0 基线 + 数据集全量 hash + 4.6.18 复跑归档；#4 mem0/Zep 数字换成有出处的写法（mem0 92.5 是答题准确率、Zep 是 LongMemEval-S），删掉误引的“Zep 80.32”；#5 完整 64 位 hash；#6 §6 拆“已落地/待补”；#7 DESIGN 版本、COMPLETION 清单同步；#8 单复数与重复计数；#12 update-log 口径、#13 install 证据 `undefined` 与 VM reset 落证。
- **P2 代码类（排 4.7.0）**：#1 门禁三处复制收拢为 store 内唯一 `assertMinContent`（notes INSERT 等旁路也要过）；#10 TAP→evidence 的生成侧绑定与 `check` 重验（逐字比对 + `capturedAt==mtime`）。
- **降级裁决**：E-03（新测试未覆盖候选采纳层）降 P2，本轮已补 accept 拒绝用例；QA-03（云主机 reset 无原始输出）降 P2，本轮 VM 证据补 `git rev-parse HEAD`。

## 4.6.17 本轮处理

> 状态：已完成（2026-11-27）。来源是 4.6.16 自评里当场发现的一个真实缺陷，不是外部评审项：生产常驻画像被一条单字符笔记 `x` 占位。

- **事实复核**：生产库 `~/.dsh/memory/omni.db` 活行里只有 1 条 `length(trim(text)) < 12` 的笔记，即 note#1315 `x`（2026-11-25 写入）。`buildProfileText` 只按 `importance DESC, ts DESC` 取前 60 行再过滤主题，没有信息量下限，所以它能拿到常驻槽位。收益：把 1200 字符里最贵的一格还给真规则。风险：过严会让短规则写不进来——因此写入门槛取 2 个内容字符，画像门槛取 4 个，且只拦 note/episode，facts 豁免。
- **写入侧**：`memory_write`（note/episode）与 `memory_amend` 要求 ≥2 个内容字符（空白/标点不计），不足抛 `text is too short`；`memory_candidate` 的 accept 路径（`writeCandidateNoteInTransaction`）同门槛，避免从转录候选绕进来。
- **画像侧**：`profileEligibleNote` 与 `personaEvidenceEligible` 要求 ≥4 个内容字符，既有库里的垃圾也无法花预算；不过滤搜索，`memory_search` 仍能取回。
- **验收**：新增 `test/min-content-gate-4.6.17.test.mjs` 3 条；生产库同一调用复验，`- x` 消失、槽位回到项目规则。

## 4.7.3 本轮处理

> 状态：已完成（2026-11-29）。目标是抬多跳，实际抬的是“候选深度”，全量 0.6615 → 0.6848。

- **多跳三条路，全部判负**：模型拆子查询（多跳 0.2817 → 0.3099，覆盖率没动）、聚合式提示词 v3（0.2817 → 0.2535，判等器惩罚“多说了料”）、session 粒度语料（0.2817 → 0.2817，长会话被切碎更差）。三条都已写进 BENCHMARKS §3.1，脚本开关保留但默认关闭。
- **有效的一条（做）**：k=30 → 60，靠 `memory_search` 的 offset 分页（30 + 30），不改工具契约。证据覆盖率 0.6486 → 0.7309，多跳 0.2957 → 0.3990。
- **仍缓**：多跳 0.31 仍未过半，且 gold 多为跨 2–5 条的列表题；下一步应做“按列表项聚合”的判分口径（LoCoMo 官方对 cat1 用部分得分，本仓库用全对全错），否则多跳分数天然被低估。这不改答案，只改度量，需单独立项。

## 4.7.2 本轮处理

> 状态：已完成（2026-11-29）。目标是把答题层从 44% 推到 60% 以上，实际到 66.15%。

- **候选宽度（做）**：k=10 → 30。依据是零 token 的捞全率曲线（10/20/30 分别为 46%/55.6%/59.7%），不是拍脑袋加预算。
- **提示词 v2（做）**：禁止“未知”、先想两句再给具体答案；`pickFinalAnswer` 独立成函数并单测。100 题校准 0.6753 → 500 题 0.6615。
- **多查询融合（试过，判负）**：四路查询 + RRF，cut=10 上捞全 179 → 179。写进 BENCHMARKS 负结果，不再投入。
- **仍缓**：多跳（0.282）仍是短板，且证据常需 2–3 段；下一轮方向是“先按问题拆子查询再合并”的**真**改写（需要模型参与，与 4.7.2 已证伪的本地变体不同），以及把 30 条候选压缩成连续块以减少重复上下文。

## 4.7.1 本轮处理

> 状态：已完成（2026-11-29）。4.7.0 的补测版：不改检索/存储路径，只加固 bench 答题层并补 LLM 数字。

- **答题层 LLM（做）**：500 题 seed 42、`--ctx 2`、top-10，`gpt-6.2-sol` 生成 + 判等，accuracy 0.4419 / token F1 0.4103 / evidence recall 0.4920，token 3,164,799，证据 `docs/evidence/locomo-qa-4.7.1-llm.json`。多跳 0.1690 仍最低，与同批 evidence recall 0.492 同源，属检索瓶颈。
- **LLM 跑测加固（做）**：`isRetryableStatus` + `withRetry`（3 次退避，仅网络/408/425/429/5xx）、`--checkpoint` 中间档、`--resume` 续跑；起因是 4.7.0 那次 500 题在余额耗尽处整轮崩、已花 token 全丢（note#2162）。
- **文档更正（做）**：turn 0.5124 → 0.5114、token F1 0.1138 → 0.1126；删掉“本环境没有 LLM key”的过时断言。
- **仍缓**：多跳跨 session 证据聚合（turn category 1）、keyset 分页 + 只读事务、门禁三处收拢、TAP→evidence 密码学绑定；LLM judge 与官方 judge 的偏差不做人工抽检。

## 4.7.0 本轮处理

> 状态：已完成（2026-11-28）。4.6.22 定稿后第一次功能型迭代，结构/算法改动按规则进次版本。

- **turn 检索（做）**：0.3179 → 0.5114（全量 1,982 题，`--ctx 2 --expand`）。归因：功能词剔除单独就给到 0.4081，上下文拼接 + 家族重排再补约 0.10。查询侧“并新行”的两版实测都更差（±1 邻句 0.3215、session 家族 0.0336），故只保留重排，不保留加行代码。
- **检索硬门进 check（做）**：`scripts/check-retrieval-gate.mjs` + `scripts/retrieval-gate-lib.mjs`，session 0.70 / nDCG 0.55、turn 0.40；数据集缺失时 `SKIP` 放行。
- **答题层（做，仅确定性路径）**：`bench/locomo-qa.mjs`，固定 seed 500 题 accuracy 0.1189 / token F1 0.1126，证据 `docs/evidence/locomo-qa-4.7.0.json`。LLM 生成 + LLM judge 路径已接好（OpenAI 兼容），但本机没有任何 `OMNI_QA_API_KEY`，**本轮没有 LLM 数字**，因此不与 mem0 92.5 做任何比较。
- **缓存项：unresolved 分支补测（做）**：4.6.22 复核 P2-2 的触发条件（测试数要变）在本轮成立，新增 1 条 `tap-evidence` 用例，把 `commitShaSource='unresolved'` 与 `commitSha=null` 锁住；测试数 589 → 604。
- **仍缓**：多跳（category 1）turn 召回 0.1388，需要跨 session 证据聚合，排 4.7.x；三档语义分档记录（关 / 本地 / 远端）排到有远端端点时；`update(tapBytes)` 等价、vm.txt 未跟踪清单两项按 4.6.22 结论继续不修/随模板收口。

## 4.7.0 检索质量可证性（历史预置，已按上节落地）

> 详见 `docs/BENCHMARKS.md` §6。这里只留原始取舍记录与触发条件，避免路线散落在报告里。

- **做（已完成）**：答题层（生成 + 规则判分 + LLM judge 双采样）与检索层分开报；固定数据集 hash、固定 top-k、三档语义分别记录；先 500 题子集拿收敛区间，再决定全量。
- **做（已完成）**：检索层进 `npm run check` 硬门（session recall@10 ≥ 0.70、turn ≥ 0.40、session nDCG@10 ≥ 0.55），答题层只记趋势。
- **做（已完成）**：turn 粒度优化，最终走的是“写入侧上下文拼接 + 查询侧家族重排”，不是原设想的邻句并入。
- **不做**：为分数引入 LLM 抽取型写入（改变离线属性）；把 mem0/Zep 的分数直接当对比结论（harness 不同）；为分数放宽 1200 预算或 top-k。

## 4.6.16 本轮处理

> 状态：已完成（2026-11-27）。回应 4.6.15 复核汇编：2 条 P1（循环内饿死窗口、CLI 口径失实）+ 11 条 P2（去重后）；文档类 8 条本轮改，代码类 3 条登记 4.7.0。

- **复核项 P1-01（ENG-09）循环内指针抢占短行**：`addSection` 写指针前先校验 `used + 指针成本 + 剩余最便宜行成本 <= 1200`，不满足记 `pointer:false` 继续扫描；复现窗口 L=1146..1159，补 L=1151 回归（本文件内 8/8，去掉预留只此条失败）。
- **复核项 P1-02（架构）CLI 口径**：7 处文档收窄为“完整字段只在 HTTP `POST /omni-memory/tool` 可验证；CLI 与 MCP 仅文本”。
- **P2 文档类**：包数口径（#1）、4.6.14 快照勘误（#2）、两条回归注释数字（#3）、DESIGN §5.1 出参（#7）、P2-16 限定词（#8）、VM SKIP 逐字（#9）、`vm.txt` 出处（#10）、838 时点（#11）。
- **登记 4.7.0（代码类）**：`cachedProfile` 失败退避与 stack（#4/ENG-11）、`omitted.items` 子字段声明（#5/ENG-12）、烟测白名单显式 `SyntaxError -> false` 断言（#6/ENG-14）。

## 4.6.15 本轮处理

> 状态：已完成（2026-11-27）。回应 4.6.14 复核汇编：2 条 P1（契约失配）+ 7 条 P2；不追加语义变更。

- **复核项 P1-01「不饿死」**：`addSection` 的整节预检改为对全体条目取 `min(正文, 指针)`，超长首条不再带走可容纳的短条目；补“超长首条 + 可容纳短次条”和“整节连标题都打不开”两条回归用例。
- **复核项 P1-02 `included` 声明**：`output.schema` 补 `picked/budget/budgetUsed/included/omitted`；文档收窄为“完整字段只在 HTTP `/omni-memory/tool` 可验证；CLI 与 MCP 仅文本”（4.6.16 再勘误：CLI 无 `memory_profile` 命令）。
- **P2-01 包数过期**：五处统一为 `238 → 210`（4.6.14 干净 HEAD；4.6.15 发布提交 214、最终 HEAD 216；4.6.16 干净 HEAD 218），删除 208 的旧口径。
- **P2-02 838 残留**：4.6.13 条目改为“历史无落证值，自 4.6.14 起撤销”，不再解释为“4 位 id 定值”。
- **P2-03 facts 漏计 `- `**：成本改 `正文 + 3`，并预检“标题 + 第一条事实”，孤立 `相关事实：` 标题不再出现；`capProfileLines` 同步剥离。
- **P2-04 早退分支无回归**：新增两条仓库内用例；烟测白名单抽成 `isPathLikeImportError()` 并加表驱动测试。
- **P2-07 `cachedProfile` 全吞异常**：`catch` 记 `projectKey` + 错误到 stderr，保留上次可用文本，不再缓存空串。
- **P2-05/08/09/10/11/12 文档与表述**：`included` 明确为 number 数组（`omitted` 为对象数组）；同一 `P1-01` 编号加限定词（“复核项 P1-01”/“基线 P1-01”）；改“输入签名不变，输出新增 included”；完成报告重编号、契约改“六条”；VM 复跑与最终 HEAD 的时序注明“测试在 `dc83bcf`，随后 reset 到 `673f906d`（仅文档）”；包排除表述收窄（`WEB-UI-*` 未覆盖小写 preview，`COMPLETION-*` 仍在包内）。

## 4.6.14 本轮处理

> 状态：已完成（2026-11-27）。回应 4.6.13 复核汇编：P1-01 残留 + 可低成本收口的 P2；不追加语义变更。

- **P1-01 整节静默丢弃**：`addSection` 早退分支改为“标题 + 首条正文/指针”预检；能放标题就进循环，超长条留指针并记 `omitted`；连指针都放不下时逐条记 `pointer:false`。补“最新超长笔记 + 两条短规则”回归用例。
- **P2-03 契约收窄**：`omitted` 只承诺“被裁的 note 条目”；facts/标题无 note id，不入 `omitted`（DESIGN §6.24 同步）。
- **P2-05 分隔符口径**：文档改为“首行之后每行计 1 个 `\n`，n 行共 n−1 个”。
- **P2-06 不可达回调**：`capProfileLines` 加直接单测（裁剪回调、孤立标题剥离），不再只靠生产路径推断。
- **P2-07 `included` 不可验证**：`memory_profile` 返回 `included`。
- **P2-08 烟测降级过宽**：只对 `ERR_MODULE_NOT_FOUND` 等路径/解析类错误降级，其它导入异常抛出。
- **P2-09 事实行同源**：`profileFactLines` 计分隔符、超限 `continue`。
- **P2-10/11/12/13**：CHANGELOG 4.6.13 条目的 838 标为历史无落证值（自 4.6.14 起撤销）；DESIGN NFR-12 与日期同步；完成报告重编号、契约改“六条”；3/598 标为 4.6.12 历史口径。
- **P2-14 云主机留证**：4.6.14 起保存 `docs/evidence/<ver>-vm.txt` 原始 TAP 行（含 `# SKIP` 逐条）。
- **P2-15 过期报告随包**：`package.json` 排除复核/体检/AUDIT/RECHECK 等模式，238 → 210 files（4.6.14 干净 HEAD；4.6.15 为 214）。

## 4.6.13 本轮处理

> 状态：已完成（2026-11-27）。结构评审（基线 `d84cb1c`/4.6.12，P0 0 / P1 15 / P2 16）后只收验收可信度三项；其余排 4.7.0。

- **P1-02 画像预算漏算换行**：`addLine` 成本改按含分隔符计，`capProfileLines` 的回调把被裁条目写进 `omitted`，`included` 按实际保留过滤；行合计 1199 / 拼接 1202 的边界不再静默砍末条。
- **P1-15 `picked` 恒真断言**：测试改为定值断言；新增一条边界用例覆盖换行计费与 `omitted` 上报。
- **P1-03 安装烟测断言被吞**：`try` 只包动态导入，断言移出并用 `Number.isFinite`；两条路径分别 `t.diagnostic`。
- **QA-07/QA-08 文档口径**：README/CHANGELOG/DESIGN 的“生产库实测 6 条/1150”改为“同库同排序模拟对照 + 安装后实测 picked=3/budgetUsed=598”；README 示例 tag 统一为 `v4.6.13`。
- **排 4.7.0**：除已在 4.6.13 修掉的 QA-07/QA-08 外的全部 P2，以及**基线 P1-01**（`scope=project` 语义与跨项目记忆泄漏）、P1-06、P1-08（证据新鲜度）、失败语义 P1-04/05、并发阻塞 P1-10~P1-14、发布边界 P1-07/09。

## 延后项

### R-01 `note_candidates` 去重未进事务、无唯一约束

- 状态：延后，目标 4.7.0 / schema 21。
- 事实：`insertNoteCandidate()` 在 `insertChunk()` 事务之外；表只有普通索引。
- 后果：跨进程并发可能产生重复 pending 候选，review 时产生状态噪音，不是硬数据损坏。
- 为什么不在 4.6.1 做：只包事务仍挡不住跨进程；正确方案是 `(scope, hash)` 部分唯一索引 + 迁移去重，属 schema 变更。
- 触发条件：生产库出现同 scope 同 hash 的重复 pending 候选，或并发 PoC 复现。
- 验证：两个进程并发 ingest 同一候选句各 50 次，重复行恒为 0。

### R-02 `warmSemantic` 无调用点

- 状态：延后，先做基准再定。
- 事实：`lib/semantic-embed.mjs` 导出 `warmSemantic()`，仓库内无调用点。
- 为什么不在 4.6.1 做：CLI 每次预热会增加启动成本和约 37 MiB 常驻内存；“CLI 冷加载 453ms”是 4.2.1 旧数据，v4.6.0 未复测。
- 更好的方式：只给常驻 HTTP 服务做异步预热；CLI 保持按需，或转发到 7788。
- 触发条件：常驻服务首查延迟实测明显高于预热后，且内存预算允许。

### R-03 remote 向量队列只写不搜会丢向量

- 状态：延后，先量化召回损失。
- 事实：仅 `backend.kind !== 'hashed'` 时进入 4096 上限队列；默认 hashed 后端同步写入，不受影响。
- 为什么不在 4.6.1 做：改队列上限或写入侧 flush 会影响网络与写延迟，需要先知道丢多少、召回降多少。
- 触发条件：remote 模式只写 5k/10k 条再检索，召回下降超过可接受范围。
- 验证：记录 `vectorDropped`、补检索召回对比。

### R-04 性能用例并发假失败

- 状态：延后，归测试基建，不改产品预算。
- 事实：报告全量 10k p95 557ms，隔离 55ms；本机全量 483/483、项目索引专项 1.17s。
- 为什么不在 4.6.1 做：按一次慢盘/并发数据改阈值会失去回归价值。
- 更好的方式：CI 把性能用例单独串行跑；warm sync 用相对 cold 比例 + 宽松绝对上限。
- 触发条件：连续 5 次干净环境复现超预算。

### R-05 `store.mjs` 上帝模块与 `bind*Runtime` 隐式依赖袋

- 状态：延后，目标 4.7.0；本轮只做安全守卫共享化。
- 事实：`store.mjs` 约 3529 行，`bindRouteRuntime` / `bindToolRuntime` 注入大量函数。
- 为什么不做大爆炸拆分：SQLite 生命周期、迁移、向量、备份、租约耦合深，一次拆风险大于收益。
- 更好的方式：先加必填依赖清单与启动断言，再按热点逐块提取。
- 触发条件：新增功能再次显著扩大 `store.mjs`，或出现因漏注入导致的运行时报错。

### R-06 `client.js` 无 DOM 行为级测试

- 状态：延后。
- 理由：引入 DOM 测试环境会增加 dev 依赖和维护面；当前未发现 UI 逻辑导致的记忆核心故障。
- 更好的方式：先抽纯函数测试；出现重复 UI 回归再上 DOM 测试。

### R-07 vendor WASM/模型无签名

- 状态：延后。
- 理由：当前按字节数/哈希校验，Release manifest 已签 package/launcher；给 37 MiB 资产上签名会显著增加发布链复杂度。
- 触发条件：供应链威胁模型要求覆盖全部随包二进制。

### R-08 project-index 同步遍历阻塞事件循环

- 状态：延后。
- 理由：363 文件 211ms、1,001 文件专项整体 1.17s；典型项目不受影响。
- 触发条件：单仓超过 2,000 文件，或索引期间 HTTP p95 明显劣化。
- 更好的方式：只把扫描/读取换成异步分批，不重写解析器。

## 不采纳

### N-01 强行统一所有 limit 默认值

- 不采纳理由：MCP `memory_search`、HTTP `/search`、project search 服务对象不同，统一默认会破坏调用方。
- 替代：只修负数/非数越界；REFERENCE 写清每个入口的默认与上限。

### N-02 给 MCP 补 `persona clear`

- 不采纳理由：清空画像是破坏性管理能力，放在 HTTP 管理面更安全。
- 替代：文档标注“HTTP 管理面专属”。

### N-03 限制 `/project/sync` 的任意 root

- 不采纳理由：“任意项目一条命令建索引”是产品目标；限制 root 会砍掉核心能力。
- 替代：文档明确本机信任边界、CSRF、不要把 7788 暴露公网。

## 已知但不单独立项

- 非 strict 超长 body 静默变空对象：需要遍历 `/consolidate`、`/candidate`、`/project/sync` 等调用点，和 413 语义一起改；暂不塞进 4.6.1 安全补丁。
- OpenAPI `info.version=1.0.0`、`servers` 硬编码 7788：属描述性契约，等有外部 C 类宿主接入再改。
- `check-launcher` 在非 Windows 跳过、git fetch 硬编码 IP、历史 `.log` 噪音：环境/可用性问题，不单独发版。
- `verify-release` 响应体回显：本轮顺手截断；其余错误载荷统一等 API 错误码专项。

## 报告已过时或不成立

- “实跑 473/476”：4.6.1 后当前 `npm test` 为 483/483；报告环境总耗时 58.65s，存在并发争用和系统策略干扰。
- “DESIGN 仍是 4.5.1”：4.6.0 时已同步 4.6.0，4.6.1 已同步 4.6.1。
- “HOST-ADAPTERS 仍是 3.10.3 / 25 工具 / 10 path”：4.6.1 已同步 4.6.1 / 30 工具 / 26 路由 / 15 path，并修正“五通道同一文本”表述。
- “project-index warm sync 3.3s”：本机专项整体 1.17s，生产增量 95ms；未稳定复现。

## 复查记录

- 2026-11-26：4.6.1 完成。新增 7 个用例，全量 483/483；只读 Host、`/export` 方法、`/tool` 落层、负数 limit、审计告警、测试钩子门均已落地。R-01～R-08 继续延后，N-01～N-03 继续不采纳；下次复查在 4.7.0 立项前。

## 4.6.7 本轮处理（覆盖率评审）

> 来源：`docs/COVERAGE-REVIEW-2026-11-26.md`（提交 47ac157 口径：源码核心 87.77% 行 / 69.20% 分支）。状态：已完成（2026-11-26，`npm test` 527/527，`npm run check` 通过）。

| 项 | 结论 | 事实复核 | 理由 / 替代 | 验证 |
|---|---|---|---|---|
| P0-1 `index.js` 请求体边界 | 本轮做 | 335-394 整段无覆盖；strict/lenient 两套路径都无断言 | 请求体是唯一未鉴权的输入面，错误码必须逐条钉死 | `test/entry-body-4.6.7.test.mjs` 10 条，按 code + status 断言 |
| P0-2 prompt 注入预算/诊断 | 本轮做 | 531-570 无覆盖，`setLastInjection` 无断言 | 预算裁剪决定注入是否截断召回，属于正确性问题 | `test/prompt-and-dream-4.6.7.test.mjs` 覆盖预算、争议过滤、诊断字段 |
| P0-3 dream 定时租约 | 本轮做 | 582-594 无覆盖 | 定时器会开库；异常外抛即打断宿主 | 同文件：默认关闭、开启后租约可回收、dispose 清理 |
| P0-4 CLI `project` 族 | 本轮做 | 633-727 只测了预览分支；`link --apply` 会迁移真实数据 | 不可逆路径必须验副作用，不能只看打印 | `test/cli-project-rules-4.6.7.test.mjs` 直接读库核对行数与别名 |
| P0-5 CLI `rules` 写盘 | 本轮做 | 218-272 写盘/预览/marker 分支无覆盖 | 会把文本写进用户仓库文件 | 同文件：预览不改盘、重复写字节一致、marker 不成对时跳过 |
| P0-6 MCP stdio 主链路 | 本轮做 | 180-226 47 行连续零覆盖 | 客户端协议故障直接表现为“服务不可用” | `test/mcp-stdio-4.6.7.test.mjs` 跨进程断言帧、错误码、chain、SIGINT |
| P0-7 `bin.mjs` 未测量 | 本轮做 | 从未被 import，无覆盖率数据 | 独立进程入口最容易漏测且最容易泄漏 stderr | 同文件 spawn 冒烟：exit 0、无 ExperimentalWarning、tools/list 非空 |
| P0-8 `memory_write` raced 分支 | 延后（P1） | 分支要求“另一宿主先写入”，单进程内事务串行不可达 | 造双进程并发才能稳定复现；现在写会造成 flaky | 触发条件：引入多进程写入回归时补；复查版本 4.6.10 |
| 重要：store force/restore | 延后（P1） | 区间确认存在，但属数据一致性深路径 | 与 schema 无关但需要构造迁移态库 | 复查版本 4.6.10（4.6.8 未做） |
| 重要：read-routes dream 路由 | 延后（P1） | 996-1038 未覆盖 | 需要 bridge 注入口跑真实路由，改动面比补测大 | 复查版本 4.6.10（4.6.8 未做） |
| 重要：doctor 分支 / schema 分支 | 延后（P1） | doctor 35.96%、schema 50.00% 分支 | 低风险但收益小 | 复查版本 4.6.10（4.6.8 未做） |
| 覆盖率盲区（前端 JS / 12 个脚本） | 不采纳“标 0%” | 这些文件不进 Node 测试进程，本来就没有覆盖率数据 | 给它们记 0% 是错误结论；替代：单独做前端与脚本冒烟，不进源码分母 | 已在 DESIGN §6.20 记录 |

### 完成报告里的 commit 号口径（自 4.6.7 起）

- 完成报告“发布”节只写版本、tag、Release id/链接、资产清单、生产与云主机核对结论；**不写报告自身所在提交的 SHA**。
- 精确 SHA 只允许出现在两处推送后可改的位置：tag 注解与 Release 正文的“发布核对”段。
- 万一必须写，只能写成“Release 建立时的提交”，并紧跟 tag 现值以 `git rev-parse <tag>^{commit}` 为准。

## 4.6.8 本轮处理（覆盖率重测）

依据 `docs/覆盖率重测报告-4.6.7-2026-11-27.md`（只读重测）。重测把 4.6.6 报告的 `index.js 47.84%` 判为单记录口径产物（并集 97.18%），并要求立刻补 `server.mjs` 207-208 与 `hosts/cli.mjs` 行门槛。

| 项 | 决定 | 事实依据 | 收益 / 风险 | 落地 |
| --- | --- | --- | --- | --- |
| P0-5 `server.mjs` 180-226 缺 207-208 | 本轮做 | 上轮用 `'null'`（无 id）只走 log 分支，带 id 的 `RPC.internal` 回帧无断言 | 协议故障直接表现为“服务不可用”；补后该段 47/47 | `test/mcp-dispatch-error-4.6.8.test.mjs` 2 条 + harness 增 `explode` 工具 |
| P0-2 `hosts/cli.mjs` 行 ≥70% | 本轮做 | 实测 61.31%，缺口在 274-348（context）、366-407、445-499、738-789 | 入口层是唯一的脚本面向用户面；补后 **74.28%**（641/863） | `test/cli-project-search-4.6.8.test.mjs` 7 条 |
| `routes` 诊断恒为 `pending` | 本轮做（真实缺陷） | 源码从声明到使用从未更新 `routeState`，诊断字段永远说谎 | 可观测字段必须真实，否则排障会被误导 | `index.js` 挂载后写 `mounted`/`failed`，导出 `routeStateSnapshot()` |
| `project init` 只读目标抛栈 | 本轮做 | 盘根上 `mkdirSync` 抛 `EPERM`，退出 1 + 打栈 | 脚本调用方拿到的是崩溃而非可处理错误 | 改为 `无法写入 <file>：<msg>` + 退出 2 |
| `context --json` 忽略 JSON | 本轮做 | 空库路径直接打印散文，`--json` 无效果 | 破坏脚本可解析性；同命令两种输出 | 改为输出工具原值 JSON |
| 4.6.6 报告单记录口径说明 | 本轮做 | 重测报告 §5 建议⑤ | 不改数字只加口径限制，避免误读 | `docs/COVERAGE-REVIEW-2026-11-26.md` 顶部口径说明 |
| dream `dispose` 清定时器断言 | 延后（P1） | 复核报告指出 dispose 后零断言；需要能观测“timer 不再触发”的内部探针 | 收益是断言强度，改动涉及测试钩子，风险高于本版目标 | 复查版本 4.6.10 |
| CI 固定测试顺序 / `server.mjs` 多次采样 | 不做 | 当前无 CI，本地串行已固定顺序；重复采样成本高 | 无 CI 时采样结论无法复现 | 引入 CI 后再做 |

结论：报告两条“立刻”门槛均达成——`server.mjs` 180-226 47/47、`hosts/cli.mjs` 74.28% ≥ 70%。未达成项与理由如上，均带复查版本。


### 4.6.8 复核结论（`docs/复核报告-4.6.8-2026-11-27.md`）

- 三项 4.6.8 复查项（`store` force/restore、`read-routes` dream 路由、`doctor` 分支）**本轮未做**，复查版本顺延 `4.6.9`；理由不变：需要构造迁移态库或 bridge 注入口，收益低于本轮两条覆盖率门槛。
- `routeState` 的 `failed` 分支：代码写 `failed` 并 rethrow，但 `registerWhenAvailable` 会按宿主隔离原则吞掉异常，测试只能用「快照状态」观测；本轮构造失败挂载未成功（`registerRoutes` 的抛点不在 `webServer.register` 首次调用），**断言留 4.6.9**。
- `sign-release` 默认只写 v2，导致 v1 资产残留 4.6.7；已改为发版时显式跑 `--schema v1` 与 `--schema v2` 两次。此约定对本版本及以后生效。
- TAP 证据必须晚于本版最后一次代码提交：docs-only 提交可以晚于 TAP，但任何改代码的提交之后必须重跑 `npm test` 并重生成 evidence。


### 4.6.8 第四轮定稿复核（`docs/复核报告-4.6.8四轮定稿-2026-11-27.md`）

| 项 | 决定 | 事实依据 | 收益 / 风险 | 落地 |
| --- | --- | --- | --- | --- |
| 安装脚本放行「docs-only 后代」（报告 §6 选项 A/B） | **待拍板** | `scripts/install.mjs:110-112` 硬校验 `HEAD == release.commit`；远端 main 已比 tag 多 3 个 docs-only 提交 | B 省掉一条 `git checkout v4.6.8`，风险是放宽校验后可能被夹带源码改动（可用 `git diff --name-only` 严格限定 `docs/` 挡住）；改动约 10 行 + 测试，须随下一个代码版本发 | 候选 4.6.9，等确认后实施 |
| 三轮报告把 v1 资产 id 写反（`798471758` 实为 v2） | 已记录勘误，不改原文 | v1 = `798471813`（482 B，schema v1）；v2 = `798471758`（629 B，schema v2） | 历史报告保留原样，避免“改证据” | 汇总 §7 与本文件记录 |
| DESIGN 固定文案条缺「无 id」分支 | 本轮做（文档） | §3 第 2 项写明“无 id 只记日志” | 契约与实现对齐 | `DESIGN` §6.21 补半句 |

### 4.6.9 已落地（2026-11-27）

- **安装放行 docs-only 后代**（定稿复核报告 §6 选项 B）：`describeHeadDelta()` 判定发布提交是 HEAD 祖先且 diff 全在 `docs/` 下时放行；非 `docs/` 路径、改名移出 `docs/`、非祖先关系一律拒绝。5 条测试覆盖正反两向。
- 恒真断言真实化：`entry-diagnostics-4.6.8.test.mjs` 改为校验 `lastInjection.chars` 与渲染长度一致。
- 证据：Windows 545/545，云主机 545/542/0/3（`docs/evidence/4.6.9.json` 与 `4.6.9-vm.txt`）。

### 4.6.9 复核（`docs/复核报告-4.6.9-2026-11-27.md`）：两条重要是文档措辞，代码项进 4.6.10

| 项 | 决定 | 事实依据 | 收益 / 风险 | 落地 |
| --- | --- | --- | --- | --- |
| I-1「产物来自发布提交」措辞失实 | 本轮改文档 | 安装器实际从 `HEAD` 读字节，签名哈希只验发布提交对象；等价性押在 `describeHeadDelta()` 单点 | 夸大机制会掩盖单点依赖 | DESIGN §6.22、4.6.9 汇总 §5 已改为“字节等价靠 docs-only 判定” |
| I-1 加固：字节级绑定 | **4.6.10 已完成** | 安装改为从 `release.commit` 读 `package.json` 与启动器，并与 manifest 哈希直比 | 消除单点依赖 | 已落地 |
| S-4 新增第 5 条测试断言偏弱 | **4.6.10 已完成** | 改名为“空提交参数被拒绝”并补 `allowed === false` | 断言强度 | 已落地 |
| S-5 `merge-base` 故障被标成 `not-a-descendant` | **4.6.10 已完成** | 退出码 1 才算非祖先，其它非零退出记 `git-failed` | 原因码与契约一致 | 已落地 |
| S-6 `GIT_BIN` 可劫持验证链 | **4.6.10 已写清边界** | 自 v3.11.8/v4.0.0 已有，本轮未扩散；前置是能设进程环境变量的本地攻击者 | 属既有设计取舍；加固要动安装与文档 | 复查版本 4.6.10，评估结论见 DESIGN §6.22 信任边界段 |
| README 根目录那句“按发布提交安装” | **4.6.10 已完成** | 4.6.10 改代码后本就要发版，README 随之改成“安装对象取发布提交” | 措辞与实现一致 | 已落地 |
| T-1 安装输出无原始文件 | 本轮补证据 | 复跑 `npm run setup` 并把控制台输出存档为 `docs/evidence/4.6.9-install.txt` | 自述变可核 | 已落地 |
| T-2 `github.com:443` 不通属网络事实 | 不改 | 只能靠 `git ls-remote` 与 API 通道旁证 | 无法在项目内证明 | 保持叙述 |

### 4.6.11 已落地（2026-11-27）：覆盖率盲区三条收口

| 项 | 决定 | 事实 | 落地 |
| --- | --- | --- | --- |
| read-routes dream 路由 996-1038 | 本轮做 | 走真实 HTTP 适配器补 replace/rollback 往返、二次回滚`not superseded`、`note not found`、`noteId required`、GET 405×2、proposals、`scope=all`；该段全部转绿（read-routes 1118→1150/1296） | `test/read-dream-routes-4.6.11.test.mjs` |
| doctor 分支 | 本轮做 | 直接调用 `runDoctor`：缺 package、缺数据目录、库不存在、非法端口、垃圾字节库、空库缺表、可达但版本不符、strict 判定；doctor 258→302/348 | `test/doctor-branches-4.6.11.test.mjs` |
| dream `dispose` 清定时器断言 | 本轮做 | 替换 `setInterval/clearInterval` 后断言：默认不建定时器；`OMNI_DREAM_INTERVAL_MS=50` 建 1 个句柄，disposer 清除的正是该句柄 | `test/dream-timer-dispose-4.6.11.test.mjs` |
| server 205→217 的口径 | 本轮定案 | 同树双跑：server 两次均 320/345、命中行集合一致；判定为 4.6.8→4.6.9 的用例差异，非运行抖动。cli 637/641 抖动如实记录 | `docs/evidence/4.6.11-coverage.txt` |
| store 净 -6 行 | 只记事实 | 2925-2934 备份导入冲突分支未命中、2480-2481 新命中；单跑 backup 用例仍 0，说明 4.6.9 那 8 行来自偶发状态 | 不改代码凑覆盖 |
| R-06 `client.js` DOM 测试 | 仍延后 | 需 jsdom 类新 devDependency，补丁版不接受 | 复查版本 4.7.0 |
| R-01 / schema 21 | 仍放 4.7.0 | 事务 + 唯一约束迁移要真实并发验证 | 不变 |
### 4.6.12 已落地（2026-11-27）：全局段预算饿死（用户实测发现）

| 项 | 决定 | 事实 | 落地 |
| --- | --- | --- | --- |
| 单条长 note 连带丢弃其后短规则 | 本轮修 | 生产库 note#1321（284 字）先入选、note#1320（1077 字）放不下，旧 `break` 让整段停在第 1 条、只用 292/1200 字符；`continue` 后同库同排序保留 6 条、1150 字符 | `lib/profile.mjs` |
| 被省略的长规则彻底失联 | 本轮修 | 额度内写 `- note#<id> 超长已省略（memory_search 取回）` 指针 | `lib/profile.mjs` |
| 省略不可见 | 本轮修 | `memory_profile` 增 `budgetUsed` / `omitted` | `lib/tool-definitions.mjs` |
| 写入时不提示超预算风险 | 本轮修 | `scope=global` 且 >400 字返回非阻断 `promptBudgetHint` | 同上 |
| 是否调大 1200 预算 | 不做 | 每轮注入成本线性上涨，且不解决饿死 | 保持常量 |
| 是否截断长规则正文塞进段内 | 不做 | 半句规则比指针更危险 | 统一指针 |
### 证据时钟口径（自 4.6.8 起）

- 判定 TAP/evidence/lcov 是否覆盖最终代码，只用「文件 mtime 顺序 + lcov 里新版行号」，**不看 `git commit` 的对象时间戳**（它只是提交元数据，不等于源码落盘时刻）。
- docs-only 提交允许晚于 TAP；任何改代码的提交之后必须重跑 `npm test` 并重生成 evidence。
- `verify-release` 只读 v2 manifest，v1 错配是既有盲区；发版时必须显式签 v1 并单独核对远端资产内容。


### 4.6.8 第三轮复核结论（`docs/复核报告-4.6.8三轮闭环-2026-11-27.md`）

| 项 | 决定 | 事实依据 | 收益 / 风险 | 落地 |
| --- | --- | --- | --- | --- |
| 4.6.7 server 基线数字（`205/226`、`210`） | 本轮做（文档纠错） | lcov 原生字段实测：4.6.7 `LF 226 / LH 214` = 94.69%，180-228 段 45/47，207/208 未覆盖；4.6.8 `LF 228 / LH 205` = 89.91%，段 49/49，207/208 已覆盖 | 基线数字错会连带动量结论错（本轮原文还写了“段覆盖不变”，与“新增失败帧断言”自相矛盾） | 汇总 §4 与本节改按 LF/LH 直读；前一份复核报告补勘误 |
| `entry-diagnostics-4.6.8.test.mjs:62` 恒真断言 | **4.6.9 已完成**（改为校验 `lastInjection.chars` 等于渲染长度） | `assert.equal(section.text({}).length >= 0, true)` 恒真 | 收益是断言真实；改测试须重跑 TAP 并重发版，本版已发布，不值得为一条断言再移 tag | 复查版本 4.6.10 |
| v1 盲区“已闭”表述 | 本轮做（措辞纠正） | `verify-release` 的 `manifestUrlForRelease` 仍优先取 v2，v1 错配不会让它失败 | 夸大脚本能力会让下一次发版漏检 v1 | 改为“v1 已人工回读，脚本盲区仍在” |
| 云主机证据强度 | 本轮做（补实测） | 已在 `f0679f2` 上重跑 `npm test`：540/537/0/3，skip 为 launcher-install（Windows-only）、install-launcher（Windows-only）、attachSession（大小写路径键仅 Windows/macOS） | 由推断性证据升为实测证据 | `docs/evidence/4.6.8-vm.txt` 重写 |
| 错误回显行为变更未入 DESIGN | 本轮做（文档） | `DESIGN.md` 要求行为变更先入本文 | 下游若断言报错文本，需要一处权威说明 | DESIGN §6.21 新增一条 |
| docs-only 提交是否移动 tag | 本轮定策略：不移动 | 后两次移动均由 docs-only 触发，每次重签 manifest + 换资产 id，并催生 `02b77612` 无效 SHA 返工；客户端下载字节未变 | 省掉重复成本；代价是 tag 指向的 commit 不含最后文档修正，且 `npm run setup` 硬校验 HEAD 等于发布提交、升级前须 `git checkout v4.6.8` | DESIGN §6.21 + 本文件记录 |
