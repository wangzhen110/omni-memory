# 全息记忆 4.9.25 完成报告

日期：2026-12-07
版本：4.9.25
基线：4.9.24（代码 `d66db1863936f5cce957de320968e3642eeca203`，tag `v4.9.24`）
状态：Windows 双 Node 与 Linux 云主机验证通过，待发布与运行态回填

## 1. 问题与裁决

4.9.24 发布后，云主机 Linux 全量首轮出现 1 条失败：

- `test/install-launcher.test.mjs` 的 `launcher node validation rejects application-managed runtimes`
- 断言 `unstableNodePathReason('C:\Users\Test\.workbuddy\binaries\node\versions\...')` 应命中 `application-managed`

复核确认不是 7788 运行缺陷：`install-launcher` 是 Windows 专用安装器，生产路径在 Windows 上正常工作。问题是 4.9.24 新增的路径策略测试依赖 `path.sep`：Linux 下标记拼接成 `/`，待测 Windows 路径仍含 `\`，导致同一输入在 Windows 通过、Linux 误报。

按“整改项不绕过、全量全绿才交付”的规则，本版只做这一处可移植性修复，不改变 Windows 生产行为。

## 2. 修复

`scripts/install-launcher.mjs`：

- `MANAGED_NODE_MARKERS` 改为固定的 POSIX 形式 `/sandbox_runtime/bases/`、`/.workbuddy/binaries/node/versions/`。
- `unstableNodePathReason()` 先把 `path.resolve()` 结果中的 `\` 统一替换为 `/`，再做 `LOCALAPPDATA` 前缀、`Programs/nodejs` 白名单和托管目录标记匹配。
- `assertStableNodePath()` 返回值仍是宿主原生 `path.resolve()` 路径，不改变 Windows sidecar 写法。

边界：

- Windows `%LOCALAPPDATA%\Programs\nodejs\node.exe` 仍被接受；
- Windows 第三方应用运行时、豆包 `sandbox_runtime\bases`、`.workbuddy\binaries\node\versions` 仍被拒绝；
- Linux 只影响测试/策略函数，不启用 7788 安装路径。

## 3. 测试

- Windows Node 22.23.4 全量：718 tests / 718 pass / 0 fail。
- Windows Node 24.23.0 全量：718 tests / 718 pass / 0 fail（`# duration_ms 583681.0938`）。
- Linux 云主机（Node v22.23.4，提交 `cd81607` 拉取后复跑）全量：718 tests / 711 pass / 7 skip / 0 fail / 0 cancelled（`# duration_ms 116997.481376`）。
- 定向回归：`test/install-launcher.test.mjs` 在 Linux 上 3 pass / 1 platform skip / 0 fail。

## 4. 证据

以下行与 `docs/evidence/4.9.25.json` 逐字一致：

```text
718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 512606.0947
# 10k rows: seed=497ms p95=57.7ms max=58.2ms hitTotal=200 total=1744ms
# 100k rows: seed=5513ms p95=69.4ms max=73.1ms hitTotal=200 total=7174ms
# 1000-file cold 233ms · warm 191ms · budget 2000ms
```

TAP sha256 `343cf4000e947541db755e4fb48ef2d0ef2f9b4f410138f1d874bf973ef611c9`，167,074 bytes，证据绑定代码提交 `6af3571efc1ecd2e0771c6b9c36ef21960b0d626`。

## 5. 发布与运行态

发布完成后回填：tag、Release id、签名资产、launcher SHA-256、7788 `/health`、`/omni-memory/status`、sidecar 实际 node、云主机同步结果。
