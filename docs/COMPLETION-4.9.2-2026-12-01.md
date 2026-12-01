# 4.9.2 完成报告：hybrid 接入产品回答链（2026-12-01）

## 结论

`memory_search` 新增 `mode:"hybrid"`，把 4.9.1 验证过的 D 臂（事件定位 + owner 原文回填）接进产品检索路径。事实/时间问题不再需要靠事件摘要直接作答；摘要只负责定位，答案用回填的原文。

## 实现契约

- **定位**：`searchEvents(..., { hydrate: true })` 先按 query / participants / eventTypes / timeRange 找事件命中。
- **回填**：每条事件命中带 owner note/chunk 的原始 `text` 和 `hydrated:true`，不再把 `what` 当答案。
- **补足**：用同一 query 的 `ranked` 结果补足预算；事件命中优先，ranked 按 owner 身份去重后追加。
- **去重**：事件命中用 `ownerKind#ownerId`，普通命中用 `kind#id`；同一 owner 只出现一次。
- **预算**：总条数封顶 `limit`；`hybrid` 未显式传 `limit` 时默认 **22**（4.9.1 已验证的 cat2 D 臂预算），显式传值仍以调用方为准。
- **过滤**：`kind` 仍然生效；`kind:"fact"` 不会混入事件 note 命中。
- **渲染**：hybrid 输出保留完整 owner 原文，不再套用旧的 420 字截断；否则“回填原文”会在模型看到的最后一层被截掉。
- **规则 v2**：`RULES_TEXT` 增加“回答事实问题”一节，明确谁/何时/先后/多少类问题先走 hybrid，事件 `what` 只是指针；`RULE_VERSION` 1 → 2，已落盘的 managed block 已刷新。
- **CLI 同步**：`omni search` 增加 `--mode`、`--participants`、`--event-types`、`--hydrate` 透传，命令行可直接验证 hybrid / events。

`memory_context` 仍走原 ranked 路径（limit 默认 5、最大 10），没有把 22 条事实预算塞进开场上下文；是否切换留给真实对话验收后再定。

## 验证

### 自动化

- 定向：`test/event-index.test.mjs` **15/15** 通过。
- 全量：`npm test` **638/638 通过**，0 fail / 0 cancelled / 0 skipped，`duration_ms 115259.6507`。
- `npm run check` exit 0：
  - 文档一致性通过；
  - 语法检查 86 个文件通过；
  - 客户端模块注册 3 个槽位通过；
  - 更新日志覆盖 229 个提交；
  - 检索门通过（多次运行有采样波动）：session recall@10 约 `0.74`、nDCG 约 `0.57`、turn recall@10 约 `0.52`。

新增回归覆盖：事件回填原文、ranked 补足、预算封顶、owner 去重、`kind:"fact"` 排除事件命中、渲染保留 420 字之后的原文。

### 真实库对照

用生产库 `C:\Users\Administrator\.dsh\memory\omni.db` 的 `VACUUM INTO` 只读副本，在临时 HOME 中启动同一套工具；不改生产库。项目层 `proj:全息记忆#30534c`，语义关闭，`limit=22`，单进程本机。

| 查询 | 模式 | 延迟 | total / returned | 事件命中（已回填） | 渲染字符 |
|---|---|---:|---:|---:|---:|
| 事件层答题评测 | ranked | 80.3ms | 18 / 18 | — | 8,415 |
| 事件层答题评测 | hybrid | 62.8ms | 18 / 18 | 12 / 12 | 10,952 |
| 事件定位 原文回填 | ranked | 59.4ms | 22 / 22 | — | 10,621 |
| 事件定位 原文回填 | hybrid | 61.0ms | 22 / 22 | 12 / 12 | 17,433 |
| 准确率补测 | ranked | 57.7ms | 16 / 16 | — | 3,758 |
| 准确率补测 | hybrid | 57.8ms | 16 / 16 | 4 / 4 | 2,827 |

说明：延迟是单次调用、同进程内测量，不含模型推理；字符是渲染文本长度，不等于 token。hybrid 的字符数可能高于 ranked（回填了完整原文），也可能更低（事件 owner 原文比 ranked 片段短）；这条对照只证明真实库上路径可用、结构正确，不替代 LLM 答题准确率。

### 准确率依据

4.9.1 的 cat2 全量 321 题 × 3 次、逐题多数票：

| 臂 | 多数票 | when 子集 | evidenceRecall |
|---|---:|---:|---:|
| B 纯原文 k=22 | 0.5919 | 0.6829 | 0.6168 |
| C 事件摘要 + 原文 22 | 0.5981 | 0.6667 | 0.6638 |
| D 事件定位 + 原文回填 22 | **0.6760** | **0.7561** | **0.6773** |

B vs D `p=0.0001`，C vs D `p=0.0001`。hybrid 是 D 的产品侧等价路径；完整证据见 `docs/ACCURACY-4.9.1-2026-12-01.md`、`docs/evidence/qa-cat2-4.9.1-majority.json`。

## 取舍与边界

- 事件摘要只做引路，不做证人；直接拿 `what` 作答没有证明增益。
- 默认 22 是 cat2 已验证预算，不是所有问题的通用最优值；显式 `limit` 仍可覆盖。
- `memory_context` 不自动切 hybrid，避免开场 5/10 条预算被 22 条事实候选挤占；AI 规则要求事实题主动调用 hybrid。
- 准确率只覆盖 cat2；cat1/cat3/cat4、真实多轮对话、引用正确率与生产延迟尚未验证。
- 事件抽取仍是规则式；中文长名/复姓、`we/us` 无显式姓名覆盖有限。
- `confidence` 仍未参与过滤；`fact` 仍不进 `events` 表；一条 note 仍只产出一条事件。
- 生产库升级 schema 23 后仍建议跑 `npm run memory:events` 重建，清掉旧规则抽出的脏元组。

## 发布状态

- 版本：**4.9.2**；schema 仍为 23。
- 代码、测试、文档已改；提交与推送状态见本次交付的 Git 收尾。
- 未改 `memory_context` 默认路径，未新增 tag/Release 之外的承诺。
