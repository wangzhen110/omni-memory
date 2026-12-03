# 全息记忆 4.9.16 完成与发版汇总（2026-12-03）

**结论：4.9.15 独立复核单的 OM-26～OM-30 全部闭环，五项均裁定“修”，无缓做、无不做。** 4.9.16 修复跨检出目录卡替换索引根（P1）、UTF-8 切片字节预算与公开字段、纯新增文件漏同步与 mtime 重复同步、`kind=symbol` 精确召回和更新记录门禁；全量测试 680/680，20 题代码记忆基准 20/20。数据库 schema 仍为 23，代码索引 schema 仍为 20，无迁移。

## 一、复核事实与裁决

| 项 | 级别 | 复核事实 | 裁决 | 落地位置 |
|---|---|---|---|---|
| OM-26 | P1 | 同一 scope 的两个检出 A/B；读取 B 的 `dir:` 卡会自动 `indexProject(B)`，改写 meta root 并删 A 的索引文件 | 修；保留已绑定索引，跨检出只读并返回 `rootMismatch`，不自动切换 | `lib/project-index.mjs` `sameRoot` / `projectContext` / 同步前置保护 |
| OM-27 | P2 | `maxBytes` 用 JS 字符数而非 UTF-8 字节；结构化代码 ref 缺 `actualSha`、`totalLines`、`truncated`、`bytes` | 修；按 UTF-8 源字节计，码点安全截断，补齐公开字段 | `truncateUtf8` / `readCodeSlice` / `codeSliceRef` / `appendCode` |
| OM-28 | P2 | 自动同步只检查已有文件 stamp，纯新增文件不触发；仅 mtime 变化会每次重复同步 | 修；目录 inventory 检测新增文件；sha 未变时只更新时间戳并返回 `touched` | `walkFiles({inventoryOnly:true})` / `indexProject` `touchedFiles` / `projectContext` |
| OM-29 | P2 | `kind='symbol'` 被当作具体数据库 kind 过滤；相似候选按字母序截断可把精确符号挤出 | 修；`symbol` 不再过滤具体类型；精确/限定名称和前缀在 SQL 候选截断前优先 | `searchSymbols` 排除列表与 `ORDER BY CASE` |
| OM-30 | P2 | 当前 main 的更新记录门禁缺少 `a328681`、`5d3cb67`、`15100c54` | 修；重新生成 `docs/UPDATES.md`，在最终报告修订提交上重跑 `npm run check` | `npm run update-log` / `scripts/check-update-log.mjs` |

复核中发现一处既有回归：首轮全量测试中 `review-4.9.9.test.mjs` 的 OM-19 断言 `cwd-only must validate the B checkout` 失败。根因是 OM-26 保护把新鲜度也算在了已绑定 root A 上，导致 cwd=B 仍显示 `stale=0`。修复为“索引和代码读取仍用绑定 root，新鲜度用请求 root 计算”：既不让 B 改写 A，也保留 OM-19 的 cwd/scope 校验语义。新增跨检出测试同时断言 `stale>=1`。

## 二、实现

### 2.1 OM-26 跨检出索引根保护

- 新增 `sameRoot(left, right)`：Windows 大小写不敏感，其余平台按解析后的绝对路径比较。
- `projectContext` 先读取 `requestedRoot` 与 `boundRoot`；不一致时：
  - `rootMismatch=true`；
  - 索引读取、代码切片仍使用 `boundRoot`；
  - 新鲜度使用 `freshnessRoot=requestedRoot`，卡片如实显示 B 与 A 的差异；
  - 不自动同步，避免 `indexProject` 改写 meta root、删除原索引文件；
  - 卡片顶部输出根不一致提示，指引显式 `project sync --root`。
- 自动同步新增 `existsSync(root)` 保护；root 不存在时跳过，避免把临时不可用检出误判为全量删除。
- 返回值新增 `requestedRoot`、`rootMismatch`；未找到目标时也返回这两个字段。

### 2.2 OM-27 UTF-8 字节切片与公开字段

- 新增 `truncateUtf8(value, maxBytes)`，按码点截断，不切断多字节字符。
- `readCodeSlice` 的 `maxBytes` 改为 UTF-8 源字节：
  - 计入选中行内容与行间换行；
  - 不计显示行号前缀 `   1 | `；
  - 超限时截断行内内容，返回确定的 `endLine`、`bytes`、`truncated`。
- 新增 `codeSliceRef(slice)`，代码 ref 现在包含：
  `type/path/startLine/endLine/sha/actualSha/stale/truncated/totalLines/bytes`。
- 文本头增加 `actual:`、`truncated`、`bytes`；截断时输出“截断于第 N 行”。

### 2.3 OM-28 新增文件与时间戳收敛

- `walkFiles` 增加 `inventoryOnly`，只做路径/大小/mtime 清点，不解析源码。
- 模块卡锁定 `module:`/`dir:` 时，读取已索引文件 stamp，同时用 inventory 检测纯新增文件；新增文件或已有文件变化触发一次增量。
- `indexProject` 增加 `touchedFiles`：sha 与 module key 未变、仅 mtime/bytes 变化时，只更新 `code_files` 的 `mtime_ms/bytes/indexed_at`；report 新增 `touched`。
- 下一次查询 `stale=0`，不再重复同步。

### 2.4 OM-29 符号精确召回

- `kind='symbol'` 加入排除列表，不再作为数据库 `kind` 过滤，返回所有符号类型。
- `searchSymbols` SQL 增加候选排序：
  - 精确 `name` / `qualified_name` 优先；
  - 前缀名称其次；
  - 再按 name；
  - 候选上限至少 200、最多 2000，避免相似候选按字母序把精确目标挤出。
- 具体类型过滤（如 `const`、`function`）仍保留。

### 2.5 OM-30 更新记录门禁

- 重新生成 `docs/UPDATES.md`，覆盖 4.9.15 报告回填提交与 4.9.16 提交。
- 在包含最后一轮完成报告修订的提交上重跑 `npm run check`；没有放宽门禁。

## 三、验证

### 3.1 专项

`test/project-index.test.mjs` **35/35** 通过，约 1.16s。新增 4 项：

1. 跨检出目录卡保留 A 的文件、符号、默认 root；`rootMismatch=true`、`sync=null`、文本含“根不一致”，且 `stale>=1`。
2. `maxBytes=256` 时 UTF-8 多字节内容 `bytes<=256`、`bytes>=253`；多行截断、`actualSha`、`totalLines`、`truncated`、`endLine` 均验证；改文件后 `actualSha != sha`。
3. 新增文件触发目录卡增量；仅 mtime 改变时 `sync.parsed=0`、`sync.touched>=1`；第二次读取 `sync=null`。
4. 45 个相似 `aTargetN` + 目标 `targetName`；`all` / `symbol` / `const` 三种 kind 且 `limit=1` 均命中 `targetName`。

OM-19 与项目索引联合复跑 **39/39** 通过，确认跨检出保护没有破坏 cwd/scope 校验。

### 3.2 20 题基准

本机 `npm run bench:code`：

- 索引：**567 files / 1,712 symbols / 34 APIs / 1,035 edges / 298ms**（本机工作区含未跟踪复核文档；云主机干净检出为 561 files / 1,628 symbols / 967 edges / 1,360ms）。
- **top1 100%、top5 100%、MRR 1.000、p95 27–32ms**。
- q11 root 模块卡约 93ms，q20 新鲜度约 27–32ms。

云主机同一基准：**561 files / 1,628 symbols / 34 APIs / 967 edges / 1,360ms**，top1 100%、top5 100%、MRR 1.000、p95 48ms。

### 3.3 全量

| 运行时 | 结果 | 耗时 | 全量前后 `omni*` | 日志 |
|---|---|---|---|---|
| Node 22.22.2 | **680/680** | 518,271.7909ms | 446 → 446（净增 0） | `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.16-final2.log` |
| Node 24.22.3 | **680/680** | 587,226.1367ms | 446 → 446（净增 0） | `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.16-final.log` |

680 = 4.9.15 的 676 + 本次新增 4 项。TAP 真值：`680 tests / 680 pass / 0 fail / 0 skipped / 0 cancelled`。

如实记录一次非代码回归：Node 22 首轮全量在 `property-reliability.test.mjs` 出现文件级 `EPIPE: broken pipe, write`，TAP 为 `678 tests / 677 pass / 1 fail`；该文件单独复跑 3/3 通过。清理 95 个残留 `omni-project-*` 测试夹具后重跑，得到上表 680/680。EPIPE 未复现，判定为测试夹具/子进程管道抖动，不作为代码通过依据；最终证据只采用 680/680 的干净重跑。

### 3.4 门禁、运行态与云主机

- `npm run check`：exit 0；`680 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.16`；`documentation is consistent`；产品门、检索门均 OK。
- 本机 7788：`npm run setup:dev` 安装并启动 4.9.16，安装提交 `73df18657650f90bdf164a2c36606053f8bdae5f`；`/health` 返回 `{"ok":true,"version":"4.9.16","project":"proj:全息记忆#30534c","tools":30}`；库 49.9 MiB、schema 23、2400 notes / 61 facts；doctor 0 错误 0 警告。
- HTTP `/omni-memory/project/context`：`module:root` + `includeCode=1&maxLines=2` 返回 `ok=true`、`chars=1799`、`refs=3`、`stale=0`，自动增量同步 193ms。
- HTTP 跨检出实测：请求 root 为临时目录、`ref=dir:lib` 时返回 `rootMismatch=true`、`root=D:\xiangmu\全息记忆`、`stale=1`、`sync=null`，卡片顶部有“根不一致”提示；随后不带请求 root 再读 `dir:lib`，`stale=0`，证明原索引未被改写。
- 云主机 `vm`（Linux，Node v22.23.4 / npm 10.9.9）已拉取到 `73df186`：`npm test` exit 0，**680 tests / 675 pass / 0 fail / 5 skipped**（2 项仅 Windows 启动器安装、2 项未拉取 `locomo10.json`、1 项大小写不敏感路径仅 Windows/macOS），116,896.913829ms，`/tmp` 的 `omni*` 前后均为 0。测试日志 `/tmp/npm-test-4.9.16-vm.log`；基准日志 `/tmp/bench-4.9.16-vm.log`。

## 四、设计契约

已更新 `docs/DESIGN.md`：

- **FR-71**：`maxBytes` 按 UTF-8 源字节计（选中行内容 + 行间换行，不含显示行号前缀）；超限可截断行内内容并返回确定范围；切片 ref 带 `actualSha`、`totalLines`、`truncated`、`bytes`；专项 35 项。
- **FR-72**：`kind=symbol` 返回符号集合，具体类型过滤保留；精确/限定名称在候选截断前优先；目录卡自动同步检测新增文件；sha 未变但 mtime/bytes 变化只更新时间戳；同 scope 不同检出保留绑定索引，新鲜度按请求检出计算。
- **6.14**：跨检出保护、UTF-8 预算、`touched` 收敛、`kind=symbol` 与 567 files / 298ms / p95 27–32ms 基线（云主机 561 files / 1,360ms / p95 48ms）。
- **NFR-10**：680/680（100%，TAP 真值门）。

边界：

- schema 仍为 20；无新增表、迁移或源码副本。
- `includeCode` 默认关闭；`maxLines` / `maxBytes` 有硬上限。
- 跨检出保护只影响卡片的读取与同步；要切换索引根必须显式 `project sync --root`。
- 关系边仍是静态 import 与 tests，不是运行时调用图；真实路由 method 是启发式推断。
- 历史与原因仍按 note 文本匹配路径；匹配不到时明确显示“索引未绑定历史”。

## 五、取舍与残余风险

- **OM-26 选择“保留绑定索引 + 显式切换”**：没有引入每检出独立索引 id（需要迁移与调用方改造），也没有在跨检出时自动重建（会删除原索引，风险更高）。代价是 B 检出需要显式 `project sync --root`；换来 A 的索引不被静默改写。
- **OM-26 新鲜度按请求 root 计算**：这是对首轮 OM-19 回归的修正；索引与代码读取仍用绑定 root，避免把 B 的行号/sha 与 A 的代码混读。代价是卡片会显示 `stale>0`，需要阅读顶部根不一致提示。
- **OM-27 不计显示行号前缀**：`maxBytes` 对齐源文件字节，而不是终端展示宽度；调用方若按展示字符估算会看到更小的切片，这是有意的确定性语义。
- **OM-28 inventory 只用于模块/目录卡**：符号与文件查询保持只读，不增加每次查询的全仓扫描；模块卡新增一次 inventory（本机 root 卡约 193ms），换取纯新增文件不漏同步。
- **OM-29 候选上限 200–2000**：精确/限定名称与前缀已优先；极端大的相似符号家族仍可能让非精确的归一化匹配落在候选外，这是当前 SQL 候选模型的边界。
- **OM-30 不放宽门禁**：重新生成更新记录，不通过忽略缺失提交来“变绿”。
- **残余风险**：首轮全量出现过一次 `property-reliability` 的 EPIPE 抖动，单文件复跑通过、干净全量 680/680 通过；若云主机或 CI 再现，应先查测试夹具/子进程管道，不应把它归因于 4.9.16 代码。20 题基准是人工构造集，不证明所有自然语言代码问题都能命中。

## 六、发布落地

- 版本：`package.json` / `package-lock.json` / `docs/DESIGN.md` / `docs/REFERENCE.md` 均为 **4.9.16**；README 测试计数 **680/680**；CHANGELOG 新增 4.9.16 条目。
- 代码/测试：`lib/project-index.mjs`、`lib/tool-definitions.mjs`、`test/project-index.test.mjs`。
- 代码提交：**`73df186`** — `fix: close project index review items OM-26 to OM-29 (4.9.16)`，已推送到 `origin/main`。
- 文档提交：**`8998aa2`** — `docs: record 4.9.16 project index review fixes`。
- 更新记录提交：**`749d9b7`** — `docs: update per-commit update log for 4.9.16`。
- 报告与收尾提交：**`a1623bd`**、**`96a6ab6`**、**`ae36b77`** — 报告回填与最终更新记录，均已推送 `origin/main`。
- 发版门禁：在 `ae36b77` 上 `npm run check` exit 0，`680 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.16`，更新记录覆盖 282 commits，产品门与检索门 OK；其后的报告措辞与更新记录回填为纯文档变更。
- 本机 7788：已安装并启动 4.9.16（安装提交 `73df186`），`/health`、doctor、HTTP 代码切片与跨检出保护实测通过。
- 云主机：已同步 `ae36b77`，`npm run check` exit 0（launcher compile 仅 Windows 可跑，已跳过；retrieval-gate 因无公共评测包 SKIP）；全量 680 tests / 675 pass / 0 fail / 5 skipped。

## 七、复现命令

```powershell
# 专项（35 项）
node --test test/project-index.test.mjs

# OM-19 与项目索引联合（39 项）
node --test test/review-4.9.9.test.mjs test/project-index.test.mjs

# 全量（Node 22）
npm test

# 20 题基准
npm run bench:code

# 门禁
npm run check
```
