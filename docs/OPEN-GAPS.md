# 项目缺口收口记录（2026-12-16 / 4.12.0）

本页只记录项目内可执行的缺口。4.10–4.12 按《全息记忆 - 项目调整方案 - 2026-12-16.md》完成 A/B/C 三批改进，未新增路由，工具 30→31，schema 26→27。

## 4.10–4.12 项目调整收口（2026-12-16）

| 项 | 结果 | 状态 | 证据 |
|---|---|---|---|
| schema 27（A1） | `notes.subtype/struct_json`、`memory_refs`、`task_states` 四组只加不删；旧库迁移幂等 | **已关闭** | `lib/store.mjs`、`test/review-4.10-refs.test.mjs` |
| 记忆绑代码（A2） | note 写入/修订绑定已索引文件与符号，读取实时校验并标 `staleRefs`/`源码已变`，默认 0.85 降权；回填脚本默认 dry-run；面板待复核筛选 | **已关闭** | `lib/memory-refs.mjs`、`scripts/memory-refs.mjs`、`test/review-4.10-refs.test.mjs`、`test/review-4.10-context.test.mjs` |
| 编译追踪（A3） | `memory_context` 传 `trace:true` 返回 `compileTrace`，不返回正文、不缓存，默认输出不变 | **已关闭** | `hosts/shared/context-tool.mjs`、`test/review-4.10-trace.test.mjs` |
| 50 题 judge（A4） | 固定 50 题与 prompt 入库；未配 `OMNI_EVAL_*` 时 exit 2 不写文件；只在 PUBLIC-QA 作自建基线 | **脚本已关闭；正式基线待配置 judge 后跑** | `scripts/eval-qa-judge.mjs`、`docs/eval/`、`test/eval-judge.test.mjs` |
| 文档口径（A5） | 新增 `INDEX.md`，`check-docs` 校验索引与规划标题；PUBLIC-QA 双轨、COMPARISON 31 工具/schema 27、README 定位与计数同步 | **已关闭** | `docs/INDEX.md`、`scripts/check-docs.mjs` |
| Skill 经验卡（B1） | `memory_write` `subtype:'skill'` + 严格 `struct` 校验，不新增工具；search 可按 subtype 过滤，context 标 `【技能】`，amend 保留结构 | **已关闭** | `lib/tool-definitions.mjs`、`lib/search.mjs`、`docs/SKILL-FORMAT.md`、`test/review-4.11-skill.test.mjs` |
| 任务包（B2） | 新增第 29 个内核工具 `memory_task`（start/update/get），context 自动注入 `## 当前任务`（≤240 字），无任务时逐字节不变 | **已关闭** | `lib/tool-definitions.mjs`、`lib/store.mjs`、`hosts/shared/context-tool.mjs`、`test/review-4.11-task.test.mjs` |
| 工具注解（B3） | 31 个工具带 `annotations` 与 `riskLevel` L0/L1/L2，MCP 透传；`memory_candidate` 因含写操作归 L2 非只读 | **已关闭** | `lib/tool-definitions.mjs`、`hosts/mcp/server.mjs`、`test/review-4.11-annotations.test.mjs` |
| 面板修订/待复核（C1） | 面板修订弹窗走 CSRF 工具桥，列表/搜索显示技能与 `源码已变` 徽章，`review=1` 筛争议或过期绑定 | **已关闭** | `hosts/http/web/panel.html`、`app.js`、`lib/read-routes.mjs`、`test/review-4.12-panel.test.mjs` |
| 观察期（D） | `docs/观察记录.md` 人工记 4 个数，不建遥测表；2/4–3/10 只修 bug | **进行中（待自然日观察）** | `docs/观察记录.md` |

### 本页其余历史记录（4.9.38 及以前）

本页以下记录保留 4.9.38 及以前的收口结论，不改写历史。

## 4.9.38 第十三轮审查整改（2026-12-12）

针对 4.9.37 复核报告（累计 59 条、新增 M35–M37）的处理：

| 项 | 4.9.38 结果 | 状态 | 证据 |
|---|---|---|---|
| M35 恢复计划层只看行是否存在 | notes 补 `deleted_at IS NULL`；facts 改 canonical 并补 `valid_to IS NULL AND deleted_at IS NULL`；edges 补 `valid_to IS NULL`；关闭过的 fact/edge/note 可从快照恢复为 active | **已关闭（P1）** | `lib/store.mjs`、`test/review-4.9.38.test.mjs` |
| M36 导入回报计划数 | 插入函数返回实际写入数，apply 覆盖 stats；别名同 canonical 对象 dry-run/apply 均为 0 | **已关闭（P3）** | `lib/store.mjs`、`test/review-4.9.38.test.mjs` |
| M37 版本组 single 无法共存版本号与 URL | 不改 schema；只写一条 `当前发布版本` fact，URL/id/资产/证据写 note；约定进发版清单与关系 schema | **已关闭（流程收口，非 schema 变更）** | `docs/RELEASE-CHECKLIST.md`、`docs/RELATION-SCHEMA.md`、`docs/REVIEW-CLOSURE-4.9.38-2026-12-12.md` |
| 存量 #8/#13/#15/#16/#18/M8 | 仍按原裁决缓做；不冒充已修 | **继续观察** | 审查报告总表 |

## 4.9.37 第十二轮审查整改（2026-12-11）

针对 4.9.36 复核报告（累计 56 条、新增 M30–M34）的处理：

| 项 | 4.9.37 结果 | 状态 | 证据 |
|---|---|---|---|
| M30 facts/edges 无唯一约束 | schema 26 回填 canonical 列并建 active canonical 三元组部分唯一索引；写入/导入/恢复/合并按 canonical 去重；只关闭活动重复，保留历史区间 | **已关闭** | `lib/store.mjs`、`test/review-4.9.37.test.mjs` |
| M31 relations 无 canonical 行 | 补 6 个 canonical 行，保留 31 个历史/自定义行；canonical 行承载类别 cardinality | **已关闭（补行，不收缩）** | `scripts/apply-relation-schema.mjs`、`test/relation-schema-migration.test.mjs` |
| M32 single cardinality 未执行 | `版本` 跨别名单值；`位置`/`属性`/`主机`/`凭据`/`关联` 按 multi 保留不同对象 | **已关闭（部分采纳报告口径）** | `lib/relation-schema.mjs`、`test/review-4.9.37.test.mjs` |
| M33 commit 白名单过窄 | 7–11 位纯字母十六进制归 commit，排除 4 个真实英文词；更长缩写仍要求含数字或大小写混合 | **已关闭** | `lib/entity-quality.mjs`、`test/entity-quality.test.mjs` |
| M34 open 33/32 差异 | fact 84 `valid_to` 与 fact 85 `valid_from` 相等，确认是单值关闭，不是采集误差 | **已解释，关闭** | `dist/probe-r12-out.json`、完成报告 |
| 存量 #8/#13/#15/#16/#18/M8 | 仍按原裁决缓做；不冒充已修 | **继续观察** | 审查报告总表 |

## 4.9.33 第八轮审查整改（2026-12-08）

针对 `docs/全息记忆-审查报告.html`（4.9.31 复核，39 条累计、13 条开放、新增 M10–M17）的处理：

| 项 | 4.9.33 结果 | 状态 | 证据 |
|---|---|---|---|
| M13 网关回显上游错误 | `sendError()` 固定响应体；`error.message` 只进 stderr；502 回归断言不含 `ECONNREFUSED`/上游地址 | **已关闭** | `scripts/http-gateway.mjs`、`test/http-gateway.test.mjs` |
| M14 headersSent 后污染响应 | 已发送响应头后改为 `res.destroy()` | **已关闭** | `scripts/http-gateway.mjs` |
| M15 58 MB pkg 未忽略 | `.gitignore` 覆盖 `docs/evidence/**/dist/`、`docs/evidence/**/_temp/`、`*.pkg` | **已关闭** | `.gitignore`、`git check-ignore -v` |
| M16 schema 24 迁移重复 | 删除重复 repair 块；v24 保留历史步骤，v25 负责删除派生列 | **已关闭** | `lib/store.mjs`、`test/relation-schema-migration.test.mjs` |
| M10 五列是纯函数 | schema 25 删除 `direction/subject_kind/object_kind/validity/description`；`describeRelation()` 现算 | **已关闭** | `lib/store.mjs`、`docs/RELATION-SCHEMA.md` |
| M11 谓词无别名 | `lib/relation-aliases.json` 把 29 个写法收敛为 5 个 canonical；`relations.aliases` 存 durable 归一；版本标签支持模式匹配 | **已关闭** | `lib/relation-schema.mjs`、`npm run audit:layers` |
| M12 争议降权失真 | 0.7 移到 `finalizeHits()`，在最终分上统一生效 | **已关闭** | `lib/search.mjs`、`test/contradict.test.mjs` |
| M17 写入端仍产噪声 | `insertFact()` 写 `entities` 前过滤噪声；读路径保留为历史行兜底 | **已关闭（新增行）**；生产库已有 53 行历史噪声未删 | `lib/tool-definitions.mjs`、`test/entity-write-filter.test.mjs` |
| 存量 #8/#13/#15/#16/#18/M8 | 仍按报告建议缓做；不冒充已修 | **继续观察** | 审查报告总表 |

## 收口结论

- **A/B 工程缺口 8 项：8/8 已关闭。**
- **L2/L3 能力缺口 5 项：5/5 已关闭。**
- **项目内未关闭缺口：0。**
- **仍缺外部证据：3 项**（真实用户/社区、律师法律审阅、公共受信任 Authenticode 证书）。

## A/B 工程缺口

| 项 | 4.9.32 结果 | 状态 | 证据 |
|---|---|---|---|
| FTS5 构建差异 | `scripts/check-fts5.mjs` 检测；`scripts/build-node-fts5.sh` 提供 Linux 源码编译路径；CI 能力探针保留；本机 Node 22.23.4 / SQLite 3.53.4 FTS5=true | **已关闭** | `docs/evidence/4.9.31-fts5.json`、`docs/FTS5.md` |
| 多进程并发压测 | 双进程 5s：542 写入、542 落库、0 丢行、0 busy、0 errors；write p95 13.5ms、search p95 94.1ms | **已关闭** | `docs/evidence/4.9.31-concurrency.json` |
| 远程 HTTP 鉴权 | `lib/http-auth.mjs` 支持多租户 OAuth/OIDC：JWT+JWKS（RS/ES/PS）、opaque token introspection、`iss/aud/exp/nbf/iat/tenantClaim/requiredScope` 校验；每 tenant 绑定唯一 loopback upstream；客户端 `Authorization`/`x-omni-tenant` 强制剥离；IdP/JWKS 故障 503，鉴权失败 401；审计不记原始 token/subject | **已关闭（含多租户）** | `test/http-gateway-oauth.test.mjs`、`test/http-gateway.test.mjs`、`docs/HTTP-REMOTE.md` |
| Docker HTTP 入口 | `docker-compose.http.yml`：`omni` 容器内回环 7788，`gateway` 对外 7789；CI `docker compose config` | **已关闭（单租户 compose 配置）**；多租户由同一网关的 tenant 文件承担，未另建 compose 编排 | `docker-compose.http.yml`、`.github/workflows/ci.yml` |
| 密钥扫描 | `scripts/check-secrets.mjs` 扫描 tracked 文件；复扫 0 findings；CI 接入 | **已关闭** | `docs/evidence/4.9.31-secret-scan.json` |
| 依赖审计 | `npm audit --omit=dev --audit-level=high`：0 漏洞；`.npmrc` 设 `min-release-age=7`；CodeQL/Semgrep/Trivy/Scorecard 工作流固定 action SHA | **已关闭** | `docs/evidence/security/dependency-audit/npm-audit.json`、`docs/evidence/security/semgrep-sarif/semgrep.sarif`、`docs/evidence/scorecard/scorecard.sarif` |
| 1M + 语义向量复测 | 1M 行 + 5 万本地语义向量 + 5 万 hashed 向量 + 100 万 bigram：seed 565.9s、semantic 470.1s、p95 294.1ms、hitTotal 160、pass=true | **已关闭** | `docs/evidence/4.9.31-1m-semantic.txt` |
| 跨平台安装包 | Windows：NSIS 自包含安装器，内置 runtime/models，开始菜单/卸载/HKCU 注册项，测试证书 Authenticode；Linux：`.deb` + GPG detached 签名 + systemd user unit；macOS：`.pkg` + ad-hoc 签名，GitHub Actions `macos-15` 真机安装/HTTP/MCP 冒烟 | **已关闭（工程构建与安装验证）**；公共受信任 Authenticode 与 Apple Developer ID 仍属外部证书项 | `docs/evidence/4.9.32-windows-installer.log`、`docs/evidence/4.9.32-linux-installer.log`、`docs/evidence/macos-4.9.32/` |

## L2/L3 能力缺口

来源：`docs/全息记忆-三层对照复核-2026-12-08.md`。生产库计数为 2026-12-08 只读查询。

| 项 | 4.9.32 结果 | 状态 | 证据 |
|---|---|---|---|
| 实体噪声 | `lib/entity-quality.mjs` 分类；版本号/URL/路径/长句/指标/布尔不再进入图谱种子；数据库行保留 | **已关闭（读时过滤）**；历史行不删除 | `test/entity-quality.test.mjs`、`test/graph-view.test.mjs` |
| 别名层 | 9 条已审核别名覆盖 5 个真实对象；读时 `entityNames()` 与图谱跟随别名；生产库别名覆盖 33.3% | **已关闭（试点）**；不是全库自动消歧 | `docs/entity-aliases.json`、`npm run link:entities -- --apply` |
| 写回回路 | `lib/fact-writeback.mjs` 重抽并校验 review 三元组；拒绝缺失/替代/contested note、噪声 subject、非法 relation、否定/疑问/指令、过长 object；`applyReviewedFacts()` 支持 dry-run、去重、单值冲突默认 `blocked-invalidation`、写后回查 facts/edges；生产库以 note 2493 受控写入 4.9.32，旧 fact 75 被 supersede，新 fact/edge 76 落库 | **已关闭（人工 review 后写回链路）**；reviewer 是代理 `doubao-main-agent (user-authorized)`，不是独立人工；不代表候选已可自动晋升 | `docs/evidence/4.9.32-writeback.json`、`docs/evidence/writeback/review-4.9.32.json`、`test/fact-writeback.test.mjs` |
| 关系/对象层 | `lib/relation-schema.mjs` 六类关系；schema 24 补 `direction/subject_kind/object_kind/validity/description`；生产库 29/29 关系名已分类 | **已关闭（schema）**；关系实例仍少，不等于自动本体推理 | `docs/RELATION-SCHEMA.md`、`test/relation-schema-migration.test.mjs` |
| 分层指标 | `npm run audit:layers` 只读输出 L1/L2/L3 状态、计数、实体质量、别名覆盖、关系 schema、影子候选与剩余缺口 | **已关闭** | `docs/evidence/4.9.31-layer-audit.md` |

## 官方评测与外部验收进展

| 项 | 4.9.32 结果 | 状态 | 证据 |
|---|---|---|---|
| LoCoMo 官方评分 | 1982 题；官方 `evaluation.py` 原文件运行；overall F1 `0.0808`；category 1/2/3/4/5 F1 分别为 `0.0344/0.2688/0.0316/0.0729/0.0` | **已跑出官方评分（extractive 基线）**；不是 LLM 生成，也不是官方排行榜提交 | `docs/evidence/4.9.32-locomo-official.json`、`docs/evidence/4.9.32-locomo-official.txt` |
| LongMemEval 官方检索指标 | 500 题、K=50；官方 `print_retrieval_metrics.py`：`recall_all@5=0.8574`、`ndcg_any@5=0.9979`、`recall_all@10=0.9553`、`ndcg_any@10=0.9979`；内部 `recallAnyAtK=0.998`、`mrr=0.998` | **已跑出官方检索指标**；未跑官方 GPT-4o QA `evaluate_qa.py`，不能写成 QA accuracy | `docs/evidence/4.9.32-longmemeval-official.txt`、`docs/evidence/4.9.32-longmemeval.json` |
| 自建 50 题回答评测（4.10.0） | 题集 `docs/eval/questions-50.jsonl`、prompt `judge-prompt-v1.txt`、脚本 `scripts/eval-qa-judge.mjs` 与 stub 测试已就绪；未配置 `OMNI_EVAL_API_URL/KEY/MODEL` 时退出码 2，不写分数 | **待配置 judge**（不冒充已跑） | `docs/eval/`、`scripts/eval-qa-judge.mjs`、`test/eval-judge.test.mjs`、`docs/PUBLIC-QA.md` |
| macOS 真机验收 | GitHub Actions `macos-15` arm64：`installer -pkg` 安装成功；`doctor` 5 ok / 3 warn / 0 fail；HTTP `/health` 返回 4.9.32；MCP initialize 返回 `omni-memory` | **已关闭（CI 真机）**；`pkgutil` no signature、`codesign` ad-hoc，不是 Developer ID/公证 | `docs/evidence/macos-4.9.32/_temp/`、`docs/evidence/macos-4.9.32/status.json` |
| 独立安全审计 | OpenSSF Scorecard v2.6.0 成功；CodeQL security-extended、Semgrep `p/ci`、Trivy HIGH/CRITICAL、`npm audit` 成功；main 分支保护启用 | **已关闭（第三方自动化审计）**；不是独立人类/第三方安全团队报告 | `docs/evidence/scorecard/scorecard.sarif`、`docs/evidence/security/` |

## 仍缺外部证据（不计入项目内缺口）

| 项 | 现状 | 缺口 |
|---|---|---|
| 真实用户与社区 | 仓库 public；1 star、0 fork、1 个 self issue | 无 10 个独立用户、3 个外部 issue/PR、第三方复现 |
| 商业许可法律审阅 | `LICENSING.md` 框架与依赖许可证清单 | 无执业律师意见、条款修改记录 |
| 公共受信任 Authenticode | Windows 4.9.32 安装器自签测试证书；临时信任后 `Valid`，未信任时 `UnknownError` | 无公共受信任 EV/OV 证书与时间戳服务；不能写成生产受信任签名 |

## 判断规则

- 项目内缺口以本页“已关闭”与证据文件为准；没有证据的项不写已关闭。
- 外部验收项不以本项目自测代替；没有第三方报告、律师意见、公共证书，就不写“已审计”“已审阅”“生产签名”。
- `facts`、`edges`、contested notes 的数量属于数据状态，不是未关闭的工程缺口。

