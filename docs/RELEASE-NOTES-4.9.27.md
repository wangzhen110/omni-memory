# 全息记忆 4.9.27

4.9.26 复核报告 M4 的小步热修：Windows 备份 ACL 不再依赖可能缺失的 `USERNAME` 环境变量。

## 修复

- **备份 ACL 身份回退**：`hardenBackupDirectory()` 按“显式 `principal` → `os.userInfo().username` → `USERDOMAIN\USERNAME`”解析当前用户，只有三者都取不到才报错；`exportBackup()` 支持透传 `principal`。服务、计划任务或 `CreateProcess` 子进程缺少登录环境变量时，导出记忆不再整体失败。
- **icacls 路径解析**：优先执行 `%SystemRoot%\System32\icacls.exe`，避免服务/沙箱进程的 `PATH` 不含 `System32` 时出现 `spawnSync icacls ENOENT`。
- **测试去环境依赖**：Windows ACL 用例删除 `USERNAME` / `USERDOMAIN` 后验证 `os.userInfo()` 回退，并用解析出的 principal 执行加固；显式注入路径同时覆盖。
- **证据脚本 git 解析**：`tap-evidence` 复用项目统一的 `GIT` 解析器，避免 `PATH` 不含 Git 时把当前 HEAD 误记为 `unresolved`。

## 升级说明

- 已安装 4.9.26 的机器可直接覆盖安装，无需修改备份目录或 ACL。
- M4 关闭后，4.9.26 复核账的未关闭项为 2 条部分修（#7、#13）与 4 条开放（#8、#15、#16、#18），均为结构性/清洁度项。
- 仍缓做：`#7` `ffmpeg-static`/`playwright-core`、`#8` 拆 `lib/store.mjs`、`#13` docs 整体体量治理、`#15`/`#16`/`#18`。

## 验证

- Windows 真机复现旧报错，修复后 `test/review-4.9.23.test.mjs` 6/6 通过。
- Windows Node 22 / Node 24 全量、Linux 云主机全量、7788 安装与 Release 验签结果见 `docs/COMPLETION-4.9.27-2026-12-07.md`。
