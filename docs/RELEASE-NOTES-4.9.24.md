# 全息记忆 4.9.24

这是 4.9.23 之后的复核收口版，重点是 7788 服务解释器稳定性、启动器回收、备份 ACL 递归与版本探测默认关闭。

## 修复

- 安装器拒绝把 7788 计划的 `node` 写成第三方应用托管运行时：`%LOCALAPPDATA%` 下除 `Programs\nodejs`、豆包 `sandbox_runtime\bases`、`.workbuddy\binaries\node\versions` 都会让安装失败，并提示安装独立 Node 22.13+。
- `npm run setup` 在 doctor 预检前检查 `engines.node >=22.13`，不再等落盘后才发现版本不足。
- 启动器安装成功后只保留当前 `omni-serve-7788-<hash>.exe` 与最新一个旧版本，其余 hash 启动器自动回收；`.bak-*`、`.vbs` 不自动删除。
- Windows 备份 ACL 改为两步递归：先 `/T` 给目录与全部历史文件显式授权当前用户/SYSTEM/Administrators，再向目录补 `(OI)(CI)` 继承 ACE。
- 版本探测默认关闭：`OMNI_VERSION_CHECK_DISABLED` 未设置时按 `1` 处理，只有显式 `0` 才允许 `/packet` 探测。
- `.gitignore` 增加 `.test-*`、`.check-*`、`.pack-*`、`.release-*`、`.setup-*`、`.memory-context-*`、`宣传视频/`，并清理发布临时产物。

## 验证

- Node 22 与 Node 24 全量均 718/718；新增启动器 Node 稳定性、旧版本回收、版本探测默认关闭 3 条回归。
- 双 Node 全量、云主机、打包与 Release 验签结果见 `docs/COMPLETION-4.9.24-2026-12-07.md`。
