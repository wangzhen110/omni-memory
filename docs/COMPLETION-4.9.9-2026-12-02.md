# 4.9.9 完成报告：4.9.8 独立复核 OM-12～OM-15（2026-12-02）

4.9.8 独立复核单的 OM-12～OM-15 四项全部关闭。基线为 4.9.8 的 `8a38426`，代码修复提交 **`8dcb3d6`**，更新记录 **`e0d18d1`**，已推送 `origin/main`。Node 22.22.2 与 Node 24.22.3 全量均 **658/658** 通过，`npm run check` 全绿；本机 7788 已安装并运行 **4.9.9**，云主机同步 `e0d18d1` 后 658 项测试 653 通过、5 项平台跳过，`check` 通过。

## 一、复核单与基线

- 复核文件：`docs/REVIEW-4.9.8-2026-12-02.md`（随本次修复提交入库）。
- 复核基线：`8a38426`（4.9.8 docs 最终 main；代码 HEAD `f2d0423`）。
- 复核检出：OM-12（P1）、OM-13（P2）、OM-14（P2）、OM-15（P2）。
- 基线定向复现：新增 `test/review-4.9.8.test.mjs` 后，在 4.9.8 代码上 Node 22 与 Node 24 均为 **0/4**：
  - OM-12 期望 note 文本 hex `4669...70726566697800...`，实际截止在第一个 NUL 前；
  - OM-13 事实结构化字段读取不一致；
  - OM-14 损坏 `.omni-project` 返回 `proj:child#c5b9ec`，而非有效父级 `proj:om14-parent#cccccc`；
  - OM-15 B 项目未变文件被报告 `stale=1`。

## 二、逐项修复

### OM-12 P1：Node 22 导出丢失旧记录 NUL 后缀

- 根因：Node 22 SQLite 驱动在 TEXT 的第一个 NUL 处截断，Node 24 返回全长；`snapshotStore()` 直接用 `SELECT *` 的 TEXT 值序列化 JSON。
- 修复：`lib/store.mjs` 新增 `rowsPreservingTextBytes()`：按 `PRAGMA table_info` 找 TEXT/CHAR/CLOB 列，用 `CAST(col AS BLOB)` 取字节并 `Buffer.toString('utf8')` 解码；notes/facts/chunks/edges/note_candidates/entities 按 id，relations/entity_aliases/persona 分别按 name/alias/key 合并。空字符串仍为 `''`，SQL NULL 仍为 `null`。
- 导入：`planImportNotes()` / `planImportChunks()` 只跳过 `text == null`，允许空字符串，避免导出后恢复丢行。
- 边界：公开读取仍按 `beforeNul` 前缀返回；备份与磁盘原始字节保留完整 NUL，不做破坏性迁移。

### OM-13 P2：事实结构化字段未统一 NUL 前缀

- 修复：`lib/search.mjs` 的 `searchFacts()`、图召回 `graphExpand()`，`lib/tool-definitions.mjs` 的 `memory_get`、`memory_timeline`，以及 `lib/read-routes.mjs` 的 `/list`、`/node`、图摘要统一对 fact `subject` / `relation` / `object` / `source` 应用 `beforeNul`。
- timeline 查询：用 `CASE WHEN instr(col, char(0)) > 0 THEN substr(...) ELSE col END` 按可见前缀匹配实体，隐藏后缀不再导致查不到；timeline 条目新增 `source` 可见前缀字段。

### OM-14 P2：损坏身份文件触发伪项目

- 修复：`readProjectIdentityFile()` 拒绝非法 JSON（以 `{` / `[` 开头）、JSON 数组/标量、无 `key` 且无 `id` 的对象；只接受合法 `proj:...#hash` 或稳定 `id`，不再把原始内容散列成项目。
- 探测：`hosts/shared/project-root.mjs` 的 `hasProjectIdentity()` 复用同一校验；损坏子文件不再挡住有效父级，`nearestProjectRoot()` 可继续向上找到父级身份。
- 启动兜底：`projectKeyFromCwd()` 在存在无效身份文件且无有效父级/Git 根时回 global；普通目录保留历史路径派生行为。

### OM-15 P2：跨项目上下文用错文件校验目录

- 修复：`hosts/shared/context-tool.mjs` 的 `resolveScope()` 返回实际 `root`；`memory_context` 将它作为 `project_context.root`。`projectRootFor()` 在无显式 root/cwd 时先读取该 scope 的 `indexedProjectRoot()`；`lib/project-index.mjs` 导出该函数。
- 效果：A 宿主查询 B 项目时，B 未变文件 `stale=0`，修改 B 后 `stale=1`；A/B 存在同名 `src/fixture.mjs` 仍以 B 为准；显式 scope 缺少 root/cwd 时使用索引根。

## 三、验证与证据

### 定向回归

- `test/review-4.9.8.test.mjs`：**Node 22.22.2 4/4，Node 24.22.3 4/4**。
- 覆盖：note/fact/chunk 的 NUL 字节、空字符串、SQL NULL；fact 的 get/enumerate/ranked/timeline 字段与 SQL `hex()`；非法 JSON、缺 key、无效 key、有效父级身份；A/B 同名文件与 `stale=0/1`。

### 跨 Node 版本备份往返

- Node 22 导出 → Node 24 导入；Node 24 导出 → Node 22 导入，使用同一 fixture 覆盖 note、fact、chunk、空字符串和 NULL。
- 双向导入按 SQLite `hex()` 逐列一致：
  - note text：`46697874757265206261636b757020707265666978004669787475726520737566666978`
  - fact object：`466978747572652042657461004669787475726520737566666978`
  - chunk text：`46697874757265206368756e6b20707265666978004669787475726520737566666978`
  - 空 note text：`''`；NULL source 仍为 `null`；两次导入 `skipped=0`。
- 4.9.8 基线同一 fixture 的 Node 22 导出只得到第一个 NUL 前的 hex，确认 OM-12 已关闭。

### 全量测试

- Node 22.22.2：`npm run verify` **658/658**，duration **135465.43ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.9-full.log`。
- Node 24.22.3：按 `package.json` 的 `"test/*.test.mjs"` 范围 **658/658**，duration **128131.35ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.9-full.log`，TAP `.test-results.tap`。
- 计数来源：4.9.8 的 654 + `test/review-4.9.8.test.mjs` 4 项 = **658**。
- `npm run check`：`658 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.9`，`documentation is consistent`。
- 产品门：`cross-project first=5 hits=8`、`problemKey first=5 expected=5`、`event date=2023-05-08`、`hydrated id=8 source=fixture/blue-signing`、`context hits=2/2 chars=1290`、`product-gate OK`。

### 运行态

- `npm run setup:dev` 完成安装，doctor：`@local/omni-memory 4.9.9`、launcher `d7ba3e76...`、DB 48.8 MiB、schema 23、2367 notes / 61 facts、0 错误 0 警告。
- `GET http://127.0.0.1:7788/health`：`{"ok":true,"version":"4.9.9","project":"proj:全息记忆#30534c","sessionId":"host-c59dd223","tools":30}`。
- 三个记忆回写后为 2370 notes；2026-12-02 检索吞吐 **211ms，24 条候选（展示 5 条）**。

### 云主机

- `/home/user/omni-memory-vm` 已 `git reset --hard origin/main` 到 `e0d18d1`，工作树干净；Node `v22.23.4`、npm `10.9.9`。
- `npm ci`：2 packages。
- `npm test`：**658 tests / 653 pass / 0 fail / 5 skipped**，duration **103316.45ms**；5 项为 Linux 平台跳过。
- `npm run check`：通过；`update log covers 252`；launcher compile 检查在 Linux 跳过；产品门通过，retrieval-gate 在云主机按设计 SKIP。

## 四、设计契约

新增并已写入 `docs/DESIGN.md`：

- **FR-61**：备份快照所有文本列按 `CAST AS BLOB` 读取，Node 22/24 导出同一库得到相同 JSON；普通文本、空字符串、SQL NULL 保持原义；公开读取仍按 `beforeNul`。
- **FR-62**：`memory_get`、`enumerate`、`ranked`、`hybrid`、`memory_timeline` 的 fact 结构化字段统一可见前缀；timeline 查询按可见前缀匹配。
- **FR-63**：损坏/无键身份文件不生成伪项目；有效父级优先，无身份且无 Git 根回 global。
- **FR-64**：跨项目上下文按请求项目根校验文件；显式 scope 缺 root/cwd 时用索引根；A/B 同名文件以请求项目为准。

## 五、取舍与边界

- **为什么不在导出时清洗 NUL**：备份的职责是可移植恢复，必须保留原始字节；公开读取才按 `beforeNul` 隐藏后缀。破坏性迁移会让旧记录不可审计。
- **为什么用 BLOB 而不是 `hex()`**：`hex()` 需要二次解码且会放大 JSON；BLOB 直接得到字节，UTF-8 解码后 `JSON.stringify` 会安全转义 NUL。
- **为什么保留普通目录路径派生**：这是 3.9.4 之前启动层的历史行为；本轮只修正“存在但损坏的身份文件”，避免把无身份普通目录的既有项目层全部打散。
- **索引根缺失时**：`projectRootFor()` 仍会回退宿主目录；这是兼容旧宿主的安全回退，不声称能校验不存在的索引。已索引的显式 scope 使用其索引根。
- **版本发布方式**：4.9.9 沿用 4.9.8，不打 tag / Release，按 `main` 用 `npm run setup:dev` 安装；官方签名 Release 路径不受影响。
- 未提交用户既有改动：`AGENTS.md`、`package.json` / `package-lock.json` 的 `ffmpeg-static` / `playwright-core` 依赖、`docs/AUDIT-CHECKLIST.md`、`宣传视频/`；未处理用户既有 docs 删除。发版提交只包含 `package.json` / `package-lock.json` 的版本号。

## 六、提交与证据文件

- `8dcb3d6` — `fix: resolve 4.9.8 review OM-12..OM-15 (4.9.9)`（14 文件，489 插入 / 60 删除）
- `e0d18d1` — `docs: update per-commit update log for 4.9.9 fix`
- 复核单：`docs/REVIEW-4.9.8-2026-12-02.md`
- 定向测试：`test/review-4.9.8.test.mjs`
- 设计规格：`docs/DESIGN.md` FR-61～FR-64
- 更新记录：`docs/CHANGELOG.md` 4.9.9
- 发版汇总：`docs/全息记忆-4.9.9-发版汇总-2026-12-02.md`
