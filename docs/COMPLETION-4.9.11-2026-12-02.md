# 4.9.11 完成报告：4.9.10 独立复核 OM-20～OM-21（2026-12-02）

4.9.10 独立复核单的 OM-20、OM-21 两项全部关闭。复核基线为 `29dc182`（4.9.10 最终 docs HEAD），代码修复提交 **`f3638f9`**。修复后 Node 22.22.2 与 Node 24.22.3 全量均 **664/664** 通过，`npm run check` 的文档一致性、产品门与检索门全部通过。4.9.10 基线定向测试 Node 22 为 **0/2**，修复后双 Node 均 **2/2**。

## 一、复核单与基线

- 复核文件：`docs/REVIEW-4.9.10-2026-12-02.md`（随本次修复提交入库）。
- 复核基线：`29dc182`（4.9.10 最终 docs HEAD；与代码提交 `754a966` 之间只有 docs 提交）。
- 复核检出：OM-20（P2，超长 cwd 项目键挤掉召回正文与不匹配提示）、OM-21（P2，嵌套 Git 检出用子检出校验父项目）。
- 新增 `test/review-4.9.10.test.mjs` 覆盖两项；在 4.9.10 代码上 Node 22.22.2 为 **0/2**。
- 修复后定向：Node 22 **2/2**，Node 24 **2/2**；OM-08 回归组 `review-4.9.7 + review-4.9.10` 合计 **6/6**。

## 二、逐项修复

### OM-20 P2：超长 cwd 项目键不再挤掉正文与原因

- 根因：`memory_context` 只裁剪主 scope 展示，`scopeSource` 和命中行仍内插完整 cwd 项目键；B 的键长达 1790 字符时，范围来源占满 1800 字符预算，正文与“项目键不一致，未用于代码校验”被裁掉，并出现 `hitsFound=1` 而 `hits=0`。
- 修复：`hosts/shared/context-tool.mjs` 新增 `SCOPE_SOURCE_LIMIT = 260`，`scopeSection` 同时裁剪 scope 与 `scopeSource`；`hitLine()` 的命中 scope 使用 `scopeLabel(hit.scope, 90)` 裁剪，避免命中行再次带回长键。
- 不匹配来源文案改为固定原因在头部：`显式 scope（项目键不一致，未用于代码校验；cwd 指向 <裁剪后的键>）`。`scopeLabel()` 保留头尾时，固定原因不会被裁掉。
- 保留 `CONTEXT_BUDGET=1800` 与命中预算逻辑；`hits` 仍从最终可见文本重新计算。
- 定向断言：文本 ≤1800 字符、正文和两段固定提示可见、`hits=hitsFound=1`、`project=null`；另保留短键不匹配回归。

### OM-21 P2：嵌套 Git 检出不再用子检出校验父项目

- 根因：`project-root.mjs` 的 `nearestProjectRoot()` 在祖先链上先遇到子目录 `.git` 就停止，而 `lib/store.mjs` 的身份解析继续向上取到父 `.omni-project`；结果 scope 是父项目键，代码校验根却是子检出，父目录未改文件也显示 `stale=1`。
- 修复：`lib/store.mjs` 新增 `projectLocationFromCwd()`，一次探路返回 `{ key, root, source }`：有效父 `.omni-project` / `.omni/project.json` 优先；无有效身份但有 Git 根时用 Git 根规范化路径生成键并返回 `root=gitRoot, source='git-root'`；损坏身份且无 Git 根时 `key=global, root=null, source='none'`；普通无身份目录保留路径派生键，`source='path'`，供启动层兼容。
- 新增 `resolveProjectLocation(db,cwd)` 在位置解析后应用 `scope_alias`；`projectKeyFromCwd()` 与 `resolveProjectKey()` 改为复用上述解析。
- `hosts/shared/project-root.mjs` 的 `nearestProjectRoot()` 改为两阶段：先沿祖先链找**有效身份文件**，找不到才做 Git 根回退，解决“子 `.git` 抢在父身份前”的根因。
- `hosts/shared/context-tool.mjs` 的 `resolveScope()` 不再分别调用 `nearestProjectRoot` 和 `resolveProjectKey`，而是调用 `resolveProjectLocation()` 一次取得键、根、来源；新增 `sourceLabel()` 映射身份文件、Git 根与路径来源。`source='path'` 的 per-call cwd 按 OM-08 兼容规则视为“cwd 未识别项目”，仅启动层保留路径派生行为。
- 定向断言：父 cwd、子 cwd、父 scope + 子 cwd 都返回父键、`stale=0`、来源 `.omni-project`；另建无有效父身份的独立 Git 子目录，仍回退自身 `.git 根`。

## 三、按编号复测命令与结果

### OM-20

```bash
node --test --test-concurrency=1 test/review-4.9.10.test.mjs
```

- 4.9.10 基线 Node 22.22.2：**0/2**；OM-20 失败点为文本被长键推到 1800 字符，`/项目键不一致/` 未命中。
- 修复后 Node 22.22.2：**2/2**；Node 24.22.3：**2/2**。
- 关键结果：长键请求 `text.length < 1790`，正文 `BUDGET_FIXTURE evidence should remain visible` 可见，`项目键不一致` 与 `未用于代码校验` 均可见，`hits=1`、`hitsFound=1`、`project=null`。

### OM-21

```bash
node --test --test-concurrency=1 test/review-4.9.10.test.mjs
```

- 4.9.10 基线 Node 22.22.2：**0/2**；OM-21 失败点为子 cwd 返回父键但 `stale=1`、来源 `.git 根`。
- 修复后 Node 22.22.2：**2/2**；Node 24.22.3：**2/2**。
- 关键结果：父 cwd、子 cwd、父 scope + 子 cwd 均为父项目键、`stale=0`、来源 `.omni-project`；独立损坏身份 + `.git` 目录仍返回自身 Git 根键，来源 `.git 根`。

### OM-08 回归

```bash
node --test --test-concurrency=1 test/review-4.9.7.test.mjs test/review-4.9.10.test.mjs
```

- 修复过程中第一次全量在 `review-4.9.7.test.mjs:81` 失败：`om08-bare` 子目录实际得到 `proj:om08-bare#8eaf97`，期望 `global`。
- 调整“无有效身份但有 Git 根时优先 Git 根”后，两组定向合计 **6/6**；后续双 Node 全量均未再出现 OM-08 失败。

## 四、全量测试与门禁

- Node 22.22.2：`npm test` **664/664**，duration **130555.2603ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.11-final.log`。
- Node 24.22.3：`npm test` **664/664**，duration **134112.5716ms**；日志 `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.11-final.log`。
- TAP：**664 passed / 0 skipped / 0 failed**；664 = 4.9.10 的 662 + 新增 `test/review-4.9.10.test.mjs` 2 项。
- `npm run check`：`664 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.11`，`documentation is consistent`；TAP 覆盖全部声明用例且无失败。
- 产品门：`cross-project first=5 hits=8`、`problemKey first=5 expected=5`、`event date=2023-05-08 source=fixture/blue-launch`、`hydrated id=8 source=fixture/blue-signing`、`context hits=2/2 chars=1290 elapsed=39ms`、`sourceNote=7 gestures=ok`、`product-gate OK`。
- 检索门：session recall@10=**0.7444**，nDCG=**0.5693**；turn recall@10=**0.5198**；`retrieval-gate OK`。
- `update log` 覆盖当次已记录提交；本次修复与后续 docs 提交由 `npm run update-log` 追加，该计数随提交数增长，不作为固定契约。

## 五、版本与文档

- 已执行 `npm version 4.9.11 --no-git-tag-version`；提交内 `package.json` / `package-lock.json` 仅含版本号变化，未带入用户依赖 `ffmpeg-static`、`playwright-core`。
- `README.md`：badge、`npm test` 注释、测试结论均改为 **664/664**。
- `docs/DESIGN.md`：文档/插件版本 4.9.11；NFR-10 改为 664/664；新增 **FR-69～FR-70**。
- `docs/CHANGELOG.md`：新增 4.9.11 条目，记录 OM-20/OM-21、定向/全量/门禁证据。
- `docs/UPDATES.md`：由 `npm run update-log` 自动追加本次提交。

## 六、设计契约

- **FR-69 超长 scope 不得挤掉召回正文与不匹配提示**：`memory_context` 对显式 scope、范围来源与命中 scope 的展示都应用长度预算（范围 260 字符、命中 90 字符）；固定不匹配原因放在标签头部；最终文本保持在 1800 字符预算内，`hits` 必须与可见命中一致。
- **FR-70 嵌套 Git 检出的父身份与子检出不得错配**：项目位置解析一次返回 `{key,root,source}`；有效 `.omni-project` / `.omni/project.json` 身份优先于 `.git` 根；损坏身份但存在 Git 根时回退 Git 根；`memory_context` 用同一解析结果决定 scope、代码校验根与 `stale`。

以上已写入 `docs/DESIGN.md`。

## 七、取舍与边界

- **为什么统一裁剪而不是只裁来源**：长键会同时出现在主 scope、来源和命中行；只裁一处仍可能把正文挤掉。统一 `scopeLabel()` 预算后，任何入口带入的超长键都不会突破上下文预算。
- **为什么把固定原因放头部**：`scopeLabel()` 用头尾保留策略展示长文本，原因若放在尾部会被裁掉；把“项目键不一致，未用于代码校验”固定在头部，才能保证任何长度下都可读。
- **为什么有效父身份优先于子 `.git`**：项目身份文件是用户显式写入的边界，嵌套 `.git` 只是目录偶然状态；以身份文件优先，才能让父子检出的键、根、来源和 `stale` 来自同一次判断。
- **为什么保留 Git 根回退**：没有 Omni 身份但位于 Git 检出内时，Git 根仍是稳定边界；独立检出的损坏身份文件不能退回 global，否则会丢失项目隔离。
- **为什么 `source='path'` 不成为 per-call 项目**：普通目录的路径派生键是启动层历史兼容，不应让一次 `memory_context({cwd})` 把任意目录识别成项目；该兼容保留在启动层，符合 OM-08 契约。
- **版本发布方式**：4.9.11 沿用 4.9.8～4.9.10 的 `main` 开发版发布习惯，不打 tag / Release；以 `npm run setup:dev` 安装。
- **未提交用户既有改动**：`AGENTS.md`、package 的 `ffmpeg-static` / `playwright-core` 依赖、`docs/AUDIT-CHECKLIST.md`、`宣传视频/`，以及工作树中既有 docs 删除均保持原状。发版提交中的 package 文件只含版本号，用户依赖仍在工作区。

## 八、提交与交付物

- `f3638f9` — `fix: resolve 4.9.10 review OM-20..OM-21 (4.9.11)`（10 文件，287 插入 / 43 删除）
- 复核单：`docs/REVIEW-4.9.10-2026-12-02.md`
- 定向测试：`test/review-4.9.10.test.mjs`
- 设计规格：`docs/DESIGN.md` FR-69～FR-70
- 变更记录：`docs/CHANGELOG.md` 4.9.11
- 发版汇总：`docs/全息记忆-4.9.11-发版汇总-2026-12-02.md`
