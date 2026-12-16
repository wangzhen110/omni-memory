# 全息记忆（`@local/omni-memory`）设计规格

| 项 | 值 |
|---|---|
| 文档版本 | 4.12.0 |
| 插件版本 | 4.12.0 |
| 状态 | 已评审（本文为开发与验收的**唯一依据**） |
| 目标平台 | DSH 0.2.2-rc.3 原生插件（Desktop，Windows 11，Node 22.23.4，`engines >=22.13`）；MCP / HTTP / OpenAPI / CLI 宿主通用 |
| 最后更新 | 2026-12-11 |
| 变更规则 | 任何行为变更必须先改本文并升版本，再改代码 |

**写作原则**：本规格只声明两类内容——① 已实现且被测试覆盖的行为；② 明确标注为「未实现」并有对应 FR 编号的需求。禁止把计划写成现状。

---

## 0. 术语与约定

| 术语 | 含义 |
|---|---|
| 记忆（memory） | 一条可检索的持久条目，分 note / fact / chunk 三类 |
| 笔记（note） | 结论、偏好、规则，人为或模型判断后写入 |
| 事实（fact） | `subject-relation-object` 三元组，带有效期 |
| 转录（chunk） | 会话原文片段，自动捕获，只增不改 |
| 墓碑（tombstone） | `deleted_at` 非空，逻辑删除，保留审计 |
| 画像（profile） | 注入系统提示的那一小段高权重笔记（≤1200 字） |
| 硬失败（hard failure） | 抛错、丢数据、数据损坏 |
| 软降级（soft degradation） | 功能可用但召回变差（如 FTS 不可用退回 LIKE） |

约定：所有时间戳为 Unix 毫秒；所有文本按 UTF-8 存储；所有 SQL 使用预编译语句。

---

## 1. 需求

编号规则：`FR-*` 功能需求，`NFR-*` 非功能需求，`CON-*` 约束。每条需求都有**验收标准**，并在 [第 10 节](#10-测试与追溯) 映射到测试。

### 1.1 功能需求

| 编号 | 需求 | 验收标准 | 状态 |
|---|---|---|---|
| FR-01 | 写入笔记 | `memory_write(kind=note)` 返回自增 id；同 scope 同文本重复写入返回 `deduped=true` 且不新增行 | ✅ |
| FR-02 | 写入事实（双时态） | 同 `(subject,relation)` 已有有效行时，旧行 `valid_to` 被置为当前时间，新行生效；旧行不删除 | ✅ |
| FR-03 | 写入片段 | `kind=episode` 写入 chunks 并进入 FTS 索引 | ✅ |
| FR-04 | 自动捕获 | 会话提交 `user/message`、`assistant/message` 后，正文进入 chunks，来源形如 `session:<id>#<seq>` | ✅ |
| FR-05 | 自包含捕获约束 | 捕获过程不得读取会话投影、不得 prepare 会话、不得阻塞或中断回合；异常必须被吞掉 | ✅ |
| FR-06 | 中文检索 | 查询 `插件报错` 能命中包含该子串的条目（无需空格分词） | ✅ |
| FR-07 | 英文标识符检索 | 查询 `inspectSession` 命中包含该标识符的条目 | ✅ |
| FR-08 | 分层混合召回 | 一次查询同时搜索 notes / facts / chunks，按统一打分排序并跨层去重 | ✅ |
| FR-09 | 常驻注入 | 系统提示中出现长期记忆段，总长 ≤1200 字；无笔记时不产生任何字符 | ✅ |
| FR-10 | 注入时效 | 写入或遗忘后 30 秒内（实现为写入即失效）注入内容反映变更 | ✅ |
| FR-11 | 画像工具 | `memory_profile` 返回注入文本、预算、统计 | ✅ |
| FR-12 | 时间线 | `memory_timeline(entity)` 返回该实体全部事实，含已失效项及其有效期 | ✅ |
| FR-13 | 遗忘 | `memory_forget(kind,id)` 置墓碑；此后检索与画像不再出现；行仍存在 | ✅ |
| FR-14 | 界面浏览 | 左栏「记忆」面板列出笔记与事实，含类型、正文、来源、作用域、重要性 | ✅ |
| FR-15 | 界面搜索 | 面板搜索框调用同一检索算法，展示命中条数与结果 | ✅ |
| FR-16 | 界面遗忘 | 面板按钮触发遗忘并刷新列表 | ✅ |
| FR-17 | 向量融合排序 | 黄金集 MRR 不低于仅词面基线 | ✅ 内置本地语义：词面 MRR 0.776 → 0.927（hashed）→ **0.958**（语义优先，BGE-small-zh int8；旧双路 0.979） |
| FR-18 | 图游走召回 | 通过实体边扩散，召回直接匹配不到的相关条目 | ✅ 已实现（2 跳、衰减 0.5、按边召回） |
| FR-19 | 冲突标记 | 笔记之间冲突时置 `contested=1` 并在界面标注 | ✅ 已实现（显式 `contradicts` + 余弦 ≥0.9 启发） |
| FR-20 | 做梦校验 | 离线任务用原文核对笔记，发现错误时标记并留痕；替代需人工确认且可回滚 | ✅ 已实现（覆盖度 + 特征词缺失判定；`apply` 只标记，`commit`/单条 replace 才替代） |
| FR-21 | 真语义嵌入后端 | 换说法（无共享字）仍能召回；默认零配置，不要求用户安装服务、拉模型或配 key | ✅ 已实现：`BAAI/bge-small-zh-v1.5` int8 ONNX + ONNX Runtime WASM 随包分发，进程内 CPU 推理；远程 OpenAI 兼容 `/embeddings` 仍可选 |
| FR-22 | 面板分页与状态展示 | 列表支持 `limit/offset` 并显示总数；卡片展示 `contested`、`verification`、`evidence`、`superseded` | ✅ 已实现 |
| FR-23 | 转录增长治理 | `memory_compact` 按保留上限墓碑化最旧转录；行保留可审计；dry-run 默认 | ✅ 已实现 |
| FR-24 | 自动召回开关 | 开启时用当前用户消息预取 top-3 并拼入提示；`OMNI_AUTO_RECALL=0` 关闭 | ✅ 已实现（默认开启） |
| FR-25 | 对话结尾状态条 | composer 下方一行显示注入字数、召回条数、存量；60 秒内生效时亮绿点 | ✅ 已实现 |
| FR-26 | 项目级/全局级分层 | 转录按工作目录落项目层；画像=全局+当前项目；检索项目视图含全局；面板可切层 | ✅ 已实现（ADR-013） |
| FR-27 | 归属判断机制 | 写入按措辞判定层并回传依据；检索有当前项目时含项目+全局，无项目时只走全局 | ✅ 已实现（ADR-014，8 用例） |
| FR-28 | 模型复核归类 | 规则先落层，后台调 `llm` 复核，判错则迁移并留痕 | ✅ 可配置；默认 `off`，显式开启后生效（ADR-015/017，7 用例） |
| FR-29 | 记忆星图 | 实体为星、事实为连线、笔记挂载；拖拽旋转/滚轮缩放/惯性/空闲自转 | ✅ 已实现（ADR-016，5 用例） |
| FR-30 | 故障经验写入 | 笔记可写 `problemKey`、`solutionStatus`（verified/unverified/failed/expired）、`evidence`；`problemKey` 做去空白、小写、限长归一化 | ✅ 已实现（ADR-027） |
| FR-31 | 故障经验检索 | `memory_search` 支持只传 `problemKey` 精确查，支持 `status`/`kind` 过滤；精确指纹命中置顶，verified 排在 failed/expired 之前 | ✅ 已实现（ADR-027） |
| FR-32 | 解法复用反馈 | `memory_solution_report` 按 success/failed/expired 回写状态；success 累计 `reuseCount` 并记录解法验证时间 | ✅ 已实现（ADR-027） |
| FR-33 | 召回质量反馈 | `memory_feedback` 对 note/fact 记 `useful` / `misleading`；搜索返回计数与质量，反馈参与 Bayesian 平滑后的排序 | ✅ 已实现（schema v12） |
| FR-34 | 渐进披露 | `memory_get` 按 kind+id 展开完整正文，最多 20 条；默认当前项目 + global，`all` 需显式 | ✅ 已实现 |
| FR-35 | 笔记修订链 | `memory_amend` 产生新 revision，旧行 `superseded_by` 指向新行；搜索只见新行，旧行保留审计 | ✅ 已实现 |
| FR-36 | 检索质量门禁 | 黄金集 recall ≥ 0.85、MRR ≥ 0.9；`npm run bench:golden` 失败即退出码 1，CI 强制执行 | ✅ 已实现（当前 MRR 0.979） |
| FR-37 | 无 MCP 宿主适配 | `GET /packet` 返回可注入的画像+召回包；`POST /tool` 暴露受限工具面；`openapi.json` 可被 function-calling/OpenAPI 客户端导入 | ✅ 已实现（HTTP adapter） |
| FR-38 | 会话自动捕获 | `memory_ingest` 写转录并抽取 pending 候选；候选必须显式 accept 才成为 note；`scope=all` 拒写；单条上限 4000 字、每 chunk ≤3 候选 | ✅ 已实现（schema v13） |
| FR-41 | 零配置语义索引 | 默认开启、离线；模型随包；新写入进入语义队列；旧库后台回填；`semantic_vectors` 按模型签名隔离 | ✅ 已实现（schema v14；`memory_reindex semantic` 可强制回填） |
| FR-39 | 经验巩固 | `memory_consolidate` 按精确 `problemKey` + 精确 scope 合并；默认 dry-run；应用时写来源链摘要、旧行只 supersede、反馈计数汇总 | ✅ 已实现 |
| FR-40 | 分层画像与重排 | 画像分 `## 全局` / `## 当前项目`；可选 cross-encoder rerank（未配置端点零延迟，失败回落融合排序）；本地/远程 embedding 预设 | ✅ 已实现 |
| FR-42 | 跨平台项目键稳定 | Windows/macOS 同一路径不同大小写生成同一项目键；旧键首次打开时按路径迁移到 canonical key，迁移幂等且不误合并同名目录 | ✅ 已实现（schema v15，ADR-031） |
| FR-43 | 版本可见与受控更新 | `/health`、`/omni-memory/status`、`/overview` 与面板顶栏显示当前版本；`daily-sync` 默认只报告，`--apply` 才更新；更新前必须验证 GitHub Release 的 Ed25519 清单、包哈希、启动器哈希与签名提交谱系，只快进到签名提交；启动器安装到内容寻址路径后再切换任务；`--restart` 才重启服务 | ✅ 已实现（3.11.8；`scripts/daily-sync.mjs`、`lib/update-signature.mjs`、`scripts/install-launcher.mjs`） |
| FR-44 | 读取记忆时版本提醒 | `memory_context`（MCP/CLI）与 `/omni-memory/packet` 读取时检查云端 `main/package.json`；发现更高版本时在返回文本顶部提示“云端有新版，是否更新由用户决定”，不命令 AI 自动执行；成功结果缓存 30 分钟，失败 5 分钟，Contents API 与 raw 回退共享 2.5s 总预算，检查失败不阻塞记忆读取；缓存回读校验版本结构与 TTL，失败不保留旧远端版本；并发读取用跨进程单飞锁只发一次请求 | ✅ 已实现（3.11.6；`lib/version-check.mjs`） |
| FR-45 | 产品化入口与诊断 | `/hub` 非等宽档案索引（记忆库/检索/关系图/项目/接入/状态，横向索引行而不是六卡网格）与 `/m` 手机端纸质底稿式只读搜索；`/star-map.html` 保留既有星图；`omni doctor` 只读诊断 Node、数据目录、SQLite 完整性、语义资产、HTTP、计划任务；`npm run setup` 先验证官方 Release 的 Ed25519 清单、签名 commit、干净工作树与启动器 SHA-256，再安装/创建计划任务；`setup:dev` 只做同提交哈希自洽；默认 dry-run，`--apply --start` 才落盘与启动 | ✅ 已实现（4.0.1 产品化入口；4.1.0 重绘 `/hub` 与 `/m`；4.1.1 手机读数改为单行；`hosts/shared/doctor.mjs`、`scripts/install.mjs`、`scripts/verify-release.mjs`） |
| FR-46 | 开源发布与公共验证 | OSI 许可证 AGPL-3.0-only + 商业例外；贡献/安全/行为准则/治理文件；`npm run demo` 隔离演示；`npm run qa` 跑黄金集与 120 例质量套件；`verify:release` 与 `setup --require-release` 共用发布验签逻辑 | ✅ 已实现（4.0.1；`LICENSE`、`LICENSING.md`、`scripts/demo.mjs`、`scripts/qa.mjs`、`docs/QUICKSTART.md`） |
| FR-47 | 项目代码索引 | 任意项目一条命令建立可增量重建的模块/符号/API/依赖索引；索引是派生缓存，源码始终权威；查询返回 `sourceRef`、行号、`sha`、`stale`；与 note/fact 的决策/历史/坑合并；不存源码正文 | ✅ 已实现（4.6.0，schema 20，ADR-032；4.9.15 增模块记忆卡与按需切片） |
| FR-48 | HTTP 信任边界与工具作用域 | 所有 HTTP 路由先校验 loopback，再拒绝缺失或伪造 Host；只读 `/omni-memory/*` 与面板同规则，403 返回 `error`；`/export` 只接受 GET；HTTP `/tool` 省略 `scope` 时继承服务启动的项目/会话层，显式 `scope` 优先；`project_search` 的 `limit` 限定为 1..80 的整数；跨 scope 审计失败写 stderr；`OMNI_TEST_*` 钩子仅在 `OMNI_TEST_MODE=1` 且处于 Node 测试运行器时生效 | ✅ 已实现（4.6.1/4.6.2；`hosts/shared/http-guard.mjs`、`lib/read-routes.mjs`、`lib/project-index.mjs`） |
| FR-49 | 事件索引与结构化时间检索 | 每条 note/chunk 写入时派生一条事件元组（参与人、被提及人、what、when_at、when_text、地点、类型、置信度），抽取不调模型；`memory_search(mode="events")` 支持 `participants`/`eventTypes`/`timeRange` 过滤并返回真实日期；`mode="hybrid"` 先按事件定位、对 owner 原文回填、再用 `ranked` 补足预算（默认 22 条），事件摘要只作指针；`ranked` 命中附 `eventAt`/`anchorAt`/`resolvedAt`/`participants`；参与人与提及按整名精确匹配；相对时间保留锚点并折算 `resolved_at`；中文日期/相对时间可解析；中文参与人收紧为“姓氏+名字/对话说话人”，过滤字段名与英文技术词；中文无后缀城市与点/斜杠日期可抽取；中文事件类型线索可分类；事件池先按相关度排序再截断；事件表可删可重建，`npm run memory:events` 回填存量，`--rebuild` 在规则变更后重抽全部活行；hybrid 先取与 4.9.4 相同的事件优先预算成员，再按 `ranked` 排名排序；事件 owner 继承 ranked 排名、事件-only 后置，`hits` 与 `citationRank`/`citationOrder` 同序（4.9.6，见 `docs/COMPLETION-4.9.6-2026-12-01.md`） | ✅ 已实现（4.9.3，schema 23；`lib/event-extract.mjs`、`lib/event-index.mjs`、`lib/tool-definitions.mjs`；准确率见 `docs/ACCURACY-4.9.1-2026-12-01.md`；cat1/3/4 泛化见 `docs/COMPLETION-4.9.4-2026-12-01.md`；ranked-first 见 `docs/COMPLETION-4.9.6-2026-12-01.md`） |
| FR-50 | MCP 默认项目识别与调用时切换 | MCP 启动先看 cwd 是否有 `.omni-project` / `.omni/project.json`：有则以 cwd 项目为准，指向其他项目的 `OMNI_PROJECT_DIR` 被忽略并在 stderr 记一行；cwd 无身份时才用 `OMNI_PROJECT_DIR`，再向上最多 12 层查找项目身份，最后允许 `.git` 根回退；都找不到时只开 global，不创建 `proj:<basename>#hash` 伪项目；`memory_context` 始终返回实际 `scope` 与实际 `scopeSource`，未识别时文本提示“未识别项目，回退 global”；可选 `cwd` 在调用时解析项目层，宿主切换工作区无需重启进程；`attach:false` 仍注册 `memory_context` / `memory_rules` | ✅ 已实现（4.9.7；`hosts/shared/project-root.mjs`、`hosts/shared/boot.mjs`、`hosts/mcp/bin.mjs`、`hosts/shared/context-tool.mjs`；`test/mcp.test.mjs` 覆盖无身份、A/B 切换与过期 `OMNI_PROJECT_DIR`） |
| FR-51 | 上下文预算与命中可见性 | `memory_context` 的 `text` 总长 ≤1800 字符；先扣固定段与代码索引预算，再为命中区预留 240..640 字符（可用预算的 40%），长画像/用户设定不得挤掉命中；命中按完整条目行组装，单行超长才截断并标省略；`hits` 是实际出现在文本中的条数，`hitsFound` 是截断前召回数；至少保留第一条可用命中 | ✅ 已实现（4.9.7；`hosts/shared/context-tool.mjs`；基线 `length:1800,reportedHits:2,visibleHits:0` → `length:1237,hitsFound:2,visibleHits:2`） |
| FR-52 | NUL 文本的应用层规则 | `memory_write` / `memory_amend` 的新文本、主题、关系、客体、来源、证据含 NUL（`\u0000`）时直接报错；`memory_ingest` 的任意宿主载荷把 NUL 替换为 `\uFFFD`，不整轮失败；历史行在画像与检索读取时按第一个 NUL 前的可见前缀处理，保证 Node 22/24 的 SQLite 驱动差异不改变输出；公开工具返回不出现 NUL 后的隐藏正文 | ✅ 已实现（4.9.7；`lib/text.mjs`、`lib/profile.mjs`、`lib/search.mjs`、`lib/tool-definitions.mjs`；`test/min-content-gate-4.6.17.test.mjs` 覆盖写拒绝与旧行读取） |
| FR-53 | CLI 双机备份与恢复 | `omni export [--path <文件名>] [--active-only]` 复用 `memory_export`，只写 `$OMNI_HOME/memory/backups` 下的单个 `.json`，默认含墓碑与审计链；`omni import --path <文件名> [--apply]` 复用 `memory_import`，默认只预览不写库，`--apply` 才合并，重复导入按内容去重；往返保留 `scope`、`source`、问题指纹、事实有效期与墓碑状态 | ✅ 已实现（4.9.7；`hosts/cli.mjs`；`test/cli-backup-4.9.7.test.mjs` 双 home 往返） |
| FR-54 | 产品入口中文检索门禁 | `npm run check` 在干净检出、无模型 API key、无 LoCoMo 数据集时运行 `scripts/check-product-retrieval.mjs`；样本可分发，实际调用 `memory_write` / `memory_search` / `memory_context`，覆盖同名跨项目隔离、精确 `problemKey` 置顶、事件真实日期、来源原文回填；故意错配期望证据必须非零退出 | ✅ 已实现（4.9.7；`scripts/check-product-retrieval.mjs`；`check-product` 独立入口） |
| FR-55 | 上手文档版本与语义默认值一致 | README 与 QUICKSTART 的官方安装、验签示例统一使用 GitHub Releases 的 `<tag>`，不再写死历史版本；明确 `main` 的 `package.json` 是开发版、不是签名 Release；明确常驻 MCP/HTTP 默认启用离线语义模型，短进程 CLI 的 `context` / `search` 默认仅词法+哈希向量，`--semantic` 或 `OMNI_CLI_SEMANTIC=1` 才启用语义 | ✅ 已实现（4.9.7；`README.md`、`docs/QUICKSTART.md`、`docs/REFERENCE.md`） |
| FR-56 | 显式全局不继承启动项目代码包 | `memory_context` 的 `scope=global` 或 `scope=all` 不调用 `project_context`，返回 `project=null`，文本不得出现启动项目的代码索引、符号或源码路径；只有解析到具体项目 scope 时才追加代码包 | ✅ 已实现（4.9.8；`hosts/shared/context-tool.mjs`；`test/review-4.9.7.test.mjs` OM-07） |
| FR-57 | 调用时 cwd 的项目根严格识别 | `memory_context.cwd` 复用启动探测规则：cwd 必须是存在的目录，向上最多 12 层找 `.omni-project` / `.omni/project.json`，允许 `.git` 根回退；普通目录、文件和不存在的路径都回退 global，不生成路径派生 `proj:<basename>#hash`；有身份时来源显示 `.omni-project` 或 `.git 根` | ✅ 已实现（4.9.8；`hosts/shared/context-tool.mjs`、`hosts/shared/project-root.mjs`；`test/review-4.9.7.test.mjs` OM-08） |
| FR-58 | 超长范围标签的预算与可见计数 | 范围标签展示长度 ≤180 字符，保留项目名前缀与 `#hash` 尾部并标省略；`hits` 从最终组装并截断后的文本重新计算，范围标题不得挤掉命中正文；普通项目范围行为不变 | ✅ 已实现（4.9.8；`hosts/shared/context-tool.mjs`；基线 `len=1797 hits=1 found=1` 正文缺失 → 修复后正文可见且计数一致） |
| FR-59 | 公开读路径统一 NUL 前缀 | `ranked`、`hybrid`、`events`（`hydrate:true`）、`enumerate`、`memory_get`、`memory_timeline`、HTTP `/node` 与面板摘要都按第一个 NUL 前的可见前缀返回；`memory_export` / `memory_import` 与原始库字节保留完整 NUL 后缀，不做破坏性迁移 | ✅ 已实现（4.9.8；`lib/search.mjs`、`lib/event-index.mjs`、`lib/tool-definitions.mjs`、`lib/read-routes.mjs`、`lib/profile.mjs`、`lib/store.mjs`；`test/review-4.9.7.test.mjs` OM-10 断言磁盘原始字节不变） |
| FR-60 | 产品门验证事件回填而非 ranked 补位 | 产品门必须找到 `kind=event`、`hydrated=true`、`ownerKind=note`、`ownerId` 指向签署笔记、`source` 与 fixture 一致的 hybrid 命中，并断言 `hydratedEventHits>=1`；只保留 ranked 补位时同一断言必须非零退出 | ✅ 已实现（4.9.8；`scripts/check-product-retrieval.mjs`；`test/product-gate-negative.test.mjs` 新增 ranked-only 负控） |
| FR-61 | 备份读取保留原始文本字节 | `memory_export` 的快照读取不得依赖 SQLite 的 TEXT 返回行为：所有快照文本列按 `CAST(col AS BLOB)` 取字节并以 UTF-8 解码，Node 22 与 Node 24 导出同一库必须得到相同 JSON 文本；普通文本、空字符串与 SQL NULL 保持原义；公开读取仍按 `beforeNul` 前缀规则返回，磁盘原始字节不被改写 | ✅ 已实现（4.9.9；`lib/store.mjs` `snapshotStore`；`test/review-4.9.8.test.mjs` OM-12；Node 22→24 与 Node 24→22 双向导入按 SQL `hex()` 逐列比对） |
| FR-62 | 事实结构化字段统一可见前缀 | `memory_get`、`enumerate`、`ranked`、`hybrid` 与 `memory_timeline` 返回的 fact `subject` / `relation` / `object` / `source` 都按第一个 NUL 前的可见前缀；timeline 查询本身也按可见前缀匹配，隐藏后缀不改变实体命中；磁盘原始字节保持完整 | ✅ 已实现（4.9.9；`lib/tool-definitions.mjs`、`lib/search.mjs`、`lib/read-routes.mjs`；`test/review-4.9.8.test.mjs` OM-13） |
| FR-63 | 损坏身份文件不生成伪项目 | `.omni-project` / `.omni/project.json` 只有能解析出合法 `proj:...#hash` 或稳定 `id` 才算身份；非法 JSON、缺少键、无效键且无 `id` 的文件不得按原始内容散列出新项目；探测向上寻找有效父级身份，无有效身份且无 Git 根时回退 global；来源显示与实际信号一致 | ✅ 已实现（4.9.9；`hosts/shared/project-root.mjs`、`lib/store.mjs`；`test/review-4.9.8.test.mjs` OM-14） |
| FR-64 | 跨项目上下文按请求根校验文件 | `memory_context` 把调用时识别到的项目根传给 `project_context`；显式 scope 缺少 root/cwd 时使用该 scope 的索引根；A 宿主查询 B 项目时，B 未变文件 `stale=0`，修改 B 后 `stale=1`；A/B 存在同名相对路径文件时仍以 B 为准 | ✅ 已实现（4.9.9；`hosts/shared/context-tool.mjs`、`lib/tool-definitions.mjs`、`lib/project-index.mjs`；`test/review-4.9.8.test.mjs` OM-15） |
| FR-65 | 快照文本键不得合并 | `memory_export` 的快照 SELECT 必须对每个文本列只投影一次并按 BLOB 读取，不得用驱动返回的截断 TEXT 键做二次连接；`persona.key`、`relations.name`、`entity_aliases.alias` 等含 NUL 的同前缀旧键在源库、备份 JSON 和目标库中都必须保留原字节与条数，整数主键不受影响 | ✅ 已实现（4.9.10；`lib/store.mjs` `rowsPreservingTextBytes`；`test/review-4.9.9.test.mjs` OM-16；Node 22→24 与 24→22 双向 SQL `hex()` 比对） |
| FR-66 | JSON 身份值严格校验 | 身份文件区分 JSON 解析成功与传统纯文本；JSON `null`、数组、字符串、数字、布尔值不生成身份；`key` 只接受字符串，`id` 只接受字符串或有限数字，对象/数组/`null` id 一律拒绝；合法旧纯文本 id 继续支持 | ✅ 已实现（4.9.10；`lib/store.mjs` `readProjectIdentityFile`；`test/review-4.9.9.test.mjs` OM-17） |
| FR-67 | 损坏身份不阻断 Git 根回退 | 损坏身份文件位于 Git 检出内时，项目范围由 `.git` 根生成稳定键，来源显示 `.git 根`；普通目录仍回退 global 并显示未识别来源；有效父级身份优先于 Git 根 | ✅ 已实现（4.9.10；`lib/store.mjs` `projectKeyFromCwd`；`test/review-4.9.9.test.mjs` OM-18） |
| FR-68 | scope 与 cwd 同时出现时的代码校验 | 两者项目键一致时以 cwd 检出校验文件；只传 scope 时继续使用索引根；两者不一致时保留显式 scope，来源明确提示 cwd 键不一致，且不生成可能误导的代码包 | ✅ 已实现（4.9.10；`hosts/shared/context-tool.mjs` `resolveScope`；`test/review-4.9.9.test.mjs` OM-19） |
| FR-69 | 超长 scope 不得挤掉召回正文与不匹配提示 | `memory_context` 对显式 scope、范围来源与命中 scope 的展示都应用长度预算（范围 260 字符、命中 90 字符）；“项目键不一致，未用于代码校验”固定放在标签头部，不能被头尾裁剪吃掉；最终文本保持在 1800 字符预算内，`hits` 必须与可见命中一致，长项目键不得让正文、证据或不匹配原因消失 | ✅ 已实现（4.9.11；`hosts/shared/context-tool.mjs` `scopeSection`/`hitLine`；`test/review-4.9.10.test.mjs` OM-20） |
| FR-70 | 嵌套 Git 检出的父身份与子检出不得错配 | 项目位置解析一次返回 `{key,root,source}`：有效 `.omni-project` / `.omni/project.json` 身份优先于 `.git` 根，子目录的独立 `.git` 不得抢在有效父身份之前；损坏身份但存在 Git 根时回退 Git 根，键与来源一致；`memory_context` 用同一解析结果决定 scope、代码校验根与 `stale`，父 scope + 子 cwd 键不一致时不得声称匹配或用子检出校验父代码 | ✅ 已实现（4.9.11；`lib/store.mjs` `projectLocationFromCwd`/`resolveProjectLocation`；`hosts/shared/project-root.mjs` `nearestProjectRoot`；`hosts/shared/context-tool.mjs` `resolveScope`；`test/review-4.9.10.test.mjs` OM-21） |
| FR-71 | 模块记忆卡与按需代码切片 | `project_context` 对 `module:` / `dir:` / `code:` / 路径 / 符号 / route 输出固定段位：新鲜度、身份、负责、入口与公开面、代码位置、关系（imports / imported by / tests）、变更影响、历史与原因、怎么改；`includeCode`、`startLine`、`endLine`、`maxLines`、`maxBytes` 从已索引源码按行读取切片，带行号、`sha`、`actualSha`、`stale`、`truncated`、`totalLines`、`bytes`；`maxBytes` 按 UTF-8 源字节计（选中行内容 + 行间换行，不含显示行号前缀），超限可截断行内内容并返回确定范围；卡片预算截断时 ref 只描述实际可见行（`startLine`/`endLine`/`bytes`/`visibleLines`），请求范围另放 `selectedStartLine`/`selectedEndLine`/`selectedBytes`，`truncated` 合并源码与展示截断；预算连围栏都放不下时输出短提示，不留未闭合 Markdown；路径必须真实位于项目根内，源码不写入 SQLite | ✅ 已实现（4.9.15，4.9.16 收紧字节与公开字段，4.9.17 修正展示范围；`lib/project-index.mjs`、`lib/tool-definitions.mjs`、`lib/read-routes.mjs`、`hosts/cli.mjs`；专项 39 项） |
| FR-72 | 项目检索归一化与模块锁定增量 | 查询同时归一化 camelCase / snake_case / kebab-case 并按 token OR 取候选，精确符号 > 路径/模块 > 签名 > 摘要，同文件非精确符号最多 3 条；`kind=symbol` 返回符号集合，具体类型过滤保留；精确/限定名称在候选截断前优先；`dir:` 同时参与检索、上下文与影响面；模块锁定时若发现 stale 或目录新增文件先做一次增量同步；同 scope 不同检出读取目录卡时保留已绑定索引，不自动改索引根；sha 未变但 mtime/bytes 变化只更新索引戳；索引扫描只读可索引扩展名并跳过隐藏/生成目录 | ✅ 已实现（4.9.15，4.9.16/4.9.17 修跨检出、新增文件、时间戳、精确召回；`lib/project-index.mjs`、`lib/project-adapters/js.mjs`；4.9.17 基准 577 files / 1,755 symbols / 34 APIs / 1,057 edges / 313ms；20 题 top1 100%、MRR 1.000、p95 27ms） |
| FR-73 | 索引扫描与读卡可靠性 | 目录/文件扫描遇到 `EACCES` 等非 `ENOENT` 错误时 `indexProject` 返回 `ok:false`、`scanComplete:false`、`scanErrors`，在清空 scope 前退出，现有索引一行不删；目录卡自动同步遇到不完整扫描时跳过同步、保留原索引并在卡顶列出失败路径；文件集合新增/删除时，对未改但含 import 的文件重解析依赖，新增 import 目标后 `projectImpact` 能立即看到反向依赖；未变目录卡同一路径一次调用只读一次正文，且不读取目标目录外已索引文件 | ✅ 已实现（4.9.17；`lib/project-index.mjs`、`hosts/cli.mjs`、`lib/read-routes.mjs`；专项覆盖目录读失败、卡片预算可见范围、新增/删除 import 目标、读放大） |
| FR-74 | `memory_context` 精简编译追踪 | 参数 `trace` 默认 false；仅 `trace:true` 时额外返回 `compileTrace: {budget:{total,used}, included:[{kind,id,reason}], droppedCount, compileMs}`；`included` 只列最终可见命中（≤10，与 `hits` 一致），`reason` 只取 `problem-key/lexical/semantic/graph/event/profile/code/stale/contested`（精确 problemKey 优先，其余看 `via` 再落到 contested/stale）；不回传正文、不缓存 trace；默认调用输出与 4.9.38 字段一致 | ✅ 已实现（4.10.0；`hosts/shared/context-tool.mjs`；`test/review-4.10-trace.test.mjs`） |
| FR-75 | 记忆-代码引用绑定与过期标注 | schema 27：note 写入/修订时抽取当前项目索引中真实存在的相对路径与符号名（各 ≤10，总 ≤20）写入 `memory_refs(owner_kind='note', owner_id, scope, ref_type, ref_key, bound_sha, bound_at, last_checked_at)`，唯一键 `(owner_kind, owner_id, ref_type, ref_key)`；读取命中时按当前 `code_files`/`code_symbols` 的 sha 实时校验，返回最多 3 条 `staleRefs[{refType,refKey,reason}]`（`file-changed`/`file-missing`/`symbol-missing`），分数乘 `OMNI_STALE_PENALTY`（默认 0.85，0 关闭降权但保留标记）；`memory_search`/`memory_get`/列表接口/`memory_context` 命中行显示 `源码已变`；无索引或 global 不绑不报错；amend 生成新 revision 重新绑定并保留旧行引用；`/omni-memory/list?review=1` 筛选 contested 或 stale（候选上限 1000）；`scripts/memory-refs.mjs --backfill` 默认 dry-run | ✅ 已实现（4.10.0；`lib/memory-refs.mjs`、`scripts/memory-refs.mjs`、`lib/store.mjs`、`lib/search.mjs`、`lib/tool-definitions.mjs`、`lib/read-routes.mjs`、`hosts/shared/context-tool.mjs`；`test/review-4.10-refs.test.mjs`、`test/review-4.10-context.test.mjs`） |
| FR-76 | Skill 经验卡（零新工具） | `memory_write` 支持 `kind:'note'` 且 `subtype:'skill'` + `struct`；严格校验 `trigger`（非空 ≤200 字）、`steps`（1–10 条非空）、`boundaries`/`whenNot`/`tests` 条数与序列化总长 ≤8000 字符，非法直接报错不入库；落 `notes.subtype/struct_json`；`memory_get` 返回解析后的 `subtype`/`struct`；`memory_search` 支持 `subtype:'skill'` 精确过滤，命中带 `subtype` 与 `trigger`，普通 note 不因关键词被误收；`memory_context` 技能行前缀 `【技能】` + 截断 60 字的 trigger；复用回写走既有 `memory_solution_report`；amend 新 revision 保留 `subtype/struct_json` | ✅ 已实现（4.11.0；`lib/tool-definitions.mjs`、`lib/search.mjs`、`hosts/shared/context-tool.mjs`、`hosts/cli.mjs`；`docs/SKILL-FORMAT.md`；`test/review-4.11-skill.test.mjs`） |
| FR-77 | 跨会话任务包 memory_task | 新增第 29 个内核工具（`tools/list` 共 31 个）`memory_task`，支持 `action:start|update|get`；`taskId` 形如 `task:<时间戳>:<随机>`；`scope` 默认当前项目、拒绝 `all`、可显式 `global`；`start` 校验标题与子任务（`description` 必填，状态 `pending|in_progress|completed|blocked`），`update` 局部更新且 `subtasks` 按 id 增量合并、`decisions/blockers` 追加去重，`get` 只读当前可见 scope（不接受 `all`）；`task_states` 持久化；`memory_context` 对当前 scope/global 的 active 最近任务注入 `## 当前任务`（≤240 字，在 `available` 预算内扣除），无 active 任务时输出与 4.9.38 逐字节一致；HTTP 工具白名单、OpenAPI 描述名单、CLI `omni task start|update|get` 同步登记 | ✅ 已实现（4.11.0；`lib/tool-definitions.mjs`、`lib/store.mjs`、`lib/profile.mjs`、`hosts/shared/context-tool.mjs`、`hosts/cli.mjs`；`test/review-4.11-task.test.mjs`、`test/tools.test.mjs`） |
| FR-78 | 工具注解与风险分级 | 全部 31 个 MCP 工具带 `annotations{readOnlyHint,destructiveHint,idempotentHint,openWorldHint:false}` 与 `riskLevel`（L0 只读/L1 可逆写入/L2 破坏性或含写操作）；本地 29 工具由 `TOOL_META` 统一注入，`memory_context`/`memory_rules` 显式 L0；MCP `tools/list` 透传 `annotations`；`memory_candidate` 因包含 `accept/reject` 写操作定为 L2 非只读 | ✅ 已实现（4.11.0；`lib/tool-definitions.mjs`、`hosts/shared/rules.mjs`、`hosts/mcp/server.mjs`；`test/review-4.11-annotations.test.mjs`） |
| FR-79 | 面板修订与待复核 | 面板列表/搜索显示 `技能` 与 `源码已变（N 处）` 徽章；active 且未 superseded 的 note 可打开修订弹窗，经 `POST /omni-memory/tool` 调 `memory_amend`（要求 `x-omni-csrf:1` 与同源），失败展示服务端错误详情，成功刷新；`/omni-memory/list?review=1` 只返回 `contested=1` 或 `staleRefs` 非空的 note（候选上限 1000）；前端加载列表传 `review=1`，无 query 时仅 notes，有 query 时按 note 且 contested/staleRefs 过滤；修订保留 `subtype/struct_json` | ✅ 已实现（4.12.0；`hosts/http/web/panel.html`、`hosts/http/web/app.js`、`hosts/http/web/style.css`、`lib/read-routes.mjs`、`lib/tool-definitions.mjs`；`test/review-4.12-panel.test.mjs`） |

### 1.2 非功能需求

| 编号 | 需求 | 指标 | 当前实测 |
|---|---|---|---|
| NFR-01 | 单次检索延迟 | p95 < 300ms（1 万行以内） | **本机复核（Node 22.23.2）：p95 = 2.4ms @ 10,000 行；2.4ms @ 100,000 行；6.0ms @ 1,000,000 行；1M + 5 万向量 + 100 万 bigram 固定边界 226.9ms，3.12.1/3.12.2 自适应边界 129.8ms（无并发、命中 400/400）**（`bench/bench.mjs`，标准 bench 使用 global scope 并断言 `hitTotal > 0`；两段式有界检索见 ADR-020）。3.11.x 发布基准（`bench/release.mjs`）：100k 检索 2.8–3.2ms、写入 4.4–4.6ms；1M 检索 2.8–2.9ms、写入 4.6ms；1M `/list` 966–976ms（高负载 2276ms）、`/overview` 2026–2136ms（高负载 4456ms）；稳态 open 100k 10.6ms / 1M 46.5ms。面板全库统计超出 300ms 交互预算但检索/写入不受影响（[基准](BENCH-3.11.0-2026-11-22.md)） |
| NFR-02 | 注入开销 | 每次装配 ≤ 1 次 SQLite 读；缓存命中时 0 次 | 满足（30s 缓存） |
| NFR-03 | 写入不阻塞回合 | 捕获写入耗时 p99 < 5ms | 满足（单条 insert + 索引） |
| NFR-04 | 崩溃一致性 | 进程被强杀后数据库可打开、已提交行可读 | 满足（WAL + synchronous=NORMAL） |
| NFR-05 | 数据可追溯 | 每条记忆有 `source` 或用例可解释其缺失 | 已捕获项均带 source |
| NFR-06 | 数据不丢失 | 遗忘为墓碑；事实失效为 `valid_to`；无物理删除 | 满足 |
| NFR-07 | 失败隔离 | 任一子系统（FTS/路由/注入）失效不得导致会话不可用 | 满足（全部 try/catch + 可选降级） |
| NFR-08 | 隐私 | 所有数据仅存本机 `$DSH_HOME/memory/omni.db`；HTTP 仅 loopback，且浏览器跨站写请求被 Origin 校验拦截；默认不上传 | 部分满足：数据库未加密，loopback HTTP 仍依赖本机进程边界，未做进程级鉴权（ADR-017）。内置本地语义在进程内推理，不联网；显式配置 `OMNI_EMBED_URL`/远程 `OMNI_EMBED_PROVIDER` 会外发嵌入文本，配置 `OMNI_RERANK_*` 会外发查询与候选正文，均需用户自行选择可信端点 |
| NFR-09 | 可卸载 | 卸载插件后不残留运行中的监听；数据文件保留由用户决定 | 满足（3.11.8 起提供 `install-launcher.mjs` / `uninstall-launcher.mjs`，卸载任务与监听，默认保留数据） |
| NFR-10 | 测试可靠性 | 自动化测试通过率 ≥95% | 793/793（100%，TAP 真值门） |
| NFR-11 | 界面本地化 | 中英词典注册，切换语言无需重载插件 | 已实现（词典 + 订阅重渲染） |
| NFR-12 | 多进程并发 | 同机 N 个宿主进程共用一个库，同时读写不丢数据、不报锁错 | 全量用例含 6 进程并发用例；写入等待上限 5s（ADR-028） |
| NFR-13 | 测试临时目录可回收 | `npm test` 结束后不遗留 `omni*` 临时沙箱；异常退出的目录可按运行归属回收，历史无标记目录只预览 | 已实现（4.9.13；每进程独占 `omni-run-*` 根 + 标记 + 存活判定；自动清理只删已退出自有沙箱，`--include-legacy` 显式确认才处理历史目录；Node 22/24 全量前后 `omni*` 均为 0） |
| NFR-14 | 宿主资源归属 | 同一 home 被新宿主重新绑定后，旧宿主 cleanup 不得关闭新宿主自己的连接；重复清理安全，调用方 home 不删除 | 已实现（4.9.14；`configureStore()` 递增 `storeEpoch`，`openStore()` 记录 epoch，cleanup 同时校验 `home` 与 `epoch`；同目录 A/B 回归） |

### 1.3 约束

| 编号 | 约束 | 原因 |
|---|---|---|
| CON-01 | 禁止调用 `sessionQuery.inspectSession` 操作在线会话 | 会 prepare 会话、顶掉实时投影，聊天区变空白（本项目实测事故） |
| CON-02 | 禁止替换 `conversation.chat.flow` 单例槽位 | 替换后默认聊天流消失 |
| CON-03 | 只依赖公开 Service（`tools` / `systemPrompt` / `webServer` / `slots`） | 内部 API 随版本变动（mnemon 崩溃案例） |
| CON-04 | HTTP 路由必须校验来源为 loopback；写操作只接受 POST 并校验 `Origin` 与 `x-omni-csrf` | 阻止网络来源读取与浏览器跨站写；**不构成进程级认证**（同用户本机进程仍可读写，见 ADR-017） |
| CON-05 | 不得在 `systemPrompt.section` 内做网络/模型调用 | 该函数在每次装配同步执行 |
| CON-06 | 数据目录固定 `$OMNI_HOME/memory`（默认回退 `$DSH_HOME`） | 便于备份与迁移 |

---

## 2. 设计决策（ADR 索引）

| 编号 | 决策 | 结论 | 详见 |
|---|---|---|---|
| ADR-001 | 存储引擎 | SQLite（`node:sqlite` 内置），WAL | [ADR/001-storage.md](ADR/001-storage.md) |
| ADR-002 | 删除语义 | 墓碑 + 事实失效，永不物理删除 | [ADR/002-no-hard-delete.md](ADR/002-no-hard-delete.md) |
| ADR-003 | 捕获路径 | 只订阅 `session/event` 提交后事件流 | [ADR/003-capture-path.md](ADR/003-capture-path.md) |
| ADR-004 | 注入策略 | 单段系统提示，1200 字预算，30s 缓存 | [ADR/004-injection.md](ADR/004-injection.md) |
| ADR-005 | 界面位置 | 左栏导航 + `main` 面板，不用 `conversation.view` | [ADR/005-ui-seat.md](ADR/005-ui-seat.md) |
| ADR-006 | 检索顺序 | 先词面（FTS+分词），向量与图后置 | [ADR/006-retrieval-order.md](ADR/006-retrieval-order.md) |
| ADR-007 | 默认向量后端（历史） | 哈希字符 n-gram（512 维）+ RRF，非语义；3.9.2 起本地语义并行；4.4.0 起语义为主，hashed 降为语义不可用/空结果时的兜底 | [ADR/007-embedding-backend.md](ADR/007-embedding-backend.md) |
| ADR-008 | 嵌入后端可插拔 | 环境变量切换；远程写入入队、检索前惰性刷新 | [ADR/008-pluggable-embedding.md](ADR/008-pluggable-embedding.md) |
| ADR-009 | 图路线与冲突 | 按遍历到的边召回；冲突用显式声明 + 相似度启发 | [ADR/009-graph-and-contradiction.md](ADR/009-graph-and-contradiction.md) |
| ADR-010 | 做梦校验 | 确定性覆盖度 + 特征词缺失；不调用模型 | [ADR/010-dreaming.md](ADR/010-dreaming.md) |
| ADR-011 | 增长治理与本地化 | 墓碑化保留上限；词典 + 订阅重渲染 | [ADR/011-retention-and-i18n.md](ADR/011-retention-and-i18n.md) |
| ADR-012 | 自动召回与状态条 | 事件预取 + 装配同步读缓存；小尾巴读同一份统计 | [ADR/012-auto-recall-and-footer.md](ADR/012-auto-recall-and-footer.md) |
| ADR-013 | 项目级/全局级分层 | 工作目录定项目键；画像=全局+当前项目；检索项目视图含全局 | [ADR/013-scope-layers.md](ADR/013-scope-layers.md) |
| ADR-014 | 归属判断机制 | 显式优先 + 措辞规则 + 保守落项目；检索默认当前项目 | [ADR/014-scope-judgement.md](ADR/014-scope-judgement.md) |
| ADR-015 | 模型复核归类 | 规则先落层，`llm` 后台复核并纠偏；失败保留规则 | [ADR/015-model-scope-judge.md](ADR/015-model-scope-judge.md) |
| ADR-016 | 星图实现 | Canvas 2D 手写投影，零依赖；拖拽/缩放/惯性/自转 | [ADR/016-star-map.md](ADR/016-star-map.md) |
| ADR-017 | HTTP 写入安全与默认隐私 | 写操作只接受 POST；Origin/CSRF 校验；模型复核默认关闭；队列有界 | [ADR/017-http-security-and-review-fixes.md](ADR/017-http-security-and-review-fixes.md) |
| ADR-028 | 多进程并发 | busy_timeout + BEGIN IMMEDIATE + 事务内去重 + meta 租约 | [ADR/028-multi-process-concurrency.md](ADR/028-multi-process-concurrency.md) |
| ADR-029 | 零配置本地语义 | BGE-small-zh int8 + ONNX Runtime WASM 随包；独立 `semantic_vectors`；后台回填 | [ADR/029-bundled-semantic.md](ADR/029-bundled-semantic.md) |
| ADR-030 | 语义索引生命周期 | 版本化待处理项、遗忘/替代 GC、队列丢弃计数、失败退避、短租约续期与强制重算 | [ADR/030-semantic-lifecycle.md](ADR/030-semantic-lifecycle.md) |
| ADR-031 | 跨平台项目键与旧 scope 迁移 | Windows/macOS 路径大小写归一；v15 `scope_aliases` 只迁移可反推旧键；chunk 冲突墓碑化 | [ADR/031-project-scope-alias.md](ADR/031-project-scope-alias.md) |

### 2.1 参考实现对照（可移植部分）

| 参考 | 移植/借鉴的具体内容 | 是否移植代码 |
|---|---|---|
| Anthropic《components of agent memory》 | 转录层与笔记层分离；注入只放少量结论 | 设计借鉴 |
| Zep / Graphiti | 事实有效期（`valid_from`/`valid_to`）与失效不删除 | 表结构移植 |
| HippoRAG 2 | 实体/边模型与后续 PPR 扩散 | 表结构移植，算法待做 |
| dsh-memento | 墓碑审计、协议化导出思路 | 语义移植 |
| meow-memory | 分层检索与打分权重 | 权重借鉴 |
| dsh-memory-openviking | 注入预算 1200 字与缓存 | 参数移植 |
| SQLite 官方 WAL 文档 | `journal_mode=WAL`、`synchronous=NORMAL` 组合 | 标准做法 |

---

## 3. 架构

![架构图](architecture.png)

### 3.1 容器视图

```
DSH Host 进程
├── 本插件 Host 半边（index.js，~680 行，只保留会话捕获/HTTP 安全壳/attachSession/apply）
│   ├── lib/store.mjs        SQLite 句柄、schema/迁移、向量队列、备份与候选（~3,300 行）
│   ├── lib/search.mjs       词面/语义/图召回、RRF 排序与 dream（~1,500 行）
│   ├── lib/profile.mjs      画像、persona、memory packet、OpenAPI（~640 行）
│   ├── lib/project-schema.mjs  schema 20 五张代码索引表与 scope 清理（~200 行）
│   ├── lib/project-index.mjs   项目扫描/增量/查询/上下文/影响（~1,000 行）
│   ├── lib/project-adapters/   js / api / generic / ctags 解析器（~1,000 行）
│   ├── lib/tool-definitions.mjs  28 个 MCP/DSH 工具定义（~1,500 行）
│   ├── lib/read-routes.mjs  26 条 loopback HTTP 路由（~1,250 行）
│   ├── capture       session/event → chunks
│   ├── recall        agent/inbox/claimed → 异步预取 top-3（TTL 120s）
│   ├── retrieval     分词 / FTS / bigram / hashed 或远程向量 / 本地语义 / 图游走 / RRF
│   ├── tools         29 个插件工具（write/ingest/candidate/consolidate/search/solution_report/profile/timeline/forget/dream/dream_proposals/dream_replace/dream_rollback/compact/reindex/export/import/restore/link_entity/persona/get/feedback/amend/task/project_sync/project_search/project_context/project_status/project_impact）
│   ├── prompt        systemPrompt.section：画像 + 召回段（同步读缓存）
│   └── routes        26 条 loopback HTTP（list/overview/search/graph/node/forget/restore/export/status/persona/persona/refresh/dream/proposals/dream/replace/dream/rollback/packet/openapi.json/tool/ingest/candidates/candidate/consolidate/project/status/project/search/project/context/project/impact/project/sync）
├── 本插件 Client 半边（client.js，~1500 行）
│   ├── sidebar.panellist[id=omni-memory]   左栏入口图标
│   ├── main[key=omni-memory]               记忆面板（分页/搜索/状态/遗忘）
│   └── conversation.composer.dock[memory-tail]  对话结尾状态小尾巴
└── 数据：$DSH_HOME/memory/omni.db（WAL，单文件）
```

### 3.2 组件职责与依赖方向

```
tools ─┐
routes ─┼→ retrieval ─→ store
prompt ─┘        ↑        ↑
recall ──────────┘        │
capture ──────────────────┘（只写）
```

约束：`store` 不依赖任何上层；`prompt` 只读；`capture` 只写；`retrieval` 纯读。任何组件不得反向调用。

---

## 4. 数据模型

### 4.1 表定义（与代码一致）

```sql
chunks(id PK, ts, session_id, role, text, hash, scope, source, importance, deleted_at)
notes(id PK, ts, scope, text, importance, source, revision, superseded_by, contested, deleted_at, problem_key, solution_status, solution_verified_at, reuse_count, last_used_at, subtype, struct_json)
facts(id PK, subject, relation, object, text, recorded_at, valid_from, valid_to, confidence, scope, source, contested, deleted_at)
entities(id PK, name UNIQUE, kind)
edges(id PK, src, rel, dst, scope, valid_from, valid_to, source)
vectors(id PK, kind, owner_id, dim, vec)
bigrams(id PK, layer, owner_id, gram)
memory_refs(id PK, owner_kind, owner_id, scope, ref_type, ref_key, bound_sha, bound_at, last_checked_at)
task_states(task_id PK, scope, title, goal, baseline_commit, subtasks_json, decisions_json, blockers_json, next_action, status, created_at, updated_at)
meta(key PK, value)
chunks_fts / notes_fts / facts_fts  -- FTS5，trigram 优先
  notes_fts 为 external-content（content='notes'），正文不存副本，trigger 同步
```

索引：`chunks_hash_active(hash, IFNULL(scope,'global')) WHERE deleted_at IS NULL` 是**部分唯一索引**，墓碑后的同文可以重新写入；`bigrams_gram(gram)` 支撑 2 字 CJK 查询。

### 4.2 不变量

| 编号 | 不变量 | 强制方式 |
|---|---|---|
| INV-01 | 同一 `(hash, scope)` 至多一条未墓碑的 chunk；墓碑后同文可重新捕获 | 部分唯一索引 + 先查后插 |
| INV-02 | 同一 `(subject, relation_canonical, object, scope)` 至多一条 `valid_to IS NULL` 且未墓碑的事实；`版本` 组跨别名单值，`位置`/`属性` 等类别组按对象去重 | 写入前按 canonical 组失效旧行；schema 26 部分唯一索引兜底 |
| INV-03 | `notes.revision ≥ 1` | 默认值 |
| INV-04 | 逻辑删除只写 `deleted_at`，不删行 | 代码约束（禁止 DELETE） |
| INV-05 | `chunks_fts` 行与 `chunks` 行 id 一致 | 插入时同事务写入 rowid |

### 4.3 迁移策略

`meta.schema_version` 记录整数版本；启动时按序执行 `MIGRATIONS[n]`。
**当前版本 27**。v7 移除全局 `chunks.hash` 唯一索引，改为按 `(hash, scope)` 的部分唯一索引；为 `edges` 补 `scope`、为 `facts` 补 `recorded_at`；新增 `bigrams` 索引表；并回填旧数据的 scope 与 bigram。v11 为 notes 增加故障经验字段，旧行保持为空/NULL，按 unverified 读取。v12 为 notes/facts 增加召回反馈计数（`recall_count`、`last_recall_at`、`useful_count`、`misleading_count`），旧行从 0 起算。v13 新增 `note_candidates`（会话自动捕获的待审候选），带 `status/scope/hash` 索引，旧库补表不丢数据。v14 新增 `semantic_vectors`（按 `(kind, owner_id, model)` 隔离本地语义向量），旧库补表，语义索引由后台回填。v15 新增 `scope_aliases`，用于跨平台路径大小写归一时记录旧项目键到 canonical 键的映射；迁移由 `ensureProjectAlias` 在打开工作区时执行。v16 为检索热路径补 `notes(scope, superseded_by, ts)`、`facts(subject, relation, scope, valid_to)`、`chunks(scope, deleted_at, ts)` 等索引；旧库启动时幂等补齐，不改变数据。v17 为 notes 增加 `text_hash` 与 `(scope, text_hash)` 索引，写入去重、导入与 restore 先走哈希候选、再比对原文；旧库启动时按 1000 行/批回填 NULL，并用 `notes_text_hash_missing(id) WHERE text_hash IS NULL` 部分索引让稳态缺失探针保持 O(1)。新增列/索引必须写迁移，禁止直接改 `CREATE TABLE` 语句（新库与老库必须收敛到同一结构）。v18 把 `bigrams` 改为 `WITHOUT ROWID`，主键 `(gram, layer, owner_id)` 直接服务两字中文查询，另保留 `bigrams_owner(layer, owner_id, gram)` 供删除路径；旧表原先把同一份 gram 存在 hidden rowid、复合主键索引和二级索引三处。v19 把 `notes_fts` 改为 external-content 索引（`content='notes'`、`content_rowid='id'`），不再另存 `notes_fts_content` 正文副本；索引由 6 个 trigger 在插入、修改、supersede、tombstone、恢复、物理删除时同步，重建时只写入 active 行。v20 新增项目代码索引五表；v21 为 notes/chunks 增加事件时间；v22 新增事件元组表；v23 为相对时间短语增加解析后的日历日；v24 为关系表补方向、主体/对象类型、有效期与说明，分类仍由 `lib/relation-schema.mjs` 统一提供。v25 删除 v24 的五个派生列：它们是关系名的纯函数，持久化只会形成无版本号的陈旧缓存；只保留 `relations.aliases` 作为 durable 谓词归一，分类由 `describeRelation()` 现算。v26 为 `facts.relation_canonical`、`edges.rel_canonical` 回填 canonical 谓词，补 6 个 canonical relation 行，并按 canonical 三元组建立 active 部分唯一索引；迁移只关闭活动重复，已关闭的历史有效期区间原样保留。

4.9.35 不新增 schema：`edges.rel` 在写入点归一为 canonical，`facts.relation` 保留用户原写法；图检索按别名组回查事实，恢复与失效同时兼容历史写法与 canonical。`relations` 表继续保留 durable predicate 与 cardinality，不把 31 个具体谓词压成 6 个概念，避免改变单值失效语义。

4.9.36 同样不新增 schema：恢复计划按历史写法与 canonical 双值查重并在计划内去重；commit 分类收窄缩写规则；`audit:layers` 增加 `edges.rel` 的实际 canonical 行数，区分字典覆盖率与库内归一率。

4.9.37 新增 schema 26：把 canonical 谓词从“查询时归一”推进到“持久化 + 唯一约束”。`版本` 是真正的同义谓词组，跨别名按 single 处理；`位置`、`属性`、`主机`、`凭据`、`关联` 是类别组，按 multi 处理，具体谓词自身仍可 single。迁移与写入只关闭活动重复，不删除历史有效期区间；`relations` 仍保留 31 个历史/自定义行并新增 6 个 canonical 行，共 37 行。

4.9.38 修正恢复计划层：notes/facts/edges 的查重与插入层统一到 active 口径，facts 使用 `relation_canonical` 并过滤 `valid_to`/`deleted_at`，关闭过的行可以从备份恢复为 active；`memory_import` 的 apply 返回实际写入数。`版本` 仍为 single canonical，发版只写一条 `当前发布版本` 事实，Release URL 由 note 承载（M35–M37）。

4.10.0 新增 schema 27（一次迁移备齐 4.10 与 4.11 的结构，只加不删）：`notes` 增加 `subtype`、`struct_json`（旧行 NULL，4.11 使用）；新增 `memory_refs`（含 `bound_sha` 记录绑定时的文件/符号文件 sha，`memory_refs_unique(owner_kind, owner_id, ref_type, ref_key)` 与 `memory_refs_scope(scope, ref_type, ref_key)` 两个索引）；新增 `task_states`（`task_states_scope_status(scope, status, updated_at)` 索引，4.11 使用）。迁移幂等，repair 段对 marker 已为 27 的库补建缺失列/表。

| 版本 | 变更 | 迁移动作 |
|---|---|---|
| 1 | 基线 schema | `CREATE TABLE IF NOT EXISTS` |
| 2 | 分层作用域 | `facts.scope`、`chunks.scope`；`notes_fts`、`facts_fts` 建表与回填 |
| 3 | 向量索引 | `vectors(kind, owner_id, dim, vec)` |
| 4 | 维度变更 | 清空 `vectors`，由写入/回填重建 |
| 5 | 做梦校验 | `notes.verified_at / verification / evidence` |
| 6 | 旧作用域归一 | 无哈希的 `proj:*` 旧值改为 `global`（升级前它们本就全局可见） |
| 7 | 分片唯一索引与 CJK 索引 | `chunks(hash, scope)` 部分唯一索引；`edges.scope`、`facts.recorded_at`；`bigrams(layer, owner_id, gram)` 与回填 |
| 8 | 多值关系 | `facts.cardinality`、`relations` 表 |
| 9 | 实体别名 | `entity_aliases(alias, canonical, updated_at)` |
| 10 | 用户设定 | `persona(key, value, updated_at)`；始终注入，不参与 dream/检索 |
| 11 | 故障经验库 | `notes.problem_key / solution_status / solution_verified_at / reuse_count / last_used_at`；`problem_key`、`solution_status` 索引 |
| 12 | 召回质量反馈 | `notes/facts` 增加 `recall_count / last_recall_at / useful_count / misleading_count`；旧行默认 0 |
| 13 | 会话候选 | `note_candidates(kind, text, scope, status, hash, ...)`；pending 候选不参与正式检索 |
| 14 | 本地语义向量 | `semantic_vectors(kind, owner_id, model, dim, vec)`；`semantic_vectors_model` 索引；不触碰旧 `vectors` |
| 15 | 项目 scope alias | `scope_aliases(alias PRIMARY KEY, canonical, created_at)`；`scope_aliases_canonical` 索引；打开路径时迁移旧键 |
| 16 | 热查询索引 | 为 notes/facts/chunks/edges 补 scope+状态+时间复合索引；幂等 `CREATE INDEX IF NOT EXISTS`，不改变数据 |
| 17 | 笔记文本哈希 | `notes.text_hash`、`notes_scope_text_hash(scope, text_hash)`；`notes_text_hash_missing(id) WHERE text_hash IS NULL`；启动按 1000 行/批回填 NULL，去重仍比对原文，碰撞不合并 |
| 18 | bigram 去冗余 | `bigrams` 改 `WITHOUT ROWID`，主键 `(gram, layer, owner_id)`；保留 `bigrams_owner(layer, owner_id, gram)` 供删除 |
| 19 | notes FTS 正文瘦身 | `notes_fts` 改 external-content（`content='notes'`），6 个 trigger 同步增删改/替代/墓碑/恢复；去掉 `notes_fts_content` 副本 |
| 20 | 项目代码索引 | 新增 `code_files`、`code_symbols`、`code_apis`、`code_modules`、`code_edges` 五张派生表；只存路径/行号/签名/摘要/sha256，不存源码正文；启动时幂等补建 |
| 21 | 事件时间 | `notes.when_at`、`chunks.when_at`；与写入时间 `ts` 分离；补时间窗索引 |
| 22 | 事件元组 | `events` 表；从文本派生 who/what/when，事件不替代原文 |
| 23 | 相对时间解析 | `events.resolved_at`；保留 `when_at` 锚点，解析失败不回写 |
| 24 | 关系契约 | `relations.direction / subject_kind / object_kind / validity / description`；只补元数据，不改基数与事实 |
| 25 | 删除派生列 | 删掉 v24 的五个派生列；`relations.aliases` 保留谓词归一，分类改由 `describeRelation()` 现算 |
| 26 | canonical 谓词持久化 | `facts.relation_canonical`、`edges.rel_canonical`；6 个 canonical relation 行；active canonical 三元组部分唯一索引；迁移只关闭活动重复 |

未带版本的旧库按 v1 处理，自动补齐到当前版本；旧行不受影响（迁移只加列、不删数据）。

**打开时的迁移租约（v3.12.1）**：迁移与派生索引维护由 `lease:open-maintenance` 串行化。等待中的第二个进程不再固定 5 秒放弃，而是最多等待 `OMNI_OPEN_LEASE_WAIT_MS`（默认 150,000ms，上限 300,000ms）；1M 库迁移实测 73–80 秒，默认窗口覆盖迁移并留出 120 秒租约 TTL 的接管余量。若等不到租约仍抛错，不读取未迁移库；租约到期后可由下一个进程接管。

---

## 5. 接口契约

### 5.1 模型工具

| 工具 | 入参 | 出参 | 错误 |
|---|---|---|---|
| `memory_write` | `kind`(note/fact/episode), `text`, 可选 `scope`/`importance`/`source`/`subject`/`relation`/`object`；note 额外可选 `problemKey`/`solutionStatus`/`evidence` | `{id, kind, deduped, invalidated?, problemKey?, solutionStatus?, reuseCount?}` | `subject is required for kind=fact`；`text is required`；`solutionStatus` 仅限 note |
| `memory_search` | 可选 `query`，可选 `problemKey`/`status`(all\|verified\|unverified\|failed\|expired)/`kind`(all\|note\|fact\|chunk)/`limit`(1..30)/`scope` | `{total, scope, problemKey?, hits[]}` | 空查询且无 problemKey 返回 `{total:0,hits:[]}`；status/kind 非法时报错 |
| `memory_ingest` | `text`, 可选 `role`(user/assistant/system/tool/note), `scope`/`sessionId`/`source`/`cwd`/`importance`/`extract` | `{id,deduped,scope,sessionId,chars,truncated,candidates[]}` | `scope=all` 拒写；note 候选先 pending |
| `memory_candidate` | `action`(list/accept/reject), `id`(accept/reject), 可选 `status`/`scope`/`cwd`/`limit`/`reason` | `{action,total,candidates[]}` 或 `{id,action,noteId?,reason?}` | 默认当前项目+global；跨项目需 `scope=all` |
| `memory_consolidate` | `problemKey`, 可选 `scope`/`minNotes`(2..10)/`apply`(默认 false) | `{problemKey,scope,applied,notes,n sourceIds,summary?,noteId?}` | `scope=all/project` 拒绝；少于 `minNotes` 返回不足 |
| `memory_solution_report` | `id`, `outcome`(success/failed/expired), 可选 `evidence` | `{id, solutionStatus, reuseCount, lastUsedAt, verifiedAt}` | 笔记不存在或已被替代/墓碑化时报错 |
| `memory_feedback` | `kind`(note/fact), `id`, `rating`(useful/misleading), 可选 `scope`(all) | `{id, kind, usefulCount, misleadingCount, feedbackCount, lastFeedbackAt, quality}` | 默认仅当前项目+global；跨项目需显式 `scope=all` |
| `memory_get` | `items[{kind,id}]`（最多 20），可选 `scope` | `{items[], missing[]}` | 超过 20 条报错 |
| `memory_amend` | `id`, `text`, 可选 `reason`/`scope`(all) | `{id, revision, superseded, scope}` | 仅支持 note；默认仅当前项目+global；原文与新文相同会拒绝 |
| `memory_profile` | 无 | `{text, stats, picked, budget, budgetUsed, included, omitted}`（完整字段仅 HTTP `/tool` 返回，MCP 只回文本） | 无 |
| `memory_timeline` | `entity` | `{entries[]}` | 无 |
| `memory_forget` | `kind`(note/fact/chunk), `id` | `{forgotten}` | `kind must be note, fact or chunk` |
| `memory_dream` | `apply`(默认 false), `commit`(默认 false，需 apply) | `{scanned, applied, actions[]}` | 无；`apply` 只标记，`commit` 才批量替代 |
| `memory_dream_proposals` | `limit`(默认 50) | `{proposals[]}` | 无 |
| `memory_dream_replace` | `noteId`, `confirm`(必须 true) | `{oldId, replacementId}` | 无；单条语义决策 |
| `memory_dream_rollback` | `noteId` | `{restored, replacementId?}` | 仅回滚 `dream:` 来源的替代 |
| `memory_compact` | `keepChunks`(默认 5000，下限 50), `apply`(默认 false) | `{total, excess, tombstoned, applied}` | 无；只做墓碑，不物理删除 |

命中项结构：`{kind, id, ts, text, source, score}`，fact 额外含 `subject/relation/object/validFrom/validTo/contested`；note 额外含 `problemKey/solutionStatus/reuseCount/lastUsedAt/verifiedAt/verification/evidence`，4.10.0 起绑定的代码已变时含 `staleRefs`（最多 3 条，仅非空时出现）。

### 5.2 HTTP（仅 loopback，非本机 403）

| 路由 | 方法 | 参数 | 返回 |
|---|---|---|---|
| `/omni-memory/list` | GET | `limit`(1..200, 默认 40), `offset`(≥0), `scope`(`all`\|`global`\|`project`\|项目键) | `{ok, db, fts, schema, index, page{limit,offset,scope,totalNotes,totalFacts,hasMore*}, stats{notes,facts,chunks,globalNotes,projectNotes,contested,verified}, projects[{scope,notes,facts,chunks,lastAt}], chunks[]（仅精确项目键）, notes[], facts[]}` |
| `/omni-memory/status` | GET | 无 | `{ok, version, autoRecall, lastInjection, routes, aliasRepair, aliasMigration, lastSearch, lastJudge, embedding, semantic, ...}`；`version` 来自 `package.json` |
| `/omni-memory/project/status` | GET | `root`/`cwd` `scope` | `{ok, root, scope, counts{files,modules,symbols,apis,edges}, stale, missing, indexedAt}` |
| `/omni-memory/project/search` | GET | `q` `root` `scope` `kind` `path` `module` `method` `limit` | 模块/文件/符号/API 结果，带 `path`、`line`、`sha`、`stale`、`sourceRef` |
| `/omni-memory/project/context` | GET | `ref`（必填）`root` `scope` `budget` | 有预算的模块/文件/符号/API 上下文；带 `sourceRef`、行号、`sha`、`stale` |
| `/omni-memory/project/impact` | GET | `ref`（必填）`root` `scope` `depth`（1..8，默认 4） | `{ok, targets, files, modules, importers, tests, stale}`；反向静态 import BFS |
| `/omni-memory/project/sync` | POST | body `root`（必填）`scope` `full` `ctags` `gitCommit`；header `x-omni-csrf: 1` | `{files,parsed,unchanged,removed,symbols,apis,modules,edges,durationMs}`；增量建立/重建 |
| `/omni-memory/overview` | GET | `range`(`4w`\|`6w`\|`12w`\|`26w`, 默认 `12w`), `scope`(`all`\|`global`\|`project`\|项目键) | `{ok, version, asOf, range, scope, stats, health, series, daily, projects, profile, activity, graph}`；面向网页概览的真实聚合，不返回全文；非 loopback 403 |
| `/omni-memory/graph` | GET | 无 | `{ok, nodes[{id,kind,label,weight,scope}], links[{source,target,rel}]}`（节点 ≤300，无悬空边） |
| `/omni-memory/search` | GET | `q`, `limit`(1..60), `rerank`(0/1) | `{ok, hits[]}`；配置 rerank 后按 cross-encoder 分数重排 |
| `/omni-memory/packet` | GET | `q` `scope` `cwd` `limit`(1..10, 默认 5) `budget`(400..4000, 默认 1800) `format`(`json`\|`text`) | `{ok, format, scope, query, text, chars, hits, truncated, memories[], update, generatedAt}`；`text` 顶部可能含版本提醒；`format=text` 直接输出纯文本 |
| `/omni-memory/openapi.json` | GET | — | OpenAPI 3.0 描述：15 条 path（packet/search/list/node/status/tool/ingest/candidates/candidate/consolidate/project/status/project/search/project/context/project/impact/project/sync） |
| `/omni-memory/tool` | POST | body `name` `arguments`；header `x-omni-csrf: 1` | `{ok, name, value, text}`；仅允许 write/search/solution_report/feedback/get/amend/profile/timeline |
| `/omni-memory/forget` | **POST**（GET 兼容） | `kind`, `id`, `scope`（查询参数优先；空 body 时从 JSON body 兜底） | `{ok, forgotten, scope}` |
| `/omni-memory/restore` | POST | `kind`, `id`, `scope`（查询参数优先，JSON body 兜底） | `{ok, restored, reason?, activeId?, activeObject?}`；单值事实/同文本笔记已有 active 值时拒绝恢复 |
| `/omni-memory/persona` | GET/POST | body `values`（≤64KB）或 query `values`；清空须 `action=clear` | `{ok, persona}`；空/非法 body 400，超限 413，不静默清空 |
| `/omni-memory/ingest` | POST | `text`（必填；body 上限 64KB，长中文走 body）, `role`, `scope`, `cwd`, `sessionId`, `source`, `importance`, `extract` | `{ok,id,deduped,scope,sessionId,chars,truncated,candidates[]}`；超限 413 |
| `/omni-memory/candidates` | GET | `status`(pending/accepted/rejected/all), `scope`, `cwd`, `limit` | `{ok,action:'list',total,candidates[]}` |
| `/omni-memory/candidate` | POST | `id`, `action`(accept/reject), `scope`, `cwd`, `reason` | `{ok,id,action,noteId?,reason?}` |
| `/omni-memory/consolidate` | POST | `problemKey`（必填）, `scope`, `minNotes`, `apply` | `{ok,problemKey,scope,applied,notes,noteId?,sourceIds[],summary?}` |

> 平台约束（实测 2026-11-15）：DSH 在 **`/api` 前缀**上注册了连接鉴权（`connection.admit`），非浏览器会话请求会被 `401 unauthorized` 拦下，且响应不是 JSON。插件自建路由必须避开该前缀，本插件统一使用 **`/omni-memory/*`**。

> 平台约束（实测）：DSH 的 web server 在把请求交给路由处理函数之前**可能已消费掉请求体**（`req.complete=true`、`req.readable=false`，`data`/`end` 不再触发）。因此本插件的写操作参数一律走查询参数，请求体仅作兜底。

> `scope` 语义（3.10.4 明确）：项目键是同一用户本机数据的命名空间，不是权限边界。调用方能给出精确 `proj:*` 键时，读工具允许读该层；写工具也接受显式项目键，因为新工作区必须先能创建自己。`scope=all` 只用于读，或在 `memory_amend` / HTTP 写操作中显式请求并写 `meta.audit:cross-scope`；HTTP 写还要求 loopback + CSRF。项目键不是秘密，不能当认证令牌。

### 5.3 界面

- 左栏图标：`sidebar.panellist`，`id=omni-memory`，`order=20`，`label=记忆`，图标为内联 SVG。
- 面板：`main`，`key=omni-memory`；`hosts/http/web/panel.html` 是独立 HTTP 外壳的旧列表视图，含搜索、分页、状态和遗忘。
- 概览：`hosts/http/web/index.html` 是默认 `/` 的「记忆概览」仪表盘；`dashboard.css` / `dashboard.js` 无外部依赖，读取 `/omni-memory/overview`。它展示 5 个 KPI、记忆增长双轴图、健康环、项目分布、84 天活跃日历、项目活跃带、事实关系迷你图、画像/偏好信号和最近动态。顶栏版本角标显示 `/overview.version`。
- 每日同步：`scripts/daily-sync.mjs` 不是运行中 HTTP 服务的一部分。AI 读取记忆时先由 `lib/version-check.mjs` 做带缓存的轻量检查；提醒只报告版本差，**由用户确认后才显式执行 `--apply`**。`--apply` 从 GitHub Release 下载 `omni-update-manifest-v2.json`（旧客户端回退 v1），验证 Ed25519 签名、包哈希、启动器哈希和签名提交谱系，只快进到签名提交；`node --check` 校验失败回滚；启动器安装失败返回 `launcher-install-failed`；`--restart` 才重启 `OmniMemory7788`。状态落 `~/.dsh/omni-daily-sync.json`，同一本地日历日只自动检查一次，重试必须显式 `--force`。失败分支只探测服务，不重启。
- 边界：当前 schema 没有任务起止、状态、依赖字段，所以项目活跃带只画首次/最近写入区间，明确标注「不是任务甘特」；不伪造甘特。`persona` 为空时只展示可回原文的偏好信号，不生成推断画像。
- 数据口径：活跃笔记 = 未删除且未被 `superseded_by` 替代；活跃事实 = 未删除且 `valid_to` 为空；有争议 = 两类 `contested` 之和；已失效 = 被替代笔记 + 过期事实；召回有用率在 `recall_count=0` 时返回 `null`，页面显示「暂无反馈」。

---

## 6. 检索算法

### 6.1 分词

1. 归一化小写，按空白与中英标点切分。
2. 英文功能词（what/did/the/of 等 60 余个）直接丢弃：它们几乎命中每条笔记，留在 term 集合里只会把词面路线变成噪声（4.7.0 实测裸 turn recall@10 0.3179 → 0.4081）。
3. 含 CJK 且长度 > 2 的片段，展开为全部二元组（bigram），并保留整串。
4. 最多保留 12 个 term；去重保序。

### 6.2 召回

| 层 | 方法 |
|---|---|
| notes | 各 term `LIKE '%term%'` 的 OR 连接，`ORDER BY importance DESC, ts DESC` |
| facts | 同上，列覆盖 `text/subject/object` |
| chunks | term 长度 ≥3 时先走 FTS5 `MATCH`（取 bm25），不足 limit 用 LIKE 补齐 |

### 6.3 打分

```
score = 0.6 × 文本分 + 0.2 × 权重分 + 0.2 × 时效分 + 经验状态分
时效分 = exp(-(now - ts) / 120 天)
权重分 = notes.importance | facts.confidence | chunks.importance
文本分 = max(基线, 命中 term 数 / term 总数)
基线 = notes 0.6 / facts 0.7 / chunks 1/(1+bm25)
经验状态分（仅 notes）= verified +0.2 / failed -0.2 / expired -0.35 / 复用次数最多 +0.15
```

### 6.4 去重

按「去空白后前 120 字」为键跨层去重，保留分数更高者。

### 6.5 向量路线与融合（v0.7.0）

- 嵌入：`lib/embed.mjs`，512 维哈希字符 n-gram，L2 归一化，确定性（ADR-007）。
- **后端可插拔**（ADR-008）：设置 `OMNI_EMBED_URL` 后改用远程 OpenAI 兼容 `/embeddings`：
  `OMNI_EMBED_MODEL`（默认 `text-embedding-3-small`）、`OMNI_EMBED_KEY`、`OMNI_EMBED_TIMEOUT_MS`（默认 10000）。
  远程模式下写入只入队，检索前批量刷新（≤32 条/次）；失败保留队列并回退词面。
- 存储：`vectors(kind, owner_id, dim, vec)`；维度随后端变化，检索只取当前后端维度的行（切换后端无需迁移）。
- 召回：逐行余弦，阈值 **0.2**；哈希后端额外要求**共享至少一个 token**（抑制碰撞噪声），远程后端不需要。
- 融合：RRF，`1/(60+rank)` 叠加参与本轮的排名（词面 / 本地语义 / 图；语义无结果时才有 hashed 或远程向量）；权重为词面 1、hashed/远程 1、本地语义 2、图 0.5，避免哈希碰撞压过明确的语义改写命中。命中项暴露 `lexicalScore` / `vectorScore` / `semanticScore` / `rrf`。
- 诊断开关：`OMNI_DISABLE_VECTOR=1` 同时关闭 hashed/远程向量与本地语义，只跑词面路线（基线与回归对比）；`OMNI_DISABLE_HASHED=1` 只关闭 hashed/远程向量，保留本地语义，用于测量语义单独质量。

### 6.5.1 本地语义路线（v3.9.2 / v3.9.3）

- 模型与运行时随包：`models/bge-small-zh-v1.5/` + `lib/vendor/`，约 39MB；不需要用户安装 Ollama、LM Studio 或配置 key（ADR-029）。
- 推理：`lib/semantic-embed.mjs`，BGE int8 ONNX + onnxruntime-web WASM，进程内 CPU，CLS pooling + L2 归一化；查询加 BGE 指令前缀，文档不加。
- 存储：`semantic_vectors(kind, owner_id, model, dim, vec)`，`model` 为签名 `local:bge-small-zh-v1.5:int8:512`；不覆盖旧 `vectors`，hashed 512 维与本地 512 维不会混算。
- 召回：对最近 5000 条语义向量 + 词面候选做余弦，阈值 **0.25**；命中暴露 `semanticScore`，`via:'semantic'`。
- 索引：新写入进入内存队列，待处理项带版本号；后台 worker 每批 8 条，推理期间同一 key 被改写时旧快照不会写入或吞掉新条目；检索前先冲刷一批待处理项，保证同轮写入后立即可召回；旧库后台回填（每轮扫描上限 64 条），`semantic-backfill` 租约 TTL 120 秒并按批续租；已索引库不会在启动时加载模型。
- 生命周期：遗忘 / compact / amend / dream replace / consolidate / rollback 在事务内清理 bigram / hashed/remote `vectors` / `semantic_vectors`，并清理 notes 之外的 FTS；`notes_fts` 自 v19 起是 external-content，由 trigger 同步，通用删除路径不再手写 `DELETE WHERE rowid`，否则会因缺少旧正文破坏索引。派生表只在确实存在时删除，存在表上的删除失败会让事务回滚而不是静默吞掉。启动按 `semantic_gc_version` 在单个事务内清扫一次孤儿向量；失败写入 `semantic_gc_last_error` / `semantic_gc_failed_at` 并暴露到状态。队列满记 `dropped` 不静默；失败按 1s→30s 指数退避，冷却期早退也会为未完成回填续排。
- 状态：`memory_status` / `/omni-memory/status` 的 `semantic` 暴露 `enabled/model/dim/pending/indexed/dropped/failureCount/retryAt/running/backfillDone/lastError/gcError/gcFailedAt`；`embedding` 暴露 `pending` / `dropped` / `lastDropAt`。`memory_reindex({semantic:true})` 回填缺行，`semanticForce:true` 清当前签名后按源文本重建。
- 开关：`OMNI_DISABLE_SEMANTIC=1` 单独关闭；`OMNI_DISABLE_VECTOR=1` 同时关闭；`OMNI_SEMANTIC_MODEL_DIR` 可替换同结构模型；`OMNI_SEMANTIC_BATCH` 默认 8（1–64）。
- 降级：模型缺失、损坏、WASM 加载失败或内存不足时返回空，词面/hashed/图路线继续工作；`lastError` 留痕。
- 实测：冷加载 208ms，RSS 216MB，512 维；20 次查询 191ms（约 9.5ms/query）；黄金集 recall 1.000、MRR 0.958（4.4.0 语义优先；旧双路 0.979）。

### 6.5.2 大规模库的自适应有界（v3.12.1 引入，v3.12.2 修正判定）

- 背景：固定 `OMNI_SEARCH_WINDOW=20000` 与 `OMNI_VECTOR_SAMPLE=5000` 在 1M 行 + 5 万向量 + 100 万 bigram 下，低配机器 p95 曾到 418.6ms，超出 300ms 预算（A-06）。
- 规则：先看索引表 `MAX(id)`；只有高水位超过 `OMNI_LARGE_STORE_ROWS`（默认 250,000）时，才进一步用可召回行数判定（notes 排除 `deleted_at`/`superseded_by`，facts 排除 `deleted_at`/`valid_to`，chunks 排除 `deleted_at`）。可召回行数也超过阈值才把最近窗口降到 **5,000**、向量采样降到 **1,000**；否则保持 20,000 / 5,000。行数按连接缓存 60 秒（`OMNI_ACTIVE_COUNT_TTL_MS`），避免每次检索都全表 COUNT。
- 为什么不用单一 `MAX(id)`：软删除永不复用 id，写→忘→再写会抬高 id 高水位；churn 库可能只有少量活行却触发 5,000 窗口，导致墓碑间隙以下的活行静默丢召回（3.12.2 回归：`test/churn-window.test.mjs`）。
- 配置：`OMNI_LARGE_STORE_ROWS` 低于 10,000 时保留 10,000 安全下限并打一行 warning，不再静默回退到 250,000；显式 `OMNI_SEARCH_WINDOW` / `OMNI_VECTOR_SAMPLE` 仍固定覆盖。
- 取舍：大库放弃一部分"窗口外纯语义"的覆盖，FTS/词面候选仍负责精确旧记忆；这是有界延迟优先于全库语义召回的产品决策，不是宣称全库语义检索。
- 验收：`bench/bench.mjs 1000000 50` + `BENCH_VECTORS=50000` + `BENCH_BIGRAM=条目` 的 p95 必须低于 300ms，且 `hitTotal > 0`；黄金集 small-store MRR 不得下降。

### 6.6 图路线（v0.9.0）

- 种子：当前 top-6 命中文本中出现的实体（`entities` 表，30 秒缓存、事实写入即失效）。
- 扩散：最多 2 跳，权重 `0.5^hop`，记录**被遍历的边**，已访问实体不重复展开。
- 候选：按 `(subject, relation, object)` 精确回查 facts（带 scope 过滤）。
- 融合：作为第三条排名列表进入同一 RRF。
- 开关：`OMNI_DISABLE_GRAPH=1`。
- 局限：只覆盖事实链，纯笔记语料无增益（实测 MRR 0.927 → 0.927）。

### 6.7 冲突标记

- 显式：`memory_write(kind='note', contradicts=[id...])`，只接受存在且未删除的 id。
- 启发：哈希余弦 ≥ 0.9 判为近重复/近似矛盾，双方 `contested=1`。
- 只标记、不合并、不删除；界面与检索结果均展示 `contested`。

**阈值为什么是 0.9（实测依据，2026-11-14）**：

| 文本对 | 余弦 | 结论 |
|---|---|---|
| 「部署方式最终选择裸机进程方案」vs 同句加句号 | 1.000 | 逐字重复 |
| 「部署方式用 Docker 容器方案」vs「…容器方式」 | 0.913 | 近逐字，标记成立 |
| 「以后所有项目都先用中文回答，不要反复确认」vs「以后所有项目都用中文回答，不用每次确认」 | **0.688** | 语义重复但字面差异大 |

结论：字符 n-gram 余弦只能识别**字面近似**，识别不了语义改写。降低阈值抓不到 0.688 这类真重复，只会把措辞相近但内容不同的笔记误标。所以 0.9 保持不变；语义级重复交给模型复核（ADR-015）或人工清理，不靠调阈值解决。

### 6.8 故障经验检索（v3.2.0）

- **问题指纹**：`problem_key` 经过去首尾、压缩空白、小写、限长 200 字符归一化；同一错误签名跨会话可精确命中。
- **精确优先**：`memory_search({ problemKey })` 先走 `problem_key = ?` 的 SQL 查询，结果带 `exactProblem: true`，合并时置顶；没有 `query` 也允许只按指纹检索。
- **状态语义**：`solution_status` 是现实结果（verified / unverified / failed / expired），与 `verification`（dream 对转录支持度）分开存储；v11 使用独立 `solution_verified_at`，不覆盖 dream 的 `verified_at`。
- **排序**：verified +0.2，failed -0.2，expired -0.35，复用次数按 `log1p` 最多再加 0.15；融合后的最终排序也会重新加这份状态分，避免被 RRF 覆盖。
- **过滤**：`status` 只作用于 notes，指定具体状态时 facts/chunks 不混入；`kind` 可单独限定层。
- **闭环**：`memory_solution_report` 在真实复用后更新状态和 `reuse_count/last_used_at`；success 写 `solution_verified_at`，failed/expired 清空该时间戳。

### 6.9 做梦校验（v1.0.0）

- 入口：`memory_dream({ apply })` 工具；`apply=false` 为 dry-run。
- 证据：`notes.source` 精确匹配 `chunks.source`，否则在最近 300 条转录里取 token 命中率最高者（≥0.4 才算有效证据）。
- 判定：`supported`（覆盖 ≥0.8）/ `weak`（0.4–0.8）/ `contradicted`（覆盖 ≥0.6 且笔记含证据里缺失的拉丁/数字特征词）/ `unsupported`（<0.4）/ `no_source`。
- 修订：仅 `contradicted`、`unsupported` 且存在证据时，用证据原文生成替代笔记（`source: dream:<id>`、`revision+1`），旧笔记写 `superseded_by` 并置 `contested=1`；旧行保留可审计。
- 定时：`OMNI_DREAM_INTERVAL_MS>0` 时按该间隔自动执行 apply；默认关闭。

### 6.10 自动召回与状态条（v1.3.0）

- 触发：`agent/inbox/claimed`（emit）捕获用户消息 → 异步预取 top-3（TTL 120 秒）→ 装配时同步读缓存追加到提示段。
- 开关：`OMNI_AUTO_RECALL=0` 关闭；默认开启。竞态未命中时降级为仅画像，不重试不报错。
- 状态：每次装配更新 `lastInjection{at,chars,recall,auto}`；`GET /omni-memory/status` 暴露该统计。
- 小尾巴：`conversation.composer.dock`（id `memory-tail`, order 3）每 5 秒轮询，显示 `注入 N 字 · 召回 M · 共 K 条`，60 秒内有注入则绿点。

### 6.11 作用域分层（v1.4.0）

| 层 | 取值 | 可见范围 |
|---|---|---|
| 全局 | `global` | 所有会话的画像与检索 |
| 项目 | `proj:<目录名>#<哈希>` | 仅该工作区的画像与检索（项目视图 = 项目 + 全局） |

- 项目键由 `session.header.cwd` 推导；无工作目录的会话写入 `global`。
- 画像只注入"全局 + 当前项目"；当前项目未知时只注入全局。
- 检索：项目作用域包含全局与历史无 scope 行；`scope='global'` 只看全局；`scope='all'` 不过滤。
- 面板：全部 / 全局 / 项目三个筛选，分别显示两层计数；选「项目」时先列出**项目卡片**（笔记 / 事实 / 转录条数、最近活动），点进去看该项目的笔记与**最近 20 条转录**——转录是自动捕获的，笔记是模型写入的，两者必须都能看见。

### 6.12 归属判断（v1.5.0）

写入（`memory_write` 未传 scope）：

| 顺序 | 条件 | 结果 | 回传 reason |
|---|---|---|---|
| 1 | 显式 scope | 用它 | `explicit` |
| 2 | 无当前项目 | `global` | `no-project` |
| 3 | 含跨项目措辞、无项目痕迹 | `global` | `cross-project wording` |
| 4 | 含项目痕迹 | 当前项目 | `project-specific wording` |
| 5 | 其余 | 当前项目 | `default-to-project` |

- 跨项目措辞：偏好/习惯/以后/总是/永远/一律/所有项目/跨项目/通用/铁律/禁止/不要再
- 项目痕迹：本项目/这个项目/本仓库/本工程/本插件/src//docs//package.json/.mjs/.ts/.js/构建/部署/迁移/表结构/字段

检索（`memory_search` 未传 scope）：有当前项目 → 该项目 + 全局；否则全部。

**模型复核**（`OMNI_SCOPE_JUDGE=off|auto|always`，默认 `always`）：

| 模式 | 行为 |
|---|---|
| `off` | 不调用模型 |
| `auto` | 只复核规则没把握的项（confidence < 0.8） |
| `always` | 每条都复核（显式 scope 与无项目上下文除外） |

复核用 `llm.stream` 发一条「workspace + memory → global/project」的极短请求（maxTokens 8、temperature 0、4 秒超时），答案与当前层不同则迁移并写入 `lastJudge`；任何失败都保留规则判定。模型选择：`OMNI_JUDGE_PROVIDER` / `OMNI_JUDGE_MODEL`，否则第一个 provider 里优先带 flash/mini/haiku/small/lite 的模型。

### 6.13 退出条件
- `term` 为空 → 返回空集（不查询）。
- 任一层抛错 → 该层记 0 条，其余层照常（软降级）。

### 6.14 项目代码索引（v4.6.0 → v4.9.17）

- **定位**：源码是权威，索引只是可重建缓存。索引回答“模块负责什么、函数在哪、签名是什么、接口契约是什么、改它会波及谁”；note/fact 回答“为什么、历史、坑”。两者用同一个项目 scope 合并，不互相替代。
- **表**：schema 20 新增 `code_files`、`code_symbols`、`code_apis`、`code_modules`、`code_edges` 五张派生表。只存路径、行号、签名、短摘要、`sourceRef`、`sha256`，**不存源码正文**。
- **扫描**：只读可索引扩展名（代码/规范/文档/manifest），不再先读媒体文件；跳过 `.git`、`node_modules`、构建产物、二进制、隐藏目录（保留 `.github`）和 `site-packages`、`virtualenv`、`venv` 等生成目录。模块优先由 manifest（`package.json`、`go.mod`、`Cargo.toml`、`pyproject.toml`、`pom.xml`、`build.gradle`、`pubspec.yaml`、`.csproj`）划分；monorepo 子包各自成模块，无 manifest 时按顶层源目录。`OMNI_INDEX_DEBUG=1` 或 `{debug:true}` 输出 schema/scan/modules/parsed/rows/edges/commit 阶段计时。目录/文件读取遇到 `EACCES` 等非 `ENOENT` 错误时扫描标记为不完整，`indexProject` 在清空 scope 前返回 `ok:false`、`scanComplete:false`、`scanErrors`，不删除任何已索引文件；嵌套目录 `ENOENT` 视为真实删除，根目录 `ENOENT` 仍按失败处理。
- **适配器**：JS/TS 覆盖导出、函数、类、方法、`export {}`、`export ... from`、CommonJS、`import/require/import()`，以及 Express/Koa/Fastify、`route({method,url})`、装饰器、Next.js `app/**/route.ts` 与 `pages/api/**`；本项目 `add({ kind:'exact', path:'/omni-memory/...', handler })` 形态也解析为 API，method 从 handler 的 `!== 'GET'/'POST'` 推断、默认 GET，注释行跳过；OpenAPI/Swagger JSON+YAML 解析 paths、operationId、tags、auth、request/response、errors、`components.schemas`；GraphQL SDL 把 Query/Mutation/Subscription 字段转为 API；其他语言走 generic 声明/导入/常见路由，`ctags` 模式可用 universal-ctags JSON 增强。
- **增量**：先比 `mtime_ms + bytes`，相同且已知 sha 时仍重读文件比对 sha，捕获“内容变了但 stat 未变”的漂移；未变文件不解析。仅 mtime/bytes 变化而 sha 未变时只更新 `code_files` 的时间戳（`touched`），下一次查询不再重复同步。变更文件只替换自己的符号/API/出边，不误删其他文件指向它的入边；删除文件时清理该文件全部行与相关边。文件集合新增或删除时，未改但含 import 的文件会被重解析，只重建这些文件的 imports 边，使新增 import 目标立即出现在反向依赖，删除后恢复 package 边。
- **跨检出保护**：同一 scope 可能被两个检出共享。`project_context` 自动同步前比较请求 root 与已登记索引 root；不一致时保留已绑定索引、返回 `rootMismatch` 并提示，不自动改索引根或删除文件；新鲜度按调用方请求的检出计算（`stale` 如实反映差异），索引与代码读取仍使用已绑定根；要切换索引根必须显式 `project sync --root`。
- **自动同步**：锁定 `module:`/`dir:` 时同时检查已收录文件的 stamp 与目录 inventory；纯新增文件也会触发一次增量，新增文件随后出现在目录卡、符号检索与影响面中。root 不存在时跳过同步，避免把临时不可用的检出误判为全量删除。扫描不完整时跳过同步、保留原索引，卡片顶部输出 `syncError` 并列出最多 3 个失败路径；`projectContext` 新增 `syncError` 字段，`project_index` 新增 `ok`/`scanComplete`/`scanErrors`/`reimported`。
- **stale/missing**：查询时用当前文件 stamp 对比索引记录，内容或存在性变化标 `stale`/`missing`，不假装索引仍准确。
- **查询面**：CLI（`index`、`project status/search/context/impact/sync`）、5 个 `project_*` MCP 工具、5 条 `/omni-memory/project/*` HTTP 路由、`/project` 页面。`project_search` 归一化 camelCase/snake_case/kebab-case 并按 token OR 取候选，精确/前缀名称在 SQL 候选截断前优先；`kind=symbol` 返回全部符号，具体类型过滤保留。`project_context` 输出模块记忆卡（`module:` / `dir:` / `code:` / 路径 / 符号 / route），可选 `includeCode` 按行读取源码切片；`maxBytes` 按 UTF-8 源字节计，切片 ref 的 `startLine`/`endLine`/`bytes`/`visibleLines` 只描述卡片内实际可见行，`selectedStartLine`/`selectedEndLine`/`selectedBytes` 保留请求范围，`truncated` 合并源码与展示截断；`project_impact` 走反向静态 import BFS，支持 `dir:`，并附模块 tests 边与直接 import 的测试文件。
- **关系与历史**：模块卡的关系边只用索引里的 imports / imported by / tests；“历史与原因”按 notes 文本匹配路径，匹配不到时明确为空，不编造叙事；“怎么改”只列真实测试、入口与影响面。
- **与记忆合并**：`memory_context` 在 query 命中项目引用时追加项目包，预算取 `min(900, 1800)`；显式项目 scope 的 `buildMemoryPacket` 也追加项目包，约占总预算 45%（上限 1000）。项目包每条带 `sourceRef`、行号、`sha`、`stale`。空结果分支保留 `project:null`，不静默跳过。
- **预算**：1,000 文件冷索引 <30s；4.9.17 本机工作区 577 files 全量 313ms；20 题基准 top1 100%、top5 100%、MRR 1.000、p95 27ms。专项 39 项覆盖 schema、适配器、增量、删除、sha 漂移、查询、上下文、模块卡、代码切片、UTF-8 字节、跨检出根保护、新增文件、时间戳收敛、符号精确召回、自动同步、影响面、monorepo、状态、读放大和性能。

### 6.15 HTTP 信任边界收口（v4.6.1 → v4.6.2）

- **统一守卫**：`hosts/shared/http-guard.mjs` 收拢 loopback 判定、可信 Host 列表、Host 解析、同源判定与写操作判定；`index.js`、`hosts/http/server.mjs`、`lib/read-routes.mjs` 共用同一实现，不再各写一套。
- **只读路由**：`/omni-memory/*` 的所有只读路由先校验 loopback，再拒绝缺失或不可信的 `Host`，返回 `403 {"ok":false,"error":"forbidden host"}`。4.6.2 起插件路由也不再对缺失 Host 放行，与 standalone 服务端一致 fail-closed。
- **导出方法**：`/export` 只接受 GET；POST 返回 405，避免只读导出被写成跨站触发面。
- **工具作用域**：HTTP `/tool` 在调用方未给 `arguments.scope` 时，使用服务启动时由 `bootHost` 解析出的 `agent/session/scope`，与 CLI/MCP 的项目层一致；显式 `scope` 仍然优先，不会被默认值覆盖。
- **参数边界**：`project_search` 及四个项目查询函数把 `limit` 钳到 `1..上限` 的有限整数；负数、0、非数回退默认，超大值钳到上限。REST `/search` 的 `limit` 默认 30、上限 60，越界静默钳制。
- **可观测性**：跨 scope 审计失败写 `console.error`，只记错误消息，不打印查询正文；写路径继续成功，不因审计失败回滚。
- **规则同文**：stdio 与 HTTP 的 `initialize.instructions`、`prompts/get`、`resources/read`、`memory_rules` 共享同一份 `RULES_TEXT`，不再维护会漂移的摘要副本。
- **测试钩子**：`OMNI_TEST_GIT_FETCH_URL`、`OMNI_TEST_UPDATE_PUBLIC_KEY_FILE`、`OMNI_TEST_UPDATE_KEY_ID`、`OMNI_TEST_UPDATE_PUBLIC_KEY_SHA256` 只在 `OMNI_TEST_MODE=1` **且** `NODE_TEST_CONTEXT` 为 `child` / `child-vN` 时生效；这是防误设，不是抗篡改安全边界。生产环境遇到 `OMNI_TEST_*` 只告警并忽略。
- **测试真值**：`npm test` 同时输出 spec 与 TAP，`npm run verify` 调用 `scripts/check-test-results.mjs` 校验真实 `# pass` / `# fail` / `# cancelled`，不再用源码里的 `test(` 计数冒充运行结果。

### 6.16 测试门禁收口（v4.6.3）

- **漏跑检测**：`check-docs` 仍以 TAP 为 pass/fail 真值，但 TAP 的 `# tests` 不得低于 `test/*.test.mjs` 的 `test(` 声明数。测试文件因 glob、语法或加载失败未被发现时，计数变小会直接失败，不能靠 `fail=0` 放行。
- **摘要唯一**：`check-test-results` 要求每个 `# tests / # pass / # fail / # cancelled` 标签全文件唯一，且只能有一个 `1..N` plan，`N` 必须等于 `# tests`；重复摘要、拼接 TAP 与 plan 不一致都拒绝。
- **防误设而非安全边界**：测试钩子仍要求 `OMNI_TEST_MODE=1`，`NODE_TEST_CONTEXT` 收紧为 Node 测试运行器实际写入的 `child` / `child-vN`。能写进程环境的主体仍可伪造，因此该门只防部署脚本误设，不承担抗篡改职责。
- **平台条件**：scope 属性测试使用被测语义变量 `platform` 判断大小写别名差异，macOS 上不再按 Linux 语义误跑。
- **缺文档可诊断**：`check-docs` 遇到缺失的 DESIGN/REFERENCE 等必需文件时输出明确的 `missing required doc` 并退出，不再抛出未捕获的 `ENOENT`。

### 6.17 复核收口（v4.6.4）

- **TAP 缺摘要 fail-closed**：`.test-results.tap` 存在但缺 `# tests` 时，`check-docs` 不再回退到声明数，直接以 `TAP summary is complete` 失败；`--tap <path>` 可指定快照，供回归测试使用。
- **语义漂移门**：`check-docs` 校验 DESIGN 的测试钩子段落，必须写明只接受 `child` / `child-vN`、且“不是抗篡改安全边界”；旧的“存在时生效”表述会直接失败。
- **负向回归自动化**：`test/gates-4.6.4.test.mjs` 覆盖 TAP 完整摘要、重复 `# tests`、plan 不一致、多个 plan、缺 `# tests` 与低于声明数六种路径。
- **报告勘误**：4.6.3 完成报告的时长与 1000 文件索引改回 TAP 快照原文；全绿标注快照时间，并并列记录并发复跑的 484/486。

### 6.18 报告证据链（v4.6.5）

- **数字只从证据文件来**：`scripts/tap-evidence.mjs` 把 TAP 的汇总、`# duration_ms`、ADR 诊断行、1000 文件索引行和快照时间写入 `docs/evidence/<version>.json`；完成报告必须逐字引用这些行，`check-docs` 的 `completion report quotes archived TAP evidence` 会拒绝手抄数字。
- **--tap 不再回退**：显式传入 `--tap` 但文件不存在时，`check-docs` 立即报 `TAP file missing` 并退出，不静默回退到声明数。
- **诊断不掩盖原因**：TAP 摘要不完整时只报 `TAP summary is complete`，不再附带“0 failure(s)”的误导行。
- **语义门有回归**：`lib/design-contract.mjs` 抽出 DESIGN 测试钩子契约，`test/gates-4.6.4.test.mjs` 增加旧措辞拒绝与当前措辞放行的自动化断言。

### 6.19 性能测试隔离（v4.6.6）

- **串行全量**：`npm test` 加 `--test-concurrency=1`。ADR-020 的 p95 是墙钟延迟，不能在其他测试进程争用 CPU/磁盘时测量；串行后 10k/100k 场景稳定低于 300ms，预算不变。
- **代价**：全量从约 30s 增加到约 100s，换来可复现的发布门结果；这是测试调度修正，不是产品性能降级。

### 6.20 入口层与主链路补测（v4.6.7）

覆盖率评审（`docs/COVERAGE-REVIEW-2026-11-26.md`）给出的结论是“工具高覆盖、入口低覆盖”：

- **请求体边界必须逐码断言**：`readJsonBody` 的 strict 分支按错误码 + 状态码固定——`body_unavailable`/400、`body_empty`/400、`body_invalid_json`/400、`body_invalid_object`/400、`body_too_large`/413，并断言超限会 `resume()` 排空；lenient 分支一律降级为 `{}`。为可单测，该函数从内部函数改为导出，行为不变。
- **注入预算是一条硬上限**：prompt section 的最终文本（含 persona、画像头部、项目行、召回块）不得超过 `PROFILE_BUDGET`（1200）；超限时先丢召回块再截断，并把 `chars`/`recall`/`auto`/`project`/`routes`/`scopeId` 写入 `lastInjection` 诊断。
- **争议记忆不进注入**：`contested` 与 `superseded_by` 非空的命中不注入、也不计入 `recall` 数。
- **后台合并是租约任务**：`OMNI_DREAM_INTERVAL_MS` 默认关闭；开启后每个间隔取 `dream` 租约，取不到就跳过，异常不得抛出到宿主，退出时释放。
- **写盘类 CLI 必须验副作用**：`project link` 默认只预览、`--apply` 才迁移 scope 并写别名；`global` 不可合并、自链接直接返回。`rules` 预览不改盘，`--create` 才新建，`--write` 落盘且重复写字节一致，marker 不成对时跳过而不是删正文。
- **stdio 是生产主链路**：`serveStdio` 的帧处理、`-32700`/`-32601` 错误码、链式串行、stdin 结束与 `stop()` 必须有跨进程断言；`hosts/mcp/bin.mjs` 用 spawn 冒烟验证绝对不向 stderr 泄漏 `ExperimentalWarning`。

补测范围之外仍留有缺口，记入 `docs/REMEDIATION-BACKLOG.md`（P1：`memory_write` 的 raced 并发分支需双进程才可靠复现；`lib/store.mjs` 的 force reindex / restore、`lib/read-routes.mjs` 的 dream 路由、`hosts/shared/doctor.mjs` 分支）。

### 6.21 覆盖率重测收口（v4.6.8）

覆盖率重测报告（`docs/覆盖率重测报告-4.6.7-2026-11-27.md`）纠正了上一版的测量口径，并给出两条硬门槛与三条补测建议。本版落的约定：

- **覆盖率只认并集口径**：Node 22 的文本表对同一文件只打印一条“代表记录”，多进程/多次加载会产生多份记录，`47.84%`、`52.83%` 这类数字都是单记录产物；判定覆盖率必须按 `SF:` 分组，对同一行号取 `DA` 的 max 后重算。
- **分支口径只用 `(line, branch)` 或“行内第 N 个分支”**：`(line, block, branch)` 三元组因 block 跨记录重编号，分母会虚高近 9 倍（44.52%），不能作为验收依据；本版仍以行覆盖为门槛，分支只作趋势。
- **诊断字段必须是真实状态，不是占位符**：`lastInjection.routes` 的取值收敛为 `pending` / `mounted` / `failed`，由挂载结果写入；对它的断言必须枚举三态，禁止再用 `!== null` 这类近似恒真断言。
- **CLI 写盘失败是用法错误**：`project init` 在不可写目标上以退出码 2 + 一行 `无法写入 <file>：<msg>` 结束，不打栈；`--json` 必须始终返回可解析的 JSON，空库路径也不例外。
- **验收线**：`index.js` 并集行覆盖 ≥95%，`hosts/cli.mjs` 单文件行覆盖 ≥70%；`hosts/mcp/server.mjs` 的 `serveStdio` 段必须满行覆盖（含带 id 的 dispatch 失败帧）。
- **协议错误只回固定文案**（客户端可见行为）：MCP `tools/call` 的内部异常对外固定为 `internal error`——带 id 回 `-32603`、不带 `result`、id 原样回显；**无 id 的请求不回错误帧，只记本地日志**（协议上没有可回的请求号）。堆栈与细节只进本地日志。下游若要断言报错文本，按这条固定文案写，不要按异常消息写。
- **tag 只在代码变更时移动**（自 4.6.8 起）：docs-only 提交只更新 Release 正文与 CHANGELOG，不移动 tag、不重签 manifest、不换资产 id；发版后若只剩文档修正，保留原 tag。代价是 tag 指向的提交不含最后的文档修正，且 `npm run setup` 硬校验 HEAD 等于发布提交，升级前须先 `git checkout <tag>`。

### 6.22 安装校验的文档例外（v4.6.9 起，v4.6.10 加固）

发布安装仍以签名 manifest 的 `commit` 为准；`HEAD` 与它不一致时，只有一种情况放行：

- **放行条件**：发布提交是 `HEAD` 的祖先，且 `git diff --name-only --no-renames <release>..HEAD` 的每一条路径都以 `docs/` 开头。
- **装的是谁的字节**：安装器从**发布提交**读 `package.json` 与启动器（`git show <release>:<path>`），再与 manifest 的 `packageJsonSha256`/`launcherSha256` 直比；不一致即拒绝。`HEAD` 只用来判断“放不放行”，不再决定“装哪个字节”（v4.6.10 起）。
- **拒绝条件**：任何非 `docs/` 路径（源码、测试、脚本、配置、workflow），以及把文档改名到 `docs/` 之外、或 `HEAD` 与发布提交没有祖先关系。报错带首个越界路径与原因码（`non-doc-change` / `not-a-descendant` / `empty-diff` / `missing-commit` / `git-failed`）；`merge-base` 只在退出码 1 时算“非祖先”，其它非零退出统一记 `git-failed`。
- **判定位置**：`scripts/release-delta.mjs` 的 `describeHeadDelta()`，安装脚本只调用，不做第二套规则；`--commit` 显式指定时仍须等于发布提交。
- **信任边界**：`GIT_BIN` 能替换 git 可执行文件（v3.11.8 起既有），本门禁不防这一层；但即使 git 被换掉，manifest 哈希直比仍要求发布提交里的字节一致。

---

### 6.23 覆盖率证据口径（v4.6.11）

补测只认两件事：用例能在真实入口跑通，数字能在同一棵树上重复出来。

- **双跑对照**：同一工作树、同一 Node、`--test-concurrency=1` 连跑两次 lcov。`hosts/http/server.mjs` 两次均为 320/345 且命中行集合一致，因此 4.6.8 复核记的「205→217」判定为提交间差异，不再按运行抖动处理；`hosts/cli.mjs` 仍出现 637/641 的抖动（行 667-670 时有时无），如实记录为采样不稳定点，不当作回归。
- **不追指标**：`lib/store.mjs` 本次净 -6 行（备份导入冲突分支 2925-2934 未命中，2480-2481 新命中）。单跑 `test/backup*.test.mjs` 复核仍为 0 命中，说明那 8 行在 4.6.9 由偶发状态覆盖。结论只记录事实，不为凑覆盖改产品代码。
- **入口优先**：dream 路由用独立 HTTP 适配器（真实端口、真实 CSRF 头）而不是直接调库函数；doctor 直接调用 `runDoctor` 并构造缺包、缺目录、坏库、坏端口、版本不符六类环境；定时器用替换 `setInterval/clearInterval` 的方式断言句柄。
- **范围**：4.6.11 不改 schema（仍为 20）、不动检索权重与 300ms 预算；`client.js` 的 DOM 行为级测试需要新 devDependency，继续延后（R-06）。

---

### 6.24 全局段预算分配（v4.6.12 起，4.6.13–4.6.19 收紧边界）

常驻画像只讲一件事：在 1200 字符里先放什么。

- **不饿死**：条目超过剩余额度时跳过并继续扫描，`continue` 不是 `break`。单条 1077 字的长规则可以让出位置，但不得把其后的 200 字短规则一起带走（4.6.15 起，整节预检也按全体条目的最小成本判断，不再只看第一条；4.6.16 起，循环内写指针前还要为“剩余最便宜行”预留额度，指针不得抢占后面短行的位置）。
- **留指针**：放不下的长 note 在额度内写 `- note#<id> 超长已省略（memory_search 取回）`，指针也计入预算；不截断正文，避免半句规则被当成完整规则。
- **可观测**：`memory_profile` 返回 `budgetUsed`、`included`（仍在屏幕上的 **note id 数字数组**）与 `omitted[{id,chars,pointer}]`（对象数组）；同库同排序模拟对照：旧行为 1 条/292 字符，新逻辑 6 条/1150 字符（4.6.12 安装后生产实测为 `picked=3 / budgetUsed=598`，4.6.13 现场为 `picked=6 / budgetUsed=1044`，均为历史口径，随库内容变化）。
- **字段可见范围（4.6.16 收窄）**：`memory_profile` 的完整返回（`picked/budget/budgetUsed/included/omitted`）只在 HTTP `POST /omni-memory/tool` 可验证；CLI 没有 `memory_profile` 命令，`omni context --json` 序列化的是 `memory_context`（只含 `text/hits/project/update`），MCP `tools/call` 只回渲染文本。要给 CLI 透传这五个字段属于扩 `memory_context` 公开形状，与 MCP `structuredContent` 一并排 4.7.0。
- **按拼接后的总长计（4.6.13）**：预算以 `join('\n')` 后的文本长度为准；首行不付分隔符，**之后的每行计 1 个 `\n`（n 行共 n−1 个）**；`budgetUsed === text.length`。facts 行按 `正文 + 3`（`- ` 两字符 + 分隔符）计费，放不下时跳过，且只有在第一条事实可容纳时才写 `相关事实：` 标题。
- **`omitted` 契约（4.6.14 收窄）**：任何被裁的 **note 条目**都必须出现在 `omitted`，不许静默消失；facts 与标题没有 note id，不进 `omitted`。整节连“标题 + 一条指针”都放不下时，逐条记 `{pointer:false}`，不得整节静默丢弃（4.6.14 修复 `addSection` 早退路径）。
- **`picked` 口径（4.6.13）**：`picked` = 渲染文本里 `- ` 开头的行数，**含指针行**，不等于“入选规则数”；测试按固定值断言，不复读实现表达式。
- **写入口径**：`scope=global` 且 >400 字返回非阻断 `promptBudgetHint`，建议“头条常驻 + 细则 docs/search”；不拒绝写入，也不自动拆分。
- **最小信息量（4.6.17，4.6.18 收紧）**：只有字母与十进制数字算信息（`\p{L}`/`\p{Nd}`；4.6.19 起排除 `Nl`/`No`）；空白、标点、零宽/格式字符（`Cf`）、符号与货币符（`So`/`Sc`）、组合符（`Mn`）都不算，所以 `★★★★`、`￥￥￥￥`、ZWJ 家庭 emoji 过不了门。`memory_write` 的 note/episode 与 `memory_amend` 要求 ≥2 个内容字符，否则抛 `text is too short (n content characters)`；候选审批（`memory_candidate` accept）走同一道门槛。画像侧另设 ≥4 个内容字符，因此既有库里的单字符垃圾（生产实测 note#1315 `x`）也不会占常驻额度。过滤不删除，被挡住的记录仍在库中；但单字符查询（`omni search x`）不会把它排进 top-5，所以这里不声称“仍可搜”。
- **门槛必须在取候选之前（4.6.18，4.6.19 全量补齐）**：画像与 persona 证据都先分页读，逐页做 scope 与信息量过滤，凑够合格数才停。禁止“SQL `LIMIT` 之后再过滤”：那样 60 条内容字符为 3 的 legacy 行就能填满槽位，让排在其后的真规则消失（复核探针 `E02_REPRODUCED`）。4.6.19 起五处取数全部页式：画像 notes（60，页 60）、画像 facts（40，页 40）、persona notes（40，页 40）、persona facts（80，页 40）、persona utterances（100，页 100）。分页只保留一页正文在内存里，**读页次数与合格候选数线性**；代价是 `OFFSET` 累计扫描，扫描量随行号增长而增（O(N²) 的极端上界仍待 keyset 分页收口，见 4.7.0 清单）。排序一律带 `id DESC` 兜底，避免 `importance`/`confidence`/`ts` 相同的行在翻页时重复或漏读。诊断：`OMNI_PROFILE_DEBUG=1` 时 stderr 输出 `[profile-scan] {pagesRead,rowsScanned,stopReason}`，只在显式开启时打印，不污染正常输出。
- **facts 三元组（4.6.18，4.6.19 补齐校验）**：facts 不适用文字门槛，是因为正文可由三元组派生，但派生要求两端齐全。`memory_write` 的 fact 分支要求 `subject`/`relation`/`object` 都至少有 1 个内容字符（4.6.19 起 `subject` 也校验内容字符，`'★★'` 会被拒），画像侧对空 subject、空 object 或三元组总计不足 4 个内容字符的 legacy 行不渲染（不删数据）。4.6.19 之前文档写了三条都校验、代码只校非空，属于契约失实；现已对齐。
- **“字母与数字”的口径（4.6.19）**：`contentCharCount` 只认 `\p{L}` 与 `\p{Nd}`（十进制数字）。`Nl`（罗马数字 `Ⅰ`）与 `No`（圈码 `①`、上标 `²`）算装饰，不算信息；因此 `①①①①`、`²²²²`、`ⅠⅠⅠⅠ` 都过不了门。NUL 字节不算信息，且 SQLite 读回时会在 NUL 处截断（`'ab\0cd'` 读成 `'ab'`、`length()` 为 2），所以“被 SQL 预筛藏起来的合法 4 字母”这个前提不成立。
- **预算不变**：仍为 1200 字符常量，不随版本调大；每轮注入成本优先于塞更多规则。

### 6.25 同源家族重排（4.7.0）

- **家族键**：`sourceFamily(source)` 取最后一个 `:` 或 `/` 之前的部分——`locomo:1:D3:5` → `locomo:1:D3`、`handbook/ch3/part2` → `handbook/ch3`。同一次对话、同一章节的笔记属于同一家族，这是语料侧的稳定结构，不依赖任何模型。
- **只重排，不扩池**：`expandContext` 只在**已经召回**的行之间重新分配分数——同一家族里低于家族最高分的命中，按 `strength × (0.4 + 0.6 × 该行自身词面覆盖)` 向最高分靠拢，然后重新排序。不新增行、不删行，因此不会把别处正确的单条命中挤出前 10。
- **实测依据**：查询侧并入邻句（±1 邻句 0.3215、session 家族整段并入 0.0336）都比基线差——83% 的 LoCoMo 问题只有一条证据轮，任何新增行都会挤掉正确答案；改为重排后，固定 seed 500 题子集 0.4575 → 0.5218。写入侧另做 ±2 上下文拼接（`--ctx 2`），全量 turn recall@10 0.4081 → 0.5124。
- **开关**：`memory_search` 的 `expand: true`；强度 `OMNI_SEARCH_EXPAND_BOOST`（默认 0.3）、参与种子数 `OMNI_SEARCH_EXPAND_SEEDS`（默认 48，即整个候选池）。缺省关闭，保持既有调用方行为不变。
- **代价**：一次检索多一遍家族键计算与同池重排，无额外 SQL；耗时不构成回归（500 题子集 71s）。

---

### 6.26 发布链与跨平台加固（4.9.18）

4.9.17 发布前体检的 4 条 P1 与可落地的 P2 在本版收口，行为契约如下：

- **依赖分区**：运行时 `dependencies` 为空；`ffmpeg-static`、`playwright-core` 只在 `devDependencies`，仅供未跟踪的 `宣传视频/` 工具链使用。发布包不包含宣传脚本，安装回归与 Docker 均用 `--ignore-scripts`，不得因安装触发 ffmpeg 二进制下载。
- **证据链必填**：当前版本的 `docs/evidence/<version>.json` 缺失即 FAIL；`completion` 必须逐字引用证据中的 TAP 摘要、duration 与索引基准行；普通 CI 只校验 TAP 完整性与新鲜度，不比对 evidence 哈希；`check:release` 才校验 `tapSha256`，并额外校验证据提交是 HEAD 祖先、证据提交后 `package.json/package-lock/index.js/client.js/lib/test/scripts/hosts/models/locale/cordis.patch.yml/icon.svg/.omni-project` 无源码变更、工作树无这些路径的未提交改动。普通 CI/PR 不强制预交证据，避免要求每个 PR 预先提交证据。
- **测试顺序**：CI 先 `npm test`，再 `check-test-results`，最后 `npm run check`；`check-test-results` 默认校验 TAP mtime 不早于 `lib/test/scripts/hosts` 与入口文件，`--no-fresh` 只用于历史归档核对。
- **资源生命周期**：打开 store 的租约等待失败、迁移/回填失败都必须关闭 `DatabaseSync`；`PRAGMA`/`meta` 建表等早期 `db.exec` 失败也先关句柄再重抛。关闭顺序为先释放租约、后关句柄。`daily-sync` apply 锁在同一个 `openSync('wx')` 句柄上 `writeSync` + `fsyncSync`，失败只清理自己创建的 inode。
- **时间口径**：热力图 SQLite `localtime`、`memory_timeline` 的日期渲染、`timeRange` 输出、事件 `date` 与 day/month 分组统一以宿主本地日历日为准；日期型窗口按本地日界解析，`to` 取次日本地零点减 1ms；`timeGroupKey`/`localDateKey` 不再用 UTC 截断。
- **平台一致性**：scope 判定不依赖 `C:`/`D:` 盘符字面量，改用盘符/UNC/POSIX（含单段 `/tmp`）绝对路径正则；`OMNI_HOME || DSH_HOME || ~/.dsh` 统一由 `lib/home.mjs` 解析。
- **数值与超时**：语义 batch、embed batch、后端 timeout/batch/retries、rerank timeout、检索 expand seeds/boost 都走有界解析，非法值回退默认；`doctor`、`daily-sync`、发布/安装子进程默认 30s 超时，`npm test` 保留 180s。
- **请求体单实现**：REST 与 MCP 共用 `lib/http-body.mjs`；REST 写入 64KB、MCP 单请求 4MB，超限统一 HTTP 413 并 drain，不再 `req.destroy()`；MCP 显式开启 `allowArray` 接收 JSON-RPC batch，REST 仍只接受对象。MCP 入口把超限与形态错误映射为 JSON-RPC `-32600`、坏 JSON 为 `-32700`；REST 读路由保持 `{ok:false,error}`，不伪造 JSON-RPC 错误码。strict 模式下真实流错误仍是 `body_unavailable/400`，只有预检不可读且 `allowMissing` 才退化为 `{}`。
- **失败可见**：派生索引（FTS、事件、向量回填、semantic backfill、bigram）写入失败写 stderr 并更新独立的 `derivedLastError`（截断 2000 字），不能覆盖语义 worker 的 `lastError`；`no such table` 仅既存两处按预期忽略，新接入的派生失败记录不静默过滤。
- **已知代价（不在本版重构）**：`index.js` 手工 bind 的 40+ 符号与 `configureStore` 的 20+ 状态清理仍是显式契约，新增绑定/全局状态必须同步清单；`宣传视频/` 的绝对路径是未跟踪开发脚本，不进入发布包。两项均记录在完成报告，留待后续版本集中治理。

### 6.27 4.9.18 复核收口（4.9.19）

4.9.18 的独立复核发现门禁与时间/路径仍有残留，本版按以下契约收口：

- **TAP 哈希分层**：普通 CI 只校验 TAP 完整性、计划行、计数与新鲜度，不把新生成的 TAP 与 evidence 哈希比对；`check:release` 才校验 `tapSha256`、evidence 提交祖先、证据后源码 diff 与工作树干净。`check:release` 在没有 `.git` 或取不到 HEAD 时显式失败，不再静默跳过。
- **源码 diff 白名单**：`package.json`、`package-lock.json`、`index.js`、`client.js`、`lib`、`test`、`scripts`、`hosts`、`models`、`locale`、`cordis.patch.yml`、`icon.svg`、`Dockerfile`、`.github`、`.omni-project`。证据提交后任一白名单路径的已提交或未提交改动都会失败。
- **本地日历日**：日期型 `eventAt`、`timeRange` 的起止、`memory_timeline` 渲染、事件 `date`、enumerate 分组与热力图统一用宿主本地日历日；`to` 为日期时取次日本地零点减 1ms；非法毫秒回退 `1970-01-01`，不得输出 `NaN-NaN-NaN`。
- **绝对路径**：scope 判定正则同时覆盖 Windows 盘符、UNC（反斜杠与正斜杠）、POSIX 多段与单段绝对路径；普通文本不因 `/` 误命中。
- **派生错误**：`semanticState.lastError` 只由语义 worker 写入；所有其他派生索引失败写 `derivedLastError`（截断 2000 字）、`derivedFailureCount`、`derivedLastFailureAt`，不得互相覆盖。
- **apply 锁**：锁内容带 `pid + token`；释放必须 owner 匹配，读不到锁（ENOENT）时不得清空进程 token；清理陈旧锁用隔离名 rename 后复核 mtime 与 `pid + token`，新 owner 的文件用 `link + unlink` 无覆盖还原，不得直接 unlink；每次取锁前清扫超过 30 分钟的 `.stale-*` 隔离文件。
- **证据可复核性**：当前版本 evidence 必须能对上 TAP；历史版本无法归档时在 JSON 与本目录 README 标注 `tapArchived:false`、`verification` 自述，报告不得把自述值写成可独立复核。


### 6.28 4.9.19 复核收口（4.9.20）

4.9.19 的独立复核发现 2 条 P1 与若干契约缺口，本版按以下契约收口：

- **MCP 批量**：JSON-RPC 2.0 batch 是数组，`readJsonBody` 只在 MCP 调用点开启 `allowArray`；2 条请求返回 2 条 reply，全通知返回 202，空数组与嵌套数组返回 `-32600`。REST 写入仍拒绝数组。
- **发布门必选**：`npm run release:publish` 是唯一发布动作，顺序固定为 `check:release` → `sign-release` → GitHub Release/资产上传。`check:release` 在归档 TAP 缺失、哈希不符、evidence 未提交或工作树改动时直接阻断，签名与上传不会发生。普通 CI 仍不跑 `check:release`，因为 `npm test` 必然重写 TAP。
- **日期边界**：`MIN_MS/MAX_MS` 按本地日各放宽一天，日期构造仍限定 1900–2199；UTC+8 的 1900-01-01 与 UTC-5 的 2199-12-31 都必须可解析。
- **锁隔离清理**：`.stale-*` 超过 30 分钟由下一次取锁清扫；还原隔离锁用无覆盖的 `link + unlink`；release 在 ENOENT 时保留 token，只有确认 unlink 自己的锁才清空。
- **证据自述**：无法归档 TAP 的历史 evidence 必须写 `tapArchived:false` 与 `verification`；README 只承诺当前版本在发布工作站可复核，不再声称历史版本可重放。
- **门禁视野**：源码 diff 白名单加入 `.omni-project`；release 要求 evidence 已跟踪且与 HEAD 一致；链接扫描只排除 package.json 真正不打包的 `AUDIT-2*/TOOLING/TOOLS/YASA`，仍打包的 `AUDIT-CHECKLIST.md` 必须检查；无 TAP 的干净检出用 README 声明数并打印 `counts unverified`，有 TAP 时声明数仍是下界。
- **子进程超时**：`build-launcher`、`check-launcher`、`check-retrieval-gate`、`check-syntax`、`qa` 全部设置超时，禁止无限挂起。

### 6.29 4.9.20 复核收口（4.9.21）

4.9.20 的复核发现 13 条 P2 与 4 条 P3，核心是“证据链只修到当前版本刚好成立”。本版按以下契约收口：

- **单发布入口**：`publishRelease()` 先校验 evidence `commitSha`、`--commit` 与 `commit..HEAD` 源码差集，再跑 `check:release`、签名、draft Release、资产上传、PATCH published。`sign-release` 只作为底层签名器保留，文档不再提供手工发布路径。
- **tag 指向**：`verify-release` 从 GitHub 解析 `git/ref/tags/<tag>`，annotated tag 再解引用到 commit，要求等于 manifest `commit`；创建 Release 带 `target_commitish`，404/422 短重试并转 GET/PATCH 已存在 Release。
- **资产原子替换**：新 manifest 先以临时资产名上传，成功后才删除旧资产并 PATCH 改名；上传失败时旧签名清单仍可下载。
- **evidence 不可变**：release 要求 evidence 已跟踪、与 HEAD 字节一致，且 `git log` 只有一条提交历史；后续 docs 提交不能再改写信任锚。
- **数字 epoch 边界**：数字与纯数字字符串走 `epochMs()`，按 UTC 年份限定 1900–2199；`plausible()` 的放宽只服务本地日历日期。
- **门禁视野**：链接扫描纳入 `models/`；git 解析统一 `lib/git-bin.mjs`；`check-docs` 无 TAP 时使用 README 声明数，有 TAP 时声明数是下界。

### 6.30 启动器 Node 解析加固（4.9.22）

4.9.22 处理 2026-12-07 暴露的运行态问题：Node 升级后旧版本目录被删除，侧车配置里的绝对 `node` 路径失效，计划任务启动失败。

- **启动器回退解析**：配置的 `node` 不存在时，先读其 `versions/current` 文件，再扫描同根目录下最新的 `node.exe`，最后回退到常见安装目录与 `PATH`；解析成功写日志并继续启动，不再要求人工改配置。
- **诊断入口**：启动器支持 `--probe-node <file>`，只解析并写出实际使用的 Node 路径，不启动服务；回归测试用它验证“配置指向已删除版本”时能落到 `current`。
- **可复现构建**：启动器源码、二进制、`package.json.omni.launcher.sha256` 同步更新；`check-launcher` 仍做两次编译哈希比对。
- **测试口径**：新增 1 个 Windows-only 回归，TAP 总数从 707 增至 708；README/DESIGN/check-docs 注释同步。

### 6.31 审查报告加固（4.9.23）

4.9.23 处理 2026-12-07 独立审查报告。报告以 4.9.22 发布前的工作树为基线，部分发布链结论已被 4.9.22 收口；本版只把仍成立的缺陷写入契约。

- **写入体严格解析**：`/consolidate`、`/candidate`、`/dream/*`、`/restore`、`/forget`、`/project/sync` 的 JSON body 走 `strict:true`；畸形 JSON 返回 400，不再被当作空对象继续执行。允许 query-only 的端点保留 `allowMissing`，但不会吞掉 parse/stream 错误。
- **ctags 输入边界**：只把内置解析器未覆盖的语言文件通过 `-L -` 交给 ctags，不再用 `-R .` 扫描整个检出；Windows 上 `.` 不再被解释成盘符根。ctags 不可用时报告 `degraded:true` 与 `degradedReasons:["ctags-unavailable"]`，不把“符号为空”伪装成成功。
- **备份 ACL**：Windows 导出前用 `icacls` 移除备份目录的继承 ACE，只保留当前用户、SYSTEM、Administrators；失败则导出失败，不返回一个仍可被同机其他账户读取的路径。
- **发布链**：`release-delta` 允许 `omni-update-manifest-v2.json` 作为发布后元数据差集；`publish-release` 在签名前创建/校验本地 tag。官方 `setup:dry:release` 不再因发布后 manifest 提交而拒绝 `main`。
- **进程内缓存**：session/agent 四个 Map 改为 1024 上限的 LRU；路由注册失败计入 `routes.failed/errors`，状态为 `degraded`，不再只留一条“registered”。
- **HTTP 边界**：非 loopback 的 `OMNI_HTTP_BIND` 在监听前被降回 `127.0.0.1` 并记录警告；写路由错误统一经 `publicError()` 去掉路径、SQLite 与堆栈细节。
- **供应链**：`.npmrc` 默认 `ignore-scripts=true`；`.dockerignore` 排除本地 `宣传视频/` 与临时测试输出；`.workbuddy/` 不再跟踪。
- **明确缓做**：`store.mjs` 拆分、`docs` 白名单化、默认版本外联策略、`lastSearchProfile` 会话隔离、launcher 错误契约统一、locale 文件重命名。前两项是大范围结构改造，后四项是诊断/兼容性或产品策略变更，均不影响本版 P1 收口，留待单独版本。
- **测试口径**：新增 6 个 `review-4.9.23` 用例与 1 个 REST 畸形 body 用例，TAP 总数从 708 增至 715；Linux 上 Windows ACL 用例 skip。

### 6.32 复核报告收口（4.9.24）

4.9.24 处理《全息记忆 4.9.23 复核报告：18 条审查项落地情况》新发现的问题。上一轮 4 条 P1 已逐行验证；本版只处理复核确认仍成立的 4 条新发现，并把版本探测默认值一并收口。

- **服务解释器稳定性（P1）**：`install-launcher` 在写 sidecar 前校验 `node` 绝对路径。`%LOCALAPPDATA%` 下除 `Programs\nodejs` 外的路径、`.workbuddy\binaries\node\versions` 与 `sandbox_runtime\bases` 均拒绝，安装失败并提示安装独立 Node 22.13+。原因：豆包客户端升级会换 hash 目录，计划任务下次登录将找不到解释器。
- **setup 版本门禁**：`scripts/install.mjs` 在 doctor 预检前检查 `process.versions.node` 是否满足 `engines.node >=22.13`，避免先写文件再在运行期才发现版本不足。
- **启动器回收（P2）**：安装成功后 `cleanupOldLaunchers()` 只保留当前 `omni-serve-7788-<hash>.exe` 与最新一个旧版本，其余 hash 启动器删除；`.bak-*`、`.vbs` 等 legacy 文件不在自动删除范围，避免误删用户脚本。
- **备份 ACL 递归（P3）**：`hardenBackupDirectory()` 先执行 `icacls <dir> /T /inheritance:r /grant:r <principal>:F ...` 给目录与全部历史文件显式 ACE，再执行 `icacls <dir> /grant <principal>:(OI)(CI)F ...` 恢复目录继承；只对目录去继承不会回溯修改旧文件。
- **版本探测默认关闭（P2）**：`OMNI_VERSION_CHECK_DISABLED` 未设置时按 `1` 处理；只有显式设为 `0` 才允许 `/packet` 探测。`force` 仍可显式发起一次排障探测；`memory_context` 只读缓存，不发起网络请求。
- **仓库卫生（P2）**：`.gitignore` 增加 `.test-*`、`.check-*`、`.pack-*`、`.release-*`、`.setup-*`、`.memory-context-*`、`宣传视频/`；发布过程临时产物不再进入 `git status`。
- **测试口径**：新增启动器 Node 稳定性 1 条、旧版本回收 1 条、版本探测默认关闭 1 条，TAP 总数从 715 增至 718；Linux 上 Windows ACL 用例 skip。
- **仍缓做**：`ffmpeg-static` / `playwright-core` 仍在 devDependencies（体积优化，不影响运行时）；`~/.dsh` 的 `.bak-*` / `.vbs` legacy 文件在 4.9.24 保留，4.9.26 已改为按 7 天窗口清理。

### 6.33 跨平台测试可移植性（4.9.25）

4.9.24 的 `unstableNodePathReason()` 用 `path.sep` 拼接托管 Node 标记，Windows 本机全绿，但 Linux CI 用 Windows 路径调用时标记变成 `/`、待测路径仍是 `\`，同一条用例误报。4.9.25 把路径分隔符统一归一化为 `/` 后再做 `LOCALAPPDATA` 前缀与托管目录标记匹配；Windows 行为不变，Linux 用例恢复通过。

### 6.34 4.9.25 复核收口（4.9.26）

4.9.25 复核报告确认 P0/P1 归零，剩余问题集中在启动器清理、门禁文案与 docs 归属。4.9.26 只处理可验证、低回归面的部分：

- **启动器清理改为时间窗口**：`cleanupOldLaunchers()` 保留当前目标，删除超过 `maxAgeDays`（默认 7 天）的生成产物；范围包括 `omni-serve-7788.exe` / `omni-serve-7788-<hash>.exe`、`.cs`、`.vbs`、`.ps1`、`.bak-*`、`.legacy-*`。不匹配 sidecar、当前日志与无关文件。旧实现只保留“当前 + 最新一个 hash 二进制”，会让无 hash exe 和 legacy 文件永久驻留。
- **门禁文案与接受集一致**：`assertStableNodePath()` 仍拒绝 `%LOCALAPPDATA%` 下除 `Programs\nodejs` 外的 Node；错误提示改为明确接受 `%LOCALAPPDATA%\Programs\nodejs` 或 `%LOCALAPPDATA%` 之外目录，不再承诺未实现的“版本管理器”路径。
- **审查文档归属**：`docs/REVIEW-4.9.14…4.9.20.md` 纳入版本控制；`package.json` 的 `files` 已用 `!docs/REVIEW-*.md` 排除，发布包不增大。
- **仍缓做**：`#7` 移除 `ffmpeg-static` / `playwright-core`（用户本地 `宣传视频/` 工具链仍用，`.npmrc ignore-scripts=true` 已阻断安装下载）；`#8` 拆 `lib/store.mjs`（3,900+ 行、200+ 导出，需独立多版本重构）；`#13` docs 体量压缩（196 个 md、CHANGELOG 240 KB，需单独治理）；`#15` / `#16` / `#18` 维持报告认可的理由。

### 6.35 4.9.26 复核 M4 收口（4.9.27）

4.9.26 复核报告第一次用真机执行测试，发现 `hardenBackupDirectory()` 直接读取 `USERNAME` / `USERDOMAIN`；服务、计划任务或 `CreateProcess` 子进程缺少这些变量时，Windows 导出记忆会在写文件前整体失败。4.9.27 只修这条 P2 及其测试环境依赖：

- **principal 解析顺序**：`resolveBackupPrincipal(options)` 先看调用方显式传入的 `options.principal`，再回退 `os.userInfo().username`，最后才用 `USERDOMAIN\USERNAME`；三者都取不到才抛错。`hardenBackupDirectory(dir, options)` 接受同一参数，`exportBackup()` 把 `options.principal` 透传下去。
- **icacls 路径**：服务/沙箱进程的 `PATH` 可能不含 `System32`；优先执行 `%SystemRoot%\System32\icacls.exe`，不存在时才退回 PATH 查找，避免“身份解析成功但系统工具找不到”。
- **测试不再依赖环境**：`test/review-4.9.23.test.mjs` 在 Windows 用例中删除 `USERNAME` / `USERDOMAIN`，断言 `os.userInfo()` 能给出回退值，再用该 principal 执行 ACL 加固；显式 `principal` 注入也做断言。定向 6 pass / 0 fail。
- **证据脚本 git 解析**：`scripts/tap-evidence.mjs` 改用 `lib/git-bin.mjs` 的统一 `GIT` 解析，避免发布工作站/沙箱的 `PATH` 不含 Git 时把“有 HEAD”误记为 `unresolved`；测试用 `GIT_BIN` 指向非 git 可执行文件覆盖失败分支。
- **仍缓做**：#7、#8、#13、#15、#16、#18 的裁决不变；M4 关闭后，4.9.26 复核账的未关闭项只剩这 6 条（2 条部分修 + 4 条开放），均为结构性/清洁度项。

### 6.36 4.9.27 复核 M5/M6 收口（4.9.28）

4.9.27 复核报告确认 M4 已由真机回归关闭，同时新发现两条 P3：证据耗时字段缺少测量口径，以及 principal 回退丢掉域限定符。两条都不影响当前功能，但前者会误导跨版本比较，后者会让安全加固在域环境里依赖 Windows 名称解析顺序。

- **主体解析保留域**：`resolveBackupPrincipal()` 在 `os.userInfo().username` 命中后，若 `USERDOMAIN` 存在且用户名尚未带反斜杠，返回 `USERDOMAIN\username`；显式 `principal` 原样优先，环境变量兜底也走同一拼接。这样既保留“环境变量可被清空”的回退，也不把裸账户名交给 `icacls` 自行猜域。
- **域信息只作限定符**：用户名仍以 `os.userInfo()` 为准，`USERDOMAIN` 只负责补域；已带 `\` 的主体不重复拼接。域加入主机无法在本机复现，测试用注入的 `userInfo` / `env` 覆盖“本机域、AD 域、无域、已限定”四种输入，真实 ACL 用例仍在本机执行。
- **耗时口径写进证据**：`scripts/tap-evidence.mjs` 新增 `durationLineNote`，默认 `single-process TAP run; not a sum of shards`；分段跑全量时用 `--duration-note` 写入“8 个 shard + 文档门之和，不是单进程墙钟”。`check-docs` 要求当前版本完成报告逐字引用该 note，跨版本比较耗时必须带口径。
- **历史证据不改写**：`docs/evidence/4.9.27.json` 保持原字节；其完成报告已明确 512119.53 ms 是九段之和，`docs/evidence/README.md` 记录该历史例外。4.9.28 起新证据必须带 `durationLineNote`。
- **测试口径**：新增 3 条 principal 单元用例、2 条 duration note 用例，TAP 总数从 718 增至 723；Linux 上 Windows ACL 用例继续 skip。

### 6.37 4.9.28 复核 M7 收口（4.9.29）

第六轮复核确认 M5/M6 已由真机回归关闭，但指出 `durationLineNote` 仍是执行者自报的散文：`check-docs` 只查它“被完成报告逐字引用”，不查它“与 TAP 的实际分段方式一致”。4.9.29 只处理 M7，把口径从散文变成可机器比对的值：

- **`shardCount` 结构化**：`scripts/tap-evidence.mjs` 写入 `shardCount`，默认 1，`--shard-count` 覆盖；只接受正安全整数。证据 JSON 与控制台输出同步包含该字段。
- **生成时拒绝矛盾组合**：`tap-evidence` 在落盘前校验 `shardCount` 与 `durationLineNote`：单进程必须带 `single-process`，多段必须不带；原始 TAP 出现多个 `TAP version 13` 头时，若未声明多段则直接拒绝，避免把拼接文件标成单进程。
- **门禁一致性**：`scripts/check-docs.mjs` 对当前版本证据再做一次同样的双向断言，`shardCount > 1` 时 note 不得含 `single-process`，`shardCount === 1` 时必须含。`4.9.28` 证据没有 `shardCount`，按 1 兼容读取；历史 JSON 不改写。
- **共享契约**：判定逻辑集中在 `lib/evidence-contract.mjs`，生成器与门禁共用，避免两处规则漂移。
- **测试口径**：`test/tap-evidence-4.6.22.test.mjs` 新增 3 条（非法 shardCount、分段默认 note 拒绝、单进程分段 note 拒绝），`test/gates-4.6.4.test.mjs` 新增 1 条双向契约断言；TAP 总数从 723 增至 727，Linux 上 7 条 skip 不变。

### 6.38 4.9.29 复核 M8/M9 收口（4.9.30）

第七轮复核确认 M7 已关闭，但指出 `shardCount` 与 `durationLineNote` 仍是一对自报字段：归档 TAP 已被归一化成单摘要，无法从 TAP 反推真实分段数。4.9.30 只把分片账目接入门禁，并把 M9 的性能门禁稳定性记录为已知风险：

- **分片账目可解析**：`lib/evidence-contract.mjs` 新增 `parseShardLedger()`，读取 `docs/evidence/<version>-shards.txt` 的 Node 块、每段 `tests/pass/fail/skipped/duration_ms`、`TOTAL` 与 `MERGED` 行；允许多个 Node 块共存。
- **只认一个归档块**：`shardLedgerMatchesEvidence()` 要求 `shardCount > 1` 的归档恰好有一个块的段数、`tests`、`duration_ms` 与归档 JSON 匹配；块内还校验分段索引完整、逐项求和等于 `TOTAL`、`MERGED` 的 bytes/sha256 等于证据的 `tapBytes`/`tapSha256`。
- **门禁接入**：`scripts/check-docs.mjs` 对当前版本证据新增 `TAP shard ledger accounts for every segment` 断言；`shardCount === 1` 不要求账目。4.9.29 已有账目，因此这条门禁在 4.9.30 发布前就能对历史归档实跑通过。
- **历史不改写**：4.9.29 的 TAP、JSON 与 shards 文件保持原字节；4.9.30 起多段归档必须同时提交账目，否则 `--release` 不放行。
- **M9 记录不扩权**：云主机 10k p95 首跑 458.6ms > 300ms、未改代码重跑通过，保留为环境负载风险注记。继续使用 ADR-020 的单次 p95 预算，不改三次取中位数，避免改变既有预算语义与跨版本可比性；该失败模式写进完成报告与证据 README，不再静默重跑。
- **测试口径**：`test/gates-4.6.4.test.mjs` 新增 2 条（账目解析、账目与归档四要素匹配/拒绝）；TAP 总数从 727 增至 729，Linux 上 7 条 skip 不变。

### 6.39 4.10–4.12 项目调整（4.12.0）

- **范围**：一次收口方案里的 A（schema 27 / 记忆绑代码 / trace / 双轨评测 / 文档 INDEX）、B（Skill 经验卡 / memory_task / 工具注解）、C（面板修订与待复核）；不新增路由，工具 30→31，schema 26→27。
- **schema 27 增量**：`notes.subtype`、`notes.struct_json`、`memory_refs`、`task_states` 四组；只加不删，旧库迁移幂等，旧行 NULL 无行为变化；仅在 note 写入/修订时绑 `memory_refs`，其他 owner 暂不绑。
- **安全与边界**：trace 不返回正文、不缓存；Skill 严格校验（条数、非空、序列化 ≤8000）且只接受 `kind:'note'`；`memory_task` 拒绝 `all` 跨写，读取按可见 scope；面板修订复用既有 CSRF/Origin 校验且保留 skill 结构；`memory_refs` 路径/符号只取项目根内已索引项，失败 best-effort 不影响写入；stale 降权可设 0 关闭但标记保留。
- **预算与零回归**：`## 当前任务` 与 stale 短标计入 `available` 预算并受 1800 硬截断约束；无 active 任务时 context 输出逐字节不变；`trace` 默认关闭时返回字段与 4.9.38 一致。
- **评测纪律**：50 题固定集与 judge prompt 入库；`eval-qa-judge.mjs` 未配 `OMNI_EVAL_*` 时 exit 2 且不写结果，结果只存题号/分数/理由摘要，不存上下文正文；自建基线不冒充官方成绩。
- **观察期**：`docs/观察记录.md` 人工记录 4 个指标（换会话少翻旧对话次数、记忆定位问题耗时、旧记忆误导次数、skill 复用次数），不建遥测表；2/4–3/10 只修 bug，不加功能。

## 7. 运行时可观测性

| 信号 | 位置 | 用途 |
|---|---|---|
| `meta.fts_mode` | 数据库 | 判断当前分词器（trigram/unicode61/like） |
| `memory_profile.stats` | 工具返回 | 行数、数据库路径、FTS 模式 |
| `/omni-memory/list` | HTTP | 界面健康检查（stats + db 路径） |
| 捕获异常 | 静默吞掉 | 不允许影响回合（FR-05） |

无日志文件；诊断依赖上述四个读取点。

---

## 8. 失败模式与降级

| 编号 | 场景 | 行为 | 影响 |
|---|---|---|---|
| FM-01 | FTS5 不可用 | 启动时尝试 trigram → unicode61 → LIKE | 召回变差，功能可用 |
| FM-02 | 数据库文件损坏/无法打开 | 工具与路由返回错误；不 panic | 记忆不可用，会话正常 |
| FM-03 | 捕获写入异常 | 吞掉异常 | 丢失该条转录，会话正常 |
| FM-04 | 注入函数抛错 | 返回空串 | 本轮无记忆注入，会话正常 |
| FM-05 | HTTP 非 loopback | 403 | 外部不可访问 |
| FM-06 | 写入磁盘满 | SQLite 抛错，工具返回错误 | 记忆不可写，会话正常 |

原则：**任何记忆子系统的失败都不得使 DSH 会话不可用**（NFR-07）。

---

## 9. 已知缺陷清单

| 编号 | 缺陷 | 影响 | 计划 |
|---|---|---|---|
| D-01 | ~~真语义召回缺失~~ | **3.9.2 已修**：内置 BGE-small-zh int8，默认离线零配置；黄金集 MRR 0.927 → 0.979 | 已关闭（ADR-029） |
| D-02 | ~~无图游走~~ | **v0.9.0 已实现**（2 跳按边召回）；纯笔记语料无增益 | 已关闭 |
| D-03 | ~~LIKE 全表扫描~~ | **v0.6.0 已修**：notes/facts 建 FTS5（trigram）+ 回填，词面走 `MATCH`，LIKE 仅作兜底 | 已关闭 |
| D-04 | ~~`forget` 用 GET~~ | **v0.6.0 已修**：改为 POST（JSON body），GET 保留兼容 | 已关闭 |
| D-05 | ~~`contested` 恒为 0~~ | **v0.9.0 已实现**：显式声明 + 相似度启发 | 已关闭 |
| D-06 | ~~`scope` 只过滤 notes~~ | **v0.6.0 已修**：facts/chunks 增加 scope 列并参与过滤；无 scope 的行对任意作用域可见 | 已关闭 |
| D-07 | ~~`timeline` 只查 facts~~ | **v1.2.0 已修**：时间线合并「实体相关事实 + 提到该实体的笔记」，按时间排序 | 已关闭 |
| D-08 | ~~无 schema 版本迁移~~ | **v0.6.0 已修**：`meta.schema_version` + 顺序迁移 + 旧库就地升级 | 已关闭 |
| D-09 | ~~无评测集~~ | 基线已建立：黄金集 20 语料 / 24 问 + 10k 行延迟基准 | 部分关闭（黄金集已建，仍缺 100k/1M 回归门槛） |
| D-10 | ~~面板无分页~~ | **v1.1.0 已修**：`limit`/`offset` + 总数/是否有更多；面板显示 `起–止 / 总数` | 已关闭 |
| D-11 | ~~无 i18n~~ | **v1.1.0 已修**：中英词典注册，界面跟随语言切换 | 已关闭 |
| D-12 | 捕获不含工具调用 | 过程不可回溯 | P3（按需） |

---

## 10. 测试与追溯

### 10.1 测试分层

| 层 | 方式 | 运行命令 |
|---|---|---|
| 单元 | `node:test`，直接导入模块，用桩 ctx | `npm test` |
| 集成 | 临时 `DSH_HOME`，全流程 write→search→timeline→forget | `npm test` |
| 契约 | 路由 handler 以伪 req/res 调用，断言状态码与 body | `npm test` |
| 手工 | 面板浏览/搜索/遗忘、注入在系统提示中可见 | 记录于 CHANGELOG |

### 10.2 需求追溯矩阵

| 需求 | 测试文件 | 用例 |
|---|---|---|
| FR-01 | `test/write.test.mjs` | 写笔记、重复去重 |
| FR-02 | `test/facts.test.mjs` | 冲突失效、时间线含失效项 |
| FR-03 | `test/write.test.mjs` | episode 入 chunks |
| FR-04/05 | `test/capture.test.mjs` | 事件捕获、异常不抛出 |
| FR-06/07/08 | `test/search.test.mjs` | 中文子串、英文标识符、跨层去重 |
| FR-09/10 | `test/prompt.test.mjs` | 预算截断、写入即失效、空库返回空串 |
| FR-11/12/13 | `test/tools.test.mjs` | profile/timeline/forget |
| FR-14/15/16 | 手工 + `test/api.test.mjs` | 路由数据正确 |
| FR-17/21 | `test/semantic.test.mjs`、`test/fixes.test.mjs` | 内置本地语义改写召回、远程维度重启、旧库回填、词面/混合排序 |
| FR-41 | `test/semantic.test.mjs`、`scripts/check-semantic-assets.mjs` | 本地模型随包、同轮写入可召回、模型/WASM 完整性闸门 |
| FR-23 | `test/fixes.test.mjs`、`test/compact.test.mjs` | 墓碑后同文重捕、compact 事务 |
| FR-26/27/28 | `test/scope-model-judge.test.mjs`、`test/fixes.test.mjs` | HTTP scope、`scope=all` 拒写、跨 scope 事实隔离 |
| FR-43 | `test/update-signature.test.mjs`、`test/sign-release.test.mjs`、`test/daily-sync-cli.test.mjs`、`test/daily-sync-success.test.mjs`、`test/install-launcher.test.mjs`、`test/uninstall-launcher.test.mjs`、`test/api.test.mjs` | Ed25519 v1/v2 签名/验签、发布清单生成、启动器哈希绑定、字段篡改/未知字段/错误密钥/时间窗拒绝、默认只报告不移动 HEAD、`--apply` 脏树拒绝、完整成功主链、安装/卸载、版本/预发布解析、本地日期 gate；`/status` 与 `/overview` 暴露 `version` |
| FR-44 | `test/version-check.test.mjs`、`test/daily-sync.test.mjs`、`test/api.test.mjs` | 提醒文本、contents API、raw 回退、缓存复用、缓存注入拒绝、失败清空旧远端版本、网络失败降级、并发单飞锁、`memory_context` 顶部提醒、`/packet` 文本提醒 |
| FR-45 | `test/productization.test.mjs`、`test/api.test.mjs`、`test/install-launcher.test.mjs`、`test/install-smoke.test.mjs` | doctor 只读诊断、fresh home 不落库、安装 dry-run 不写文件/不建任务、`/hub` 与 `/m` 由静态服务返回、计划任务缺失时 `--create-task` 才创建、发布验签安装入口 |
| FR-46 | `test/open-source.test.mjs`、`test/verify-release.test.mjs` | AGPL/治理文件存在、setup 默认 fail-closed 验签、demo/qa 入口、发布清单签名与篡改拒绝 |
| FR-47 | `test/project-index.test.mjs`、`test/tools.test.mjs`、`test/api.test.mjs` | 五表 schema、JS/TS/OpenAPI/GraphQL/generic/ctags、增量/删除/sha 漂移、search/context/impact、monorepo、1,000 文件性能 |
| FR-71/72/73 | `test/project-index.test.mjs`、`test/tools.test.mjs`、`test/api.test.mjs` | 模块卡与代码切片、归一化检索、精确优先、跨检出根保护、新增文件与时间戳收敛、目录读失败不写库、卡片预算可见范围、新增/删除 import 目标重算、未变目录卡单次读 |
| FR-74 | `test/review-4.10-trace.test.mjs` | 默认不返回 `compileTrace`；`trace:true` 时 `included` 与 `hits` 一致且顺序稳定、`budget.used===text.length`、预算压缩时 `droppedCount` 正确、reason 只取固定枚举 |
| FR-75 | `test/review-4.10-refs.test.mjs`、`test/review-4.10-context.test.mjs` | schema 27 建表幂等；文件/符号绑定与改文件→stale 降权、改回恢复；缺文件/缺符号 reason；global/未建索引不绑；A/B 项目隔离；`OMNI_STALE_PENALTY=0` 保留标记；context ≤1800 且标“源码已变”；amend 重绑且旧行保留 |
| FR-76 | `test/review-4.11-skill.test.mjs` | 非法 skill 结构拒绝且不入库；合法卡落 subtype/struct；`subtype:'skill'` 过滤排除关键词诱饵；`memory_get` 返回解析 struct；context 标 `【技能】` 且 trigger 截断 60 字；`memory_solution_report` 复用成功；amend 保留 subtype/struct |
| FR-77 | `test/review-4.11-task.test.mjs` | start/update/get 全链路与子任务/决策/阻塞增量合并；context 注入 `## 当前任务` ≤1800 预算、scope 隔离；无 active 任务输出与基线逐字节一致 |
| FR-78 | `test/review-4.11-annotations.test.mjs` | 全部工具带 annotations 与 riskLevel 且只读/破坏性/幂等标记符合分类；MCP `tools/list` 透传；`memory_candidate` 为 L2 非只读 |
| FR-79 | `test/review-4.12-panel.test.mjs` | 面板 CSRF 保护下 amend 端到端生成 revision 并写审计；`review=1` 返回 contested/stale 笔记且文件改回后 stale 标记消失；列表/搜索显示技能徽章 |
| FR-48 | `test/http-security.test.mjs`、`test/http-lifecycle.test.mjs`、`test/remediation-4.6.1.test.mjs`、`test/check-test-results`（脚本）、`test/project-index.test.mjs`、`test/daily-sync-cli.test.mjs` | 伪造/缺失 Host 读 `/export`/`/search`/`/status` 403、POST `/export` 405、HTTP `/tool` 写项目层且默认搜索可见、显式 global 不可见、负数/超大/非数 limit 钳制、审计失败告警、测试钩子二道门、TAP 真值门 |
| FR-49 | `test/event-index.test.mjs`、`test/event-time.test.mjs` | schema 23 建表与 `resolved_at` 回填、写入即派生事件、参与人/类型过滤、整名精确匹配、`ranked` 命中回传 `eventAt`/`anchorAt`/`resolvedAt`/`participants`、`hybrid` 事件回填 + ranked 补足 + 预算封顶 + owner 去重、裸 `timeRange`、相对时间保真与显式位移、中文日期/相对时间、候选池相关度优先、删除后回填重建 |
| FR-38 | `test/ingest.test.mjs`、`test/capture-rules.test.mjs` | ingest 候选、接受/拒绝、隔离、去重、hook 解析 |
| FR-39 | `test/consolidation.test.mjs` | dry-run、apply、supersede、来源链、scope 隔离 |
| FR-40 | `test/rerank.test.mjs`、`test/prompt.test.mjs` | rerank 开关、远程评分顺序、分层画像预算 |
| FR-29 | `test/starmap.test.mjs` | 节点/边投影、聚焦与高亮 |
| NFR-04 | `test/store.test.mjs`、`test/migration.test.mjs` | 重开数据库后数据可读；升级前备份通过 `integrity_check` |
| NFR-07 | `test/resilience.test.mjs` | FTS 缺失降级、注入抛错返回空串 |
| NFR-08 | `test/api.test.mjs`、`test/fixes.test.mjs` | GET 405、跨站 Origin 403、loopback 拒绝 |

### 10.3 可靠性口径

> 可靠性 = 通过的自动化用例数 / 自动化用例总数（`npm test` 的 TAP 汇总）。

- 目标：**≥ 95%**。
- 未实现需求不计入通过率，而是以「已知缺陷」单列，避免虚高；FR-17..21 已在 3.9.2 全部实现并纳入统计。
- 每次发布记录实际数值到 CHANGELOG。

---

## 11. 发布与回滚

| 项 | 做法 |
|---|---|
| 版本 | 语义化：新增需求 → minor；缺陷修复 → patch；不兼容改动 → major |
| 版本可见 | 面板顶栏 `vX.Y.Z`、`GET /health.version`、`GET /omni-memory/status.version`、`GET /omni-memory/overview.version` 四处一致，均来自 `package.json` |
| 读取时版本提醒 | `memory_context`、CLI `context`、`/omni-memory/packet` 读取时检查云端 `main/package.json`；远端更高时返回文本顶部插入“云端有新版，是否更新由用户决定”的提示，JSON `update` 同步给出两版版本号；提醒不命令 AI 自动执行，检查失败不阻塞读取 |
| 发布渠道 | GitHub Releases 按 `vX.Y.Z` 发布并写变更说明；同一 Release 上传 `omni-update-manifest-v2.json` 主签名资产，需要兼容旧客户端时同时上传 `omni-update-manifest.json` v1 资产；包为 `private:true`，没有 npm 通道；用户通过面板版本、Releases 和 `scripts/daily-sync.mjs` 感知更新 |
| 公开发布验证 | `npm run verify:release` 只读校验 Release 的 Ed25519 清单、签名 commit 上的 `package.json` 与启动器 SHA-256；`--launcher <path>` 可校验镜像/第三方渠道下载的 exe；不移动 HEAD、不安装、不重启。完整说明见 `docs/VERIFY-RELEASE.md` |
| 更新执行 | 读取记忆时 `lib/version-check.mjs` 先查云端版本（成功缓存 30 分钟、失败 5 分钟、总网络预算 2.5s）；提醒只报告，用户确认后显式运行 `node scripts/daily-sync.mjs --apply`；`--apply` 必须验签 Ed25519 清单、包 SHA-256、启动器 SHA-256 与签名提交谱系，只快进到签名提交；通过后安装内容寻址启动器并切换任务；`--restart` 才重启服务；本地日期 gate 写 `~/.dsh/omni-daily-sync.json`，同日重试必须 `--force` |
| 发布 | `plugin_manager remove_bundle` → `install_bundle` → 刷新页面 → 跑 `npm test` |
| 回滚 | 保留上一版目录/归档；数据库迁移前写 `memory/backups/pre-migrate-*.db`；更新校验失败自动 `git reset --hard` 回到更新前提交（reset 前二次检查 tracked 改动）；启动器保留旧内容寻址副本，回滚时把任务 action 指回旧路径 |
| 服务退出 | `OmniMemory7788` 的 `LastTaskResult=3221225786`（`0xC000013A`）表示收到 Ctrl+C / 控制台关闭；若任务显示 Running 但 `/health` 仍是旧版本，多半是旧 node 子进程成了孤儿并占着 7788。启动器只清理可执行路径等于配置 Node、命令行精确含 `hosts\cli.mjs`、`serve` 与 `--port 7788` 的监听进程，再起新 node；日常用 `schtasks /Run /TN OmniMemory7788` 重启并等 `/health` 恢复 |
| 数据备份 | 复制 `$DSH_HOME/memory/omni.db`（建议先 `PRAGMA wal_checkpoint`） |

---

## 12. 路线图

| 里程碑 | 内容 | 出口标准 |
|---|---|---|
| M0（已完成） | 存储 + 检索 + 工具 + 界面 + 捕获 + 注入 | FR-01..16 全绿 |
| **M1（已完成 v0.6.0）** | 迁移框架、POST 遗忘、notes/facts FTS、scope 全层生效 | D-03/04/06/08 关闭；63 用例 100% 通过；p95 11.7ms |
| **M2a（已完成 v0.7.0，历史里程碑，非当前基准）** | 向量路线（哈希 n-gram）+ RRF 融合 + 黄金集 | 当时 78 用例 100%；MRR 0.770→0.917；p95 12.6ms |
| **M2b（已完成 v0.8.0）** | 外部真语义嵌入（OpenAI 兼容），写入入队 + 检索前惰性刷新 | 87 用例 100%；零共享字改写查询可召回；端点宕机不影响词面 |
| **M3（已完成 v0.9.0）** | 图游走（按边召回）+ 冲突标记 | 96 用例 100%；图测试覆盖跳数/开关/作用域 |
| **M4（已完成 v1.0.0）** | 做梦校验（覆盖度 + 特征词缺失，dry-run/apply） | 101 用例 100%；「错记 Docker」样例可复现纠正 |
| **M5（已完成 v1.1.0）** | 面板分页 + 校验状态展示 + 中英 i18n + 转录增长治理 | 107 用例 100%；D-10/11 关闭 |
| **M6（已完成 v3.9.2）** | 内置 BGE-small-zh int8 + ONNX Runtime WASM；四路 RRF；零配置离线语义 | 当时 348 用例 100%；黄金集 MRR 0.979；冷加载 208ms / RSS 216MB |

---

## 13. 变更记录

见 [CHANGELOG.md](CHANGELOG.md)。

---

## 14. 配置项与默认值（决策记录）

环境变量在**进程启动时**读取；修改后需重启 DSH 才生效。本表是默认值的唯一事实来源。

| 配置项 | 默认 | 取值 | 影响 | 成本 / 风险 | 依据 |
|---|---|---|---|---|---|
| `OMNI_SCOPE_JUDGE` | **`off`** | `off` / `auto` / `always` | 写入后是否让模型复核层归属 | 默认不把写入正文发给模型；显式开启后每条写入一次 `llm` 调用 | ADR-014/015/017 |
| `OMNI_JUDGE_PROVIDER` | 第一个已注册 provider | provider 路由 | 复核使用的模型提供方 | 选错 provider 会调用不计费/不可用模型 | ADR-015 |
| `OMNI_JUDGE_MODEL` | 自动挑选（优先 `flash/mini/haiku/small/lite`） | 模型 id | 复核使用的模型 | 大模型更准但更贵 | ADR-015 |
| `OMNI_AUTO_RECALL` | 开启（未设置即开） | `0` 关闭 | 装配时是否用当前用户消息预取 top-3 | 每轮一次本地检索（10k 行 p95 ≈ 10ms） | ADR-012 |
| `OMNI_DREAM_INTERVAL_MS` | `0`（关闭） | 正整数毫秒 | 后台做梦校验的周期 | 每次最多 100 条笔记 × 300 条转录 | ADR-010 |
| `OMNI_DISABLE_VECTOR` | 未设置 | `1` 关闭 | 同时关闭 hashed/远程向量与本地语义 | 关闭后退化为纯词面：黄金集 MRR 0.958 → 0.776 | ADR-006/007/029 |
| `OMNI_DISABLE_HASHED` | 未设置 | `1` 关闭 | 只关闭 hashed/远程向量 | 保留本地语义；用于测量语义单独质量（0.958） | ADR-007/029 |
| `OMNI_DISABLE_SEMANTIC` | 未设置 | `1` 关闭 | 只关闭内置本地语义 | hashed/词面/图仍工作；黄金集回落到 0.927 | ADR-029 |
| `OMNI_SEMANTIC_MODEL_DIR` | 包内 `models/bge-small-zh-v1.5` | 目录 | 替换本地语义模型 | 需同结构 int8 ONNX + tokenizer | ADR-029 |
| `OMNI_SEMANTIC_BATCH` | `8` | 1–64 | 本地语义每批条数 | 越大越快回填，单批内存越高 | ADR-029 |
| `OMNI_DISABLE_GRAPH` | 未设置 | `1` 关闭 | 是否启用图路线 | 关闭后事实链的关联召回消失 | ADR-009 |
| `OMNI_EMBED_URL` | 未设置 | OpenAI 兼容端点 | 可选：覆盖为远程向量后端 | 需外部服务；本地语义仍独立运行 | ADR-008 |
| `OMNI_EMBED_MODEL` | `text-embedding-3-small` | 模型 id | 远程嵌入模型 | — | ADR-008 |
| `OMNI_EMBED_KEY` | 未设置 | API key | 远程鉴权 | 缺失时远程调用失败并降级 | ADR-008 |
| `OMNI_EMBED_TIMEOUT_MS` | `10000` | 毫秒 | 远程嵌入超时 | 超时即保留队列、只用词面返回 | ADR-008 |
| `DSH_HOME` | 宿主默认 | 目录 | 数据库位置 `$DSH_HOME/memory/omni.db` | 换目录等于换库 | ADR-001 |

### 14.1 为什么默认是 `off`

- **隐私优先**：默认不把笔记正文发到任何外部模型；需要更准的层归属时，用户显式打开 `auto` / `always`。
- **代价**：显式打开后，每条写入多一次极小模型调用；写入路径**不等待**它（异步复核），交互延迟不变。
- **失败模式**：模型不可用 / 超时 / 返回空 → 保留规则判定，写入早已成功；空输出不会再把项目笔记改成 `global`。
- **回退**：`auto`（只复核没把握的）或 `always`（全部复核）；`off` 完全离线。
- **两条豁免**：显式 `scope` 不复核（调用方优先）；无项目上下文不复核（没有层可选）。

### 14.2 判断与归属的兜底顺序

1. 写入：显式 scope → 规则（跨项目措辞 / 项目痕迹 / 保守落项目）→ 可选的模型复核。
2. 装配：`scope.id` 精确匹配 → 前缀匹配最近捕获的会话；未知 scope 只走全局，不继承上一项目。
3. 检索：显式 scope → 当前项目（含全局）→ 全局；`scope=all` 只读，写入会直接报错。
4. 工具调用：只使用 tool context 的 `agent/session/scope.id` 解析项目；没有 context → `global`，不再回退到最近一次装配或上一项目。

### 14.3 调参建议

- 想省钱又怕误判：`auto`，只让模型复核规则没把握的（约三分之一写入）。
- 完全离线/隐私敏感：`off` + `OMNI_DISABLE_VECTOR=1`，只保留词面与规则。
- 复核太慢导致层归属"跳动"可见：把 `OMNI_SCOPE_JUDGE` 改 `auto`，或把 `OMNI_JUDGE_MODEL` 固定成更快的模型。

