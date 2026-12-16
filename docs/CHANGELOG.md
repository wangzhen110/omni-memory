# 变更记录

格式遵循 Keep a Changelog；版本遵循语义化。可靠性 = `npm test` 通过率。

## [4.12.0] — 2026-12-16

本版一次收口《全息记忆 - 项目调整方案 - 2026-12-16.md》的 4.10.0 / 4.11.0 / 4.12.0 三批改进；不新增 HTTP 路由，MCP 工具 30→31，schema 26→27。

### 新增
- **记忆-代码引用绑定（A1/A2）**：schema 27 新增 `memory_refs` 与 `notes.subtype/struct_json`、`task_states`。note 写入/修订时绑定当前项目索引中真实存在的相对路径与符号（各 ≤10、总 ≤20，记 `bound_sha`）；读取实时校验，源码变更/缺失返回 `staleRefs`（最多 3 条）并默认乘 0.85 降权（`OMNI_STALE_PENALTY` 可调，0 只关降权），`memory_search`/`memory_get`/列表/`memory_context` 标 `源码已变`；`scripts/memory-refs.mjs --backfill` 默认 dry-run。
- **编译追踪（A3）**：`memory_context` 新增 `trace` 参数，默认 false；`trace:true` 额外返回 `compileTrace`（预算总量/已用、最终可见命中及理由枚举、丢弃数、耗时），不含正文、不缓存。
- **50 题 judge 双轨评测（A4）**：`docs/eval/questions-50.jsonl`（40 产品门 + 10 自用）、`docs/eval/judge-prompt-v1.txt`、`scripts/eval-qa-judge.mjs`（OpenAI 兼容）；未配置 `OMNI_EVAL_API_URL/API_KEY/MODEL` 时 exit 2 且不写文件，结果只存题号/分数/理由摘要。
- **Skill 经验卡（B1）**：零新工具；`memory_write` 支持 `subtype:'skill'` + 严格校验的 `struct`（trigger ≤200 字、steps 1–10、boundaries/whenNot/tests 条数上限、序列化 ≤8000 字符），非法拒绝不入库；`memory_search` 支持 `subtype` 过滤并带 `trigger`，`memory_get` 返回解析后的 `struct`，`memory_context` 技能行前缀 `【技能】`，复用走 `memory_solution_report`；amend 保留结构；格式见 `docs/SKILL-FORMAT.md`。
- **任务包 memory_task（B2）**：新增第 29 个内核工具 `memory_task`（`start|update|get`），支持 `goal/subtasks/decisions/blockers/nextAction/status`，`update` 局部更新且子任务按 id 增量合并、决策/阻塞追加去重；`memory_context` 自动注入最近 active 任务 `## 当前任务`（≤240 字、计入 1800 预算），无任务时输出与 4.9.38 逐字节一致；HTTP 白名单、OpenAPI 描述、CLI `omni task` 同步登记。
- **工具注解与风险分级（B3）**：全部 31 个工具带 `annotations{readOnlyHint,destructiveHint,idempotentHint,openWorldHint:false}` 与 `riskLevel` L0/L1/L2，MCP `tools/list` 透传；`memory_candidate` 因含写操作归 L2 非只读。
- **面板修订与待复核（C1）**：面板新增修订弹窗（经 CSRF 保护的 `/omni-memory/tool` 调 `memory_amend`）、`技能` 与 `源码已变（N 处）` 徽章；`/omni-memory/list?review=1` 只返回 contested 或 stale 绑定的 note（候选上限 1000）。

### 文档
- 新增 `docs/INDEX.md`、`docs/SKILL-FORMAT.md`、`docs/观察记录.md`；`scripts/check-docs.mjs` 增加 INDEX 与规划标题检查。
- `docs/PUBLIC-QA.md` 改双轨口径（自建 50 题 judge 与既有检索指标分开，未配置不造分）；`docs/COMPARISON.md`、`README.md`、`hosts/mcp/README.md` 工具/计数口径同步为 31 工具、schema 27、793 测试；DESIGN 新增 FR-74～FR-79 与测试映射。
- `docs/OPEN-GAPS.md` 记录 A/B/C 收口与待观察项。

### 验证
- 新增 `review-4.10-refs`、`review-4.10-context`、`review-4.10-trace`、`eval-judge`、`review-4.11-skill`、`review-4.11-task`、`review-4.11-annotations`、`review-4.12-panel` 共 8 个定向测试文件，声明用例总数 793；全量 TAP 与双 Node 结果见 `docs/evidence/4.12.0*` 与完成报告。

## [4.9.38] — 2026-12-12

### 修复
- **恢复计划层 active 过滤（M35）**：`planImportNotes`、`planImportFacts`、`planImportEdges` 的查重与插入侧统一；note 补 `deleted_at IS NULL`，fact 改用 `relation_canonical` 并带 `valid_to IS NULL AND deleted_at IS NULL`，edge 补 `valid_to IS NULL`。关闭过的事实、边和 tombstone note 现在能从备份恢复为 active，同一备份重复恢复不复制历史行。
- **导入实际写入计数（M36）**：`insertSnapshotFacts` 等插入函数返回实际插入数，`mergeSnapshot` 在 apply 后用实际计数覆盖计划数；别名同 canonical 对象不再回报 `{facts: 1}` 而实际写入 0。

### 文档
- **版本事实写回约定（M37）**：`版本` 保持 single canonical；发版只写一条 `当前发布版本` fact，Release URL/id/资产/证据写 note，不把 `最新Release` 塞进版本组。约定固化到 `docs/RELEASE-CHECKLIST.md` 与 `docs/RELATION-SCHEMA.md`。

### 验证
- 新增 `test/review-4.9.38.test.mjs` 5 例；修复前 5/5 失败，修复后 5/5 通过。全量与三平台结果见 `docs/evidence/4.9.38*` 与完成报告。

## [4.9.37] — 2026-12-11

### 修复
- **活动 canonical 三元组唯一（M30）**：schema 26 为 `facts.relation_canonical`、`edges.rel_canonical` 回填并建立 active 部分唯一索引；写入、导入、恢复、实体合并与删除路径统一按 canonical 三元组去重。只关闭活动重复，保留已关闭的历史有效期区间。
- **canonical 关系登记（M31）**：`relations` 保留 31 个历史/自定义行，新增 `版本`、`位置`、`主机`、`凭据`、`属性`、`关联` 6 个 canonical 行；`apply-relation-schema` 不再覆盖用户自定义关系的 cardinality。
- **跨别名单值（M32）**：`版本` 组按 canonical single 失效旧值，`当前发布版本` 与 `当前版本` 不再同时 open；`位置`/`属性`/`关联` 等类别组按 multi 保留不同对象，具体谓词自身仍可 single。
- **commit 短缩写（M33）**：7–11 位纯字母十六进制归入 commit，排除 `defaced`、`effaced`、`acceded`、`cabbaged` 等真实英文词；更长缩写仍要求含数字或大小写混合。
- **M34 记录**：fact 84 的 `valid_to` 与 fact 85 的 `valid_from` 相等，确认是同一 raw relation 的单值关闭，不是采集误差。

### 验证
- 新增 schema 26、跨别名 single、类别组 multi、实体合并冲突与用户 cardinality 保留回归；全量 TAP 与双 Node 结果见 `docs/evidence/4.9.37-tap.txt` 与完成报告。
- schema 从 25 升到 26；隔离生产库演练 active facts/edges 32→24，历史行保留。

## [4.9.36] — 2026-12-09

### 修复
- **恢复查重口径（M26）**：`planImportEdges` 同时匹配历史写法与 canonical，并在计划内按 canonical 三元组去重；旧快照恢复不会再因为库内已有 canonical 行而重复建边。
- **commit 误伤（M27）**：40 位全号保持宽匹配；7–39 位缩写必须含数字、大小写混合，或为 `deadbeef` 占位符；`defaced`、`effaced`、`acceded` 不再被判为 commit/noise。
- **库内归一指标（M29）**：`audit:layers` 分开报告字典覆盖率与 `edges.rel` 的实际 canonical 行数、历史别名行数、未登记行数；`--strict` 对未登记边谓词非零退出。
- **检索版本比较读放大（验证期）**：`finalizeHits` 原来每命中一次就重读 `package.json`；改为每个结果集读一次当前版本。云主机网络盘上 p95 从约 700ms 回到约 20ms，避免检索延迟被文件系统放大。

### 验证
- 定向回归 26/26；Node 24 与 Node 22 全量各 758/758；云主机 Node 22.23.4 结果见完成报告。
- schema 保持 25，无迁移。

## [4.9.35] — 2026-12-09

### 修复
- **关系谓词写入归一（M24）**：新增 `最终main`、`最新Release` 两条历史写法（共 39 条）；`edges.rel` 在写入点归一为 canonical，`facts.relation` 保留用户原写法；图检索按别名组回查事实，恢复与失效路径同时兼容历史写法与 canonical。`audit:layers --strict` 在仍有未映射谓词时非零退出，把归一从一次性回填变成写入期不变量。
- **提交号噪声分类（M25）**：`entity-quality` 新增 7–40 位十六进制 commit 规则，`kind=commit`、`noise=true`；Release id 的纯数字规则优先级不变。`b7c2a138...` 这类提交号不再进入图谱种子。
- **备份恢复噪声守卫（M20 残留）**：`/restore` 在实体、别名、边计划与插入点过滤噪声，避免一次恢复把历史噪声实体和噪声边原样带回。

### 验证
- schema 保持 25，无迁移；生产库关系回填 31/31，`audit:layers --strict` 0 未映射。
- 全量 TAP 与双 Node 结果见 `docs/evidence/4.9.35-tap.txt` 与完成报告。

## [4.9.34] — 2026-12-09

### 修复
- **受控删除与脏工作树门禁（M18）**：`check-docs --release` 新增三条断言：不得有受控删除、`docs` 不得有未提交变更、不得有任何 tracked 变更；`sourcePaths` 提升为模块常量。4.9.33 遗留的 106 个历史文档删除已作为 #13 收口提交，工作树恢复干净。
- **关系别名落库（M19）**：`apply-relation-schema.mjs` 改为所有关系行写入 canonical，包括 canonical 自身；生产库 29/29 `relations.aliases` 非空，「关联」组仍为零命中并显式报告。保留 `relations` 表：它承载 durable predicate、cardinality 与审计输入，整体退休的收益低于迁移风险。
- **`link_entity` 噪声守卫（M20）**：`linkEntity()` 在写 `entities` 与 `entity_aliases` 前调用 `isNoiseEntity(canonical)`，拒绝版本号、路径、URL、指令句等非稳定实体；新增回归断言被拒后不产生实体或别名行。
- **关系审计三口径（M21）**：`summarizeRelationSchema()` 同时输出 `canonicalTotal`（定义数）、`canonicalHitTotal`（命中数）、`zeroHitCanonicals`（零命中名单）；`layer-audit` 渲染与缺口文本同步。当前定义 6、命中 5、零命中「关联」。
- **flag 证据源码断言（M22）**：`commitShaSource === 'flag'` 时，`check-docs` 额外断言 source commit 到 evidence commit 的源码路径 diff 为空，避免命令行声明的提交号失去可验证性。
- **生产快照时间戳（M23 记录）**：4.9.34 证据 JSON 的生产库快照增加 `capturedAt`，并记录 facts/edges/entities/relations 的实测值；不改运行逻辑。

### 验证
- 定向回归：关系 schema、实体质量、实体写入过滤、层审计 15/15 通过。
- 全量 TAP 与双 Node 结果见 `docs/evidence/4.9.34-tap.txt` 与完成报告。
- 生产库：schema 25，relations 29，aliases 29/29 非空，cardinality 29×single，facts 77（open 31），edges 77（open 30）。

## [4.9.33] — 2026-12-08

### 修复
- **网关错误脱敏（M13）**：`scripts/http-gateway.mjs` 统一走 `sendError()`，响应体只保留固定错误串；上游地址、`ECONNREFUSED`、认证依赖细节只写 `console.error`。新增 502 回归，断言响应体不含上游地址与连接错误。
- **流式响应保护（M14）**：上游 `pipe` 已发送响应头后中断时，`sendError()` 改为 `res.destroy()`，不再把 JSON 追加到半截响应体。
- **争议降权移到最终排序（M12）**：`contested` 的 0.7 系数从融合前的词法分量移到 `finalizeHits()`，纯词法、RRF 融合与 rerank 路径统一在最终分上生效。
- **实体写入端过滤（M17）**：事实写入 `insertFact()` 在写 `entities` 前调用 `isNoiseEntity()`，版本号、路径、URL 和指令句不再新增为图节点；读路径过滤保留为历史行兜底。
- **schema 25 删除派生列（M10/M16）**：`relations` 的 `direction/subject_kind/object_kind/validity/description` 是关系名的纯函数，schema 25 整列删除；`MIGRATIONS[24]` 保留为历史步骤，v25 负责删除，修复块不再重复建列。`describeRelation()` 仍是唯一分类源。
- **谓词别名与审计指标（M11）**：新增 `lib/relation-aliases.json`，定义 6 个 canonical 谓词、37 条历史写法；生产库 29 个活跃写法命中 5 个 canonical，「关联」组 8 条为零命中。`relations.aliases` 只存 durable canonical，`apply-relation-schema.mjs` 默认 dry-run。版本标签支持 `4.9.x Release` 与裸版本号模式，后续发版无需改别名文件。
- **证据目录忽略（M15）**：`.gitignore` 增加 `docs/evidence/**/dist/`、`docs/evidence/**/_temp/`、`*.pkg`，58 MB macOS 安装包与机器本地临时 JSON 不再进入工作树。
- **安装器哈希顺序**：Windows 构建脚本在 Authenticode 签名后重算 `.sha256` 与 `signature.json`，避免签名追加字节后交付哈希与文件不符。

### 验证
- 新增网关 502 脱敏与实体写入端过滤两条回归；定向 21 条通过。
- 全量 TAP 752/752；`relation-schema-migration` 验证 schema 25 不再保留派生列。
- 关系审计：生产库 29 个谓词命中 5 个 canonical，0 个未映射；「版本」仍为最大簇（8 个写法），「关联」组 8 条零命中。

## [4.9.32] — 2026-12-08

### 新增
- **多租户 OAuth/OIDC 网关**：`lib/http-auth.mjs` 支持 JWT+JWKS（RS/ES/PS）、OAuth introspection、tenant/audience/scope 校验；每个 tenant 绑定独立 loopback upstream，客户端传入的 `Authorization`/`x-omni-tenant` 一律剥离，审计只记 tenant、subject hash、method、path、status、duration。
- **人工 review 后写回 facts/edges**：`lib/fact-writeback.mjs` 与 `scripts/apply-fact-review.mjs`，review 三元组必须与 note 当前抽取一致；支持 dry-run、去重、单值冲突默认阻断；写后回查 facts/edges，失败标 `write-unverified`。
- **独立安装器**：Windows NSIS 自包含安装器（测试证书 Authenticode），Linux `.deb`（GPG detached 签名），macOS `.pkg`（ad-hoc 签名）；安装脚本与包内 Node runtime 一并交付。
- **安全与供应链审计**：CodeQL、Semgrep、Trivy、`npm audit` 与 OpenSSF Scorecard 工作流；main 分支保护启用。
- **官方评测脚本**：LongMemEval 官方检索指标脚本、LoCoMo 官方 `evaluation.py` wrapper 与 1982 题全量报告。

### 验证
- 多租户网关 3 条、写回 5 条定向测试通过；全量 TAP 749/749。
- LongMemEval 500 题 K=50：官方 `recall_all@5=0.8574`、`ndcg_any@5=0.9979`；LoCoMo 1982 题官方 F1 `0.0808`（extractive，非 LLM QA）。
- Windows 4.9.32 安装器 40,113,448 bytes，SHA-256 `63f3…c68c`；Linux `.deb` 50,296,694 bytes，SHA-256 `0dc5…37fe`，GPG Good signature；macOS arm64 `.pkg` 58,387,925 bytes，`codesign` ad-hoc。
- 工程内缺口按 `docs/OPEN-GAPS.md` 收口；外部依赖项（真实用户/社区、律师审阅、公共受信任 Authenticode、Apple Developer ID）单列，不冒充已完成。

## [4.9.31] — 2026-12-08

### 新增
- **分层只读体检**：`lib/layer-audit.mjs` 与 `scripts/audit-layers.mjs`，`npm run audit:layers` 只读打开 `omni.db`，输出 L1/L2/L3 状态、表计数、实体质量、别名覆盖、关系 schema、影子候选与剩余缺口；不迁移、不写入。
- **实体质量读时过滤**：`lib/entity-quality.mjs` 把实体分为 object/version/release/url/path/measurement/instruction/boolean/long-text/empty；版本号、URL、路径、长句不再进入图谱种子，历史实体行保留。图谱路由与概览同时按别名归一化。
- **别名试点与读时归一化**：`docs/entity-aliases.json` 收录 9 条已人工核对别名，覆盖 5 个真实对象；`memory_link_entity` 支持对象事实与入边迁移；检索图谱用别名 surface form 命中 canonical 节点。
- **关系契约**：`lib/relation-schema.mjs` 定义 version/location/host/credential/attribute/relation 六类关系；schema 24 为 `relations` 补 `direction/subject_kind/object_kind/validity/description`；生产库 29/29 关系名已分类。
- **影子事实报告**：`lib/shadow-facts.mjs` 只读生成候选三元组，不写 facts/edges；保留为人工评审输入。
- **远程 HTTP 网关**：`scripts/http-gateway.mjs`，Bearer token、TLS 或外层 TLS、剥离 Authorization、重写 Host/Origin/CSRF；核心服务仍只监听回环。`docs/HTTP-REMOTE.md` 说明单租户边界。
- **Docker HTTP 入口**：`docker-compose.http.yml`、`.env.http.example`；`omni` 只在容器内回环监听，`gateway` 对外 7789；CI 校验 compose 配置。
- **跨平台服务安装**：`scripts/install-posix.sh`，Linux 写 systemd --user unit，macOS 写 launchd plist；`docs/INSTALL-POSIX.md` 给出安装/卸载。
- **并发压测**：`bench/concurrency.mjs` 与 worker，双进程真实写入 + 检索，记录丢行、busy、errors、write/search p95。
- **FTS5 检测与自编译**：`scripts/check-fts5.mjs`、`scripts/build-node-fts5.sh`、`docs/FTS5.md`；CI 增加能力探针。
- **密钥扫描与依赖审计入 CI**：`scripts/check-secrets.mjs`、`npm audit --omit=dev --audit-level=high`；证据落 `docs/evidence/4.9.31-*.json`。

### 修复
- **检索降权**：contested notes/facts 保持可检索与 `contested` 标注，但分数乘 0.7，排在无争议同侪之后。
- **图谱噪声**：`/omni-memory/graph` 与概览不再把版本号、URL、路径、长句显示为实体星；别名提及可连接到 canonical 实体。
- **别名迁移健壮性**：`linkEntity()` 在 CLI 环境下不再因缺少 `invalidateProfile` 崩溃；迁移后 `facts` 主体归一为 `全息记忆=51`、`萌宠成长记=13`。
- **关系分类补齐**：`CLI作用域`、`搜索输出`、`最近清档`、`检索闸门阈值`、`答题准确率` 归入 attribute，29/29 覆盖。

### 验证
- 新增 `test/layer-audit.test.mjs`、`test/entity-quality.test.mjs`、`test/http-gateway.test.mjs`、`test/relation-schema-migration.test.mjs`，并补图谱别名/噪声与 contested 降权回归；TAP 从 729 增至 741。
- 1M 行 + 5 万本地语义向量 + 5 万 hashed 向量 + 100 万 bigram：seed 565.9s、semantic 470.1s、p95 294.1ms、hitTotal 160，`pass=true`（`docs/evidence/4.9.31-1m-semantic.txt`）。
- 双进程 5s 压测：542 写入、542 落库、0 丢行、0 busy、0 errors，write p95 13.5ms、search p95 94.1ms。
- 密钥扫描 0 findings；`npm audit --omit=dev` 0 漏洞（prod 22 / dev 2）；本机 Node 22.23.4 / SQLite 3.53.4 的 FTS5=true。
- 项目内缺口 13/13 已关闭；外部验收 7 项已移交，清单与完成标准见 `docs/C-CLOSURE-PLAYBOOK.md`。

## [4.9.30] — 2026-12-08

### 修复
- **分片账目进入门禁**：`lib/evidence-contract.mjs` 新增 `parseShardLedger()` 与 `shardLedgerMatchesEvidence()`；`scripts/check-docs.mjs` 新增 `TAP shard ledger accounts for every segment` 断言。`shardCount > 1` 时，必须能从 `docs/evidence/<version>-shards.txt` 找到恰好一个 Node 块，其分段数、`tests`、`duration_ms`、`MERGED` bytes/sha256 与归档 JSON 一致。
- **账目自身可复算**：逐段索引必须覆盖 `1..shardCount`，逐段 `tests/pass/fail/skipped/duration_ms` 之和必须等于 `TOTAL`；4.9.29 已有账目在 4.9.30 发布前即可被新门禁实跑验证，历史文件不改写。
- **M9 记录**：云主机 10k p95 首跑 458.6ms > 300ms、未改代码重跑通过，保留为环境负载风险注记；继续使用 ADR-020 的单次 p95 预算，不改三次取中位数，避免改变预算语义与跨版本可比性。

### 验证
- `test/gates-4.6.4.test.mjs` 新增 2 条：账目解析、账目与归档四要素匹配/拒绝；TAP 总数从 727 增至 729。双 Node 与云主机全量见 `docs/COMPLETION-4.9.30-2026-12-08.md`。

## [4.9.29] — 2026-12-08

### 修复
- **证据口径从散文变成可校验值**：`scripts/tap-evidence.mjs` 新增 `shardCount`（默认 1，`--shard-count` 覆盖）；生成时拒绝“分段跑却用单进程默认 note”和“单进程却写分段 note”；原始 TAP 出现多个 `TAP version 13` 头时拒绝按单进程归档。
- **门禁一致性断言**：`scripts/check-docs.mjs` 校验 `shardCount > 1` 时 `durationLineNote` 不得含 `single-process`，`shardCount === 1` 时必须含；4.9.28 证据没有 `shardCount`，按 1 兼容读取，历史文件不改写。
- **共享契约**：新增 `lib/evidence-contract.mjs`，`tap-evidence` 与 `check-docs` 共用同一套 shard/note 判定，避免两处漂移。

### 验证
- `test/tap-evidence-4.6.22.test.mjs` 新增 3 条：非法 `shardCount`、分段默认 note 拒绝、单进程分段 note 拒绝；`test/gates-4.6.4.test.mjs` 新增 1 条契约双向断言。双 Node 与云主机全量见 `docs/COMPLETION-4.9.29-2026-12-08.md`。

## [4.9.28] — 2026-12-08

### 修复
- **备份 ACL 主体保留域限定符**：`resolveBackupPrincipal()` 在 `os.userInfo().username` 命中后，若 `USERDOMAIN` 存在且用户名未带反斜杠，返回 `USERDOMAIN\username`；显式 `principal` 仍原样优先。修复 4.9.27 复核 M6 指出的“裸账户名交给 `icacls` 自行解析”风险。
- **证据耗时带测量口径**：`scripts/tap-evidence.mjs` 新增 `durationLineNote`，默认标明单进程 TAP；分段跑全量时必须用 `--duration-note` 写明“8 个 shard + 文档门之和，不是单进程墙钟”。`check-docs` 要求当前版本完成报告逐字引用该 note。
- **历史证据不改写**：`docs/evidence/4.9.27.json` 保持原字节；其完成报告与 `docs/evidence/README.md` 明确记录 512119.53 ms 为九段之和。4.9.28 起的证据文件必须带 `durationLineNote`。

### 验证
- `test/review-4.9.23.test.mjs` 新增域限定、无域、已限定、环境兜底四类断言；`test/tap-evidence-4.6.22.test.mjs` 新增默认与分段 note 断言。双 Node 全量与云主机全量见 `docs/COMPLETION-4.9.28-2026-12-08.md`。

## [4.9.27] — 2026-12-07

### 修复
- **Windows 备份 ACL 不再依赖 `USERNAME`**：`hardenBackupDirectory()` 的 principal 解析改为“显式 `principal` → `os.userInfo().username` → `USERDOMAIN\USERNAME`”，只有三者都取不到才失败；`exportBackup()` 支持透传 `principal`。修复服务/计划任务/子进程缺少登录环境变量时“导出记忆直接报 ACL 错误”的 P2（复核 M4）。
- **icacls 系统路径解析**：服务或沙箱进程的 `PATH` 可能不含 `System32`，优先使用 `%SystemRoot%\System32\icacls.exe`，找不到才退回 PATH。
- **ACL 测试去环境依赖**：Windows 用例删除 `USERNAME` / `USERDOMAIN` 后验证 `os.userInfo()` 回退，并用解析出的 principal 执行加固；显式 `principal` 注入同时纳入断言。
- **证据脚本 git 解析**：`scripts/tap-evidence.mjs` 改用统一的 `lib/git-bin.mjs` `GIT`，避免 `PATH` 不含 Git 时把当前 HEAD 误记为 `unresolved`；回归用 `GIT_BIN` 指向非 git 可执行文件覆盖失败分支。

### 验证
- 真机复现旧报错；`test/review-4.9.23.test.mjs` 6/6 通过。双 Node 全量与云主机全量见 `docs/COMPLETION-4.9.27-2026-12-07.md`。

## [4.9.26] — 2026-12-07

### 修复
- **启动器清理覆盖完整生命周期**：`cleanupOldLaunchers()` 从“保留当前 + 最新 1 个 hash 二进制”改为“保留当前目标 + 清理超过 7 天的生成产物”；覆盖 hash/无 hash exe、`.cs`、`.vbs`、`.ps1`、`.bak-*`、`.legacy-*`，sidecar、当前日志和无关文件不动。
- **Node 门禁文案与判定对齐**：安装失败提示不再承诺“版本管理器路径”，明确只接受 `%LOCALAPPDATA%\Programs\nodejs` 或 `%LOCALAPPDATA%` 之外目录；判定逻辑不变。

### 验证
- 双 Node 全量与云主机全量见 `docs/COMPLETION-4.9.26-2026-12-07.md`。

## [4.9.25] — 2026-12-07

### 修复
- **跨平台测试可移植性**：`install-launcher` 的托管 Node 判断不再依赖 `path.sep`，统一把 Windows/POSIX 分隔符归一化为 `/` 后再匹配 `sandbox_runtime/bases` 与 `.workbuddy/binaries/node/versions`；修复 4.9.24 新增用例在 Linux 上误报的问题。Windows 行为不变。

### 验证
- 双 Node 全量与云主机全量见 `docs/COMPLETION-4.9.25-2026-12-07.md`。

## [4.9.24] — 2026-12-07

### 修复
- **P1 服务解释器稳定性**：`install-launcher` 拒绝把 7788 计划的 `node` 写成 `%LOCALAPPDATA%` 下第三方应用运行时或 `.workbuddy` 托管 Node；命中时安装直接失败并提示安装独立 Node 22.13+。setup 在预检前增加 `engines.node >=22.13` 门禁。
- **P2 启动器回收**：安装成功后只保留当前二进制和最新一个旧 hash 启动器，其余 `omni-serve-7788-<hash>.exe` 自动删除；不再随每次发布无限堆积。
- **P3 备份 ACL 递归**：`hardenBackupDirectory()` 先对目录及全部历史备份文件显式授予当前用户/SYSTEM/Administrators，再向目录补继承 ACE，解决旧文件仍带继承读者的问题。
- **P2 版本探测默认关闭**：`OMNI_VERSION_CHECK_DISABLED` 默认按 `1` 处理，只有显式设为 `0` 才允许 `/packet` 探测 `api.github.com`；`force` 仍可用于显式排障。
- **P2 仓库卫生**：`.gitignore` 增加 `.test-*`、`.check-*`、`.pack-*`、`.release-*`、`.setup-*`、`.memory-context-*`、`宣传视频/`，并清理本次发布在根目录留下的临时产物。

### 验证
- 新增启动器 Node 稳定性、旧版本回收、版本探测默认关闭回归；TAP 总数 718。
- 双 Node 全量、云主机、打包与发布结果见 `docs/COMPLETION-4.9.24-2026-12-07.md`。

## [4.9.23] — 2026-12-07

### 修复
- **P1 写入体严格解析**：`/consolidate`、`/candidate`、`/dream/*`、`/restore`、`/forget`、`/project/sync` 的 JSON body 改为 `strict:true`；畸形 JSON 返回 400，不再静默当成空对象执行。
- **P1 ctags 输入边界**：只把内置解析器未覆盖的语言文件用 `-L -` 交给 ctags，移除 `-R .` 全树扫描；ctags 不可用时报告 `degraded:true`/`degradedReasons:["ctags-unavailable"]`。
- **P1 备份 ACL**：Windows 导出前用 `icacls` 去掉备份目录的继承读者，只保留当前用户、SYSTEM、Administrators；失败即导出失败。生产备份目录已现场加固。
- **P1 发布链**：`release-delta` 允许发布后提交的 `omni-update-manifest-v2.json`；`publish-release` 在签名前创建/校验本地 tag，`main` 不再因发布后元数据提交而无法走官方安装。
- **P2 进程内缓存与路由诊断**：四个 session/agent Map 加 1024 上限；路由注册失败计入 `routes.failed/errors` 并标记 `degraded`。
- **P2 HTTP 边界**：写路由错误统一 `publicError()`；非 loopback `OMNI_HTTP_BIND` 强制回落 `127.0.0.1` 并告警；judge 超时定时器在 `finally` 清理。
- **P2 供应链**：`.npmrc` 默认 `ignore-scripts=true`；`.dockerignore` 排除 `宣传视频/` 与临时测试输出；`.workbuddy/` 停止跟踪。
- **P3 兼容性**：明确缓做 store 拆分、docs 白名单、默认版本外联、`lastSearchProfile` 会话隔离、launcher 错误契约统一与 locale 重命名，理由见 DESIGN 6.31。

### 验证
- 新增 `test/review-4.9.23.test.mjs` 与 REST 畸形 body 用例；TAP 总数 715。
- 双 Node 全量、云主机、打包与发布结果见 `docs/COMPLETION-4.9.23-2026-12-07.md`。

## [4.9.22] — 2026-12-07

### 修复
- **启动器 Node 路径回退**：侧车配置的 `node` 不存在时，启动器先读同根目录 `versions/current`，再找最新同版本目录，最后回退到常见安装目录与 `PATH`；Node 升级后不再因旧绝对路径被删除而启动失败。
- **诊断模式**：新增 `--probe-node <file>`，只解析并写出实际 Node 路径，不启动服务，供回归测试和现场排障使用。
- **启动器重建**：C# 源码与可复现二进制同步更新，`package.json.omni.launcher.sha256` 指向新哈希。
- **回归与口径**：新增 Windows-only `launcher-node-fallback` 测试；TAP 总数 708，README/DESIGN/check-docs 注释同步。

### 验证
- `npm run check:launcher`、定向回归、双 Node 全量与发布结果见 `docs/COMPLETION-4.9.22-2026-12-07.md`。

## [4.9.21] — 2026-12-04

### 修复
- **E2-a/P2 发布入口旁路**：`publish-release` 改为可导入的 `publishRelease()`，闸门固定为 `check-docs --release`；`--commit` 必须等于 `docs/evidence/<version>.json` 的 `commitSha`，且该提交到 HEAD 之间源码不得变化；`UPDATE-SIGNING.md` 只保留 `release:publish` 入口，不再教手工签名/上传。
- **E2-b/P2 发布与资产竞态**：Release 先以 draft 创建，签名清单上传成功后才 PATCH 为 published；`release-verify.yml` 注入 `GITHUB_TOKEN`、等待资产出现后再验签。
- **E2-c/P2 tag 传播与 tag 指向**：创建 Release 带 `target_commitish`，404/422 做短重试并转 GET/PATCH；`verify-release` 新增 tag ref 解析（含 annotated tag），要求 tag 指向的提交等于清单 `commit`。
- **E2-d/P2 检查对象与签名对象分离**：发布脚本把 evidence `commitSha`、`--commit` 与当前 HEAD 绑定，`check:release` 同时拒绝 evidence 提交后的源码变化；`check-docs` 的 git 调用统一走 `lib/git-bin.mjs`。
- **QA-04/P2 门禁失败零上传回归**：新增非 `--skip-upload` 单元测试，gate 失败时 fetch 调用数为 0、无 manifest；另覆盖 draft→upload→publish 顺序、404 重试与旧资产保留。
- **C-01/P2 数字 epoch 边界**：`parseEventAt` 对数字与纯数字字符串增加 UTC 年份检查，`1899-12-31`、`2200-01-01` 的 epoch 均拒绝，字符串路径行为不变。
- **C-02/P2 fetch 超时**：`publish-release` 的 GitHub API 与资产上传全部使用 `AbortSignal.timeout`，超时错误明确报出。
- **QA-01/QA-02/P2 证据**：4.9.19 evidence 补 `tapArchived:false`/`verification` 并写入 README 例外段；归档云主机完整 TAP `docs/evidence/4.9.20-vm.tap`（159924B，`1d7f67a8…`）。
- **QA-03/P2 pack 数字**：在 `b6ab709` 干净 worktree 复跑 `npm pack --dry-run --json`，归档 `docs/evidence/4.9.20-pack.json`；实测 408 files / 22900570 bytes，旧汇总的 368/22811409 与脏工作树 413/22913052 均不再引用。
- **P-04/P2 evidence 不可变**：`check:release` 要求 evidence 文件恰好只有一条提交历史，阻止后续 docs 提交改写信任锚。
- **P-05/P2 models 链接盲区**：链接扫描纳入 `models/`，修复 `models/bge-small-zh-v1.5/MODEL-CARD.md` 的 3 处本地断链。
- **P3 C-03/C-04/QA-05/QA-06**：资产替换先上传临时名、成功后再删旧名并改名；`qa`/`build-launcher` 保留 `result.error.message`；新增 REST 写路由拒绝 JSON 数组的端到端回归；`check-docs` 注释与 696/700 口径同步为 703 声明/707 TAP。

### 验证
- 双 Node 全量与发布结果见 `docs/COMPLETION-4.9.21-2026-12-04.md`。

## [4.9.20] — 2026-12-04

### 修复
- **N-04 P1 MCP 批量被拒绝**：`readJsonBody` 新增 `allowArray`，仅 `/mcp` 开启；2 条 JSON-RPC 请求返回 2 条 reply，空批与嵌套数组返回 `-32600`，REST 仍拒绝数组。
- **E2 P1 发布门无调用方**：新增 `scripts/publish-release.mjs` 与 `npm run release:publish`，固定 `check:release → sign-release → GitHub Release/资产上传`；gate 失败不签名、不上传。新增 `release-verify` workflow，在 Release 发布后用 `verify:release` 复核 manifest。
- **N-01 P1 本地日边界**：`MIN_MS/MAX_MS` 各放宽一天，日期构造仍限定 1900–2199；UTC+8 的 `1900-01-01`、UTC-5 的 `2199-12-31` 均可解析，`2200-01-01` 仍拒绝。
- **N-02/N-03 P2 锁隔离残留与释放竞态**：新增 `cleanupStaleApplyLocks` 清扫 30 分钟以上的 `.stale-*`；隔离锁还原改为无覆盖 `link + unlink`；release 在 ENOENT 时保留 token，确认删除自己的锁后才清空。
- **P-01 P2 时区集成缺口**：新增 `memory_timeline` 与 `memory_search` 的东八区 01:00 集成断言。
- **P-02 P2 证据自述**：`docs/evidence/4.9.18.json` 补 `tapArchived:false` 与 `verification`；README 改为当前版本仅发布工作站可复核。
- **P-03/P-04/P-05 P2 门禁视野**：`.omni-project` 进入源码 diff 白名单；release 要求 evidence 已跟踪且与 HEAD 一致；链接扫描只排除真正不打包的 `AUDIT-2*/TOOLING/TOOLS/YASA`，`AUDIT-CHECKLIST.md` 恢复检查。
- **P-06/P-07 P2 超时与文档口径**：`build-launcher`、`check-launcher`、`check-retrieval-gate`、`check-syntax`、`qa` 增加超时；DESIGN 6.26/6.28 修正 REST 错误码口径，完成报告三处措辞更正。
- **C/G P2 门禁静默**：release 下 TAP 缺失即 FAIL；干净检出无 TAP 时用 README 声明数并打印 `counts unverified`，有 TAP 时声明数仍是下界。
- **P3-04**：`noteDerivedFailure` 注释改为 `derivedLastError`。

### 验证
- 新增 `test/review-4.9.20.test.mjs`、MCP batch 回归、锁隔离清扫回归；双 Node 全量与发布结果见 `docs/COMPLETION-4.9.20-2026-12-04.md`。

## [4.9.19] — 2026-12-04

### 修复
- **R-01 P1 CI 必红**：TAP 哈希只在 `check:release` 校验；普通 CI 重跑 `npm test` 后不再拿新 TAP 与冻结 evidence 比对，`test → check-test-results → check` 恢复可绿。
- **R-02 P1 早期失败漏关**：`openStore` 的 busy_timeout / WAL / synchronous / journal_size_limit / meta 建表全部纳入 try，任一 `db.exec` 抛错都先关 `DatabaseSync` 再重抛。
- **R-03 P1 时间口径残留**：`memory_timeline` 渲染、`timeRange` 输出、事件 `date` 全部改用宿主本地日历日；日期型 `eventAt` / `timeRange` 以本地日界解析，`to` 取次日本地零点减 1ms；`localDateKey(NaN)` 回退 1970-01-01，不再产生 `NaN-NaN-NaN`。
- **R-17 P1 UNC 正则回归**：绝对路径正则修正为 `[^\\\s/]`，覆盖 `\\server\share`、`//server/share`、`/tmp`、`D:/x`，补 UNC 与单段 POSIX 回归。
- **R-04/R-10 P2 派生错误无界与字段共用**：新增独立的 `derivedLastError` / `derivedFailureCount` / `derivedLastFailureAt`，单条截断 2000 字；bigram 写入/回填、hashed 向量回填的 catch 接入 `noteDerivedFailure`，不再静默。
- **R-05 P2 4.9.17 证据不可自证**：`docs/evidence/4.9.17.json` 标记 `tapArchived:false`，新增 `docs/evidence/README.md` 说明该 TAP 已被 4.9.18 覆盖、只能自述；4.9.18 完成报告加更正说明。
- **R-06/R-11/R-12 P2 发布门禁缺口**：`check:release` 的源码 diff 白名单补 `index.js`/`client.js`/`models`/`locale`/`package-lock.json`/`cordis.patch.yml`/`icon.svg`，并检查工作树未提交改动；无 `.git` 取不到 HEAD 时显式 FAIL。
- **R-07 P2 全包链接检查**：`check-docs` 扫描发布包内全部 Markdown（排除内部审计/评审文档与 vendored model card），修 DESIGN / PUBLIC-QA / QUICKSTART 的 4 条相对断链，当前全仓 0 broken。
- **R-13 P2 apply 锁删除竞态**：锁内容增加 owner token；release 必须 pid+token 匹配；清理陈旧锁改为先 rename 到隔离名、重新校验 mtime/owner，发现是新 owner 则改名还原，避免删新锁。
- **R-14 P2 检索 env 漏网**：`OMNI_SEARCH_EXPAND_SEEDS` 走 `boundedInt`，`OMNI_SEARCH_EXPAND_BOOST` 新增 `boundedNumber`，非法值不再产生 NaN 空切片。
- **R-16 P2 请求体粒度**：`serveMcp` 直接复用 `readJsonBody`（strict、4MB），统一 JSON-RPC 错误映射；REST 保持 64KB 与既有 strict/lenient 语义，DESIGN 明确列出两条路径的 limit。
- **R-08 P2 文档口径**：安装 smoke 与 Dockerfile 补 `--ignore-scripts`；删除 `reference-to-memory` 过时 HOME 注释；4.9.18 报告 OM-50 改为“评审建议重构、本版裁决缓做、验收顺延”。

### 验证
- 新增 `test/review-4.9.19.test.mjs`，覆盖本地日窗口、跨月/跨年、NaN 日键、UNC/POSIX、派生错误有界、fractional env；`gates-4.6.4` 增加“普通 check 不绑定 fresh TAP 哈希”。
- 全量、基准、离线安装、云主机与 7788 结果见 `docs/COMPLETION-4.9.19-2026-12-04.md`。

## [4.9.18] — 2026-12-03

### 修复
- **OM-35 P1 生产依赖混入宣传工具链**：`ffmpeg-static` / `playwright-core` 从 `dependencies` 移入 `devDependencies`，运行时依赖归零；`package-lock` 根清单同步；CI 改为 `npm ci --ignore-scripts`，安装不再触发 ffmpeg 82MB 下载。
- **OM-36 P1 证据链缺失**：补 `docs/evidence/4.9.17.json` 与 4.9.18 证据；`check-docs` 改为当前版本 evidence 缺失即 FAIL，并逐字校验完成报告引用的 TAP 摘要、duration、索引基准行，校验 `tapSha256`；`check:release` 追加证据提交祖先与证据后无源码变更检查。
- **OM-37 P1 打开租约失败泄漏句柄**：`openStore` 租约等待失败先关闭 `DatabaseSync` 再抛；迁移/回填失败走 `finally`，先释放租约、后切库并抛出。
- **OM-38 P1 天口径不一致**：`timeGroupKey` 与 `memory_timeline` 的 day/month 分组改用宿主本地日历键，和热力图 SQLite `localtime` 对齐。
- **OM-39/40 P2 CI 与 TAP 门禁**：CI 顺序改为 `npm test` → `check-test-results` → `npm run check`；TAP 新鲜度默认校验，`--no-fresh` 仅用于历史归档。
- **OM-41/42/43 P2 产物与链接**：合并 README/UPDATES 的 3.9 死链到 `COMPLETION-2026-11-21.md`；`check-docs` 新增本地 Markdown 链接检查；`files` 重新包含 `docs/AUDIT-CHECKLIST.md`，排除 `REVIEW-*` 内部评审文档。
- **OM-44 P2 派生索引静默失败**：FTS、事件、向量回填、semantic backfill 的 best-effort `catch` 写入 stderr 并记录 `semanticState.lastError`，`no such table` 仍按预期忽略。
- **OM-45 P2 apply 锁竞态**：同一 `openSync('wx')` 句柄上 `writeSync` + `fsyncSync`，单步落盘；失败只清理自己创建的 inode。
- **OM-46/47 P2 数值边界**：新增 `boundedInt`，语义/嵌入 batch、后端 timeout/batch/retries、rerank timeout 非法值回退；非有限 rerank 分值在写入与归一化处拒绝。
- **OM-48 P2 外部命令挂起**：`doctor`、`daily-sync` 的 `run()` 默认 30s 超时，`gitBlob` 同样加超时，`npm test` 保留 180s。
- **OM-49 P2 HOME 解析分散**：新增 `lib/home.mjs`，`OMNI_HOME || DSH_HOME || ~/.dsh` 统一到 `resolveHome()`，11 处调用点收敛。
- **OM-51 P2 请求体双实现**：新增 `lib/http-body.mjs`，REST 与 MCP 共用；`/mcp` 超限返回 413 + JSON-RPC `-32600`，不再 `req.destroy()`；strict 流错误保持 `body_unavailable/400`。
- **OM-52 P2 盘符硬编码**：scope 判定改用盘符/UNC/POSIX 绝对路径正则，Windows 与 POSIX 文本同判。
- **OM-54/55/56/57 待验证项**：备份临时名保持 pid+uuid 且仅清理自建 inode；静态缓存按文件路径单条覆盖；前端定时器已在每次 `setTimeout` 前 `clearTimeout`；`daily-sync-cli` 测试同时隔离 `OMNI_HOME`/`DSH_HOME`。

### 验证
- 定向回归 50 项全通过；Node 22 / Node 24 全量与门禁结果见 4.9.18 完成报告。

### 保留
- OM-50 的 bind/configureStore 显式契约、OM-53 的未跟踪宣传脚本绝对路径不在本版重构，代价与后续治理已记录在 DESIGN 6.26 与完成报告。

## [4.9.17] — 2026-12-03

### 修复
- **OM-31 P1 目录读取失败清空索引**：`walkFiles` 返回 `{files, missing, errors, complete}`；目录/文件 `EACCES` 等非 `ENOENT` 错误记入 `scanErrors` 并标记扫描不完整。`indexProject` 在清空 scope 前返回 `{ok:false, error:'project scan incomplete; index left unchanged', scanComplete:false, scanErrors}`，不删除任何已索引文件；`project_context` 自动同步遇到不完整扫描时跳过同步、保留原索引，卡顶列出失败路径。
- **OM-32 P2 卡片预算截断后的 code ref 失真**：`appendCode` 预留 closing fence；预算放不下围栏时输出“预算不足，未展示源码”，不留未闭合 Markdown。`readCodeSlice` 区分请求范围与可见范围，`codeSliceRef` 的 `startLine`/`endLine`/`bytes`/`visibleLines` 只描述卡片内实际可见行，新增 `selectedStartLine`/`selectedEndLine`/`selectedBytes`；`truncated` 合并源码与展示截断；显式 `endLine` 超过 `maxLines`、或 `maxLines` 截断长文件时均标记截断。
- **OM-33 P2 新增 import 目标不刷新反向依赖**：文件集合新增/删除时，对未修改但含 import 的文件重解析依赖，只重建这些文件的 imports 边；新增 `helper.js` 后 `projectImpact` 立即看到 `consumer.js`，删除后恢复 package 边；报告新增 `reimported`。
- **OM-34 P2 目录卡重复读文件**：`projectContext` 先解析目标，自动同步只检查目标子树；inventory 对已索引路径只做 metadata，未知新文件才读正文；新增 `cache`/`stampCached` 复用一次调用内的 stamp。未变 `dir:src` 读卡时每个目标文件只读一次，目标目录外已索引文件不读。
- **文档口径**：`COMPLETION-4.9.16` 的“schema 仍为 20”改为“代码索引 schema 仍为 20”，与库 schema 23 区分。

### 验证
- **专项**：`test/project-index.test.mjs` **39/39** 通过；OM-19 联合复跑 **43/43**。
- **基准**：`npm run bench:code` 20/20，top1 100%、top5 100%、MRR 1.000、p95 27ms；索引 577 files / 1,755 symbols / 34 APIs / 1,057 edges / 313ms。
- **全量**：Node 22.22.2 **684/684**，511,703.1455ms；Node 24.22.3 结果与证据见 `docs/COMPLETION-4.9.17-2026-12-03.md`。

## [4.9.16] — 2026-12-03

### 修复
- **OM-26 P1 跨检出目录卡替换索引根**：`project_context` 自动同步前比较请求 `root` 与 scope 已登记索引根；不一致时保留原索引、不自动同步，返回 `rootMismatch` 并在卡片提示；新鲜度按请求检出计算，索引与代码读取仍用已绑定根；显式 `project sync --root` 才能切换索引根。同一 scope 的另一个检出读取目录卡后，原检出的文件、符号与默认根保持不变。
- **OM-27 P2 代码切片字节上限与公开字段**：`maxBytes` 改为按 UTF-8 源字节计（选中行内容 + 行间换行，显示行号前缀不计），超限时按码点安全截断并返回确定 `endLine`、`bytes`、`truncated`；代码 ref 补齐 `actualSha`、`totalLines`、`truncated`、`bytes`，CLI/HTTP/工具返回值一致。
- **OM-28 P2 新增文件漏同步与 mtime 重复同步**：模块卡自动同步同时扫描目录 inventory，纯新增文件会触发增量并进入索引；sha 未变但 mtime/bytes 变化时只更新 `code_files` 时间戳（`touched`），下一次查询不再重复同步；root 不存在时跳过同步，避免误删。
- **OM-29 P2 符号精确召回**：`kind=symbol` 不再被当成具体数据库 kind 过滤；精确/限定名称和前缀在 SQL 候选截断前优先，相似候选超过采样上限时 `limit=1` 仍能命中目标符号。
- **OM-30 P2 更新记录门禁**：重新生成 `docs/UPDATES.md`，覆盖 4.9.15 报告回填与 4.9.16 提交，最终在包含最后一轮报告修订的提交上重跑 `npm run check`。

### 验证
- **专项**：`test/project-index.test.mjs` **35/35** 通过，新增跨检出、UTF-8 多字节切片、新增文件、mtime 收敛、`all/symbol/const` 精确召回回归。
- **基准**：`npm run bench:code` 20/20，top1 100%、top5 100%、MRR 1.000、p95 27–32ms。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 **680/680** 通过；具体耗时与云主机证据见 `docs/COMPLETION-4.9.16-2026-12-03.md`。

## [4.9.15] — 2026-12-03

### 新增
- **模块记忆卡**：`project_context` 支持 `module:`、`dir:`（含裸目录路径）、`code:`、符号与 route；固定输出新鲜度、身份、负责、入口与公开面、代码位置、关系（imports / imported by / tests）、变更影响、历史与原因、怎么改。目录模块聚合目录下文件、导出符号、API、反向 import、测试与历史 note。
- **按需代码切片**：`project_context` 新增 `includeCode` / `startLine` / `endLine` / `maxLines` / `maxBytes`，从已索引源码按行读回带行号、`sha`、`actualSha`、`stale`、`truncated`、`totalLines` 的代码；源码不写入 SQLite。CLI `project context` 与 HTTP `/project/context` 同步接入。
- **20 题项目代码检索基准**：新增 `bench/project-code-memory.mjs` 与 `npm run bench:code`，内存 SQLite、不写生产库；覆盖精确符号、多词、真实路由、模块卡、目录卡、代码切片、未知引用、目录穿越、影响面与新鲜度。当前基线 20/20、top1 100%、top5 100%、MRR 1.000、p95 26–27ms。

### 改进
- **检索排序**：camelCase / snake_case / kebab-case 归一化，token OR 取候选；精确符号 > 路径/模块 > 签名 > 摘要，同文件非精确符号最多 3 条，导出加权；`project_search` 上限从 80 提升到 200，候选池按 token 取 `limit*40`，`PROJECT_*` 不再被字母序挤出。
- **真实路由解析**：`lib/project-adapters/js.mjs` 识别本项目 `add({ kind, path, handler })` 形态，method 从 handler 的 `!== 'GET'/'POST'` 推断、默认 GET；注释行跳过。真实索引 API 从 6 个测试 fixture 提升到 32 个。
- **影响面**：`project_impact` 支持 `dir:`，展开目录内所有文件后聚合反向 import、模块与测试。
- **新鲜度**：模块锁定时若发现 stale，先做一次增量同步；模块卡顶部显示 stale/missing/未索引。

### 修复
- **索引扫描假死**：旧扫描器按 `MAX_FILES=20,000` 先读入所有扩展名，工作区 `宣传视频/.ttsenv/Lib/site-packages` 的 Python 虚拟环境占 36,687 文件，导致 20k 大事务长时间不返回。现只读可索引扩展名，并跳过隐藏目录、`site-packages`、`virtualenv`、`venv` 等生成目录（保留 `.github`）；本仓库全量从卡死恢复到 572 files / 1,635 symbols / 32 APIs / 1,002 edges / 287ms。新增 `OMNI_INDEX_DEBUG=1` 阶段日志。
- **注释误索引**：对象路由解析跳过注释行，避免把源码注释里的 `add({ path })` 当成 API。

### 验证
- **专项**：`test/project-index.test.mjs` **31/31** 通过，覆盖目录模块卡、代码切片、多词检索、目录影响面、真实路由/注释回归、stale 模块自动增量同步。
- **基准**：`npm run bench:code` 20/20，top1 100%、top5 100%、MRR 1.000、p95 26–27ms。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 **676/676** 通过；Node 22 `512,075.7018ms`，Node 24 `584,137.6468ms`；Node 24 全量前后 `omni*` 为 0，Node 22 运行前已有 97 个历史夹具、运行后清理至 0、本次净增 0。证据：`docs/COMPLETION-4.9.15-2026-12-03.md`。

## [4.9.14] — 2026-12-03

### 修复
- **OM-25 P2 同目录复用宿主后旧 cleanup 关闭新连接**：`lib/store.mjs` 增加 `storeEpoch`；每次 `configureStore()` 视为一次新的绑定代次，`openStore()` 把当前代次写入 `store.epoch`，并导出 `currentStoreEpoch()`。`index.js` 的 store cleanup effect 同时校验 `store.home === appliedHome` 与 `store.epoch === appliedStoreEpoch`，因此 A、B 复用同一调用方目录时，`A.cleanup()` 不再关闭 B 后来重新绑定的 SQLite 连接。重复清理安全，调用方 home 仍不删除。

### 验证
- **定向**：`test/review-4.9.12.test.mjs` Node 22.22.2 与 Node 24.22.3 各 4/4；OM-24 改为断言 B 自身连接，新增 OM-25 同目录 A/B 用例。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 `670/670` 通过；全量前后 `omni*` 均为 `0`。
- 证据：`docs/COMPLETION-4.9.14-2026-12-03.md`、`docs/REVIEW-4.9.13-2026-12-02.md`。

## [4.9.13] — 2026-12-02

### 修复
- **OM-22 P1 退出守卫误删其他进程目录**：`test/temp-guard.mjs` 改为每次测试进程创建独占的 `omni-run-*` 根并写入 `.omni-test-run.json`（pid/runId/startedAt），把 `TMP`/`TEMP`/`TMPDIR` 重定向到该根；退出时只删除自己的根，不再扫描共享临时目录或做启动前后差集。
- **OM-23 P1 预清理误选同前缀目录**：`scripts/clean-test-temp.mjs` 默认只回收“有标记且所属进程已退出”的自有沙箱；运行中的 owner 与目录 mtime 过新的候选保留；无标记 `omni-*` 仅在预览中列出，必须显式 `--include-legacy` 才可删除；符号链接不跟随。`npm test` 的 `pretest` 不再自动删历史目录。
- **OM-24 P2 清理旧宿主关闭新宿主 SQLite**：`lib/store.mjs` 的 `closeStore(expectedHome)` 仅在当前 store 属于该 home 时关闭，`openStore()` 记录 `home`；`index.js` 的 store cleanup effect 以 `appliedHome` 限定，`A.cleanup()` 不会关闭后来的 `B`。重复清理安全；调用方传入的 `home` 仍不会被删除。

### 验证
- **定向**：`test/review-4.9.12.test.mjs` 3/3（双进程退出、标记/前缀/运行中目录选择、同进程双 boot），`test/test-temp-cleanup.test.mjs` 2/2。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 `669/669` 通过；两次全量前后 `omni*` 均为 `0`。
- 证据：`docs/COMPLETION-4.9.13-2026-12-02.md`、`docs/REVIEW-4.9.12-2026-12-02.md`。

## [4.9.12] — 2026-12-02

### 修复
- **P1 测试沙箱泄漏**：`test/helpers.mjs` 的 `boot()` 现在保存 `ctx.effect()` 返回的 disposer；进程退出时先关闭 store、定时器等资源，再删除自己创建的临时 home。`boot()` 返回 `cleanup()`，测试可显式清理，重复调用安全；调用方传入的 `home` 不会被删除。
- **直接建目录的测试**：新增 `test/temp-guard.mjs`，`npm test` 以 `--import` 加载；进程退出时删除本进程新建的 `omni*` 目录，覆盖不经 `boot()` 的测试。`test/fixes.test.mjs` 与 `test/migration.test.mjs` 为自有 home 注册显式清理。
- **历史残留清理**：新增 `scripts/clean-test-temp.mjs`，默认 dry-run，`--apply` 才删除；`pretest` 清扫 1 小时前的残留。只处理 `os.tmpdir()` 下指定前缀的目录，不触碰生产库或仓库目录。

### 清理
- 本机 `%TEMP%` 删除 **127,616** 个 `omni-*` 目录（78,908,778,071 bytes）与 **12** 个 `omni*` 仓库副本（560,569,513 bytes），合计约 **79.5 GB**，失败 0；清理后 `omni*` 为 **0**。

### 验证
- **定向**：`test/test-temp-cleanup.test.mjs` 2/2；`test/fixes.test.mjs + test/migration.test.mjs` 24/24。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 `666/666` 通过；两次全量前后 `omni*` 均为 `0`。
- 证据：`docs/COMPLETION-4.9.12-2026-12-02.md`（完成报告、证据、设计契约与取舍合并）。

## [4.9.11] — 2026-12-02

### 修复
- **OM-20 P2 超长 cwd 项目键挤掉召回正文与不匹配提示**：`memory_context` 对显式 scope、范围来源和命中 scope 统一裁剪展示长度（范围 260、命中 90）；“项目键不一致，未用于代码校验”固定放在标签头部，避免被头尾保留策略裁掉；长键不再把文本推到预算上限后吞掉正文、证据与原因，`hits` 仍按可见命中计算。
- **OM-21 P2 嵌套 Git 检出父项目键与子检出错配**：项目位置解析改为一次返回 `{key,root,source}`；有效 `.omni-project` 身份优先于子目录 `.git`，损坏身份且无有效父身份时才回退 Git 根；`memory_context` 用同一结果决定 scope、代码校验根与 `stale`，父 scope + 子 cwd 键不一致时不再声称匹配或用子检出校验父代码。

### 验证
- **定向**：`test/review-4.9.10.test.mjs` Node 22.22.2 与 Node 24.22.3 各 2/2；`test/review-4.9.7.test.mjs + test/review-4.9.10.test.mjs` 合计 6/6。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 `664/664` 通过；`npm run check` 文档一致性、产品门与检索门通过。
- 证据：`docs/REVIEW-4.9.10-2026-12-02.md`、`docs/COMPLETION-4.9.11-2026-12-02.md`。

## [4.9.10] — 2026-12-02

### 修复
- **OM-16 P1 Node 22 导出合并两个旧画像键**：`snapshotStore()` 的文本快照改为单次 SELECT、每个文本列只投影一次并以 `CAST(col AS BLOB)` 读取，不再用 Node 22 已截断的 TEXT 键做二次 Map 匹配。`persona.key`、`relations.name`、`entity_aliases.alias`、`entities.name` 等含 NUL 的同前缀键在导出、恢复和源/目标库中都保留原字节与条数；空文本、SQL NULL 与整数主键保持原义。
- **OM-17 P2 项目身份接受无效 JSON 值**：区分 JSON 解析成功与传统纯文本；JSON `null`、数组、字符串、数字、布尔值不生成项目；`key` 只接受字符串，`id` 只接受字符串或有限数字，对象/数组/`null` id 直接拒绝；合法旧纯文本标识继续支持。
- **OM-18 P2 损坏身份文件阻断 Git 回退**：损坏 `.omni-project` 位于 Git 检出内时，项目键由 `.git` 根稳定派生，来源显示 `.git 根`，不再出现 `scope=global` 与 Git 来源并存；普通目录仍回退 global，有效父级身份优先。
- **OM-19 P2 scope 与 cwd 同时传入时忽略请求目录**：项目键一致时以 cwd 检出校验文件，`stale` 按 B 检出计算；只传 scope 继续使用索引根；键不一致时保留显式 scope，来源明确提示不一致且不生成代码包，避免跨检出误用旧符号。

### 验证
- **定向**：`test/review-4.9.9.test.mjs` Node 22.22.2 与 Node 24.22.3 各 4/4；4.9.8 与 4.9.9 两组复核定向合计 8/8。
- **跨版本**：Node 22→24 与 Node 24→22 双向备份恢复，persona/relations/entityAliases/entities 的 SQL `hex()`、空文本、NULL 与整数键逐列一致，`skipped=0`。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 `662/662` 通过；`npm run check` 文档一致性与产品门通过。
- 证据：`docs/REVIEW-4.9.9-2026-12-02.md`、`docs/COMPLETION-4.9.10-2026-12-02.md`。

## [4.9.9] — 2026-12-02

### 修复
- **OM-12 P1 Node 22 导出丢失旧记录 NUL 后缀**：`snapshotStore()` 不再直接用 SQLite 的 TEXT 返回值序列化；快照内所有文本列先 `CAST(col AS BLOB)` 取字节，再按 UTF-8 解码，Node 22/24 导出同一库得到相同 JSON。普通文本、空字符串与 SQL NULL 保持原义，公开读取仍按 `beforeNul` 前缀规则。
- **OM-13 P2 事实结构化字段未统一 NUL 前缀**：`memory_get`、`enumerate`、`ranked`、`hybrid`、图召回、`memory_timeline` 与 HTTP 事实读取统一对 `subject` / `relation` / `object` / `source` 应用可见前缀；timeline 实体查询按可见前缀匹配，隐藏后缀不再影响命中。
- **OM-14 P2 损坏身份文件触发伪项目**：身份文件只有解析出合法 `proj:...#hash` 或稳定 `id` 才算项目信号；非法 JSON、缺少键或无效键且无 `id` 时不再把原始内容散列成项目，改为向上寻找有效父级身份或回退 global。普通目录仍保留历史路径派生行为。
- **OM-15 P2 跨项目上下文用错文件校验目录**：`memory_context` 将调用时识别到的项目根传给 `project_context`；显式 scope 缺少 root/cwd 时使用该 scope 的索引根，不再回退启动项目目录。A 宿主查询 B 时，未变文件 `stale=0`，修改 B 后 `stale=1`，A/B 同名相对路径文件也以 B 为准。

### 验证
- **定向**：`test/review-4.9.8.test.mjs` Node 22.22.2 与 Node 24.22.3 各 4/4；另做 Node 22→24 与 Node 24→22 双向备份导入，按 SQLite `hex()` 逐列比对 note/fact/chunk 文本、空字符串与 NULL。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 `658/658` 通过；`npm run check` 文档一致性通过。
- 证据：`docs/REVIEW-4.9.8-2026-12-02.md`、`docs/COMPLETION-4.9.9-2026-12-02.md`。

## [4.9.8] — 2026-12-02

### 修复
- **OM-07 显式 global 混入启动项目代码索引**：`memory_context` 只有在解析到具体项目 scope 时才调用 `project_context`；`scope=global` / `scope=all` 不再回退到启动项目的代码包，返回 `project=null`。
- **OM-08 无身份 cwd 派生伪项目**：调用时 `cwd` 复用项目根探测规则，只接受存在的目录并向上查找 `.omni-project` / `.omni/project.json`，允许 `.git` 根回退；普通目录、文件和不存在的路径回退 global，并显示 `cwd 未识别项目，回退 global`。
- **OM-09 超长 scope 挤掉正文**：范围标签展示限制为 180 字符，保留项目名前缀与 `#hash` 尾部；`hits` 从最终组装并截断后的文本重新计算，长范围不再报告不可见命中。
- **OM-10 事件与枚举路径泄露 NUL 后缀**：`events` 回填、`enumerate`、`memory_get`、`memory_timeline`、HTTP 节点详情和面板摘要统一应用 `beforeNul` 前缀规则；导出/导入与磁盘原始字节保持完整，不做破坏性迁移。
- **OM-11 产品门接受 ranked 补位**：hybrid 断言改为必须命中 `kind=event`、`hydrated=true`、owner 指向签署笔记且 source 匹配；新增 `--expect-ranked-only` 负控，只保留 ranked 补位时门禁必须失败。

### 验证
- **定向**：`test/review-4.9.7.test.mjs` 4/4；`test/product-gate-negative.test.mjs` 2/2。
- **全量**：Node 22.22.2 与 Node 24.22.3 各 `654/654` 通过。
- 证据：`docs/REVIEW-4.9.7-2026-12-02.md`、`docs/COMPLETION-4.9.8-2026-12-02.md`。

## [4.9.7] — 2026-12-02

### 修复
- **OM-01 P0 默认 MCP 项目识别**：新增 `hosts/shared/project-root.mjs`，MCP 启动先看 cwd 的项目身份；cwd 有 `.omni-project` 时以 cwd 为准，指向其他项目的 `OMNI_PROJECT_DIR` 被忽略并记 stderr（Codex 的全局配置就是这种过期 env）；cwd 无身份时才用 `OMNI_PROJECT_DIR`，再向上查找 `.omni-project` / `.omni/project.json`，允许 `.git` 根回退；都找不到时只开 global，不再生成 `proj:<basename>#hash` 伪项目。`memory_context` 固定返回 `scope` / `scopeSource` 并显示「记忆范围」，新增 `cwd` 参数支持调用时切换项目，无需重启 MCP。
- **OM-02 P0 长画像挤掉命中**：重写 `hosts/shared/context-tool.mjs` 的预算分配，先扣固定开销并为命中区预留 240..640 字符；命中按完整条目行组装，长画像/用户设定不得挤掉命中；`hits` 改为文本中实际可见条数，新增 `hitsFound` 表示截断前召回数。复现从 `length:1800,reportedHits:2,visibleHits:0` 变为 `length:1237,hitsFound:2,visibleHits:2`。
- **OM-05 P2 NUL 文本跨 Node 版本**：新增 `lib/text.mjs`，新写入 `memory_write` / `memory_amend` 拒绝 NUL，`memory_ingest` 替换为 `\uFFFD`；历史行在画像与检索读取时按第一个 NUL 前的可见前缀处理，消除 Node 22/24 SQLite 驱动差异。

### 新增
- **OM-03 P1 产品入口中文回归**：新增 `scripts/check-product-retrieval.mjs`，可分发中文样本实际调用 `memory_write` / `memory_search` / `memory_context`，覆盖同名跨项目隔离、精确 `problemKey`、事件真实日期、来源原文回填；无模型 API key、无 LoCoMo 数据集即可运行，已接入 `npm run check`。
- **OM-04 P1 CLI 双机备份与恢复**：CLI 新增 `omni export [--path] [--active-only]` 与 `omni import --path [--apply]`，复用 `memory_export` / `memory_import`，只写 `$OMNI_HOME/memory/backups`，恢复默认预览，`--apply` 才写入；`forget` 支持显式 `--scope`。
- **OM-06 P2 上手文档**：README / QUICKSTART 的安装与验签示例统一为 GitHub Releases 的 `<tag>`，说明 `main` 是开发版；明确常驻 MCP/HTTP 默认启用离线语义模型，短进程 CLI 默认仅词法+哈希向量，需 `--semantic`。

### 验证
- **定向**：MCP 3/3、`memory_context` 项目包 1/1、NUL 1/1（Node 22.22.2）、CLI 双 home 往返 1/1；产品门输出 `product-gate cross-project first=5`、`problemKey first=5`、`event date=2023-05-08`、`context hits=1/1 chars=1225`、`product-gate OK`。
- **全量**：`npm test` 649/649 通过；`npm run check` 含产品门通过。
- 证据：`docs/COMPLETION-4.9.7-2026-12-02.md`、`docs/REVIEW-4.9.6-2026-12-02.md`。

## [4.9.6] — 2026-12-01

### 新增
- **ranked-first 答案臂 E**：`bench/locomo-qa.mjs` 新增 `--event-order events-first|ranked-first`；`bench/locomo-lib.mjs` 新增 `mergeEventRankedHits()`，先取与 D 相同的事件优先预算成员，再只按 `ranked` 排名重排，事件-only 命中后置。单测锁定两种顺序成员完全一致。
- **多臂配对对照**：`bench/compare-qa.mjs` 按 `index` + `question` 配对 run，输出 accuracy/MRR/gold@3/分类 McNemar 与 token、延迟；回放 4.9.4 B/D 得到 `p=0.011673`，与旧报告一致。
- **hybrid 单排序**：`memory_search(mode:"hybrid")` 的 `hits` 改为“先取事件优先预算成员，再按 ranked 排序”；`hits` 与 `citationRank`/`citationOrder` 同序，事件-only 命中不再排到 ranked 证据前面。schema 仍 23，不改事件抽取、生成 prompt、生产库。

### 验证
- **500 题 LLM**：E accuracy **0.5940**，D `0.5860`（`+0.8pp`，McNemar `p=0.480682`，不显著），B `0.5400`（`+5.4pp`，`p=0.002799`）；cat4 `0.6734 → 0.7457`（`+7.2pp`，`p=0.001016`）。
- **展示指标**：E MRR **0.2579**、gold@3 **0.324**，D `0.1999/0.270`，B `0.2562/0.318`；evidenceRecall `0.6156`，平均事件命中 11.856。排序把 gold 拉回纯原文水平，且没有牺牲 hybrid 答案增益。
- **产品探针**：`bench/hybrid-citation.mjs` 500 题，`hits` MRR `0.1972 → 0.2198`、gold@3 `0.270 → 0.284`、evidenceRecall 持平 `0.5829`；`citationOrderMismatches: 0`，`hits`/citation 指标一致。产品探针与 harness E 的召回参数不同，`0.2198` 不能写成 `0.2579`。
- **测试**：`npm test` **645/645** 通过；新增 `mergeEventRankedHits` 成员不变测试，产品 hybrid 测试改为同序断言。

### 说明
- **采纳 ranked-first**：E 对 D 无显著差异、无准确率回归，对 B 显著更优；产品统一答案与引用顺序，减少 4.9.5 双契约分叉。
- 证据：`docs/COMPLETION-4.9.6-2026-12-01.md`、`docs/evidence/qa-cat134-4.9.6-e-llm.json`、`docs/evidence/4.9.6-ranked-first.json`、`docs/evidence/4.9.6-citation-order.json`。

## [4.9.5] — 2026-12-01

### 新增
- **hybrid 引用排序契约**：`memory_search(mode:"hybrid")` 的 `hits` 继续保持事件优先的答案顺序；每条 hit 新增 `citationRank`，返回新增 `citationOrder`。事件命中若有 owner 在 `ranked` 中，就继承 owner 排名；事件-only 命中排在 ranked 证据之后。展示/引用按 `citationRank` 升序（或直接读 `citationOrder`），不再把事件命中默认当成最相关引用。
- **4.9.5 引用排序探针**：`bench/hybrid-citation.mjs` 对 LoCoMo 固定 500 题（cat1 116 / cat3 38 / cat4 346）逐题调用产品 hybrid，比较 `hits` 顺序与 `citationRank` 顺序；不调 LLM。

### 验证
- **引用排序**：`hits` MRR `0.1972` / gold@3 `0.270`；`citationRank` MRR `0.2183` / gold@3 `0.282`；MRR +0.0211、gold@3 +1.2pp，evidenceRecall 持平 `0.5829`。`citationOrder` 与 `citationRank` 排序 500/500 一致。
- **边界**：4.9.4 的答案准确率仍按 `hits` 顺序成立；4.9.5 未改答案顺序、未改生成 prompt，因此没有重跑 LLM。引用排序没有完全恢复纯原文的 MRR（4.9.4 B `0.2562`），只把事件前置的展示损失收窄。
- **测试**：`npm test` **644/644** 通过；新增 `hybrid citation order follows owner rank without changing answer order` 与产品级 `citationOrder` 一致性断言。

### 说明
- 证据：`docs/COMPLETION-4.9.5-2026-12-01.md`、`docs/evidence/4.9.5-citation-order.json`。
- 本版只改 hybrid 工具契约与测试/探针，不改 schema、不改事件抽取、不改生产库。

## [4.9.4] — 2026-12-01

### 验证
- **hybrid 答案级泛化**：LoCoMo 固定 500 题（cat1 116 / cat3 38 / cat4 346，seed 42），B 纯原文 k=22 vs D/hybrid k=10 + events 12 + hydrate 22；`gpt-6.2-sol` 生成与判等、temperature 0、prompt v1、ctx 2、turn、并发 6。B accuracy **0.5400**，D **0.5860**，+4.6pp（95% CI +1.2～+8.0，McNemar `p=0.0117`）。分类型：cat1 `0.2155 → 0.2241`（`p=1.0`）、cat3 `0.3158 → 0.3684`（n=38，`p=0.6875`）、cat4 `0.6734 → 0.7312`（`p=0.0105`）。
- **证据排序**：evidenceRecall `0.6166 → 0.6146` 基本持平；MRR `0.2562 → 0.1999`、gold@3 `0.318 → 0.270` 下降，事件命中前置会压低 gold 排名；答案准确率提升不能解释为“引用更靠前”。
- **成本/延迟**：token `5,797,298 → 5,822,880`（+0.44%），单题 p50 `7.85s → 8.10s`、p95 `17.23s → 12.60s`（并发 6，含判分；非生产 SLA）。

### 新增
- `bench/locomo-qa.mjs` 每题记录 `latencyMs`，报告新增 `latencyMs.p50/p95/mean`、`mrr`、`goldAt1`、`goldAt3`；`--limit 815 --only-categories 1,3,4` 得到 500 题（过滤在抽样后，已在 `bench/README.md` 写明）。

### 说明
- 单轮 500 题配对对照，未做 4.9.1 那种三次多数票；结论按单轮 McNemar 解释。
- 未改产品检索/生成代码；4.9.4 是验收与 harness 可观测性版本。
- 证据：`docs/COMPLETION-4.9.4-2026-12-01.md`、`docs/evidence/4.9.4-generalization.json`。

## [4.9.3] — 2026-12-01

### 修复
- **中文参与人误抽（P0）**：线索词后的 2–3 个汉字不再直接算人名，必须满足“常见姓氏 + 像名字的末字”，或 `小/阿/老` 昵称、`王总/李工` 称呼；`说明/解法/路径/时效/计算书/目标/定位器` 等字段词进入停用表。实测生产库旧 `participants` 144 条全部是技术字段或 OCR 标签；重抽后为 0 条误抽，干净对话样本 `张三/李四/小王` 仍可抽取。
- **英文技术词误抽（P0）**：拉丁名必须有 `with/by/met/...` 人物线索或句首“人名+动词”，说话人行还必须带对话内容；`Task/Skill/Name/Keys/Direction/Collection`、`Rm/Si/Zp`、`Sam Mau` 等 OCR 抬头/公式符号不再进参与人。
- **中文地点缺口**：`placeOf()` 增加无行政后缀城市表，`去了北京`、`到了上海`、`在北京` 均可抽取；`where_text` 生产库重抽后 19 条。
- **日期覆盖**：`inferEventAt()` / `parseEventAt()` 支持 `2026.12.01`、`2026/12/01`，并同步 `whenText` 与 `timeRange` 的当日上界语义；生产库 `dated` 417 → 420。
- **事件类型区分度**：补充中文 `achievement / state_change / plan / social / routine` 线索，并过滤“成功/发布/未达成”这类会把技术说明误判成成果的弱词；生产库 2,296 条事件中 `action` 从 98.6% 降到 82.7%，`state_change` 187、`plan` 79、`social` 50、`routine` 46、`achievement` 36。

### 新增
- **事件重建**：`backfillEvents(db, { rebuild: true })` 与 `node scripts/backfill-events.mjs --rebuild` 可对全部活行重抽并用新元组替换旧元组；默认仍只补缺失行。

### 测试
- 新增中文/英文字段与 OCR 噪声、中文城市、点/斜杠日期、中文事件类型、rebuild 替换旧元组回归；事件测试 20/20，全量 **643 个用例 / 643 通过 / 0 失败 / 0 跳过**。

### 说明
- schema 仍为 23，不改表结构；事件表仍是派生索引，重抽前后事件总数 2,296 不变。
- 生产库重建前已备份到 `~/.dsh/memory/backups/pre-event-extract-4.9.3-2026-12-01.db`；重建耗时 224ms，`remaining=1`（单条无事件文本）。
- **不宣称事件摘要可作答**：本次只修字段质量；4.9.1 的结论不变，事件 `what` 只作定位指针，答案仍用 hybrid 回填的 owner 原文。

## [4.9.2] — 2026-12-01

### 新增
- **`memory_search(mode="hybrid")` 产品化**：先用事件索引定位候选事件，对事件命中的 owner note/chunk 回填原文，再用 `ranked` 结果补足预算；按 owner 身份（`ownerKind#ownerId` 或 `kind#id`）去重，总条数封顶 `limit`。未显式传 `limit` 时默认 **22** 条，对应 4.9.1 已实测的 D 臂预算。事件 `what` 只作定位指针，答案必须用回填的 `text`。
- **规则 v2**：`RULES_TEXT` 增加“回答事实问题”一节，要求谁/何时/先后/多少类问题先走 `mode:"hybrid"`，事件摘要不得直接当答案；`RULE_VERSION` 1 → 2，已落盘的 managed block 可按版本刷新。

### 测试
- 新增 hybrid 回归：事件回填原文、ranked 补足、预算封顶、owner 去重。测试 **638/638**。

### 说明
- 4.9.1 已用真实 LLM 在 LoCoMo cat2 321 题 ×3 上证明：D（事件定位 + 原文回填）多数票 **0.6760**，B（纯原文 k=22）**0.5919**，C（事件摘要 + 原文）**0.5981**；B vs D `p=0.0001`，C vs D `p=0.0001`。hybrid 是 D 的产品侧等价路径。证据见 `docs/ACCURACY-4.9.1-2026-12-01.md` 与 `docs/evidence/qa-cat2-4.9.1-majority.json`。
- `memory_context` 仍走原 ranked 路径（limit 默认 5、最大 10），不把 22 条事实预算塞进开场上下文；是否切换留给真实对话验收后再定。

## [4.9.1] — 2026-12-01

### 修复
- **评测答案预算被二次截断（P0）**：`bench/locomo-qa.mjs` 的四个 `llmAnswer*` 在拿到检索结果后又 `hits.slice(0, K)`，C 臂 `retrieve()` 返回 22 条、真正进 prompt 只有 10 条；B/C 不是同预算对比。新增 `capAnswerHits(hits, limit)`，`--answer-k` 默认 `0` 表示使用检索返回的全部候选；每条记录和报告新增 `promptHitCount` / `promptEventHits` / `answerK`，可直接核对“检索了多少 / 喂给模型多少”。
- **中文事件抽取**：`parseEventAt` / `inferEventAt` 支持 `2023年5月8日`、`2023年5月8号`；`RELATIVE` 支持 `前天/昨天/今天/明天/后天`、`上周/下周`、`上个月/下个月`、`去年/今年`、`N天前/N周前/N个月前/N年前` 等；中文人名改为线索驱动（`和/跟/与/叫/是/找/给/帮/让/被` 后的 2–3 个汉字、句首“姓氏+动词”），过滤常见地名/时间词；英文句首动词不再进 `mentions`。
- **参与人合并与类型优先级**：`participants` 是“说话人 + 明确提及的人”，`speaker` 保留第一说话人；`ACHIEVEMENT` 排在 `STATE_CHANGE` 前，`got a promotion` 归为 `achievement`；最短文本阈值 8 → 5，短中文事件可进入抽取。
- **参与人过滤改为整名精确匹配**：`searchEvents()` 不再 `LIKE %name%`，改用 `json_each(events.participants/mentions) WHERE value = ?` 加 `speaker = ?`；`ranked` 软过滤同步精确匹配，`Ann` 不再命中 `Anna`，正文拉丁名兜底使用词边界。
- **候选池先按相关度截断**：原逻辑先按日期 `LIMIT pool` 再在 JS 打分，2,000 条事件时最老的相关事件会先被丢掉；现在 SQL 先算 term score，再 `ORDER BY score DESC, COALESCE(resolved_at, when_at, ts) DESC, id DESC LIMIT pool`。新增“默认 2,000 行池仍能找到最老匹配事件”回归。
- **`events` 裸时间窗**：`events` 模式下 query / participants / eventTypes 都为空、只给 `timeRange` 时不再直接返回 0。
- **相对事件日期 schema 23**：新增 `events.resolved_at`，`when_at` 保留锚点、`resolved_at` 存折算后的真实事件日；`date`/`eventAt` 优先返回真实事件日，`anchorAt` 保留锚点，`resolvedAt` 单独暴露；时间窗和排序统一用 `COALESCE(resolved_at, when_at, ts)`；`ensureEventResolvedAt()` 负责加列、建索引、回填。`SCHEMA_VERSION` 22 → 23。

### 新增
- **事件命中回填原文**：`memory_search(mode="events", hydrate=true)` 在事件元组之外带回 owner note/chunk 的原始 `text`，并标记 `hydrated: true`；不开启时行为不变。
- **基准 `--hydrate-events`**：`bench/locomo-qa.mjs` 在 `events+ranked` 臂上回填事件原文，并按 owner 身份与 ranked 命中去重后用 ranked 补足预算；报告新增 `hydrateEvents`、`eventHits`、`hydratedEventHits`。

### 测试
- 测试 **637/637**；新增事件整名匹配、裸 `timeRange`、候选池 2,000 行、中文日期/相对时间、`resolved_at` 时间窗、v22→v23 迁移回填、`capAnswerHits` 等回归。

### 说明
- 4.9.0 的 C 臂 0.5670 是“事件 22 条命中、实际只喂 10 条”的成绩，不能当作 22 条预算下的结果。4.9.1 用 `--answer-k` 修正后补跑 cat2 321 题 ×3：B 原文 k=22 多数票 **0.5919**，C 事件摘要+原文 **0.5981**（`p=0.8776`），D 事件定位+原文回填 **0.6760**（比 B +8.4pt，`p=0.0001`）。**事件层只有回填原文才有显著准确率增益**；直接把事件摘要当答案上下文没有证明增益。详见 `docs/ACCURACY-4.9.1-2026-12-01.md`。

## [4.9.0] — 2026-11-30

### 新增
- **事件层（schema 22）**：`events` 派生表，每条 note/chunk 写入时抽一条事件元组：参与人、被提及人、`what`、`when_at`、`when_text`、`when_kind`、`where_text`、`event_type`、`confidence`。抽取器 `lib/event-extract.mjs` 不调模型；事件表可删可重建。
- **`memory_search(mode="events")`**：按 `participants` / `eventTypes` / `timeRange` 过滤，每条命中返回 `date`、`eventAt`、`participants`、`what`、`source`；`limit` 仍 1..30。
- **`ranked` 命中附事件字段**：`eventAt`、`participants`、`eventWhat`、`eventType`，回答“什么时候”可直接读字段而不必从散文猜日期。
- **`npm run memory:events`**：`scripts/backfill-events.mjs` 回填存量，可反复执行、只处理缺失行。

### 设计取舍
- **相对时间保留原话，不覆盖锚点**：`when_at` 记录事件发生的已知日期，`when_text` 保存 `"yesterday"` / `"last week"` 原文；需要位移时用 `resolveRelativeDate(anchor, phrase)` 显式求值。把 `yesterday` 直接在写入时减一天会让所有月度/年度答案系统性偏移（实测见 `docs/experiment-event-index-2026-11-30.md`）。
- **事件是索引，不是检索器**：32 道 LoCoMo cat2 确定性指标显示，纯事件检索 evidenceRecall 0.5677（k=30）低于原文 ranked 0.6042；事件与 ranked 混合 0.5573。事件层用于过滤与结构化，不替换语义召回。

### 测试
- 测试 **627/627**（4.8.1 的 621 条 + 事件层 6 条）。

## [4.8.1] — 2026-11-29

### 修复
- **DeepSeek Harness 上整个插件挂载失败**：三处工具 schema 用了 JSON Schema 的 `type: [...]` 数组（`project_status` 的 `indexedAt`、`memory_context` 的 `project` / `update`）。DSH 的工具 schema 走自己的子集，`type` 必须是单一类型字符串，遇到数组直接抛 `unsupported JSON schema: schema.properties.indexedAt.type must be a single type string`，`apply()` 之前就中止，`memory_*` 一个都不注册——表现为“插件装了但完全没反应”。三处改为 `oneOf: [{ type: X }, { type: 'null' }]`（`additionalProperties` 放进 object 分支）。
- **防复发**：新增 `lib/schema-guard.mjs`（`findTypeArrays` / `assertSingleTypes` / `inspectToolDefinitions`），并在 `registerLocalTool` 注册前检查 `parameters` 与 `output.schema`，命中即以工具名 + 字段路径告警，不连带拖垮插件；新增 `test/schema-types.test.mjs` 5 条用例，含全仓源码扫描（`type: [` 必须为 0 处）。

### 说明
- 只改 schema 表达，不改任何工具行为、参数与返回值：旧宿主（豆包 / CLI / MCP）收到的仍是等价的可空语义。
- 4.7.0～4.8.0 均受此问题影响，DSH 用户升级到 4.8.1 后 `memory_*` 恢复注册（23 个）。

### 测试
- 测试 **621/621**（4.8.0 的 616 条 + schema 守卫 5 条）。

## [4.8.0] — 2026-11-29

### 变更
- **新增事件时间 `event_at`（schema 21）**：`notes` 与 `chunks` 各加一列。此前 `ts` 只有一个含义——写入时刻；把 2023 年的会话导入今天，整批记忆会显示成“刚发生”，而 `recencyScore = exp(-ageDays/120)` 又把真正久远的内容压到近零。现在写入可以声明“这事发生在哪天”，三年前的东西才不会被当成今天的新鲜事。
- **`memory_write` 新增 `eventAt`**：接受 `2023-05-08` / `8 May, 2023` / `May 8, 2023` / epoch ms。不传时从正文里的日期头推断（如 `[D1:3] 1:56 pm on 8 May, 2023 …`），推断不出就留空——留空好过瞎猜。`kind=fact` 时同时作为 `valid_from`。
- **`memory_search` 新增 `timeRange` / `mode` / `groupBy`**：`timeRange` 是事件时间闭区间，给了它就默认走 `mode=enumerate`；`enumerate` 按事件时间排序、**不做相关度截断**，按会话（或日/月）分组返回，每组最多 `limit` 条，超长会话拆成 `…:D1 (2/3)` 分段而不是丢掉尾巴。`mode=ranked` 显式指定时仍在窗口内排序，并把窗口外命中剔除。
- **`bench/locomo-lib.mjs` 灌库带事件时间**：会话日期作为 `eventAt` 写入，语料从此对“什么时候发生的”诚实。
- **新增 `bench/fact-probe.mjs`**：区间枚举 vs 现状检索的对照探针（A 现状 / B 拿到再过滤 / D 线上枚举 / C 数据集上限），gold 用可复现规则定义（区间内 + 活动词表）。

### 说明
- 这一版解决的是“**取数方式**”而不是“模型能力”。4.7.3 的 0.6848 卡在证据召回（0.7309），而这轮探针给出了机制证据：同一份 LoCoMo conv-26 语料、同样三个时间区间，现状检索返回 52~56 条里只有 8/17/12 条落在目标区间（覆盖 3/13、6/49、0/71 = 6.8%）；换成区间枚举，覆盖 **133/133 = 100%**。先拿 60 条再按日期过滤，覆盖与现状**完全相同**——池子里本来就没有，过滤救不了。
- 抽取侧不再是未知数：24 条带日期的真实原话，LLM 抽 `(valid_from, subject, relation, object)` 日期正确 24/24、四元组完整 24/24。
- 边界明确：旧数据 `event_at` 为 NULL，读侧才回退到写入时间；没有事件时间的行不会被编造出一个时间。宽窗口靠 `groupBy=day` + `offset` 分页取全，单次调用仍受 `limit ≤ 30` 约束。

### 测试
- 测试 **616/616**（4.7.3 的 609 条 + 事件时间 7 条：写入/窗口/推断/非法值/分组分段/fact 有效期/重复写入更新）。

## [4.7.3] — 2026-11-29

### 变更
- **答题层 accuracy 0.6615 → 0.6848**（同一 500 题 seed 42 子集、同一 `gpt-6.2-sol`）：候选深度 k=30 → 60。`memory_search` 单次调用上限仍是 30，bench 改用 offset 分页（30 + 30）拿到 60 条候选，工具契约未改。
- 证据覆盖率同步从 0.6486 抬到 **0.7309**（零 token 的检索侧数字，可直接复现），四类题全部上涨：多跳 0.2817 → 0.3099、时间 0.7160 → 0.7531、单跳 0.7877 → 0.8019、开放域 0.4783 → 0.5217。
- 新增 bench 开关（都带默认关闭，历史结果可复现）：`--granularity turn|session`、`--only-categories`、`--snippet`、`--decompose`/`--subk`、`--prompt v3`。
- `bench/locomo-lib.mjs`：新增 `searchPaged`（按 30 一页取深，去重）与 `parseSubQueries`（分解结果清洗）。

### 说明
- 这轮先试了三条“看起来更像多跳解法”的路，全部实测无效，已写进 BENCHMARKS：① 让模型把问题拆成 2 条额外查询再合并（`--decompose`）：多跳 0.2817 → 0.3099，但证据覆盖率只从 0.2957 到 0.3035，靠运气而非机制；② 聚合式提示词 v3（要求把散落证据并成一个列表）：多跳 0.2817 → 0.2535，判等器不接受“多了料”的答案；③ session 粒度语料（整段会话当一条记忆）：多跳 0.2817 → 0.2817，长会话被截断后反而更差。
- 有效的这条不是“更聪明的查询”，是“更深的候选”：同一套查询，k=30 → 60 让多跳证据覆盖率从 0.2957 到 0.3986（零命中题 33 → 23），答对率随之上涨。
- 代价：500 题 token 4.61M → 6.16M（每题 12.3k），墙钟 76.5 → 51.8 分钟（端点侧变快，与本版本无关）。

### 测试
- 测试 **609/609**（4.7.2 的 607 条 + `parseSubQueries` 1 条 + `searchPaged` 分页去重 1 条）。

## [4.7.2] — 2026-11-29

### 变更
- **答题层 accuracy 0.4419 → 0.6615**（同一 500 题 seed 42 子集、同一 `gpt-6.2-sol` 生成与判等）：候选宽度 k=10 → 30（工具自身上限），并新增 `--prompt v2`——禁止模型答“未知”、要求先想两句再在最后一行给具体答案。多跳 0.169 → 0.282，时间 0.469 → 0.716，单跳 0.552 → 0.788，开放域 0.174 → 0.478。
- `bench/locomo-lib.mjs` 新增 `pickFinalAnswer`，把“取哪一行当答案”从提示词里独立出来，可单测。
- `bench/fusion-probe.mjs`：零 token 的多查询融合探针（原句 / 去功能词 / 专有名词 / 分句 + RRF），用于证伪而不是证真。

### 说明
- 4.7.2 的解释只有一句：答对率几乎等于“证据捞全率”。k=10 时捞全 46%、答对 44.19%；k=30 时捞全 59.7%、答对 66.15%。所以提分的杠杆是候选宽度与“不许弃答”，不是换模型。
- **负结果**：多查询 RRF 融合在本语料上无效（cut=10 捞全 179 → 179，recall 0.4907 → 0.4933）。已写进 BENCHMARKS §3.1，避免下一轮重复投入。
- 代价：500 题 token 从 3.16M 涨到 4.61M（每题 9.2k），墙钟 40.8 → 76.5 分钟。

### 测试
- 测试 **607/607**（4.7.1 的 606 条 + `pickFinalAnswer` 行选择 1 条）。

## [4.7.1] — 2026-11-29

### 变更
- **答题层 LLM 路径加固**：`bench/locomo-lib.mjs` 新增 `isRetryableStatus` / `withRetry`（3 次指数退避，只重试网络错误与 408/425/429/5xx，401/403 不重试），`bench/locomo-qa.mjs` 的 `llmComplete` 走重试；新增 `--checkpoint N`（默认 50）落中间 JSON 与 `--resume` 续跑，断点前的题不重复计费。

### 新增
- **答题层 LLM 数字（首次）**：500 题 seed 42、`--ctx 2`、top-10，`gpt-6.2-sol` 生成 + `gpt-6.2-sol` 判等，**accuracy 0.4419 / token F1 0.4103 / evidence recall 0.4920**，387 判分题 + 113 对抗排除，token 3,164,799（prompt 3,155,432 / completion 9,367，887 次调用），40.8 分钟；证据 `docs/evidence/locomo-qa-4.7.1-llm.json`。分类型：多跳 0.1690、时间 0.4691、开放域 0.1739、单跳 0.5519。
- `bench/README.md` 补重试/断点/预算与“不可与 mem0 92.5 比较”的完整理由。

### 说明
- 撤掉 4.7.0 文档里“本环境没有 LLM key、预算 500 题约 350 万 token”的旧断言，改为实测 3.16M / 500 题（6,330 每题）。
- 顺手更正两处 4.7.0 笔误：`docs/REMEDIATION-BACKLOG.md` 的 turn 0.5124 → 0.5114；`CHANGELOG` 与 BACKLOG 的 token F1 0.1138 → 0.1126（与 evidence 一致）。
- 多跳仍是短板（0.169），但 evidence recall 同批只有 0.492，说明瓶颈在前面的检索而不是生成——下一步按 4.7.0 §6.3 的顺序做跨 session 证据聚合。

### 测试
- 测试 **606/606**（4.7.0 的 604 条 + 新增 2 条：重试策略与退避次数）。

## [4.7.0] — 2026-11-28

### 变更
- **turn 粒度检索提升（0.3179 → 0.5114）**：三处叠加，全部有全量对照。①`queryTerms` 剔除英文功能词（what/did/the 这类几乎命中所有笔记的词），裸 turn 单这一项就从 0.3179 到 0.4081；②`bench` 的 turn 写入口径支持 `--ctx N`，把前后各 N 轮拼进同一条笔记（证据单位仍是 `dia_id`），发布口径用 `--ctx 2`；③`memory_search` 新增 `expand` 开关，按 `source` 家族把已命中行向家族最高分抬升（强度 0.3，只重排、不新增行）。`lib/search.mjs` 新增 `sourceFamily` / `expandContext` 并导出。
- **session 粒度同步微涨**：0.7240 → 0.7279，nDCG 0.5687 → 0.5612（仍在 0.55 以上）。

### 新增
- **检索硬阈值进 `npm run check`**：`scripts/check-retrieval-gate.mjs` 跑固定 seed 500 题分层子集，阈值（session recall ≥0.70 / session nDCG ≥0.55 / turn recall ≥0.40）在 `scripts/retrieval-gate-lib.mjs`；实测 session 0.7434 / nDCG 0.5699、turn 0.5218。数据集未下载时打印 `SKIP` 放行，不伪装绿灯。
- **答题层首次落数**：`bench/locomo-qa.mjs`（生成 / 判分可插拔，确定性基线 + 可选 OpenAI 兼容 LLM 路径），固定 seed 500 题 accuracy 0.1189 / token F1 0.1126，token 账随报告落盘；`bench/locomo-lib.mjs` 收拢两份 harness 的语料写入与子集抽样；`bench/README.md` 写清复现步骤与成本。
- **证据**：`docs/evidence/locomo-retrieval-4.7.0-{session,turn}.json`、`docs/evidence/locomo-qa-4.7.0.json`。

### 说明
- turn 不设 nDCG 硬门：turn nDCG 0.2929 与 session 的 0.5612 不是同一分母口径（turn 要求“所有证据轮都排进前 10”），硬套 0.55 会长期红灯；报告照常公布。
- 答题层数字**不可与 mem0 的 92.5 比较**：本机没有 LLM key，跑的是“答案能否从检索片段逐字取出”的下限路径。LLM 路径已接好，预算 500 题约 350 万 token。
- 未做：只用查询侧扩展（邻句并入候选）的旧方案实测更差（含 ±1 邻句 0.3215、session 家族并入 0.0336），已弃用，相关代码不留在 `lib/search.mjs`。

### 测试
- 测试 **604/604**（4.6.22 的 589 条 + 新增 15 条：检索上下文/闸门/答题层，并补齐 4.6.22 复核延后的 unresolved 分支断言）。

## [4.6.22] — 2026-11-28

### 修复
- **完成报告写死最终 HEAD（P1-1）**：4.6.21 的完成报告把发行提交 `c9cda483` 写成「最终远端 main」，随后两笔纯 docs 提交让它过期；同一版清单里刚删掉这种写法，是 4.6.19/4.6.20 之后的第三次同型复发。改为时点表述：发行提交与时点值、后续两笔 docs 提交、跨版 `git diff` 为空、check 在两个提交上各自的 exit 0。
- **evidence 的 commit 标签靠事后编辑（P2-L2 / P2-L4）**：`scripts/tap-evidence.mjs` 新增 `--commit-source`，标签与来源在生成时一次写入；同时补 `tapSha256` 与 `tapBytes`，把「TAP 属于哪个提交」的旁证升级为可复核的字节指纹（任何人重算归档 TAP 即可比对）。注意边界：字节指纹只证明 TAP 文件同一性，**不构成提交归属证明**，真正的绑定要签 git note 或对 TAP 签名，见 4.7.0。
- **完成报告两处 commit 说法自相矛盾（P2-L2）**：4.6.21 报告一处写 `91d9b76b`、一处写 `c7da8cfb`。现在同一处说清：脚本当场记本地 SHA，推送后被改写，按远端实际值标注来源。
- **P2-L6 指向不存在的汇总文本（P2-A3）**：改成与实际归档文本一致的实计口径。

### 文档
- **汇总口径未限定版本（P2-A4）**：汇总里的「只有一处文案层防御与两处脚本/文档改动」补版本限定，避免与 4.6.20 的累积口径混淆。
- **install 落证缺口（P2-L3）**：本版 `npm run setup` 的输出与 `/health` 当场落 `docs/evidence/4.6.22-install-release.txt`；4.6.21 的同类证据当时未存，不再补造，只在 BACKLOG 记录。
- **发版清单**：新增一条——完成报告禁止写死最终 HEAD，只能写时点与 `git diff` 为空；证据步骤写明 `--commit-source` 与 `tapSha256`。

### 测试
- 测试 **589/589**（4.6.21 的 585 条 + 新增 4 条 `tap-evidence` 用例）。

### 说明
- 无写入、调度、排序行为变更；本版只改一个证据脚本的元数据与文档口径。
- 4.6.21 的 tag/Release 与包内容不动。

## [4.6.21] — 2026-11-28

### 修复
- **install 第 2 条用例是假阳性（P1-A）**：4.6.20 的「falls back to plan.home」只断言全文里出现 `/数据根目录: D:\\.dsh-alt/`，而 `human()` 会打印两行同名内容——安装摘要行与 `formatDoctor()` 的 doctor 行，测试又把 `doctor.home` 填成同一个值。删掉 `plan.home` 回退做变异，六条仍全绿。现在改为断言**第一次出现**的那一行（`installLine()` 只取 install 段），`doctor.home` 固定成 `D:\\doctor-home`，并补 `doesNotMatch(/undefined/)`。变异复验：删 `plan.home` 回退 → 该条转红。
- **`计划任务` 回退无测试（P2-L1）**：4.6.20 唯一改到运行态字符串就是这条，却没有断言。新增一条覆盖四种输入：`result.task` 有值、只有 `plan.task`、`noTask` 为真、两者都缺（必须打印“未解析”），并统一断言不出现 `计划任务: undefined`。

### 变更
- **TAP 与提交绑定（P2-L8）**：`scripts/tap-evidence.mjs` 增加 `commitSha` / `commitShaSource` 字段，默认 `git rev-parse HEAD`，可用 `--commit` 显式指定；取不到时写 `null` + `unresolved`，不抛错。此前「TAP 对哪个提交有效」只能靠 mtime 与外部说明。

### 文档
- **发版清单可执行化（P1-C / P1-D / P2-L5）**：`docs/RELEASE-CHECKLIST.md` 规则 3 从「每个数字都要能查到」改成按类型指定出处（测试数→`evidence/<版本>.json`，包数→归档的 `-pack.json`，Release/资产/tag object→归档的 `-release-api.txt`）；规则 1 的模板改成时点表述，去掉会漂移的「最终 HEAD `<sha>`」；命令块明确为「4 条 npm 命令 + 1 条前置脚本」，并写清 push 后必须 `git reset --hard origin/main` 再跑 update-log，否则 UPDATES 记的本地 SHA 会让远端新克隆的 check 变红。
- **CHANGELOG 4.6.20 逐字失配（P2-L4）**：`result.plan.home` / `result.plan.task` 改为 `result.plan?.home` / `result.plan?.task`，与代码一致。
- **evidence 汇总行口径（P2-L7）**：`summaryLine` 旁新增 `summaryLineNote`，明写它由分列行拼出、不是 TAP 字面行。

### 测试
- 测试 **585/585**（4.6.20 的 584 条 + 新增 1 条「计划任务」；install 用例仍是 6 条）。

### 说明
- 无写入、调度、排序行为变更；本轮只修测试断言、脚本一处元数据、文档口径。
- 未重签 Release：4.6.20 的包与签名不动，本轮是 4.6.21 自己的 tag/Release。

## [4.6.20] — 2026-11-28

### 修复
- **install 回退分支上锁（P2-Q1）**：`数据根目录` 的三级回退（`result.home` → `result.plan?.home` → “未解析”）此前只有实现、没有测试，4.6.19 复核指出这正是“文档写了、代码悄悄回退”的高发处。现在 `scripts/install.mjs` 导出 `human()`，五条用例覆盖：有 `home`、只有 `plan.home`、两者都缺（必须打印“未解析”且整段不出现 `undefined`）。同批发现并修掉同型 bug：`计划任务` 在 `plan.task` 缺失时打印 `undefined`，改为 `result.task ?? result.plan?.task ?? '未解析'`。
- **`human()` 改为无副作用可导入**：文件尾加 `pathToFileURL(process.argv[1]).href === import.meta.url` 守卫，只有直接执行才走 `main()`。`npm run setup` 行为不变，测试可以 `import` 而不触发安装。

### 测试
- 新增 `test/install-fact-contract-4.6.20.test.mjs`（5 条）：三条 install 文案回退 + fact 四条报错文案逐字断言（`subject is required for kind=fact` / 带 `(it must contain a letter or digit)` 的变体 / `relation is required for kind=fact` / `object is required for kind=fact (pass object or a non-empty text)`），外加一条“合法 fact 仍能写入”，防止文案锁死到把正常路径一起拦掉。
- 测试 **584/584**，本机全量 114.52s。

### 文档
- 新增 `docs/RELEASE-CHECKLIST.md`：把 4.6.17 → 4.6.19 连犯三轮的两件事写成固定步骤 —— ① 汇总写“云主机已 reset 到 `<sha>`”前，VM 必须实跑 `git rev-parse HEAD` 并把原文追加进 `docs/evidence/<版本>-vm.txt`，汇总 SHA 与该行逐字一致；② `.tap` / evidence 只对跑测提交有效，最终 HEAD 若另加 docs 提交，必须 `git diff <跑测 sha>..<最终 HEAD> -- lib/ test/ scripts/ package.json package-lock.json` 为空，且措辞写成“只多 N 条 docs 提交”。
- `README` badge 与指标、`DESIGN` NFR-10/NFR-12、版本行同步到 4.6.20 / 584。

### 说明
- 补丁只收口测试与发版流程，schema 仍 20，预算仍 1200，无行为变更。
- 4.6.19 复核结论是“可定稿、不需要 4.6.20”；本轮不是为复核而发，是把两条靠人记的纪律换成可执行文件。

## [4.6.19] — 2026-11-28

### 修复
- **回归不是恒真（E-18-02 / P1-1）**：4.6.18 的 E-02 用例植入行是 `a00…a59`，原文字长 3，被 SQL 预筛 `length(trim(text)) >= 4` 提前踢掉；把分页循环改回单页（`offset === 0`），测试照样全绿——断言根本没走到分页分支。现在植入 `★★★★`（raw 4、内容字符 0），并把 `59/60/61/200` 参数化：59 条时应命中分页、60 条起首屏 60 行里合格行数为 0；同时断言 SQL 首屏确实是 60 行。变异验证：把循环改成单页后 60/61/200 三个用例立刻红。
- **facts 仍是 LIMIT 后过滤（E-18-01 / P1-2）**：4.6.18 只改了 notes，`profileFactLines` 仍 `LIMIT 40`、persona facts 仍 `LIMIT 80`、utterances 仍 `LIMIT 100`，全是先取后滤。40 条内容字符为 3 的 high-confidence fact 就能清空整节（探针 C1 `realFactRendered=false`）。现在三类全部页式：facts 页 40 到 40 条合格，persona facts 页 40 到 80 条，utterances 页 100 到 100 条；排序补 `id DESC`，避免同 `confidence`/`ts` 的行翻页重复或漏读。
- **`contentCharCount` 口径（P2-07）**：从 `[\p{L}\p{N}]` 收到 `\p{L}` 与 `\p{Nd}`。圈码 `①②③` 属于 `No`、罗马数字 `Ⅰ` 属于 `Nl`，都是装饰不是信息；`①①①①`、`²²²²`、`ⅠⅠⅠⅠ` 现在过不了门。
- **fact subject 契约（A-01 / P1-4）**：文档写三条都校内容字符，代码只 `if (!subject)` 校非空，`subject:'★★'` 能入库并渲染成 `- ★★ · 是：容器`。现在 subject 也要求 ≥1 个内容字符；存量符号 subject 行不进画像、不删数据。危害按实测收窄：它能入库、能进画像，但不是“永不进画像”。
- **install 文案（P2-10）**：`数据根目录` 在 `home` 缺失时回退 `plan.home` 再回退“未解析”，不再打印 `undefined`。

### 文档
- **契约统一（P2-01/09）**：DESIGN §6.24、REFERENCE 5.3、CHANGELOG 三处对 fact 三元组与最小信息量的表述对齐到实际校验；§6.24 标题补到 4.6.19。
- **benchmark 口径（P2-02/08）**：`BENCHMARKS.md` 分类表拆成“3.12.0 历史口径”与“4.6.18 复跑”两张并标版本；`bench/public-retrieval.mjs` 自己输出 `capturedAt`，归档 JSON 不再手工补 `codeVersion`/`capturedAt`。
- **证据补落（P1-3 / P2-03）**：`docs/evidence/4.6.18-vm.txt` 追加 VM 最终 HEAD 落证（`18080973`、`git status` 空），COMPLETION-4.6.18 §9 从“仍待补”改为“已覆盖”；`docs/evidence/4.6.17-context.txt` 追加 note#1315 只读 retention probe，同时把“仍可搜”收窄为“仍在库中（按 id）、单字查询不进 top-5”。
- **诊断日志（P2-13）**：`OMNI_PROFILE_DEBUG=1` 时 stderr 打 `[profile-scan] {pagesRead,rowsScanned,stopReason}`；默认静默。

### 测试
- 测试 **579/579**，本机全量 111.89s。E-02 从 1 条拆成 4 条参数化（59/60/61/200），新增 facts 40 条饥饿、符号 subject 拒绝、圈码/罗马数字拒绝、NUL 截断记录，共 7 条。

### 说明
- schema 仍 20，预算仍 1200，排序语义不变（只补 `id DESC` 兜底）。
- P2 #4（NUL 截断）前提不成立：SQLite 保留 NUL 字节，但读取与 `length()` 都在 NUL 处截断，模型永远看不到后半段。SQL 预筛仍删除，JS 过滤成为唯一口径。
- 分页 `OFFSET` 累计扫描（O(N²) 上界）与页间快照并发同根，明确排 4.7.0，本轮只把措辞改为“读页次数线性、扫描量随行号增长”。

## [4.6.18] — 2026-11-27

### 修复
- **内容字符只认字母与数字（P1-01）**：4.6.17 的 `contentCharCount` 只剥 `\s\p{P}\p{Z}`，零宽空格、ZWJ、emoji、`★★★★`、`￥￥￥￥` 这类 `Cf`/`So`/`Sc`/`Mn` 字符照样过门槛；生产探针把纯符号串植入后，画像前四行全是垃圾。现在只计 `[\p{L}\p{N}]`：`e` 加组合符算一个字母，`👨‍👩‍👧` 算零个。
- **门槛前移到取候选之前（P1-02）**：画像原先是 SQL `LIMIT 60` 取前 60 行、再在 JS 里过滤；60 条内容字符为 3 的 legacy 行（过写入门槛 2、过不了画像门槛 4）就能填满全部槽位，让真规则彻底消失（复核探针 `E02_REPRODUCED`）。现在改为分页扫描（每页 60、沿用 `importance DESC, ts DESC` 排序），逐页做 scope 可见性与 `profileEligibleNote` 过滤，凑够 60 条合格候选才进预算分配；persona 证据的 notes 同样分页到 40 条合格行。多读的不是整表，只是必要的页。
- **facts 三元组校验（P1-03）**：facts 豁免文字门槛的前提不成立——原实现只校验 subject，`relation` 默认 `is`、`object` 可以为空，于是渲染出 `- 空值实体 · is：` 并占预算。`memory_write` 的 fact 分支现在要求 `subject`/`relation`/`object` 都带内容字符；`profileFactLines` 对空 subject、空 object 或三元组总计不足 4 个内容字符的 legacy 行跳过渲染（老库不删数据，只是不进画像）。
- **错误文案单复数（P2-08）**：先算 `shortCount` 再拼串，避免同一行重复调用计数；`1 content character` 与 `n content characters` 分开，候选审批那条同样处理。

### 文档
- **生产复验落证（P1-04）**：不再只凭叙述。新增 `docs/evidence/4.6.17-context.txt`，含 `omni context` 全文、执行命令、生产库路径与 SHA-256、抓取时间；同时把 4.6.17 条目的表述收窄为“常驻画像没有 `- x` 条目；该 note 仍在库中（按 id 存在；单字查询不进 top-5）”，不再声称“同一命令前后对照”。
- **包数口径（P1-05 / P2-11 / P2-12）**：干净快照实测，4.6.17 发布提交 `7b8c0ad` 为 **220** 项、最终 HEAD `0dd49cd` 为 **222** 项；工作树 224 是多了两份未跟踪的 `docs/web-ui-preview-2026-11-21.*`（`npm pack` 会把未跟踪文件算进去）。`f9a2945c…` 明确为 `package.json` 的 SHA-256，不是“包哈希”；`171` 是 update-log 覆盖的提交数，与 `git rev-list --count HEAD` 是两个口径。
- **基准可证性（P2-03/04/05/06）**：`docs/BENCHMARKS.md` 的 LoCoMo 数字标明来自 3.12.0 基线并给归档 hash；`locomo10.json` 补完整 64 位 SHA-256；mem0/Zep 数字标注来源与日期，并写明不可跨 harness 比较；§6 拆成“已落地/待补”两栏。
- `docs/DESIGN.md` 版本行对齐 4.6.18，§6.24 补 P1-01/02/03 后的口径；`docs/REFERENCE.md` 的 `memory_write` 补 fact 必填与字符计数口径；`docs/COMPLETION-4.6.17-2026-11-27.md` 修正包数与证据文件清单；`docs/REMEDIATION-BACKLOG.md` 增 4.6.18 段。

### 测试
- 测试 **572/572**，本机全量 112.48s。新增 4 条回归：零宽/符号/emoji/组合符不计信息；60 条亚门槛行不挤掉真规则（复核 E-02 的正面复现）；fact 空 object/relation 拒绝且 legacy 空 object 行不渲染；候选 accept 拒绝短文本且候选不被标记完成。

### 说明
- schema 仍为 20，预算仍 1200，权重与排序不变；写入形状只多“拒绝”分支，没有新增字段。
- 复核中降级的两条（E-03 补候选采纳层回归、QA-03 云主机 reset 落证）按裁决处理：E-03 的 accept 拒绝用例本轮已补；QA-03 在 4.6.18 的 VM 证据里补 `git rev-parse HEAD`。
- 仍排 4.7.0 的代码类 P2：门禁规则三处复制（收拢到 `assertMinContent`）、TAP→evidence 的生成侧绑定与门禁重验。

## [4.6.17] — 2026-11-27

### 修复
- **最小信息量门禁（常驻画像被单字符垃圾占位）**：生产画像里出现一条 `x` 笔记（note#1315，旧版本写入），按 `importance DESC, ts DESC` 拿到一个常驻槽位，把真规则挤掉。现在两层拦截：`memory_write` 的 note/episode 与 `memory_amend` 要求 ≥2 个内容字符（空白与标点不计），不足抛 `text is too short`；候选审批 `memory_candidate accept` 同一门槛。画像侧再设 ≥4 个内容字符（`profileEligibleNote` 与 `personaEvidenceEligible`），已入库的垃圾也花不掉 1200 字符预算。facts 豁免（正文可由 subject/relation/object 派生）。被挡住的记录不删除，仍可 `memory_search`。
- 生产库复验（口径收窄，4.6.18 落证）：生产常驻画像里不再出现 `- x` 条目，预算回到真实规则（note#2136 画像预算口径）；note#1315 本身仍在库中（按 id 存在）；单字查询不把它排进 top-5，故不再声称“仍可搜”。逐字证据见 `docs/evidence/4.6.17-context.txt`（4.6.18 追加，非安装当时的原始输出）。

### 文档
- `docs/BENCHMARKS.md` 新增第 6 节“检索质量可证性路线（4.7.0 预置）”：把现有 LoCoMo 证据召回，升级为可对外比较的分层证据（检索层 + 答题层 + 回归门），并列明口径与成本。
- `docs/DESIGN.md` §6.24 补“最小信息量”契约；§5.1 与 `docs/REFERENCE.md` 的 `memory_write` 说明补 `text is too short`。
- `docs/REMEDIATION-BACKLOG.md` 新增 4.6.17 段与 4.7.0 检索证据条目。

### 测试
- 测试 **568/568**：新增 `test/min-content-gate-4.6.17.test.mjs` 3 条（写入拒绝、amend 拒绝、既有垃圾不进画像但仍可搜）；`property.test.mjs` 两处夹具从 `x` 改成有意义文本，恢复它们原本要测的 importance/scope 校验意图。

### 说明
- 不改 schema（仍为 20）、预算仍 1200、写入输入形状不变（只多一种拒绝）；被拒绝的调用会收到显式错误，不再静默落库。

## [4.6.16] — 2026-11-27

### 修复
- **循环内指针抢占短行额度（复核项 P1-01 / ENG-09）**：`addSection` 的预检在 4.6.15 已按全体条目取 min，但循环里仍按原序写 32 字指针，排在后面的短行被 `pointer:false` 淘汰（复现窗口 L=1146..1159，连续取值确定性复现）。现在写指针前先算“`used + 指针成本 + 剩余最便宜行成本 ≤ 1200`”，不满足就记 `pointer:false` 继续扫描；补 L=1151 窗口回归（有修复 8/8、去掉预留只此条失败）。

### 修正
- **`included` 可验证范围（复核项 P1-02）**：4.6.15 写成“HTTP 与 CLI `--json` 可验证”，实际 CLI 命令表没有 `memory_profile`，`omni context --json` 序列化的是 `memory_context`（只含 `text/hits/project/update`）。文档统一收窄为“完整字段只在 HTTP `POST /omni-memory/tool` 可验证；CLI 与 MCP 仅文本”，共 7 处；给 CLI 透传五字段属于扩 `memory_context` 公开形状，排 4.7.0。
- **包数口径**：4.6.14 完成报告里的 `238 → 208` 属误记，正确为 `238 → 210`（干净 HEAD）；4.6.15 发布提交为 214、最终 HEAD（含两份证据）为 216；4.6.16 干净 HEAD 为 218。README、CHANGELOG、两份完成报告与汇总统一加“干净 HEAD / 工作树”限定。
- **838 撤销时点**：统一为“自 4.6.14 起撤销”，4.6.15 报告不再写“4.6.15 撤销”。
- **VM SKIP 逐字**：4.6.15 汇总与完成报告用 `...` 省略了三行标题，改为完整原始行；`4.6.15-vm.txt` 的表头改标云主机路径与 reset commit `d1f9bd4`，不再误称“本机 TAP”。
- **4.6.14 快照勘误**：双 `## 6`、“四条契约”、`BACKLOG` 自述已改与文件不符，统一在该报告顶部加勘误段（不改历史快照正文）。
- **测试注释可核算**：两条回归注释里的 1166/26/34 与实测 1165/27/32 不符，改成按“标题 + 分隔符 + 正文”逐项列出的成本账。
- **DESIGN §5.1**：`memory_profile` 出参补 `picked/budgetUsed/included/omitted`，与 §6.24 和 `output.schema` 一致。

### 证据
- `docs/evidence/4.6.16.json`；单文件 `test/global-budget-4.6.12.test.mjs` 8/8。

### 测试
- 测试 **565/565**；本机全量 114.50s（同步 `package-lock.json` 后重跑；首版漏改 lock 由云主机复跑发现）。

### 说明
- 不改 schema（仍为 20）、预算仍 1200、输入签名不变；本轮无公开形状变化。
- 登记 4.7.0：`cachedProfile` 失败退避与 stack（ENG-11）、`omitted.items` 子字段声明（ENG-12）、烟测白名单显式 `SyntaxError → false` 断言（ENG-14）、MCP `structuredContent` 与 CLI 透传。

## [4.6.15] — 2026-11-27

### 修复
- **早退预检只看首条（P1-01）**：`addSection` 的整节预检改为对**全体条目**取最小成本（`min(正文, 指针)`），超长首条不再连带丢掉本可容纳的短条目；补“超长首条 + 可容纳短次条”与“整节连标题都打不开”两条回归用例。
- **facts 漏计 `- `（P2-03）**：`profileFactLines` 成本改为 `正文 + 3`（`- ` 两字符 + 分隔符），并在 `buildProfileText` 里预检“标题 + 第一条事实”，不再出现孤立 `相关事实：` 标题；`capProfileLines` 也会剥掉该孤立标题。
- **画像构建失败不静默（P2-07）**：`cachedProfile` 的 `catch` 记 `projectKey` 与错误到 stderr，并保留上一次可用文本，不再缓存空串。
- **`included` 声明对齐（P1-02）**：`output.schema` 补 `picked/budget/budgetUsed/included/omitted`；文档明确完整字段只在 HTTP `/omni-memory/tool` 可验证，CLI 与 MCP `tools/call` 仅文本（4.6.16 勘误：CLI 无 `memory_profile` 命令）。
- **烟测白名单可测（P2-04）**：抽出 `isPathLikeImportError()` 并加表驱动测试（5 个路径类错误码 + `Cannot find` 文案 + `TypeError` 不降级）。

### 证据
- `docs/evidence/4.6.15.json`；单文件 profile 用例 7/7、install-smoke 2/2（主路径 + 白名单断言）。

### 测试
- 测试 **564/564**；本机全量 113.96s。

### 说明
- 不改 schema（仍为 20）、预算仍 1200、输入签名不变；`memory_profile` **输出**新增 `included` 是本版唯一的公开形状变化。
- 包内容：`238 → 210`（4.6.14 干净 HEAD）；4.6.15 新增完成报告与证据后为 214。

## [4.6.14] — 2026-11-27

### 修复
- **整节不再静默丢弃（P1-01）**：`addSection` 的早退分支原先在“标题 + 首条正文”放不下时直接 `return`，整节 note 消失且 `omitted` 为空。现在按“标题 + 首条正文或指针”的较小成本预检：能放下标题就进正常循环（超长条留指针、记 `omitted`）；连指针都放不下时，逐条写 `{id,chars,pointer:false}` 再返回。补“最新超长笔记 + 两条短规则”回归用例。
- **facts 行同源问题（ENG-05）**：`profileFactLines` 改为计换行分隔符，超限改 `continue`，不再 `break` 掉后面的短事实。
- **`included` 可验证（ENG-03）**：`memory_profile` 返回 `included`（仍在屏幕上的 note id），与 `omitted` 对称。
- **烟测降级收窄（ENG-04）**：安装烟测只对路径/解析类导入错误（`ERR_MODULE_NOT_FOUND` 等）降级到 MCP；其它导入异常直接抛出，打包缺陷不再假绿。
- **包内容（Q4）**：`package.json` 排除 `复核报告-*`、`整改复核报告-*`、`全面体检报告-*`、`AUDIT-*`、`WEB-UI-*`、`RECHECK-*` 等过期内部报告；`npm pack` 238 → 210 files（4.6.14 干净 HEAD 实测）；4.6.15 因新增完成报告与证据为 214。

### 证据
- `docs/evidence/4.6.14.json`；边界用例按“标题 + 两条 396 字规则 + 指针行”分段断言 `budgetUsed`，不再依赖 id 位数写死 838。

### 测试
- `test/global-budget-4.6.12.test.mjs` 增“最新超长笔记不再丢整节”与 `capProfileLines` 直接单测（裁剪回调可达、孤立标题被剥离）；测试 **561/561**。

### 说明
- 不改 schema（仍为 20）、不调大 1200、不动检索权重、输入签名不变（`memory_profile` 输出新增 `included`）；`omitted` 契约收窄为“被裁的 note 条目”（facts/标题无 id，不入 `omitted`）。
- 4.6.13 的 `budgetUsed=838` 属历史无落证值（4.6.13 测试与 evidence 均无该数），已自 4.6.14 起撤销并改为分段求和断言。

## [4.6.13] — 2026-11-27

### 修复
- **预算按含换行算**：`capProfileLines`/`addLine` 成本改为 `line.length` 加前置换行，预检与最终 `join('\n')` 的结果一致，`budgetUsed === text.length`；条文合计 1199、拼接后 1202 的情况不再绕过预检。
- **被裁条目必上报**：`onTrim` 把每条被裁行写入 `omitted`（id/chars/pointer），`included` 按实际保留集过滤；指针放得下仍留 `note#id`，放不下则 `pointer:false`。
- **安装烟测不再吞断言**：`try` 只包动态导入，`mod` 断言在 `try` 外执行，数值检查改用 `Number.isFinite`，避免 `typeof NaN === 'number'` 放行。

### 证据
- `docs/evidence/4.6.13.json`；4.6.13 边界用例：3 条各 396 字的不同规则 → 渲染 2 条 + 1 指针，`omitted` 恰含最老一条且 `pointer:true`（该用例的 `budgetUsed` 随后续 id 位数变化，4.6.13 时的 838 无法复现）。

### 测试
- `test/global-budget-4.6.12.test.mjs` 增 1 条边界用例（换行计费 + `omitted` 上报），并把 `picked` 断言改为定值（包含指针行）；`test/install-smoke.test.mjs` 断言结构收紧。测试 **559/559**。

### 说明
- 不改 schema（仍为 20）、不调大 1200、不动公开工具签名；`picked` 语义仍为“`- ` 开头行数”，文档同步写明。

## [4.6.12] — 2026-11-27

### 修复
- **全局段不再被单条长规则饿死**：`buildProfileText` 在条目放不下时继续扫描（`continue`），短规则不再被前面的超长 note 连带丢弃；放不下的长 note 在额度内留 `- note#<id> 超长已省略（memory_search 取回）` 指针。facts 行同样改为跳过而非终止。
- **可观测**：`memory_profile` 新增 `budgetUsed` 与 `omitted`（id/chars/pointer），可直接看到保留了哪些、省略了哪些。
- **写入提示**：`memory_write` 在 `scope=global` 且文本 > 400 字时返回非阻断 `promptBudgetHint`，提示把细则放到 docs 或可检索 note。

### 证据
- `docs/evidence/4.6.12.json`；同库同排序模拟对照：旧行为 1 条/292 字符，新逻辑 6 条/1150 字符（4.6.12 安装后生产实测 `picked=3 / budgetUsed=598`，库已新增规则）。

### 测试
- 新增 `test/global-budget-4.6.12.test.mjs` 2 条：超长 note 之后的最老短规则仍保留且指针存在、`budgetUsed` 不越界、`omitted` 只含该长 note；长全局 note 带提示、短 note 不带。测试 **558/558**。

### 说明
- 不改 schema（仍为 20），不调大 1200 字符预算，不截断规则正文。
## [4.6.11] — 2026-11-27

### 测试
- 新增 `test/read-dream-routes-4.6.11.test.mjs`：真实 HTTP 适配器上的 dream replace/rollback 往返、二次 rollback（`not superseded`）、`note not found`、`noteId required`、GET 405 与 `scope=all`。
- 新增 `test/doctor-branches-4.6.11.test.mjs`：缺 package/数据目录/库、非法端口、垃圾字节库、空库缺表、可达但版本不符的服务、`strict` 判定。
- 新增 `test/dream-timer-dispose-4.6.11.test.mjs`：默认不建定时器；开启后 disposer 清除同一句柄。
- 测试 **556/556**；`doctor.mjs` 行覆盖 258→302/348，`read-routes.mjs` 1118→1150/1296。

### 证据
- `docs/evidence/4.6.11.json`、`docs/evidence/4.6.11-coverage.txt`：同树双跑 lcov 对照，`server.mjs` 两次均为 320/345 且行集合一致；`cli.mjs` 637/641 抖动如实记录。

### 说明
- 不改 schema（仍为 20），不动检索权重与 300ms 预算，不改产品代码路径；R-01 与 schema 21 仍放 4.7.0。

## [4.6.10] — 2026-11-27

### 变更
- **安装字节绑定到发布提交**：`install.mjs` 从签名 manifest 的 `commit` 读 `package.json` 与启动器（`git show <release>:<path>`），不再从 `HEAD` 读；读到的两份字节与 manifest 的 `packageJsonSha256`/`launcherSha256` 直比，不符即拒绝。`HEAD` 只用于「放不放行」的判定，不再决定「装哪个字节」。
- **`merge-base` 故障不再伪装成策略结论**：`describeHeadDelta()` 只在退出码 1 记 `not-a-descendant`，其它非零退出与异常统一记 `git-failed`。
- **输出文案纠正**：发布安装打印“安装对象仍取发布提交 `<sha8>`”与“manifest v2 Ed25519 + 发布提交对象 SHA-256（package.json 与启动器直比 manifest）”，与真实校验一致。
- **`GIT_BIN` 信任边界写清**：DESIGN §6.22 明确该变量可替换 git 可执行文件（v3.11.8 起既有），门禁不防这一层，但 manifest 哈希直比仍要求发布提交字节一致。

### 测试
- 新增 `test/release-delta-4.6.10.test.mjs` 5 条：`merge-base` 128 记 `git-failed`、退出码 1 记 `not-a-descendant`、HEAD 领先时安装字节仍来自发布提交、启动器哈希不符拒绝、`package.json` 哈希不符拒绝。
- `test/release-delta-4.6.9.test.mjs` 第 5 条改名为“空提交参数被拒绝”，并补 `allowed === false` 断言。
- 测试 **550/550**。

## [4.6.9] — 2026-11-27

### 变更
- **安装校验放行「docs-only 后代」**：`npm run setup` 过去硬要求 `HEAD == 发布提交`，文档提交一多就必须先 `git checkout <tag>`。现在只要发布提交是 HEAD 的祖先、且 `git diff --name-only <release>..HEAD` 的变更全在 `docs/` 下，就按 HEAD 落盘字节安装（差异只含 `docs/`，与发布提交字节等价），并在输出里标出“领先 N 个 docs-only 提交”；签名 manifest 的哈希仍只校验发布提交对象。任一非 `docs/` 路径（包括把文档移出 `docs/` 的改名）依旧拒绝，报错带首个越界路径与原因码（`non-doc-change` / `not-a-descendant` / `empty-diff` / `missing-commit` / `git-failed`）。判定逻辑抽到 `scripts/release-delta.mjs`，安装脚本只做调用。

### 测试
- 新增 `test/release-delta-4.6.9.test.mjs` 5 条：同提交放行、docs-only 放行并计数、源码改动拒绝、文档移出 `docs/` 拒绝、缺提交参数拒绝。
- `test/entry-diagnostics-4.6.8.test.mjs` 的恒真断言（`length >= 0`）改为“prompt 必须渲染非空内容”。

## [4.6.8] — 2026-11-27

### 修复
- **`routeState` 诊断恒为 `pending`**：路由挂载状态从声明后从未被更新，prompt 诊断里的 `routes` 永远报 `pending`。现在挂载成功写 `mounted`（带 `count`、`at`），失败写 `failed` 后照旧抛错；新增导出 `routeStateSnapshot()` 供测试只读观测。
- **CLI `project init` 在只读目标上抛栈**：目标不可写（如盘根）时 `mkdirSync` 抛 `EPERM` 直接崩溃、退出 1；现在输出 `无法写入 <file>：<msg>` 并退出 2。
- **MCP dispatch 错误回显**：失败帧只回固定 internal error，内部文本仅写本地日志，不再把内部路径带回客户端。
- **`omni context --json` 被忽略**：空库时 `--json` 仍打印散文，脚本无法解析；现在返回工具原值 JSON。

### 新增
- **测试文件**：`test/mcp-dispatch-error-4.6.8.test.mjs`（dispatch 失败帧带 id 回 `-32604`、不带 id 只记日志）、`test/entry-diagnostics-4.6.8.test.mjs`（`routes`/`at`/`chars`/`auto` 诊断与 dream 租约门）、`test/cli-project-search-4.6.8.test.mjs`（`index`/`project search`/`context`/`impact`/`sync`/`status`/`init` 与 `write`/`search`/`ingest`/`candidates` 主链路），共 13 条。
- `test/fixtures/mcp-stdio-harness.mjs` 增加 `explode` 工具，作为唯一能到达 dispatch 失败分支的路径。
- `test/prompt-and-dream-4.6.7.test.mjs` 的 `routes` 断言由近似恒真改为三态枚举，并补 `at`/`auto` 断言。

### 变更
- 不改 schema（仍为 20），不改检索权重，不调整 ADR-020 的 300ms 预算。

### 测试
- **540/540**，0 fail、0 skip；全量串行约 95s。
- 覆盖率（本地 lcov）：`hosts/cli.mjs` 行 61.31% → **74.28%**（641/863）；`index.js` 并集 **95.99%**（599/624）；`hosts/mcp/server.mjs` 180-226 段 **47/47**。

## [4.6.7] — 2026-11-26

### 新增
- **入口层补测**：按 `docs/COVERAGE-REVIEW-2026-11-26.md` 的 P0 清单，补齐 `readJsonBody` 严格矩阵（超限 413、非法 JSON、非对象、空体、流不可读）、prompt 注入预算裁剪与争议过滤、`OMNI_DREAM_INTERVAL_MS` 定时租约、CLI `project` 族与 `rules` 写盘/预览、MCP stdio 帧处理与 `bin.mjs` spawn 冒烟。
- **测试文件**：`test/entry-body-4.6.7.test.mjs`、`test/prompt-and-dream-4.6.7.test.mjs`、`test/cli-project-rules-4.6.7.test.mjs`、`test/mcp-stdio-4.6.7.test.mjs`（含 `test/fixtures/mcp-stdio-harness.mjs`），共 33 条。

### 变更
- `index.js` 的 `readJsonBody` 改为导出，仅用于单测；行为、默认值与错误码不变。
- 不改 schema（仍为 20），不改检索权重，不调整 ADR-020 的 300ms 预算。

### 测试
- **527/527**，0 fail、0 skip；全量串行约 106s。

## [4.6.6] — 2026-11-26

### 修复
- **p95 并发假失败**：`npm test` 加 `--test-concurrency=1`，让 ADR-020 的墙钟 p95 在无争用环境测量；300ms 预算不变，10k/100k 稳定通过。
- **测试耗时**：全量从约 30s 增加到约 99s，属于测试调度修正，不是产品性能降级。

### 测试
- **494/494**，0 fail、0 skip；schema 仍为 20，无数据迁移。

## [4.6.5] — 2026-11-26

### 修复
- **报告数字无出处**：新增 `scripts/tap-evidence.mjs`，把 TAP 的汇总、`# duration_ms`、ADR 诊断行、1000 文件索引和快照时间沉淀到 `docs/evidence/<version>.json`；`check-docs` 拒绝完成报告引用与证据文件不一致的手抄数字。
- **`--tap` 回退**：显式指定 TAP 路径但文件不存在时立即报 `TAP file missing`，不再静默回退到声明数。
- **误导诊断**：TAP 摘要不完整时只报 `TAP summary is complete`，不再附带“0 failure(s)”。
- **语义门回归**：抽出 `lib/design-contract.mjs`，新增旧措辞拒绝、当前措辞放行的自动化断言。

### 测试
- 新增 2 条门禁回归，总数 **494**；schema 仍为 20，无数据迁移。

## [4.6.4] — 2026-11-26

### 修复
- **DESIGN 口径自相矛盾**：测试钩子段落改为“`NODE_TEST_CONTEXT` 为 `child` / `child-vN` 时生效”，与 6.16 的收紧口径一致；`check-docs` 新增语义校验，旧的“存在时生效”表述会直接失败。
- **截断 TAP 回退**：`.test-results.tap` 存在但缺 `# tests` 时，`check-docs` 不再回退到声明数，直接 fail-closed；新增 `--tap <path>` 便于用快照做回归。
- **报告数字失真**：4.6.3 完成报告的 `约 30.2s` 改为 TAP 快照的 30.63s；1000 文件索引的 `925/883/2000` 改回同一份 TAP 的 `9445/6229/18890`，并标注快照时间与并发复跑的 484/486。

### 测试
- 新增 `test/gates-4.6.4.test.mjs` 6 条负向回归：完整摘要放行、重复 `# tests`、plan 不等于 `# tests`、多个 plan、缺 `# tests`、TAP 低于声明数。
- 用例总数 **492**；schema 仍为 20，无数据迁移。

## [4.6.3] — 2026-11-26

### 修复
- **漏跑检测回归**：`check-docs` 在 TAP 存在时新增 `# tests >= 声明数` 下界；测试文件因 glob、语法或加载失败没被 runner 发现时，计数变小会失败，不能再用 `fail=0` 放行。
- **TAP 摘要可拼接**：`check-test-results` 拒绝重复的 `# tests` / `# pass` / `# fail` / `# cancelled` 标签，并要求全文件只有一个 `1..N` plan 且与 `# tests` 一致；复现的“前后两段摘要”绕过已关闭。
- **缺文档抛栈**：`check-docs` 遇到缺失的必需文档时输出 `missing required doc: <path>` 并退出，不再抛出未捕获的 `ENOENT`。

### 变更
- **测试钩子防误设**：`testModeEnabled()` 的 `NODE_TEST_CONTEXT` 收紧为 `child` / `child-vN`，任意非空字符串不再生效；文档明确该门只防部署误设，不是抗篡改安全边界。
- **平台条件**：`property-scope-alias` 改用被测语义变量 `platform` 判断大小写别名差异，修正 macOS 上按 Linux 语义误跑的问题。

### 测试
- 保持 **486/486**；新增 TAP 重复摘要与 plan 不一致的负向实测，测试模式任意字符串不再放行。schema 仍为 20，无数据迁移。

## [4.6.2] — 2026-11-26

### 安全
- **插件侧无 Host fail-closed**：`lib/read-routes.mjs` 不再对缺失 `Host` 的请求放行；缺失或不可信 Host 一律 403，与 standalone `hosts/http/server.mjs` 对齐。所有测试请求显式注入 Host，新增插件路由与原始 HTTP 两层回归。
- **测试钩子二道门**：`OMNI_TEST_MODE=1` 之外还要求 `NODE_TEST_CONTEXT`（仅 `node --test` 及其子进程存在），避免部署侧误设单个变量就替换签名公钥、keyId 或 git 源。

### 变更
- **规则文本统一**：stdio `hosts/mcp/bin.mjs` 与 HTTP `hosts/http/server.mjs` 的 `initialize.instructions` 改为完整 `RULES_TEXT`，与 `prompts/get`、`resources/read`、`memory_rules` 同文；不再维护摘要副本。
- **测试真值门**：`npm test` 输出 spec + TAP，新增 `scripts/check-test-results.mjs`，`npm run verify` 校验真实 `# pass` / `# fail` / `# cancelled`，不再用源码 `test(` 计数代替运行结果；全量超时改为 120s。
- **测试可移植性**：项目路径用例改用 `projectCwd()` 生成 OS 临时目录，消除 Linux 上合成 `C:\...` 落入仓库并误取 `.omni-project` 的问题；`schtasks` 不可用时明确 skip；1000 文件 warm sync 改为「2s 或 2×cold」的相对预算并输出诊断。

### 文档
- README 规则通道改为「五条入口共享同一份 `RULES_TEXT`」；REFERENCE 补 REST `/search` 的 `limit` 默认 30 / 上限 60 与 persona `clear` 仅 HTTP 管理面；DESIGN/CHANGELOG 修正 `OMNI_TEST_UPDATE_PUBLIC_KEY_FILE` 变量名。
- `scripts/check-docs.mjs` 增加 HOST-ADAPTERS、REFERENCE、OpenAPI path 数、规则口径、persona 归属、REST limit 与旧变量名校验。
- `docs/COMPLETION-4.6.2-2026-11-26.md` 记录复核结论、改动、测试证据与未采纳项。不改 schema（仍为 20）。

### 测试
- 新增插件侧缺失 Host 403、原始 HTTP 缺失 Host 拒绝、stdio/HTTP instructions 同文、测试模式二道门等用例。
- 完整 `npm test` **486/486** 通过；TAP `# tests 486`、`# pass 486`、`# fail 0`、`# cancelled 0`。

## [4.6.1] — 2026-11-26

### 安全
- **只读 HTTP 路由补 Host 校验**：`/omni-memory/*` 所有只读路由在 loopback 之外增加 Host 校验，伪造 Host 读 `/export`、`/search`、`/status` 返回带 `error` 的 403；`/export` 限定 GET，POST 返回 405。
- **共享信任守卫**：`isLoopback`、可信 Host、Host 解析、同源与写操作判定收拢到 `hosts/shared/http-guard.mjs`，`index.js`、`hosts/http/server.mjs`、`lib/read-routes.mjs` 共用；服务级守卫拒绝缺失 Host，路由层拒绝存在但不可信的值。
- **HTTP `/tool` 落层**：省略 `arguments.scope` 时使用服务启动时解析出的项目/会话 scope，不再默认落 global；显式 `scope` 仍优先。
- **参数边界**：`project_search` 及四个项目查询函数把 `limit` 钳到 1..上限的有限整数，负数/0/非数回退默认，超大值钳到上限。
- **可观测性**：跨 scope 审计失败写 stderr，只记错误消息，不打印查询正文；写入不因审计失败回滚。
- **测试钩子门**：`OMNI_TEST_GIT_FETCH_URL`、`OMNI_TEST_UPDATE_PUBLIC_KEY_FILE` 等仅在 `OMNI_TEST_MODE=1` 时生效；生产环境遇到 `OMNI_TEST_*` 只告警并忽略。

### 修复
- `scripts/install.mjs` 的 `--key=value` 按第一个 `=` 切分，值里再含 `=` 不再丢后半段。
- `hosts/cli.mjs` 删除重复 `case 'index'`；`scripts/verify-release.mjs` 不再把 HTTP 响应体前 160 字符拼进错误。
- 新增 `npm run verify`（`npm test && npm run check`），作为发布前真值门。

### 文档
- `docs/HOST-ADAPTERS.md` 同步 4.6.1 / 30 工具 / 26 路由 / OpenAPI 15 path；当时把“五通道同一份文本”改为“三条读取通道共享 RULES_TEXT，instructions 为接入摘要”，4.6.2 已统一为完整同文。
- README、DESIGN（FR-48、§6.15）、REFERENCE、CHANGELOG 同步 4.6.1；`docs/REMEDIATION-BACKLOG.md` 固化延后与不采纳项。
- 不改 schema（仍为 20）。

### 测试
- 新增 `test/remediation-4.6.1.test.mjs` 3 项：Host 守卫、loopback 判定、审计失败告警。
- 扩展 `test/http-security.test.mjs` 2 项：伪造 Host 读 `/export`/`/search`/`/status` 403、POST `/export` 405。
- 扩展 `test/http-lifecycle.test.mjs` 1 项：HTTP `/tool` 写项目层、默认搜索可见、显式 global 不可见。
- 扩展 `test/project-index.test.mjs` 1 项：负数/超大/非数 limit 钳制。
- 完整 `npm test` **483/483** 通过（原 476 + 新增 7）。

## [4.6.0] — 2026-11-26

### 变更
- **项目代码索引**：schema 升到 20，新增 `code_files`、`code_symbols`、`code_apis`、`code_modules`、`code_edges` 五张派生表。只存路径、行号、签名、短摘要、`sourceRef` 与 `sha256`，**不存源码正文**；索引是可重建缓存，源码始终是权威。
- **一条命令建立/增量重建**：`omni index [--dir] [--scope] [--full] [--no-ctags] [--json]`；按 manifest/顶层源目录发现模块，monorepo 子包各自成模块；变更文件只替换自己的符号/API/出边，删除文件清理对应行，不误删其他文件指向它的入边。
- **漂移检测**：先比 `mtime_ms + bytes`，相同且已知 sha 时仍重读比对 sha，捕获“内容变了但 stat 未变”；查询时按当前文件 stamp 标 `stale`/`missing`。
- **适配器**：JS/TS 导出、函数、类、方法、导入、Express/Koa/Fastify、`route({method,url})`、装饰器、Next.js `app/**/route.ts` 与 `pages/api/**`；OpenAPI/Swagger JSON+YAML；GraphQL SDL；Python/Go/Rust/Java/Kotlin/C#/PHP/Ruby/GDScript/Lua/Swift/Dart 走 generic，可选 universal-ctags JSON 增强。
- **查询面**：5 个 `project_*` MCP 工具（`project_sync` / `project_search` / `project_context` / `project_status` / `project_impact`）、5 条 `/omni-memory/project/*` HTTP 路由、CLI `omni project status|search|context|impact|sync`、`/project` 页面。结果带 `path`、`line`、`sha`、`stale`、`sourceRef`；`project_impact` 走反向静态 import BFS，并附模块 tests 边与直接 import 的测试文件。
- **与记忆合并**：`memory_context` 命中项目引用时追加有预算的项目包（`min(900, 1800)`）；显式项目 scope 的 `buildMemoryPacket` 追加项目包（约 45% 预算，上限 1000）。每条带 `sourceRef`、行号、`sha`、`stale`；空结果分支返回 `project:null`。
- **OpenAPI 与文档**：`HOST_OPENAPI` 补齐 5 条 project path（共 15 条 path）；README、REFERENCE、DESIGN、ADR-032、CHANGELOG 同步到 4.6.0。

### 测试
- 新增 `test/project-index.test.mjs` 24 项：五表 schema、JS/TS/OpenAPI JSON+YAML/GraphQL/generic/ctags、增量、删除清理、sha 漂移、全量重建、不存正文、精确查询、上下文预算、影响面、monorepo、stale/missing、1,000 文件性能。
- 1,000 文件（1,001 含 package.json）专项：冷索引 <1s（验收上限 30s），热增量 `parsed=0` 且 <2s，40 次精确查询 p95 <50ms。
- 完整 `npm test` **476/476** 通过（原 452 + 新增 24）；路由 26 条、内核工具 28 个、MCP 工具 30 个。

## [4.5.1] — 2026-11-26

### 变更
- **hashed 向量孤儿清理**：新增 `pruneHashedVectors()`，只在启动时删除 owner 已删除/已 supersede 的 `vectors` 行，活跃行继续作为零配置兜底；新增 `hashed_gc_version` 标记，成功后才落标记。
- **画像域独立成模块**：`persona/profile/packet/openapi` 从 `index.js` 搬到 `lib/profile.mjs`（~640 行）；`index.js` 进一步从 1,231 行降到 **678 行**，只保留会话捕获、HTTP 安全壳、`attachSession` 与 `apply`。
- 不改 schema（仍为 19）、不改工具/HTTP 协议。

### 测试
- 新增 `test/hashed-gc.test.mjs`：孤儿向量删除、活跃向量保留。完整 `npm test` **452/452** 通过。

## [4.5.0] — 2026-11-25

### 变更
- **`index.js` 从 8,721 行降到 1,231 行**：只保留模块组装、公开导出、会话捕获与 `apply(ctx)`；核心按域拆到 `lib/store.mjs`（~3,300 行，SQLite/schema/迁移/向量/备份/候选）、`lib/search.mjs`（~1,500 行，词面/语义/图/RRF/dream）、`lib/tool-definitions.mjs`（~1,350 行，工具定义）、`lib/read-routes.mjs`（~1,130 行，HTTP 路由）。
- **运行时依赖注入，不反向 import `index.js`**：各模块用 `bindStoreRuntime()` / `bindSearchRuntime()` / `bindToolRuntime()` / `bindRouteRuntime()` 接收宿主函数与可变状态 getter，模块图保持无环；`store`、`lastInjection`、`lastSearchProfile`、`lastJudge`、`vectorDropped` 等仍走实时绑定，不拍启动快照。
- **`configureStore(home)` 支持同进程多 home**：ESM 缓存会复用模块，新宿主重新求值 `index.js` 时显式重置 `DB_FILE`、备份目录、workspace 缓存、SQLite 单例与检索缓存；`closeStore()` 在宿主 dispose 时关闭句柄，顺序启动的 HTTP 实例可安全接管同一库。
- **不改 schema、不改工具/HTTP 协议**：`SCHEMA_VERSION` 仍为 19；23 个工具与 21 条路由的名称、参数、返回结构不变。

### 测试
- 完整 `npm test` **451/451** 通过；`node --check` 覆盖 `index.js` 与四个新模块；黄金集 `semantic-first` MRR **0.958**、recall **1.0**，与 4.4.0 持平。
- 回归覆盖：工具注册、候选审阅/巩固、备份导入导出、HTTP 生命周期顺序重启、`/overview` 聚合、语义回填与锁超时。


## [4.4.0] — 2026-11-25

### 变更
- **双向量收敛为“语义为主、hashed 兜底”**：`runSearch` 先跑词面召回，再将词面候选交给内置语义；语义有结果时不再融合 hashed `vectors`，语义不可用、失败或空结果时 hashed 才接手。语义不再排在 hashed 之后，也不再被 `OMNI_DISABLE_VECTOR` 连带关闭。
- **新增诊断开关 `OMNI_DISABLE_HASHED=1`**：只关闭 hashed `vectors`，保留本地语义，用于分离测量两路质量；`OMNI_DISABLE_VECTOR=1` 仍按历史行为同时关闭两路。
- **hashed 写入不变**：CLI 零配置且本地语义模型缺失时，hashed 仍是唯一向量召回；本版不删除 `vectors` 表，也不清理现有 5 MiB，避免默认召回从 0.927 掉回 0.776。
- **修掉版本硬编码测试**：`open-source.test.mjs` 改为校验 semver 格式并与 `package-lock.json` 一致，不再每版手改。

### 测试
- 黄金集新增“仅语义无 hashed”模式：词面 **0.776** → hashed **0.927** → 仅语义 **0.958** → 语义优先 **0.958**（旧双路 0.979，recall 仍 1.0）。完整 `npm test` **451/451** 通过。

## [4.3.3] — 2026-11-25

### 变更
- **`notes_fts` 改为 external-content 索引**：schema 升到 19，`notes_fts` 使用 `content='notes'`、`content_rowid='id'`，不再另存 `notes_fts_content` 正文副本。迁移只索引 `deleted_at IS NULL AND superseded_by IS NULL` 的笔记，保留 trigram 分词器；生产库 `VACUUM` 实测 29,462,528 → 27,475,968 bytes（约 −1.9 MiB）。
- **6 个 trigger 接管 note FTS 同步**：插入写索引；正文更新删旧写新；supersede / tombstone 删旧索引；恢复 active 时重新写入；物理删除按旧正文执行 external-content `'delete'`。通用 `reindexRow()` / `dropDerivedRows()` 跳过 note FTS，禁止再手写 `DELETE WHERE rowid`。
- **启动回填跳过 external notes**：`backfillFts()` 在 external 模式下不再写 `notes_fts`，避免与 trigger 重复插入。

### 测试
- external-content 的 `SELECT COUNT(*) WHERE rowid` 会通过 content 表返回源行，不能证明索引已删；回归测试改为验证旧文本不再命中旧 id，并让 100k 性能 seed 在 external 模式下只插 `notes`。完整 `npm test` **451/451** 通过，黄金集 recall **1.0** / MRR **0.979**。

## [4.3.2] — 2026-11-25

### 变更
- **bigram 索引改为 `WITHOUT ROWID`**：主键改为 `(gram, layer, owner_id)`，正好匹配两字中文查询的访问顺序；删除路径保留 `bigrams_owner(layer, owner_id, gram)` 覆盖索引。旧表原先同时存 hidden rowid、复合主键索引和 `(gram,layer,owner_id)` 索引，同一份 gram 实际存三遍。迁移后生产备份 `VACUUM` 实测 31.3 MiB → 26.1 MiB，两字查询召回不变。
- **star-map 内联脚本外置**：1,166 行主脚本从 `star-map.html` 移到 `hosts/http/web/star-map.js`，`npm run check` 的 `node --check` 门禁从 56 个文件扩到 57 个，语法错误不再只能靠浏览器发现。
- **前端公共函数收敛**：新增 `hosts/http/web/base.js`，统一 `$`、`fmt`、`setText`、`ago`、`showError`、`getJson`；`hub.js` / `mobile.js` 删除重复实现，`hub.html` / `m.html` 先加载 `base.js`。

### 测试
- 新增 v18 bigram schema 与两字召回回归；迁移备份文件名断言改为跟随 `SCHEMA_VERSION`；完整 `npm test` **451/451** 通过。

### 范围
- 本补丁不包含 P2-3 `index.js` 拆分、P2-5 双向量收敛；P3-9 `notes_fts` external-content 试做时发现手写 DELETE 会破坏外部内容索引，已回退，留待带 trigger 的独立改造。

## [4.3.1] — 2026-11-25

### 修复
- **`memory_write` 校验 `kind` 白名单**：只接受 `note` / `fact` / `episode`；未知值直接报错，不再静默降级为 note。CLI `write` 同样输出一行错误并退出 2。
- **`memory_context` 读路径不再等待版本探针**：只读取 `omni-version-check.json` 的缓存结果；缓存缺失或过期时不发网络请求。CLI `context` 在 `OMNI_VERSION_CHECK_TTL_MS=1` 下仍为 **142ms**，旧路径为 0.5–2.5s。HTTP `/packet` 仍保留实际刷新。
- **CLI 布尔 flag 不再吞掉后面的关键词**：`--semantic`、`--json`、`--rerank`、`--apply` 等已知布尔 flag 不消费下一个 token；`--semantic 记忆` 现在等价于 `--semantic -- 记忆`。
- **HTTP 空查询回填请求 scope**：`q=&scope=global` 返回 `scope:"global"`，不再固定为 `all`。
- **CLI 工具参数错误统一一行提示 + 退出 2**：覆盖 `search`、`write`、`forget`、`feedback`、`report`、`candidates`、`candidate`、`consolidate`、`ingest`、`context`。

### 测试
- `npm test` 加 `--test-timeout=60000`，把并行跑测试时的挂起变成明确失败；完整套件 **450/450** 通过。

## [4.3.0] — 2026-11-25

### 性能
- **CLI 默认不再冷加载语义模型**：`context` / `search` 默认走词法 + hashed 向量；`--semantic` 或 `OMNI_CLI_SEMANTIC=1` 才加载 37.5 MiB 的本地 bge-small-zh。实测同一查询：`search` 默认 **139ms**、`--semantic` **478ms**；`context` 默认 **144ms**、`--semantic` **467ms**。MCP / HTTP 常驻进程保持默认启用本地语义。
- **搜索返回结构单一构造点**：`buildSearchResult()` 统一 `total` / `returned` / `offset` / `truncated` / `scope` / `hits`，MCP 空结果、MCP 正常结果与 HTTP 路由不再各写一份。

### 修复
- **CLI 参数错误不再抛 stacktrace**：`omni search --limit 99` 现在输出一行 `limit must be a number between 1 and 30`，退出码 2；`0` 仍是“无命中”，`1` 仍是内部失败。

### 测试
- 新增 CLI 参数错误退出码/单行输出回归；完整 `npm test` **447/447** 通过。

## [4.2.1] — 2026-11-25

### 修复
- **CLI 默认项目解析不再落回 chat cwd**：未给 `--dir`、未设置 `OMNI_PROJECT_DIR` 时，先向上查找 `.omni-project` / `.omni/project.json`；找不到则回落到 CLI 所在仓库根。从聊天目录执行 `omni search` 现在落到 `proj:全息记忆#30534c`，不再落到 `proj:new-chat#5af3cd`。
- **HTTP 搜索返回分页元数据**：`/omni-memory/search` 补充 `total`、`returned`、`offset`、`truncated`，与 MCP / CLI 的成功搜索返回口径一致；空查询也返回完整零值。

### 测试
- 新增 CLI 外部 cwd 默认解析回归、HTTP 搜索元数据回归；完整 `npm test` **446/446** 通过。

## [4.2.0] — 2026-11-25

### 修复
- **项目身份不再靠路径哈希赌运气**：仓库根 `.omni-project` 可声明稳定 `key` / `name`；`projectShow`、CLI 与写入统一优先读它。同仓库从任意盘符或大小写路径进入，都会落到同一个 `proj:全息记忆#30534c`；没有文件的旧仓库仍走路径哈希，并提供 `omni project init` 生成。
- **CLI `--dir` 硬绑定项目层**：`write` / `ingest` / `candidates` / `consolidate` 在给了 `--dir` 且没有 `--scope` 时强制 `scope=project`，分类器不再把“偏好/规则”这类字样误判成 global；全局规则必须显式 `--scope global`。
- **画像与领域知识分层**：`buildProfileText` 过滤 `专业知识/`、知识库、测试/审计/部署报告和工具清单，只保留用户规则与项目结论；`personaEvidence` 用独立过滤，避免技术碎片进入人设。新增 `omni kb-migrate`（默认 dry-run，`--apply` 才迁移），把 1,208 条知识库笔记从 global 移到 `proj:专业知识#967a81`。
- **搜索输出可用**：`memory_search` 返回完整 `text`、`snippet`、`matchedTerms`、`score`、`why`、`total` / `returned` / `offset` / `truncated`；CLI 支持 `--json` 与 `--offset`，不再每条硬截 400 字；命中按新旧加权，旧版本结论标记 `staleVersion`。
- **待审与版本新鲜度口径**：`/overview` 新增 `pendingBreakdown`（争议笔记/争议事实/候选/被替代/过期事实）与 `coverage`（转录、事实、图谱、召回、来源覆盖率）；`/hub` 的待处理数改用单一 `pending`，不再重复累加候选与争议。

### 测试
- 新增 CLI 项目身份、画像过滤、搜索输出、旧版本标记、kb 迁移与 overview 口径用例；完整 `npm test` **444/444** 通过；`npm run check` 通过（444 tests、23 core / 25 MCP、21 routes、31 ADRs、version 4.2.0、syntax 56 files）。

## [4.1.1] — 2026-11-24

### 界面
- **手机端读数从三列统计条改为一行档案读数**：`/m` 顶部不再放“大数字三列”，改成 `活跃条数 · 健康度 · 工具数` 的单行排版；继续使用同一套墨色底稿语言，进一步去掉视频里的“状态三指标”观感。只改排版，数据来源与只读边界不变。

### 测试
- 完整 `npm test` **438/438** 通过；`npm run check` 通过（438 tests、23 core / 25 MCP、21 routes、31 ADRs、version 4.1.1、syntax 56 files）。

## [4.1.0] — 2026-11-24

### 界面
- **`/hub` 从六卡总览改为本机记忆档案索引**：去掉等宽六卡、英文 kicker 与“中枢”式模块叙事，改成墨色底稿页面：衬线大标题、真实运行状态卡、01–06 横向索引行（记忆库 / 检索 / 关系图 / 项目 / 接入 / 状态）、最近归档与底稿宣言。数据绑定仍是 `/omni-memory/overview` 与 `/health`，没有示例数字。
- **`/m` 从星空 hero + 统计卡改为手机端纸质底稿**：同一套墨色、琥珀和衬线字体语言；顶部本机档案头、竖排 hero、三段统计、下划线搜索、可展开的归档条目、底部三栏导航。继续只读，不新增手机写入口。
- **`/hub` 不再复用 `dashboard.css`**：不再继承深色星空变量、topbar 与点阵背景，避免与视频里的六卡/星空界面语言继续同形；`/m` 的 `mobile.css` 同步重写。
- **`/star-map.html` 不动**：星图在 `9d6794a` 已存在，早于本次参考视频，不算本轮照搬对象。

### 文档
- README 首屏、截图说明与版本示例同步；`docs/DESIGN.md` FR-45 改为“非等宽档案索引 + 纸质底稿式手机端”；`docs/REFERENCE.md` 同步 `/hub`、`/m` 的入口说明。
- 重新生成 `docs/images/hub.png`、`docs/images/hub-full.png`、`docs/images/mobile.png`，全部来自本机真实 7788 数据。

### 测试
- 完整 `npm test` **438/438** 通过；`npm run check` 通过（438 tests、23 core / 25 MCP、21 routes、31 ADRs、version 4.1.0、syntax 56 files）。

## [4.0.1] — 2026-11-24

### 修复
- **Node 路径变化后启动器拒绝停旧监听**：Windows 启动器原先要求旧监听进程的 node.exe 绝对路径与当前侧车配置完全一致；升级 Node 后旧进程仍在跑，`npm run setup` 会报 “port 7788 is held by a non-omni process”，服务停留在旧版本。`IsOmniNode` 现在接受任意 `node.exe` / `node`，只要命令行同时匹配 `hosts\cli.mjs serve --port <当前端口>`；不再依赖 Node 安装路径。
- 重新可复现构建启动器，SHA-256 从 `fd7dfa64…` 更新为 `d7ba3e76…`；`package.json.omni.launcher.sha256` 同步。`check-launcher` 重建一致。

### 测试
- 完整 `npm test` **438/438** 通过；`npm run check` 通过（438 tests、23 core / 25 MCP、21 routes、31 ADRs、version 4.0.1、syntax 56 files）。
- v4.0.1 Release 清单与启动器 SHA-256 复验一致。

## [4.0.0] — 2026-11-24

### 许可与治理
- **许可证切换为 AGPL-3.0-only**：`LICENSE` 替换为 GNU AGPL v3 官方全文；`package.json` 的 `license` 改为 `AGPL-3.0-only`；52 个源码/文档文件的 SPDX 头从 `LicenseRef-Omni-Memory-Personal-Use-1.1` 迁移为 `AGPL-3.0-only`，删除 NonCommercial 限制行。
- **商业例外模型**：`LICENSING.md` 重写为“AGPL 自由商用 + 闭源/闭源 SaaS 商业例外”；`ATTRIBUTION.md` 改为 AGPL 合规署名；Issue 模板改为“商业例外申请”；README 许可证段与 badge 同步。
- **治理文件**：新增 `CONTRIBUTING.md`（DCO、测试门禁、提交规范）、`SECURITY.md`（私密报告、响应时限、范围）、`CODE_OF_CONDUCT.md`（Contributor Covenant 2.1 改编）、`GOVERNANCE.md`（维护者、ADR、发布、签名密钥、商业例外）。

### 可信首次安装
- **`npm run setup` 改为发布验签路径**：新增 `--require-release`，先调用 `scripts/verify-release.mjs` 验证官方 Release 的 Ed25519 清单、tag/version/commit，再要求当前 `HEAD` 等于签名 commit、工作树没有未提交的跟踪文件，最后才安装启动器与计划任务。任何一步不符在写文件前失败。
- **保留开发入口**：`npm run setup:dev` 只校验同提交 `package.json` 的启动器 SHA-256；`npm run setup:dry:release` 只验证与打印计划；`install-launcher.mjs` 返回 `launcherIntegrity: "release-manifest-v2"` / `releaseSignatureVerified: true`，不再把本地哈希安装标成签名安装。
- **文档**：新增 `docs/INSTALL-RELEASE.md`，写清两条路径、9 步校验顺序、防什么/不防什么、镜像与离线边界；`docs/QUICKSTART.md` 给出 5 分钟源码路径与官方安装路径。

### 公共 QA 与上手
- **`npm run demo`**：`scripts/demo.mjs` 在临时目录启动隔离库，写入 note + fact 并召回，不碰真实 `~/.dsh`。
- **`npm run qa`**：`scripts/qa.mjs` 跑黄金集与 120 例质量套件，支持 `--json`；`docs/PUBLIC-QA.md` 记录 4.0.0 基线（golden recall 1.000 / MRR 0.979；quality 120/120，p50 2ms）。
- **测试**：新增 `test/open-source.test.mjs` 四条：AGPL/版本、治理文件、setup 默认验签、安装帮助。

### 测试
- 完整 `npm test` **438/438** 通过；`npm run check` 通过（438 tests、23 core / 25 MCP、21 routes、31 ADRs、version 4.0.0、syntax 56 files）。
- `npm run qa -- --quality-count 120 --json` 通过：golden 24/24、quality 120/120。

## [3.12.3] — 2026-11-24

### 新增
- **公开发布验证（开源发布第一步）**：新增 `npm run verify:release` / `scripts/verify-release.mjs`。它从官方 GitHub Release 下载 `omni-update-manifest-v2.json`（旧版本回退 v1），用内置固定 Ed25519 公钥验签，校验 tag/version/commit，再通过 GitHub Contents API 读取签名 commit 上的 `package.json` 与启动器并比对 SHA-256。`--launcher <path>` 可校验从镜像或第三方渠道下载的启动器 exe。只读，不移动 HEAD、不安装、不重启。历史 Release 不受 180 天更新时效限制；`daily-sync --apply` 仍执行完整时效窗口检查。
- 新增 `test/verify-release.test.mjs`：覆盖正常验签与哈希绑定、清单篡改、启动器哈希不符、本地启动器比对失败四条路径。
- 新增 `docs/VERIFY-RELEASE.md` 与 `docs/OPEN-SOURCE-LAUNCH-PLAN.md`；README 增加“验证发布物”入口。

### 说明
- 这一步不改变 `npm run setup` 的信任边界：setup 仍只校验同提交 `package.json` 声明的启动器 SHA-256，不验 Release 签名；首次安装的受信任入口仍是独立签名安装器或源码构建路径。
- GitHub Contents API 替代 `raw.githubusercontent.com`，避免部分网络重置 raw 域名；匿名 API 限额 60 次/小时，可用 `GITHUB_TOKEN` 提升。

### 测试
- 完整 `npm test` **434/434** 通过；`npm run check` 通过（434 tests、23 core / 25 MCP、21 routes、31 ADRs、version 3.12.3、syntax 54 files）。
- `verify:release` 对 v3.12.2 真实 Release 复验通过，签名 key 指纹、`package.json` 哈希、启动器哈希与本地已安装 exe 一致。


### 修复
- **churn 库静默丢召回（复审 P2）**：3.12.1 用 `MAX(id)` 判断大库；软删墓碑会抬高 id 高水位，导致只有少量活行的库误入 5,000 窗口，墓碑间隙以下的活行检索不到。3.12.2 先看高水位，再用可召回行数确认（notes 排除 `deleted_at`/`superseded_by`，facts 排除 `deleted_at`/`valid_to`，chunks 排除 `deleted_at`）；行数缓存 60 秒（`OMNI_ACTIVE_COUNT_TTL_MS`），只有可召回行数也超过阈值才收紧窗口/向量采样。新增 `test/churn-window.test.mjs`：16,000 条墓碑 + 1 条活行，单字仍命中。
- **`OMNI_LARGE_STORE_ROWS` 静默回退**：低于 10,000 时保留 10,000 安全下限，并打一行 warning；不再静默改成 250,000 让用户误以为配置生效。
- **`npm run setup` 的安全承诺与实现不一致（复审 P2）**：FR-45、README、安装帮助与输出统一改为“校验同提交 `package.json` 声明的启动器 SHA-256（本地自洽）”；Release Ed25519 签名只在 `daily-sync --apply` 验证。安装结果显式返回 `launcherIntegrity: "sha256-in-commit"`、`releaseSignatureVerified: false`，不再使用“签名启动器”这个会被误解的说法。
- **计划任务探测失败被当成“不存在”（复审 P3）**：`schtasks /Query` 现在区分 `present` / `missing` / `unknown`；权限或安全策略导致查询失败时返回 `unknown`，apply 阶段拒绝创建/修改任务并提示 `--no-task`，不再猜测后新建。`noTask` 时完全跳过 `schtasks /Query`，测试不再触发系统黑名单告警。
- **`doctor` 小库误报 fail（复审 P3）**：主库文件 `< 4096` 字节从 `fail` 降为 `warn`；WAL 刚创建、数据尚在 `-wal` 时不再阻断 preflight，真正的损坏交给 `PRAGMA integrity_check` 与必备表检查。

### 测试
- 新增 `test/churn-window.test.mjs`；`test/productization.test.mjs` 增加任务探测 `unknown` 拒绝、`noTask` 不调用探针、小库文件 `warn` 三条回归。
- 完整 `npm test` **430/430** 通过；`npm run check` 通过（430 tests、23 core / 25 MCP、21 routes、31 ADRs、version 3.12.2、syntax 53 files）。
- 1M + 5 万向量 + 100 万 bigram 复跑：p50 126.0ms / p95 **129.8ms** / max 221.1ms，400/400 命中，pass；首次查询含一次 COUNT，后续 60s 缓存。

## [3.12.1] — 2026-11-23

### 修复
- **A-06 大规模检索边界**：`OMNI_SEARCH_WINDOW` / `OMNI_VECTOR_SAMPLE` 从固定 20,000 / 5,000 改为按库规模自适应；最大 id 超过 250,000 时降到 5,000 / 1,000，小库保持原值。环境变量仍可显式覆盖。1M 行 + 5 万向量 + 100 万 bigram 本机 p95 从 **226.9ms 降到 129.4ms**；报告机器（i5-14600KF）同一收紧配置实测 257ms。黄金集 small-store full MRR 保持 **0.979**。
- **C-02 活 owner 迁移等待**：`openStore` 的固定 `25 × 200ms` 等待改为 `OMNI_OPEN_LEASE_WAIT_MS`（默认 150s，上限 300s，可配 0 立即失败），覆盖 1M 迁移实测 73–80s；等不到租约仍报错，不读取未迁移库。新增跨进程测试，持有租约 6s 后释放，第二个打开者成功续开。

### 测试
- 完整 `npm test` **426/426** 通过（新增 `test/open-lease-wait.test.mjs`）。
- `bench/golden.mjs` 通过：full recall 1.000、MRR 0.979。

## [3.12.0] — 2026-11-23

### 基准与质量
- **规模/字符体积**：新增 `bench/scale.mjs`，隔离临时库，测 100k 短笔记与 10k 长笔记各 10M 字符的 seed、库体积、RSS、检索 p50/p95；100k p95 **6.9ms**，10k 长笔记 p95 **27.4ms**。
- **确定性质量集**：新增 `bench/quality-lib.mjs`、`bench/quality.mjs`、`test/memory-quality.test.mjs`，覆盖 knowledge-update / conflict / scope-isolation / forget-restore 四类各 30 条，120/120 通过。
- **公开检索层**：新增 `bench/fetch-public.mjs`、`bench/public-retrieval.mjs`，接入 LoCoMo；session 粒度 evidence recall@10 **0.7134**、any-evidence **0.7583**、nDCG@10 **0.5621**；turn 粒度分别为 0.3483 / 0.3845 / 0.2193。明确只测检索，不是官方 QA 分数。
- **恢复演练**：新增 `test/recovery-drill.test.mjs`，导出备份到全新库导入后可检索；不再只测单点快照。
- **文档**：新增 [BENCHMARKS.md](BENCHMARKS.md)、[COMPARISON.md](COMPARISON.md)、[OPEN-GAPS.md](OPEN-GAPS.md)；C 类（官方 QA、真实用户、macOS 真机）单列记录。

### 可观测性与交付
- **`/metrics`**：HTTP 服务新增 loopback-only 指标入口，返回进程 uptime、请求数、错误数、MCP 请求/消息数、工具/路由数、RSS/heap；非回环请求 403。
- **容器**：新增 `Dockerfile`、`.dockerignore`，只提供 stdio MCP；HTTP 仍保持 loopback-only，不做无鉴权端口暴露。
- **Linux/CI**：新增 `docs/LINUX.md`（systemd 示例与 SSH 隧道边界）；CI 增加 `container` job，构建镜像并验证 MCP `initialize`；Linux/Windows 矩阵保留。
- **许可**：新增 `LICENSING.md` 双轨框架（个人非商业免费 / 商业书面授权），修正商业授权 Issue 模板中误写的 CC BY-NC 4.0；`LICENSE` 项目链接更新为 `omni-memory`。

### 测试
- 完整 `npm test` **425/425** 通过（423 + quality 1 + recovery 1）。
- `npm run check` 覆盖文档、客户端 hook、语法、启动器、语义资产与 update log。
- **跨平台守卫**：Linux CI 的 Node 构建没有 FTS5 时，FTS5 专项测试显式 skip；Windows-only 的 launcher 安装测试在非 Windows 上 skip。产品在没有 FTS5 时继续用 LIKE 字面召回，不把平台能力差异伪装成代码失败。

## [3.11.9] — 2026-11-23

### 产品化 · 首屏与入口
- **`/hub` 六卡总览**：新增面向普通用户的产品入口，记忆库 / 检索 / 星图 / 项目 / 工具 / 状态六张真实数据卡；数字来自 `/omni-memory/overview` 与 `/health`，不沿用示例值。现有 `/` 仪表盘保留，不作为默认替换。
- **`/m` 手机端**：只读搜索与最近写入；竖屏、拇指区、44px 触控目标，底部导航回到中枢/搜索/桌面。写操作仍走桌面面板，避免手机端成为第二个写入口。
- **README 首屏**：一句话定位、真实 `/hub` 与 `/m` 截图、5 分钟安装路径前置；许可证提醒移到文末许可证章节，不再压住价值主张。

### 安装与诊断
- **`npm run setup`**：包装现有内容寻址启动器安装器，先做只读 preflight，再安装启动器、写侧车配置、创建或修改计划任务；默认 dry-run，`--apply --start` 才落盘和启动。计划任务缺失时新增 `--create-task` 显式创建，避免“安装成功但服务没起来”。3.12.2 起明确：这里只校验同提交 SHA-256 自洽，不验 Release Ed25519 签名。
- **`omni doctor`**：新增只读诊断命令，检查 Node 版本、数据目录可写、SQLite `integrity_check` 与必备表、语义资产、7788 `/health`、计划任务是否指向当前内容寻址启动器、DSH 插件元数据；支持 `--json`、`--strict`、`--skip-http`、`--skip-task`。
- **可观测口径**：doctor 不创建数据库、不写配置、不改任务；数据库以 `readOnly` 打开，HTTP 只发 loopback GET。

### 测试
- 新增 `test/productization.test.mjs`：fresh home 的 doctor 只告警不落库、安装 dry-run 不写文件/不建任务、`/hub` 与 `/m` pretty-path 映射。
- 完整 `npm test` **423/423** 通过。

## [3.11.8] — 2026-11-23

### 修复 · 终验 P1：启动器信任链
- **启动器纳入签名清单**：新增 `omni-update-manifest-v2` schema，固定字段 `launcherPath` 与 `launcherSha256`；`sign-release.mjs` 从签名提交读取 `scripts/launchers/omni-serve-7788.exe` 的实际字节计算哈希。v1 清单继续保留，兼容旧客户端。
- **可复现构建**：新增 `scripts/build-launcher.mjs`，用 `csc /target:winexe` 编译后归一化 PE 时间戳和 .NET Module MVID，连续构建两次比对哈希；`--check` 只重建并与仓库二进制比对。`scripts/check-launcher.mjs` 已接入 `npm run check`。
- **配置驱动启动器**：`omni-serve-7788-launcher.cs` 不再硬编码仓库、Node 与日志路径；从 `omni-serve-7788.json` 侧车配置读取，支持 `OMNI_REPO` / `OMNI_NODE` / `OMNI_HTTP_PORT` 等环境变量回退。旧监听判定要求 Node 可执行路径、`hosts\cli.mjs`、`serve` 和精确 `--port` 同时匹配。
- **安装与卸载**：新增 `scripts/install-launcher.mjs`，校验提交内 `package.json` 元数据与启动器 SHA-256（本地自洽，不验 Release 签名），写内容寻址副本 `omni-serve-7788-<sha8>.exe` 和侧车配置，再改计划任务 action；默认不覆盖运行中的 exe。新增 `scripts/uninstall-launcher.mjs`，删除任务与侧车配置，默认保留日志、数据库和二进制，显式 `--remove-binaries --remove-logs` 才清理。
- **daily-sync 自动安装**：v2 清单验签、merge、syntax、测试和版本校验通过后，自动安装并切换启动器，不停止当前进程；安装失败返回 `launcher-install-failed` 并退出 2。

### 修复 · 终验 P1：备份、锁与 CLI 主链
- **备份失败默认 fail-closed**：迁移前备份抛错直接中止迁移；只有显式 `OMNI_MIGRATION_BACKUP_DEGRADE=1` 或 `OMNI_MIGRATION_BACKUP_STRICT=0` 才告警继续。
- **共享备份目录按库隔离**：备份文件名加入 `DB_TAG = sha256(resolve(DB_FILE)).slice(0,8)`，保留裁剪只匹配当前库；共享 `OMNI_BACKUP_DIR` 不再误删其他数据库的备份。
- **apply 锁按真实 repo**：锁名由 `realpath(repo)` 哈希生成，不同 `--state` 不能绕过同一 checkout 的互斥。
- **Bearer token 精确 host**：只有 `https://api.github.com` 才附加 GitHub token，`api.github.com.evil` 之类子串不再匹配。
- **rollback 二次检查**：`safeResetToBefore` 在 `reset --hard` 前再查 tracked 改动，发现验证过程改动文件就拒绝回滚。
- **CLI 主链断言**：新增离线 bare remote 的完整成功路径测试（验签 → fast-forward → syntax → launcher 安装），以及验签失败不移动 HEAD、apply 锁、Bearer host、rollback 拒绝 tracked 改动等断言。

### 测试与发布
- 完整 `npm test` **420/420** 通过；`npm run check` 覆盖文档、客户端 hook、全部运行时 JS 语法、C# 启动器编译/二进制一致性、语义资产和 update log。
- 终验报告中的 P2（NFR-08 口径、缓存 TTL、私钥权限测试、首开与语义内存、`index.js` 体量/静默 catch 等）未在本版全部关闭，继续留在下一轮。

## [3.11.7] — 2026-11-23

### 修复 · v3.11.6 复验 P0
- **迁移备份并发竞态**：备份文件名由“毫秒时间戳”改为“pid + UUID”，每个进程写自己的 `.tmp`，校验通过后再原子 rename；失败只清理本进程的临时文件，不再删除别的进程刚完成的备份。
- **备份移入维护租约**：`openStore()` 先建立 `meta` 表并取得 `open-maintenance` 租约，再备份、建 FTS 表和迁移；第二个进程拿到租约后会重新读取 schema 版本，已迁移则不再产生第二份备份。
- **备份失败降级**：备份抛错默认只向 stderr 告警并继续迁移，不再让插件加载失败；需要硬停的运维场景显式设置 `OMNI_MIGRATION_BACKUP_STRICT=1`。备份目录改为尊重 `OMNI_BACKUP_DIR`，备份文件按 `0600` 收紧。
- **回归用例**：新增两个真实进程同时首启 v16 库、备份失败仍可迁移、`--apply` 并发锁、伪造 origin、签名主路径包哈希/缺失提交拒绝等断言。

### 安全 · 签名链与更新入口
- **私钥权限门禁**：`sign-release.mjs` 在签名前检查私钥权限；POSIX 要求 `0600`，Windows 检查 ACL 不允许 `Users`/`Everyone`/`Interactive` 等宽泛主体。
- **origin 精确匹配**：更新器解析 remote URL 的 host 与 path，只接受 `github.com/wangzhen110/omni-memory`，不再用 `includes` 子串匹配。
- **apply 并发锁**：`--apply` 使用 `~/.dsh/omni-daily-sync.json.apply.lock`，同一时间只允许一个更新进程；锁按 pid 归属释放，30 分钟后才视为 stale。
- **长驻进程版本**：`/omni-memory/packet` 与 `/health` 按需读取当前 `package.json` 版本，不再返回模块加载时冻结的版本。

### 工具链与交付
- **语法门禁**：新增 `scripts/check-syntax.mjs`，递归检查 `index.js`、`client.js`、`lib/`、`hosts/`、`scripts/` 的全部运行时 JS，替换原先手工列举的漏网清单。
- **跨平台测试**：`--run-tests` 在非 Windows 使用 npm 命令或 `npm_execpath`，不再固定拼 `npm.cmd`。
- **启动器源码入库**：`scripts/launchers/omni-serve-7788-launcher.cs` 与部署的 `omni-serve-7788.exe` 对应，源码与构建命令见 `docs/SILENT-LAUNCHER.md`。
- 完整 `npm test` **408/408** 通过；`npm run check` 的语法门禁覆盖 34 个运行时文件，版本 3.11.7。

## [3.11.6] — 2026-11-23

### 安全 · 更新链加入 Ed25519 签名校验
- **默认只报告**：`node scripts/daily-sync.mjs` 不再 fast-forward、不重启 7788；只输出 `update-available` / `up-to-date` 和 `--apply` 命令。更新必须显式传 `--apply`。
- **签名清单**：发布时由 `scripts/sign-release.mjs` 生成 `omni-update-manifest.json`，用 Ed25519 私钥签名，作为 GitHub Release asset 上传。清单绑定 `version`、`commit`、`tag`、`package.json` SHA-256 和 key id；未知字段一律拒绝。
- **固定公钥**：`lib/update-signature.mjs` 内置公钥指纹 `76:f3:5c:2d:c5:d6:f7:7e:a8:4d:9b:03:26:c0:7f:fc:d5:94:70:50:8c:bf:c4:41:75:a5:59:c1:67:a9:10:f1`；私钥只放在 `~/.dsh/omni-update-signing-key.pem`，权限限制为当前用户读写，不入库。
- **apply 闸门**：`--apply` 先验签，再校验签名提交在 `origin/main` 历史内、`package.json` 哈希与版本一致、工作树无 tracked 修改；只快进到签名提交，不再把任意 `origin/main` 合并进来。失败不重启服务，`--restart` 才显式重启。
- **兼容边界**：3.11.5 及更早的更新链没有签名校验；3.11.6 是第一个带签名清单的 Release。升级到 3.11.6 之后，后续 `--apply` 才会强制验签。

### 可靠性 · 存储迁移与服务启停
- **迁移前备份**：真实 schema 升级前用 `VACUUM INTO` 写 `memory/backups/pre-migrate-v<old>-to-v<new>-*.db`，做 `PRAGMA integrity_check`，保留最近 5 份；备份失败则拒绝迁移。全新空库不产生无意义备份。
- **迁移事务化**：`migrate()` 的 DDL、修复和版本标记在同一个 `BEGIN IMMEDIATE` 里提交，失败自动回滚；嵌套写入改用 SQLite savepoint，不再出现 “cannot start a transaction within a transaction”。
- **7788 静默启停**：计划任务入口改为 `wscript.exe` 启动隐藏 PowerShell，任务不再创建控制台窗口；启动脚本取消 `while($true)` 无限循环，改为单次启动 + 等待退出；任务重启上限从 999 改为 3 次。日志按 10MB 轮转，端口占用会先等待旧监听释放，仍被非 omni 进程占用则拒绝启动。
- **P2**：版本检查增加跨进程单飞锁（15 秒 stale 回收），多个宿主同时读记忆只发一次 GitHub 请求；`daily-sync` 状态文件按 `0600` 原子写入。

### 测试与发布
- 新增 `test/update-signature.test.mjs`：固定公钥指纹、签名/验签、字段篡改、未知字段、错误密钥、版本错配；`test/sign-release.test.mjs` 覆盖发布端清单生成与版本错配拒绝。
- 新增迁移备份/全新库不备份断言；`test/daily-sync-cli.test.mjs` 补“默认不移动 HEAD”和 `--apply` 脏树分支；`test/version-check.test.mjs` 补并发单飞锁与跨进程缓存刷新。
- 完整 `npm test` **401/401** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v17、3.11.6。

## [3.11.5] — 2026-11-23

### 修复 · 读路径版本提醒不再驱动自动更新
- **撤回 3.11.4 的同日自动放行**：`daily-sync` 恢复本地日期 gate，同一天只自动执行一次；任何失败态都不会在当天自动重开。用户确认后要重试，必须显式 `--force`。这消除了“读记忆 → 被要求同步 → `git merge` → 校验失败 `reset --hard` → 再读再擦”的循环。
- **提醒改为只报告**：文本标题从 `## 版本提醒（优先处理）` 改为 `## 版本提醒（需用户确认）`，不再命令 AI 执行；`AGENTS.md` 与用户 skill 同步改为“告诉用户，等用户同意后再运行”。
- **缓存不再能注入上下文**：回读缓存时校验 `ok`、`localVersion`、`remoteVersion` 的 semver 结构、`checkedAtMs`、`source` 白名单；`formatUpdateNotice` 再次校验版本，非法内容直接丢弃。网络失败不再继承旧 `remoteVersion`，改为写 `null`。
- **超时与版本解析**：Contents API 与 raw 回退共享一个 2.5 秒总预算；本地版本改为按需读取并容忍 BOM；版本解析支持 `-rc.1` 与 `+build`，预发布版本不再静默关闭整条功能。
- **服务副作用收敛**：`blocked-dirty`、`blocked-diverged`、`verification-failed` 等 7 条失败分支只探测 `/health`，不再重启 7788；重启只保留在真正更新成功后。`ensureService` 的失败返回值补 `error`，端口占用、任务缺失、版本不符不再都是同一个 `healthy:false`。
- **更新作用域收紧**：`daily-sync` 默认操作脚本自身所在 checkout；执行前校验包名 `@local/omni-memory` 与 `origin` 必须是 `wangzhen110/omni-memory`，拒绝在任意有 `package.json` 的仓库里 fetch/merge。`node --check` 从只查 `index.js` 扩大到 `index.js`、`client.js`、`lib/`、`hosts/`、`scripts/` 的全部运行时 JS。
- **分发补齐**：`files` 加入 `scripts/`、`AGENTS.md`、`package.json`，提醒指向的同步脚本在非 git 分发包里也存在。

### 测试与发布
- 新增 `test/daily-sync-cli.test.mjs`：非本仓库拒绝、坏版本结构化报错、缺 `package.json` 不崩溃。
- `test/daily-sync.test.mjs` 补预发布比较与“同日失败不自动重开 gate”；`test/version-check.test.mjs` 补缓存注入拒绝、失败清空旧远端版本、无效提醒不输出；`test/api.test.mjs` 补 `/packet` 文本提醒。
- 完整 `npm test` **391/391** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v17、3.11.5。

## [3.11.4] — 2026-11-23

### 修复 · 读取提醒不再被“今天已同步”挡住
- 之前 `daily-sync` 在当天已跑过后直接返回 `already-ran-today`，即使读取缓存已经发现云端发布了更高版本，也不会更新。现在当日 gate 会读取 `omni-version-check.json` 的远端版本；只要它比当前本地版本高，就放行这次同步，无需 `--force`。
- 没有更高版本、也没有读取缓存时，仍然保持一天一次，不增加网络请求。
- `test/daily-sync.test.mjs` 的日期 gate 用例补了同日更高版本放行、同日同版本跳过、跨日放行三种断言。

### 测试与发布
- 完整 `npm test` **384/384** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v17、3.11.4。

## [3.11.3] — 2026-11-23

### 新增 · 读取记忆时自动提醒云端新版本
- **读路径检查**：新增 `lib/version-check.mjs`。`memory_context`（MCP/CLI）、`/omni-memory/packet` 在读取时并发检查 GitHub `main/package.json`；发现远端更高，就在返回文本最前面插入 `## 版本提醒（优先处理）`，告诉 AI 先运行 `node scripts/daily-sync.mjs`。
- **不拖慢读取**：检查带缓存（成功 30 分钟、失败 5 分钟），单次网络上限 2.5 秒，超时或 GitHub 不可达只返回“无更新”，不阻塞记忆读取；`OMNI_VERSION_CHECK_DISABLED=1` 可关闭。
- **结构化字段**：`memory_context` 与 `/packet` 的返回对象新增 `update`（无更新为 `null`），调用方可直接读 `localVersion` / `remoteVersion`，不用解析中文文本。
- **边界**：只提醒，不自动改代码；真正更新仍由 `daily-sync` 做 dirty/分叉/校验/重启检查。

### 测试与发布
- 新增 `test/version-check.test.mjs`：无更新不提示、contents API 命中并复用缓存、API 403 回退 raw 且网络失败不抛、`memory_context` 顶部带提醒和 `update.remoteVersion` 4 项。
- HTTP/MCP/boot 测试显式关闭版本检查，避免全量测试访问 GitHub。
- 完整 `npm test` **384/384** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v17、3.11.3。

## [3.11.2] — 2026-11-23

### 新增 · 用户怎么知道云端更新了
- **三个可见面**：`/health` 保留 `version`；`/omni-memory/status` 与 `/omni-memory/overview` 新增 `version`；HTTP 概览顶栏新增 `v3.11.2` 版本角标。打开面板即可看到当前版本，不必再翻日志或目录。
- **发布通道补齐**：GitHub Releases 已补 `v3.11.1`（tag 指向 `3c5c504`），后续版本按 `vX.Y.Z` 建 Release；仓库仍是 `private:true`，不引入 npm 发布通道。
- **每日一次云端对齐**：新增 `lib/daily-sync.mjs`（版本解析/数字段比较/本地日期 gate）与 `scripts/daily-sync.mjs`。每天第一次记忆操作前，脚本读取 GitHub `main/package.json`；远端版本更高且工作树无 tracked 修改时 `git merge --ff-only origin/main`，`node --check index.js` 通过后再重启 `OmniMemory7788` 并探测 `/health`。状态写入 `~/.dsh/omni-daily-sync.json`，同一天后续调用直接返回 `already-ran-today`。
- **同步可靠性**：远端版本优先读 GitHub contents API（推送后立即可见），raw CDN 仅作回退，避免 CDN 缓存把新版本读成旧版本；Windows 用 `%SystemRoot%\System32\schtasks.exe` 绝对路径，避免 PATH 缺 System32 时误报“任务不存在”；重启前只清理命令行含 `cli.mjs ... serve ... 7788` 的孤儿监听进程，避免旧 node 占着端口导致新进程空转。
- **安全边界**：dirty tracked tree、分叉、fetch 失败、语法校验失败都不更新；校验失败自动 `git reset --hard` 回滚到更新前提交；无计划任务时只报告 `service.exists=false`，不擅自创建系统任务。`--check` 只检查不写状态、不更新、不重启；`--force` 强制重跑当天检查；`--no-restart` 只更新代码。

### 测试与发布
- 新增 `test/daily-sync.test.mjs`：版本解析、数字段比较、本地日期 gate 3 项。
- `test/api.test.mjs` 新增 `/status` 与 `/overview` 版本字段断言。
- 完整 `npm test` **380/380** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v17、3.11.2。

## [3.11.1] — 2026-11-22

### 修复 · 3.11.0 复审 P2/P3
- **P2-1 启动空扫描**：新增部分索引 `notes_text_hash_missing(id) WHERE text_hash IS NULL`。稳态打开时缺失探针走空索引，不再全表扫描 `notes`；1M `openStore()` 46.5ms。
- **P2-2 迁移内存峰值**：`ensureNoteTextHash` 改为 `ORDER BY id LIMIT 1000` 分批回填，每批独立事务；1M notes 迁移 73.01s，RSS 增量 58.9MB，NULL 归零，样本哈希正确。
- **P3-1**：`/omni-memory/node` 移除未使用的 `requestedScope`。
- **P3-3**：`bench/release.mjs` 版本从 `package.json` 读取；新增 `openMs` 与 `BENCH_LOAD`，发布文档补负载条件与区间。
- **P3-2 复核**：`/health`、`/rules`、`/`、静态页已有 loopback 403 守卫，`test/http-security.test.mjs` 覆盖 `127.0.0.2`；复审该项为误报，无代码改动。

### 测试与基准
- `test/migration.test.mjs` 覆盖 2500 条多批回填、部分索引查询计划、碰撞区分与重开幂等。
- 新增 `bench/migrate.mjs`：100k/1M v16→v17 存量迁移基准。
- 完整 `npm test` **376/376** 通过；`npm run check` 通过；schema 仍为 v17、版本 3.11.1。

## [3.11.0] — 2026-11-22

### 结构整改 · 3.10.4 复审第 6/7 节
- **HTTP 路由收敛（M-01/M-02/M-07）**：新增 `httpScope()` 统一 scope 解析；所有 21 条路由经统一守卫处理 loopback、方法、CSRF 与 Host/Origin；`registerRoutes` 从 1100 行降到 70 行，按 read/admin/write/persona 拆成四组；`importLineage` 改为语义明确的 `positiveIdOrNull`。
- **工具注册拆分（M-03）**：`defineTools` 从 1336 行降到 18 行，23 个内核工具按 capture / write-read / maintenance / graph 四组注册；工具名、参数 schema 与 execute 行为不变。
- **数据层拆分（M-04/M-05/M-06）**：`mergeSnapshot` 317→41 行，按 notes/facts/chunks/edges/candidates/meta 拆 planner 与 writer，保留单事务、`idMap` 血缘重映射和 edge 失效；`openStore` 205→109 行，抽出 `lib/schema.mjs` 的 `createBaseSchema()` / `createFtsTables()`；新增 `reindexRow()` 统一 FTS + bigram + vector 重建，dream rollback 也恢复完整派生索引。

### 性能与数据
- **`/overview` SQL 聚合（M-08）**：周序列、84 日热力图与窗口基线改由 SQL 分组计数，不再全量 `SELECT ts` 到 JS；100k 临时库与旧实现逐字段一致。
- **`notes.text_hash`（M-09，schema v17）**：新增 `text_hash` 与 `(scope, text_hash)` 索引；`memory_write`、候选写入、导入预筛、restore、amend 先走索引再比对原文。迁移回填 NULL，重开幂等；哈希碰撞不会误判重复。
- **100k/1M 复测（M-10）**：新增 `bench/release.mjs`，隔离临时库 5 次取中位数。100k：写入 **4.4ms**（旧 45.8ms）、`/list` 96.4ms、`/overview` 187.2ms（旧 321ms）、搜索 2.8ms（旧 12ms）。1M：写入 4.4ms、`/list` 966.4ms、`/overview` 2026ms、搜索 2.8ms。1M 面板全库统计超出 300ms 交互预算，检索/写入不受影响；原始值见 `docs/BENCH-3.11.0-2026-11-22.md`。

### 测试与发布
- 新增 v17 迁移测试：旧库回填 `text_hash`、重开幂等、哈希碰撞按原文区分。
- 新增 `/overview` SQL 分桶与旧实现逐字段对照测试。
- 完整 `npm test` **376/376** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v17、3.11.0。
- 不改变 21 条路由路径/响应字段、23 个内核工具/25 个 MCP 工具名称与权限，不改变 scope 语义。

## [3.10.5] — 2026-11-22

### 修复 · 3.10.4 复查 B-1 至 B-4
- **B-1 恢复事实不再制造双 active**：`restoreMemory` 恢复事实前先检查同三元组 active 行；单值关系再检查同 `subject+relation+scope` 的其他 active 值，存在时返回 `{restored:false, reason:'single-valued relation already has an active value', activeId, activeObject}`，要求先遗忘/过期当前值再恢复。多值关系仍允许并存。
- **B-2 persona 不再静默清空**：HTTP body 改为严格解析。空 body、非法 JSON、超限 body 分别返回 400/400/413，绝不进入 `personaSet`；只有非空 `values` 才替换，清空必须显式 `action=clear`。body 上限从 8KB 提到 64KB，覆盖 4000 字符总上限的中文。
- **B-3 长中文可写入**：`/ingest` body 上限提到 64KB，4000 字中文（约 12KB）不再被截断；超限返回 413，不静默丢内容。URL query 仍只适合短文本。
- **B-4 恢复笔记去重**：恢复墓碑笔记前检查同 scope、同文本是否已有 active 笔记；存在时返回 `active duplicate` 与 `activeId`，不再生成两条同文本 active。
- **B-5 复核结论**：`hosts/http/server.mjs` 当前已在 `/health`、`/rules`、`/` 和所有静态 GET 上做 loopback 403；本轮补了 127.0.0.2 非 loopback 回归，确认不是漏洞。报告中的行号描述与当前 3.10.4 代码不一致。

### 清理与边界
- 删除死代码：`dropSemanticIndex`、`PERSONA_DEFAULT_KEYS`、未使用的 `statSync` / `homedir` 导入、只写不读的 `lastClaimAt`、未使用的 `projectActive` / `transcriptProjectActive`、未挂载的 `GraphBoundary`；清理两处 oxlint 可简化的字符类转义与 `...(model ?? {})`。
- **未做结构拆分**：`defineTools` / `registerRoutes` / `mergeSnapshot` 的模块化拆分与 `/overview` 聚合 SQL、`notes.text_hash` 索引属于大重构，本轮不混入 bugfix；留待独立版本并用基准回归。
- **性能**：本轮未重跑 100k；3.10.5 的新增 restore 检查只走已有索引，不改变写入路径。

### 测试与发布
- 新增 `test/review-3.10.4.test.mjs`（6 项）：单值事实恢复冲突、同文本笔记恢复冲突、persona 空/非法/超长 body 不清空、显式 clear、长中文 ingest、超限 413。
- `test/http-security.test.mjs` 新增非 loopback 的 `/health` `/rules` `/` `/index.html` 403 回归。
- 完整 `npm test` **374/374** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v16、3.10.5。

## [3.10.4] — 2026-11-21

### 修复 · 3.10.3 复审 P1/P2
- **面板写操作回到项目层**：`/omni-memory/forget`、`/restore`、`/dream/replace`、`/dream/rollback` 现在读取 `scope`，缺省仍是 `global`，显式项目键时只操作该项目；`scope=all` 才跨层并写审计。`forget` / `restore` / `dream` 的 `kind`、`id`、`scope` 既支持查询参数，也支持 JSON body 兜底（宿主可能已消费请求体）。`client.js` 的遗忘、恢复、dream 回滚与人物设定都改为携带条目真实 `scope` / JSON body。
- **恢复真正可见**：`restoreMemory` 恢复笔记时同时清 `superseded_by`，恢复事实时清 `valid_to`；若同三元组已有 active 行，返回 `{restored:false, reason:'active duplicate', activeId}`，不制造双活。边（edge）恢复时重新置为 active。
- **导入不再信任快照**：`mergeSnapshot` 先做计划阶段校验——`verification` / `solution_status` 只接受白名单，`importance` / `confidence` 等数值必须有限并 clamp 到合法范围；非法数值直接抛 `imported numeric field is not finite`，写库前拒绝，库不变。`superseded_by` 只映射到本次导入的新 id，映射不到就置空，绝不回退源 id。`evidence` 保留原值。
- **实体合并补全方向**：`linkEntity` 同时更新 `facts.subject`、`facts.object`、`edges.src`、`edges.dst`，并按 `COLLATE NOCASE` 匹配旧数据里未归一化的大小写，返回 `affectedObjectFacts` / `affectedDstEdges`。
- **dream 与热路径**：`coverageScore` 的证据 haystack 统一 `toLowerCase()`，避免 `Docker` 与 token `docker` 永远不匹配；schema v16 为 notes/facts/chunks/edges 补 scope+状态+时间复合索引，v16 迁移与 marker 修复路径都幂等创建。
- **HTTP 边界**：`hosts/http/server.mjs` 的 `/health`、`/rules`、`/` 及所有静态 GET 在非 loopback 时返回 403，`0.0.0.0` 绑定不再泄露元数据或页面；`readJsonBody` 改为 `Buffer.concat` 后按字节截断再解码，跨 chunk 的 UTF-8 不再被 `String()` 破坏；`likeClause` 用 `ESCAPE '!'` 转义 `%` / `_` / `!`。
- **日志与迁移清理**：路由注册 debug 日志只在 `OMNI_ROUTE_DEBUG=1` 时写，不再常驻；`migrateScopeAlias` 墓碑重复 chunk 时同步清理 FTS / bigram / vector / semantic 派生行，避免迁移留下幽灵索引。
- **scope 语义写入文档**：项目键定位为同一用户本机数据的命名空间，不是认证边界；精确 `proj:*` 键允许读写，`scope=all` 只读或走显式审计写，HTTP 写必须 loopback + CSRF。R-13 的“键可达是否允许”从此有明确口径。

### 测试与发布
- 新增 `test/review-3.10.3-p1.test.mjs`：HTTP 项目层 forget/restore、恢复后可见性、导入字段清洗与悬空 lineage、`link_entity` object 方向、跨 chunk UTF-8。
- 完整 `npm test` **367/367** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、schema v16、3.10.4。
- **热重载边界**：DSH 更新插件后新实例不会自动接管旧实例的路由，必须重启 DSH；本版不声称热重载可用。
- **性能口径**：本轮未重跑 100k 基准，不沿用 3.10.1 的延迟数字作为 3.10.4 实测。

## [3.10.3] — 2026-11-21

### 修复 · 把冷启动轮询真正纳入发布
- **发布包不再只有一次性 `ctx.inject`**：3.10.2 工作区的 `registerWhenAvailable()` 已包含 250ms 轮询（最多 60s），但此前 Git/GitHub 的发布提交只含 `ctx.inject` 分支；干净安装或从仓库更新后，DSH 冷启动仍可能在 `webServer` 晚到时静默 404。3.10.3 将轮询段纳入版本发布，`not ready at apply` 后会继续等待并注册路由。
- **冷启动可观测**：注册成功/失败继续写 `%TEMP%\omni-route-debug.log`，并通过 `/omni-memory/status` 的 `routes.status/count/at/error` 与 `lastInjection.routes` 暴露；真实 DSH 冷启动实测 `not ready at apply → inject fired → registered after 277ms`，路由数 21。
- **DSH Desktop 端口不要写死**：`dsh-desktop-host` 固定以 `--host 127.0.0.1 --port 0` 启动 Web 应用，端口由操作系统每次随机分配；`9230` 是 inspector ingest，`59273` 是上一进程的旧 GUI 端口，均不是插件 `/omni-memory/*` 的验收入口。固定可见入口用独立 `http://127.0.0.1:7788/` 仪表盘，或 DSH 客户端侧栏（内部相对请求，不依赖端口）。

### 测试与发布
- 测试基线保持 **362/362**；`npm run check` 为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、3.10.3。
- 真实库项目键修复保持生效：`proj:全息记忆#767039` 的 10 条转录已并入 `proj:全息记忆#604dba`，旧键 0 行，`scope_alias_repair_version='1'`。

## [3.10.2] — 2026-11-21

### 修复 · DSH 冷启动与项目键分裂
- **路由和画像不再依赖“启动瞬间恰好就绪”的服务**：`apply()` 改为通过 `ctx.inject([...])` 等待 `webServer` / `systemPrompt` 就绪；没有 `inject` 的轻量宿主仍回退到一次立即注册。`registerRoutes()` 兼容传入 context 或 webServer 服务，回调参数为 prompt 服务时也能正确取到 `.section`。`/omni-memory/status` 新增 `routes.pending/registered/disposed`、`routes.count`、`aliasRepair`、`aliasMigration`，画像注入失败不再完全静默。
- **项目键只认 canonical**：新增 `resolveProjectKey()`，所有读取/写入入口（转录 scope、候选、agent、session、`/packet`、自动召回）统一先走 `scope_aliases`；旧键写操作不再继续制造分裂行。
- **迁移按字面旧键执行**：`migrateScopeAlias()` 新增 `literal` 选项，CLI `scope-alias --apply` 和启动自愈都不会把旧键先解析成 canonical 后误判为 “source=target”。
- **启动自愈**：`repairScopeAliases()` 在 `openStore()` 取得维护租约后扫描 `scope_aliases`，有旧键行的按字面迁移；成功写 `scope_alias_repair_version='1'`，失败写 `scope_alias_repair_last_error` / `scope_alias_repair_failed_at` 供下次重试，并通过 `/status` 暴露。
- **真实库数据修复**：真实库备份到 `C:\Users\64627\.dsh\memory\backup-3.10.2-pre-repair-20261121-222309` 后，启动自愈把 `proj:全息记忆#767039` 的 10 条转录合并进 canonical `proj:全息记忆#604dba`；修复后旧键 0 行、canonical 17 条、`repairMarker=1`，alias 保留。

### 测试与发布
- 新增 `test/cold-start.test.mjs`（服务晚到 + 到达顺序无关）、`test/project-key-resolution.test.mjs`（字面迁移、session/HTTP canonical、no-op）、`test/project-key-repair.test.mjs`（启动自愈幂等）；测试基线 362 用例。
- `npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、3.10.2。

## [3.10.1] — 2026-11-21

### 修复 · 深度审计 P0（安全与数据一致性）
- **导出/导入不再是任意文件读写**：`memory_export` / `memory_import` 只接受 `memory/backups/` 内的单个 `.json` 文件名；拒绝绝对路径、盘符、UNC、`..`、子目录和符号链接；导出拒绝覆盖已有文件，写入临时文件后 `rename`；导入限制 64MB、只返回固定错误，不回显输入前缀。备份目录可用 `OMNI_BACKUP_DIR` 改到受控位置。
- **同源校验不再用 Host 自证**：`Host` 必须是 `127.0.0.1` / `localhost` / `[::1]`、配置的绑定地址或 `OMNI_TRUSTED_HOSTS`；`Origin` 必须与之同主机同端口；`Sec-Fetch-Site: cross-site` 直接拒绝。`hosts/http/server.mjs` 的 `POST /mcp` 使用同一套规则，DNS 重绑定页不能只靠自洽的 Host/Origin 通过。
- **按 id 的写操作回到项目边界**：`memory_forget` / `memory_restore` / `memory_dream_replace` / `memory_dream_rollback` / `memory_solution_report` / `memory_amend` / `memory_feedback` 统一按调用方当前项目 + global 过滤；项目上下文不能改另一个项目。`scope=all` 只在 amend/feedback 显式请求时放行，并写入 `meta.audit:cross-scope` 审计环（保留最近 100 条）。
- **导入复用事实失效规则**：`mergeSnapshot` 按 `valid_from` 排序；单值关系导入前关闭同 `(subject, relation, scope)` 的旧 active 行与对应 edge；若本地已有更新的事实，则导入值落为历史值，保证同一键最多一条 `valid_to IS NULL`。
- **dream 证据按轮次匹配**：`dreamEvidence` 优先精确匹配 `session:<id>#<seq>`，旧式 session source 按 `ts` 倒序取最近 300 条，再按文本覆盖率选最佳证据；同一 session 的多轮 transcript 不再让正确笔记被第一行误判为 `contradicted`。
- **CI / 测试隔离**：`.github/workflows/ci.yml` 增加 `npm ci`、`fetch-depth: 0`、Node 22.13/24 × Ubuntu/Windows 矩阵；`test/helpers.mjs` 同时固定 `OMNI_HOME` 和 `DSH_HOME`，清除继承的 `OMNI_BACKUP_DIR` / `OMNI_TRUSTED_HOSTS`，避免测试写入真实库。

### 测试与发布
- 新增 `test/security-p0.test.mjs`（路径越界、覆盖保护、项目越权、事实失效、dream 轮次、OMNI_HOME 隔离）与伪造 Host 的 HTTP 回归；备份测试改为只传 basename，跨库导入走显式文件复制。
- 测试基线 356 用例；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、3.10.1。

## [3.10.0] — 2026-11-21

### 新增 · 记忆概览仪表盘（真实数据）
- **`GET /omni-memory/overview`**：新增只读聚合端点，默认监听 loopback，非 loopback 返回 403；参数 `range=4w/6w/12w/26w`、`scope=all/global/project/项目键`。返回 `stats`、`health`、`series`、`daily`、`projects`、`profile`、`activity`、`graph`，不返回正文，不把 1,000+ 条笔记一次塞进页面。
- **真实口径**：活跃笔记只算未删除且未被 `superseded_by` 替代；活跃事实只算未删除且 `valid_to IS NULL`；有争议 = notes + facts 的 `contested` 之和；已失效 = 被替代笔记 + 过期事实；`recall_count=0` 时 `usefulRate=null`，页面显示「暂无反馈」，不伪造 82%。`persona` 表为空时只展示可回原文的偏好信号，不生成推断画像。**增长柱、累积曲线、84 天日历只统计 notes + facts；chunks 只作为会话存储量展示，避免 28 条笔记被 889 个会话块放大成 923 条新增。**
- **默认入口改版**：`hosts/http/web/index.html` 从旧列表面板改为「记忆概览」：一句话结论、5 个 KPI、记忆增长双轴图（周柱 + 累积曲线，4/6/12 周可切）、健康环、项目分布（全局单列 + 项目层内归一）、84 天活跃日历、项目活跃带、事实关系迷你图、画像/信号和最近动态；`/panel.html` 保留旧列表 / 搜索 / 星图 / 规则面板。
- **图表边界**：项目活跃带只画项目首次 / 最近写入区间，并明确标注「不是任务甘特」；当前 schema 无 tasks / start_at / due_at / status / depends_on，不伪造甘特。项目分布含全局层，否则 1,000+ 条全局记忆会看起来缺一大块；`global` 与 `proj:*`（含旧 `project` scope）分别统计。项目记忆量只算 notes + facts，只有 chunks 的项目标「仅转写」，不进入活跃项目数。
- **前端依赖**：`dashboard.css` / `dashboard.js` 单页内联资源，无外部 CDN；`index.html` 默认 `/`，`panel.html` 旧面板，`star-map.html` 星图不变。移动端已验证无横向溢出；范围切换、层级过滤无未捕获异常。

### 测试与发布
- 路由由 20 条增至 21 条；`test/api.test.mjs` 与 `test/http.test.mjs` 同步为 21，并新增 overview 聚合用例（notes / facts / series / daily / projects / profile / signals / activity）。
- 测试基线 349 用例；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、21 路由、31 ADR、3.10.0。
- 数据探察结论：旧库 `proj:全息记忆#30534c` + `proj:专业知识#967a81` + global；facts 少、chunks 0、persona 空、召回反馈 0，仪表盘必须显示「暂无反馈 / 偏好信号」而不是示例数字。新 Windows 库实测 28 notes / 6 facts / 889 chunks / 3 scopes，暴露并修复 chunks 混入增长的问题；真实库备份不受影响。

## [3.9.5] — 2026-11-21

### 修复 · 语义可靠性收尾（复核 P2/P3）
- **冷却期漏调度**：`runSemanticWorker` 在 `retryAt` 未来时早退，调度条件补上 `|| !state.backfillDone`；冷却结束后即使 `pending` 为空，也会继续未完成的回填。
- **派生 GC 原子化**：`pruneSemanticVectors` 改为单个事务，失败不再逐条吞掉，写入 `semantic_gc_last_error` / `semantic_gc_failed_at` 并通过 `semantic.gcError` / `gcFailedAt` 暴露；`dropDerivedIndexes` 只在表确实存在时删除，已有表上的删除失败会让事务回滚。
- **替代路径清全索引**：`memory_amend`、dream replace、consolidate、rollback 从“只清 semantic_vectors”改为清理 FTS / bigram / hashed/remote `vectors` / `semantic_vectors`，避免被替代笔记的派生索引长期累积。
- **远程向量队列可观测**：`enqueueVector` 队列满时记录 `dropped` / `lastDropAt`，`/omni-memory/status` 的 `embedding` 暴露，不再无声丢弃。
- **手工 scope 迁移**：新增 `omni scope-alias --from <旧键> --to <新键> --apply` 与 `--list`；没有 `project_path` 证据的历史旧键可以在确认归属后显式迁移，默认只预览，不自动猜测。

### 测试与发布
- 新增 `test/derived-gc.test.mjs`：amend 后旧 note 的 FTS / bigram / vector 清零。
- 新增 `test/property.test.mjs`（devDependency `fast-check`，仅测试期）：4 条不变量属性测试，各 60 组随机输入——写入→problemKey 精确召回往返、项目 scope 不跨项目泄漏、墓碑后不可召回、任意文本安全存储与越界参数拒绝。经变异测试验证：临时禁用 `scopeClause` 隔离时恰好只有隔离属性失败，证明属性确实锁定对应不变量。
- 新增 `test/property-reliability.test.mjs`：3 条针对 3.9.5 可靠性修复的属性测试（各 50 组随机输入）——amend 后旧笔记派生索引全清、墓碑跨重开不复活、任意写/改/删序列后库完整且计数自洽。变异测试验证：跳过 amend 的派生清理时恰好只有对应属性失败。
- 深度测试阶段（audit-tooling 落地·第二轮）：新增 `test/fuzz-inputs.test.mjs`（4 条：MCP JSON-RPC 任意值、tools/call 恶意名、拆句输出契约、候选抽取边界）、`test/property-ranking.test.mjs`（5 条：status 排序、exact 硬优先、feedback 单调、状态过滤、排序稳定性）、`test/property-concurrency.test.mjs`（4 条：同 key 并发写不丢、并发反馈无丢失更新、跨 scope 隔离、混合并发库完整）、`test/property-scope-alias.test.mjs`（4 条：跨平台大小写归一、legacy 键关系、迁移幂等无损、循环别名终止）。fuzz 用 fast-check 任意值生成，未引入 jazzer.js（native 插桩对零依赖项目侵入过大）。三组变异测试（去拆句去重、反转 exact 优先级、去大小写归一）各自精确命中对应属性，其中“去拆句去重”首轮未被捕获，补入必然重复的输入后锁定——印证变异测试的价值。
- 第四/五轮补测：新增 `fault-injection`、`semantic-reliability-regression`、`http-security`、`install-smoke`、`perf-budget`、`backup-edge`、`http-lifecycle`、`vector-queue-saturation`，并给 `rerank` / `embed-provider` 补故障用例；覆盖索引缺失、GC 错误可见、冷却期回填、路径穿越/CSRF、安装冒烟、10k/100k p95、坏快照事务回滚、端口冲突与向量队列饱和。测试 313 → 348。
- 完整 `npm test` **348/348** 通过；`npm run check` 同步为 23 个内核工具、25 个 MCP 工具、20 路由、31 ADR、3.9.5。

## [3.9.4] — 2026-11-21

### 修复 · 跨平台项目键与旧 scope 迁移（复核 P1）
- **大小写归一**：`projectKeyFromCwd(cwd, platform)` 在 Windows/macOS 生成哈希前将规范化路径转小写，Linux 保留大小写；同一工作区 `D:\Repo` / `d:\repo` 不再分裂成两个项目层。
- **旧键迁移**：schema v15 新增 `scope_aliases(alias, canonical, created_at)`；`legacyProjectKeyFromCwd` 保留旧算法，`ensureProjectAlias` 在 `openStore(process.cwd())`、`attachSession`、`scopeForSession` 把当前路径可推导的旧键迁移到 canonical 键，并同步 `agent_project:*` 与 `project_path:<scope>`。
- **迁移安全**：只迁移能由完整路径确定的旧键，不按 basename 猜测；`chunks` 的 `(hash, scope)` 活跃唯一索引冲突时，目标行保留，源行 tombstone，不硬删、不覆盖；迁移幂等并由 `scope_aliases` 留痕。
- **真实库副本验证**：`proj:全息记忆#deff23` → `proj:全息记忆#30534c`，40 条 notes、12 条 facts、12 条 edges 保留；`--scope project` 重新命中，重开无重复迁移。

### 修复 · P3 收尾
- **资产完整性**：`scripts/check-semantic-assets.mjs` 对 11 个模型/WASM/许可证文件同时校验字节数与 SHA-256，防止同长度替换。
- **体积口径**：检查输出改用 `MiB`（11 files, 37.5 MiB），发布文档标注 MB/MiB 口径。
- **署名**：`ATTRIBUTION.md` 补充 `Xenova/bge-small-zh-v1.5` ONNX 导出来源。
- **scope NULL 口径**：明确 `notes` 的 `scope` NOT NULL 不包含 NULL；`facts`/`chunks`/`edges` 的 legacy NULL 继续按 global 可见，仅用于兼容旧库，不改变现有查询。
- **reindex 计数**：`memory_reindex` 的顶层 `processed` 明确定义为当前向量后端的行数，语义回填数量始终在 `semantic.processed` 子对象中；不把两种计数混成一个数字。
- **文档计数**：按真实 MCP `tools/list` 修正为 25 个工具（23 个内核 + 2 个适配器），同步修正 HTTP 适配器 README 的 20 条路由与 Node 版本声明；`check-docs` 增加 MCP 工具数与适配器路由数门禁，防止再次漂移。

### 测试与发布
- 新增 `test/scope-alias.test.mjs`：Windows/macOS 同键、Linux 保持大小写、旧 scope 迁移与重开幂等、chunk 冲突 tombstone。
- 完整 `npm test` **288/288** 通过；`npm run check` 同步为 23 工具、20 路由、31 ADR、schema v15、3.9.4；`semantic assets OK: 11 files, 37.5 MiB`。

## [3.9.3] — 2026-11-21

### 修复 · 语义索引生命周期（复核 RECHECK-3.9.2）
- **陈旧向量**：`flushSemanticPending` 的待处理项增加版本号；amend / replace 在推理飞行中覆盖同一 key 时，旧快照不再写入或删除新条目，避免“旧文本向量永久保留、新文本永不入索引”。
- **派生 GC**：`memory_forget`、`memory_compact` 与 `memory_amend` / dream replace / consolidate / rollback 同步清理 `semantic_vectors`；启动时按 schema 版本执行一次孤儿向量清扫。删除/替代后的向量不再占磁盘。
- **队列可观测**：语义队列满时不再静默丢弃；`semantic.dropped`、`lastDropAt` 进入 `memory_status` 与 `/omni-memory/status`。
- **失败退避**：语义写入/查询失败按 1s→30s 指数退避，状态暴露 `failureCount` 与 `retryAt`；冷却期内搜索直接走词面/hashed/图，不再反复加载损坏模型。
- **回填租约**：TTL 从 600s 缩短为 120s，并在每批 worker 处理前续租；崩溃后最多 2 分钟即可被其他宿主接管，长回填不会被误抢。
- **强制重算**：`memory_reindex({semantic:true, semanticForce:true})` 会先清当前签名再按源文本重建，修复历史陈旧向量；`semantic` 状态新增 `forced` 结果字段。
- **清理**：`dispose` 释放 worker timer 与 exit listener；`semantic_vectors` 启动清扫使用 `semantic_gc_version` 标记，避免每次启动重复全表删除。
- **测试**：新增“遗忘/修订清理陈旧向量”和“首次 flush 期间 amend 不被旧快照吞掉”用例；完整 `npm test` **285/285** 通过；`npm run check` 同步为 23 工具、20 路由、30 ADR、schema v14、3.9.3。

## [3.9.2] — 2026-11-21

### 新增 · 默认零配置真语义检索
- **模型随包**：新增 `lib/semantic-embed.mjs`，使用 `BAAI/bge-small-zh-v1.5` int8 ONNX（MIT）+ `onnxruntime-web` WASM + HuggingFace tokenizers WASM，进程内 CPU 推理。用户不需要安装 Ollama / LM Studio、不需要拉模型、不需要 API key；默认离线。包体增加约 39MB，其中模型权重 23.9MB、WASM 运行时 14.8MB。
- **schema v14**：新增 `semantic_vectors(kind, owner_id, model, dim, vec)` 与 `semantic_vectors_model` 索引；`model` 存签名 `local:bge-small-zh-v1.5:int8:512`，与旧 hashed `vectors` 完全隔离，老库可边服务边回填。
- **四路融合**：检索从词面 / hashed 或远程向量 / 图三路，扩展为词面 / hashed 或远程向量 / 本地语义 / 图四路 RRF；权重为词面 1、hashed/远程 1、本地语义 2、图 0.5（等权时全量 MRR 只有 0.938，加权后 0.979）。`memory_search` 命中新增 `semanticScore`，`via` 可为 `semantic`。
- **后台回填**：新写入进入内存队列，后台 worker 每批 8 条写入；检索前先冲刷一小批待处理项，保证同轮写入后立刻可召回；旧库首次打开先检查是否缺向量，有才启动回填；回填持有 `semantic-backfill` 跨进程租约，进程退出即释放，已索引库启动时不加载模型。`memory_reindex({semantic:true})` 可强制回填。
- **状态可见**：`memory_status` 与 `/omni-memory/status` 新增 `semantic` 块（`enabled/model/dim/pending/indexed/running/backfillDone/lastError`）。
- **质量实测**：黄金集 20 条语料 / 24 个问题，本地语义单独 recall 1.000、MRR 0.979；旧 hashed 混合 MRR 0.927，纯词面 0.776。冷加载 208ms，RSS 216MB，20 次查询 191ms（约 9.5ms/query）。语义阈值取 0.25；真改写对 0.479–0.621，不相关中文约 0.217。
- **发布闸门**：`scripts/check-semantic-assets.mjs` 校验模型、tokenizer、WASM 与许可证文件的存在与字节数，缺文件或截断会让 `npm run check` 失败；`models` 加入 `package.json` 的 `files`；`engines` 改为 `>=22.13`（本机 Node 22.23.2 实测）。
- **测试**：默认测试进程设置 `OMNI_DISABLE_SEMANTIC=1`，只有显式 `boot({ semantic: true })` 才加载 216MB 模型；新增本地语义改写召回用例。完整 `npm test` **283/283** 通过；`npm run check` 同步为 23 工具、20 路由、29 ADR、schema v14、3.9.2。
- **降级**：模型缺失、WASM 加载失败、内存不足或推理异常时语义路线返回空并写 `lastError`，词面 / hashed / 图路线继续工作；`OMNI_DISABLE_SEMANTIC=1` 单独关闭，`OMNI_DISABLE_VECTOR=1` 同时关闭 hashed/远程与本地语义（诊断用）。

## [3.9.1] — 2026-11-21

### 修复 · 复核发现的边界问题
- **英文自动捕获（B1）**：`lib/capture-rules.mjs` 改用 `Intl.Segmenter` 分句，英文句点、缩写和中文标点都能正确拆分；长英文转录不再被当成单条 >400 字符整段丢弃。
- **备份候选幂等（B2）**：`memory_import` 的候选去重改为按 `hash + scope` 查任意状态，旧 pending 快照不会把本地已接受/已拒绝的候选重新灌回队列。
- **scope 大小写（B3）**：`all` / `project` / `global` 在写入、ingest、候选、巩固、搜索、列表等入口统一大小写归一化；`ALL`、`All` 不再能绕过 `scope=all` 拒写。
- **rerank 分数（M-2）**：原融合分与 rerank 分先各自归一化到 0..1，再按 25/75 混合；exact `problemKey` 命中改为硬优先排序，不再被高分弱命中反超。负 logits 不再被 `score > 0` 误判为无信号；只对 top-20 候选调用重排，成本有上限。
- **隐私告知（M-1）**：README、DESIGN NFR-08、THREAT-MODEL 明确说明 `OMNI_RERANK_*` 会外发 query 与候选正文，敏感数据建议自建端点。
- **候选审核原子性**：`reviewNoteCandidate` 的 accept/reject 现在包在单个 `BEGIN IMMEDIATE` 事务内；事务内重新读取 pending 状态，写 note 与更新候选状态同进同退，不再出现“note 已写、候选仍 pending/未更新”的半状态。
- **候选字段保真（F1）**：accept 落 note 时保留候选原始 `ts`，并用 `confidence` 映射 `importance`，不再硬编码 0.55 / now()。
- **满结果去重（低）**：`finalizeHits` 不再在达到 limit 时提前退出，排位靠后的 note/fact 仍可替换同文本 chunk，替换后按分数重排。
- **画像边界（低）**：`capProfileLines` 清理尾部空标题；`addSection` 只有标题加首条内容能放下时才写标题，避免空的 `## 当前项目`。
- 测试：新增英文拆句 1、scope 大小写 1、rerank 负分 1、exact 保护 1；完整 `npm test` **280/280** 通过；`npm run check` 文档计数同步为 23 工具、20 路由、schema v13、3.9.1。

## [3.9.0] — 2026-11-21

### 新增 · 自动捕获、经验巩固与检索重排
- **会话自动捕获闭环（P0）**：schema v13 新增 `note_candidates`；`memory_ingest` 把任意宿主的 user/assistant 轮次写入转录，并按确定性规则抽取最多 3 条 pending 候选（不调用模型、不直接写正式笔记）。`memory_candidate` 提供 list/accept/reject，接受后才落为 note，拒绝保留 `reason`。`scope=all` 拒写，单条上限 4000 字，默认候选范围当前项目 + global。新增 3 条 loopback HTTP 路由与 `omni ingest/candidates/candidate` CLI；`omni ingest --stdin` 可直接解析 Claude Code hook JSON。
- **经验巩固（P1）**：`memory_consolidate` 按同一 `problemKey` 与精确 scope 合并活跃笔记。默认 dry-run；`apply` 生成 `source: consolidate:<ids>` 摘要，按 `[已验证]/[未验证]/[失败尝试]/[已过期]` 分组，汇总来源反馈计数，旧行只写 `superseded_by`，不删除。新增 `/omni-memory/consolidate` 与 `omni consolidate`。
- **分层画像（P1）**：注入画像与 `memory_profile` 统一为 `## 全局` → `## 当前项目`（跨项目视图为 `## 其他项目`）→ `相关事实：`，不再把全局规则和项目规则混成无边界列表；仍受 1200 字预算与 `capProfileLines` 兜底。
- **可选 cross-encoder rerank（P1）**：新增 `lib/rerank-provider.mjs`，支持 Cohere / Jina / SiliconFlow / 自建兼容端点；`OMNI_RERANK_*` 配置后对融合结果重排，未配置时零额外延迟，失败时静默回落。`memory_search` 增加 `rerank` 开关。
- **本地语义嵌入入口**：`OMNI_EMBED_PROVIDER` 新增 `ollama`、`lmstudio` 预设，仍不内置模型；默认 hashed 向量保持零配置可运行。
- **核心拆分**：候选抽取规则移入 `lib/capture-rules.mjs`，新增 `test/capture-rules.test.mjs`；重排提供方独立为 `lib/rerank-provider.mjs`。
- **备份完整性**：`memory_export` 快照新增 `candidates`（默认含全部待审/已审候选，`activeOnly` 只导 pending）；`memory_import` 按 `hash + scope` 只恢复 pending 候选，避免把已接受/已拒绝的审计行重新灌回队列。
- **检索去重优先级**：同一段文本同时命中转录 chunk 与已接受 note 时，最终结果优先保留 note/fact，不再让原始 chunk 把结论遮住；补回归断言。
- 测试：新增 ingest 7 项、consolidation 4 项、rerank 3 项、capture rules 4 项、候选备份 1 项；完整 `npm test` **276/276** 通过；`npm run check` 文档计数同步为 23 工具、20 路由、schema v13、3.9.0。

## [3.8.0] — 2026-11-21

### 变更 · 项目更名与跨宿主定位
- GitHub 仓库由 `wangzhen110/dsh-omni-memory` 更名为 `wangzhen110/omni-memory`；包名由 `@local/dsh-memory` 改为 `@local/omni-memory`。
- 定位从「DSH 长期记忆插件」改为「任意 AI 宿主的长期记忆库」：DSH 仍是原生插件入口，MCP / HTTP / OpenAPI / CLI 是第一等接入方式，不再把 DSH 写进项目名。
- 数据目录、`omni.db` 文件名、`/omni-memory/*` 路由、工具名与协议面全部不变；已有记忆无需迁移。
- DSH 旧安装需要移除 `@local/dsh-memory` 后安装 `@local/omni-memory`，两者不要同时启用；共用同一份数据库。

## [3.7.2] — 2026-11-21

### 新增 · 宿主适配层
- **`GET /omni-memory/packet`**：无 MCP 宿主的预检索出口。返回画像、用户设定与当前任务相关记忆的可注入文本；支持 `scope` / `cwd` / `budget` / `limit`，`format=text` 可直接粘贴到对话开头。
- **`GET /omni-memory/openapi.json`**：导出 OpenAPI 3.0 描述，供只支持 OpenAPI / function calling 的客户端接入。
- **`POST /omni-memory/tool`**：受限 HTTP 工具桥，暴露 `memory_write`、`memory_search`、`memory_solution_report`、`memory_feedback`、`memory_get`、`memory_amend`、`memory_profile`、`memory_timeline`；导出、导入、dream、compact、reindex 等维护操作仍留在 MCP/CLI。写操作要求 `x-omni-csrf: 1`。
- **文档**：新增 [`docs/HOST-ADAPTERS.md`](HOST-ADAPTERS.md)，明确 DSH 原生 / MCP / OpenAPI / 闭源聊天端四类宿主的接入路径与安全边界。
- 测试：新增 `test/host-adapter.test.mjs` 4 项（packet 画像与召回、项目隔离与文本模式、OpenAPI、tool 桥），完整 `npm test` 257/257 通过。

## [3.7.1] — 2026-11-21

### 修复 · 3.7.0 复核报告（N-1 / N-2 / N-3）
- **N-1 `memory_amend` 字段保真**：修订时透传 `contested`、`verification`、`verified_at`、`recall_count`、`last_recall_at`、`useful_count`、`misleading_count`；`source` 保留原出处，`reason` 以 `[amend]` 追加进 `evidence`，不再覆盖原始来源。修订不会清零已验证状态或质量信号。
- **N-2 跨项目越权**：`memory_feedback` 与 `memory_amend` 接收 `toolContext`，默认按当前项目 + global 过滤；跨项目操作必须显式 `scope='all'`。与 `memory_get` 的隔离语义对齐，补跨项目拒绝回归用例。
- **N-3 命名纠正**：对外字段由误导性的 `recallCount` / `lastRecallAt` 改为 `feedbackCount` / `lastFeedbackAt`；物理列名保留以兼容 schema v12，不再声称“每次召回都计数”。
- 测试：新增 2 项回归（字段保真、跨项目拒绝），完整 `npm test` 253/253 通过。

## [3.7.0] — 2026-11-21

### 新增 · 与竞品对齐的记忆质量闭环
- **召回质量反馈**：`notes`/`facts` 增加 `recall_count`、`last_recall_at`、`useful_count`、`misleading_count`（schema v12）。新增 `memory_feedback`，搜索命中返回反馈计数与 `quality`，排序使用 Bayesian 平滑后的 `feedbackBoost`——错误召回会被后续投票压下去，不再反复污染上下文。
- **渐进披露**：新增 `memory_get`，用 `{kind,id}` 一次展开最多 20 条完整记录，默认当前项目 + global，跨全部项目需显式 `scope=all`；补齐 `memory_search` 只给 400 字片段后的读取断点。
- **笔记修订链**：新增 `memory_amend`，修订生成新 revision，旧行 `superseded_by` 指向新行并保留；搜索只返回新行，旧行留给审计与回滚。
- **检索质量门禁**：`bench/golden.mjs` 从“只打印”改为断言 `recall ≥ 0.85`、`MRR ≥ 0.9`，CI 增加 `bench:golden`；同时移除 note/fact 文本分的 0.6/0.7 地板，让 `Math.max(textScore, matchRatio)` 真正参与排序。默认后端实测 MRR 0.927、recall 1.0。
- **导入导出**：`memory_import` 的 notes/facts 合并保留四列反馈计数；`memory_export` 的 `SELECT *` 快照自然包含。
- 测试：新增 `test/quality-loop.test.mjs` 5 项；完整 `npm test` 251/251 通过。

## [3.6.1] — 2026-11-18

### 修复 · 按用户层面功能测试报告（14 项）
- **安全**：`POST /mcp` 补同源与 CSRF 防护。跨站 `Origin` 直接 403；无 `Origin` 时必须是 `application/json` 或带 `x-omni-csrf: 1`，跨站表单的 `text/plain` 被挡。REST 行为不变。
- **去重**：笔记写入先 `trim()` 再查重（与 chunks 对齐），前后空格/尾随换行不再产生重复条目。
- **权重**：`memory_write` 的 `importance` 默认从 0.5 降到 0.35；非数字或越界（<0、>1）直接报错，不再把 `5`/`-1` 写进库。
- **persona**：提炼时过滤标题残片——含 Markdown 标记、`——`、多个分句或章节引用开头的值不再进入「偏好」。
- **参数校验**：`memory_search` 的 `limit` 非数字/越界报错；`contradicts` 中无法解析的 id 通过 `contradictsIgnored` 显式返回；新项目层写入返回 `scopeNew:true` 提示。
- **长度**：笔记超过 4000 字拒绝入库并提示拆分；画像最终字符串按 1200 字硬截断（标题与换行计入预算）。
- **一致性**：`memory_forget` 失败时返回 `forgotten:false` + `reason`，与 `memory_restore` 同形；`memory_compact` / `memory_dream` 的描述注明纯 MCP 宿主下的空操作语义。
- **schema**：`memory_write` 不再要求所有 kind 都带 `text`（fact 可只给三元组），服务端仍按 kind 校验。
- 版本号统一为 3.6.1。

### 安全与可靠性 · 2026-11-20 审计 P0/P1 加固
- **P0 `/mcp`**：在原有来源校验前先做 socket 回环校验；`omni serve --bind 0.0.0.0` 不再把全工具面暴露给远端。
- **P0 规则文件**：托管区块标记不成对或出现多块时直接拒绝改写；CLI 跳过并保留用户原文，不再吞掉孤立 `start` 后的正文。
- **P1 有争议事实**：`memory_profile` 与 persona 证据只读取 `contested = 0`，避免未决结论污染画像。
- **P1 启动租约**：`migrate()`、FTS/向量回填、远端状态恢复全部在维护租约内执行；租约不可得时拒绝读取未迁移库。
- **P1 租约释放**：租约写入持有者 token，释放时按 token 条件删除，过期持有者不会误删新持有者的租约。
- **P1 MCP 协议**：`id: null` 按合法请求处理；通知（无 `id`）对 initialize/list/ping/资源读取等一律不回帧；内部异常也只在存在 `id` 时回复。
- 新增回归用例：孤立标记、`id:null`/通知、contested 事实、6 进程并发租约。测试 246 / 246。

### 稳定性 · 2026-11-21 二次评审复核
- **并发首次打开竞态**：`PRAGMA busy_timeout` 提前到 `journal_mode = WAL` 之前；多进程同时首次打开不再偶发 `database is locked`。
- **Windows 测试清理**：并发测试改用带条件重试的临时目录清理；`EBUSY` 不再把功能测试误判为失败。
- **project 伪层级回归**：新增 `/search?scope=project` 与 `/node?scope=project` 用例，锁定「跨全部项目层、排除 global」的语义。
- 连续 20 次并发用例、3 次完整测试均通过；测试 246 / 246。

### 版本
- 3.6.0 → 3.6.1；测试 246 / 246。

## [3.6.0] — 2026-11-18

### 改进 · 面板星图移植客户端 MemoryGraph
- 面板星图不再另写简化版，直接移植 `client.js` 里已有的 `MemoryGraph`：四旋臂螺旋、`yaw/pitch` 三维旋转 + 透视投影、深度衰减、三层辉光、虚线 mentions/实线事实箭头。
- 背景星尘 12000 颗（暖芯冷边、闪烁、深度亮度），叠加两层星云与暖色核心辉光；俯角默认 `-0.55`，旋臂全貌可见。
- 交互与 DSH 客户端一致：拖拽旋转（`yaw += dx*0.006`，`pitch` 限 ±1.3）、惯性衰减、闲置 2.5s 后自转、滚轮 0.45–2.8 缩放、16px 拾取、hover 提示、点击节点查详情。
- 保留自适应降质（帧耗时 > 34ms 时按 stride 抽稀背景星）与窗口隐藏暂停。

### 版本
- 3.5.1 → 3.6.0；测试 242 / 242。

## [3.5.1] — 2026-11-18

### 修复 · 独立面板星图
- 默认视图由 `scope=global` 改为 `all`：记忆几乎都在项目层时，全局视图只剩一圈无连线的散点。
- 布局改为螺旋银河：半径与权重决定旋臂位置，`spin` 随半径变化，另加 1500 颗星尘与脉动核心；参数沿用 three.js "Galaxy Generator" 的公开做法（branches / spin / randomness），零依赖用 Canvas 2D 实现。
- 恢复持续旋转：`requestAnimationFrame` 循环，切走页签或窗口隐藏时停止，回来再启动。
- 交互修复：拖拽平移、滚轮以光标为中心缩放、悬停高亮、点击节点选中并查询详情；指针事件不再依赖画布预先有尺寸。
- 背景星点改用独立随机：原先复用节点 id 的 FNV 哈希，`star#N` 相邻编号相关，背景被画成一条斜线。
- 支持 `?tab=map` 深链直接打开星图。

### 版本
- 3.5.0 → 3.5.1；测试 242 / 242。

## [3.5.0] — 2026-11-18

### 新增 · 多进程并发：多个 AI 客户端共用一份记忆
- `PRAGMA busy_timeout`（默认 5000ms，`OMNI_BUSY_TIMEOUT_MS` 可调，上限 60s）：写锁被占时等待而不是立刻 `SQLITE_BUSY`。
- `PRAGMA journal_size_limit = 16MB`：多读者场景下给 WAL 设上限。
- 去重检查全部搬进 `BEGIN IMMEDIATE` 事务：笔记按 `(scope, text)`、转录按 `(hash, scope)`、事实按 `(subject, relation, scope)` 在写锁内复查，输的一方返回 `deduped: true`，不再各插一条。
- `meta` 租约：`lease:open-maintenance`（迁移 + 索引回填）、`lease:dream`（定时校验）由全机一个进程持有，其余进程跳过而不是重复全量扫描。
- 新增 `test/concurrency.test.mjs` + `test/fixtures/concurrency-worker.mjs`：6 个真实进程同时写一个临时库，24 条不同文本全部落库，3 个进程写同一段文字只留 1 条。

### 文档
- 新增 ADR-028（多进程并发）；DESIGN 增加 NFR-12，NFR-10 更新为 242/242。
- REFERENCE 增补并发章节与 `OMNI_BUSY_TIMEOUT_MS`。

### 已知边界
- 写仍是串行（SQLite 单写者），几十进程持续写入会排队；个人机场景不做写队列。
- 画像缓存 30s 是每进程独立的，其他窗口刚写的规则最多 30s 后才进入本窗口注入；要即时一致请调 `memory_context`。

### 版本
- 3.4.0 → 3.5.0；测试 242 / 242。

## [3.4.0] — 2026-11-18

### 新增 · 多宿主收尾：规则固化、HTTP 传输、独立面板
- `hosts/shared/`：抽出三个入口共用的 `boot.mjs`、`headless.mjs`、`context-tool.mjs`、`rules.mjs`；MCP 与 HTTP 复用同一个协议内核，不再各写一套。
- `hosts/mcp/server.mjs` 重构为 `createProtocol()`（传输无关）+ stdio 包装；新增 `prompts/list|get`（`omni-bootstrap`）、`resources/list|read`（`omni://rules`）；通知类消息静默处理。
- 规则固化：同一份 `RULES_TEXT` 走五条通道——`initialize.instructions`、prompt、resource、`memory_rules` 工具、写进项目规则文件。`applyManagedBlock()` 幂等，可挂在 SessionStart 钩子上反复执行而不改脏文件。
- 新增 `hosts/cli.mjs`：`omni rules | context | search | serve | mcp`；`context` 直接输出纯文本上下文，供 hooks 拼接。
- CLI 补成完整入口：新增 `write` / `report` / `forget`（与 MCP 走同一套工具实现）、`context --stdin`（直接吃钩子 JSON）、`search --problem-key / --status / --kind`。
- 新增 `hosts/http/server.mjs`：实现 `webServer.register` 壳，原样挂载插件 13 条路由；提供 `POST /mcp`（Streamable HTTP 的 JSON 响应模式）、`/health`、`/rules` 与静态面板。
- 新增 `hosts/http/web/`：独立只读面板（记忆 / 星图 / 规则），Canvas 星图支持拖拽、缩放、点选节点查事实。
- 新增 `test/rules.test.mjs`（幂等、追加、替换、文本自洽）与 `test/http.test.mjs`（路由挂载 + HTTP MCP + 面板）。
- 工具数 18 → 19（新增 `memory_rules`）。

### 文档
- 新增 `docs/REFERENCE.md`：按源码与真实 schema v11 逐项核对的机理与接口手册（三层结构、11 张表、写入与检索机理、19 个工具、13 条路由、MCP 协议面、CLI、环境变量、边界、AI 调用剧本）。
- 新增 `scripts/reference-to-memory.mjs` 与 `npm run memory:sync`：把手册按章节拆成笔记写进库，`memory_write` 自身去重保证幂等；章节 `importance` 刻意压到 0.35，避免挤占 1200 字符的常驻画像预算。

### 已知边界
- HTTP MCP 只实现 JSON 响应模式，未提供 SSE 流与 OAuth 鉴权；服务默认只听 `127.0.0.1`。
- 面板只读：写入仍走 MCP 工具或 POST 路由。
- core 仍未拆分，`index.js` 保持单体。

### 版本
- 3.3.0 → 3.4.0；测试 241 / 241。

## [3.3.0] — 2026-11-18

### 新增 · MCP 适配层（可脱离 DSH 运行）
- `hosts/mcp/`：零依赖、纯 stdio 的 MCP 服务，把同一份内核的 17 个 `memory_*` 工具原样暴露给 Claude Code / Cursor / Cline / Codex CLI / Zed，并新增 `memory_context` 作为「画像 + 相关记忆」的一次性引导调用（共 18 个工具）。
- `hosts/mcp/headless.mjs`：最小宿主上下文，只实现插件真正调用的 `tools.register` / `effect` / `on` / `get`；`index.js` 的工具与检索逻辑一行未改，适配层不复制内核。
- `hosts/mcp/server.mjs`：手写 JSON-RPC 2.0（单行一帧、按到达顺序处理、stdout 只走协议），不引入任何运行时依赖。
- `index.js` 新增宿主端口 `attachSession(sessionId, cwd)`：非 DSH 宿主启动时登记工作目录，项目分层沿用同一套 `proj:*` 规则，并持久化到 `meta.agent_project:*`，与其后打开的 DSH 会话共用同一层。
- 数据目录新增 `OMNI_HOME` 优先级（`OMNI_HOME` → `DSH_HOME` → `~/.dsh`）：DSH 与 MCP 默认共用同一个 `memory/omni.db`，不是两份库。
- `test/mcp.test.mjs`：真进程 stdio 契约测试（握手、工具列表、写入、召回、错误路径、未知工具）。

### 已知边界
- MCP 没有系统提示注入点，自动召回退化为「先调 `memory_context`」，靠服务级 `instructions`、工具描述与客户端项目规则三层引导。
- MCP 没有 `session/event` 事件流，原文转录不会自动增长；MCP 侧只有显式 `memory_write` 的内容。
- 无模型复核与 dream 定时校验（缺 `llm` 与定时器）；无 HTTP/SSE 传输。

### 版本
- 3.2.2 → 3.3.0；测试 236 / 236。

## [3.2.2] — 2026-11-18

### 许可
- 许可升级为 **全息记忆个人使用许可 1.1**：只允许个人、非商业使用；禁止任何形式的商业使用，包括直接商用、修改后商用，以及复制、改写、重写、反向工程或提取本软件**源码/架构**后制作商业替代、竞品、商业插件或商业服务。
- `LICENSE` 新增“架构”“商业替代/商业抄袭”定义，并明确“是否保留原代码、文件名或注释不影响禁止条款的适用”。
- README、`ATTRIBUTION.md`、`package.json`、`index.js`、`client.js` 的许可名称与 SPDX 标识同步到 1.1。

## [3.2.1] — 2026-11-18

### 许可
- 许可从 CC BY-NC 4.0 切换为 **全息记忆个人使用许可 1.0**：允许个人非商业使用、学习、复制、修改和非商业分发；禁止任何商业使用，**修改版尤其不得商用**；商用需取得作者书面许可。
- `package.json` 的 `license` 改为 `SEE LICENSE IN LICENSE`；`index.js`、`client.js` 的 SPDX 标识改为 `LicenseRef-Omni-Memory-Personal-Use-1.0`；README 与 `ATTRIBUTION.md` 同步更新。
- `LICENSE` 改为中文权威条款 + 英文非约束性摘要，保留署名、修改标记、免责声明与商业授权渠道。

## [3.2.0] — 2026-11-18

### 故障经验库（ADR-027）
- **Schema v11**：`notes` 新增 `problem_key / solution_status / solution_verified_at / reuse_count / last_used_at`，并建立 `problem_key`、`solution_status` 索引；旧库迁移补齐，旧行按 `unverified` 读取。
- **写入**：`memory_write(kind='note')` 支持 `problemKey / solutionStatus / evidence`；问题指纹归一化为小写、压缩空白、限长 200；同文本重复写入可补写经验元数据。
- **检索**：`memory_search` 的 `query` 改为可选，新增 `problemKey` 精确检索、`status` 过滤、`kind` 过滤；命中返回 `problemKey / solutionStatus / reuseCount / lastUsedAt / verifiedAt / verification / evidence`。
- **排序**：verified `+0.2`、failed `-0.2`、expired `-0.35`，复用次数最多 `+0.15`；融合后再次叠加，避免 RRF 覆盖；精确指纹命中置顶。
- **闭环工具**：新增 `memory_solution_report({ id, outcome, evidence? })`；success 标记 verified、写 `solution_verified_at` 并累计 `reuse_count`，failed/expired 更新状态并清空解法验证时间。
- **备份**：schema 10 → 11；导出自动携带新字段，导入显式恢复并重建索引。
- **界面**：笔记卡片显示「已验证解法 / 失败尝试 / 已失效」与复用次数。
- **边界**：`problemKey / solutionStatus / evidence` 仅允许 note；不把经验写进常驻 prompt，协议放在工具描述与 README，由调用方在遇障时先检索。

### 测试
- **235 / 235 通过**（新增 10 条 `solution-memory` 回归；schema/backup/tools 断言同步 v11 与 17 工具）。
- 基准复核（Node 22.23.2）：10k p95 2.4ms、100k 2.4ms、1M 6.0ms、1M + 5 万向量 + 100 万 bigram 116.8ms；均断言真实命中。

## [3.1.3] — 2026-11-18

### 修复
- **画像跨项目泄漏**：未知项目（`projectKey` 为空）的 facts 只读 `global`，不再回退到所有项目；笔记查询也在 SQL 层过滤当前层，避免其他项目的高权重笔记挤掉全局画像。
- **项目层检索语义**：`scope=project` 只返回 `proj:` 层，不再退回 `all`；`/omni-memory/graph` 同步支持项目层。
- **笔记检索假阳性**：`searchNotes` 不再把 `scope` 字符串参与正文 `matchRatio` 和最近窗口匹配。
- **项目前缀解析**：优先 exact `cwd` 映射，再做唯一共同前缀（≥12）匹配；歧义返回 null；自动 recall 校验 TTL 内项目映射未变。
- **备份完整性**：导出增加 `relations / entity_aliases / persona`；`activeOnly` 排除 `superseded` 笔记和 `valid_to` 失效事实；导入恢复 `facts.cardinality` 并 upsert 前述三表。
- **恢复冲突**：chunk 恢复前检查同 `hash/scope` 已有活跃行，返回结构化 `{restored:false, reason, activeId}`，不再撞 `chunks_hash_active` 唯一索引；HTTP 400 + 客户端错误态。
- **reindex limit**：`backfillVectors` 对 note/fact/chunk 三表共用全局 `limit`，hashed reindex 不再超量。
- **persona 刷新覆盖**：刷新改为 `existing + rules + model` 合并，手工字段保留；证据只取全局层；默认离线规则，`useModel` / `OMNI_PERSONA_MODEL` 才调用模型；面板保存保留自定义字段。
- **judge 改 scope**：事实改 scope 时同步更新同 `src/rel/dst` 的活跃边 scope。
- **基准有效性**：`bench/bench.mjs` 插入 `scope='global'`，新增 `hitTotal / minHitsPerQuery`，`pass` 要求 p95 < 300ms 且真实命中。

### 测试
- **225 / 225 通过**（新增 7 条 3.1.3 回归；persona 默认离线规则测试替换旧宿主模型断言）。
- 基准复核（Node 22.23.2）：10k p95 1.7ms、100k 1.8ms、1M 5.3ms、1M + 5 万向量 + 100 万 bigram 109ms。

## [3.1.2] — 2026-11-17

### 修复
- **导航与面板一起消失**：v3.1.1 加错误边界时覆盖掉了 `const LocalizedView = withLocale(MemoryView);` 声明，`apply()` 里引用未定义变量抛错，客户端插件整体注册失败。
- 恢复声明；新增 `scripts/check-client-load.mjs` 冒烟：在假 loader + 桩 slots/locale 里真正执行 `apply()`，能抓到未定义引用这类 `node --check` 发现不了的问题，已接入 `npm run check`。

## [3.1.1] — 2026-11-17

### 修复
- **面板白屏**：`React.useState` 被误写进星图的 `useEffect` 回调（无效 Hook 调用，挂载即抛错）。已移到组件顶层。
- 新增面板错误边界：渲染异常时显示错误文本与刷新提示，而不是白屏。
- 新增 `scripts/check-client-hooks.mjs` 并接入 `npm run check`：扫描 `useEffect` 体内是否出现 Hook 调用，防止同类问题再次发布。

## [3.1.0] — 2026-11-17

### 设定改为自动提炼（ADR-026 修订）
- `memory_persona({ action: 'refresh' })`：从日常记忆（活跃事实 + 高重要度笔记）提炼称呼/性格/习惯/偏好/其他。
- 证据包括**用户自己的原话**（最近 100 条 user 转录）、活跃事实与高重要度笔记；技术/实现类文本被过滤。规则兜底（称呼/喜欢/习惯/性格句式），模型可用时精炼；两者都经过"技术词/斜杠"合理性过滤。
- 模型精炼：宿主有 `llm` 时用其小型模型输出 JSON，失败自动回退规则；来源记录为 `model` / `rules`。
- 自动触发：每 20 次相关写入且距上次 ≥1 小时，后台刷新一次，不阻塞写入。
- 面板「设定」：显示提炼结果，可修正后保存；新增「重新提炼」按钮。
- HTTP：`POST /omni-memory/persona/refresh`（POST + CSRF + 同源）。

### 测试
- **217 / 217 通过**（新增 6 条：规则提炼、实现笔记过滤、用户原话提炼、直接指令提炼、宿主模型提炼、refresh 路由鉴权）。

## [3.0.1] — 2026-11-17

### 修复
- 星图新增「自转中 / 已暂停」按钮：`prefers-reduced-motion`（Windows 关闭动画效果）仍会默认暂停自动旋转，现在可以显式强制开启，选择存入 localStorage。
- 悬停停转的根因修复随 3.0.0 一起发布（`pointerInside` 未清除）；3.0.1 只是补一个手动开关，避免系统动画设置让用户以为"又坏了"。

## [3.0.0] — 2026-11-17

### 用户设定（ADR-026）
- **Schema v10**：`persona(key, value, updated_at)`，与 notes/facts 分离，不参与检索与 dream 校验。
- 工具 `memory_persona({ action: 'get' | 'set', values })`；面板新增「设定」按钮（称呼 / 性格 / 习惯 / 偏好 / 其他）。
- HTTP `GET/POST /omni-memory/persona`（写操作 POST + CSRF + 同源；参数在查询串）。
- 设定注入在系统提示最前，明确"高于临时指令"；单值 ≤1200 字、总量 ≤4000 字，空值删除。

### 修复
- **星图悬停后不再旋转**：`pointerInside` 在鼠标进入时被置 true 且从未清除，帧循环因此永久跳过自动旋转；现在仅在拖拽时暂停，并补了 `pointerleave` 清理 tooltip。
- **迁移顺序再次修正**：v10 曾插到 v9 之前，导致 v9 库升级后 marker=10 但没有 persona 表；已修正顺序，并把 repair 扩展为"当前版本缺表就补建"（v8/v9/v10 全量检查）。

### 测试
- **211 / 211 通过**（新增 5 条 persona + 2 条迁移：v9→v10、标记已是 v10 但缺表的修复）。

## [2.9.0] — 2026-11-17

### 实体别名与多值画像（ADR-024）
- **Schema v9**：`entity_aliases(alias PK, canonical, updated_at)`；事实 subject 写入前规范化（空白/全角/大小写/首尾标点），再沿别名链解析到规范名。
- 新工具 `memory_link_entity({ alias, canonical, apply })`：默认 dry-run 报告影响面；`apply: true` 合并 facts.subject 与 edges.src，之后经该别名的写入自动落到规范名。
- `memory_timeline` 按规范名查询；object 同时匹配原始写法。
- **画像事实块**：注入与 `memory_profile` 共用，只取 active facts，按 subject·relation 分组，多值关系显示最多 3 个值，与笔记共用 1200 字预算。

### 远程 embedding 加固（ADR-025）
- `OMNI_EMBED_PROVIDER` 预设（openai/dashscope/zhipu/siliconflow）；`OMNI_EMBED_BATCH`（默认 64）分批；`OMNI_EMBED_RETRIES`（默认 2）对 429/5xx 退避重试，其它 4xx 不重试。
- ANN 评估结论：保持有界采样 + 词面补集；引入原生扩展或自研 LSH 需要标注集/重建/回滚，列为独立项目。

### 测试
- **204 / 204 通过**（新增 4 条实体别名/画像 + 3 条 provider 加固；补齐既有 provider 单测）。

## [2.8.0] — 2026-11-17

### 多值关系（ADR-023 从提案到实现）
- **Schema v8**：`facts.cardinality`（默认 `single`）+ `relations` 注册表（cardinality/aliases/updated_at）。
- `memory_write({ kind: 'fact', cardinality: 'multi' })`：同 `subject+relation` 的多个值并存，不再互相过期；未声明的写入沿用注册表基数，默认仍是单值。
- 重复写入同一 object 视为同一条事实（`deduped: true`），不产生重复行。
- scope 隔离保持：项目层写入不会过期全局事实，反之亦然。
- 老库迁移：所有既有事实标记为 `single`，行为不变。
- 迁移顺序修正：v8 步骤曾误插到 v7 之前，导致 v7 库升级时只跑旧步骤；已修正顺序并加防御性修复（版本标记是 8 但缺列时补跑 v8）。

### 测试
- **197 / 197 通过**（新增 4 条多值用例 + 2 条迁移用例：v7→v8 升级、版本标记已为 8 但缺列时的修复路径）。

## [2.7.0] — 2026-11-17

### 索引与远程后端（路线第 4、5 项）
- **bigram 全量重建**：`memory_reindex({ bigrams: true })` 在一次调用内按批重建整个 CJK 两字索引（老库不再需要多次重启）；`vectors: true` 可同时跑向量回填。
- **远程嵌入 provider 集成验证**：新增 3 条真实 HTTP 测试（loopback 模拟 OpenAI 兼容端点）：
  - 探针维度与 signature 持久化，重启后不重新探测；
  - 写入入队、检索时 flush，向量分数出现在结果里；
  - 端点不可达时降级到词面检索且不挂起（<3s）。
- **ADR-022**：进程级鉴权与数据库加密的评估结论——在"宿主进程 + 同用户 + loopback HTTP"模型下插件层无法实现真正的进程认证；应用层加密会破坏 FTS/向量/图索引。措施改为：CSRF/同源、scope 隔离、明示明文风险、建议开启全盘加密。
- **ADR-023**：多值关系与实体消歧的设计提案（关系基数注册表 + 迁移策略），明确未实施与前置条件。

### 测试
- **191 / 191 通过**（新增：bigram 全量重建 1 条、远程 provider 3 条）。

## [2.6.0] — 2026-11-17

### dream 安全化（路线第 3 项）
- **破坏性变更**：`memory_dream({ apply: true })` 默认**只标记**（写 verification/evidence、置 contested、返回 `proposedText`），不再自动替代。
- 批量替代需显式 `commit: true`（apply + commit），文档标注为危险操作。
- 新增 `memory_dream_proposals`（只读候选列表）、`memory_dream_replace({ noteId, confirm: true })`（单条替代）、`memory_dream_rollback({ noteId })`（反替代：复活原笔记、墓碑化生成笔记）。
- HTTP：`GET /omni-memory/dream/proposals`、`POST /omni-memory/dream/replace`、`POST /omni-memory/dream/rollback`（POST + CSRF + 同源）。
- 面板审计视图：被替代的行显示「反替代」按钮。
- 设计边界见 ADR-021：dream 仍是词面启发式，proposals 的 `proposedText` 只是证据摘录，确认者需自己判断。

### 测试
- **187 / 187 通过**（新增 6 条 dream 安全用例；原替代用例改为显式 `commit: true`）。

## [2.5.0] — 2026-11-17

### 1M 行检索（路线第 2 项）
- **根因**：1M 行 p95 911–1452ms 不是单一查询慢，而是两个结构问题叠加：
  1. `ORDER BY bm25(...)` 必须物化全部匹配行，`LIMIT` 无法提前停止；
  2. scope / 活跃过滤发生在 JOIN 采样之后，过滤把样本全部排除时会退化为全表扫描（向量路径同样）。
- **词面检索改为两段式**：最近窗口 LIKE（默认 20,000 行，`OMNI_SEARCH_WINDOW`）+ FTS 无排序采样（120/词）+ bigram 索引反向扫描（200），候选上限内后用原有公式在 JS 打分；scope 过滤在 JS 复核，保证 `LIMIT` 先于过滤生效。
- **向量检索有界**：先取最近 `OMNI_VECTOR_SAMPLE`（默认 5,000）个 owner_id，再补词面候选 id（每层 ≤400），分批取向量与行；不再全表扫描。
- **性能**：1M 行 p95 **1451.8ms → 13.3ms**；1M + 5 万向量 + 100 万 bigram **56.4ms**；10k 2.2ms；100k 5.8ms。
- **质量**：黄金集 lexical MRR **0.776**（不变），lexical+vector **0.927**，recall 1.0。
- **可观测**：`OMNI_PROFILE=1` 时 `/status` 返回 `lastSearch` 分段耗时；bench 支持 `BENCH_VECTORS` / `BENCH_BIGRAM` 派生索引压力。
- 取舍与残余风险见 ADR-020：窗口外旧记忆只靠精确词召回，纯语义旧记忆可能不出现；FTS 采样质量待长期数据验证。

### 测试
- **181 / 181 通过**（新增 2 条：窗口外精确词仍可召回、跨项目 scope 在 JS 复核后不泄漏）。

## [2.4.0] — 2026-11-17

### 备份 / 导出 / 恢复（路线第 1 项）
- **`memory_export`**：生成可移植 JSON 快照（notes / facts / chunks / edges / entities），默认包含墓碑与历史；`activeOnly` 只导出活跃行。向量是派生数据，不导出。
- **`memory_import`**：合并导入，**默认 dry-run**；按内容而非 id 去重；note 的 `superseded_by` 指针在 id 重排后自动重映射；导入后重建 FTS / bigram / 向量。
- **`memory_restore`**：复活单条墓碑化记忆并重建派生索引（事实恢复时同步恢复 edge）。
- **审计视图**：列表默认只显示活跃记忆；`?audit=1` 显示历史（被替代 / 已删除 / 失效），面板新增「审计」「导出」按钮，删除项可一键恢复。
- **HTTP**：`GET /omni-memory/export`（`download=1` 返回附件头）、`POST /omni-memory/restore`（POST + CSRF + 同源校验）。
- 导出/导入的格式与安全边界见 ADR-019，威胁模型同步更新（导出包含全量记忆、导入读取本地路径）。
- **agent→项目映射持久化**：重载插件后、下一条用户消息到达前，工具写入仍能落到正确项目层（此前会 fail-closed 到 global）。真实使用中发现的缺口，已补回归用例。

### 测试
- **179 / 179 通过**（新增 9 条：导出含墓碑、导出路由附件头、导入 dry-run/去重、lineage 重映射、restore、restore 路由 CSRF、审计列表可见墓碑、重载后项目映射持久化、未知 agent 仍 fail-closed）。

## [2.3.3] — 2026-11-17

### 防复发护栏（ADR-018）
- **状态×读取路径矩阵测试**：新增 `test/lifecycle.test.mjs`（7 例），覆盖 active / superseded / tombstoned / contested / expired × global / 项目 A / 项目 B × search / profile / graph / node / list / 重新捕获转录。首次运行即抓到真实泄漏：面板列表仍返回被替代笔记。
- **活跃视图与审计视图分离**：`/omni-memory/list` 默认只返回活跃记忆；新增 `?audit=1` 保留历史（被替代笔记、失效事实）可见，含 verification/evidence/superseded_by。
- **文档一致性门禁**：新增 `scripts/check-docs.mjs`，实测版本、用例数、工具数、路由数、ADR 数并与 README/DESIGN/CHANGELOG 核对，不一致即 `npm run check` 失败。
- **威胁模型**：新增 `docs/THREAT-MODEL.md`，写清资产、参与者、信任边界、现有控制、残余风险与新增路由检查清单。
- **CI**：`.github/workflows/ci.yml` 在 Node 24 上执行 `npm run check` + `npm test`。
- 外部补丁接收流程写入 ADR-018（核对声称文件、隔离分支、dry-run、通读 hunk、独立补测试、真机冒烟）。

### 测试
- **170 / 170 通过**（新增 7 条生命周期矩阵）。

## [2.3.2] — 2026-11-17

### 可靠性（代码级评审修复）
- **历史状态过滤**：`searchNotes` / `searchFacts` / `searchChunks`、向量召回和图游走统一排除 `superseded_by` 与过期的 `valid_to`；画像与自动召回不再注入 superseded / contested 笔记；事实失效时同步失效对应 `edges`。
- **Schema v7**：`chunks.hash` 的全局唯一索引改为按 `(hash, scope)` 的部分唯一索引，墓碑后同文可以重新捕获；`edges` 增加 `scope`，`facts` 增加 `recorded_at`；新增 `bigrams` 表支撑 2 字 CJK 查询。
- **远程嵌入生命周期**：持久化 `remote_dim` / `remote_signature`，重启后恢复维度；固定探针探测维度；旧库缺向量按批回填；新增第 8 个工具 `memory_reindex`（hashed / remote 两种后端均可回填）。
- **Scope 隔离**：HTTP 搜索、画像、时间线、节点详情支持 `scope`；裸请求默认 `global`；未知项目不再继承上一项目；`scope=all` 只读，写入直接报错；删除跨请求的 `lastProjectAny` / `lastRecallAny` 回退；工具调用不再回退到最近一次装配，无 context 时只走 `global`。
- **HTTP 安全**：`forget` 只接受 POST，GET 返回 405；写请求校验 `Origin` 与 `x-omni-csrf` 头；`OMNI_SCOPE_JUDGE` 默认从 `always` 改为 `off`，默认不把正文发给模型；judge 队列上限 256，无 `llm` 时不入队；模型空输出保留规则判定。
- **事务与去重**：`insertChunk`、事实/笔记写入、做梦应用、compact 全部包事务；`transaction()` 使用 `BEGIN IMMEDIATE`，失败回滚；compact 批量墓碑不再留下半截状态。
- **2 字中文**：`searchNotes` / `searchFacts` / `searchChunks` 对 2 字 CJK 查询走 `bigrams` 索引，不再直接退化为 `LIKE` 全表扫描。旧库索引采用增量回填：每次打开每层最多处理 10,000 行，游标持久化在 `meta`，需要完全补齐时多次打开或显式重建。

### 测试
- 新增 `test/fixes.test.mjs` 11 个回归用例（由本仓库独立编写，非评审补丁附带）：superseded / valid_to 过滤、跨 scope 事实隔离、HTTP scope 默认值、`scope=all` 写入拒绝、无 context fail-closed、CSRF（GET 405 / 缺头 403 / 跨站 403）、墓碑后同文重捕、跨项目同文各存一条、`memory_reindex`、v6→v7 迁移。
- **163 / 163 通过**。
- 真实库副本迁移验证：12 notes / 6 facts / 423 chunks 行数不变；`chunks_hash_active` 部分唯一索引建立；`edges.scope` 回填 8/9；`bigrams` 回填 41,241 条。
- 远程嵌入补充**失败退避**：端点不可用时 60 秒内不再探测，避免每次检索叠加超时。

### 文档
- DESIGN 更新到 2.3.2 / schema v7 / 8 工具 / 6 路由 / 新行数；NFR-08 明确“数据库未加密、loopback 无进程级鉴权”的边界；ADR-017 记录 HTTP 安全与默认隐私决策。
- README 更新测试数、配置默认值、隐私边界与 `memory_reindex`。

## [2.3.1] — 2026-11-15

### 许可协议：CC BY-NC 4.0
- 由「仅限个人自用」调整为 **知识共享 署名-非商业性使用 4.0 国际（CC BY-NC 4.0）**：
  - ✅ 允许公开使用、复制、修改、二次开发、借鉴与再分发（含发布修改版）
  - 🚫 禁止任何商业用途（含公司内部生产使用、付费服务、SaaS、外包交付、销售/转售/捆绑收费）
  - ⚠️ 必须署名：保留作者、项目链接、协议声明；修改需注明「已修改」；不得暗示作者背书
- 新增 `ATTRIBUTION.md`：署名最低要求、4 种可直接复制的模板（README/源码头/关于页/英文）、常见问题。
- `index.js`、`client.js` 增加 SPDX 标识与出处注释；`package.json` 的 `license` 改为 `CC-BY-NC-4.0`。
- LICENSE 含 CC 官方英文法律文本 + 中文摘要；商业授权需取得作者书面许可。

## [2.3.0] — 2026-11-15

### 关系线可读化
- **悬停看关系**：鼠标停在线条上，浮出「记忆插件 —包含→ 星图」；「提到」类显示「笔记 提到 实体」。
- **两类线分开画**：事实关系=实线 + 指向 object 的箭头；笔记提到=淡青虚线。
- **聚焦模式**：右上「聚焦」开关。点中一颗星后，只保留它的一跳邻居与相连的线，其余压暗到 22%，杂乱星图立刻变清楚。
- 触控不受影响：线命中判定只在「没有命中节点」时生效，避免抢星点的点击。

### 测试
- **152 / 152 通过**（宿主接口未变，前端改动由真机截图验证）。

## [2.2.1] — 2026-11-15

### 项目列表补全
- **问题**：面板「项目分层」只显示 3 个项目，而侧栏有很多工作区。
- **原因**（不是过滤 bug）：项目层来自真实记忆数据。当时全库只有 `deepseek-harness-插件`、`庆云圈`、`taptap游戏` 三个项目有记录（另有 62 条早期版本遗留的无归属片段），其余工作区从未被捕获过。
- **修复**：扫描 `$DSH_HOME/sessions` 下 DSH 记录的工作区目录，把**所有工作区**都列进「项目分层」，无记忆的显示「暂无记忆」并且不可点击（避免用伪造的 scope 制造重复项）；临时目录与内部 IM 工作区被排除。
- 目录名编码存在歧义（`-` 同时表示分隔符和字面量），因此只用于展示标签，去重采用归一化后缀匹配，绝不用它推导 scope。
- 标题显示总数：「项目分层 · 共 N 个（含暂无记忆）」。

### 测试
- **152 / 152 通过**（新增 2 例：无记忆工作区可见、有数据层排在占位层之前）。

## [2.2.0] — 2026-11-15

### 点星弹卡 + 搜索高亮
- **点星弹卡**：在星图上单击任意记忆节点，右侧浮出记忆卡——笔记显示全文、层级、重要度，可一键遗忘；实体显示它的关系三元组。
- **拖拽不误触**：按下后位移超过 4px 才算拖拽，松手不会弹卡。
- **搜索高亮**：抽屉里搜索后，命中的笔记与实体在星图上亮起**脉冲光环**，未命中的节点自动压暗，一眼看到结果落在哪。
- **节点详情接口**：新增 `GET /omni-memory/node?node=n:<id>|e:<name>`，仅 loopback 可访问；笔记返回全文与元数据，实体返回关系列表。

### 测试与版本
- 自动化用例：**150 / 150 通过**（新增 3 例：节点详情、实体关系、未知节点 404）。

## [2.1.0] — 2026-11-15

### 整屏星图
- 打开「全息记忆」即为**全屏星系**：画布铺满整个面板，记忆星图作为背景主体。
- 列表改为**右侧浮层抽屉**：默认隐藏，点「列表」展开；抽屉内含搜索、统计、项目分层、笔记/事实列表、翻页与遗忘。
- 顶部悬浮工具条：搜索框、搜索/重置、列表开关、刷新，全部半透明玻璃质感，叠在星图上。
- 左下角常驻统计（笔记/事实/片段/争议）。
- 分层切换（全局 / 各项目）仍在星图左上角。
- 折叠按钮在全屏模式下隐藏（全屏即展开）。

### 稳定性
- 全屏画布仍走 Canvas 2D 手写投影，零依赖；保留自适应降级、省电暂停、`prefers-reduced-motion` 支持。

## [2.0.0] — 2026-11-15

### 稳定性与上架加固
- **自动降级**：星图渲染异常时停止绘制并显示降级提示，面板其余功能不受影响（错误边界 + 循环 try/catch）。
- **性能自适应**：按帧耗时自动降低背景星绘制密度（1→2→3 步进），低配机器自动保帧率。
- **省电**：面板不可见（`document.hidden`）时暂停绘制；提供「收起/展开星图」按钮，收起后完全停止渲染。
- **无障碍**：尊重 `prefers-reduced-motion`，开启时关闭自动旋转，仅保留手动拖拽。
- **尺寸健壮性**：改用 `ResizeObserver` + 窗口 resize 双保险，画布尺寸为 0 时跳过绘制。
- **零依赖不变**：星图仍为 Canvas 2D 手写投影，不引入 WebGL/three.js（探索结论：DSH 渲染进程的 WebGL 输出不可用，见 ADR-016）。
- **上架元数据**：补齐 `license`、`keywords`、`README.md`、`LICENSE`，`files` 包含市场所需文件。

### 测试与指标
- 自动化用例：**147 / 147 通过（100%）**。
- 版本 2.0.0 表示可上架的稳定基线，而非功能冻结。

## [1.9.1] — 2026-11-15

### 尝试与回滚
- 尝试把星图升级为手写 **WebGL2**（GLSL 粒子 + 差速旋转 + bright-pass/blur 真 bloom + 程序化星云，零依赖）。着色器编译、`getContext('webgl2')`、离屏帧缓冲均成功，调试行显示 `gl 1859x460 dpr=1`、数据 `12/6200`，但画布在该 Electron 渲染进程中始终输出**空白白屏**（无 GL 错误、无 JS 异常）。
- 判定为渲染进程的 WebGL 合成限制（软件/禁用 GPU 路径下帧缓冲不落地，或 asar 渲染进程的 GL 上下文被回收），继续盲调成本过高，**回滚到已验证的 Canvas 2D 旋臂星系**（v1.9.0 观感）。
- 同时清理了 WebGL 尝试遗留的死代码（GL 常量、mat4 辅助、重复 RNG）。

### 结论
- 想达到 three.js 级效果，需要先解决该渲染进程的 WebGL 输出问题（或改用可离线打包的 three.js + 独立窗口），不是在组件里换 API 能绕过的。
- 当前交付：Canvas 2D 星系（1500 星 + 星云 + 分层切换），147/147 用例通过。

## [1.9.0] — 2026-11-15

### 重做（FR-29：记忆星图 → 旋臂星系）
- 视觉重写，参考开源程序化星系做法（4 条旋臂、半径按平方根分布、臂宽与厚度随半径衰减、叠加发光、蓝→暖色渐变，见 threejsroadmap 的 galaxy 实现与 open-design 的 particle-galaxy 示例）：
  - 1500 颗背景星（暖色/蓝色双色带、闪烁、深度衰减）
  - 记忆节点落在旋臂上，笔记=青色、实体=暖金色，带三层辉光
  - 星云径向渐变 + 明亮核心
  - 拖拽旋转、滚轮缩放、惯性、空闲自转、悬停标签
- **分层星图**：顶部切换「全局 / 各项目」，每层一张独立星图（`/omni-memory/graph?scope=global|<项目键>`），接口同时返回 `scopes[]` 目录（每层的事实/笔记计数）。
- 图数据改为按 scope 从 facts/notes 直接构建，项目图不会混入全局星，反之亦然。

### 测试与指标
- 自动化用例：**147 / 147 通过（100%）**；新增「全局图与项目图互不混入」用例。

## [1.8.1] — 2026-11-15

### 修复（重启后「连不上记忆服务」）
- 根因：DSH 在 **`/api` 前缀**上注册了连接鉴权（`connection.admit`），未带浏览器会话凭证的请求直接返回 `401 unauthorized`。插件原来的 `/api/memory/*` 路由正好撞在这个前缀下，重启后宿主开始拦截，面板 `fetch` 拿到非 JSON 响应、走异常分支，显示「连不上记忆服务」。
- 修复：记忆路由整体迁到 **`/omni-memory/*`**（宿主当前只守卫 `/api`）；宿主与客户端两半同步更新，`curl /omni-memory/status` 返回 200 已验证。
- 教训记录：DSH 插件自建 HTTP 路由**不要放在 `/api` 前缀下**，那是宿主 client-connection 的保留前缀。

### 测试与指标
- 自动化用例：**146 / 146 通过（100%）**（用例路径同步更新）。

## [1.8.0] — 2026-11-14

### 新增（FR-29：记忆星图）
- 面板顶部常驻**星图**：实体是星、开启中的事实边是连线、笔记挂到它提到的实体上。
- 交互：拖拽旋转（带惯性）、滚轮缩放（0.45–2.6）、空闲 2.5 秒后自动缓慢旋转、悬停显示节点标签。
- 视觉：斐波那契球面分布、深度透明度、径向辉光、视差背景星点；投影半径按画布高度自适应，铺满整条画布。
- 新接口 `GET /api/memory/graph`：节点 ≤300（180 实体 + 120 笔记），无悬空连线；空库返回空图。
- 星图包在错误边界里：渲染异常时显示原因而不是静默消失。

### 决策
- 用 Canvas 2D 手写 3D 投影，不引入 three.js（客户端是单文件、无打包步骤），见 ADR-016。

### 测试与指标
- 自动化用例：**146 / 146 通过（100%）**；新增 `test/graph-view.test.mjs`（5 例）：实体/连线生成、笔记挂载、节点上限与无悬空边、空库、仅 loopback。

## [1.7.0] — 2026-11-14

### 修复
- **项目视图看不到"只有转录、没有笔记"的项目**：转录由系统自动捕获，笔记由模型按判断写入，某项目可能只有前者。此前列表只查笔记/事实，导致另一个项目看起来是空的。
- 列表路由新增 `projects[]`：按项目汇总笔记 / 事实 / 转录条数与最近活动；精确项目键下额外返回最近 20 条 `chunks[]`。
- 面板「项目」筛选改为项目卡片列表（名称、三类计数、最近活动），点击进入该项目查看笔记与最近转录，并提供「返回项目列表」。

### 测试与指标
- 自动化用例：**141 / 141 通过（100%）**；新增 `test/project-view.test.mjs`（3 例）：项目汇总含转录计数、精确视图只返回本项目转录、只有转录的项目仍可见。

## [1.6.6] — 2026-11-14

### 文档与数据
- 记录冲突阈值 0.9 的实测依据：语义改写对余弦仅 0.688，字面近似对 0.913；**不降低阈值**，语义重复交给模型复核或人工。
- 清理一条与 note #14 语义重复的旧规则（note #9 墓碑化，行保留可审计）。
- 新增 `DESIGN.md` 第 14 节「配置项与默认值」，12 项环境变量的默认值、成本、依据集中记录。

## [1.6.5] — 2026-11-14

### 修复与改进
- 真实宿主的 `AssembleContext.scope.id` 是**截断 id**（如 `session-b707`），与捕获时的完整 id 不符，导致项目回退始终取不到。改为前缀匹配已知会话，且不回退到无关会话。
- `lastJudge` 现在记录**每一次**模型判定（含 `moved: false`），不再只在改判时出现——这样能验证 `always` 模式确实在调用模型。

## [1.6.4] — 2026-11-14

### 修复
- 项目回退改为「id 优先」：装配上下文带 id 时以 id 为准（未知 id 一律视为其他会话，不继承）；只有完全没有 id 时才用最近捕获的项目。上一版的 120 秒时间窗在长回合里会失效。
- `lastInjection.scopeId` 记录装配是否拿到可用 id，便于排查。

## [1.6.3] — 2026-11-14

### 修复
- 重载插件后的第一个回合里，`inbox` 事件早于任何捕获，工作目录尚未登记，`lastProjectAny` 一直为空，导致整轮写入被判成 `no-project`。现在捕获消息时也刷新该回退值，并用「最近一次用户消息 120 秒内」作为使用条件，避免把旧项目泄漏给无关会话。
- 真机复现：重载后连续两条写入返回 `no-project`；修复后应恢复为项目层判定。

## [1.6.2] — 2026-11-14

### 变更
- `OMNI_SCOPE_JUDGE` 默认值由 `auto` 改为 **`always`**：每条写入都让模型复核归属。
- 两条豁免：显式传入 `scope` 的不复核（调用方的决定优先）；没有项目上下文时不复核（无分歧可判）。

### 测试与指标
- 自动化用例：**138 / 138 通过（100%）**；新增「显式 scope 不被推翻」「无项目不调用模型」两例。

## [1.6.1] — 2026-11-14

### 修复
- 装配上下文里的 `scope` 在真实宿主中不总是带 `id`，导致项目判定偶发退化为 `no-project`（写入全落全局）。现回退到「最近一次用户消息所属项目」，并把该回退记录下来。
- 真机验证：note #12 以 `default-to-project` 落项目层，后台 `deepseek-official/deepseek-flash` 复核后改判 `global`，`lastJudge` 记录 from/to/model。

## [1.6.0] — 2026-11-14

### 新增（FR-28：模型复核归类）
- 写入仍按规则立即落层（不阻塞），随后由后台 `llm` 服务复核：含糊项让模型只回答 `global` / `project`，判错则迁移归属并留痕（`lastJudge`）。
- 模式开关 `OMNI_SCOPE_JUDGE=off|auto|always`（默认 `auto`，只复核规则没把握的项）。
- 模型路由：`OMNI_JUDGE_PROVIDER` / `OMNI_JUDGE_MODEL`，否则自动挑便宜的（flash/mini/haiku/small/lite）。
- 复核失败（无服务/超时/抛错）保留规则判定，写入不受影响；`/omni-memory/status` 暴露 `lastJudge`。

### 事故与修复
- 修复过程中误用 PowerShell 文本替换重写 `index.js`，导致 UTF-8 中文被 GBK 往返破坏。已按字节级逆变换 + 逐行重建恢复，1376 行全部通过 `node --check` 与 136 项用例；此后禁止用 shell 改 UTF-8 源文件。

### 测试与指标
- 自动化用例：**136 / 136 通过（100%）**；新增 `test/scope-model-judge.test.mjs`（7 例，假 llm 服务）。

## [1.5.0] — 2026-11-14

### 新增（FR-27：归属判断机制）
- **写入判断**：未显式传 `scope` 时按措辞判定层——跨项目措辞（偏好/以后/一律/铁律…）→ `global`；项目痕迹（本仓库/src//.mjs/构建/部署…）→ 当前项目；含糊时保守落当前项目。结果回传 `scope` 与 `scopeReason`，工具输出显示 `· project (reason)`。
- **检索判断**：`memory_search` 未传 scope 时默认搜「当前项目 + 全局」，不再扫全部层；返回 `scope` 并在输出里标注。
- 事实、笔记、episode 共用同一套判断。

### 修复
- 工具输出里中文被写成乱码箭头（`路`），统一改为 `·`。

### 测试与指标
- 自动化用例：**129 / 129 通过（100%）**；新增 `test/scope-judge.test.mjs`（8 例）。
- 显式 scope 永远优先；同一文本在两层仍是两条记录（既有契约不变）。

## [1.4.2] — 2026-11-14

### 修复
- 面板分页标签把事实算进了笔记区间，显示成 `1–5 / 4`；改为只统计本页笔记数（`1–4 / 4`）。

## [1.4.1] — 2026-11-14

### 修复
- 迁移 v6：升级前手写的 `proj:<name>`（无哈希）作用域统一归为 `global`。否则分层上线后这些行既不属于任何项目键、也不是全局，会从画像与检索里静默消失。
- `meta.schema_version` 升到 6；新增迁移用例（把库版本退回 5、写入旧作用域、再启动插件，断言被归一为 global）。

## [1.4.0] — 2026-11-14

### 新增（FR-26：项目级/全局级分层）
- 转录捕获按 `session.header.cwd` 自动写入项目层（`proj:<目录名>#<哈希>`）；无工作目录写 `global`。
- 常驻画像改为「全局 + 当前项目」，未知项目时只注入全局——项目细节不再泄漏到其他会话。
- 检索作用域语义统一：项目视图 = 该项目 + 全局 + 历史无 scope 行；`all` 不过滤；`global` 只看全局。
- 注入块新增 `Current project scope: proj:…`，模型可把它作为 `scope` 传给 `memory_write` / `memory_search`。
- 面板新增「全部 / 全局 / 项目」筛选，列表路由按层过滤并返回 `stats.globalNotes / projectNotes`。

### 修复
- 笔记检索的作用域过滤此前用精确匹配，项目查询看不到全局层；现与事实/转录一致。
- 向量与图路线的 scope 过滤同步改为分层语义。

### 测试与指标
- 自动化用例：**120 / 120 通过（100%）**；新增 `test/scope-layers.test.mjs`（6 例）覆盖捕获落层、画像隔离、检索跨层、面板过滤。
- 既有数据保持 `global`，不做自动改判（归属是人的判断）。

## [1.3.2] — 2026-11-14

### 变更
- 悬停详情改为**自绘浮层**（位于圆点上方、窗口内），替代系统原生 `title` tooltip——后者在输入框贴近屏幕底部时会飘到窗口外。
- 浮层字号 `0.9em`、圆点 `0.42em`，全部相对继承，随应用字体缩放。

## [1.3.1] — 2026-11-14

### 变更
- 状态条极简：只保留「圆点 + 全息记忆」，注入字数/召回条数/存量移到悬停提示（`tailHover`）。
- 字号与行高改为 `inherit`，跟随应用字体设置；圆点尺寸改用 `em`，随字号缩放。
- 移除固定 10px 字号与额外内边距，占用空间降到一行内联文本。

## [1.3.0] — 2026-11-14

### 新增
- **自动召回开关**（FR-24）：`OMNI_AUTO_RECALL=0` 关闭，默认开启。监听 `agent/inbox/claimed` 捕获用户消息并异步预取 top-3，装配时同步读缓存追加到提示段（ADR-012）。竞态未命中时降级为仅画像。
- **对话结尾状态条**（FR-25）：`conversation.composer.dock`（id `memory-tail`, order 3）显示 `● 记忆 · 注入 N 字 · 召回 M · 共 K 条`，5 秒轮询，60 秒内生效亮绿点。
- **状态接口** `GET /omni-memory/status`：返回 `autoRecall`、`lastInjection{at,chars,recall}` 与存储统计（仅 loopback）。

### 测试与指标
- 自动化用例：**114 / 114 通过（100%）**。
- 新增 `test/autorecall.test.mjs`（5 例）：开时召回进提示、关时不进、状态接口统计正确、仅 loopback、无消息时降级为仅画像。

## [1.2.0] — 2026-11-14

### 修复
- `memory_timeline` 现在同时返回**提到该实体的笔记**，与事实按时间合并排序（此前只查 facts，D-07）。
- 时间线要求 `entity` 非空；空输入给出明确错误。
- 顺带清掉时间线渲染里的乱码箭头（`鈫?` → `→`）。

### 测试与指标
- 自动化用例：**109 / 109 通过（100%）**。
- 已知缺陷表中除 D-12（捕获不含工具调用，按设计）外全部关闭。

## [1.1.0] — 2026-11-14

### 新增（M5 收尾）
- **面板分页**：`/api/memory/list` 支持 `limit/offset`，返回 `page`（总数、是否还有更多）与 `stats.contested/verified`；面板显示「起–止 / 总数」与上一页/下一页。
- **状态展示**：卡片新增 `contested`、`verification`（supported/weak/contradicted/unsupported/no_source）、`evidence`、`superseded` 标记。
- **中英本地化**：注册 zh/en 词典，`ctx.locale.subscribe` 触发重渲染；左栏入口文字跟随语言。
- **增长治理**：`memory_compact({ keepChunks, apply })`——按保留上限墓碑化最旧转录（默认 5000、下限 50、dry-run 默认），不物理删除。

### 修复
- 面板原先固定拉 120 条、无法翻页；状态字段（校验结论、证据）不可见。

### 测试与指标
- 自动化用例：**107 / 107 通过（100%）**。
- 新增 `test/compact.test.mjs`：dry-run 不写库、apply 只墓碑超出部分、下限钳制、墓碑行退出召回、分页元数据、列表暴露校验状态。
- 已知缺陷 D-10（面板无分页）与 D-11（无 i18n）关闭。

## [1.0.0] — 2026-11-14

### 新增（M4 / FR-20：做梦校验）
- `memory_dream` 工具：拿转录原文核对笔记，输出 `supported / weak / contradicted / unsupported / no_source` 判定与证据指针。
- 默认 dry-run；`apply=true` 时写入 `verified_at / verification / evidence`，对 `contradicted`、`unsupported` 用证据原文生成替代笔记（`source: dream:<id>`、`revision+1`），旧笔记写 `superseded_by` 并置 `contested=1`——只修订，不删除。
- 判定为确定性算法：覆盖度 + 「笔记含证据里缺失的拉丁/数字特征词」；不调用模型（ADR-010）。
- 可选定时执行：`OMNI_DREAM_INTERVAL_MS > 0` 时后台按间隔 apply，默认关闭。
- 迁移 v5：`notes.verified_at / verification / evidence`。

### 测试
- `test/dream.test.mjs`（5 个用例）：正确笔记判 `supported`；「笔记写 Docker、转录写裸机」判 `contradicted` 且替代笔记来自转录；无来源判 `no_source`；已替代不再重复校验；dry-run 不写库。

### 测试与指标
- 自动化用例：**101 / 101 通过（100%）**。
- 检索延迟（10,000 行）：p50 5.5ms / **p95 10.4ms**，预算 300ms。
- 全部 20 条功能需求（FR-01..21）中，除 M5 的收尾项外均已实现并有测试覆盖。

### 版本说明
- 1.0.0 表示功能里程碑完整（M0–M4），不代表「永不再改」；后续按 M5 加固。

## [0.9.0] — 2026-11-14

### 新增（M3 / FR-18、FR-19）
- **图路线**：从 top-6 命中抽取实体作种子，沿 `edges` 最多 2 跳、`0.5^hop` 衰减，按**被遍历的边**精确回查事实，作为第三条排名列表进入 RRF。开关 `OMNI_DISABLE_GRAPH=1`。
- **冲突标记**：`memory_write(kind='note', contradicts=[id...])` 显式声明；未声明时按哈希余弦 ≥0.9 自动标记近重复。仅标记，不合并、不删除。
- 实体列表带 30 秒缓存，事实写入立即失效。

### 修复（由测试发现）
- 实体缓存初始 `at: 0` 被误判为"刚缓存"，导致图路线永远拿到空实体表。
- 图路线最初返回"提到邻居的事实"，会跳脱语义并越过预期深度；改为返回遍历到的边。
- 显式 `contradicts` 未校验 id 是否存在，会标记不存在的行。

### 测试与指标
- 自动化用例：**96 / 96 通过（100%）**。
- 黄金集（20 语料 / 24 问）：词面 MRR 0.791 → 加向量 **0.927**（+0.136）→ 加图 0.927（纯笔记语料无增益，属预期）。
- 检索延迟（10,000 行）：p50 5.5ms / **p95 10.2ms**。

## [0.8.0] — 2026-11-14

### 新增（M2b / FR-21）
- `lib/embed-provider.mjs`：嵌入后端可插拔。默认 `hashed`（零依赖、离线）；设置 `OMNI_EMBED_URL` 切换为 OpenAI 兼容 `/embeddings`。
- 远程模式**写入只入队**，检索前批量刷新（≤32 条/次），失败保留队列并回退词面——回合路径零网络调用。
- `vectors.dim` 参与检索过滤：切换后端无需迁移，旧维度行自然失效。
- 查询侧使用同一后端嵌入，保证向量空间一致。

### 测试
- 新增 `test/semantic.test.mjs`（本地 mock 端点）：
  - 零共享字符的改写查询可召回，且 `lexicalScore` 为空 → 证明是语义路径在起作用；
  - 同一查询在 hashed 后端无命中 → 证明两种后端确有差异；
  - 端点不可用时检索不报错，词面照常返回。

### 测试与指标
- 自动化用例：**87 / 87 通过（100%）**。
- 默认（hashed）路径指标不变：MRR 0.917、p95 12.6ms @ 10k 行。

### 配置
```
OMNI_EMBED_URL=https://api.example.com/v1/embeddings
OMNI_EMBED_MODEL=text-embedding-3-small
OMNI_EMBED_KEY=sk-...
OMNI_EMBED_TIMEOUT_MS=10000
```

## [0.7.0] — 2026-11-14

### 新增（M2a）
- `lib/embed.mjs`：零依赖、确定性、512 维哈希字符 n-gram 嵌入（CJK 二元组 + 拉丁整词，L2 归一化）。
- `vectors` 表（迁移 v3）+ 写入同步 + 启动回填；维度调整用迁移 v4 重建派生索引。
- 检索改为 **RRF 融合**（词面 + 向量，k=60），命中项同时暴露 `lexicalScore` / `vectorScore` / `rrf`。
- 黄金集评测 `bench/golden.mjs`（20 条语料 / 24 个问题，含改写问句）。
- 诊断开关 `OMNI_DISABLE_VECTOR=1`，用于对比纯词面基线。

### 修复（由测试发现）
- 无关查询会因哈希碰撞拿到 0.12 以上的余弦 → 提高维度到 512、阈值提到 0.2，并强制「至少共享一个 token」。

### 测试与指标
- 自动化用例：**78 / 78 通过（100%）**。
- 黄金集：recall@10 1.000（两路相同）；**MRR 0.770 → 0.917（+0.147）**。
- 检索延迟（10,000 行）：p50 5.5ms / **p95 12.6ms**，预算 300ms。

### 已知局限
- 该嵌入**不是语义模型**，换说法且无共享字时仍召回不到；真语义列为 FR-21 / M2b。

## [0.6.0] — 2026-11-14

### 新增（M1 收尾）
- **迁移框架**：`meta.schema_version` + 顺序迁移（`MIGRATIONS`），旧库就地升级到 v2（D-08）。
- **notes/facts 全文索引**：`notes_fts`、`facts_fts`（trigram），启动时回填历史行；词面检索优先 `MATCH`，LIKE 仅兜底（D-03）。
- **分层作用域**：`facts.scope`、`chunks.scope` 列，作用域过滤覆盖三层；无作用域的行对任意项目可见（D-06）。
- **`forget` 改为 POST**（参数走查询串），GET 保留兼容旧客户端（D-04）。
  真机验证时发现：DSH web server 会先读空请求体（`complete=true/readable=false`），JSON body 一律拿不到，因此写操作参数统一放查询串。
- 性能基准 `bench/bench.mjs`。

### 修复（由测试发现）
- 迁移测试暴露：`openStore()` 惰性打开导致迁移时机依赖首次访问 → 测试已改为显式预热，行为符合设计（迁移发生在首次打开存储时）。

### 测试与指标
- 自动化用例：**63 / 63 通过（100%）**，达标线 95%。
- 检索延迟（10,000 行，40 次查询）：p50 5.6ms / **p95 11.7ms** / max 12.2ms，预算 300ms（NFR-01）。

## [0.5.0] — 2026-11-14

### 新增
- 设计规格 v1.0（`docs/DESIGN.md`）：需求编号、追溯矩阵、失败模式、可靠性口径。
- 6 份 ADR（存储/删除/捕获/注入/坐席/检索顺序）。
- 自动化测试工程（`node:test`，7 个文件 51 个用例），覆盖 FR-01..13 与 NFR-02/04/06/07。
- `npm test` / `npm run check` 脚本。

### 修复（由测试发现的两个真实缺陷）
- `memory_write(kind=note)` 接受纯空白文本 → 现在抛 `text is required`。
- 遗忘记忆后注入画像仍含旧条目 → `memory_forget` 现在立即失效画像缓存（FR-10）。

### 可靠性
- 自动化用例：**51 / 51 通过（100%）**，达标线 95%。
- FR-17..20 未实现，单列为已知缺陷，不计入通过率。

### 变更
- 文档与代码版本对齐（此前文档停留在 0.2.0）。

### 已知问题
- FR-17..20 未实现（向量/图/冲突/做梦），按缺陷单列。

## [0.4.0] — 2026-11-14

### 新增
- `session/event` 自动捕获（FR-04/05）。
- `systemPrompt.section` 常驻注入（FR-09/10），1200 字预算 + 30 秒缓存 + 写入即失效。

## [0.3.0] — 2026-11-14

### 变更
- 界面从 `conversation.view` 迁到 `sidebar.panellist` + `main`（ADR-005）。
- 增加插件详情文档入口。

## [0.2.0] — 2026-11-14

### 新增
- 3 条 loopback HTTP 路由与「记忆」界面（浏览/搜索/遗忘）。

## [0.1.0] — 2026-11-14

### 新增
- SQLite schema（chunks/notes/facts/entities/edges/meta）+ FTS5 trigram。
- 5 个模型工具：write / search / profile / timeline / forget。
- 中文二元切分与分层打分。





