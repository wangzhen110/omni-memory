# 未完成项与 C 类记录（2026-12-08 / 4.9.31）

本页把“还没做”与“不能由助手代做”分开。4.9.31 收口了所有能由本机代码闭环的工程项；C 类仍需要外部资源、真实用户或独立第三方，不能伪造成已完成。

## 本轮结论

- **A/B 类 8 项**：6 项闭环，2 项部分闭环（远程 HTTP 仅单租户；跨平台安装无签名包）。
- **L2/L3 类 5 项**：4 项闭环，1 项部分闭环（影子写回只做到只读评审，评审后决定不晋升）。
- **C 类 7 项**：仍全部受外部条件阻塞，没有一项可宣称完成。
- 证据目录：`docs/evidence/4.9.31-*.json|md|txt`。

## C 类：需要外部条件，当前不完成

| 项 | 为什么当前做不了 | 完成标准 | 4.9.31 状态 |
|---|---|---|---|
| LoCoMo 官方 QA 分数 | 需要答案生成模型 + 官方 judge；本仓库只做检索层 | 在官方脚本/judge 下复现，报告 QA 准确率与设置 | 未完成；检索层数字见 `docs/BENCHMARKS.md`，没有官方 judge 分数 |
| LongMemEval 官方分数 | 数据集大、需要模型端点与 judge；本地无端点 | 用官方 harness 跑完并报告 | 未完成；没有官方分数 |
| 真实用户与社区 | 不能由助手制造；需要真实使用、反馈、issue、复现 | 至少 10 个独立用户、3 个外部 issue/PR、1 个第三方复现 | 未完成；社区指标仍接近零 |
| macOS 真机验收 | 当前只有 Windows 与 Linux CI，没有 Mac 设备 | 在真实 Mac 上安装、运行 `omni doctor`、MCP/HTTP/面板冒烟 | 未完成；`scripts/install-posix.sh` 只做了 `bash -n` 与 MINGW 拒绝路径验证 |
| 独立安全审计 | 需要第三方按威胁模型审计；自审不算独立 | 外部审计报告 + 高危项闭环 | 未完成；只有内部 `THREAT-MODEL.md` / `AUDIT-CHECKLIST.md` |
| 商业许可法律审阅 | 需要执业律师确认条款与合同模板 | 律师出具审阅意见 | 未完成；`LICENSING.md` 只是框架，不是法律意见 |
| Authenticode 独立安装器 | 需要代码签名证书、独立构建与签名流水线 | 可双击安装、安装器自身可验签 | 未完成；当前是 `npm run setup` 发布验签路径，没有 Authenticode |

## A/B 类：代码可做项的收口

| 项 | 4.9.31 结果 | 状态 | 证据 |
|---|---|---|---|
| FTS5 构建差异 | `scripts/check-fts5.mjs` 检测；`scripts/build-node-fts5.sh` 提供 Linux 源码编译路径；CI 增加能力探针；本机 Node 22.23.4 / SQLite 3.53.4 FTS5=true | **闭环（代码侧）**；Linux 预编译 Node 仍可能没有 FTS5，部署时以探针为准 | `docs/evidence/4.9.31-fts5.json`、`docs/FTS5.md` |
| 多进程并发压测 | 双进程 5s：542 写入、542 落库、0 丢行、0 busy、0 errors；write p95 13.5ms、search p95 94.1ms | **闭环** | `docs/evidence/4.9.31-concurrency.json` |
| 远程 HTTP 鉴权 | `scripts/http-gateway.mjs`：Bearer、TLS/外层 TLS、剥离 Authorization、重写 Host/Origin/CSRF；核心服务仍 loopback-only | **部分闭环**：仅单租户 token，没有 OAuth/OIDC、多租户授权、令牌轮换自动化 | `docs/HTTP-REMOTE.md`、`test/http-gateway.test.mjs` |
| Docker HTTP 入口 | `docker-compose.http.yml`：`omni` 容器内回环 7788，`gateway` 对外 7789；CI `docker compose config` | **闭环（单租户配置）**；本机无 Docker，未本地构建，CI 静态校验 | `docker-compose.http.yml`、`.github/workflows/ci.yml` |
| 密钥扫描 | `scripts/check-secrets.mjs` 扫描 tracked 文件；首次命中测试夹具已加 allow 注释；复扫 0 findings；CI 接入 | **闭环** | `docs/evidence/4.9.31-secret-scan.json` |
| 依赖审计 | 官方 registry `npm audit --omit=dev --audit-level=high`：0 漏洞，prod 22 / dev 2；CI 已跑 | **闭环** | `docs/evidence/4.9.31-npm-audit.json` |
| 1M + 语义向量复测 | 1M 行 + 5 万本地语义向量 + 5 万 hashed 向量 + 100 万 bigram：seed 565.9s、semantic 470.1s、p95 294.1ms、hitTotal 160、pass=true | **闭环** | `docs/evidence/4.9.31-1m-semantic.txt` |
| 跨平台安装包 | `scripts/install-posix.sh`：Linux systemd --user、macOS launchd plist；`bash -n` 通过；MINGW 明确拒绝 | **部分闭环**：没有 macOS Developer ID/notarization、Linux deb/rpm 签名、Authenticode | `docs/INSTALL-POSIX.md` |

## L2/L3 能力缺口（2026-12-08 三层对照复核）

来源：`docs/全息记忆-三层对照复核-2026-12-08.md`。数据为 2026-12-08 本机 `omni.db` 只读计数。

| 项 | 4.9.31 结果 | 状态 | 证据 |
|---|---|---|---|
| 实体噪声 | `lib/entity-quality.mjs` 分类；版本号/URL/路径/长句/指标/布尔不再进入图谱种子；数据库行保留。生产库 51/66 仍标记为历史噪声，但图上不显示 | **闭环（读时过滤）**；历史行不删除，符合“不直接删历史事实” | `npm run classify:entities -- --apply`、`test/entity-quality.test.mjs`、`test/graph-view.test.mjs` |
| 别名层 | 9 条已审核别名覆盖 5 个真实对象（全息记忆、萌宠成长记、买卖好友、公司机、家里机）；读时 `entityNames()` 与图谱均跟随别名；生产库别名覆盖 33.3% | **闭环（试点）**；不是全库自动消歧 | `docs/entity-aliases.json`、`npm run link:entities -- --apply` |
| 写回回路 | `lib/shadow-facts.mjs` 只读生成候选；人工抽样 20 条：TP 1、AMBIG 2、FP 17，直接可用率 5%；裁决不晋升，不自动写 facts/edges；`note_candidates` 1 条 pending 仍走人工队列 | **部分闭环**：有影子报告与人工裁决，没有自动晋升 | `docs/SHADOW-REVIEW-4.9.31.md` |
| 关系/对象层 | `lib/relation-schema.mjs` 六类关系；schema 24 补 `direction/subject_kind/object_kind/validity/description`；生产库 29/29 关系名已分类 | **闭环（schema）**；关系实例仍少，不等于自动本体推理 | `docs/RELATION-SCHEMA.md`、`test/relation-schema-migration.test.mjs` |
| 分层指标 | `npm run audit:layers` 只读输出 L1/L2/L3 状态、计数、实体质量、别名覆盖、关系 schema、影子候选与剩余缺口 | **闭环** | `docs/evidence/4.9.31-layer-audit.md` |

## 仍然存在的边界

- 活跃事实 `facts=31`、活跃边 `edges=31`，L3 对象层仍薄；这是数据积累问题，不是本轮代码缺口。
- contested notes 190 条：检索已降权（分数 ×0.7）并保留 `contested` 标注，画像/提示词继续排除；不删除历史争议记录。
- 远程 HTTP 仍是单租户；多租户需要每租户独立库或 OAuth/OIDC 授权层，未在本轮扩权。
- Docker 只在 CI 做 compose 配置校验，本机没有 Docker，未做本地构建。
- 跨平台安装只有服务脚本，没有签名安装包；macOS 真机验收仍是 C 类。
- C 类 7 项没有外部条件，不能用代码或文档替代；本轮不写“已超越”“官方分数”“生产就绪”。

## 判断规则

- 没有真实数据就不写“已超越”“官方分数”“生产就绪”。
- 没有第三方复现就不写“社区验证”。
- 没有 Mac 设备就不写“macOS 已验证”；CI 的 Linux 结果也不能替代 macOS。
- 没有外部审计/律师/代码签名证书，就不写“安全审计通过”“法律审阅通过”“安装器已签名”。
