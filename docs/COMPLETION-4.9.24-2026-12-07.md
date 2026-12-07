# 全息记忆 4.9.24 完成报告

日期：2026-12-07
版本：4.9.24
基线：4.9.23（代码 `f431e44698c738fe0d7469aed73ebeae0bd39d31`，tag `v4.9.23`）
输入：`全息记忆-审查报告.html`（《全息记忆 4.9.23 复核报告：18 条审查项落地情况》，212,889 bytes，LastWriteTime 2026-12-07 13:11:37）
状态：已验证、已发布并安装 7788；Linux 可移植性缺陷转入 4.9.25 收口

## 1. 复核结论

4.9.23 的上一轮 4 条 P1 经复核报告逐行核对，确认已真实落地：ctags 输入边界、写路由严格 body、发布链 docs-only 容忍、备份目录 ACL。复核报告同时新发现 4 条问题，本版只处理仍成立且会直接影响服务可用性或发布卫生的项：

| 编号 | 级别 | 复核结论 | 4.9.24 裁决 |
|---|---|---|---|
| N1 | P1 | 7788 sidecar 的 `node` 指向豆包沙箱 `sandbox_runtime\bases\fa694f...\node.exe`，客户端升级换 hash 目录后计划任务会找不到解释器 | 修复：安装器拒绝第三方应用托管 Node，setup 提前检查 engines |
| N2 | P2 | `~/.dsh` 有 6 个不同 hash 的启动器，旧版本不回收 | 修复：保留当前 + 最新一个旧 hash，其余自动删除 |
| N3 | P3 | `hardenBackupDirectory()` 只对目录 `/inheritance:r`，无 `/T`，历史备份文件不回溯 | 修复：先 `/T` 显式授权全部对象，再补目录继承 ACE |
| N4 | 记录 | TAP 采集于 `f431e44`，HEAD `592768b` 领先 5 个 docs-only 提交 | 不修：`release-delta` 的 `RELEASE_METADATA` 已覆盖，715/715 对当前代码仍成立；本版重新采集 718/718 |

另按复核报告“不接受缓做”的口径，将版本探测默认关闭一并收口；`ffmpeg-static` / `playwright-core` 仍在 devDependencies，属体积优化，不影响运行时，继续记录为待办。

## 2. P1：服务解释器稳定性

### 2.1 现场事实

- 计划任务：`OmniMemory7788`，Run As `Administrator`，状态 Running。
- 任务 action：`C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`，17,408 bytes。
- sidecar：`C:\Users\Administrator\.dsh\omni-serve-7788.json`。
- sidecar `node` 实际值：`C:\Users\Administrator\AppData\Local\Doubao\User Data\sandbox_runtime\bases\fa694f517e5995233c80a9a8db5212c2\node\node.exe`。
- `bases\` 下只有该 hash 目录；系统 PATH 没有 node；豆包客户端更新会替换 hash 目录。

这不是“当前不能跑”，而是“下一次客户端更新后计划任务会静默启动失败”：launcher 只把错误写进 `omni-serve-7788.launcher.err.log`，`/health` 会不可达。

### 2.2 代码修复

`scripts/install-launcher.mjs`：

- 新增 `unstableNodePathReason()` / `assertStableNodePath()`。
- 拒绝 `%LOCALAPPDATA%` 下除 `%LOCALAPPDATA%\Programs\nodejs` 外的路径。
- 拒绝包含 `\sandbox_runtime\bases\` 或 `\.workbuddy\binaries\node\versions\` 的路径。
- 在写 sidecar 之前调用，失败即抛错，错误信息明确要求安装独立 Node 22.13+ 或版本管理器。

`scripts/install.mjs`：

- 新增 `assertSetupNode()`，在 doctor 预检前检查 `process.versions.node` 是否满足 `engines.node >=22.13`。
- 失败信息不再等到 launcher 落盘后才出现。

`scripts/daily-sync.mjs`：

- launcher 安装显式传 `node: process.env.OMNI_SERVICE_NODE || process.execPath`，允许自动化用 `OMNI_SERVICE_NODE` 指定服务解释器；未指定时仍走同一稳定性校验。

### 2.3 本机落点

4.9.24 安装时使用独立 Node `D:\Tools\node-v24.23.0-win-x64\node.exe`（v24.23.0）。安装后 sidecar 的 `node` 已指向该路径，不再出现 `sandbox_runtime`。

## 3. P2：启动器回收

`install-launcher.mjs` 新增 `cleanupOldLaunchers(home, currentTarget, { keep: 1 })`：

- 只匹配 `omni-serve-7788-<8 位 hex>.exe`。
- 排除当前 target，按 mtime 倒序保留最新一个旧版本，其余删除。
- 返回 `cleanup.kept` / `cleanup.removed` / `cleanup.errors`，删除失败不回滚安装，但会出现在结果里。
- `.bak-*`、`.vbs`、`.ps1` 等 legacy 文件不在自动删除范围，避免误删用户脚本；卸载器后续单独识别。

安装成功后返回 `cleanup` 字段；4.9.24 本机安装会清掉 4.9.23 之前的多余 hash 启动器，只保留当前与最新一个旧版本。

## 4. P3：备份 ACL 递归

`lib/store.mjs` 的 `hardenBackupDirectory()` 改为两步：

1. `icacls <dir> /T /inheritance:r /grant:r <当前用户>:F *S-1-5-18:F *S-1-5-32-544:F`
   - `/T` 覆盖目录及全部历史备份文件；
   - 显式 `:F` 不带 `(OI)(CI)`，避免文件收到无效继承标志后 DACL 为空。
2. `icacls <dir> /grant <当前用户>:(OI)(CI)F *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F`
   - 只向目录补继承 ACE，保证以后新建的备份文件仍只对这三个 principal 可读。

回归 `test/review-4.9.23.test.mjs` 的 Windows ACL 用例在 4.9.24 下通过；测试结束能正常删除临时目录，说明文件 DACL 不再被清空。生产备份目录在发布验证时再次执行并读取 `icacls` 结果。

## 5. P2：版本探测默认关闭

`lib/version-check.mjs`：

- `OMNI_VERSION_CHECK_DISABLED` 未设置时按 `1` 处理；只有显式 `0` 才允许网络探测。
- `force:true` 仍可显式发起一次排障探测。
- `memory_context` / CLI `context` 继续只读缓存，不因默认值变化产生网络请求。
- `README` 与 `docs/DESIGN.md` 6.32 已改为“默认关闭、显式开启”。

新增 `test/version-check.test.mjs` 回归：默认不发 fetch，显式 `0` 后才走 Contents API。

## 6. 仓库卫生

`.gitignore` 新增：

```text
.test-*
.check-*
.pack-*
.release-*
.setup-*
.memory-context-*
宣传视频/
```

并删除 4.9.23 发布过程在根目录留下的 `.pack-4.9.23.*`、`.release-4.9.23.out`、`.setup-4.9.23*.out`、`.test-4.9.23-*.err`、`.test-results-node24.tap`、`.memory-context-4.9.23.txt`。`docs/REVIEW-4.9.14...4.9.20` 与 `宣传视频/` 是既有/用户内容，不按临时残留删除；`宣传视频/` 只加入忽略。

## 7. 测试

- Node 22.23.4 全量：718 tests / 718 pass / 0 fail（最终 TAP 见 `docs/evidence/4.9.24.json`）。
- Node 24.23.0 全量：718 tests / 718 pass / 0 fail（`# duration_ms 576107.113`）。
- 新增回归 3 条：
  - `launcher node validation rejects application-managed runtimes`
  - `launcher cleanup keeps the current and newest previous build only`
  - `version check stays off by default and runs only when explicitly enabled`
- 更新 4 个既有测试文件：`install-launcher.test.mjs`、`productization.test.mjs`、`release-delta-4.6.10.test.mjs`、`daily-sync-success.test.mjs`，显式传稳定 node 或 `OMNI_SERVICE_NODE`，避免测试进程自身位于 `.workbuddy` 时被新校验误伤。
- `npm run check`、`node scripts/check-docs.mjs --release` 在证据提交后复跑。

## 8. 发布与运行态

- 代码提交 `d66db1863936f5cce957de320968e3642eeca203`；证据提交 `7228c0e6c671e8ba821629705c251dd2f18f235f`；签名清单提交 `6551b7e6aeb8941f058941dbb4f32d2b012e559d`；tag `v4.9.24` 指向 `d66db18`。
- GitHub Release id `471869573`，URL `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.24`；签名资产 `omni-update-manifest-v2.json` id `844118952`，632 bytes；`verify:release` 输出 `OK: signature, package hash, and launcher hash are consistent`。
- launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes；manifest package hash `adf4d988430ebbaa801fbc2e2526f6e6313c612e5ead8a2ee4d193c2538086c8`。
- 本机 7788 安装 4.9.24：sidecar `C:\Users\Administrator\.dsh\omni-serve-7788.json` 的 `node` 为 `D:\Tools\node-v24.23.0-win-x64\node.exe`；计划任务 `OmniMemory7788` action 为 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`；`/health` 返回 `ok=true`、`version=4.9.24`、`tools=30`；`/omni-memory/status` 返回 26 条路由、0 失败。
- 旧启动器回收实测保留 `omni-serve-7788-39710f85.exe`（当前）和 `omni-serve-7788-d7ba3e76.exe`（最新旧版），删除 `omni-serve-7788-fd7dfa64.exe`；`.bak-*`、`.vbs`、`.ps1` 等 legacy 文件保留。
- 生产备份目录 `C:\Users\Administrator\.dsh\memory\backups` 已再次执行 `hardenBackupDirectory`，根目录与全部历史文件 ACL 主体只剩 `BUILTIN\Administrators`、`NT AUTHORITY\SYSTEM`、`PC-20261022JWAL\Administrator`。
- 云主机 4.9.24 全量：710 pass / 1 fail / 7 skip；唯一失败是 `launcher node validation rejects application-managed runtimes`，根因是 `path.sep` 在 Linux 下把托管标记拼成 `/`，与 Windows 风格测试路径不匹配。Windows 生产逻辑正常，该可移植性问题转入 4.9.25 修复并以 Linux 全量全绿收口。

## 9. 证据引用

以下行与 `docs/evidence/4.9.24.json` 逐字一致：

```text
718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 508697.1908
# 10k rows: seed=483ms p95=52ms max=53.1ms hitTotal=200 total=1647ms
# 100k rows: seed=5230ms p95=65.5ms max=67.3ms hitTotal=200 total=6779ms
# 1000-file cold 190ms · warm 166ms · budget 2000ms
```

> 以上 5 行与 `docs/evidence/4.9.24.json` 逐字一致；TAP sha256 `f2b8b99f34a7f9abdb05e716cd2b677cc89043807a79282c1656f5c544bc4a26`，167,082 bytes。证据绑定 4.9.24 代码提交 `d66db1863936f5cce957de320968e3642eeca203`；后续只允许 docs-only 提交。
