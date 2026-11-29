# 4.2.1 深度优化项勘察（2026-11-25）

> 目的：最新版不再加功能、改做整体优化。本文回答两件事——这次更新实际动了哪些文件；在 4.2.1 上还有哪些**可量化**的优化项，各自落在哪个文件。
> 全部数字来自本机实测（库 31 MiB / 1,313 条笔记 / 27 条事实），不是估计值。

## 0. 版本事实核对

| 项 | 结果 |
| --- | --- |
| 云端最新 | `v4.2.1`（Release 2026-11-25 09:47 CST） |
| 本地 HEAD | `57a2560` = `refs/tags/v4.2.1`，与 `origin/main` 同一提交 |
| 是否需要同步 | 不需要，本地就是最新版 |
| 工作区状态 | 只有未跟踪的审计文档，运行时代码零改动 |

## 1. 这次更新（v4.1.1 → v4.2.1）实际改了哪些文件

15 个文件，+852 / −82。确实没有新增功能面，全部是口径收口与身份修复：

```
.omni-project               |   4 +      项目稳定身份键
AGENTS.md                   |   9 +-
README.md                   |  14 +-
docs/CHANGELOG.md           |  21 +++
docs/DESIGN.md              |   6 +-
docs/REFERENCE.md           |  46 +++--
docs/UPDATES.md             |   7 +-
hosts/cli.mjs               | 190 ++++++  --dir 硬绑定项目层、--json/--offset
hosts/http/web/hub.js       |   5 +-
index.js                    | 441 +++++  projectShow/画像分层/搜索返回/overview 口径
package.json                |   3 +-
package-lock.json           |   4 +-
test/cli-project.test.mjs   |  63 +++++
test/v4.2-fixes.test.mjs    | 119 +++++
test/open-source.test.mjs   |   2 +-
```

## 2. 门禁复测

- `npm run check`：全绿。446 tests（文档口径）、56 files syntax、launcher sha256 `d7ba3e76…` 与产物一致、update log 覆盖 108 个提交。
- `npm test`：445 / 446。唯一失败项是 `daily-sync apply … installs the launcher`，原因是本机沙箱把 `schtasks.exe` 列入程序黑名单（环境限制，非代码问题，前次审计已定性为 P3）。

## 3. 可量化优化项

### P1-1 语义编码器每次冷加载 —— 占 CLI 单次调用的 72%

实测（同一台机、同一库，各 3 次取中位）：

| 场景 | 耗时 |
| --- | --- |
| `omni search`（默认，语义开） | 453 ms |
| 同上 + `OMNI_DISABLE_SEMANTIC=1` | 126 ms |
| 同上 + `OMNI_DISABLE_VECTOR=1` | 94 ms |
| `omni context`（默认） | 469 ms |
| `omni context` + 关语义 | 147 ms |
| 常驻 HTTP 热检索 `/omni-memory/search` | 75 ms |

CPU 剖面（`--cpu-prof`）显示 411 ms 里 155 ms 落在 ONNX wasm 函数、另有 ~30 ms 在 tokenizer/wasm 绑定；即 37.5 MiB 语义资产（bge-small-zh）在每个短生命周期进程里都要重新初始化一次。

- 涉及文件：`lib/semantic-embed.mjs`、`index.js:4216 semanticSearch()`、`hosts/cli.mjs`
- 建议：CLI 与 hook 路径默认走词法 + hashed 向量，语义只在 `--semantic` 或词法命中不足时触发；或让 CLI 转发给已常驻的 7788 进程（它本来就持有热会话）。
- 收益：每轮对话的 hook 延迟 −300 ms 量级。风险：低（检索质量可用 bench MRR 回归守住）。

### P1-2 bigram 索引：12.1 MiB 只为 2 个汉字长度的查询服务

库共 32.3 MiB，正文只有 832 KiB。按 `dbstat` 拆开：

| 对象 | 体积 |
| --- | --- |
| `bigrams` + 两个索引 | 12.1 MiB（172,033 行） |
| `vectors`（hashed 512 维） | 5.20 MiB |
| `semantic_vectors`（bge 512 维） | 5.03 MiB |
| `notes_fts`（含 content 副本 1.91 MiB） | 5.64 MiB |
| `notes` 本身 | 2.27 MiB |

`searchBigrams()` 的入口守卫是 `if (!CJK_BIGRAM.test(term)) return []`（`index.js:3758`），即只有“恰好两个汉字”的查询会用到这张表；一字查询走的是 `recentWindowRows()` 窗口扫描（`index.js:3566`）。每写一条笔记要为它插 ~130 行。

- 涉及文件：`index.js:1448 buildBigrams()`、`index.js:1459 backfillBigrams()`、`index.js:3758 searchBigrams()`、`lib/schema.mjs`（建表）
- 建议：2 字查询并入窗口扫描（与 1 字同路径），bigram 表降级为“ftsMode≠trigram 时才建”；`OMNI_DISABLE_BIGRAMS=1` 先给开关量收益。
- 收益：库体积 −37%，写入路径每条约少 130 次 insert。风险：中（需要 churn-window 与检索质量双回归）。

### P2-3 `index.js` 仍是 8,534 行 / 377 KiB 的单文件

225 个函数，最大的三个：`defineWriteReadTools()` 767 行（L5665）、`registerReadRoutes()` 660 行（L7242）、`defineMaintenanceTools()` 273 行（L6432）。`lib/` 已经拆出 schema / embed / semantic / version-check，剩下的域仍全在这一个文件里。

- 涉及文件：`index.js`（建议按域切到 `lib/store.mjs`、`lib/search.mjs`、`lib/profile.mjs`、`lib/tools.mjs`、`lib/routes.mjs`）
- 收益：可读性、单测隔离、coverage 可分段。风险：中（纯搬移，但需要 `check-syntax` 与 446 用例兜底；建议分 3 个 PR 做，不夹带行为改动）。

### P2-4 最大一块前端 JS 没有语法门禁

`hosts/http/web/star-map.html` 1,446 行，其中内联 `<script>` 1,166 行（WebGL 星图）。`scripts/check-syntax.mjs` 只遍历 `.js`/`.mjs`，这 1,166 行既不过语法检查也不进 lint。

- 涉及文件：`hosts/http/web/star-map.html`、`scripts/check-syntax.mjs`
- 建议：抽成 `star-map.js` 用 `<script src>` 引入；若暂不抽，至少在 `check-syntax` 里对 `.html` 的 `<script>` 块做一次 `new Function()` 语法探测。
- 收益：门禁覆盖从 56 个文件扩到前端全部脚本。风险：低。

### P2-5 两套向量并存，同一条笔记存两份 512 维

`vectors`（hashed n-gram，5.20 MiB）与 `semantic_vectors`（bge，5.03 MiB）同时启用、同时在 `runSearch` 里融合（`RRF_WEIGHT` 四路）。语义可用时，hashed 向量的边际收益需要 bench 证明值这 5 MiB 与一次 O(n) 点积。

- 涉及文件：`index.js:4313 vectorSearch()`、`index.js:4216 semanticSearch()`、`lib/embed.mjs`、`lib/schema.mjs:1119/1281`
- 建议：`semanticConfig().enabled` 为真时把 hashed 降级为“语义失败兜底”，用 bench MRR/召回对比确认无损失后停写。
- 收益：存储 −5 MiB、检索少一路融合。风险：中（必须先有对比数据）。

### P3-6 搜索返回口径在 4 处手写

v4.2.1 刚给 HTTP 补了 `total/returned/offset/truncated`，说明这个结构没有单一构造点：`index.js:4441`（runSearch）、`6075`/`6083`（MCP 工具空结果与正常分支）、`7956`/`7968`（HTTP 路由）。

- 建议：抽 `buildSearchResult({total, returned, offset, hits, scope})`，四处改为调用。
- 收益：下次加字段不会再漏一处。风险：低。

### P3-7 前端工具函数在 hub.js / mobile.js 各复制一份

`setText`、`ago`、`showError`、`getJson` 四个函数在两个文件里重复；`dashboard.js` 另有一套相对时间格式化（`dateLabel`/`relative`）。

- 涉及文件：`hosts/http/web/hub.js`、`mobile.js`、`dashboard.js`
- 建议：抽 `web/base.js`（`type="module"` 引），三处共用。
- 收益：改时间格式只改一处。风险：低。

### P3-8 CLI 参数错误直接抛堆栈

`omni search --limit 99` 会打印 `index.js:6047` 的完整 stacktrace 并以 1 退出，用户看到的是内部文件路径。

- 涉及文件：`index.js:6047`（校验）、`hosts/cli.mjs:477 commandSearch()`
- 建议：工具层错误统一包成 `{code, message}`，CLI 捕获后只打印一行提示，退出码 2。
- 收益：对外可用性。风险：低。

### P3-9 FTS5 用普通内容表，正文存了两份

`lib/schema.mjs:95` 是 `USING fts5(text, tokenize='trigram')`，即 FTS 自己存一份正文（`notes_fts_content` 1.91 MiB）。改成 `content='notes', content_rowid='id'` 可省这份副本。

- 收益：−1.9 MiB。风险：中（写入路径要保证外部内容同步，现有手工维护逻辑需重验），**建议放到最后做，收益/风险比最差**。

## 4. 建议的版本切分

| 版本 | 内容 | 预期 |
| --- | --- | --- |
| 4.3.0 | P1-1 语义按需加载 + P3-6 返回口径统一 + P3-8 CLI 错误 | 每轮延迟 −300 ms，纯收益、无数据风险 |
| 4.3.1 | P1-2 bigram 降级 + P2-5 双向量二选一 | 库体积 −40%，需 bench 对比背书 |
| 4.4.0 | P2-3 index.js 拆模块 + P2-4 前端脚本出门禁 | 结构债清零，不夹带行为改动 |

## 5. 不建议动的

- HTTP 静态资源：已有 `STATIC_CACHE` + `gzipSync`，`/overview` 17 ms、`/health` 0.9 ms，没有优化空间。
- `PRAGMA` 组合（WAL / synchronous=NORMAL / journal_size_limit=16 MiB）：当前 WAL 4.4 MiB，远未触顶，改 `synchronous` 是拿耐久换毫秒，不值得。
- `prepareCached` 与语句上限：3 处 `.prepare()`、其余全走缓存，已经是合理形态。
- 测试套件：446 用例 19 s 跑完，拆并行收益低于稳定性成本。
