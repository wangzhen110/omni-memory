# 4.9.8 完成报告：4.9.7 独立复核 OM-07～OM-11（2026-12-02）

## 1. 结论

4.9.7 独立复核单的 OM-07～OM-11 五项全部关闭。基线是 `cd328a4`（4.9.7，schema 23，649/649），修复与文档提交为 **`0d7b275` / `f2d0423`**；随后仅追加报告与更新记录 docs 提交，代码树不变。Node 22.22.2 与 Node 24.22.3 全量均 **654/654** 通过，`npm run check` 全绿，产品门与两项负控通过。

本机 7788 已安装并运行 **4.9.8**，`/health` 返回 `version=4.9.8`、30 工具；云主机 `/home/user/omni-memory-vm` 已同步 `f2d0423`，`npm test` 654 项（649 通过、5 平台跳过）、`npm run check` 通过。4.9.8 不打 tag/Release，按 `main` 用 `npm run setup:dev` 安装。

> 4.9.7 的 `e72ba02` 是当时的测试与部署文档提交，`cd328a4` 是 4.9.7 汇总更新记录；两者都不是本轮 4.9.8 的代码 HEAD。本轮代码 HEAD 为 `f2d0423`，报告提交后仅追加 docs 提交。

## 2. 五项复核结果

| 编号 | 级别 | 复核问题 | 修复 | 回归证据 |
|---|---|---|---|---|
| OM-07 | P1 | 显式 `scope:'global'` 的 `memory_context` 仍通过 `project_context` 的宿主回退带出启动项目代码索引 | `hosts/shared/context-tool.mjs` 只在解析到具体项目 scope 时调用 `project_context`；`global` / `all` 直接 `project=null`，不返回代码包、符号或源码路径 | `test/review-4.9.7.test.mjs` OM-07：显式 global 不出现 `项目代码索引` / `projectOnlyNumber` / `code:src/auth.js`；具体项目 scope 仍返回代码包 |
| OM-08 | P2 | `memory_context.cwd` 无项目身份时仍由存储层生成 `proj:<basename>#hash` 伪项目 | 同一文件引入 `existsSync` / `statSync` 与 `nearestProjectRoot` / `projectRootSource`；cwd 必须是存在的目录，向上最多 12 层找 `.omni-project` / `.omni/project.json`，允许 `.git` 根回退；找不到时回 global，来源显示 `cwd 未识别项目，回退 global` | 同文件 OM-08：普通空目录、不存在路径均回 global；有身份目录得到正确键与 `.omni-project` 来源；`.git` 仓库子目录得到 `proj:` 键与 `.git 根` 来源 |
| OM-09 | P2 | 约 1760 字符的 scope 名称把正文挤出 1800 预算，硬截断后 `hits` 仍报告截断前的可见数 | 新增 `SCOPE_LABEL_LIMIT=180` 与 `scopeLabel()`，保留项目名前缀与尾部 `#hash`，中间省略；JSON `scope` 仍是完整键；`visibleHitCount()` 按最终文本实际存在的 `- [kind#id]` 行计数，硬截断后重算并同步改写“展示 N 条” | 同文件 OM-09：1760 个 `A` 的 scope 下 `text.length<=1800`、`hits=1`、`hitsFound=1`、正文 `LONGSCOPEMARKER` 可见，标签含 `…` 与尾部 `#abcdef` |
| OM-10 | P2 | Node 24 下 `events` 的 `hydrate:true` 与 `enumerate` 仍返回旧正文的 NUL 后缀；ranked/hybrid 已按前缀处理 | `beforeNul` 覆盖 `lib/event-index.mjs` 的 hydrate / `searchEvents` / 回填，`lib/search.mjs` 的 enumerate note/chunk/fact，`lib/tool-definitions.mjs` 的 `memory_get` / `memory_timeline`，`lib/read-routes.mjs` 的 node/dashboard/persona signals，`lib/profile.mjs` 的 persona 证据与 memory packet，`lib/store.mjs` 的候选列表与 solution packet；导出/导入与磁盘原始字节保持完整 | 同文件 OM-10：写入后直接把 `notes.text` 改为 `prefix\0suffix`；ranked、hybrid、events hydrate、enumerate、memory_get 均只能看到前缀，不出现 `不应出现的后缀`；SQLite 原始 hex 与写入的完整字节一致 |
| OM-11 | P2 | 产品门对 hybrid 的断言只找含目标文本的任意命中，ranked 补位也能满足，未断言事件回填的身份与来源 | `scripts/check-product-retrieval.mjs` 新增签约样本与 `assertHydratedEvent()`：必须 `kind='event'`、`hydrated=true`、`ownerKind='note'`、`ownerId=signingNote.id`、`source='fixture/blue-signing'`、正文含 `BLUE-7788`；hybrid 断言同时要求 `hydratedEventHits>=1`；新增 `--expect-ranked-only` 负控 | `test/product-gate-negative.test.mjs` 第二项：只保留 ranked 补位时产品门必须非零退出并报 `hybrid must return a hydrated event hit`；负控 2/2 通过 |

## 3. 基线复现

基线 worktree：`git worktree add --detach C:\Users\Administrator\AppData\Local\Temp\omni-baseline-4.9.7 cd328a4`，把新增定向测试复制进去运行。

- Node 22 基线：
  - OM-07 失败：显式 global 仍返回 `{stale:1, chars:239, scope:'global', source:'显式 scope'}` 的项目包。
  - OM-08 失败：普通空目录返回 `proj:om08-bare#5c95ae`。
  - OM-09 失败：`len=1797 hits=1 found=1`，正文没有 `LONGSCOPEMARKER`。
  - OM-10 通过：Node 22 的 SQLite 驱动本身在 NUL 处截断，说明该缺陷只在 Node 24 暴露。
- Node 24 基线：
  - OM-07/08/09 同样失败。
  - OM-10 失败：`eventHit.text` 包含 `不应出现的后缀`。

修复后当前仓库：

- Node 22：`test/review-4.9.7.test.mjs` 4/4；产品门负控 2/2。
- Node 24：同一文件 4/4；连同产品门负控 6/6。

## 4. 全量测试与门禁

- Node 22.22.2：`npm run verify` **654/654 通过**，duration **130358.08ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.8-verify.log`。
- Node 24.22.3：按 `package.json` 的 `"test/*.test.mjs"` 范围运行 **654/654 通过**，duration **130246.68ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.8-full-3.log`，TAP `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.8.tap`。
- 计数来源：4.9.7 基线 649 + `review-4.9.7` 4 项 + 产品门新增 1 项负控 = **654**。
- `npm run check` 输出：`654 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.8`、`documentation is consistent`。

产品门实际输出：

```text
product-gate cross-project first=5 hits=8
product-gate problemKey first=5 expected=5
product-gate event date=2023-05-08 source=fixture/blue-launch
product-gate hydrated id=8 source=fixture/blue-signing
product-gate context hits=2/2 chars=1290 elapsed=33ms
product-gate sourceNote=7 gestures=ok
product-gate OK
```

**Node 24 测试坑**：在 Node 24 上直接跑裸 `node --test` 会把 `test/fixtures/mcp-stdio-harness.mjs` 当测试文件拉起来并挂住（子进程等待 stdin）。正式测试范围是 `package.json` 的 `"test/*.test.mjs"`；以该范围运行才得到 654/654。后续不要用裸 `node --test` 判断 Node 24 全量结果。

## 5. 运行态

安装命令：

```text
npm run setup:dev
```

安装结果：

```text
全息记忆安装 · 已安装
启动器: C:\Users\Administrator\.dsh\omni-serve-7788-d7ba3e76.exe
计划任务: OmniMemory7788
提交: f2d0423f1b9e49815bf08086cbc158dde345707f · sha256 d7ba3e76...
数据库: C:\Users\Administrator\.dsh\memory\omni.db
✓ node         22.22.2 (>= 22.13.0)
✓ repo         @local/omni-memory 4.9.8 · launcher sha256 d7ba3e76
✓ database     48.8 MiB · integrity ok · schema 23 · 2363 notes / 61 facts
✓ http         http://127.0.0.1:7788 up · v4.9.8 · 30 tools
✓ launcher     task OmniMemory7788 → omni-serve-7788-d7ba3e76.exe
结果: 通过（0 错误，0 警告）
```

`/health`：

```json
{"ok":true,"version":"4.9.8","project":"proj:全息记忆#30534c","sessionId":"host-c59dd223","tools":30}
```

## 6. 云主机

- 路径：`/home/user/omni-memory-vm`
- 同步：`git fetch origin main && git reset --hard origin/main`
- 代码 HEAD：`f2d0423f1b9e49815bf08086cbc158dde345707f`；报告/更新记录 docs 提交随后，具体远端 HEAD 以 `git ls-remote` 为准，代码树不变。
- 首次同步 `f2d0423` 后完成代码测试；同步报告提交后的 main 再次 `npm run check` 通过。
- `npm ci`：added 2 packages。
- `npm test`：**654 tests / 649 pass / 0 fail / 5 skipped**，duration **109337.73ms**；5 项为 Linux 平台跳过。
- `npm run check`：通过；`documentation is consistent`、`update log covers 248 recorded commit hashes`、`product-gate OK`；`launcher compile check skipped: csc is only available on Windows`，`retrieval-gate SKIP`（未下载公开数据集，属预期）。
- 操作坑：云主机首次 `npm run check` 读到了 4.9.7 遗留的 `.test-results.tap`，报 `TAP ran 649, but 650 test declarations exist`；先跑 `npm test` 生成 4.9.8 的 654 项 TAP 后即通过。后续同步云主机后先跑测试，再跑 check。

## 7. 版本、文档与提交

- `npm version 4.9.8 --no-git-tag-version` 已执行；`package.json` / `package-lock.json` 顶部版本为 4.9.8。
- 文档同步：README badge 与测试数字 654/654；`docs/DESIGN.md` 版本 4.9.8、NFR-10 654/654、新增 FR-56～FR-60；`docs/CHANGELOG.md` 新增 4.9.8 条目；`docs/REFERENCE.md` 更新 global/cwd/长 scope/公开读路径 NUL 语义。
- 提交：
  - `0d7b275` — `fix: resolve 4.9.7 review OM-07..OM-11 (4.9.8)`（17 文件，429 插入 / 60 删除）。
  - `f2d0423` — `docs: add per-commit update log for 4.9.8`。
  - `d88b093` — `docs: add 4.9.8 completion report and release summary`。
  - `0717f0a` — `docs: update per-commit update log for 4.9.8 summary`。
  - 后续报告修订提交仅动 `docs/`，代码仍为 `f2d0423`。
- 远端：代码 HEAD `f2d0423`；报告类 docs 提交随后，具体 HEAD 以 `git ls-remote` 为准。
- 4.9.8 未打 tag / Release，沿用 4.9.7 的 `main` 开发版安装方式。

## 8. 取舍与风险

- **显式 global 不继承代码包**：这是作用域契约，不是性能优化；如果调用方需要代码索引，必须传具体项目 scope。
- **无身份 cwd 不生成伪项目**：宁可回 global 并提示，也不把普通目录误判成项目层；启动项目的 `toolContext.project` 不再兜底显式 cwd。
- **长 scope 只限制显示标签**：JSON 返回仍是完整键，避免破坏调用方对 scope 的精确匹配。
- **NUL 只清洗公开读路径**：导出/导入与磁盘原始字节保留完整后缀，避免破坏备份契约；旧备份仍可原样恢复。
- **产品门只认事件回填**：ranked 补位不再能满足事件断言；`--expect-ranked-only` 是永久负控，防止以后又退化成“有文本就算过”。
- **用户既有改动未提交**：`AGENTS.md`、`package.json` / `package-lock.json` 中的 `ffmpeg-static` / `playwright-core` 依赖、`docs/AUDIT-CHECKLIST.md`、`宣传视频/` 均保持原状。版本提交通过索引只写入版本号，未把用户依赖带入发版提交。
- **4.9.8 不打 tag**：本轮仍按 `main` 开发版发布；官方 `setup` 的签名 Release 路径不受影响。

## 9. 产物

- 复核单：`docs/REVIEW-4.9.7-2026-12-02.md`
- 定向测试：`test/review-4.9.7.test.mjs`
- 产品门：`scripts/check-product-retrieval.mjs`
- 产品门负控：`test/product-gate-negative.test.mjs`
- 设计规格：`docs/DESIGN.md`（FR-56～FR-60）
- 变更记录：`docs/CHANGELOG.md`
- 接口参考：`docs/REFERENCE.md`
- 本报告与发版汇总：`docs/COMPLETION-4.9.8-2026-12-02.md`、`docs/全息记忆-4.9.8-发版汇总-2026-12-02.md`
