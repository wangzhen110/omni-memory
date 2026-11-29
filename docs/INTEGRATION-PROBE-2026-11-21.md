# 集成层验证报告：把全息记忆当作真实 MCP server 装一次

日期：2026-11-21
基线：干净发布态 `fe39a15`（3.9.3；`index.js` 与功能提交 `935e86e` 一致）
性质：**一次性集成验证**，不是把项目当作助手日常记忆长期使用。全程隔离，验证后环境已清理。

---

## 0. 背景与边界

前几轮复核（3.9.2 / 3.9.3）的所有实测都在 **JS API 层**：脚本内 `boot()` 一个隔离库，直接 `app.call('memory_search', ...)`。这绕过了真实宿主集成层，而那正是这类多宿主项目最容易出问题的地方。用户问"作为审计者需要安装吗"，结论是：值得装一次验证集成链路，但不该把它当自己的记忆长期使用（会损害审计独立性）。

**刻意避开工作区 WIP**：验证期间工作区出现未提交改动（`index.js` +217 行、`test/scope-alias.test.mjs`、`ADR-031-project-scope-alias.md`、`package.json` 等），是正在进行的 P1 大小写分裂修复。这些未提交、未过门禁，不纳入本次验证。用 `git archive fe39a15` 导出干净快照。

---

## 1. 安装态可运行性 — 通过

| 步骤 | 结果 |
|---|---|
| `git archive fe39a15` 导出 3.9.3 | 成功 |
| `npm pack` | `local-omni-memory-3.9.3.tgz`，压缩 18.4MB / 解压 41.0MB，**85 文件** |
| 隔离 consumer `npm install <tgz>` | 1 package / 2s / 0 漏洞 |
| 安装后模型资产 | `model_int8.onnx` 23.9MB、`tokenizer.json` 439KB、`config.json`、`tokenizer_config.json`、`MODEL-CARD.md` 齐全 |
| 安装后 WASM 资产 | `lib/vendor/` 下 `ort-wasm-simd-threaded.wasm`、`ort.wasm.bundle.min.mjs`、`tokenizers.min.mjs`、两份 LICENSE 齐全 |

**结论**：`files` 白名单 + 基于 `import.meta.url` 的路径解析在**脱离仓库布局的安装目录**下成立。"零配置开箱即用"的资产就位这一环无问题。

补充：85 文件 vs 3.9.2 审查时的 84，差额来自 3.9.3 新增的 `docs/ADR/030-semantic-lifecycle.md`（`docs` 整目录在 `files` 白名单内）。非缺陷。

---

## 2. MCP stdio 真实握手与工具往返 — 通过

用真实 stdio 客户端 spawn 安装后的 `hosts/mcp/bin.mjs`（`OMNI_HOME` 指向隔离目录），发 JSON-RPC 帧：

| 验证项 | 结果 |
|---|---|
| `initialize` | `serverInfo {name: omni-memory, version: 3.9.3}`、协议 `2025-06-18`、返回 instructions ✅ |
| `notifications/initialized` | 正确当作无应答通知处理 ✅ |
| `tools/list` | **25 个工具**（`memory_ingest`…`memory_rules` 全套）✅ |
| `prompts/list` / `resources/list` | `omni-bootstrap` / `omni://rules` ✅ |
| `tools/call memory_write` | `stored note #1 · project · new project scope`，`isError:false` ✅ |
| `tools/call memory_search` | 按唯一标记精确召回 note#1 ✅ |
| 错误路径 | 未知 method → `RPC -32601`；未知 tool → `isError:true` + `unknown tool` ✅ |
| `id:null` 的 ping | 按请求处理，未挂起（对应 server.mjs:75-80 的修复点）✅ |
| **stdout 纯度** | 8 行全为 `{` 开头 JSON-RPC 帧，**0 行污染** ✅ |
| stderr | 仅一行 `[omni-mcp] store … · 25 tools`，日志走 stderr 不进 stdout ✅ |

---

## 3. 真跨会话写入 → 进程退出 → 重启召回 — 通过

| 步骤 | 结果 |
|---|---|
| 会话 A（进程1）写入带唯一标记 `CROSSSESSION-*` 的 note | `stored note #2` |
| **进程 A 完全退出**（`child.stdin.end()` + exit） | ✅ |
| 会话 B（全新进程2，同一 `OMNI_HOME` 隔离库）按标记检索 | `matched 1` 召回 note#2 ✅ |
| 会话 B 用**无相同标记的中文改写**查询（"实时投影把聊天界面顶没了怎么排查"） | 仍召回 note#2 ✅ |
| 语义默认加载 | 会话 B 未设 `OMNI_DISABLE_SEMANTIC`，启动耗时 **41 秒**（会话 A 显式禁用仅 0.9 秒）——差异即安装包默认加载本地语义模型的证据 ✅ |

**生产库未受影响**：生产库 `~/.dsh/memory/omni.db` mtime 停在 13:59，全程写入的是隔离库 `iso-home/memory/omni.db`（200KB）。

---

## 4. 集成层新发现

**P2（文档计数漂移，GAP 遗留项在集成层被实锤）**：真实 MCP `tools/list` 返回 **25 个工具**，但报告时点的文档计数滞后：

- `README.md:15`：「23 个工具」
- `hosts/mcp/README.md:14`：「全部 17 个 `memory_*` 工具」
- `hosts/mcp/README.md:16`：「共 19 个工具」

这是前几轮 GAP 报告「文档计数漂移」的直接延续。此前只能从文档互相印证时说是"漂移"，现在由真实协议握手数出 25，证据升级为实锤。建议由 `tools/list` 实际数量生成或加闸门，而非手写数字。

**后续处置（3.9.4，2026-11-21）**：已把上述三处改为「25 个 MCP 工具（23 个内核工具 + `memory_context` / `memory_rules`）」，同步修正 `hosts/mcp/README.md` 的 20 条 REST 路由与 `>=22.13` Node 声明；`scripts/check-docs.mjs` 新增 MCP 工具数、适配器工具数、REST 路由数的静态门禁，之后计数漂移会使 `npm run check` 失败。本节保留报告时点的原始发现，不追改结论。

**无 P0/P1**。三条核心集成链路（安装态、stdio 协议、跨会话）均通过。

---

## 5. 结论

| 维度 | 评级 | 依据 |
|---|---|---|
| 安装态可运行 | A | 脱离仓库 layout 后资产齐全、零配置可启动 |
| MCP 协议正确性 | A | 握手/清单/调用/错误码/通知/stdout 纯度全对 |
| 跨会话记忆链路 | A | 真·进程重启后召回，语义改写查询也命中 |
| 文档一致性 | C+ → 已处置 | 报告时点工具数 17/19/23 vs 实际 25；3.9.4 已修正为 23 内核 / 25 MCP、20 路由，并加 `check-docs` 门禁 |

**一句话**：这个项目的集成层是干净的——作为 MCP server 装起来能直接用，协议行为正确，记忆真能跨进程留存，语义默认加载。唯一被集成验证新增坐实的问题是老毛病「文档数字手写漂移」。

**性质重申**：这是把项目当工具装一次做验证，验证后 `rm -rf` 清理了整个隔离环境，**没有**把它写进助手的常驻 MCP 配置、**没有**当作自己的日常记忆使用。若你希望真正常驻接入（改 `~/.workbuddy/mcp.json` 让我后续会话直接调用它），那是另一个决定，需要你明确说。
