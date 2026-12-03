# 全息记忆 4.9.17 完成与发版汇总（2026-12-03）

## 一、复核事实与裁决

复核单列出的 4 个代码问题与 1 个文档口径问题全部复核成立，均裁定“修”，无缓做、无不做。

| 项 | 级别 | 复核结论 | 裁决 | 结果 |
|---|---|---|---|---|
| OM-31 目录读取失败后误删索引 | P1 | 目录 `EACCES` 被当成“扫描为空”，后续增量把已索引文件全部删除；数据丢失级 | 修 | 扫描不完整时 `indexProject` 返回 `ok:false`，在清空 scope 前退出，原索引一行不删；目录卡跳过自动同步并显示失败路径 |
| OM-32 卡片预算截断后 code ref 失真 | P2 | 卡片只显示部分源码，ref 仍报告完整 `startLine/endLine/bytes` 且 `truncated=false`；小预算还会留下未闭合围栏 | 修 | ref 只报告实际可见范围，新增 `selectedStartLine/selectedEndLine/selectedBytes`；`truncated` 合并源码与展示截断；预算放不下围栏时输出短提示 |
| OM-33 新增 import 目标不刷新反向依赖 | P2 | 增量按 SHA 跳过未修改的 consumer，新增 `helper.js` 后 consumer 的边仍指向 `pkg:./helper.js`，`projectImpact` 看不到 importer | 修 | 文件集合新增/删除时重解析未改但含 import 的文件，只重建这些文件的 imports 边；报告新增 `reimported` |
| OM-34 目录卡重复读文件 | P2 | 未变目录卡同一文件最多读 3 次，目标目录外已索引文件也被读 2 次 | 修 | 自动同步只检查目标子树；inventory 对已索引路径只做 metadata；一次调用内 `stampCached` 复用；目标外已索引文件不读 |
| 文档口径 | P3 | `COMPLETION-4.9.16` 的“schema 仍为 20”与库 schema 23 易混淆 | 修 | 改为“**代码索引** schema 仍为 20”，明确区分代码索引 schema 与数据库 schema |

## 二、实现

### 2.1 OM-31 扫描失败保护

- `walkFiles(root, options)` 改为返回 `{files, missing, errors, complete}`。
- 目录/文件遇到 `EACCES`、`EPERM` 等非 `ENOENT` 错误进入 `errors`，`complete=false`；嵌套目录 `ENOENT` 视为真实删除，不阻塞扫描；根目录 `ENOENT` 仍视为失败。
- 文件 `stat`/`read` 的 `ENOENT` 进入 `missing`，不计 scan error。
- `indexProject` 在 `clearProjectScope` 之前检查 `scan.complete`；不完整时返回：
  - `ok:false`
  - `error:'project scan incomplete; index left unchanged'`
  - `scanComplete:false`
  - `scanErrors`
  - 现有 `code_files/code_symbols/code_apis/code_modules/code_edges` 计数
- full 模式同样不会先清空再失败。
- `project_context` 自动同步前先做 inventory；不完整时设置 `syncError`，不调用 `indexProject`，卡顶输出“自动同步已跳过……原索引已保留，未删除无法核实的文件”，并列出最多 3 个 `path (code)`。
- CLI `project index` 遇到 `ok:false` 打印失败详情并以 1 退出；HTTP `/omni-memory/project/sync` 返回 409 和失败对象；MCP `project_index` render 输出 `index skipped`。

### 2.2 OM-32 可见范围与围栏

- `readCodeSlice` 新增 `explicitEnd`、`requestedEndLine`、`cappedEnd`、`selectedEndLine`、`selectedBytes`、`rawLines`。
- 显式 `endLine` 超过 `maxLines`，或 `maxLines` 截断长文件时，`lineLimitTruncated=true`，不再静默钳制。
- `appendCode` 预留 closing fence 的空间；预算连 header+fence+closing 都放不下时，不输出未闭合围栏，改为“预算不足，未展示源码”的短提示。
- 逐行加入前检查 closing 预留；可见行末写入 `slice.visibleStartLine/visibleEndLine/visibleBytes`；`displayTruncated` 标记卡片预算导致的省略。
- `codeSliceRef`：
  - `startLine/endLine/bytes/visibleLines` 为实际可见范围；
  - `selectedStartLine/selectedEndLine/selectedBytes` 为请求范围；
  - `truncated` 为源码截断与展示截断的并集；
  - 无可见行时 `endLine=startLine-1`、`bytes=0`、`visibleLines=0`。
- `maxBytes` 仍按 UTF-8 源字节计算，显示行号前缀不计入预算。

### 2.3 OM-33 依赖重算

- 新增 `writeImportEdges(db, scope, file, parsed, filePaths)` 统一写 import 边。
- 新增 `fileSetChanged`：文件集合有新增或删除时，对未修改但含 import 的文件执行 `parseFile`，收集 `dependencyFiles`。
- 事务内只删除并重建这些文件的 `imports` 边，不动符号、文件戳；`report.reimported` 记录数量。
- 新增 `helper.js` 后，consumer 的边从 `pkg:./helper.js` 变为 `code:src/helper.js`，`projectImpact('src/helper.js').importers` 含 `src/consumer.js`；删除 helper 后恢复 package 边。

### 2.4 OM-34 读放大

- `projectContext` 先 `resolveRefs`，再判断自动同步；只对 `dir:`/`module:` 目标同步。
- 用目标 `root_path` 计算 `prefixes` 和 `inTarget`；自动同步预检只检查目标子树内的行。
- `walkFiles` inventory 的 `knownPaths` 传全部已索引路径：已索引文件只 `stat`，未知新文件才读一次正文做文本判定。
- 新增 `cache` 贯穿同步预检和卡片新鲜度检查；`stampCached` 保证同一路径一次调用内只做一次 `fileStamp`。
- 模块/文件/API/符号卡的新鲜度统一走 `stampCached` 或带 `io` 的 `staleForPath`；`readCodeSlice` 均传入 `io`。
- 未变 `dir:src` 读卡时，`src/app.js`、`src/auth.js` 各读 1 次；目标外已索引的 `test/app.test.js` 读 0 次。

## 三、验证

### 3.1 专项

```text
node --test test/project-index.test.mjs
39 tests / 39 pass / 0 fail / 0 skipped   (~1.2s)
```

新增 4 项：

1. `a directory read failure preserves the existing index and reports the failed path`
2. `code refs describe only the lines visible inside the card budget and mark line-limit truncation`
3. `an added import target refreshes reverse dependencies and a removal restores the package edge`
4. `an unchanged directory card reads each target source once and ignores indexed files outside the target`

OM-19 与项目索引联合复跑：

```text
node --test test/review-4.9.9.test.mjs test/project-index.test.mjs
43 tests / 43 pass / 0 fail
```

### 3.2 20 题基准

```text
npm run bench:code
index 577 files · 1,755 symbols · 34 APIs · 1,057 edges · 313ms
top1 100.0% · top5 100.0% · MRR 1.000 · p95 27ms
```

20/20 通过，`ok` 类断言全部满足。

### 3.3 双 Node 全量

**Node 22.22.2**

```text
# tests 684
# pass 684
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 511703.1455
exit=0
```

日志：`C:\Users\Administrator\AppData\Local\Temp\node22-4.9.17.log`

**Node 24.22.3**

```text
# tests 684
# pass 684
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 598771.466
exit=0
```

TAP 证据行：

```text
684 tests / 684 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 598771.466
# 1000-file cold 167ms · warm 129ms · budget 2000ms
# 10k rows: seed=476ms p95=42.4ms max=45.3ms hitTotal=200 total=1454ms
# 100k rows: seed=7487ms p95=80.1ms max=85.8ms hitTotal=200 total=9156ms
```

日志：`C:\Users\Administrator\AppData\Local\Temp\node24-4.9.17.log`

### 3.4 门禁、运行态与云主机

- 本机 `npm run check`：**exit 0**，`684 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.17`；`update log covers 285 recorded commit hashes`；`product-gate OK`；`retrieval-gate OK`（session recall@10=0.7438、nDCG=0.5702；turn recall@10=0.5198）。日志：`C:\Users\Administrator\AppData\Local\Temp\check-4.9.17-final-local.log`。
- 本机 7788：`npm run setup:dev` 安装并启动 4.9.17，安装提交 `02a909d7e0bede21bc210038340cd0ceeba9b283`；`/health` 返回 `{"ok":true,"version":"4.9.17","project":"proj:全息记忆#30534c","sessionId":"host-c59dd223","tools":30}`；doctor **0 错误 / 0 警告**；库 `C:\Users\Administrator\.dsh\memory\omni.db` **50.1 MiB、schema 23、2407 notes / 61 facts**。
- 本机 HTTP 实测：`dir:lib` + `includeCode=1&maxLines=2&budget=8000` 的首个 code ref 为 `endLine=2`、`visibleLines=2`、`selectedEndLine=2`、`truncated=true`；显式 `ref=lib/store.mjs&startLine=1&endLine=4&maxLines=1&budget=8000` 返回 `endLine=1`、`selectedEndLine=4`、`bytes=41`、`visibleLines=1`、`truncated=true`，可见范围不再越界。
- 云主机 `/home/user/omni-memory-vm`：同步到 `02a909d`，Node v22.23.4；`npm test` 为 `684 tests / 679 pass / 0 fail / 5 skipped`，`121476.825556ms`，exit 0（日志 `/tmp/npm-test-4.9.17-vm.log`）；`npm run check` exit 0，`684 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.17`，`retrieval-gate SKIP`（未拉公开基准），日志 `/tmp/check-4.9.17-vm.log`；`npm run bench:code` 20/20，563 files / 1,632 symbols / 34 APIs / 969 edges / 1,473ms，p95 57ms。

## 四、设计契约

- **源码是权威，索引是缓存**：任何扫描失败都不能删除原索引；无法核实的文件保留并显式报告。
- **扫描完整性三态**：`complete=true` 才允许写库；`ENOENT` 是真实删除，权限/IO 错误不是。
- **卡片只声明实际可见内容**：`startLine/endLine/bytes` 不再跨过预算；请求范围放 `selected*` 字段。
- **文件集合变化会重算依赖**：新增/删除 import 目标后，反向依赖和 `projectImpact` 必须立即一致。
- **一次调用一次读**：目标内文件最多一次正文读取，目标外已索引文件不读。
- **schema 口径**：代码索引 schema 仍为 20；数据库 schema 为 23。两者不是同一个计数。
- **失败可见**：`project_index` 的 `ok/scanComplete/scanErrors`、`project_context` 的 `syncError` 进入工具输出与 REFERENCE，不静默降级。

## 五、取舍与残余风险

- **选择“扫描失败即停”而非“尽力保留部分结果”**：失败时不做任何写入，避免“部分删除 + 部分新增”的混合状态；代价是一次目录权限错误会让本轮同步完全跳过，需要修复权限后重试。
- **选择目标子树同步而非全项目同步**：目录卡只对目标目录负责，减少读放大；代价是目标外的文件删除不会在这一次读卡中被清理，留给下一次全量/显式同步。
- **选择可见范围字段而非改写请求字段**：保留 `selected*` 让调用方仍能知道请求范围；代价是 code ref 字段更多，已在 REFERENCE 中列明。
- **选择重解析未改但含 import 的文件**：只重建 imports 边，不重写符号/文件戳；代价是文件集合变化时多一次解析，但不会把未变文件误标为 changed。
- **残余风险**：`EACCES` 的模拟依赖测试注入 `io.readdirSync`，真实 Windows ACL 场景仍建议在部署机做一次只读目录验证；本轮 VM 门禁会覆盖真实 Linux 权限路径的常规扫描。

## 六、发布落地

- 代码提交：`7abec28`（`fix: harden project index scan and card slices (4.9.17)`）。
- 文档与报告提交：`02a909d`（`docs: update per-commit update log for 4.9.17`）。
- 版本：`package.json` / `package-lock.json` / `docs/DESIGN.md` / `docs/REFERENCE.md` 均为 **4.9.17**。
- GitHub：`main` 已推送到 `02a909d`，本机 `origin/main` 与 `HEAD` 一致。
- 本机 7788 已安装并运行 4.9.17；云主机已同步 `02a909d` 并跑完测试与门禁。最终 `HEAD` 以 `git log` / `origin/main` 为准。

## 七、复现命令

```powershell
# 专项（39 项）
node --test test/project-index.test.mjs

# OM-19 与项目索引联合（43 项）
node --test test/review-4.9.9.test.mjs test/project-index.test.mjs

# 全量（Node 22）
npm test

# 20 题基准
npm run bench:code

# 门禁
npm run check
```
