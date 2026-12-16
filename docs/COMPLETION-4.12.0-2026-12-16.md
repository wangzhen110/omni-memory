# 全息记忆 4.12.0 完成报告

日期：2026-12-16
源码提交：`44811362b3bc4cb37a0eb79b9393836c5bf9fb38`

本版一次性收口《全息记忆 - 项目调整方案 - 2026-12-16.md》的 4.10.0（A1–A6）、4.11.0（B1–B4）、4.12.0（C1–C2）三批改进，不拆三个 tag。

## 一、结论

方案 A/B/C 全部落地：schema 27、记忆绑代码（memory_refs.bound_sha / staleRefs）、context trace、50 题 judge 评测双轨、文档 INDEX 与口径收口、Skill 经验卡（subtype/struct）、memory_task 交接、工具 annotations/riskLevel、面板修订/待复核。无占位符、无静默降级；观察期 D 按 2027-02-04～2027-03-10 记录，见 `docs/观察记录.md`。

## 二、代码改动

- A1/A2：`lib/store.mjs` schema 27（`memory_refs`、`task_states`、bound_sha、allowlist）；`lib/memory-refs.mjs`、`scripts/memory-refs.mjs`；写入绑定 commit 与文件哈希，检索标记 `staleRefs`。
- A3：`hosts/shared/context-tool.mjs` 返回 trace（命中的记忆、技能前缀、stale 标记、activeTaskSection）；只读调用不创建数据库（先 `existsSync(DB_FILE)` 再 `openStore`）。
- A4：`scripts/eval-qa-judge.mjs`、`docs/eval/questions-50.jsonl`、`docs/eval/judge-prompt-v1.txt`、`docs/PUBLIC-QA.md`。
- A5：`docs/INDEX.md`、`docs/SKILL-FORMAT.md`；DESIGN 4.12.0 增 FR-76..79；REFERENCE/COMPARISON/OPEN-GAPS/README/MCP README/CHANGELOG 口径对齐 29 内核 / 31 MCP / schema 27 / 793 测试。
- A6：`docs/观察记录.md` 观察期模板。
- B1：Skill 经验卡（subtype/struct 校验与检索字段，CLI/HTTP/MCP 透传）。
- B2：`memory_task`（task start/update/get，`task_states` 持久化；CLI `task start|update|get`，REST `/tool task`）。
- B3：`TOOL_META` annotations/riskLevel，MCP `tools/list` 透传 annotations，`hosts/shared/rules.mjs` 同步。
- B4：`hosts/cli.mjs` 写/搜 subtype/struct；`/list?review=1` 候选上限 1000。
- C1：`hosts/http/web/panel.html`、`app.js`、`style.css` 修订弹窗、待复核筛选、badge，非 active 不显示修订。
- 4.10–4.12 测试新增 8 个文件 21 条；修正 `test/review-4.11-skill.test.mjs` amend 保留 subtype/struct 断言。

## 三、全维度审查（每阶段）

- 简洁性：新逻辑集中在 `memory-refs.mjs` 与 `tool-definitions.mjs`；`activeTaskSection` 用动态 import + `existsSync` 提前返回，避免无谓打开数据库；无重复路由，三批合并一次发布。
- 安全性：annotations/riskLevel 只做元数据与提示，不改变鉴权边界；`review=1` 候选有 1000 上限；SQL 全参数化；面板非 active 不显示修订。
- 可执行性：Node 22 全量 793/793、golden bench、QA 均通过；schema 迁移有回归测试；只读 context 不再遗留 SQLite 句柄。

## 四、Node 22 全量（Windows 本机）

```text
793 tests / 793 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 550576.7636
single-process TAP run; not a sum of shards
# 10k rows: seed=653ms p95=11.2ms max=11.6ms hitTotal=200 total=966ms
# 100k rows: seed=8411ms p95=41.5ms max=42.5ms hitTotal=200 total=9423ms
# 1000-file cold 341ms · warm 555ms · budget 2000ms
```

- TAP：`docs/evidence/4.12.0-tap.txt`，185,090 bytes，sha256 `5d3e462fcd507bd71c8e0b568baa665974cdf679ebea640d13a66cfe0af0b759`。
- 证据 JSON：`docs/evidence/4.12.0.json`，`commitSha=4481136`，`capturedAt=2026-12-16T01:33:20.202Z`，Node `v22.23.2`。
- `npm run bench:golden`：`full_semanticFirst_withHashedFallback` hits 24/24、recall 1、mrr 0.958、pass true。
- `npm run qa`：QA PASS，golden-retrieval 1591ms，quality-suite 684ms，failures 0。

## 五、Node 24 全量（Windows 本机）

```text
793 tests / 793 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 617285.0913
single-process TAP run; not a sum of shards
# 10k rows: seed=520ms p95=8.1ms max=8.3ms hitTotal=200 total=765ms
# 100k rows: seed=5339ms p95=22.2ms max=22.5ms hitTotal=200 total=5952ms
# 1000-file cold 236ms · warm 195ms · budget 2000ms
```

- TAP：`docs/evidence/4.12.0-tap-node24.txt`，165,599 bytes，sha256 `2f668f5fdb1a20a0a1ed2f2538ab9ee3721cfa669c5d02b51fb36ba0df804d60`，Node `v24.24.0`（便携版，从 nodejs.org 下载）。
- 与 Node22 同为 793/793，0 fail。双 Node 全量通过后再运行 `npm run check` 与发布。

## 六、门禁

- `npm run check` 在 `403d08cbe0852f29fb7ae9c04bfd7163f68351ea` 上 exit 0（793 tests、29 core tools / 31 MCP tools、26 routes、15 OpenAPI paths、32 ADRs、version 4.12.0）。
- `npm run check:release` 在 `99c8c76bbcb577f1ff24d5dfec65f0a2c02af20a` 上 exit 0；证据文件已提交、字节一致、历史只有一个提交；证据提交 `4481136` 后源码路径无变更。
- 此后 main 只追加了 docs / manifest / evidence 提交与 `docs/UPDATES.md` 更新，`git diff 44811362b3bc4cb37a0eb79b9393836c5bf9fb38..当前 HEAD -- lib/ test/ scripts/ package.json package-lock.json` 为空。
- `npm run bench:golden` pass true；`npm run qa` QA PASS；`npm run update-log` 已更新到 410+ commits。

## 七、云主机

- 云主机 `/home/user/omni-memory-vm` 已 `git fetch origin main` + `git reset --hard origin/main` 到 `HEAD=403d08cbe0852f29fb7ae9c04bfd7163f68351ea`（Node v22.23.4）。
- `npm test` exit 0：793 tests / 786 pass / 0 fail / 0 cancelled / 7 skipped，`# duration_ms 123112.635959`；TAP 182,565 bytes，sha256 `3fd9b3402a9bf309ffc823808291de1b23a2bb28136b852fd92d2011672a9a19`。7 条 skip 为平台限定，0 fail。
- `npm run check` exit 0（retrieval-gate SKIP：未拉取公共基准，不是失败）；`git status --porcelain` 空。
- 证据：`docs/evidence/4.12.0-vm.txt`。

## 八、生产库与 7788

- 安装：`npm run setup` 首次因默认 node 指向 LOCALAPPDATA 下沙箱运行时被 doctor 拒绝；改用独立 Node `D:\Tools\node-v24.24.0-win-x64\node.exe`（v24.24.0）后安装通过，doctor 0 错误 0 警告，7788 健康 `v4.12.0`、31 tools、26 routes、0 failed。
- 迁移前备份：`C:\Users\Administrator\.dsh\memory\backups\pre-migrate-v26-to-v27-61bc522c-2026-12-16T01-17-13-307Z-p16716-18868b4b.db`（52,359,168 bytes，schema 26）。
- 只读验证：`integrity_check=ok`，`meta.schema_version=27`，`memory_refs` 与 `task_states` 表存在，`notes.subtype` / `notes.struct_json` 列存在；`memory_refs=0`、`task_states=0`。
- 生产回写：fact 91 `全息记忆 · 当前发布版本 · 4.12.0`（关闭 fact 90 = 4.9.38，valid_to=1797386568146，当前唯一 active 版本事实）；note 2518 `release-4.12.0`，`solutionStatus=verified`，scope `proj:全息记忆#30534c`。
- 回写后计数：notes 2518、facts 91、edges 91、relations 37、entities 69、chunks 2、note_candidates 1；无 `最新Release` 等另一条 active 版本别名事实。
- 7788 项目层搜索 `4.12.0`：total 15、returned 5，首条 note#2518，另含 note#2493/#2517/#2516/#2515。
- 证据：`docs/evidence/4.12.0-production.json`、`docs/evidence/4.12.0-7788-status.json`、`docs/evidence/4.12.0-7788-search.json`、`docs/evidence/4.12.0-setup.txt`。
- 隔离冒烟（临时 `OMNI_HOME`，不污染生产库）：Skill 经验卡写入返回 `subtype:"skill"`，`search --subtype skill` 命中 1 条带 trigger；`memory_task` start/update/get 返回 taskId 且子任务状态合并正确。

## 九、发布

- tag `v4.12.0` → `44811362b3bc4cb37a0eb79b9393836c5bf9fb38`；GitHub Release id `484146165`，`https://github.com/wangzhen110/omni-memory/releases/tag/v4.12.0`，`draft=false`，资产 `omni-update-manifest-v2.json`（id `888147888`，632 bytes）。
- `verify-release --tag v4.12.0 --json` 返回 `ok:true`，keyId `omni-ed25519-2026-01`，tagCommit `44811362b3bc4cb37a0eb79b9393836c5bf9fb38`，packageJsonSha256 `627096f18ce5e999c46aee3cec19aab4fa77049fb9b56733c078ef76d2d9bd4c`。
- `npm run setup --require-release` 验签通过并安装发布提交 `44811362...`；本地仓库 `omni-update-manifest-v2.json` 已同步签名清单并提交。
- 证据：`docs/evidence/4.12.0-release-api.json`、`docs/evidence/4.12.0-verify-release.json`、`docs/evidence/4.12.0-release-publish.txt`。