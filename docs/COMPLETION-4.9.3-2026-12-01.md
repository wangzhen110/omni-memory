# 4.9.3 完成报告：事件抽取精度与存量重建（2026-12-01）

## 结论

4.9.3 修的是事件层的**字段精度**，不是检索链路：真实库旧 `participants` 144 条全部是字段标签、技术词、OCR 抬头或公式符号，没有真实人名；中文地点与点/斜杠日期有覆盖缺口；中文事件类型几乎全部落到 `action`。本轮收紧人名规则、补地点与日期、加中文类型线索，并新增 `--rebuild` 对存量事件重抽。

4.9.2 的 hybrid 链路保持不变：事件只负责定位，答案仍回填 owner note/chunk 原文。4.9.1 的准确率结论继续有效，本版不新增 LLM 答题准确率声明。

## 问题与根因

- **中文参与人误抽**：旧规则只要求线索词后 2–3 个汉字，`同步支持` → `步支持`、`目标 uid` → `目标`、`事件层是定位器` → `定位器`、`说明：` → `说明`；`解法/路径/时效/计算书` 也因首字是姓氏被收。
- **英文参与人误抽**：`Task/Skill/Name/Keys/Direction/Collection/Codex/CloudBase` 被当成大写人名；`Sam Mau`、`Luoshe Town`、`Rm/Si/Zp` 等 OCR/公式串也会进入。
- **中文地点缺口**：`去了北京`、`到了上海` 没有行政后缀时抽不到；`where_text` 真实库只有 18 条。
- **日期缺口**：正文 `2026.12.01`、`2026/12/01` 不被 `inferEventAt` / `parseEventAt` / `whenText` 识别；真实库 `dated` 417 条。
- **类型退化为单一 facet**：旧库 `action` 2,263/2,296 = 98.6%，`participants`/类型过滤几乎没有区分度。

## 实现契约

- **中文人名**：必须是“常见姓氏 + 像名字的末字”（含 `王总/李工` 称呼），或 `小/阿/老` 昵称；线索词后必须跟 `CJK_VERB`、句末或句末标点，不再接受任意逗号/空格。`说明/解法/路径/时效/计算书/目标/定位器/式中/症状/有效圈数/请回复` 等进入停用表。
- **拉丁人名**：说话人行必须有真实对话内容；句中名字必须有 `with/by/met/...` 人物线索，或句首“名字 + 人物动词”；多词名逐 token 检查技术停用词，`Rm/Si/Zp`、OCR 抬头、公式符号不再入参与人。
- **中文地点**：新增无行政后缀城市/省份表，`在/去/到/从 + 可选“了” + 城市名` 可抽；原后缀正则也接受 `去了公园`、`到了公司`。
- **日期**：`YYYY-MM-DD`、`YYYY/MM/DD`、`YYYY.MM.DD` 同时进入 `whenText`、`inferEventAt`、`parseEventAt` 和 `timeRange` 当日上界。
- **中文类型**：补 `achievement / state_change / plan / social / routine` 中文线索，并收紧弱词：裸 `成功`、裸 `发布`、`未达成` 不算成果；`计划/明天/下周` 优先于成果与状态，避免“明天上线”被误判为已上线。
- **存量重建**：`backfillEvents(db, { rebuild: true })` 对全部活 note/chunk 重抽并用新元组替换旧元组；`node scripts/backfill-events.mjs --rebuild` 暴露 CLI。默认仍只补缺失行，不改变老行为。

## 验证

### 自动化

- 定向：`test/event-index.test.mjs` **20/20 通过**。
- 全量：`npm test` **643/643 通过**，0 fail / 0 cancelled / 0 skipped，`duration_ms 113847.5759`。
- `npm run check` exit 0：文档一致；语法 86 个文件；客户端 3 个槽位；语义资产 11 个 / 37.5 MiB；启动器 SHA-256 校验通过；更新日志覆盖 230 个提交；检索门 session recall@10 `0.7444`、nDCG `0.5703`、turn recall@10 `0.5198`。

新增回归覆盖：字段标签与技术词、拉丁技术串、无后缀城市、点/斜杠日期、中文类型、`未达成`/裸 `发布` 负例、`和张三开会` 双字动词不吞名字、`rebuild` 替换旧元组。

### 生产库重建

备份：`C:\Users\Administrator\.dsh\memory\backups\pre-event-extract-4.9.3-2026-12-01.db`，49,127,424 bytes，SHA-256 `86E9C951B5EDDBC4C34ED165A9EB02421EE74494B15D2A49689BB72A8CABA54C`。

重建：`node scripts/backfill-events.mjs --rebuild --batch 1000`；notes 2,295、chunks 2、scanned 2,297、remaining 1、elapsed 224ms；事件总数 2,296（重抽前后不变）。

| 指标 | 重建前 | 重建后 |
|---|---:|---:|
| events | 2,296 | 2,296 |
| dated | 417 | 420 |
| resolved_at | 0 | 0 |
| withParticipants | 144 | 0 |
| withWhere | 18 | 19 |
| action | 2,263 | 1,898 |
| achievement | 8 | 36 |
| state_change | 21 | 187 |
| plan | 1 | 79 |
| routine | 1 | 46 |
| social | 2 | 50 |

旧 `participants` 共 144 行、96 个不同值，逐值复核均为 `式中/说明/症状/用途/材质/线径/有效圈数/请回复`、`Codex/Skill`、`Registered No./Product/Applicant` 等技术或表头串，没有真实人名。重建后 `withParticipants=0` 是当前“项目/技术记忆为主”语料的正确精度结果，不是把真名漏掉；干净对话样本仍能抽 `张三/李四/小王/Melanie/Caroline`。

旧噪声行复核：

| note | 旧 participants | 新 participants | 新类型 |
|---:|---|---|---|
| 2344 | `Task, Skill` | `[]` | state_change |
| 2343 | `步支持` | `[]` | state_change，`when_text=2026-12-01` |
| 2341 | `目标` | `[]` | state_change |
| 2340 | `定位器` | `[]` | action |
| 2337 | `Skill, Name, Keys, Direction` | `[]` | action |

### 干净样本

- `2026年11月30日，我在公司和张三一起修复了登录问题。` → `张三`、`when_text=2026-11-30`、`state_change`、confidence `0.95`。
- `10 May, 2023 Melanie: I moved to Berlin in April with Caroline.` → `Melanie, Caroline`、speaker `Melanie`、where `Berlin`、`state_change`、`0.95`。
- `上周我和李四去了北京，吃了烤鸭。` → `李四`、`when_text=上周`、`where=北京`、`action`。
- `和张三开会讨论。` → `张三`、`social`；回归防止 `开会` 的双字动词把名字吞成“张三开”。

## 取舍与风险

- **不把 `resolved_at=0` 当失败**：当前语料相对事件没有可用锚点，重抽不伪造日期；字段仍保留 `when_text` 原话。
- **生产库 participants=0 是可解释结果**：当前库是项目/技术记忆，不是个人对话；不能为了“好看”放宽规则把 `式中/说明` 收回来。真实人名回归由测试和干净样本保证。
- **事件类型仍是确定性词法 facet，不是语义分类器**：长 API 说明里仍可能有 `prize`、`已发布` 等词造成少量类型噪声；类型只做过滤入口，事件 `what` 不作为答案，hybrid 仍回填 owner 原文。
- **不改 schema**：仍为 23；`events` 是派生索引，可删可重建。
- **不新增 LLM 准确率声明**：4.9.1 的 B/C/D 对照仍是唯一答题准确率证据；4.9.3 只证明抽取字段与重建可用。

## 交付物

- 代码提交：`a0fc56c` `feat: tighten event extraction and add rebuild (4.9.3)`
- 关键文件：`lib/event-extract.mjs`、`lib/event-index.mjs`、`lib/time-range.mjs`、`scripts/backfill-events.mjs`、`test/event-index.test.mjs`
- 文档：`README.md`、`docs/CHANGELOG.md`、`docs/DESIGN.md`
- 证据：`docs/evidence/4.9.3-event-extract.json`
