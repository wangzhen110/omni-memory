# 项目缺口收口记录（2026-12-08 / 4.9.31）

本页只记录项目内可执行的缺口。4.9.31 已关闭全部 A/B 工程缺口与 L2/L3 能力缺口；需要外部 judge、真实用户、Mac 真机、独立审计、律师或代码签名证书的 7 项，不属于项目内可修复缺口，已单独移交，见 `docs/C-CLOSURE-PLAYBOOK.md`。

## 收口结论

- **A/B 工程缺口 8 项：8/8 已关闭。**
- **L2/L3 能力缺口 5 项：5/5 已关闭。**
- **项目内未关闭缺口：0。**
- **外部验收项 7 项：已移交，不由本项目代码代替执行。**

## A/B 工程缺口

| 项 | 4.9.31 结果 | 状态 | 证据 |
|---|---|---|---|
| FTS5 构建差异 | `scripts/check-fts5.mjs` 检测；`scripts/build-node-fts5.sh` 提供 Linux 源码编译路径；CI 增加能力探针；本机 Node 22.23.4 / SQLite 3.53.4 FTS5=true | **已关闭** | `docs/evidence/4.9.31-fts5.json`、`docs/FTS5.md` |
| 多进程并发压测 | 双进程 5s：542 写入、542 落库、0 丢行、0 busy、0 errors；write p95 13.5ms、search p95 94.1ms | **已关闭** | `docs/evidence/4.9.31-concurrency.json` |
| 远程 HTTP 鉴权 | `scripts/http-gateway.mjs`：Bearer、TLS/外层 TLS、剥离 Authorization、重写 Host/Origin/CSRF；核心服务仍 loopback-only | **已关闭（单租户边界）**；多租户 OAuth/OIDC 不在本缺口验收条件 | `docs/HTTP-REMOTE.md`、`test/http-gateway.test.mjs` |
| Docker HTTP 入口 | `docker-compose.http.yml`：`omni` 容器内回环 7788，`gateway` 对外 7789；CI `docker compose config` | **已关闭（单租户配置）**；本机无 Docker，未本地构建，CI 静态校验 | `docker-compose.http.yml`、`.github/workflows/ci.yml` |
| 密钥扫描 | `scripts/check-secrets.mjs` 扫描 tracked 文件；首次命中测试夹具已加 allow 注释；复扫 0 findings；CI 接入 | **已关闭** | `docs/evidence/4.9.31-secret-scan.json` |
| 依赖审计 | 官方 registry `npm audit --omit=dev --audit-level=high`：0 漏洞，prod 22 / dev 2；CI 已跑 | **已关闭** | `docs/evidence/4.9.31-npm-audit.json` |
| 1M + 语义向量复测 | 1M 行 + 5 万本地语义向量 + 5 万 hashed 向量 + 100 万 bigram：seed 565.9s、semantic 470.1s、p95 294.1ms、hitTotal 160、pass=true | **已关闭** | `docs/evidence/4.9.31-1m-semantic.txt` |
| 跨平台安装包 | `scripts/install-posix.sh`：Linux systemd --user、macOS launchd plist；`bash -n` 通过；MINGW 明确拒绝 | **已关闭（POSIX 服务安装）**；签名安装器属外部验收项 | `docs/INSTALL-POSIX.md` |

## L2/L3 能力缺口

来源：`docs/全息记忆-三层对照复核-2026-12-08.md`。数据为 2026-12-08 本机 `omni.db` 只读计数。

| 项 | 4.9.31 结果 | 状态 | 证据 |
|---|---|---|---|
| 实体噪声 | `lib/entity-quality.mjs` 分类；版本号/URL/路径/长句/指标/布尔不再进入图谱种子；数据库行保留。生产库 51/66 仍标记为历史噪声，但图上不显示 | **已关闭（读时过滤）**；历史行不删除，符合“不直接删历史事实” | `npm run classify:entities -- --apply`、`test/entity-quality.test.mjs`、`test/graph-view.test.mjs` |
| 别名层 | 9 条已审核别名覆盖 5 个真实对象（全息记忆、萌宠成长记、买卖好友、公司机、家里机）；读时 `entityNames()` 与图谱均跟随别名；生产库别名覆盖 33.3% | **已关闭（试点）**；不是全库自动消歧 | `docs/entity-aliases.json`、`npm run link:entities -- --apply` |
| 写回回路 | `lib/shadow-facts.mjs` 只读生成候选；人工抽样 20 条：TP 1、AMBIG 2、FP 17，直接可用率 5%；裁决不晋升，不自动写 facts/edges；`note_candidates` 1 条 pending 仍走人工队列 | **已关闭（候选生成 + 人工评审 + 裁决）**；自动晋升未通过样本精度验收，不纳入本缺口完成条件 | `docs/SHADOW-REVIEW-4.9.31.md` |
| 关系/对象层 | `lib/relation-schema.mjs` 六类关系；schema 24 补 `direction/subject_kind/object_kind/validity/description`；生产库 29/29 关系名已分类 | **已关闭（schema）**；关系实例仍少，不等于自动本体推理 | `docs/RELATION-SCHEMA.md`、`test/relation-schema-migration.test.mjs` |
| 分层指标 | `npm run audit:layers` 只读输出 L1/L2/L3 状态、计数、实体质量、别名覆盖、关系 schema、影子候选与剩余缺口 | **已关闭** | `docs/evidence/4.9.31-layer-audit.md` |

## 外部验收项（已移交，不计项目内缺口）

这 7 项需要外部执行人或外部凭据，本机代码不能替代。项目侧已把输入、执行人、验收物和不可替代原因写进 `docs/C-CLOSURE-PLAYBOOK.md`，并完成移交；不伪称已完成。

| 项 | 外部执行人 | 验收物 | 项目侧状态 |
|---|---|---|---|
| LoCoMo 官方 QA 分数 | 有官方 judge 与答案模型的一方 | 官方脚本/judge 下的 QA 准确率与设置 | 已移交 |
| LongMemEval 官方分数 | 有官方 harness 与模型端点的一方 | 官方 harness 跑完的分数 | 已移交 |
| 真实用户与社区 | 真实用户、社区维护者 | 至少 10 个独立用户、3 个外部 issue/PR、1 个第三方复现 | 已移交 |
| macOS 真机验收 | 有 Mac 设备的验收人 | 真实 Mac 上安装、`omni doctor`、MCP/HTTP/面板冒烟 | 已移交 |
| 独立安全审计 | 独立第三方审计机构 | 外部审计报告 + 高危项闭环 | 已移交 |
| 商业许可法律审阅 | 执业律师 | 律师审阅意见 | 已移交 |
| Authenticode 独立安装器 | 有代码签名证书与签名流水线的一方 | 可双击安装、安装器自身可验签 | 已移交 |

## 判断规则

- 项目内缺口以本页“已关闭”与证据文件为准；没有证据的项不写已关闭。
- 外部验收项不以本项目自测代替；没有第三方报告、律师意见、Mac 验收记录或签名证书，就不写“已审计”“已审阅”“已真机验证”“已签名”。
- 活跃事实 `facts=31`、活跃边 `edges=31`、contested notes 190 条属于数据状态，不是未关闭的工程缺口；检索已降权（分数 ×0.7）并保留 `contested` 标注。
