# 代码审计工具实测试用（2026-11-23）

日期：2026-11-23 · 版本：3.9.5 · 性质：把两个候选审计工具在**本项目**上真实跑一遍，看能挑出什么、成本如何、值不值得接入。

两个工具：**semgrep/semgrep**（通用静态分析）和 **alibaba/open-code-review**（用户记得的那个阿里项目）。全程在临时副本上运行，没碰真实源码、没碰生产库；临时副本与 venv 已清理。

---

## 0. 工具身份核实（不采信媒体数字）

先用 GitHub API 逐个核实，媒体转述的 star 数从 3285 到 3.1 万到 14.9 万互相矛盾，以 API 为准：

| 仓库 | star | 最后推送 | 协议 | 结论 |
|---|---:|---|---|---|
| `alibaba/open-code-review` | 55416 | 2026-11-22 | Apache-2.0 | 主角，Go 写的，很活跃 |
| `alibaba/aacr-bench` | 267 | 2026-11-16 | Apache-2.0 | 配套的 AI 评审评测集 |
| `alibaba/p3c` | 30858 | 2024-08-06 | Apache-2.0 | 老牌 Java 规约检查，已趋停滞 |
| `semgrep/semgrep` | 17891 | 2026-11-23 | LGPL-2.1 | 通用静态分析，活跃 |
| `github/codeql` | 10395 | 2026-11-21 | MIT | GitHub 官方安全分析 |

npm 官方包是 `@alibaba-group/open-code-review`（repository 指向 alibaba/open-code-review）；另一个 `@opencodereview/cli` 描述对不上，不是同一个东西，已排除。

---

## 1. semgrep —— 能跑，14 秒出结果

### 实测命令

```
python -m venv /tmp/semgrep-venv && /tmp/semgrep-venv/Scripts/python.exe -m pip install semgrep
semgrep --config p/ci --config p/javascript --config p/typescript --json --metrics=off <副本>
semgrep --config p/security-audit --config p/xss --json --metrics=off <副本>
```

（全局 pip 安装被沙箱的批量删除守卫拦截，改在隔离 venv 里装成功——这是环境限制，不是工具问题。）

### 发现（共 3 条，无 ERROR）

| 文件:行 | 规则 | 严重度 | 判定 |
|---|---|---|---|
| `.github/workflows/ci.yml:17` | github-actions-mutable-action-tag | warning | `actions/checkout@v4` 用可变 tag。业界惯例；彻底消除要 pin 到 commit hash。**低优先建议，非 bug** |
| `.github/workflows/ci.yml:22` | 同上 | warning | `actions/setup-node@v4`，同上 |
| `hosts/http/web/app.js:27` | wildcard-postmessage-configuration | warning | `postMessage(..., '*')` 发往自家 iframe 的星图显隐信号。此前审计已确认攻击者无 iframe 句柄、内容无敏感数据。**低风险，已知** |

**安全规则集（p/security-audit + p/xss）：0 发现。**

### 人工复核补强

semgrep 默认规则不覆盖的 `hosts/http/web/dashboard.js`（新文件、大量 `innerHTML` 拼接）我逐段人工看了：`project.label`、`row.text`、`project.scope` 等所有外部数据都经过 `esc()` 转义，数字走 `fmt()`，硬编码中文 label 无注入面。XSS 扫描 0 发现与此一致。

按 ocr 给的规则框架另查了 `==`/`var`/`eval`/`new Function`/硬编码密钥：
- `== null` 共 20 处，全是 JS 判断 null+undefined 的惯用法，非缺陷；
- `var` 全在第三方 `lib/vendor/ort-wasm-*.mjs`，自写代码无 `var`；
- 无 `eval` / `new Function` 拼接用户输入；
- 无硬编码密钥；出现的 URL 全是 embed/rerank provider 的固定 API 端点（设计如此）。

**结论：semgrep 在本项目没有发现新的真实 bug。** 它擅长的 Web 漏洞面（XSS/SQLi/注入）这个项目本来就做得干净。

---

## 2. alibaba/open-code-review —— 无 Key 时不能自动审，但有 delegation 模式

### 实测过程与限制

- 官方 CLI `ocr` 安装成功：v1.14.1（2026-11-22 构建）。
- 复制项目到临时副本、初始化 git、制造"全代码为新增"的 diff（123 个可审文件、56029 行新增），`ocr delegate preview` 正常识别。
- **关键限制**：`ocr scan` 必须要 LLM 端点。实测报错原文：

  > `Error: resolve LLM endpoint: no valid LLM endpoint configured; one of OCR_LLM_URL/OCR_LLM_TOKEN/OCR_LLM_MODEL, ~/.opencodereview/config.json, or ANTHROPIC_BASE_URL/... must be set`

  本机没有任何 LLM API Key（OPENAI/ANTHROPIC/DEEPSEEK/通义 全 unset），也没有本地 Ollama，所以**它的核心 AI 审查无法在无 Key 环境跑**。它不是离线规则扫描器——这点跟很多人以为的不一样。

### 无 Key 下拿到的实质产物

官方提供的 `ocr delegate rule`（delegation 模式，无需 LLM）能输出它针对本项目文件路径分发的审查规则。对核心文件 `index.js` / `lib/capture-rules.mjs` / `hosts/http/server.mjs` 得到 `system` 规则组，覆盖 7 类：

1. 拼写错误（变量/函数/日志文案）
2. 死代码（永假分支、未用变量、注释掉的大块代码）
3. 代码质量（重复代码、`var`、`==`、硬编码、嵌套三元）
4. React 最佳实践（本项目无 React，不适用）
5. 异步规范（错误处理、async/await、循环内 Promise.all）
6. 代码安全（XSS、innerHTML、eval/Function、document.write、敏感信息、原型链污染）

我按这套规则人工核查了核心文件，未发现新问题（结论与 semgrep 的安全扫描 + 前几轮审计一致）。

### 它真正值钱的地方

不是"离线找 bug"，而是**当配有模型端点时**的整套审查管线：确定性规则先卡死高危漏洞（NPE/线程安全/XSS/SQLi），LLM Agent 再读完整文件+搜代码库做上下文推理，输出行级评论；还开了 `ocr scan`（审全文件、适合审陌生代码库）和 `ocr review`（审 diff）。官方 AACR-Bench：50 个开源仓库、200 个真实 PR、10 种语言、1505 个专家标注 issue。

---

## 3. 对比与建议

| 维度 | semgrep | open-code-review |
|---|---|---|
| 无 Key 能否跑 | ✅ 能，14 秒出结果 | ❌ 必须有 LLM 端点 |
| 本项目发现 | 3 条低风险告警，0 新 bug | 规则框架有价值，但无 Key 无法自动审 |
| 擅长 | Web 漏洞、常见错误模式、CI 门禁 | 深度语义审查、陌生代码库全量审、行级评论 |
| 成本 | 免费、离线规则、无隐私外发 | API 用量付费 + 审查延迟 |
| 隐私 | 规则本地，代码不出本机 | 代码发往你配置的模型端点 |
| 接入难度 | 一条命令，可进 CI | 要配 provider/model/key |
| 对本项目价值 | 中（补一道 CI 静态门禁） | 中低（语言偏 Java；要花钱；我们已有 352 用例 + 变异/属性测试护着核心逻辑） |

**建议**：
1. **semgrep 值得接**——作为 CI 的一道静态门禁，零成本、无隐私风险。但要把那 3 条已知低风险告警处理掉或加 `nosemgrep` 豁免，否则 CI 会红。
2. **open-code-review 暂不接**——它需要 Key 和按量付费，规则集偏 Java，对这个 Node.js 项目的边际价值低于我们已有的测试防护网。等哪天要审一个陌生的大代码库、或接了模型端点，再启用它的 `ocr scan`。
3. 两个工具这轮**都没发现新的真实 bug**，进一步印证前几轮"已知风险受控"的结论。

---

## 4. 可复现命令（供以后）

```bash
# semgrep（隔离 venv，避开全局沙箱限制）
python -m venv /tmp/sgvenv
/tmp/sgvenv/Scripts/python.exe -m pip install semgrep
/tmp/sgvenv/Scripts/semgrep.exe --config p/security-audit --config p/xss \
  --json --metrics=off --exclude='models' --exclude='lib/vendor' <项目路径>

# open-code-review
npm install -g @alibaba-group/open-code-review
ocr scan --preview                    # 看会审哪些文件（无需 LLM）
ocr delegate rule <files>             # 取审查规则（无需 LLM）
ocr scan                              # 需配 OCR_LLM_*/<Key>
```

运行时源码未改，生产库未碰，所有临时副本/venv/结果文件已删除。

---

## 5. 补充检索（2026-11-23 第二轮，修正检索方法后）

第一轮的检索方法有缺陷：`per_page=30`、只搜 `org:alibaba` + 少数短语、没搜 `topic:`、没搜中文"代码审查/代码扫描/静态分析"。第二轮改为 `per_page=100` + `sort=updated`，并新增 `topic:code-review` / `topic:sast` / `topic:static-analysis` / 中文关键词 / `org:antgroup` / `org:alipay` / 功能词（security、checker、lint、detect、fuzz）多路覆盖，随后对 16 个候选逐个调 `/repos/{owner}/{repo}` 核验。

### 5.1 阿里系（含蚂蚁）确认清单——全部 API 实测

| 仓库 | star | 最近推送 | 许可证 | 语言 | 定位 | 结论 |
|---|---:|---|---|---|---|---|
| `alibaba/open-code-review` | 55421 | 2026-11-22 | Apache-2.0 | Go | 混合架构 AI 代码审查（规则管线 + LLM Agent，行级评论，内置 NPE/线程安全/XSS/SQL 注入规则） | 活跃，第一轮判断正确 |
| `antgroup/YASA-Engine` | 338 | 2026-11-20 | Apache-2.0 | TypeScript | 蚂蚁静态程序分析引擎：UAST 统一中间表示 + 数据流/污点分析 + 兼容 CodeQL 语法的 UQL + MCP | **第一轮漏掉的真·静态分析器** |
| `antgroup/YASA-UAST` | 96 | 2026-11-17 | 无 | TypeScript | 多语言解析器：**Go / Java / JavaScript / TypeScript / Python** | 证明 YASA 能分析 JS/TS |
| `alibaba/p3c` | 30858 | 2024-08-06 | Apache-2.0 | Kotlin | Java 编码规约（PMD 实现 + IDE 插件） | 已 2 年多未更新，且只针对 Java |
| `alibaba/AegiScan` | 50 | 2024-03-27 | MIT | Python | iOS 静态数据流分析 | 场景不对口 |
| `alibaba/iOSSecAudit` | 277 | 2017-06-15 | GPL-3.0 | Python | iOS 安全审计 | 停更 9 年 |
| `alibaba/JS-Memory-Analysor` | 128 | 2018-02-24 | BSD-3-Clause | JS | Node.js 内存泄漏检测 | 停更 8 年 |
| `alibaba/sec-code-bench` | 136 | 2026-10-12 | Apache-2.0 | Python | 评测 LLM 生成代码安全性的基准集 | 是评测集，不是扫描器 |
| `alibaba/Helios` | 12 | 2025-11-03 | Apache-2.0 | Python | AI IDE 安全编码 MCP 服务 | 太早期 |

**结论**：阿里系在这个赛道只有两个真正对口的选择——`open-code-review`（AI 审查）与 `YASA-Engine`（静态分析/找 bug）。两者的关键差别是：前者要 LLM API Key 才有核心能力，后者**纯静态、不需要模型、且支持 JavaScript**。

### 5.2 非阿里但同赛道的高价值候选（同样全部 API 实测）

| 仓库 | star | 最近推送 | 许可证 | 备注 |
|---|---:|---|---|---|
| `semgrep/semgrep` | 17891 | 2026-11-23 | LGPL-2.1 | 已在第一轮实跑；规则即代码，多语言 |
| `reviewdog/reviewdog` | 9756 | 2026-11-22 | MIT | 只做"把任意 linter 结果贴回 PR"，不自己分析 |
| `lintsinghua/DeepAudit` | 7341 | 2026-11-16 | **AGPL-3.0** | 国产 AI 审计 + 沙箱 PoC 验证；AGPL 对商用/闭源集成有传染性 |
| `google/mantis` | 2814 | 2026-11-22 | Apache-2.0 | AI agent 自主复现/修补漏洞 |
| `ajinabraham/nodejsscan` | 2576 | 2026-09-21 | GPL-3.0 | Node.js 专用安全扫描，但 **archived=True 已归档** |
| `Tencent/TscanCode` | 2116 | 2023-12-25 | NOASSERTION | 腾讯 C++/C#/Lua 静态分析，停更 3 年；若"记得的是腾讯的"则指它 |
| `duriantaco/skylos` | 952 | 2026-11-23 | Apache-2.0 | 本地优先 PR 扫描：死代码/安全/密钥/质量回归 |
| `arm/metis` | 897 | 2026-11-17 | Apache-2.0 | AI 深度安全代码审查 |

### 5.3 对本项目的实际结论

- 第一轮的 `alibaba/open-code-review` 判断成立，不是找错对象。
- 第一轮**确实漏了** `antgroup/YASA-Engine`——它是阿里系里唯一"纯静态、支持 JS/TS、不需要大模型 Key"的找 bug 工具，理论上最适配本项目（Node.js、零运行时依赖、无 LLM Key）。
- 未在任何公开仓库发现第三个阿里系通用代码审计项目；`p3c`、`AegiScan`、`iOSSecAudit`、`JS-Memory-Analysor` 均场景不对口或已停更。

> 检索纪律：所有 star / pushed_at / license / archived 均来自 `/repos/{owner}/{repo}` 实测返回，未采用搜索结果摘要或媒体转述。
