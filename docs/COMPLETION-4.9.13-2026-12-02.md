# 全息记忆 4.9.13 完成与发版汇总（2026-12-02）

**结论：4.9.12 复核单的 OM-22、OM-23、OM-24 已全部关闭。** 测试临时目录从“按前缀和时间猜归属”改为“每进程独占根 + 标记 + 存活判定”；自动清理只回收已结束的自有沙箱，历史目录保留预览并要求显式确认；旧 `boot()` 清理不再关闭新宿主的 SQLite 句柄。代码修复提交 **`8e9e57a`**；Node 22.22.2 与 Node 24.22.3 全量各 **669/669** 通过，`npm test` **669/669**，三次全量前后 `omni*` 均为 **0**；`npm run check` 通过。4.9.13 不改产品运行时、数据库 schema 或接口。

## 一、根因

| 编号 | 根因 |
|---|---|
| OM-22 P1 | 旧 `test/temp-guard.mjs` 用“启动前后目录差集 + 名称/时间”判断归属，无法知道目录属于哪个进程。两个测试进程共用系统临时目录时，先退出者会删除后退出者仍在使用的目录。 |
| OM-23 P1 | 旧 `scripts/clean-test-temp.mjs` 按 `omni-` 前缀 + 目录 mtime 选目标；`pretest` 直接对 1 小时前的目录执行删除。同前缀的普通项目副本会被误删；仍在写入的旧目录也会被选中，因为修改已有文件通常不刷新父目录 mtime，目录年龄也不能证明进程已退出。 |
| OM-24 P2 | `test/helpers.mjs` 保存的是 A 的 disposer，但 disposer 执行时读取模块级 `store`；B 后来把 `store` 重绑定到 B 的数据库，A 的 disposer 调用无参 `closeStore()` 关闭了 B。 |

## 二、修复

| 文件 | 修复 |
|---|---|
| `test/temp-guard.mjs` | 每个测试进程在 `os.tmpdir()` 下创建独占 `omni-run-*` 根，写入 `.omni-test-run.json`（kind/pid/runId/startedAt），把 `TMP` / `TEMP` / `TMPDIR` 重定向到该根；退出时只删除自己的根，不再扫描共享临时根、不再做启动前后差集。删除失败时保留标记，供后续清理重试。 |
| `scripts/clean-test-temp.mjs` | 默认只回收“有 `.omni-test-run.json` 标记且 pid 已退出、目录超过阈值”的自有沙箱；运行中的 owner 和过新的 marked 目录保留；无标记 `omni-*` 只进入预览，必须显式 `--include-legacy` 才可删除；符号链接不跟随。输出 `matched` / `owned` / `legacyCount` / `protectedCount` / `deleted` / `failed` 等字段。 |
| `package.json` | `pretest` 不再自动清扫历史目录，只删旧 TAP；新增 `test:clean:legacy` 与 `test:clean:legacy:apply` 作为显式历史清理入口；`test:clean:apply` 保持“仅自有”语义。 |
| `lib/store.mjs` | `closeStore(expectedHome)` 在当前 store 的 `home` 不等于 `expectedHome` 时直接返回；`openStore()` 生成的 store 记录 `home: DSH_HOME`。无参 `closeStore()` 仍关闭当前 store，生产路径不变。 |
| `index.js` | `apply()` 捕获 `appliedHome`；store cleanup effect 只在 `store.home === appliedHome` 时释放语义租约并关闭，A 的清理不会关闭 B。 |
| `test/helpers.mjs` | 进程退出时先 `cleanupBootHomes()` 关闭 boot 资源，再调用 temp-guard 暴露的 `cleanupRunRoot()` 重试删除运行根，避免 Windows 上仍打开的 SQLite 句柄挡住删根。 |
| `test/review-4.9.12.test.mjs` | 新增 3 项回归：双进程各自创建样本、A 退出后 B 仍可读写、B 退出再回收；旧已结束自有沙箱/同前缀项目/运行中 owner/链接目录的选择与显式 legacy 删除；同进程双 boot 清理 A 后 B 原句柄仍可查询、调用方 home 保留。 |
| `test/test-temp-cleanup.test.mjs` | 旧清理测试改为给待删目录写运行标记，断言默认只删自有目录，保留未标记同前缀目录。 |

## 三、验证

### 定向

- `test/review-4.9.12.test.mjs`：Node 22.22.2 **3/3**；Node 24.22.3 **3/3**。
- `test/test-temp-cleanup.test.mjs`：**2/2**。
- 复核场景实测：A/B 各自运行根不同，A 退出后 A 根删除、B 的 `alive.txt` 仍可读；B 退出后 B 根删除。
- 清理选择实测：旧的已结束自有沙箱被删；`omni-local-project`（无标记）保留；`omni-test-running`（标记为当前 pid、mtime 两小时前）保留；junction 链接未被跟随或删除；`--include-legacy` 后才删除旧无标记目录。

### 全量

| 运行时 | 结果 | 耗时 | 全量前后 `omni*` | 日志 |
|---|---|---|---|---|
| Node 22.22.2 | **669/669** | 490,079.6489ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\node22-4.9.13-full.log` |
| Node 24.22.3 | **669/669** | 560,900.5639ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\node24-4.9.13-full.log` |
| Node 22.22.2 `npm test`（含 pretest + temp-guard） | **669/669** | 491,858.1027ms | 0 → 0 | `C:\Users\Administrator\AppData\Local\Temp\npm-test-4.9.13-final.log` |

669 = 4.9.12 的 666 + 新增 `test/review-4.9.12.test.mjs` 3 项。TAP 真值：`669 tests / 669 pass / 0 fail / 0 skipped / 0 cancelled`。

### 门禁

`npm run check`，exit 0，日志 `C:\Users\Administrator\AppData\Local\Temp\check-4.9.13-local-final.log`：

- `669 tests (TAP), 28 core tools / 30 MCP tools, 26 routes, 15 OpenAPI paths, 32 ADRs, version 4.9.13`；`documentation is consistent`。
- 产品门与检索门按仓库既有阈值通过；launcher 字节校验仍为 `d7ba3e76…4bb6dce4`（4.9.13 不改 launcher）。

### 云主机

- `/home/user/omni-memory-vm` 已同步 `8e9e57a`；Node v22.23.4，npm 10.9.9。
- `npm test`：**669 项 / 664 通过 / 5 平台跳过 / 0 失败**，107,583.9060ms；前后 `/tmp` 的 `omni*` 均为 **0**。日志 `/tmp/npm-test-4.9.13-vm.log`。
- `npm run check`：exit 0（`/tmp/check-4.9.13-vm.log`）；检索门按云主机无公开 benchmark 的既有设计 SKIP。

## 四、设计契约

已更新 `docs/DESIGN.md` **NFR-13**：

- 每次测试进程使用独占 `omni-run-*` 根并写 `.omni-test-run.json`；退出只回收自己的根。
- 自动清理只删除“有标记、pid 已退出、超过阈值”的自有沙箱；运行中的 owner 不删。
- 无标记历史目录只预览，必须 `--include-legacy` 显式确认；符号链接不跟随。
- `boot({ home })` 传入的调用方 home 只关闭资源，不删除；`boot()` 自建 home 由 `cleanup()` 删除。
- `closeStore(expectedHome)` 与 `index.js` 的 `appliedHome` 共同保证旧宿主清理不关闭新宿主；重复清理安全。
- 清理失败不得让测试失败；退出清理是 best-effort，失败保留标记供下一次显式清理。

## 五、取舍与风险

- **为什么保留年龄阈值**：仅靠 pid 存活判断会受 pid 复用影响；加 2 小时默认阈值，避免刚崩溃、仍可能被人工恢复的目录被立即删除。代价是崩溃目录不会立刻回收，但不会误删运行中的沙箱。
- **为什么不自动删所有 `omni-*`**：4.9.12 的教训是前缀和 mtime 不能证明归属；历史目录可能是用户项目副本。默认只预览，显式 `--include-legacy` 才删除，牺牲一点自动化换取数据安全。
- **为什么还需要 helpers 的退出钩子**：guard 的 exit 监听先注册，Windows 上可能因 SQLite 句柄未关而删根失败；helpers 的监听后执行，先关 store 再调用 guard 重试。两层都只操作自己的资源。
- **不改产品**：没有 schema 迁移、没有运行时 API/工具变化；4.9.13 只改测试基建、清理脚本、store 清理边界与文档。
- **覆盖边界**：直接 `node --test` 不加载 guard 时，`boot()` 仍会回收主要 home；不经 `boot()` 的直接建目录测试仍由 guard 或手动脚本兜底。

## 六、发布落地

- **本机 7788**：`npm run setup:dev` 安装并启动成功，doctor **0 错误 / 0 警告**；`/health` 返回 `{"ok":true,"version":"4.9.13","project":"proj:全息记忆#30534c","sessionId":"host-c59dd223","tools":30}`；数据库 `C:\Users\Administrator\.dsh\memory\omni.db` 49.1MiB、schema 23、2383 notes / 61 facts；launcher 仍为 `omni-serve-7788-d7ba3e76.exe`，SHA-256 `d7ba3e76…4bb6dce4`。
- **云主机**：`/home/user/omni-memory-vm` 已同步 `e76a502`（含本报告与更新记录）；`npm test` 与 `npm run check` 结果见上；同步后 `/tmp` 的 `omni*` 为 0。
- **GitHub `main`**：`8e9e57a`（代码修复）→ `02cf696`（完成报告）→ `e76a502`（更新记录），均已推送。
- **发布方式**：沿用 4.9.8～4.9.12 的 `main` 开发版发布习惯，不打 tag / Release。

## 七、交付物与版本

- 代码修复提交：**`8e9e57a`** — `fix: scope test temp cleanup ownership (4.9.13)`。
- 版本：`package.json` / `package-lock.json` / `docs/DESIGN.md` 均为 **4.9.13**；`README.md` 测试计数 **669/669**；`docs/CHANGELOG.md` 新增 4.9.13 条目。
- 复核单：`docs/REVIEW-4.9.12-2026-12-02.md`（已入库）。
- 新增：`test/review-4.9.12.test.mjs`、`test/fixtures/temp-guard-worker.mjs`。
- 修改：`test/temp-guard.mjs`、`test/helpers.mjs`、`test/test-temp-cleanup.test.mjs`、`scripts/clean-test-temp.mjs`、`lib/store.mjs`、`index.js`、`package.json`、`package-lock.json`、`README.md`、`docs/DESIGN.md`、`docs/CHANGELOG.md`。
- 本报告：`docs/COMPLETION-4.9.13-2026-12-02.md`（完成报告 + 证据 + 设计契约 + 取舍合并在此一份）。
- 复现命令：

```bash
node scripts/clean-test-temp.mjs                 # 预览：只列出自有/历史候选，不删除
node scripts/clean-test-temp.mjs --apply         # 只删除已结束的自有沙箱
npm run test:clean:legacy                        # 预览历史无标记目录
npm run test:clean:legacy:apply                  # 显式确认后删除历史目录（带年龄阈值）
npm test                                         # pretest + temp-guard + 669 项
npm run check                                    # 文档/产品/检索门
```
