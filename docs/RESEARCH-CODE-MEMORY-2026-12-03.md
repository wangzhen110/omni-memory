# 项目代码记忆：外部调研与裁决

> 调研日期：2026-12-03
> 基线版本：4.9.14
> 对应目标：`docs/GOAL-CODE-MEMORY-2026-12-03.md`
> 结论：不照搬任何一个开源项目；借鉴其机制，用更适合本地 SQLite + Node 的组合实现。

## 一、结论先行

世界上没有哪一个开源项目完整覆盖“模块记忆卡 + 行级定位 + 按需代码切片 + 关系/影响/同步”。最接近目标的是四层能力的组合：

1. **精确符号图**：SCIP / stack-graphs / Kythe / Glean 证明，代码关系应建立在“符号身份 + 定义/引用”上，而不是只靠字符串匹配。
2. **多粒度代码图**：CodexGraph / RepoGraph 证明，仓库可以表示为 module / class / function / line 的多层图，边用 contains / imports / inherits / uses / invoke 等类型表达。
3. **混合检索与查询偏置排序**：Zoekt 证明 exact-first 和符号感知排序对代码搜索很关键；Aider 证明 tree-sitter 符号图 + personalized PageRank + token budget 能在有限上下文里给出高信息量的仓库地图；Continue 证明 FTS5 + 符号索引 + 向量索引可以共存。
4. **多信号变更影响**：变更影响分析理论证明，单靠 import 图不够；静态依赖、调用图、测试、共同变更、语义相似度各有盲区，组合起来才稳。

因此，比“模块卡 + import BFS”更好的理论不是更重的图数据库，而是：

> **多粒度类型化代码图 + 混合检索 + 查询偏置排序 + 多信号影响分析 + 源码按需读取。**

模块记忆卡不是底层数据模型，而是这套图与检索之上的**呈现层**。源码仍是权威，索引仍是可重建缓存。

## 二、开源项目对照

### 2.1 Zoekt

- **定位**：Sourcegraph 维护的代码搜索引擎，位置三元组（positional trigram）索引，支持子串和正则。
- **机制**：把代码切成三元组并记录位置；查询时先用低频三元组缩小候选，再验证完整模式；ctags 符号信息用于排序；索引分片，适合大规模多仓库。
- **可借鉴**：
  - exact-first：精确子串/符号优先，不把语义相似度放在第一位。
  - 符号感知排序：命中符号的結果应加权。
  - 候选集先缩小再验证，避免全表扫描。
- **不采用**：
  - 不引入 Zoekt 服务。它会形成第二套索引和源码副本，增加同步、部署、权限和磁盘成本。
  - 当前仓库 363 文件、1327 符号，SQLite + FTS5 足够；Zoekt 的价值在百万级文件和多仓库。
- **裁决**：借鉴排序与候选过滤思想，不引入运行时。

### 2.2 SCIP / scip-typescript

- **定位**：Sourcegraph 的代码智能协议，语言无关的符号索引格式，记录定义、引用、包归属和跨仓库依赖。
- **机制**：每个符号有唯一标识，索引包含文件、行列、符号种类、包名/版本；`scip-typescript` 支持 TypeScript/JavaScript/Svelte，输出 SCIP 索引；Sourcegraph 用它做精确“跳转定义 / 查找引用”。
- **可借鉴**：
  - 符号身份而不是名字匹配：同名函数、重载、跨文件引用不会混淆。
  - 定义/引用边：能回答“谁引用了这个符号”，比 import BFS 更接近“谁调用我”。
  - 索引按 revision 生成：索引和 commit 绑定，过期就标 stale。
- **风险**：
  - 需要项目依赖和构建环境；对纯 JavaScript ESM 项目要验证 `--infer-tsconfig` 的覆盖。
  - 索引生成可能比当前正则解析慢，内存占用高。
  - 不是所有语言都有成熟 indexer。
- **裁决**：作为 **JS/TS 精确符号适配器的首选 spike**，不直接写死为唯一实现。先用本仓库做覆盖、耗时、内存、依赖四项对比，再决定是否进入 4.9.16。

### 2.3 Stack graphs

- **定位**：GitHub 的精确代码导航方案，基于 scope graphs 的扩展，用图路径表示名字绑定。
- **机制**：每个文件生成独立子图，路径查找完成名字解析；文件级增量，不需要项目构建；tree-sitter + tree-sitter-graph 构造；GitHub 已在 Python 仓库生产使用。
- **可借鉴**：
  - 文件级增量：每个文件的子图可独立缓存，文件版本变化只重建该文件。
  - 纯语法名字解析：不依赖完整构建，适合本地混合语言项目。
  - 图路径即绑定：比“同名即引用”更准确。
- **风险**：
  - 需要为每种语言写 graph construction rules；JS/TS 的模块、重导出、动态 import 规则复杂。
  - 自己实现一套 stack graphs 成本高，不适合 4.9.15。
- **裁决**：借鉴“文件级增量 + 图路径解析”的设计原则；不自行实现 stack graphs 引擎。

### 2.4 tree-sitter + Aider repo map

- **定位**：Aider 用 tree-sitter 解析仓库，抽取定义/引用，构建文件引用图，用 personalized PageRank 排序，再按 token 预算输出仓库地图。
- **机制**：tree-sitter 支持多语言、增量解析、容错；tags 查询抽 def/ref；文件为节点、引用为边；聊天中提到的文件/标识符提高重启概率；PageRank 排序后按预算裁剪。
- **可借鉴**：
  - 查询偏置排序：当前查询命中的符号/文件作为 PageRank 种子，而不是全局平均重要性。
  - token budget：模块卡和上下文包按预算裁剪，优先保留高排名符号。
  - 符号图而不是纯文本块：边来自真实定义/引用。
- **风险**：
  - PageRank 是相关性信号，不是正确性保证；元编程、动态调用、生成代码会误导。
  - 不能替代 exact lookup；只能做排序和“先看哪里”。
- **裁决**：**优先借鉴**。在现有 `code_edges` 上做 personalized PageRank 的 spike，衡量 top5 是否提升；不改 exact-first 主路径。

### 2.5 Glean / Kythe

- **定位**：Meta / Google 的大规模代码索引系统，存储语言事实和跨引用，提供查询语言。
- **机制**：Glean 用 Angle 声明 schema 和查询，RocksDB 存储，支持增量索引和不可变数据库分层；Kythe 用语言无关图结构存定义、引用、类型、跨语言关系。
- **可借鉴**：
  - 语言相关 schema + 语言无关查询：不同语言可以有自己的事实表，但上层查询统一。
  - 派生事实：原始事实和派生表分离，查询时组合。
  - 增量分层：新索引层叠加在旧层上，不破坏历史 revision。
- **不采用**：
  - 不引入 Glean/Kythe 平台。部署、schema、索引器、查询语言都是平台级工程，远超本地单机需求。
- **裁决**：借鉴“事实/派生分离”和“语言适配器”的思想；存储仍用 SQLite。

### 2.6 Joern / Code Property Graph

- **定位**：静态分析平台，把 AST、CFG、PDG 合并为 Code Property Graph，主要用于漏洞和污点分析。
- **机制**：节点表示方法、变量、控制结构；边表示包含、控制流、数据依赖；支持 C/C++、Java、JavaScript、Python 等。
- **可借鉴**：
  - 变更影响分析最终可以借助 PDG/切片，回答“改这个变量会影响哪些语句”。
  - 关键行标签可以借用 CPG 的节点类型（路由、DB、权限、错误处理）。
- **不采用**：
  - 4.9.15 不做 CPG。语言前端、图数据库、查询 DSL、构建成本都太重；当前目标是“模块记忆 + 代码检索”，不是漏洞分析。
- **裁决**：作为 P3 以后的高保证影响分析选项；首版用轻量静态关系。

### 2.7 CodexGraph / RepoGraph

- **定位**：把代码仓库转成图数据库，让 LLM 通过图查询做仓库级导航和修复。
- **机制**：
  - CodexGraph：节点是 module / class / function / field，边是 contains / inherits / has_method / uses；LLM 生成图查询。
  - RepoGraph：节点可以细到代码行，边是 definition / reference / invoke / contain；在 SWE-bench 上作为插件提升多个框架。
- **可借鉴**：
  - 多粒度：模块、文件、符号、行都应能挂关系，而不是只有文件级 import。
  - 行级 def/ref 图：直接支撑“这一行属于谁、被谁引用、改了会影响谁”。
  - 类型化边：不同关系分开存，查询时按需组合。
- **不采用**：
  - 不引入 Neo4j 等图数据库；SQLite 的邻接表在 10 万边以内足够。
  - 不让 LLM 每次生成 Cypher/图查询；确定性查询优先，LLM 只做解释和编排。
- **裁决**：**借鉴数据模型，不借鉴查询方式**。`code_edges` 扩展 `defines` / `references` / `calls` / `co-change` 等 kind，仍用 SQL。

### 2.8 Continue

- **定位**：开源 IDE 编程助手，代码库索引包含 tree-sitter 代码片段、SQLite FTS5 全文检索、chunk 索引、LanceDB 向量索引。
- **机制**：四层索引；内容寻址的 tag 系统做增量；切换分支只重索引变化文件；混合检索 + 可选 rerank。
- **可借鉴**：
  - 分层索引：符号索引、FTS5、向量各司其职，不互相替代。
  - 内容寻址增量：文件内容 hash 作为缓存键，分支切换和重命名更稳。
  - 混合检索：FTS5 负责精确标识符，向量负责自然语言。
- **不采用**：
  - 4.9.15 不引入 LanceDB/向量库；先验证 FTS5 + 符号 + 图排序能否满足自然语言查询。
- **裁决**：**最实用的架构参照**。首版做“符号 + FTS5 + 图扩展”，向量作为后续可选层。

### 2.9 DeepWiki-Open / OpenDeepWiki

- **定位**：自动为仓库生成结构化 wiki 和 RAG 问答。
- **机制**：仓库克隆、文件过滤、chunk、embedding、FAISS/LanceDB、LLM 生成 wiki 页面和 Mermaid 图；缓存生成结果。
- **可借鉴**：
  - 模块卡/模块页的叙事结构：概览、架构、关键流程、接口、边界。
  - 用文件树和 README 先确定“目录结构”，再生成模块内容。
- **风险**：
  - LLM 生成的 wiki 容易过期，且可能把推测写成事实；必须绑定 sha、stale 和证据链接。
- **裁决**：借鉴呈现结构，不把生成文档当权威；模块卡以索引事实为主，叙述性内容按需生成并标来源。

### 2.10 Claude Code 的对照

- **事实**：Claude Code 不预建向量索引，使用 Glob/Grep/Read 的 agentic search；其创作者公开表示早期用过 RAG + 本地向量库，但 agentic search 效果更好，且更简单、更少安全/隐私/过期/可靠性问题。
- **可借鉴**：
  - 新鲜度优先：读源码而不是读旧 chunk。
  - 精确搜索优先：代码问题通常有明确标识符，grep 往往比语义相似更准。
  - 索引不是默认答案：小中型仓库，按需读取可能更划算。
- **不采用**：
  - 纯 agentic search 不提供跨会话模块卡、关系图和影响分析；全息记忆的目标正是把这些沉淀下来。
- **裁决**：**混合**：持久结构索引负责“地图”和“关系”，源码按需读取负责“当前真相”。

## 三、理论对照

### 3.1 信息觅食理论（Information Foraging Theory）

信息觅食理论把开发者找代码看作“沿着信息气味寻找信息补丁”：文件名、符号名、目录、依赖、错误信息都是气味；开发者会优先走向气味强、成本低的位置。

实证研究显示，开发者在维护任务中平均约 35% 的时间花在文件内/文件间导航；失败搜索常常始于误导性的代码线索。这解释了为什么模块卡不能只是“文件列表”，而必须提供：

- 这个模块负责什么；
- 入口在哪；
- 关键文件/符号是什么；
- 和谁有关；
- 改哪里、先看哪里；
- 为什么这样写。

模块卡的本质是**增强信息气味、降低导航成本**，不是“更长的摘要”。

### 3.2 变更影响分析（Change Impact Analysis）

变更影响分析的定义是：确定一个变更可能对系统产生的潜在影响，包括副作用和涟漪效应。常见方法包括：

- 静态依赖/调用图；
- 程序切片/依赖图；
- 动态分析；
- 信息检索/概念耦合；
- 软件仓库挖掘/共同变更（evolutionary coupling）。

研究结论很关键：

- 概念耦合 + 演化耦合的组合，通常优于单一方法。
- 对调用图而言，一项 17,000 个变异体的大规模实验发现：图越复杂，召回越高，但**最简单的调用图在 precision/recall 折中上最好**。
- 这意味着首版不应直接上 PDG/CPG；应先做基础调用图 + 共同变更 + 测试关联，并标注置信度。

这比“只做反向 import BFS”更接近用户要的“改了会波及谁”。

### 3.3 仓库级代码 RAG 的边界

CodeRAG-Bench 的系统实验给出几个反直觉结论：

- BM25 在精确/词法重叠强的代码检索上非常强，并不天然输给向量检索。
- 向量检索在部分语义任务上有优势，但在仓库级任务上提升有限，且索引/延迟成本更高。
- 代码 chunk 在 200–800 tokens 时通常效果较好；固定窗口切分容易破坏结构。
- 生成模型即使拿到好上下文，也可能因为上下文窗口或 RAG 能力不足而用不好。

CodeRAG-Bench 因此支持我们的方向：**先精确/词法/符号，再图扩展，最后才考虑向量**；代码切片按符号/行区间，不按固定窗口乱切。

### 3.4 多粒度代码图

CodexGraph 和 RepoGraph 的共同结论是：仓库级任务需要的不只是“相似代码块”，而是“结构上可导航的代码图”。

- CodexGraph：module / class / function / field + contains / inherits / uses。
- RepoGraph：行级节点 + definition / reference / invoke / contain；在 SWE-bench 上作为插件提升多个系统。
- SCIP：符号身份 + 定义/引用 + 包版本。
- Stack graphs：文件级增量 + 图路径名字解析。

这些工作共同指向一个比“模块卡”更底层的数据模型：**多粒度、类型化、可增量的代码图**。模块卡只是这个图的一个查询视图。

## 四、裁决：借鉴什么，优化什么，不做什么

### 4.1 直接借鉴

| 来源 | 借鉴点 | 落到哪里 |
|---|---|---|
| Zoekt | exact-first、符号感知排序、候选过滤 | `project_search` 排序 |
| SCIP | 符号唯一身份、定义/引用边、revision 绑定 | `code_symbols` / `code_edges` 的精确适配器 |
| stack-graphs | 文件级增量、图路径名字解析 | 同步与增量设计 |
| Aider | tree-sitter 符号图、personalized PageRank、token budget | 模块卡关键文件排序、上下文裁剪 |
| Continue | FTS5 + 符号 + 向量分层、内容寻址增量 | 检索层与同步层 |
| CodexGraph / RepoGraph | 多粒度节点、类型化边、行级 def/ref | `code_edges` kind 扩展 |
| 变更影响分析 | 静态 + 调用 + 共同变更 + 测试 + 语义多信号 | `project_impact` |
| 信息觅食理论 | 信息气味、导航成本 | 模块卡结构与“先看哪里” |
| DeepWiki | 模块页叙事结构 | 模块卡呈现 |

### 4.2 需要 spike 后再决定

1. **SCIP vs tree-sitter**：谁能以可接受的耗时/内存，为 JS/TS 提供可靠的定义/引用/调用边。
2. **Personalized PageRank**：在现有 `code_edges` 上能否把自然语言查询 top5 提升到可接受水平；若不能，是否只用于模块卡关键文件排序。
3. **共同变更边**：从 git log 挖 co-change，是否能提升“改这个模块还要改谁”的召回；需要过滤批量提交、格式化提交。
4. **FTS5 代码分词**：camelCase / snake_case / 路径 / 路由如何分词，是否需要预归一化列。

### 4.3 明确不采用

- **不引入 Zoekt 服务**：第二套索引、源码副本、部署与权限成本，与本地单机目标不匹配。
- **不引入 Neo4j/图数据库**：SQLite 邻接表足够；图数据库增加部署和查询复杂度。
- **不做完整 CPG/PDG**：首版语言前端和计算成本过高；需要时作为高保证影响分析的后继选项。
- **不让 LLM 每次生成图查询**：不确定、难审计、延迟高；确定性 SQL 优先。
- **不做每行永久 AI 注释**：过期快、成本高、制造第二份真相。
- **不做纯向量 RAG**：代码需要精确标识符和结构关系；向量只能做补充。

## 五、对 4.9.15 的修正建议

原目标文档的“模块卡 + 代码切片 + 检索排序 + 新鲜度”方向正确，但根据调研，建议把实现顺序调整为：

### 4.9.15（首个可交付）

- 模块记忆卡：`module:` / `dir:` / `code:` / 符号 / 路由。
- 代码切片：`includeCode`、`startLine`、`endLine`、`maxLines`、`maxBytes`、sha/stale/路径保护。
- 检索：精确优先 + 名称归一化 + 同文件去重 + 导出加权；先用现有 LIKE，FTS5 作为 4.9.16 候选，不阻塞首版。
- 新鲜度：模块卡顶部 stale/missing；锁定模块自动增量同步一次。
- 基准：20 条真实问题，记录 top1/top5/MRR/p95；建立回归门。
- 不做 schema 大改；不为调用图/向量库阻塞首版。

### 4.9.16（精确关系）

- 在 4.9.15 基准上选择 SCIP 或 tree-sitter 适配器。
- 增加 `references` / `calls` 边；先只承诺 JS/TS，其他语言标“未覆盖”。
- 评估 FTS5 代码分词（camelCase / snake_case / 路径 / 路由），确认是否比现有 LIKE 更稳。
- 用 personalized PageRank 做模块卡关键文件和上下文排序；exact-first 不变。

### 4.9.17（多信号影响）

- `project_impact` 增加：
  - 反向 import（已有）；
  - 基础静态调用图；
  - 共同变更边（git log）；
  - 关联测试；
  - 关联 note/fact。
- 每条影响带证据类型和置信度，不把猜测写成确定。

### 4.9.18（可选增强）

- 向量检索：只在基准证明“词法 + 符号 + 图”不足时引入；用代码专用 embedding，不用通用文本模型硬凑。
- 多语言：通过 SCIP/ctags 适配器扩展；不承诺“所有语言无损 AST”。

## 六、风险与约束

- **解析精度**：当前 JS/TS 适配器是轻量线索解析，不是 AST；模块卡的“关键符号”可能漏或误。4.9.15 必须在模块卡上标注“derived”，并给出源码行让用户核对。
- **索引过期**：任何摘要都可能落后；所有卡片、切片、影响结果必须带 sha/stale。
- **PageRank 误导**：动态调用、生成代码、元编程会让图失真；PageRank 只做排序，不做事实断言。
- **共同变更噪声**：批量重构、格式化、依赖升级会产生大量 co-change；需要过滤大提交和无关文件。
- **FTS5 分词**：代码标识符不是自然语言；需要 camelCase/snake_case 拆分和路径归一化，否则召回不稳。
- **SCIP 成本**：需要依赖安装和构建环境；对纯 JS ESM 项目要先验证，不可假设可用。
- **模块粒度爆炸**：目录级模块不能无限细分；需要深度/文件数上限，避免卡片碎片化。

## 七、参考来源

- Zoekt / Sourcegraph 架构：<https://deepwiki.com/sourcegraph/zoekt>、<https://sourcegraph.com/docs/admin/architecture>
- SCIP：<https://about.sourcegraph.com/blog/announcing-scip>、<https://sourcegraph.com/docs/code-navigation/precise-code-navigation>、<https://sourcegraph.com/docs/code-navigation/how-to/index-a-typescript-and-javascript-repository>
- Stack graphs：<https://github.blog/open-source/introducing-stack-graphs/>、<https://arxiv.org/html/2211.01224v3>
- Aider repo map：<https://deepwiki.com/Aider-AI/aider/4.1-repository-mapping>、<https://anishgandhi.com/aider-pagerank-codebase-ranking>
- Glean：<https://engineering.fb.com/2024/12/19/developer-tools/glean-open-source-code-indexing/>
- Kythe：<https://www.kythe.io/docs/kythe-overview.html>
- Joern / CPG：<https://docs.joern.io/code-property-graph/>
- CodexGraph：<https://arxiv.org/html/2408.03910>
- RepoGraph：<https://arxiv.org/pdf/2410.14684>
- Continue：<https://deepwiki.com/continuedev/continue/3.4-codebase-indexing>
- DeepWiki-Open：<https://deepwiki.com/d-bui/deepwiki-open/1-overview>
- CodeRAG-Bench：<https://code-rag-bench.github.io/>、<https://arxiv.org/html/2406.14497v2>
- 信息觅食与代码导航：<https://dl.acm.org/doi/full/10.1145/3702652.3744218>、<https://xplorestaging.ieee.org/document/6032526/citations>
- 变更影响分析：<https://dl.acm.org/doi/pdf/10.1145/3643770>、<https://www.cs.wm.edu/~dposhyvanyk/pubs/EMSE-MSR&IR-IA-Preprint.pdf>、<https://arxiv.org/pdf/1812.06286>
