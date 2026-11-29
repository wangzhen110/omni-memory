# 目标：项目索引 v4.6.0

> 立项目标，不是讨论稿。所有里程碑以本文件的验收线为准；未全部通过不发布、不部署、不停止。

## 一句话目标

让全息记忆从“项目记忆”升级为“项目记忆 + 可查询的代码事实层”：任意项目一条命令建立可增量重建的模块/符号/API/依赖索引；AI 通过 MCP、CLI、HTTP 和页面，能精确回答“模块负责什么、函数在哪、签名是什么、接口契约是什么、改它会波及谁”，并能与现有 note/fact 的“为什么、历史、坑”合并。

**源码始终是权威，索引只是可重建缓存，记忆负责解释。**

## 范围

必须交付：

- schema 20：`code_files`、`code_symbols`、`code_apis`、`code_modules`、`code_edges` 五张派生表及索引。
- 项目扫描器：模块识别、文件清单、sha256 增量、删除清理、stale 检测、索引统计。
- JS/TS 适配器：导出、函数、类、方法、导入、常见 HTTP 路由。
- OpenAPI/Swagger 适配器：JSON 与 YAML，paths、operations、参数、请求/响应、鉴权、错误。
- GraphQL SDL 适配器：Query/Mutation/Subscription、类型、字段。
- 通用适配器：文件、manifest、README 标题、可选 ctags；无 ctags 时仍保留文件/模块级索引。
- CLI：`omni index`、`omni project search|context|status|impact`。
- MCP：`project_sync`、`project_search`、`project_context`、`project_status`、`project_impact`。
- HTTP：项目状态、同步、搜索、上下文、影响分析 5 条 loopback 路由。
- 页面：`/project` 模块/API 浏览页，`/hub` 增加项目索引读数。
- 上下文：`memory_context` 在命中路径/符号/API 时追加有预算的项目包，并标注来源、行号、sha、stale。
- 测试：新增 fixtures 与项目索引专项测试，覆盖迁移、解析、增量、stale、查询、上下文、影响分析、删除。
- 文档：README、DESIGN、REFERENCE、CHANGELOG、ADR、本目标文件同步。
- 发布：v4.6.0、main、tag、GitHub Release、生产 7788 升级到 schema 20。

明确不做：

- 不把源码正文写进 SQLite；只存路径、行号、签名、摘要、hash。
- 不承诺所有语言都做无损 AST。JS/TS 为首版一等公民，其他语言走 ctags/generic 适配器。
- 不做运行时调用图；首版依赖图只覆盖静态 import/require 与显式测试关联。
- 不把索引事实标成 `verified`；索引结果标 `derived`，源码/spec 才是权威。

## 验收线

### 功能

1. 对 fixtures 项目，模块识别、JS/TS 导出/函数/类/导入、OpenAPI JSON/YAML、GraphQL SDL、常见路由均能落库并可查询。
2. 修改一个文件后再次同步，只更新该文件相关行，其他行 sha 不变；文件删除后对应索引行消失。
3. 源码 sha 与索引 sha 不一致时，查询结果必须带 `stale: true` 与最后索引时间，不静默当正确答案。
4. `project_search` 对路径、符号、路由做精确优先；`project_context` 输出有预算、带 `sourceRef`/行号/sha；`project_impact` 能反向找到导入方与测试。
5. `memory_context` 命中项目引用时追加项目包，不命中时不增加 token；项目包与画像/笔记分段标注。
6. MCP、CLI、HTTP、页面四条入口都能完成同步、搜索、上下文、状态、影响分析。
7. 生产库从 schema 19 无损升级到 20，旧 notes/facts/chunks 数量不变，`omni doctor` 0 错误 0 警告。

### 质量

8. 新增专项测试不少于 18 项；全量测试 0 失败，基线 452 项不回归。
9. `node --check`、`check-docs`、黄金集 semantic-first MRR ≥0.95、recall 1.0。
10. 1,000 文件冷索引 <30s，热增量 <2s；精确符号/路由查询 p95 <50ms。
11. 索引不存源码正文；测试断言 `code_symbols` 不包含完整函数体。
12. 文档中的 schema、工具数、路由数、测试数、CLI 示例与实际一致。

### 发布

13. 版本号、CHANGELOG、README、REFERENCE、DESIGN、ADR 全部为 4.6.0。
14. 提交推送 main，创建 tag `v4.6.0` 与 GitHub Release，生产 `/health=4.6.0` 且 schema 20。
15. 生产索引本仓库成功，模块/符号/API 可查，doctor 0/0。

## 里程碑

- **P0 数据层**：schema 20、迁移、upsert/查询基础函数；退出条件：迁移与回滚测试通过。
- **P1 索引器**：扫描器 + JS/TS + OpenAPI + GraphQL + 通用/ctags；退出条件：fixtures 全量落库，增量/stale/删除通过。
- **P2 查询与入口**：查询、上下文、影响分析、CLI/MCP/HTTP；退出条件：四条入口行为一致，错误码统一。
- **P3 页面与文档**：`/project`、`/hub`、全部文档；退出条件：check-docs 0，页面可打开。
- **P4 验收与发布**：全量测试、黄金集、性能、生产迁移、Release；退出条件：15 条验收线全绿。

## 完成定义

“100% 交付”指上述 15 条验收线全部满足，且没有 TODO、占位实现、静默降级或未写文档的公开接口。任何一条不满足，都视为未完成。
