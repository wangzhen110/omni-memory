# 全息记忆 4.9.26

4.9.25 复核收口的小步热修：清理启动器残留、对齐 Node 门禁文案，并把历史 REVIEW 文档纳入版本控制。

## 修复

- **启动器清理覆盖完整生命周期**：`cleanupOldLaunchers()` 保留当前目标，按 7 天窗口清理旧 hash/无 hash exe、`.cs`、`.vbs`、`.ps1`、`.bak-*`、`.legacy-*`；sidecar、当前日志和无关文件不动。解决无 hash `omni-serve-7788.exe` 与 legacy 文件永久驻留的问题。
- **Node 门禁文案与判定一致**：安装失败提示明确只接受 `%LOCALAPPDATA%\Programs\nodejs` 或 `%LOCALAPPDATA%` 之外目录，不再承诺未实现的“版本管理器”路径；判定逻辑未放宽。
- **历史审查文档入库**：`docs/REVIEW-4.9.14…4.9.20.md` 纳入版本控制，发布包已用 `!docs/REVIEW-*.md` 排除。

## 升级说明

- 已安装 4.9.25 的机器可直接覆盖安装；下一次安装会清掉 `~/.dsh` 下超过 7 天的旧启动器与 legacy 文件。
- 仍缓做：`#7` `ffmpeg-static`/`playwright-core`、`#8` 拆 `lib/store.mjs`、`#13` docs 整体体量治理、`#15`/`#16`/`#18`。

## 验证

- Windows Node 22 / Node 24 全量均 718/718。
- Linux 云主机全量、7788 安装与 Release 验签结果见 `docs/COMPLETION-4.9.26-2026-12-07.md`。
