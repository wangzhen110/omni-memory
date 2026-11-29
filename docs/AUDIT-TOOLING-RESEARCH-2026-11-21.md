# 深度审计 / 测试 / 优化 工具调研报告

日期：2026-11-21
目标：为「全息记忆」（Node 24 + `node:sqlite` + 零运行时依赖 + ESM + 多宿主 + 安全敏感）找可用于深度测试评审与优化的工具。
方法：GitHub Search API 多关键词（中英文各 5 组，`sort=updated`）→ 对候选逐个 `/repos/{owner}/{repo}` 验证存在性、star、许可证、archived → 按"能不能真的用在这个项目上"排序。**所有仓库均经 API 实证，不采信搜索摘要。**

> 数据 hygiene：检索中混入过一个与本项目无关的不当仓库，已直接排除、不纳入任何推荐。搜索摘要里 `pnpm/eslint-plugin-security` 经 `/repos/` 验证为 **404 不存在**，已从结论删除——这正是"摘要不是证据"的例证。

---

## 结论先行

对这个项目，真正值得引入的是**测试期/开发期工具**，而非替换现有零依赖运行时。按优先级：

1. **属性测试（找不变量违背）**：`dubzzz/fast-check` — 最该先上，专治这类"状态机 + 迁移 + 排序"项目的隐藏 bug。
2. **覆盖率引导模糊测试（找崩溃/边界）**：`CodeIntelligenceTesting/jazzer.js` — 针对输入解析、MCP 帧、SQL 参数。
3. **本地优先 QA Agent Skills**：`openqa-cn/codexqa` — 变更影响分析 / 缺陷扫描 / 用例生成 / RCA，与当前 AI 辅助审计工作流直接契合。
4. **静态安全审计**：`github/codeql`（权威但重）/ `itsmesherry/claude-audit`（只读 CLI，轻）。
5. **ESLint 安全/护栏规则**：`ai-guard-dev/eslint-plugin-ai-guard`、`ofri-peretz/eslint`。
6. **CRAP 复杂度/风险指数**：`danibram/crap4ts` — 定位该重构的高风险函数。

---

## 一、已验证可用的工具清单（按可用性排序）

评级口径：对口度 / 活跃度 / 许可证 / 依赖轻重 / 是否只读可控。

### 🥇 T1 · dubzzz/fast-check — 5296★ · MIT · TypeScript · 活跃
- **是什么**：JS/TS 属性测试（QuickCheck 式），生成随机输入去证伪你声明的"不变量"。
- **为什么最适合本项目**：前几轮我抓到的 bug 几乎都是**不变量违背**——scope 隔离、RRF 排序单调性、迁移幂等、墓碑后不可召回、队列 seq 单调。这些用固定用例只能覆盖相邻场景（3.9.3 的测试覆盖不足就是教训），属性测试能系统性地把这些不变量钉死。
- **典型不变量示例**：
  - 对任意 cwd 大小写组合，win32 下 `projectKeyFromCwd` 幂等且相等；
  - 对任意文本写入，`memory_forget` 后 `memory_search` 恒不召回该 id；
  - 对任意分数向量，rerank 后 exact 命中恒排第一；
  - 任意 `scope` 输入经 `normalizeScopeInput` 后不含绕过值。
- **数据影响**：纯**开发依赖**（`devDependencies`），不进运行时、不碰生产库；测试用隔离 `DSH_HOME`。
- **落地成本**：低。已零依赖，加一个 dev dep 可接受；Node 24 兼容。

### 🥈 T2 · CodeIntelligenceTesting/jazzer.js — 368★ · Apache-2.0 · TypeScript · 活跃
- **是什么**：Node.js 覆盖率引导的进程内模糊测试。
- **对口点**：MCP JSON-RPC 帧解析、HTTP 路由参数、SQL 参数拼接、FTS 查询串、capture 拆句——这些"吃任意字符串"的入口最适合 fuzz。前三轮报过的"非法 scope 输入""Unicode 静默改写""路径穿越"都属 fuzz 能系统性发现的类。
- **数据影响**：dev 依赖，进程内跑；需配隔离库，不写生产库。
- **落地成本**：中。需要写 fuzz target，且 node:sqlite 原生模块在 fuzz 下的稳定性要先小范围试。

### 🥉 T3 · openqa-cn/codexqa — 263★ · Apache-2.0 · Python · 活跃（本地优先）
- **是什么**：11 个本地优先 Agent Skills，覆盖变更影响分析、AI 代码审查、缺陷扫描、测试用例生成、浏览器回放、RCA。
- **对口点**：这套 skill 与"AI 辅助深度评审"的工作流完全同构；可作为 WorkBuddy/Claude Code/Codex 的 skill 安装，做 `git diff` 级别的影响分析和回归风险判断。
- **数据影响**：读代码与 git 历史；本地优先。**注意**：AI 审查类 skill 通常要把代码/diff 发给模型（本地或云端），需确认走本地模型还是 API，避免源码外泄。
- **落地成本**：低-中。作为 skill 装，不改项目代码；但需确认模型端点与数据出境策略。

### T4 · github/codeql — 10391★ · MIT · 活跃（权威 SAST）
- **对口点**：CodeQL 对 JS/TS 有成熟的污点追踪（taint tracking），能查 scope 参数是否未经校验流入 SQL、路径拼接是否可穿越——正是本项目最在意的安全面。
- **数据影响**：只读扫描源码，不改数据；CI 集成。
- **落地成本**：**高**。需 CodeQL CLI + 数据库构建，对零依赖小项目偏重；建议作为"发布前安全门禁"而非日常。

### T5 · itsmesherry/claude-audit — 16★ · MIT · TypeScript · CLI · 活跃
- **是什么**：命令行代码审计器——先跑快速静态检查，再可选让 Claude 用**只读工具**深挖。
- **对口点**：轻量、只读、Node/npm 包，和本项目技术栈一致；适合做日常 `npm audit` 之外的补充。
- **数据影响**：只读工具，不改代码/数据；但"Claude 深挖"部分走 API，注意源码外发。
- **落地成本**：低。

### T6 · 静态规则 / 复杂度（补充层）
- `ai-guard-dev/eslint-plugin-ai-guard` — 21★ MIT：27 条针对"AI 写代码"的规则（含被弱化的测试、npm 脚本风险），对本项目这种 AI 深度参与的代码库很贴。
- `ofri-peretz/eslint` — 20★ MIT：聚合 31 个插件 495 条规则（290 条安全规则）。**注意**：规则量大，开启要裁剪，否则噪音淹没信号。
- `danibram/crap4ts` — 0★ MIT：CRAP 指数（变更风险 = 复杂度 × 未测试度），可定位"又复杂又没测试"的函数——`index.js` 6000+ 行，这类指标有实用价值。**低星但对口**，正是不能按 stars 排序漏掉的类型。

---

## 二、不推荐 / 谨慎的候选（已验证存在但不对口）

| 仓库 | 验证结果 | 不推荐原因 |
|---|---|---|
| `tgllsy/SecAuditAI` | 34★ / **license=NONE** / Go | 无许可证，商用/集成有法律风险；且 Go 栈与项目不符 |
| `ok-helloworld/vibe-csa` | 69★ / **AGPL-3.0** | AGPL 传染性强，与项目自有 NonCommercial 许可可能冲突 |
| `MozillaSecurity/funfuzz` | 644★ | 专测 SpiderMonkey 引擎，不是应用层库，不对口 |
| `rockmelodies/awesome-code-audit-skills` | 4★ / NOASSERTION | 清单类资源，可作为线索库，非直接工具 |
| `pnpm/eslint-plugin-security` | **404 不存在** | 搜索摘要误报，已删除 |

---

## 三、落地建议（结合本项目实际）

**不要动运行时依赖。** 本项目"零依赖"是核心设计，所有工具都装 `devDependencies` 或作为外部 CLI/skill 使用。

建议分三阶段：
1. **立即（低风险高收益）**：`fast-check` 给 4 类不变量写属性测试（键归一/墓碑不可召回/rerank 单调/scope 归一）；同时把 CodeQL 作为发布前可选门禁评估。
2. **短期**：`jazzer.js` fuzz MCP 帧解析与 scope/SQL 输入；`claude-audit` 做日常轻量审计；评估 `codexqa` skill 接入 AI 评审流。
3. **按需**：CRAP 指数定位重构目标；ESLint 安全规则裁剪后接入 `npm run check`。

**数据安全的共同提醒**：写测试/fuzz 一律用隔离 `DSH_HOME`（沿用 `test/helpers.mjs` 的做法），绝不指向生产库 `~/.dsh/memory/omni.db`。AI 审查类工具先确认模型端点，避免源码/记忆内容外发。

---

## 四、验证记录（可复现）

- 检索：`search/repositories?q=...&sort=updated&order=desc&per_page=20`，关键词 10 组（中英各 5），分 2 批，间隔 7s 避开限流。
- 验证：对 14 个候选逐个 `GET /repos/{owner}/{repo}`，13 个 200、1 个 404。
- 上方清单的 star / 许可证 / archived / 语言 / topics 全部来自 API 返回的 JSON 字段，非搜索摘要。
- 临时文件 `_gh_audit_*.txt` 已删除并用 Glob 复验为空。
