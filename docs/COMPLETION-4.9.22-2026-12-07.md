# 4.9.22 完成报告（2026-12-07）

4.9.22 处理 2026-12-07 暴露的运行态故障：Node 升级后旧版本目录被删除，7788 侧车配置仍指向已不存在的 `node.exe`，计划任务启动失败，日志报 `node not found`。本版把“配置绝对路径失效”从人工处置改为启动器可自愈，并补上可复现回归与诊断入口。代码提交 `5c316d5`。

## 修复

- **启动器 Node 回退解析**：`EnsureNode()` 在配置的 `node` 不存在时调用 `FindInstalledNode()`，先读同版本根目录的 `versions/current`，再扫描同根目录下最新的 `node.exe`，最后回退到 `Program Files\nodejs`、`LocalAppData\Programs\nodejs` 与 `PATH`；解析成功替换 `Node` 并写主日志，不再要求人工改配置。
- **当前版本文件校验**：`ReadCurrentNode()` 拒绝空值、超长值和带路径分隔符的 `current` 内容；`NewestSiblingNode()` 在 `current` 缺失时按 `node.exe` mtime 选最新安装。
- **诊断入口**：新增 `--probe-node <file>`，只解析并写出实际使用的 Node 路径，不启动服务；用于现场排障和回归测试。
- **重建与哈希绑定**：启动器重新构建为 17,408 bytes，SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`；`package.json.omni.launcher.sha256` 与 `docs/SILENT-LAUNCHER.md` 同步。
- **回归**：新增 `test/launcher-node-fallback.test.mjs`，在临时目录构造“配置指向 22.22.2-6、实际只有 22.23.4-6、`versions/current` 写 22.23.4-6”的场景，断言 `--probe-node` 落到实际版本并写日志；Windows-only，非 Windows 跳过。
- **文档口径**：README 测试 badge/说明、DESIGN NFR-10、`check-docs` 注释同步为 708；DESIGN 新增 6.30 记录本版契约。

## 测试与证据

Node 22 全量（代码提交 `5c316d5`，2 workers；宿主机单条前台命令有 300s 上限）：

- `708 tests / 708 pass / 0 fail / 0 cancelled / 0 skipped`
- `# duration_ms 254953.6427`
- `# 10k rows: seed=492ms p95=37.5ms max=38ms hitTotal=200 total=1378ms`
- `# 100k rows: seed=5508ms p95=69.2ms max=75.6ms hitTotal=200 total=6893ms`
- `# 1000-file cold 236ms · warm 199ms · budget 2000ms`

Node 24 全量（同一代码提交，3 workers）：

- `708 tests / 708 pass / 0 fail / 0 cancelled / 0 skipped`
- `# duration_ms 193922.6515`

定向回归：`node --test test/install-launcher.test.mjs test/launcher-node-fallback.test.mjs` → `3/3 pass`；`npm run check:launcher` → `{"ok":true,"checked":true,"sha256":"39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38","bytes":17408}`。

云主机（`/home/user/omni-memory-vm`，代码提交 `5c316d5`，串行全量）：

- `708 tests / 702 pass / 0 fail / 0 cancelled / 6 skipped`
- `# duration_ms 119509.378679`
- 完整 TAP：`docs/evidence/4.9.22-vm.tap`，162,188 bytes，sha256 `d91d879b5e933e614ff558c55f2f7ba8a4029389bbdc3da4f8a8d303ae3c8fe3`
- doctor：`0 errors / 2 warnings`（http 未启动、Windows 启动器不适用），版本 4.9.22、schema 23

打包（干净 worktree `5c316d5`）：

- `npm pack --dry-run --json`：424 files / 22,995,827 bytes，`unpackedSize` 59,015,008
- 原始输出：`docs/evidence/4.9.22-pack.json`

本机 7788：

- 启动器已切换到 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`，计划任务 `OmniMemory7788` 运行中。
- `/health`：`ok=true`、`version=4.9.22`、`tools=30`、`project=proj:全息记忆#30534c`。
- doctor：8/8 ok，数据库 51.5 MiB、schema 23、2,457 notes / 63 facts。

## 发布

- tag：`v4.9.22`，指向代码提交 `5c316d53cd4d8cf46c2bc343c61873c6a64c450a`。
- GitHub Release：id `471766885`，`draft=false`，`target_commitish=5c316d53cd4d8cf46c2bc343c61873c6a64c450a`，https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.22
- Release 资产：`omni-update-manifest-v2.json` id `843657866`，632 bytes，digest `sha256:fe287f291a106f82792c0bebd98d9d8cbb7f22022ad2f6e95c6727fdd72bc9eb`。
- `npm run verify:release -- --tag v4.9.22`：signature、package.json hash、launcher hash 一致；launcher `39710f85…`，17,408 bytes。
- GitHub Latest 已切到 `v4.9.22`。

## 证据

- Node 22 TAP evidence：`docs/evidence/4.9.22.json`，`tapSha256 0310548b3054064e07ef3bb7b2842f1e6e5450966397b92a76c47f9d1daa304b`，`tapBytes` 见文件。
- 云主机 TAP：`docs/evidence/4.9.22-vm.tap` 与 `4.9.22-vm.txt`。
- 打包：`docs/evidence/4.9.22-pack.json`。
- Release API 回执：`docs/evidence/4.9.22-release-api.txt`。
- 发版汇总：`docs/全息记忆-4.9.22-发版汇总-2026-12-07.md`。
- 代码提交：`5c316d53cd4d8cf46c2bc343c61873c6a64c450a`。
- 首次证据提交：`a4eb71f`（Node 22 TAP 与本报告）；VM/pack/Release 证据见后续 docs 提交。

## 主要取舍

- **改启动器而不是只改安装脚本**：计划任务实际执行内容寻址的 `omni-serve-7788-<sha8>.exe`，安装脚本写入的绝对 Node 路径在下次 Node 升级后仍会失效；把解析放进启动器才能覆盖“配置过期但服务仍需自愈”的场景。
- **`current` 优先于最新目录**：`versions/current` 是安装器明确声明的当前版本；只有它缺失或无效时才按 mtime 选最新，避免误用残留测试目录。
- **保留 `PATH` 兜底**：Windows 常见安装位置之外仍允许 `PATH` 中的 `node.exe`，但这只是最后兜底；解析结果会写日志，便于审计实际执行的是哪一个 Node。
- **`--probe-node` 不启动服务**：把解析逻辑做成可观测的纯诊断路径，回归测试不必占用 7788 端口，也不会触发监听清理。
