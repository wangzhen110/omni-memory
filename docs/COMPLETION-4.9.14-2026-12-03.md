# 全息记忆 4.9.14 完成与发版汇总（2026-12-03）

**结论：4.9.13 复核单的 OM-25（P2）已关闭。** 同一个调用方目录先后 `boot({ home: callerHome })` 得到 A、B 后，A 的 cleanup 不再关闭 B 自己持有的 SQLite 连接；不同目录与同目录两组场景都验证了“A 清理后 B 原连接可查询、重复清理安全、B 自身清理可关闭连接、调用方目录保留”。代码修复提交 **`f01187c`**；Node 22.22.2 与 Node 24.22.3 全量各 **670/670** 通过，`npm test` **670/670**，三次全量前后 `omni*` 均为 **0**；`npm run check` 通过。4.9.14 不改数据库 schema、工具或 HTTP 接口。

## 一、根因

| 编号 | 根因 |
|---|---|
| OM-25 P2 | 4.9.13 的 cleanup 只比较 `store.home === appliedHome`。A、B 复用同一调用方目录时路径相等，A 的 cleanup 通过判断并调用 `closeStore(appliedHome)`；此时 `store` 已由后启动的 B 重新绑定，于是 B 自己的 SQLite 连接被关闭。 |
| 回归盲区 | 旧 OM-24 用例用 `new DatabaseSync(...)` 另开连接验证“仍可查询”。独立连接不受 `closeStore()` 影响，因此无法证明 B 通过 `openStore()` 持有的原连接仍可用。 |

复现事实：Node 22.22.2 与 Node 24.22.3 均复现；A 清理前 B 原连接 `SELECT 1` 成功，清理后报 `database is not open`；另开的独立连接仍可查询。根因与复核单一致。

## 二、修复

| 文件 | 修复 |
|---|---|
| `lib/store.mjs` | 新增模块级 `storeEpoch`。每次 `configureStore()` 视为一次新的绑定代次并递增；`openStore()` 把当前代次写入 `store.epoch`；新增导出 `currentStoreEpoch()`。 |
| `index.js` | `apply()` 在注册 cleanup 时捕获 `appliedStoreEpoch`；store cleanup effect 同时检查 `store.home === appliedHome` 与 `store.epoch === appliedStoreEpoch`，代次不匹配即不释放租约、不关闭连接。 |
| `test/review-4.9.12.test.mjs` | OM-24 改为保存 `b.mod.openStore().db`，直接断言 B 自身连接；新增 OM-25 同目录复用用例：A/B 同 `callerHome`，B 写入并取真实连接，A 清理后 B 原连接仍可查询，A 重复清理安全，B 清理后该连接关闭，调用方目录始终保留。删除不再需要的 `DatabaseSync` import。 |

设计要点：

- **代次归属**：路径只说明“数据放在哪”，不能说明“当前连接属于哪个宿主”。`storeEpoch` 绑定的是“哪一次 configureStore 绑定”，因此同目录 A/B 也能区分。
- **保持启动语义**：B 的 `configureStore()` 仍会关闭 A 的旧 store，维持“同一时刻一个活跃绑定”的既有行为；4.9.14 只让 A 之后的 cleanup 失效，不改变启动时切换。
- **懒打开**：`openStore()` 在真正打开时才记录当前代次，因此 `apply()` 之后才由 `b.call` 或 `b.mod.openStore()` 触发打开也能拿到正确代次。
- **重复清理**：A 第二次 cleanup 看到 store 已属于 B 或已为空，直接返回；不抛错、不误删调用方 home。

## 三、验证

### 定向

| 运行时 | 修复前 | 修复后 |
|---|---|---|
| Node 22.22.2 | 4 项中 3 通过 / 1 失败，OM-25 报 `database is not open` | **4/4** |
| Node 24.22.3 | 复核单已复现同目录失败 | **4/4** |

定向命令（在仓库根目录）：

```powershell
& 'C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-6\node.exe' --import ./test/temp-guard.mjs --test --test-concurrency=1 'test\review-4.9.12.test.mjs'
& 'C:\Users\Administrator\AppData\Local\Temp\node24\node-v24.22.3-win-x64\node.exe' --import ./test/temp-guard.mjs --test --test-concurrency=1 'test\review-4.9.12.test.mjs'
```

### 全量

| 运行时 | 结果 | 耗时 | 全量前后 `omni*` | 日志 |
|---|---|---|---|---|
| Node 22.22.2 | **670/670** | 510,391.4247ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.14-full.log` |
| Node 24.22.3 | **670/670** | 589,479.3317ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.14-full.log` |
| Node 22.22.2 `npm test`（含 pretest + temp-guard） | **670/670** | 508,267.5612ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\npm-test-4.9.14-final.log` |

670 = 4.9.13 的 669 + `test/review-4.9.12.test.mjs` 新增 OM-25 1 项。TAP 真值：`670 tests / 670 pass / 0 fail / 0 skipped / 0 cancelled`。

### 门禁

本机 `npm run check`，exit 0，日志 `C:\Users\Administrator\AppData\Local\Temp\check-4.9.14-local-final2.log`：

- `670 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.14`；`documentation is consistent`。
- 产品门与检索门按仓库既有阈值通过；launcher 字节校验仍为 `d7ba3e76…4bb6dce4`（4.9.14 不改 launcher）。

### 云主机

- `/home/user/omni-memory-vm` 已同步 `847fb30`；Node v22.23.4，npm 10.9.9。
- `npm test`：**670 项 / 665 通过 / 5 平台跳过 / 0 失败**，117,331.2065ms；前后 `/tmp` 的 `omni*` 均为 **0**。日志 `/tmp/npm-test-4.9.14-vm.log`。
- `npm run check`：exit 0（`/tmp/check-4.9.14-vm-final2.log`）；`update log covers 270 recorded commit hashes`；检索门按云主机无公开 benchmark 的既有设计 SKIP。

## 四、设计契约

已更新 `docs/DESIGN.md`：

- **NFR-10**：670/670（100%，TAP 真值门）。
- **NFR-14（新增）宿主资源归属**：同一 home 被新宿主重新绑定后，旧宿主 cleanup 不得关闭新宿主自己的连接；重复清理安全，调用方 home 不删除。实现为 `configureStore()` 递增 `storeEpoch`、`openStore()` 记录 epoch、cleanup 同时校验 `home` 与 `epoch`。

边界：

- `closeStore(expectedHome)` 的路径保护仍保留，负责“不同 home”的快速拦截；代次负责“同 home 不同绑定”的精确归属。
- 代次只保护 cleanup 的关闭动作；`configureStore()` 启动时的旧 store 关闭仍是显式切换行为，不属于 cleanup。
- 没有新增 API、工具、schema 或迁移；`store.epoch` 是进程内字段，不落库。

## 五、取舍与风险

- **为什么用代次而不是比较 `store.db` 对象**：B 可能尚未懒打开，A cleanup 时 `store` 为空或属于 B；对象比较在“尚未打开”和“重新打开”之间不稳定。代次在绑定层分配，覆盖懒打开路径。
- **为什么不在 `closeStore` 内递增/校验代次**：`closeStore` 是通用关闭入口，生产路径和测试路径都调用；把归属判断放在 cleanup effect 更聚焦，也避免改变现有调用方语义。
- **为什么不改 `configureStore` 的关闭旧 store 行为**：这是“同一时刻一个活跃宿主”的既有契约，迁移测试依赖顺序复用目录时旧连接被关闭。4.9.14 只修旧 cleanup 的越权关闭。
- **残余边界**：若生产代码在 `apply()` 之后再次显式调用 `configureStore()` 而不重新 `apply()`，旧 cleanup 会因代次不匹配而跳过，当前绑定需要由新 apply 的 cleanup 负责。仓库内生产路径只在模块加载时调用一次；测试 `boot()` 每次导入独立模块实例，均符合该前提。

## 六、发布落地

- **本机 7788**：`npm run setup:dev` 安装并启动成功，doctor **0 错误 / 0 警告**；`/health` 返回 `{"ok":true,"version":"4.9.14","project":"proj:全息记忆#30534c","sessionId":"host-c59dd223","tools":30}`；数据库 `C:\Users\Administrator\.dsh\memory\omni.db` 49.1MiB、schema 23、2385 notes / 61 facts；launcher 仍为 `omni-serve-7788-d7ba3e76.exe`，SHA-256 `d7ba3e76…4bb6dce4`。
- **云主机**：`/home/user/omni-memory-vm` 已同步 `847fb30`（含报告、复核回填与最终更新记录）；`npm test` 与 `npm run check` 结果见上；同步后 `/tmp` 的 `omni*` 为 0。
- **GitHub `main`**：`f01187c`（代码修复）→ `6f753d5`（更新记录）→ `0c36a8f`（完成报告 + OM-25 回填）→ `847fb30`（最终更新记录），均已推送。
- **发布方式**：沿用 4.9.8～4.9.13 的 `main` 开发版发布习惯，不打 tag / Release。

## 七、交付物与版本

- 代码修复提交：**`f01187c`** — `fix: isolate store cleanup by binding epoch (4.9.14)`。
- 更新记录提交：**`6f753d5`**（首次）与 **`847fb30`**（最终）— `docs: update per-commit update log for 4.9.14`。
- 文档提交：**`0c36a8f`** — `docs: add 4.9.14 completion report and OM-25 backfill`。
- 版本：`package.json` / `package-lock.json` / `docs/DESIGN.md` 均为 **4.9.14**；`README.md` 测试计数 **670/670**；`docs/CHANGELOG.md` 新增 4.9.14 条目。
- 复核单：`docs/REVIEW-4.9.13-2026-12-02.md`（已追加 OM-25 修复回填）。
- 修改：`lib/store.mjs`、`index.js`、`test/review-4.9.12.test.mjs`、`package.json`、`package-lock.json`、`README.md`、`docs/DESIGN.md`、`docs/CHANGELOG.md`、`docs/UPDATES.md`。
- 本报告：`docs/COMPLETION-4.9.14-2026-12-03.md`（完成报告 + 证据 + 设计契约 + 取舍合并在此一份）。
- 复现命令：

```powershell
# 定向（Node 22 / Node 24 各 4/4）
node --import ./test/temp-guard.mjs --test --test-concurrency=1 test/review-4.9.12.test.mjs

# 全量
npm test
npm run check
```
