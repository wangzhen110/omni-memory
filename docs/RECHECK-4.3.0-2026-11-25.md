# 4.3.0 复审（2026-11-25）

> 复审对象：`v4.3.0` / `b709ffc`（= `origin/main`，已推送；amend 只发生在本地，远端历史没有分叉）。
> 对照基准：上一轮 `docs/OPTIMIZATION-BACKLOG-4.2.1-2026-11-25.md` 的 9 项清单。
> 所有数字为本机实测，运行时代码零改动。

## 0. 结论

- **修好并按建议生效的 2 项**：CLI 语义冷加载、搜索返回结构单一构造点。
- **修了但没修全的 3 处**：CLI 错误处理只覆盖 `search`；`--semantic` 放在关键词前会吞掉关键词；CHANGELOG「CLI 参数错误不再抛 stacktrace」是过宽表述。
- **复审中新发现的 2 项**（4.3.0 仍在）：`memory_context` 热路径上的版本探针（0.5–2.5 s）；`memory_write` 不校验 `kind`（3.6.1 复测笔记 #1269 已记录，至今未修）。
- **上轮 9 项里有 6 项未动**：bigram 索引、`index.js` 拆分、star-map 门禁、双向量、前端去重、FTS 正文副本。

## 1. 版本与门禁

| 项 | 结果 |
| --- | --- |
| 版本 | 4.3.0（`b709ffc`），13 文件 +119 / −32 |
| 依赖 | 无变化，只改了 `package.json` / lock 的版本号 |
| `npm run check` | 全绿：447 tests 口径、56 files syntax、launcher sha256 `d7ba3e76…` 一致、update log 110 commits |
| `npm test`（串行） | 447 用例，446 通过，87.0 s；唯一失败是沙箱禁 `schtasks.exe`（环境） |
| `npm test`（并行） | 一次 19.6 s 正常；另一次 4 m 38 s 无进展后挂住（见 3.5） |

## 2. 逐项复核

| 上轮项 | 状态 | 实测证据 |
| --- | --- | --- |
| P1-1 语义冷加载 | **已修** | `search` 453 → 158 ms；`context` 469 → 152 ms；`--semantic` 458 ms；`OMNI_CLI_SEMANTIC=1` 474 ms；`--semantic=false` 147 ms。HTTP 常驻仍默认语义（实测命中带 `via: lexical/semantic`） |
| P3-6 返回结构 | **已修** | HTTP 空查询现在也回 `{total,returned,offset,truncated,scope,hits}`；MCP 空结果、MCP 正常结果、HTTP 三处都走 `buildSearchResult()` |
| P3-8 CLI 错误 | **部分** | `search --limit 99` → 一行提示 + 退出码 2（新增回归用例覆盖）；`candidates --status nope` 仍是 `file:///D:/.../index.js:6047` 全栈 + 退出码 1。`cli.mjs` 里 10 处 `callTool`，只有 `search` 这一处包了 `try/catch` |
| P1-2 bigram 12.1 MiB | 未动 | `bigrams` 172,033 行仍在，`searchBigrams` 仍只服务「恰好两个汉字」 |
| P2-3 `index.js` 拆分 | 未动 | 现 8,580 行（+46），最大函数仍是 `defineWriteReadTools` |
| P2-4 star-map 门禁 | 未动 | 1,166 行内联脚本仍不在 `check-syntax` 覆盖范围（仍 56 files） |
| P2-5 双向量 | 未动 | `vectors` 5.20 MiB + `semantic_vectors` 5.03 MiB 并存 |
| P3-7 前端去重 | 未动 | hub.js / mobile.js 仍各有一份 `setText`/`ago`/`showError`/`getJson` |
| P3-9 FTS 正文副本 | 未动 | `notes_fts_content` 仍存一份正文 |

## 3. 本轮新发现

### 3.1 P2 版本探针仍在 `memory_context` 的热路径上

`context-tool.mjs` 在返回记忆前 `await checkForUpdate()`，预算 2.5 s。实测：

| 场景 | 耗时 |
| --- | --- |
| `omni context`，探针关闭 | 153 ms |
| `omni context`，强制每次探针（`OMNI_VERSION_CHECK_TTL_MS=1`） | 833 ms / 579 ms |

也就是说：刚花力气省下的 300 ms 模型加载，每 30 分钟会被一次 0.5–2.5 s 的网络探针抵消一次；GitHub 慢或不可达时取上限。hook 场景每轮都调 `memory_context`，这一次就是明显的卡顿尖峰。

- 文件：`hosts/shared/context-tool.mjs:71`、`lib/version-check.mjs:184`
- 建议：读路径只报告上次结果，刷新放后台（fire-and-forget，下次再报）；或 CLI 默认跳过（hook 已有 `OMNI_VERSION_CHECK_DISABLED`）。

### 3.2 P2 `memory_write` 不校验 `kind`，非法值静默降级为 note

临时库实测：

```
$ omni write --kind bogus --text "测试非法 kind"
{"id":1,"kind":"note",...,"scopeReason":"default-to-project"}
exit=0
```

`index.js:5737` 是 `const kind = String(args.kind ?? 'note')`，没有白名单；MCP schema 里明明写了 `enum: ['note','fact','episode']`，服务端不复核。CLI 用户打错一个字母，以为写的是 fact，实际落成 note，且返回成功。同族工具并不是这么做的：`memory_feedback` 有白名单（`index.js:6225`），`forgetMemory` 也有（`index.js:2284`），只有 `memory_write` 漏了——说明是遗漏，不是设计。

更值得注意的是：本条在 3.6.1 的复测笔记（note #1269）里就已经写成「④ 非法 kind 静默按 note 入库」，也就是自家记忆里有案，代码一直没改。

- 建议：`if (!['note','fact','episode'].includes(kind)) throw new Error('kind must be note, fact, or episode')`；CLI 侧再把 `write`/`forget` 也纳入第 2 节里那套「一行提示 + 退出 2」的处理。

### 3.3 P3 `--semantic` 放在关键词前会吞掉关键词

```
$ omni search --semantic 记忆
[omni] 需要关键词，或用 --problem-key 精确查；例如 omni search "端口占用"
exit=2
```

解析器把 `--semantic` 后面的 `记忆` 当成了它的取值（`flags.semantic = '记忆'`），位置参数为空。`--json 记忆` 同样如此。用法文档把 flag 写在关键词后面，所以不算文档错误，但「`--semantic` 前置」是很多人的默认写法。

- 文件：`hosts/cli.mjs:88`（`parseArgs`）
- 建议：已知布尔 flag 列表不消费下一个 token；`--flag=value` 仍按显式赋值处理。

### 3.4 P3 HTTP 空查询忽略 `scope`

```
GET /omni-memory/search?q=&scope=global
→ {"ok":true,"total":0,...,"scope":"all",...}
```

空查询分支直接 `buildSearchResult()`，没有回填请求的 scope。属于小口径不一致，客户端若按返回的 scope 做缓存键会串。

### 3.5 P3 并行跑全量测试偶发挂起

- 第一次并行：跑到 238 条后 4 m 38 s 无进展，挂住的进程是 `node test\productization.test.mjs`；该文件单独跑 0.86 s 全过。
- 第二次并行：19.6 s 正常结束（仍是同一例 `schtasks` 失败）。
- 串行（`--test-concurrency=1`）：87 s 稳定通过 446/447。

结论：不是确定性回归，但 `node --test` 默认没有单用例超时，一旦挂住 CI 只会一直等。建议 `--test-timeout=60000`，把「挂住」变成「明确失败」。

## 4. 复审未发现问题的部分

- 无新增依赖、无新增路由/MCP 工具（check 口径仍是 23 / 25 / 21 / 31）。
- `commandSearch` 的错误分支在 `try/finally` 内，`host.dispose()` 仍会执行，没有资源泄漏。
- `semantic` 参数在 MCP schema、CLI 用法、`docs/REFERENCE.md`、README 四处口径一致；`OMNI_CLI_SEMANTIC` 也进了环境变量表。
- `buildSearchResult()` 只做类型归一（`Number`/`Boolean`/`Array.isArray`），没有引入注入面。

## 5. 建议的下一步顺序

1. 3.2 kind 白名单（真实数据风险，且是旧案）。
2. 3.1 版本探针移出热路径（体感提升最大）。
3. 3.3 / 3.4 两个口径小修 + 3.5 加测试超时（一次提交可做完）。
4. 再回到上轮未动的 P1-2（bigram）与 P2-3（`index.js` 拆分）。
