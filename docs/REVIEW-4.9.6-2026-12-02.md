# 全息记忆 4.9.6 评审与修复交接

评审日期为 2026-12-02，基线为 Windows 上的 `d25f3cf`，与当时的 `origin/main` 一致。范围包括项目识别、上下文组装、检索验证、数据迁移和上手文档。全息记忆为 AI 助手保存项目经验、结论和事实，通过 MCP、CLI、DSH 及本地 Web 服务提供召回。以下条目均待修复，可按编号领取。

| 编号 | 优先级 | 问题 | 证据状态 |
| --- | --- | --- | --- |
| OM-01 | P0 | 默认 MCP 召回可能指向其他项目 | 已观察到，宿主绑定来源待查 |
| OM-02 | P0 | 长画像截断命中正文，计数仍按截断前统计 | 隔离复现 |
| OM-03 | P1 | 缺少走产品入口且默认执行的中文回归集 | 已核对 CI 与脚本 |
| OM-04 | P1 | CLI 缺少双机迁移所需的备份和恢复入口 | 已核对 CLI 与工具定义 |
| OM-05 | P2 | 不同 Node 版本对内嵌 NUL 文本的读取行为不同 | Windows 双版本复测 |
| OM-06 | P2 | 上手文档的安装版本和语义检索说明不一致 | 已核对 README 与快速上手 |

## OM-01 · 默认 MCP 项目识别

**现象与影响。** 从 Codex 对本项目调用 `memory_context`，省略 `scope` 时返回了其他项目的记忆，显式指定 `proj:全息记忆#30534c` 后返回本项目记忆。助手可能据此使用错误的项目约定。stdio 入口按启动时的 `OMNI_PROJECT_DIR` 或进程目录建立上下文。本次 MCP 实例最终使用的目录仍需在接入端确认。 [stdio 入口](../hosts/mcp/bin.mjs) · [宿主上下文](../hosts/shared/boot.mjs) · [MCP 协议](../hosts/mcp/server.mjs)

**复现。** 准备两个有不同项目键的临时工作区，在同一测试库里各写一条可区分的笔记。用同一个宿主从项目 A 切到项目 B，对同一查询分别调用不带 `scope` 和显式指定 B 的 `memory_context`。用 `node hosts/cli.mjs project show --dir <项目B的绝对路径>` 确认 B 的项目键。记录 MCP 实际响应，确认宿主传入了哪个目录，以及目录是在启动还是每次调用时解析。

**修复与验收。** 先确认宿主能否随会话传递当前工作区，再修正默认解析。让返回文本显示实际项目键及识别来源。无法确定工作区时，提示指定项目范围，并退回全局范围。能提供当前目录的宿主切到 B 后，首轮应返回 B 的笔记且排除 A 的项目笔记。显式指定范围和 CLI `--dir` 均应通过现有回归。

## OM-02 · 长画像挤掉命中正文

**现象与影响。** `memory_context` 先拼接画像、命中和代码索引，再按 1800 字符截断。内部返回值的 `hits` 仍按截断前统计。输入长画像时，助手可能拿不到完成当前任务所需的证据。 [预算与返回值实现](../hosts/shared/context-tool.mjs)

**复现。** 在仓库根目录将下面的代码通过标准输入交给 `node --input-type=module`。用例使用模拟工具。

~~~javascript
import { makeContextTool } from './hosts/shared/context-tool.mjs';

const markers = ['FIRST_RESULT_COMPLETE', 'SECOND_RESULT_COMPLETE'];
const tools = new Map([
  ['memory_profile', { execute: async () => ({ text: 'p'.repeat(1750) }) }],
  ['memory_search', { execute: async () => ({
    hits: markers.map((text, i) => ({ id: i + 1, kind: 'note', text })),
  }) }],
]);
const result = await makeContextTool({ tools }).execute({ query: 'fixture' });
console.log({
  length: result.text.length,
  reportedHits: result.hits,
  visibleHits: markers.filter((marker) => result.text.includes(marker)).length,
});
~~~

基线输出为 `length: 1800, reportedHits: 2, visibleHits: 0`。

**修复与验收。** 为任务命中预留预算，按完整条目组装并标出省略。维持总长度上限，记录实际呈现的计数并核对 CLI、HTTP 和 MCP 渲染分别能看到哪些字段。上述用例至少应完整呈现第一条短命中。实际呈现计数与输出文本一致，再覆盖长画像叠加代码索引、短画像和零命中三种情况。

## OM-03 · 产品入口的中文检索回归

**现象与影响。** CI 会跑 Golden 小样本，缺少 LoCoMo 数据集时，大样本脚本打印 `SKIP` 后成功退出。4.9.6 的 500 题答题实验中，调整排序后的准确率为 59.4%，原方案为 58.6%，差异未达统计显著（`p=0.4807`）。产品探针与答题实验采用不同的召回参数。 [CI 工作流](../.github/workflows/ci.yml) · [回归脚本](../scripts/check-retrieval-gate.mjs) · [实验数据](BENCHMARKS.md)

**复现。** 在无 LoCoMo 数据集的干净检出运行 `node scripts/check-retrieval-gate.mjs`，应看到 `SKIP` 和退出码 0。

**修复与验收。** 提交可分发的小型中文样本，通过实际 `memory_search` 和 `memory_context` 入口执行，覆盖同名跨项目、精确问题指纹、事件时间和来源原文。记录前几条命中、证据是否完整呈现和耗时。干净检出的 CI 无需模型 API 密钥即可执行，故意错配期望证据时必须报失败。产品指标与离线实验指标分别记录。上下文用例的通过标准依赖 OM-01 和 OM-02。

## OM-04 · CLI 双机备份与恢复

**现象与影响。** 核心工具已有 `memory_export` 和默认预览的 `memory_import`。运行 `node hosts/cli.mjs --help` 可确认 4.9.6 的 CLI 帮助没有对应命令，只接入 CLI 的用户缺少可重复的跨机迁移流程。 [CLI 入口](../hosts/cli.mjs) · [工具定义](../lib/tool-definitions.mjs) · [备份设计](ADR/019-backup-restore.md)

**修复与验收。** 在 CLI 复用现有导入导出工具与备份目录约束。恢复默认预览，实际写入需显式参数。用两个隔离数据目录做往返验证，确认预览无写入、重复导入可去重、项目键和备份覆盖的来源信息仍可读取、失效事实与墓碑状态正确。文档写清生成文件位置、备份内容范围以及预览和应用的步骤。

## OM-05 · Node 22 和 24 的内嵌 NUL 行为

**现象与影响。** 同一 Windows 机器上，Node 22.22.2（SQLite 3.51.2）读到 `ab`，Node 24.22.3（SQLite 3.54.1）读到完整的 `ab\u0000cd`。测试直接断言驱动会截断字符串，因此在 Node 24.22.3 上失败。失败发生在画像断言之前，实际的画像呈现行为需单独验证。 [用例](../test/min-content-gate-4.6.17.test.mjs#L257) · [CI 版本矩阵](../.github/workflows/ci.yml)

~~~powershell
node -p 'process.version + " sqlite=" + process.versions.sqlite'
node --test --test-name-pattern 'NUL-terminated' test/min-content-gate-4.6.17.test.mjs
~~~

**修复与验收。** 明确应用对读入和新写入的含 NUL 文本应执行的规则，再通过受影响的公开接口对既有行和新数据写断言。在 Node 22 和 24 的复现版本上跑定向和完整测试，并记录 Node、SQLite 和测试结果。安装冒烟需要可用的 npm，使用仅包含 Node 的宿主运行时时可通过 `npm_execpath` 提供 `npm-cli.js`。

## OM-06 · 上手文档版本与语义默认值

**现象与影响。** README 的 Windows 安装示例固定在 `v4.6.18`，快速上手固定在 `v4.1.1`。快速上手把默认路径概括为哈希向量。实际常驻 MCP/HTTP 默认启用离线语义模型，短进程 CLI 的 `context` 和 `search` 默认仅走词法和哈希向量，可传 `--semantic` 启用离线语义模型。 [README](../README.md) · [快速上手](QUICKSTART.md) · [CLI](../hosts/cli.mjs)

**修复与验收。** 统一两处的正式安装和验签版本来源，说明常驻入口与短进程 CLI 的差异。在带签名发布标签的干净检出中核对版本、帮助、安装预览和发布验签，并通过文档一致性检查。

## 评审基线验证

| 检查 | 结果 |
| --- | --- |
| 本机 `/health` | 4.9.6，`ok=true` |
| 隔离演示 | 写入一条笔记和一条事实，成功召回目标笔记 |
| Windows Node 22.22.2 | 全量 645 项通过 |
| Windows Node 24.22.3 | 补齐 npm 后定向复测 16 项，15 通过，1 失败（OM-05） |
| 本地 24 题 Golden | 全模式 Recall 为 1，MRR 为 0.958 |
| 本地 500 题 LoCoMo 检索门 | 会话级 Recall@10 为 0.7414，nDCG 为 0.5703，逐轮级 Recall@10 为 0.5198 |

修复提交或 PR 请引用对应的 OM 编号，附上改动前后的结果、运行环境和实际执行的验收命令。复核人按本页验收条件记录处理状态和对应提交。
