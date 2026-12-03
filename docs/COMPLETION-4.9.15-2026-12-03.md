# 全息记忆 4.9.15 完成与发版汇总（2026-12-03）

**结论：4.9.15 首版“模块记忆卡 + 行级可定位 + 按需代码切片 + 关系/影响/同步”已落地。** `project_context` 现在可以对 `module:`、`dir:`、`code:`、路径、符号或 route 输出固定模块卡；`includeCode` 从源码按行读回带行号、`sha`、`actualSha`、`stale` 的原文；`project_search` 支持 camelCase / snake_case / kebab-case 多词归一化与 exact-first；`project_impact` 支持目录级影响面；模块锁定时发现 stale 会先做一次增量同步。索引扫描的 20k 文件假死根因已修复：只读可索引扩展名并跳过隐藏/生成目录。4.9.15 不改数据库 schema（仍为 20），源码始终是权威，SQLite 只存定位元数据。

## 一、索引扫描卡住的根因

不是 `openStore()` 维护租约损坏，也不是 SQLite 数据损坏；是 `indexProject` 的 `walkFiles` 把整个工作区都当成候选文件读入并计算 sha：

| 事实 | 数值 |
|---|---|
| 仓库总文件 | 41,147 |
| `宣传视频/` 下文件 | 36,687 |
| 其中 `宣传视频/.ttsenv/Lib/site-packages` | Python 虚拟环境，含大量 `.py` / `.h` / `.json` 可索引扩展名 |
| 旧 `MAX_FILES` | 20,000，恰好扫到 20k 后进入超大事务，CLI 长时间不返回 |

修复：

- 新增 `INDEXABLE_EXT`，只读取代码/规范/文档/manifest 扩展名，不再先读媒体文件。
- `walkFiles` 跳过隐藏目录（保留 `.github`）与 `site-packages`、`virtualenv`、`venv`、`node_modules`、`dist`、`build` 等生成目录。
- 新增 `OMNI_INDEX_DEBUG=1` 或 `{debug:true}` 阶段日志：`schema / scan / modules / existing / parsed / rows / removed / modules written / edges / transaction committed`，后续可直接定位慢阶段。

修复后本仓库全量索引 572 files / 1,635 symbols / 32 APIs / 1,002 edges / 287ms；再次增量约 300ms；`宣传视频/` 仍未提交，也不进入索引。

## 二、4.9.15 实现

### 2.1 模块记忆卡

- `project_context` 新增 `dir:` 引用；`module:` / `dir:` / `code:` / 路径 / 符号 / route 统一走模块卡。
- 固定段位：新鲜度、身份、负责、入口与公开面、代码位置、关系（imports / imported by / tests）、变更影响、历史与原因、怎么改；`includeCode` 时追加代码原文。
- 目录模块聚合目录下文件、导出符号、API、反向 import、测试与历史 note；`module:root` 保持旧字段兼容。

### 2.2 按需代码切片

- `project_context` 新增 `includeCode`、`startLine`、`endLine`、`maxLines`、`maxBytes`；CLI 增加 `--code/--start/--end/--max-lines/--max-bytes`；HTTP `/omni-memory/project/context` 同步接入。
- 返回行号、`sha`、`actualSha`、`stale`、`truncated`、`totalLines`；源码不写入数据库。
- 路径必须同时通过 `path.relative` 与 `realpath` 校验，拒绝绝对路径、`..`、空路径和 symlink 逃逸；只读取已索引文件。
- 默认 `maxLines=120`（上限 400），`maxBytes=32768`（上限 131072）；非法数字回退默认值，不产生空切片。

### 2.3 检索排序

- `queryTokens` 归一化 camelCase、snake_case、kebab-case，下划线拆词。
- `score` 分层：精确 > 前缀 > 包含，token 覆盖率加权；符号按 `qualified_name` 加权、导出加权，同文件非精确符号最多 3 条。
- `searchSymbols` 从整句 `LIKE` 改为 token OR，候选上限 `limit*40`（最多 2000）；`PROJECT_*` 不再被字母序挤出。
- `searchApis` 增加 method 匹配和“查询包含完整 route”加分；`GET /omni-memory/status` 不再被 `/omni-memory/project/status` 的 `get` 干扰。
- 模块与目录结果要求覆盖全部查询 token，避免 `project context` 把只命中 `project` 的目录顶到前面。

### 2.4 新鲜度与影响面

- 模块锁定时若 stamp 发现 stale/missing，先 `indexProject(..., {full:false})` 增量同步一次；已最新不重复扫描；只读 checkout 失败时模块卡仍渲染。
- `project_impact` 支持 `dir:`，展开目录下所有文件后聚合反向 import、模块与测试；`project:lib` 等旧引用保持行为。
- `lib/project-adapters/js.mjs` 新增 `objectRouteFromBlock`：识别本项目 `add({ kind, path, handler })`，method 从 handler 的 `!== 'GET'/'POST'` 推断、默认 GET；跳过注释行，避免把注释里的 `add({ path })` 误索引为 API。真实 API 从测试 fixture 的 6 个提升到 32–34 个。

## 三、验证

### 3.1 专项

`test/project-index.test.mjs`：**31/31 通过**，约 1.5s。覆盖目录模块卡、代码切片精确行区间与 sha/stale、非法参数回退、多词/camelCase 检索、目录影响面、对象路由与注释回归、stale 目录模块自动增量同步。

### 3.2 20 题基准

`bench/project-code-memory.mjs`（`npm run bench:code`）使用内存 SQLite，不写生产库；自动建 schema、全量索引当前仓库后跑 20 题。最近一次：

- 索引：572 files / 1,635 symbols / 32 APIs / 1,002 edges / 287ms。
- `top1 100.0%`、`top5 100.0%`、`MRR 1.000`、`p95 26–27ms`。
- 20 题覆盖精确符号、自然语言多词、真实路由、root 模块卡、目录模块卡、目录代码切片、store 行切片、projectContext 行切片、未知引用、目录穿越、影响面、新鲜度。

需要如实说明：这是 20 题人工构造基准，不是通用代码问答集；它证明当前查询与模块卡在已覆盖形态上稳定，不证明所有自然语言问题都能命中。

### 3.3 全量

| 运行时 | 结果 | 耗时 | 全量前后 `omni*` | 日志 |
|---|---|---|---|---|
| Node 22.22.2 | **676/676** | 512,075.7018ms | 97 → 97（运行前已有 97 个历史夹具；测试后已清理至 0，本次净增 0） | `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.15-final.log` |
| Node 24.22.3 | **676/676** | 584,137.6468ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.15-final.log` |

676 = 4.9.14 的 670 + 本次新增 6 项（对象路由、目录模块卡、代码切片、多词检索、目录影响面、stale 自动同步）。TAP 真值：`676 tests / 676 pass / 0 fail / 0 skipped / 0 cancelled`。

### 3.4 门禁与运行态

- `npm run check`：exit 0，`676 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.15`；`documentation is consistent`，产品门、检索门与更新记录门通过。日志 `C:\Users\Administrator\AppData\Local\Temp\check-4.9.15-local-final2.log`。
- 本机 7788：`npm run setup:dev` 已安装并启动 4.9.15；`/health` 返回 `{"ok":true,"version":"4.9.15","project":"proj:全息记忆#30534c","sessionId":"host-c59dd223","tools":30}`；doctor 0 错误 0 警告；库 `C:\Users\Administrator\.dsh\memory\omni.db` 49.7 MiB、schema 23。HTTP `/omni-memory/project/context` 带 `root` 与 `includeCode=1&maxLines=2` 返回 `ok=true`、`chars=1742`、`stale=0`，并自动增量同步 149ms。安装提交 `d225d895bb89a8c5454bc4bd98f1e7a9d9c0c3eb`，启动器 `C:\Users\Administrator\.dsh\omni-serve-7788-d7ba3e76.exe`。
- 云主机 `vm`（Linux，Node v22.23.4 / npm 10.9.9）已拉取到 `d225d89`：`npm test` exit 0，676 tests / **671 pass / 0 fail / 5 skipped**（2 项仅 Windows 启动器安装、2 项未拉取 `locomo10.json`、1 项大小写不敏感路径仅 Windows/macOS），114,408.0414ms，`/tmp` 的 `omni*` 前后均为 0；`npm run check` exit 0，`676 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.15`，`documentation is consistent`，更新记录覆盖 275 commits；`npm run bench:code` top1 100%、top5 100%、MRR 1.000、p95 51ms，索引 561 files / 1,625 symbols / 34 APIs / 967 edges / 1,199ms（少于本机是因为云主机无本机未跟踪文件）。日志 `/tmp/npm-test-4.9.15-vm.log`、`/tmp/check-4.9.15-vm.log`、`/tmp/bench-4.9.15-vm.log`。

## 四、设计契约

已更新 `docs/DESIGN.md`：

- **FR-71 模块记忆卡与按需代码切片**：固定段位、`includeCode` 行区间、路径根校验、源码不入库。
- **FR-72 项目检索归一化与模块锁定增量**：camel/snake/kebab 归一化、exact-first、`dir:` 参与检索/上下文/影响面、stale 自动同步、扫描跳过生成目录。
- **NFR-10**：676/676（100%，TAP 真值门）。
- **6.14**：补充模块卡、代码切片、关系/历史、自动同步、扫描边界与基准。

边界：

- schema 仍为 20；没有新增表、迁移或源码副本。
- `includeCode` 默认关闭；只有显式请求才返回源码；`maxLines` / `maxBytes` 有硬上限。
- 关系边仍只覆盖静态 import 与 tests；不是运行时调用图。
- 真实路由 method 是启发式推断，不是完整 AST/控制流分析。
- 历史与原因仍按 note 文本匹配路径；note 没有结构化 `source_ref`，匹配不到时明确显示“索引未绑定历史”。

## 五、取舍与风险

- **为什么不在 SQLite 存源码**：源码是权威；存副本会引入双写、漂移和密钥泄漏风险。切片每次从磁盘读，只有索引路径与 sha 入库。
- **为什么先做模块卡而不是每行永久 AI 注释**：每行注释成本高、易过期、不可验证；行级可定位 + 符号语义 + 关键行标签 + 按需切片更稳，后续可再加标签。
- **为什么模块检索要求覆盖全部 token**：此前 OR 召回让只命中一个词的目录排在精确符号前；收紧后 `project context` 正确落到 `projectContext`。
- **为什么自动同步只做增量**：全量重建在 572 文件约 287ms，但在万级项目会放大延迟；模块卡只在发现 stale 时补一次增量，已最新不重复扫描。
- **残余风险**：
  - 跳过 `site-packages`/`venv` 等生成目录意味着依赖源码不会被索引；这是有意的，依赖应查 lockfile 或官方源码。
  - `bin/` 不跳过（保留 CLI 源码）；`dist/`、`build/` 等构建产物跳过。
  - 20 题基准的 p95 只统计 20 题，不是大规模负载基准。
  - `projectContext` 的 root 模块卡会检查该 scope 下所有文件的新鲜度，572 文件约 126ms；万级项目需关注这一读放大，4.9.16 可收窄到目标模块文件。

## 六、发布落地

- 版本：`package.json` / `package-lock.json` / `docs/DESIGN.md` 均为 **4.9.15**；`README.md` 测试计数 **676/676**；`docs/CHANGELOG.md` 新增 4.9.15 条目。
- 代码/测试/基准：`lib/project-index.mjs`、`lib/project-adapters/js.mjs`、`lib/tool-definitions.mjs`、`lib/read-routes.mjs`、`hosts/cli.mjs`、`test/project-index.test.mjs`、`bench/project-code-memory.mjs`。
- 文档：`README.md`、`docs/DESIGN.md`、`docs/REFERENCE.md`、`docs/CHANGELOG.md`、本报告、`docs/UPDATES.md`。
- 代码提交：**`f878a48`** — `feat: add module memory cards and code slices (4.9.15)`。
- 文档与更新记录提交：**`17bcf2a`** — `docs: record 4.9.15 module memory cards release`；**`d225d89`** — `docs: update per-commit update log for 4.9.15`。
- 本机 7788：已安装并启动 4.9.15，安装提交 `d225d89`，`/health` 与 doctor 通过，HTTP 代码切片实测通过。
- 云主机：已同步到发布代码基线 `d225d89`，并随后同步本报告回填提交；`npm test` 671 pass / 0 fail / 5 skipped，`npm run check` 与 `npm run bench:code` 通过；工程完整版本已就位。
- 发布基线：`main` / `origin/main` 为 `d225d89`；本报告回填提交在此之后单独推送。

## 七、复现命令

```powershell
# 专项
node --import ./test/temp-guard.mjs --test --test-concurrency=1 test/project-index.test.mjs

# 20 题基准
npm run bench:code

# 全量（Node 22 / Node 24 各一次）
npm test
npm run check
```
