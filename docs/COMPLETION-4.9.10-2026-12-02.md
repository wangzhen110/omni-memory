# 4.9.10 完成报告：4.9.9 独立复核 OM-16～OM-19（2026-12-02）

4.9.9 独立复核单的 OM-16～OM-19 四项全部关闭。复核基线为 `b274f59`（4.9.9 最终 docs HEAD），代码修复提交 **`754a966`**，更新记录 **`3aacbd7`**。提交后 Node 22.22.2 与 Node 24.22.3 全量均 **662/662** 通过，`npm run check` 全绿；4.9.9 基线定向测试 Node 22 为 **0/4**，修复后双 Node 均 **4/4**。

## 一、复核单与基线

- 复核文件：`docs/REVIEW-4.9.9-2026-12-02.md`（随本次修复提交入库）。
- 复核基线：`b274f59`（4.9.9 最终 docs HEAD；与代码提交 `e0d18d1` 之间只有 docs 提交）。
- 复核检出：OM-16（P1）、OM-17（P2）、OM-18（P2）、OM-19（P2）。
- 新增 `test/review-4.9.9.test.mjs` 覆盖四项；在 4.9.9 代码上 Node 22.22.2 为 **0/4**。
- 修复后定向：Node 22 **4/4**，Node 24 **4/4**；4.9.8 + 4.9.9 两组定向合计双 Node 各 **8/8**。

## 二、逐项修复

### OM-16 P1：快照文本键不再合并

- 根因：`lib/store.mjs` 的 `rowsPreservingTextBytes()` 先 `SELECT *`，再按 key 做第二次 SELECT 并建 Map 匹配。Node 22 的第一次结果已把 TEXT key 在首个 NUL 截断，两个同前缀键都变成 `Fixture`，后者覆盖前者；导出 JSON 与恢复目标库因此只剩一条。
- 修复：`textColumnsOf()` 改为 `columnInfoOf()`，返回每列名称与是否 TEXT/CHAR/CLOB；`rowsPreservingTextBytes()` 改为**单次 SELECT**，所有列只投影一次，文本列用 `CAST("col" AS BLOB) AS "col"` 读取，再按 UTF-8 解码。不再用 key 做二次 Map，也不产生重复列名。
- `snapshotStore()` 对 notes、facts、chunks、edges、note_candidates、entities、relations、entity_aliases、persona 全部走该函数；relations/entity_aliases/persona 的调用去掉了原来的 key 参数。
- 空文本保持 `''`，SQL NULL 保持 `null`，整数主键仍为整数；公开读取仍按 `beforeNul` 前缀。
- 定向断言覆盖源库、备份 JSON、目标库三处的 persona/relations/entityAliases/entities 键与值，以及空文本、NULL、整数 note id。

### OM-17 P2：JSON 身份值严格校验

- 根因：`readProjectIdentityFile()` 把 JSON `null` 与解析失败共用 `parsed = null`，`null` 落入纯文本分支后被散列成项目；对象 `id` 经 `String()` 变成 `[object Object]` 后被散列。
- 修复：新增 `parsedOk`，明确区分 JSON 解析成功与传统纯文本。JSON 解析成功时只接受普通对象；`null`、数组、字符串、数字、布尔值一律拒绝。`key` 只接受字符串；`id` 只接受字符串或有限数字；对象、数组、`null`、布尔 id 直接拒绝；`name` 只在字符串时采用。
- 合法旧纯文本 `proj:...#hash` 或稳定 id 继续支持；损坏子身份仍让位给有效父级身份。

### OM-18 P2：Git 根回退生成稳定键

- 根因：存在但损坏的身份文件会阻断 Git 项目回退，`projectKeyFromCwd()` 回 global，而 `scopeSource` 仍显示 Git 根。
- 修复：`lib/store.mjs` 新增 `nearestGitRoot()`；`projectKeyFromCwd()` 在发现存在但无效的身份文件时，如果位于 Git 检出内，改用 `.git` 根的规范化路径生成 `proj:...#hash`；普通目录仍回 global。有效父级身份仍优先于 Git 根。
- `hosts/shared/project-root.mjs` 的 `hasProjectIdentity()` 继续复用同一校验；`hosts/shared/context-tool.mjs` 只在 `resolveProjectKey()` 返回具体项目时显示 `.git 根` 来源，不再出现 `scope=global` 与 Git 来源并存。

### OM-19 P2：scope 与 cwd 同时出现

- 根因：`resolveScope()` 只要显式 scope 存在就跳过 cwd，`root` 为 null，`project_context` 回退到索引根 A；B 检出变化仍 `stale=0`。
- 修复：即使有显式 scope，也解析 cwd 的项目根与项目键。两者项目键一致时 `root = cwdRoot`，来源显示 `显式 scope + cwd 参数（...）`；只传 cwd 时使用 cwd 根与键；只传 scope 时保持原有行为，使用该 scope 的索引根。
- 键不一致时保留显式 scope，不把 cwd 用于代码校验；`scopeSource` 明确提示 `项目键不一致，未用于代码校验`，并跳过 `project_context`，避免生成误导代码包。

## 三、验证与证据

### 定向回归

- 4.9.9 基线 Node 22.22.2：**0/4**。
- 修复后 Node 22.22.2：`test/review-4.9.9.test.mjs` **4/4**；Node 24.22.3 **4/4**。
- 4.9.8 + 4.9.9 两组定向：Node 22 **8/8**，Node 24 **8/8**。
- 日志：`C:\Users\Administrator\AppData\Local\Temp\om19-fixed-node22b.log`、`om19-fixed-node24.log`、`om19-regress-final.log`、`om19-regress-both-node24.log`。

### 跨版本备份往返

- 脚本：`C:\Users\Administrator\AppData\Local\Temp\om16-cross.mjs`；数据目录：`C:\Users\Administrator\AppData\Local\Temp\om16-cross-final\`。
- Node 22 导出 → Node 24 导入：2 persona / 2 relations / 2 entityAliases / 2 entities，`skipped=0`。
- Node 24 导出 → Node 22 导入：同样全部恢复，`skipped=0`。
- 双向 `hex()` 与源库一致，关键键：
  - persona：`46697874757265006f6e65`（`Fixture\0one`）、`466978747572650074776f`（`Fixture\0two`）
  - relations：`46697874757265006f6e6572656c`、`466978747572650074776f72656c`
  - aliases：`46697874757265006f6e65616c696173`、`466978747572650074776f616c696173`
  - entities：`46697874757265006f6e65656e74697479`、`466978747572650074776f656e74697479`
- 空 note text 为 `""`，NULL source 仍为 `null`，note id 保持整数。

### 全量测试与门禁

- 提交后 Node 22.22.2：`npm test` **662/662**，duration **137536.3139ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.10-final.log`。
- 提交后 Node 24.22.3：`npm test` **662/662**，duration **129236.9193ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.10-final.log`。
- TAP：**662 passed / 0 skipped / 0 failed**。
- `npm run check`：`662 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.10`，`documentation is consistent`；`update log covers 254 recorded commit hashes`。
- 产品门：`cross-project first=5 hits=8`、`problemKey first=5 expected=5`、`event date=2023-05-08 source=fixture/blue-launch`、`hydrated id=8 source=fixture/blue-signing`、`context hits=2/2 chars=1290`、`sourceNote=7 gestures=ok`、`product-gate OK`。
- 检索门（最终 `npm run check`）：session recall@10=**0.7444**，nDCG=**0.5701**；turn recall@10=**0.5168**；`retrieval-gate OK`。
- 计数来源：4.9.9 的 658 + `test/review-4.9.9.test.mjs` 4 项 = **662**。

## 四、版本与文档

- 已执行 `npm version 4.9.10 --no-git-tag-version`；提交内 `package.json` / `package-lock.json` 仅含版本号变化。
- `README.md`：badge、`npm test` 注释、测试结论均改为 **662/662**。
- `docs/DESIGN.md`：文档/插件版本 4.9.10；NFR-10 改为 662/662；新增 **FR-65～FR-68**。
- `docs/CHANGELOG.md`：新增 4.9.10 条目，记录 OM-16～OM-19、定向/全量/跨版本证据。
- `docs/UPDATES.md`：已记录 `754a966`，共 254 个提交。

## 五、设计契约

- **FR-65 快照文本键不得合并**：快照 SELECT 对每个文本列只投影一次并按 BLOB 读取；`persona.key`、`relations.name`、`entity_aliases.alias` 等含 NUL 的同前缀旧键在源库、备份 JSON 和目标库中保留原字节与条数；整数主键不受影响。
- **FR-66 JSON 身份值严格校验**：身份文件区分 JSON 解析成功与传统纯文本；JSON `null`、数组、字符串、数字、布尔值不生成身份；`key` 只接受字符串，`id` 只接受字符串或有限数字；合法旧纯文本 id 继续支持。
- **FR-67 损坏身份不阻断 Git 根回退**：损坏身份文件位于 Git 检出内时，由 `.git` 根生成稳定键并显示 `.git 根`；普通目录回 global；有效父级优先于 Git 根。
- **FR-68 scope 与 cwd 同时出现时的代码校验**：项目键一致时以 cwd 检出校验；只传 scope 时用索引根；不一致时保留显式 scope、提示键不一致并跳过代码包。

以上已写入 `docs/DESIGN.md`。

## 六、取舍与边界

- **为什么单次 SELECT + BLOB**：避免 Node 22 截断后的 TEXT 键参与二次匹配。BLOB 直接给字节，UTF-8 解码后 `JSON.stringify` 安全转义 NUL；比 `hex()` 少一次解码，也不膨胀 JSON。
- **为什么保留旧纯文本身份**：3.9.4 以前的纯文本项目 id 仍在用户目录中；只拒绝非法 JSON 与结构化 id，避免把合法旧项目打散。
- **为什么 Git 根只修“损坏身份”分支**：普通无身份目录仍按历史行为回 global；只有在 Git 检出内且有损坏身份文件时才生成稳定键，缩小行为变化面。
- **为什么 scope+cwd 不一致时跳过代码包**：代码包会携带文件与行号；用错检出比不生成更危险。保留显式 scope 的记忆查询能力，但不做代码校验。
- **版本发布方式**：4.9.10 沿用 4.9.8/4.9.9 的 `main` 开发版发布习惯，不打 tag / Release；以 `npm run setup:dev` 安装。
- **未提交用户既有改动**：`AGENTS.md`、package 的 `ffmpeg-static` / `playwright-core` 依赖、`docs/AUDIT-CHECKLIST.md`、`宣传视频/`，以及工作树中既有 docs 删除均保持原状。发版提交中的 package 文件只含版本号，用户依赖仍在工作区。

## 七、提交与交付物

- `754a966` — `fix: resolve 4.9.9 review OM-16..OM-19 (4.9.10)`（9 文件，452 插入 / 67 删除）
- `3aacbd7` — `docs: update per-commit update log for 4.9.10 fix`
- 复核单：`docs/REVIEW-4.9.9-2026-12-02.md`
- 定向测试：`test/review-4.9.9.test.mjs`
- 设计规格：`docs/DESIGN.md` FR-65～FR-68
- 变更记录：`docs/CHANGELOG.md` 4.9.10
- 发版汇总：`docs/全息记忆-4.9.10-发版汇总-2026-12-02.md`
