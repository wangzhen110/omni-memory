# 全息记忆 4.9.25 完成报告

日期：2026-12-07
版本：4.9.25
基线：4.9.24（代码 `d66db1863936f5cce957de320968e3642eeca203`，tag `v4.9.24`）
状态：Windows 双 Node 与 Linux 云主机验证通过，已发布、安装 7788 并完成云主机同步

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
- Linux 云主机（Node v22.23.4，在 `66469ca` 上复跑）：718 tests / 711 pass / 7 skip / 0 fail / 0 cancelled（`# duration_ms 116838.507429`）；`git diff 6af3571..66469ca -- lib test scripts package.json package-lock.json` 为空，原始落证见 `docs/evidence/4.9.25-vm.txt`。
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

- tag `v4.9.25` 指向代码提交 `6af3571efc1ecd2e0771c6b9c36ef21960b0d626`。
- GitHub Release id `471895270`，URL `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.25`；签名资产 `omni-update-manifest-v2.json` id `844225340`，632 bytes。
- `npm run verify:release -- --tag v4.9.25` 输出 `OK: signature, package hash, and launcher hash are consistent`；manifest key `omni-ed25519-2026-01`，package.json SHA-256 `8dc8a765b29ad02c901f2e4c1bb6e724874991884bef86d10fddd196162d3fdd`，launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes。
- 本机 7788 已安装 4.9.25：sidecar `C:\Users\Administrator\.dsh\omni-serve-7788.json` 的 `node` 为 `D:\Tools\node-v24.23.0-win-x64\node.exe`；计划任务 `OmniMemory7788` action 为 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`；`/health` 返回 `ok=true`、`version=4.9.25`、`tools=30`；`/omni-memory/status` 返回 `routes.status=registered`、26 条路由、0 失败。
- 安装使用独立 Node 直接执行 `scripts/install.mjs --apply --start --require-release`；用豆包沙箱 Node 跑 `npm run setup` 会被 4.9.24 的第三方托管 Node 门禁拒绝，属于预期保护。
- 打包证据：`docs/evidence/4.9.25-pack.json`，`entryCount=444`，`size=23065449`；发布 API 证据：`docs/evidence/4.9.25-release-api.txt`。
- 云主机 `/home/user/omni-memory-vm` 落证时 HEAD 为 `66469ca`；`git diff 6af3571..66469ca -- lib test scripts package.json package-lock.json` 为空；Node v22.23.4 全量 718 tests / 711 pass / 7 skip / 0 fail；原始输出见 `docs/evidence/4.9.25-vm.txt`。此后 main 只追加 docs 提交，源码差集保持为空。
