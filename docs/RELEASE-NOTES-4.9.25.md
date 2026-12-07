# 全息记忆 4.9.25

4.9.24 的跨平台测试可移植性热修，不改变 Windows 生产行为。

## 修复

- `install-launcher` 的托管 Node 判断不再依赖 `path.sep`：先把 Windows/POSIX 分隔符统一归一化为 `/`，再匹配 `LOCALAPPDATA` 前缀、`Programs/nodejs` 白名单、`sandbox_runtime/bases` 与 `.workbuddy/binaries/node/versions`。
- 修复 4.9.24 新增用例在 Linux 上对 `.workbuddy` Windows 路径误报的问题；Windows 上对第三方托管 Node 的拒绝规则保持不变。

## 验证

- Windows Node 22 / Node 24 全量均 718/718。
- Linux 云主机全量、7788 安装与 Release 验签结果见 `docs/COMPLETION-4.9.25-2026-12-07.md`。
