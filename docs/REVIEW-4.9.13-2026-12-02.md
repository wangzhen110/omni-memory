# 全息记忆 4.9.13 独立复核与修复交接

本轮根据 [4.9.12 审计交接单](REVIEW-4.9.12-2026-12-02.md) 的修复回填复核 OM-22 至 OM-24。修复提交为 `8e9e57a`，复核检出为 `39e504f`，与查验时的远端 `main` 一致。两次提交之间的变更仅涉及文档。 [4.9.13 完成报告](COMPLETION-4.9.13-2026-12-02.md)

| 编号 | 级别 | 复核结果 |
| --- | --- | --- |
| OM-22 | P1 | 通过。进程 A 退出后回收自己的运行根，B 仍可读取其运行根，B 退出后再单独回收。 |
| OM-23 | P1 | 通过。`pretest` 已移除目录清扫。手动入口默认保留无标记目录、在运行的目录和链接，回收已结束的旧自有测试目录。 |
| OM-24 | P2 | 不同目录的原始场景通过。同一调用方目录复用时仍会关闭新实例的连接，见 OM-25。 |

## OM-25（P2）　同目录重启后，旧宿主清理关闭新宿主的 SQLite 连接

在隔离临时根中，先后用同一个调用方目录执行两次 `boot({ home: callerHome })`。保存 B 通过 `b.mod.openStore().db` 持有的真实连接，再调用 `A.cleanup()`。Node 22.22.2 和 Node 24.22.3 的结果一致。 [测试辅助层](../test/helpers.mjs#L56)

| 场景 | 清理前 B 原连接 | 清理后 B 原连接 | 清理后独立连接 |
| --- | --- | --- | --- |
| A、B 使用不同目录 | `SELECT 1` 成功 | `SELECT 1` 成功 | `SELECT 1` 成功 |
| A、B 复用调用方目录 | `SELECT 1` 成功 | `database is not open` | `SELECT 1` 成功 |

两个实例复用目录时，A 的清理回调仍能通过路径相等的判断。它释放了当前 store 的资源并关闭 B 的数据库。后续调用可以重开连接，已经持有的句柄会失效。迁移测试已有顺序复用调用方目录的做法。现有 OM-24 回归用 `new DatabaseSync(...)` 另开连接，该连接在两种情况下都能继续查询，因此无法证明 B 自己的连接仍可用。 [资源清理回调](../index.js#L622) · [关闭连接](../lib/store.mjs#L126) · [现有断言](../test/review-4.9.12.test.mjs#L151) · [目录复用](../test/migration.test.mjs#L373)

**修复与验收。** 以宿主实例或 store 绑定代次识别资源的归属。每次重新绑定时使先前的清理回调失效，或者在切换时完成旧实例的清理。更新 OM-24 回归，保存并直接断言 B 的原连接。覆盖不同目录和同目录两组用例，要求 A 清理后 B 的原连接仍能查询，重复清理安全，B 自身清理可关闭连接，调用方目录仍保留。

## 验证记录

- 在独立临时根加载 `test/temp-guard.mjs`，分别运行 `test/review-4.9.12.test.mjs` 和 `test/test-temp-cleanup.test.mjs`。Node 22.22.2 和 24.22.3 各通过 5 项，临时根为空。
- 在两个运行时分别补测同目录和不同目录的 B 原连接。失败仅发生在同目录场景，调用方目录保留。
- 文档一致性和提交日志检查通过。本机 `/health` 返回 4.9.13 和 30 个工具。全量测试和云主机记录见完成报告，本次独立验证覆盖上述定向范围。
- 原交接单中的 `97fa1d4` 是部署证据检查点，`39e504f` 是本次查验的远端引用，期间新增了修复回填和更新记录。 [原交接单修复回填](REVIEW-4.9.12-2026-12-02.md)

## OM-25 修复回填（4.9.14）

**结论：OM-25 已关闭。** 修复提交 `f01187c`，版本 4.9.14；本回填随完成报告提交。

### 方案

- `lib/store.mjs` 增加 `storeEpoch`：每次 `configureStore()` 视为一次新的绑定代次并递增；`openStore()` 把当前代次写入 `store.epoch`；导出 `currentStoreEpoch()`。
- `index.js` 的 `apply()` 捕获 `appliedStoreEpoch`；store cleanup effect 同时检查 `store.home === appliedHome` 与 `store.epoch === appliedStoreEpoch`。路径相同但代次不同的 A cleanup 直接返回，不释放 B 的语义租约、不关闭 B 的连接。
- 保留 `configureStore()` 启动时关闭旧 store 的既有语义（同一时刻一个活跃绑定）；4.9.14 只修正旧 cleanup 的越权关闭。
- `test/review-4.9.12.test.mjs` 的 OM-24 改为保存 `b.mod.openStore().db` 并直接断言 B 自身连接；新增 OM-25 同目录 A/B 用例。

### 复现与复测

```powershell
# Node 22.22.2，修复前：4 项中 3 通过 / 1 失败
& 'C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-6\node.exe' --import ./test/temp-guard.mjs --test --test-concurrency=1 'test\review-4.9.12.test.mjs'
# OM-25 失败：database is not open（第 183 行 SELECT 1）

# 修复后，Node 22.22.2 与 Node 24.22.3 各 4/4
& 'C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-6\node.exe' --import ./test/temp-guard.mjs --test --test-concurrency=1 'test\review-4.9.12.test.mjs'
& 'C:\Users\Administrator\AppData\Local\Temp\node24\node-v24.22.3-win-x64\node.exe' --import ./test/temp-guard.mjs --test --test-concurrency=1 'test\review-4.9.12.test.mjs'
```

覆盖结果：

| 验收项 | 结果 |
|---|---|
| 不同目录：A 清理后 B 原连接仍可查询 | 通过（OM-24） |
| 同目录：A 清理后 B 原连接仍可查询 | 通过（OM-25） |
| A 重复清理安全 | 通过（OM-25） |
| B 自身清理可关闭连接 | 通过（OM-25，`database is not open`/closed） |
| 调用方目录仍保留 | 通过（OM-24/OM-25） |

### 全量与门禁

- Node 22.22.2 全量 **670/670**，510,391.4247ms，前后 `omni*` 0 → 0。
- Node 24.22.3 全量 **670/670**，589,479.3317ms，前后 `omni*` 0 → 0。
- `npm test` **670/670**，508,267.5612ms，前后 `omni*` 0 → 0；`npm run check` exit 0。
- 云主机：`/home/user/omni-memory-vm` 同步 4.9.14；`npm test` 670 项 / 665 通过 / 5 平台跳过 / 0 失败，117,331.2065ms，前后 `/tmp` 的 `omni*` 0 → 0；`npm run check` exit 0。
- 本机 `/health` 返回 4.9.14、30 tools；doctor 0 错误 / 0 警告。

证据与取舍合并见 [4.9.14 完成报告](COMPLETION-4.9.14-2026-12-03.md)。
