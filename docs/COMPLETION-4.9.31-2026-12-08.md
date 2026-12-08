# 全息记忆 4.9.31 完成报告

日期：2026-12-08
版本：4.9.31
基线：4.9.30（tag `v4.9.30`，commit `9a7ea8609809b298db61712c87218ebe703162f1`）
状态：OPEN-GAPS 工程项已按证据收口；C 类 7 项仍为外部条件阻塞，未完成

## 1. 收口结论

`docs/OPEN-GAPS.md` 原列 7 个 C 类外部依赖、8 个 A/B 类工程缺口、5 个 L2/L3 能力缺口。本轮把能由本机代码与证据闭环的项全部落地，并把不能由代码替代的项保留为未完成，不用代码或文档伪造通过。

- A/B 8 项：6 项闭环，2 项部分闭环（远程 HTTP 仅单租户 Bearer；跨平台安装无签名安装包）。
- L2/L3 5 项：4 项闭环，1 项部分闭环（影子写回只读评审后不晋升）。
- C 类 7 项：全部未完成，执行前置、验收物与不可替代原因写在 `docs/C-CLOSURE-PLAYBOOK.md`。

## 2. 工程实现

### L2/L3

- `lib/entity-quality.mjs`：实体分为 object/version/release/url/path/measurement/instruction/boolean/long-text/empty；版本号、URL、路径、长句、指标等不再进入图谱种子，数据库历史行保留。
- `lib/search.mjs`：`entityNames()` 读时跟随 `entity_aliases`，`graphExpand()` 同时匹配 canonical 与别名 surface form；`CONTESTED_SCORE_FACTOR=0.7` 对争议项降权，但保留可检索与 `contested` 标注。
- `lib/read-routes.mjs`：详细图谱与概览图读取 `entity_aliases`，别名归一为 canonical，过滤噪声实体；note 命中别名时连到 canonical 节点。
- `lib/relation-schema.mjs`：定义 version/location/host/credential/attribute/relation 六类关系的方向、subject/object kind、有效期和说明；生产库 29/29 关系名已分类。
- `lib/shadow-facts.mjs`：只读生成“A 的 B 是 C”和“A 使用/依赖/替代 B”候选三元组，不写 facts/edges。
- `lib/layer-audit.mjs`、`scripts/audit-layers.mjs`：只读打开 `omni.db`，输出 L1/L2/L3 状态、表计数、实体质量、别名覆盖、关系 schema、影子候选和剩余缺口。

### A/B

- `scripts/http-gateway.mjs`：Bearer token、TLS 或外层 TLS、strip Authorization、Host/Origin 重写为回环上游、补 `x-omni-csrf`；核心 7788 仍只绑回环。
- `docker-compose.http.yml`、`.env.http.example`：`omni` 容器只在回环监听，`gateway` 容器对外 7789；本机无 Docker，未做本地构建，CI 做 compose config 校验。
- `scripts/install-posix.sh`、`docs/INSTALL-POSIX.md`：Linux systemd --user、macOS launchd；Git Bash `bash -n` 通过，MINGW 运行按预期返回 unsupported platform。
- `bench/concurrency.mjs`、`test/fixtures/concurrency-load-worker.mjs`：双进程真实写入 + 检索压测。
- `scripts/check-secrets.mjs`：扫描 tracked 文件中的私钥、AWS/GitHub/Slack/Stripe token 和赋值型 secret；测试夹具已标注允许，复扫 0 findings。
- `scripts/check-fts5.mjs`、`scripts/build-node-fts5.sh`、`docs/FTS5.md`：FTS5 能力探针与 Linux 可选源码编译路径。
- `bench/bench.mjs`：新增 `BENCH_SEMANTIC`，通过本地 `embedSemantic()` 为最近 N 行写 `semantic_vectors`。

### 生产库元数据

- 修复前备份：`C:\Users\Administrator\.dsh\memory\backups\omni-before-gapfix-20261208.db`，51,752,960 bytes。
- `npm run classify:entities -- --apply` 给 69 条实体写 kind；15/66 可用，噪声 51/66。
- `docs/entity-aliases.json` 现有 9 条已人工核对别名，覆盖 5 个真实对象；`linkEntity()` 迁移后 facts 主体为 `全息记忆=51`、`萌宠成长记=13`。
- schema 从 23 升到 24；`relations` 从 1 条基数覆盖行变成 29 条带方向/对象类型/有效期的关系记录，29/29 已分类。
- `docs/SHADOW-REVIEW-4.9.31.md` 对最近 2000 条 notes 的 20 条候选人工抽样：TP 1、AMBIG 2、FP 17，直接可用率 5%；裁决不晋升、不自动写 facts/edges。

## 3. 测试与证据

Windows Node 22.23.4，`npm test` 单进程（`--test-concurrency=1`）：

```text
741 tests / 741 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 510202.7489
single-process TAP run; not a sum of shards
# 10k rows: seed=490ms p95=48.7ms max=50.1ms hitTotal=200 total=1630ms
# 100k rows: seed=5356ms p95=62ms max=62.1ms hitTotal=200 total=6862ms
# 1000-file cold 209ms · warm 149ms · budget 2000ms
```

`docs/evidence/4.9.31.json` 记录 TAP sha256 `92d1e2b187c818c62c3412f0b22db60529b97383b161b78922883430b7796753`，`172130` bytes，绑定代码提交 `dc6b5a646d5c8c9f3eefed0513f8e2f1eff84d7e`。原始 TAP 归档在 `docs/evidence/4.9.31-tap.txt`。

专项证据：

- 1M + 5 万本地语义向量：`docs/evidence/4.9.31-1m-semantic.txt`；rows 1,000,000、queries 20、seed 565887ms、derived 473014ms、semanticRows 50000、semanticMs 470125、hitTotal 160、minHits 8、p50 209.6、p95 294.1、max 294.1、mean 221.3、budget 300、`pass=true`。
- 并发：`docs/evidence/4.9.31-concurrency.json`；双进程 5s，542 写入、542 落库、0 丢行、0 busy、0 errors，write p95 13.5ms、search p95 94.1ms，`pass=true`。
- 密钥扫描：`docs/evidence/4.9.31-secret-scan.json`，0 findings。
- 依赖审计：`docs/evidence/4.9.31-npm-audit.json`，0 漏洞，prod 22 / dev 2。
- FTS5：`docs/evidence/4.9.31-fts5.json`，Node 22.23.4 / SQLite 3.53.4，`fts5=true`。
- 分层审计：`docs/evidence/4.9.31-layer-audit.md` 与 `.json`，schema 24，aliases 9 条 / 覆盖 33.3%，relations 29/29，shadow 325 candidates / 16.3%。

## 4. 验证边界

- C 类 7 项未完成：LoCoMo 官方 judge、LongMemEval 官方 harness、真实用户/社区、macOS 真机、独立安全审计、商业许可法律审阅、Authenticode 独立安装器。没有用本地脚本冒充官方分数或外部签字。
- 远程 HTTP 仅单租户 Bearer，不是 OAuth/OIDC/多租户/令牌轮换。
- Docker 配置只在 CI 做静态校验，本机无 Docker，未做本地构建。
- 跨平台安装只有 POSIX 服务脚本，没有 macOS Developer ID/notarization、Linux deb/rpm 签名或签名的 Windows 安装器。
- 活跃 facts/edges 仍为 31，L3 对象层偏薄；这是数据积累问题，不是本轮代码可伪造的指标。

## 5. 发布与运行态

- tag `v4.9.31` 指向代码提交 `dc6b5a646d5c8c9f3eefed0513f8e2f1eff84d7e`，远端 tag 已推送；GitHub Release id `473238157`，URL `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.31`，`draft=false`。
- 签名资产 `omni-update-manifest-v2.json` id `848738863`，632 bytes；`verify:release --tag v4.9.31` 输出 `OK: signature, package hash, and launcher hash are consistent`；package.json SHA-256 `9e062a40df7a35273bbde6c67662faec2804b338447444a396bb657a295db0da`，launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes。
- 本机 7788 已安装 4.9.31：启动器 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`，计划任务 `OmniMemory7788`；doctor 0 错误 0 警告；`/health` 返回 `ok=true`、`version=4.9.31`、`tools=30`；`/omni-memory/status` 返回 `routes.status=registered`、26 条、`failed=0`。证据见 `docs/evidence/4.9.31-install.txt`。
- 云主机 `/home/user/omni-memory-vm` 已同步到 `0808eed60ea6f64299627b491f97bb62e34f1c77`（工作区 clean）：`741 tests / 734 pass / 0 fail / 7 skipped`，`duration_ms=111459.041956`；`npm run check` exit 0，输出 `documentation is consistent`；TAP `169287` bytes、sha256 `47a896d24bfecd39e82dac6b563c077e4fa83383150b504eacec1106f28ee644`。证据见 `docs/evidence/4.9.31-vm.txt`。
- 发布与验签原始记录见 `docs/evidence/4.9.31-release.txt`。
