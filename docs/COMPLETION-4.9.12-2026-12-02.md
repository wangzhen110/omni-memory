# 全息记忆 4.9.12 完成与发版汇总（2026-12-02）

**结论：`%TEMP%` 的 12.7 万个 `omni*` 测试沙箱已清理完毕（约 79.5 GB，失败 0），泄漏根因已在测试基建层修复。** 代码修复提交 **`32ca589`**；Node 22.22.2 与 Node 24.22.3 全量均 **666/666** 通过，两次全量前后 `omni*` 均为 **0**；`npm run check` 的文档一致性、产品门与检索门全部通过。4.9.12 为测试基建补丁，不改产品运行时、数据库 schema 或接口。

## 一、根因

不是病毒，也不是软件安装残留；是测试进程创建了隔离临时 home，但退出时没有回收。

1. **`test/helpers.mjs` 的 `boot()` 只创建、不删除**：每个用例 `mkdtempSync(tmpdir(), 'omni-test-')`，把 `OMNI_HOME` / `DSH_HOME` 指向它，测试结束没有清理。全仓约 390 次 `boot()`、75 个测试文件，是 `omni-test-*` 的主要来源（113,485 个）。
2. **假 `ctx.effect()` 丢弃 disposer**：旧实现 `effect(fn) { fn(); return () => {}; }` 执行了 effect 回调，但没有保存返回的清理函数。`index.js` 里 `ctx.effect(() => () => { closeStore(); }, ...)` 注册的 SQLite 关闭逻辑在测试中被丢掉，数据库句柄保留到进程退出；即使想立即 `rmSync(home)`，Windows 上也可能因句柄未关闭而失败。
3. **部分测试直接建目录**：50 个测试文件不经过 `boot()`，自行 `mkdtempSync` 创建 `omni-cli-*`、`omni-proj-*`、`omni-project-*` 等；有的在 `finally` 清理，有的没有。`test/review-4.9.10.test.mjs` 的 `booted.host.dispose?.()` 还是空操作（`boot()` 返回对象没有 `host`）。
4. **影响范围**：只影响开发机 `%TEMP%` 与 C 盘空间、扫描/备份/构建速度；测试一直使用隔离临时库，生产库 `C:\Users\Administrator\.dsh\memory\omni.db` 未被写入。增长发生在跑测试/门禁时，不是后台自我复制。

## 二、修复

| 文件 | 修复 |
|---|---|
| `test/helpers.mjs` | `boot()` 记录 `ctx.effect()` 返回的 disposer；新增 `cleanupBootHomes()`，在进程 `exit` 时逆序执行 store 关闭、定时器等 disposer，再 `rmSync(home, { recursive, force, maxRetries:10, retryDelay:100 })`。`boot()` 返回 `cleanup()`，重复调用安全；调用方传入的 `home` 只关资源、不删除。`mod.apply()` 抛错时也会清理已建 home。 |
| `test/temp-guard.mjs` | 新增进程级守卫。`npm test` 以 `node --import ./test/temp-guard.mjs` 加载；启动时快照已有 `omni*` 目录，退出时只删除本进程新建的目录，覆盖不经 `boot()` 的直接建目录测试，不碰进程启动前已存在的目录。 |
| `scripts/clean-test-temp.mjs` | 新增历史残留清理脚本。默认 dry-run；`--apply` 才删除；只扫描 `os.tmpdir()` 下指定前缀的目录，支持 `--older-than-hours`、`--concurrency`；输出目录数、字节数、MB、失败数和耗时。 |
| `package.json` | `pretest` 增加对 1 小时前残留的清扫；新增 `test:clean`（dry-run）与 `test:clean:apply`；`test` 增加 `--import ./test/temp-guard.mjs`。 |
| `test/fixes.test.mjs`、`test/migration.test.mjs` | 为直接创建的 `omni-v6-*`、`omni-v17-*` home 注册 `t.after`：先 `cleanup()` 关闭 store，再删除 home。 |
| `test/test-temp-cleanup.test.mjs` | 新增 2 项回归：`boot()` 后 `cleanup()` 必须关闭 store 并删除 home、重复调用安全；清理脚本 dry-run 不删除、`--apply` 只删除超过阈值的匹配目录，保留新目录与非匹配目录。 |

## 三、清理结果

清理前实测（2026-12-02 15:19 前后）：

- `%TEMP%` 下 `omni*` 目录 **127,628** 个；其中 `omni-test-*` **113,485**、`omni-cli-*` 2,433、`omni-proj-*` 1,130、`omni-ws-*` 752、`omni-daily-*` 8、`omni-review-*` 1。
- 全部临时目录 **132,198** 个，`omni*` 占 **96.5%**。
- 用户侧测得占用 **71.65GB**；脚本按字节汇总 **79,469,347,584 bytes**（`omni-*` 78,908,778,071 + `omni*` 仓库副本 560,569,513），即 **79.47GB（十进制）/ 74.0GiB**。差异来自 GB/GiB 口径与簇占用，量级一致。
- 最新目录创建于 15:13:59；统计时无 `node --test` / `npm test` / `check-product` 进程。

清理执行：

```bash
node scripts/clean-test-temp.mjs --apply --older-than-hours 0.05 --concurrency 24
node scripts/clean-test-temp.mjs --apply --prefix omni --older-than-hours 1 --concurrency 8
```

- 第一批：**127,616** 个 `omni-*`，**78,908,778,071 bytes**，删除 **127,616**，失败 **0**，耗时 **186,233ms**。
- 第二批：**12** 个 `omni419*`～`omni422*` 仓库副本，**560,569,513 bytes**，删除 **12**，失败 **0**，耗时 **1,468ms**。
- 清理后 `%TEMP%` 下 `omni*` 为 **0**；C 盘可用空间 **108.25GB**。
- 未删除生产库、仓库目录或用户文件；脚本只处理 `os.tmpdir()` 下匹配前缀的目录。

## 四、验证

### 定向

```bash
node --import ./test/temp-guard.mjs --test --test-concurrency=1 test/test-temp-cleanup.test.mjs
node --import ./test/temp-guard.mjs --test --test-concurrency=1 test/fixes.test.mjs test/migration.test.mjs
```

- `test/test-temp-cleanup.test.mjs`：**2/2**。
- `test/fixes.test.mjs + test/migration.test.mjs`：**24/24**；修复前这两个文件会留下 `omni-v6-*`、`omni-v17-*`，修复后为 0。

### 全量

| 运行时 | 结果 | 耗时 | 全量前后 `omni*` | 日志 |
|---|---|---|---|---|
| Node 22.22.2 | **666/666** | 163,932.0342ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.12-final.log` |
| Node 24.22.3 | **666/666** | 170,765.7886ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.12-final.log` |
| Node 22.22.2 `npm test`（含 pretest 清扫与 temp-guard） | **666/666** | 159,051.5948ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\npm-test-4.9.12.log` |

666 = 4.9.11 的 664 + 新增 `test/test-temp-cleanup.test.mjs` 2 项。TAP 真值：`666 tests / 666 pass / 0 fail / 0 skipped / 0 cancelled`。

### 门禁

`npm run check`，exit 0，日志 `C:\Users\Administrator\AppData\Local\Temp\check-4.9.12-local.log`：

- `666 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.12`；`documentation is consistent`。
- 产品门：`cross-project first=5 hits=8`、`problemKey first=5 expected=5`、`event date=2023-05-08 source=fixture/blue-launch`、`hydrated id=8 source=fixture/blue-signing`、`context hits=2/2 chars=1290 elapsed=33ms`、`sourceNote=7 gestures=ok`、`product-gate OK`。
- 检索门：session recall@10=**0.7418**、nDCG=**0.5699**；turn recall@10=**0.5198**；`retrieval-gate OK`。
- launcher 字节校验：`{"ok":true,"checked":true,"sha256":"d7ba3e7696b2113c24c2f22f8f535b27ae38e7dd5e6cf5f7df237d0d4bb6dce4","bytes":15360}`（测试基建补丁不改 launcher）。

## 五、设计契约

已写入 `docs/DESIGN.md` **NFR-13**：

- `npm test` 结束后不遗留 `omni*` 临时沙箱；异常退出的目录可由 `pretest` 或 `scripts/clean-test-temp.mjs` 回收。
- 清理边界：只处理 `os.tmpdir()` 下 `omni*` 前缀目录；不触碰生产 `omni.db`、仓库目录和用户文件。
- `boot({ home })` 传入的调用方 home 只关闭资源，不删除；`boot()` 自己创建的 home 才由 `cleanup()` 删除。
- 清理失败不得让测试失败：退出清理是 best-effort，失败留给下一次 `pretest` / 手动脚本；`pretest` 只清扫 1 小时前的目录，避免误删并发运行中的测试。
- 重复 `cleanup()` 必须安全；`ctx.effect()` 的 disposer 按注册逆序执行。

## 六、取舍与风险

- **为什么不在每个测试里手写 `finally`**：75 个文件、390 次 `boot()`，逐个改易漏；把回收放进 `boot()` 和进程守卫，新增测试自动继承。
- **为什么保留 `pretest` 的 1 小时阈值**：直接删所有 `omni*` 会误伤另一个终端里正在跑的测试；1 小时前的目录不可能属于当前测试。异常退出留下的新目录由下一次运行或手动脚本处理。
- **为什么 `temp-guard` 只删本进程新建目录**：启动时快照已有目录，避免把用户已有临时目录或其他进程的目录当成垃圾。
- **Windows 句柄风险**：退出时 SQLite 若仍被系统占用，`rmSync` 重试后仍可能失败；这类目录不会被隐藏，`scripts/clean-test-temp.mjs --apply` 可在进程结束后清掉。本次最终全量为 0，说明主路径已闭合。
- **覆盖边界**：`npm test` 自动加载 `temp-guard`；开发者直接 `node --test` 时，`boot()` 仍会回收其主要 home，直接建目录的少量测试由 `pretest` / 手动脚本兜底。`bench/`、`scripts/demo.mjs` 复用 `test/helpers.mjs`，同样受 `cleanupBootHomes()` 保护。
- **不改产品**：没有 schema 迁移、没有运行时行为变化、没有接口变化；4.9.12 只改测试基建与文档。

## 七、发布落地

- **本机 7788**：`npm run setup:dev` 安装并启动成功，doctor `0 错误 / 0 警告`；`/health` 返回 `{"ok":true,"version":"4.9.12","project":"proj:全息记忆#30534c","sessionId":"host-c59dd223","tools":30}`；数据库 `C:\Users\Administrator\.dsh\memory\omni.db` 49.1MiB、schema 23、2381 notes / 61 facts；launcher 仍为 `omni-serve-7788-d7ba3e76.exe`，SHA-256 `d7ba3e76…4bb6dce4`（测试基建补丁不改 launcher）。
- **云主机**：`/home/user/omni-memory-vm` 已同步最终 `ec9c67d`；Node v22.23.4，`npm test` **666 项 / 661 通过 / 5 平台跳过 / 0 失败**，111,860.2672ms，前后 `omni*` 0→0；同步后清理历史 `omni*` **2,330** 个（844,470,235 bytes，805.35 MiB，失败 0）；`npm run check` exit 0，文档/产品门通过，检索门按设计 SKIP（云主机未拉公开 benchmark）。
- **GitHub `main`**：`32ca589`（代码修复）→ `e0a0163`（完成报告）→ `ec9c67d`（更新记录），均已推送。
- **发布方式**：沿用 `main` 开发版发布习惯，不打 tag / Release。

## 八、交付物与版本

- 代码修复提交：**`32ca589`** — `fix: reap omni test sandboxes (4.9.12)`。
- 代码与完成报告均已推送到 `main`；更新记录提交随本报告一并入库。
- 版本：`package.json` / `package-lock.json` / `docs/DESIGN.md` 均为 **4.9.12**；`README.md` 测试计数 **666/666**；`docs/CHANGELOG.md` 新增 4.9.12 条目。
- 新增：`scripts/clean-test-temp.mjs`、`test/temp-guard.mjs`、`test/test-temp-cleanup.test.mjs`。
- 修改：`test/helpers.mjs`、`test/fixes.test.mjs`、`test/migration.test.mjs`、`package.json`、`README.md`、`docs/DESIGN.md`、`docs/CHANGELOG.md`。
- 本报告：`docs/COMPLETION-4.9.12-2026-12-02.md`（完成报告 + 证据 + 设计契约 + 取舍合并在此一份）。
- 发布方式：沿用 `main` 开发版发布习惯，不打 tag / Release；以 `npm run setup:dev` 安装。
- 复现命令：

```bash
node scripts/clean-test-temp.mjs                 # dry-run，查看还能清多少
node scripts/clean-test-temp.mjs --apply         # 清理 2 小时前的 omni* 目录
npm test                                         # pretest 清扫 + temp-guard + 666 项
npm run check                                    # 文档/产品/检索门
```
