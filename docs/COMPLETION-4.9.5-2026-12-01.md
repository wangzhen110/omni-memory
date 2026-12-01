# 4.9.5 完成报告：hybrid 引用排序与答案顺序拆分（2026-12-01）

## 结论

4.9.4 证明 hybrid 在 cat4 上显著提高答案准确率，但事件命中前置压低了 gold 的展示排名（MRR `0.2562 → 0.1999`、gold@3 `0.318 → 0.270`）。4.9.5 不再改答案顺序，而是把“给模型看的证据顺序”和“给用户/引用看的排序”拆开：

- `memory_search(mode:"hybrid")` 的 `hits` **保持事件优先**，4.9.4 的答案上下文顺序不变。
- 每条 hit 新增 `citationRank`，响应新增 `citationOrder`。事件命中若有 owner 在 `ranked` 中，就继承 owner 的排名；事件-only 命中排在全部 ranked 证据之后。
- 展示/引用按 `citationRank` 升序（或直接读 `citationOrder`），不再把事件命中默认当成最相关引用。
- schema 仍为 23；不改事件抽取、不改生产库、不改生成 prompt。

LoCoMo 固定 500 题（cat1 116 / cat3 38 / cat4 346）的产品 hybrid 探针：

| 指标 | `hits`（答案顺序） | `citationRank`（引用顺序） | 差值 |
|---|---:|---:|---:|
| MRR | 0.1972 | **0.2183** | +0.0211 |
| gold@1 | 0.080 | 0.090 | +0.010 |
| gold@3 | 0.270 | **0.282** | +0.012 |
| evidenceRecall | 0.5829 | 0.5829 | 0 |

`citationOrder` 与 `citationRank` 排序 500/500 一致；平均返回 21.926 条，其中事件命中 11.856 条。引用排序把事件前置的展示损失收窄，但没有完全恢复到 4.9.4 纯原文的 MRR `0.2562`；这是一项展示契约收益，不是答案准确率提升。

## 契约

### `memory_search(mode:"hybrid")`

- `hits`：事件命中在前，`ranked` 补足；去重键仍是 `ownerKind#ownerId`（有 owner 的事件）或 `kind#id`（普通 hit）。
- `citationRank`：1-based 的引用排名；事件 hit 用其 owner 在 `ranked` 中的排名，事件-only hit 排在 ranked 证据之后。
- `citationOrder`：当前返回窗口内按 `citationRank` 升序的 hit key（`ownerKind#ownerId` 或 `kind#id`），长度等于 `returned`。
- 答案模型仍读 `hits` 原顺序；UI/引用消费方读 `citationRank`/`citationOrder`。两者不共享排序。

### 边界

- `citationRank` 是合并后完整候选集的排名，可能大于 `returned`；`citationOrder` 只覆盖当前分页窗口，便于直接渲染。
- 事件-only 命中仍会进入答案上下文（4.9.4 的答案顺序不变），只是不再排在引用第一位。
- 该字段目前没有接入 `/omni-memory/search` 前端搜索（该接口走 ranked，不走 hybrid）；它先作为工具契约和未来引用 UI 的稳定输出。

## 方法与证据

- 数据：LoCoMo `bench/data/locomo10.json`，SHA-256 `79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4`；10 个会话、5,882 turns。
- 样本：`--limit 815 --seed 42 --only-categories 1,3,4`，过滤在抽样后，实得 500 题：cat1 116、cat3 38、cat4 346。
- 探针：`bench/hybrid-citation.mjs`，逐题调用产品 `memory_search(mode:"hybrid", limit:22)`；语料 turn、ctx 2；不调 LLM。
- 指标：`hits` 按事件优先顺序取第一条 gold source 的排名；`citationRank` 按同一响应内的 `citationRank` 升序取第一条 gold source 的排名；`evidenceRecall` 为 gold source 在返回 hits 中的覆盖率。
- 结果：`docs/evidence/4.9.5-citation-order.json`（500 条逐题记录；`citationOrderMismatches: 0`）。

## 验证

- `npm test`：**644/644 通过**，0 fail / 0 cancelled / 0 skipped，`duration_ms 122981.2631`。新增 `hybrid citation order follows owner rank without changing answer order`，覆盖 owner 继承、事件-only 后置、分页引用顺序；原 hybrid 测试新增 `citationOrder`/`citationRank` 一致性断言。
- `npm run check`：exit 0；文档一致；语法 87 文件；客户端 3 槽位；语义资产 11 文件 / 37.5 MiB；`update log covers 237 recorded commit hashes`；检索门 session recall@10 约 `0.74`、nDCG 约 `0.57`，turn recall@10 约 `0.52`（该门有抽样波动，按区间读）；启动器 SHA-256 仍 `d7ba3e7696b2113c24c2f22f8f535b27ae38e7dd5e6cf5f7df237d0d4bb6dce4`。
- 未重跑 4.9.4 的 LLM 答案对照：4.9.5 不改 `hits` 顺序、不改生成 prompt，4.9.4 的 accuracy `0.5400 → 0.5860` 结论仍按原上下文成立。

## 复现

```powershell
$Repo = 'D:\xiangmu\全息记忆'
$Node = 'C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-6\node.exe'
$env:PATH = 'C:\Program Files\Git\cmd;C:\Windows\System32;' + $env:PATH
Set-Location $Repo

& $Node 'bench\hybrid-citation.mjs' --limit 815 --seed 42 --only-categories 1,3,4 `
  --out 'docs\evidence\4.9.5-citation-order.json'
```

## 发版

- 版本：**4.9.5**；schema 仍为 23。
- 代码：`lib/tool-definitions.mjs` 的 `mergeHybridHits` / hybrid 分支；`test/event-index.test.mjs`；`bench/hybrid-citation.mjs`。
- 文档：`README.md`、`bench/README.md`、`docs/BENCHMARKS.md`、`docs/CHANGELOG.md`、`docs/DESIGN.md`、`docs/REFERENCE.md`、本报告。
- 提交：`7f9d6c1`（代码/证据/文档）、`3f08159`（部署前更新记录）、`881a3d9`（部署记录/汇总）、`a38c7db`（更新记录）；`main` / `origin/main` 已推送，代码与运行态对应 `3f08159`，之后仅文档收尾。
- 本机 7788：`scripts/install-launcher.mjs --apply --restart` 安装于 `3f08159`，启动器 SHA-256 `d7ba3e7696b2113c24c2f22f8f535b27ae38e7dd5e6cf5f7df237d0d4bb6dce4`；`/health` 返回 `version:"4.9.5"`、`tools:30`、`project:"proj:全息记忆#30534c"`；`omni doctor` 0 错误 0 警告，DB 48.6 MiB、integrity ok、schema 23、2352 notes / 60 facts。
- CLI 实调：`search 'hybrid 4.9.4 cat1 cat3 cat4 泛化' --mode hybrid --limit 22` 返回 `total:16`、`returned:16`、`eventHits:5`、`hydratedEventHits:5`、`citationOrder` 16 项，说明新字段已随 7788 进程生效。
- 未打 tag / Release；本机按 `main` 提交安装，安装输出 `releaseSignatureVerified:false`、`manifestHashMatched:false`。
