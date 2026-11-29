# 全息记忆 3.12.1 复审报告

- 复审时间：2026-11-24
- 复审对象：`4b0a46a`（3.12.1，`origin/main` 同点，0 ahead / 0 behind）
- 复审基线：上一轮评审的 `3c5c504`（3.11.1）
- 范围：`3c5c504..HEAD`，86 文件 / +7612 −80 行
- 纪律：不采信自述，全部结论以实跑输出、源码与文档对照为准；未改任何运行时源码；未触碰生产库 `~/.dsh/memory/omni.db`

---

## 1. 门禁核实（真实跑出来的）

| 项目 | 实测结果 | 结论 |
|---|---|---|
| `npm test` | `1..426`，`pass 426`，`fail 0`，`skipped 0` | ✅ 与文档一致 |
| `npm run check` | `426 tests, 23 core tools / 25 MCP tools, 21 routes, 31 ADRs, version 3.12.1` | ✅ 一致 |
| `check-launcher` | `{"ok":true,"checked":true,"sha256":"fd7dfa64…","bytes":15360}` | ✅ 入库 exe 与 .cs 源码重建字节一致 |
| `npm run bench:golden` | `recall 1`、`mrr 0.979`、`misses []`、`pass true` | ✅ 未退化 |

路由数从 20 增至 21（新增 `/omni-memory/overview`），文档计数已同步。

`npm test` 的 stderr 出现一条非测试失败信息：

```
PROGRAM BLOCKED BY SECURITY POLICY ... schtasks.exe
```

测试本身 426/426 通过，但这说明 `test/install-launcher.test.mjs` 即使传 `noTask: true`，仍会调用 `schtasks /Query`（见 §3.3）。

---

## 2. 本版新增面概览

| 版本 | 主要变更 | 风险面 |
|---|---|---|
| 3.11.2–3.11.5 | 版本可见、云端版本提醒（只报告）、daily-sync 门禁 | 网络探测、报告分支 |
| 3.11.6–3.11.8 | 签名更新链、静默 7788 启动器、迁移备份、P1 加固 | **供应链**：Ed25519、exe 入库、计划任务 |
| 3.11.9 | 产品中枢 `/hub`、手机端 `/m`、一键安装、`doctor` | 新页面、安装器、诊断 |
| 3.12.0 | 基准套件、`/metrics`、Dockerfile、许可证改为个人非商业 | 指标暴露面、容器 |
| 3.12.1 | 自适应检索窗口、租约等待放宽 | **检索召回**、并发打开 |

---

## 3. 本轮发现

### 3.1【P2】自适应检索窗口把 `MAX(id)` 当行数，churn 库会静默丢召回

**代码**（`index.js:3243-3288`）：

```js
const LARGE_STORE_ROWS = … ?? 250_000;          // 名字是「行数」
const SEARCH_WINDOW_DEFAULT = 20_000;
const SEARCH_WINDOW_LARGE   = 5_000;

function maxRowId(db, table) { return SELECT MAX(id) … }        // 实际测的是 id 上界
function effectiveSearchWindow(db, table, max) {
  return max > LARGE_STORE_ROWS ? SEARCH_WINDOW_LARGE : SEARCH_WINDOW_DEFAULT;
}
// recentWindowRows: WHERE id > max - window
```

**实测**（构造 250,100 行，其中 249,990 行是墓碑，仅 10 条活行 id `240001..240010`；查询单词素「龘」，该长度不走 FTS trigram、也不走 bigram，只能由窗口扫描命中）：

| 组 | `OMNI_LARGE_STORE_ROWS` | 判定 | 窗口 | 命中 |
|---|---|---:|---:|---:|
| A | 默认 250,000 | 大库（max 250,100 > 250,000） | 5,000 | **0 / 10（全丢）** |
| B | 1,000,000 | 小库 | 20,000 | **10 / 10** |

同库、同查询、同数据，唯一变量是阈值判定。3.11.1 的窗口固定 20,000，行为等同 B 组；因此这是 3.12.1 引入的行为变化，不是既有设计。

**影响边界（诚实标注）**：3 字符及以上查询实测两组都命中 10/10（FTS trigram 兜住）；2 字符走 bigram。因此本缺陷落在「FTS/bigram 都覆盖不到」的查询上，典型是单字符检索和新词/生僻串。命中时会**静默返回空**，不报错。

**放大条件**：`deleted_at` 是软删，id 永不复用。写→忘→再写会让 `MAX(id)` 持续跑在活行数前面。一个几万条活记忆的库，id 突破 25 万并不难（AI 宿主高频写入时更快）。

**连带**：`effectiveVectorSample` 用同一函数同一指标，把向量采样从 5,000 降到 1,000。该项未单独实测（需要匹配模型签名的向量样本），但代码路径与判定函数完全相同，同根因。

**附带配置陷阱**：`LARGE_STORE_ROWS` 对 `raw < 10_000` 静默回退到 250,000，用户设 5,000 不生效也不报错。

**建议修法**（不代改）：
- 判定改用活行数（`COUNT(*) WHERE deleted_at IS NULL` 的缓存值/近似值），或直接用 `schema_version`、`page_count` 之类 O(1) 指标；
- 窗口切换做成渐进（如超过阈值后保留 20,000 的固定下限，或按比例衰减），避免 15,000 个 id 的召回区间一刀切消失；
- `OMNI_LARGE_STORE_ROWS` 过小时给出警告而非静默改写。

### 3.2【P2】`npm run setup` 的「签名」与 DESIGN FR-45 的表述不符

**文档**（`docs/DESIGN.md:85` FR-45）：

> `npm run setup` **校验签名启动器**并安装/创建计划任务…

**实现**（`scripts/install-launcher.mjs:114-121`）：

```js
const pkg = JSON.parse(gitShow(repo, commit, 'package.json'));
const declared = pkg.omni?.launcher?.sha256;      // hash 由同一个 commit 自己声明
const bytes = gitShow(repo, commit, 'omni-serve-7788.exe');
if (sha256(bytes) !== declared) throw …;
```

全仓检索：`verifyUpdateManifest` 只被 `scripts/daily-sync.mjs` 调用；`install.mjs` / `install-launcher.mjs` 均无 Ed25519 验签。

也就是说，`setup` 校验的是「commit 内 exe 与 commit 内 package.json 自述哈希一致」，这防的是传输损坏与误改，**不防恶意提交**。真正的信任根（`lib/update-signature.mjs` 的固定公钥）只在 `daily-sync --apply` 路径生效。

**真实后果**：从被篡改的镜像/fork clone 后执行 `npm run setup`，会安装任意 exe，并创建登录自启的计划任务——这是持久化路径，而 `daily-sync` 本可以拦住它。用户读到「签名启动器」会以为两条路径等价。

**建议**：要么让 `setup` 复用 `verifyUpdateManifest`（需要 Release 清单，离线场景可退化为「仅本地 self-check 并显式提示未验签」），要么把 FR-45 的「校验签名」改为「校验内容哈希（不含发布签名），签名更新仅走 `daily-sync --apply`」。二者必须一致。

### 3.3【P3】用「schtasks 查询失败」推断任务不存在

`install-launcher.mjs:136`：`const taskMissing = taskCommand(taskName) === null;`，而 `taskCommand` 在 `schtasks /Query` 任何非零退出时都返回 `null`（权限不足、被安全策略拦截、XML 解析失败同理）。

后果：权限受限环境下会被判为「任务不存在」，而 `install.mjs` 默认 `createTask = task !== false`（即默认 true），于是可能**新建**一个计划任务，而不是修改/跳过。本次 `npm test` 的 `schtasks.exe` 黑名单告警正是该调用触发的（测试仍通过，因为 `run()` 容错）。

另：测试即使 `noTask: true` 也会先查询任务，属不必要的系统依赖。建议 `noTask` 时跳过 `taskCommand`。

### 3.4【P3】`doctor` 的库大小判定可能误报 fail

`hosts/shared/doctor.mjs:121-124`：主库文件 `< 4096` 字节直接 `fail`。WAL 模式下刚创建、或数据尚在 `-wal` 中的库，主文件可能极小；而 `install.mjs` 的 preflight 只要出现 fail 就中止安装。建议降级为 `warn`（integrity_check 已能覆盖真正的损坏）。

---

## 4. 验证通过的部分（本轮实查，不是转述）

**供应链**
- `scripts/launchers/omni-serve-7788.exe` 可审计：`scripts/build-launcher.mjs` 用固定 PE 时间戳 + 固定 MVID 归一化，`check-launcher.mjs` 重建后与入库字节一致（sha256 `fd7dfa64…`，15360 字节）。不是不可复现的黑盒。
- `lib/update-signature.mjs` 验签严谨：固定字段集、拒绝未知字段（防语义漂移）、base64 校验、`keyId`、版本/`packageVersion`/`tag`/`commit` 四者一致、`issuedAt` 未来 24h/过期 180d 时间窗、公钥指纹可选 pin。
- `daily-sync` 顺序正确：先验签 → 校验包哈希 → `merge-base --is-ancestor` 谱系 → `merge --ff-only` → HEAD 复核 → `node --check` → 失败 `safeResetToBefore`；脏树 `blocked-dirty`；错误码与 `AGENTS.md` 一致（含 `signed-commit-not-on-main`，实测已实现）。
- `sign-release.mjs` 拒绝过宽 ACL（Windows 用 `icacls` 检查 Users/Everyone/Interactive），私钥在数据目录、不入库。

**容器与指标**
- `Dockerfile`：`USER node` 非 root、无 `EXPOSE`、注释明确禁止发布端口、`.dockerignore` 排除 `omni-update-signing-key.pem` 与 `*.db`。
- `/metrics` 已纳入 loopback 白名单检查（与 `/health`、`/rules` 同列）。

**新界面**
- `/hub`、`/m`、`/` 用 Edge 无头真实渲染：均加载出真实数据（探针笔记「HUB PROBE」、25 工具、健康度 100、v3.12.1），无未捕获异常，无错误横幅。
- 新页面用 `textContent` 构造数据节点，未使用 `innerHTML` 拼接外部数据。
- 静态别名（`/hub`、`/m`）只做文件名映射，`name.includes('..')` 检查保留，`STATIC_ALIASES[pathname]` 的键都以 `/` 开头，不构成原型链取值路径。

**兼容性**
- 426 条测试含既有面板、星图、HTTP 安全、故障注入、性能预算、1M 长压（按需），全部通过。

---

## 5. 本轮未覆盖

- `effectiveVectorSample` 的采样收缩未单独实测（需匹配签名的向量样本），结论依据同一判定函数与代码路径。
- 自适应窗口的 250,000 阈值边界**没有任何自动测试**：`perf-budget` 只到 100k，`retrieval-bounds` 用环境变量绕过自适应分支。建议补一条「churn 库」回归（构造墓碑使 `MAX(id)` 远超活行数，断言活行仍可召回）。
- 真实 macOS/Linux 文件系统大小写矩阵、7788 注销/休眠恢复、Windows 服务常驻，仍依赖外部环境（见 `docs/EXTERNAL-ENV-DEPENDENCIES-2026-11-21.md`）。

---

## 6. 结论

- 门禁真实、可复现：426/426、check 一致、bench 未退化、exe 可复现。
- 3.11.x–3.12.x 的供应链设计整体扎实（验签、谱系、内容寻址、迁移备份、非 root 容器），没有发现 P0/P1。
- 本版新引入一个**静默丢召回**的缺陷（§3.1）和一处**文档与实现不一致的安全承诺**（§3.2），建议在下次发布前修掉，其余为 P3 边界项。
- 一句话：比 3.11.1 更强，但还没到「不用管」的程度；这两个 P2 都是「不报错、但结果不对/承诺不实」的类型，最容易长期潜伏。
