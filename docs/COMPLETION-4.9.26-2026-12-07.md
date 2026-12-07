# 全息记忆 4.9.26 完成报告

日期：2026-12-07
版本：4.9.26
基线：4.9.25（代码 `6af3571efc1ecd2e0771c6b9c36ef21960b0d626`，tag `v4.9.25`）
状态：Windows 双 Node、Linux 云主机、发布、7788 安装与验签均已完成

## 1. 复核结论与裁决

4.9.25 第三轮复核报告统计 25 条：15 关闭、2 部分修、7 开放，P0/P1 为 0/0。上一轮 N1、N3、N4 关闭，N2 只完成一半；新增 M1、M2 两条 P3。

4.9.26 只处理可验证、低回归面的收口项：

- **N2/M2 启动器清理**：旧实现“保留当前 + 最新一个 hash exe”会让无 hash 的 `omni-serve-7788.exe` 和 `.bak`/`.vbs`/`.ps1`/`.legacy` 文件永久驻留。改为保留当前目标、按 7 天窗口清理全部生成产物。
- **M1 门禁文案**：`assertStableNodePath()` 的实际接受集是 `%LOCALAPPDATA%\Programs\nodejs` 或 `%LOCALAPPDATA%` 之外目录，错误提示却承诺“standalone Node 或 version manager”。只改文案，不放宽门禁。
- **#13 部分**：7 个未跟踪的 `docs/REVIEW-4.9.14…4.9.20.md` 纳入版本控制；`package.json.files` 已有 `!docs/REVIEW-*.md`，发布包不变。

仍缓做并保留理由：#7 `ffmpeg-static`/`playwright-core`（用户本地 `宣传视频/` 工具链仍用，`.npmrc ignore-scripts=true` 已阻断安装下载）；#8 拆 `lib/store.mjs`（3,900+ 行、200+ 导出，需独立多版本重构）；#13 整体 docs 体量治理；#15 `lastSearchProfile`、#16 `throw`/`{ok:false}` 混用、#18 i18n 名不副实。

## 2. 修复

`scripts/install-launcher.mjs`：

- `LAUNCHER_FILE` 拆为 `LAUNCHER_BINARY` 与 `LAUNCHER_ARTIFACT`。前者匹配 `omni-serve-7788-<8hex>.exe` 和无后缀 `omni-serve-7788.exe`；后者匹配 `.cs`、`.vbs`、`.ps1`、`.bak-*`、`.legacy-*`。
- `cleanupOldLaunchers(home, currentTarget, { maxAgeDays = 7, now })` 保留当前 target，只删除 `mtime` 早于 `cutoffMs` 的生成产物；`omni-serve-7788.json`、当前 `.log` 与无关文件不进入清理集。返回值新增 `maxAgeDays`、`cutoffMs`。
- `assertStableNodePath()` 错误文案改为：`Install a standalone Node 22.13+ into %LOCALAPPDATA%\Programs\nodejs or any directory outside %LOCALAPPDATA%, then rerun setup with that node.exe.` 判定逻辑未改。

`test/install-launcher.test.mjs`：

- 增加门禁文案断言：必须包含 `LOCALAPPDATA` 与 `Programs\nodejs`，不得再出现 `version manager`。
- 清理用例改为固定 `now` 的时间窗口：当前 exe 即使 60 天也保留；1 天前 exe 保留；30 天前的 hash/无 hash exe、`.cs`、`.vbs`、`.ps1`、`.bak-*`、`.legacy-*` 删除；sidecar、当前日志、无关文件保留。
- 定向结果：4 pass / 0 fail。

文档同步：

- `docs/SILENT-LAUNCHER.md` 删掉“版本管理器路径”和“legacy 文件不自动删除”，改为 7 天窗口。
- `docs/DESIGN.md` 增加 6.34，并修正 6.32 的 legacy 结论。
- `docs/CHANGELOG.md`、`docs/REFERENCE.md`、`package.json`、`package-lock.json` 升到 4.9.26。

## 3. 测试

- Windows Node 22.23.4 全量：718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped（`# duration_ms 507285.115`）。
- Windows Node 24.23.0 全量：718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped（`# duration_ms 582578.1618`）。
- Linux 云主机（Node v22.23.4，HEAD `af90a00`）：718 tests / 711 pass / 7 skip / 0 fail / 0 cancelled（`# duration_ms 119223.212759`）；`git diff 2e587b3..HEAD -- lib test scripts package.json package-lock.json` 为空，原始落证见 `docs/evidence/4.9.26-vm.txt`。
- 定向回归：`test/install-launcher.test.mjs` 4 pass / 0 fail。

## 4. 证据

以下行与 `docs/evidence/4.9.26.json` 逐字一致：

```text
718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 507285.115
# 10k rows: seed=479ms p95=53ms max=53.6ms hitTotal=200 total=1626ms
# 100k rows: seed=5168ms p95=64.4ms max=67.4ms hitTotal=200 total=6602ms
# 1000-file cold 197ms · warm 180ms · budget 2000ms
```

TAP sha256 `c347599959eb12ae39308f81ae8def068122238dbda5f6e13913b3ffa0330952`，167,092 bytes，证据绑定代码提交 `2e587b34b02b348d45e65d6e7c96ba549fa5685b`。
- 打包证据：`docs/evidence/4.9.26-pack.json`，`entryCount=452`，`size=23083281`，`unpackedSize=59445749`。
- 发布 API 证据：`docs/evidence/4.9.26-release-api.txt`。

## 5. 发布与运行态

- tag `v4.9.26` 指向代码提交 `2e587b34b02b348d45e65d6e7c96ba549fa5685b`。
- GitHub Release id `471963445`，URL `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.26`；签名资产 `omni-update-manifest-v2.json` id `844486618`，632 bytes。
- `npm run verify:release -- --tag v4.9.26` 输出 `OK: signature, package hash, and launcher hash are consistent`；manifest key `omni-ed25519-2026-01`，package.json SHA-256 `3b4c703511e30b72718da72c8af13d2838db3d6ca48741c7d57cfc56bf43cf30`，launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes。
- 本机 7788 已安装 4.9.26：sidecar `C:\Users\Administrator\.dsh\omni-serve-7788.json` 的 `node` 为 `D:\Tools\node-v24.23.0-win-x64\node.exe`；计划任务 `OmniMemory7788` action 为 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`；`/health` 返回 `ok=true`、`version=4.9.26`、`tools=30`；`/omni-memory/status` 返回 `routes.status=registered`、26 条路由、0 失败。
- 真实 `~/.dsh` 清理结果：安装后只剩当前 `omni-serve-7788-39710f85.exe`、sidecar 和三份当前日志；此前 9 个 2026-11-21 至 11-24 的 `.exe`、`.ps1`、`.cs`、`.vbs`、`.bak-*`、`.legacy-*` 全部清除，N2/M2 不再只是测试通过。
- 云主机 `/home/user/omni-memory-vm` 已拉到 `af90a00`；Node v22.23.4 全量 718 tests / 711 pass / 7 skip / 0 fail；`git diff 2e587b3..HEAD -- lib test scripts package.json package-lock.json` 为空，原始输出见 `docs/evidence/4.9.26-vm.txt`。后续 main 只追加 docs/证据提交，源码差集保持为空。
