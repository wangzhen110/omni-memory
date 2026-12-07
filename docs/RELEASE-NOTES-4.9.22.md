## 4.9.22 — 启动器 Node 解析加固

本版处理 2026-12-07 的运行态故障：Node 升级后旧版本目录被删除，7788 侧车配置里的绝对 `node` 路径失效，计划任务启动失败。

- **Node 路径自动回退**：配置的 `node` 不存在时，启动器依次读同版本根目录的 `versions/current`、扫描最新的同根目录 `node.exe`，最后回退到常见安装目录与 `PATH`；解析成功写日志并继续启动，不再要求人工改配置。
- **诊断模式**：新增 `--probe-node <file>`，只解析并写出实际 Node 路径，不启动服务；用于现场排障与回归。
- **可复现构建**：启动器重建为 17,408 bytes，SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`，`package.json` 与 `docs/SILENT-LAUNCHER.md` 同步。
- **回归与口径**：新增 Windows-only 启动器回退测试；TAP 总数 708，README/DESIGN/check-docs 同步。

验证：Node 22 / Node 24 各 708/708；云主机 708 tests / 702 pass / 0 fail / 6 skipped；本机 7788 升级后 `version=4.9.22`、30 tools、doctor 8/8。详见 `docs/COMPLETION-4.9.22-2026-12-07.md` 与 `docs/全息记忆-4.9.22-发版汇总-2026-12-07.md`。
