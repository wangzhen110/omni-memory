# 全息记忆 4.9.27 完成报告

日期：2026-12-07
版本：4.9.27
基线：4.9.26（代码 `2e587b34b02b348d45e65d6e7c96ba549fa5685b`，tag `v4.9.26`）
状态：M4 代码修复、Windows 双 Node、Linux 云主机全量、文档门禁与证据归档已完成

## 1. 复核结论与裁决

4.9.26 第四轮复核报告统计 26 条：18 关闭、2 部分修、5 开放，P0/P1 为 0/0。报告第一次真机执行测试，抓出 M4：Windows 备份 ACL 从 `USERNAME`/`USERDOMAIN` 取主体名，变量缺失时 `exportBackup()` 在写文件前直接抛错。

4.9.27 只处理 M4 及其测试环境依赖，不扩大改动面：

- **M4 关闭**：`resolveBackupPrincipal()` 按“显式 `principal` → `os.userInfo().username` → `USERDOMAIN\USERNAME`”解析；`hardenBackupDirectory(dir, options)` 接受注入，`exportBackup()` 透传。
- **icacls 解析**：优先执行 `%SystemRoot%\System32\icacls.exe`，避免服务/沙箱进程的 `PATH` 不含 `System32`。
- **证据脚本 Git 解析**：`tap-evidence` 复用 `lib/git-bin.mjs` 的 `GIT`，避免 `PATH` 不含 Git 时把当前 HEAD 误记为 `unresolved`；失败分支用 `GIT_BIN` 指向非 git 可执行文件覆盖。
- **仍缓做**：#7、#8、#13、#15、#16、#18 的裁决不变。M4 关闭后，未关闭项为 2 条部分修（#7、#13）与 4 条开放（#8、#15、#16、#18）。

## 2. 修复

`lib/store.mjs`：

- 新增 `resolveBackupPrincipal(options)`：显式 `principal` 优先；否则 `os.userInfo().username`；再否则 `USERDOMAIN\USERNAME`；三者都为空才抛 `cannot determine the current Windows user for backup ACL hardening`。
- `hardenBackupDirectory(dir = BACKUP_DIR, options = {})` 使用上述解析；`icacls` 优先走 `%SystemRoot%\System32\icacls.exe`，找不到才退回 PATH。
- `exportBackup(s, options)` 把 `options.principal` 透传给 ACL 加固，测试与调用方可固定主体。

`test/review-4.9.23.test.mjs`：

- Windows 用例删除 `USERNAME`/`USERDOMAIN`，断言 `resolveBackupPrincipal()` 仍能从 `os.userInfo()` 得到非空主体。
- 断言显式 `principal` 会原样生效，再用解析出的主体执行 `hardenBackupDirectory()`。
- 定向结果 6 pass / 0 fail。

`scripts/tap-evidence.mjs` / `test/tap-evidence-4.6.22.test.mjs`：

- 脚本改用统一的 `GIT`，不再直接 `spawn('git')`。
- 默认 HEAD 用例改用 `GIT` 读取；unresolved 用例把 `GIT_BIN` 指向 `process.execPath`，让 git 调用真实失败后仍记录 `unresolved`。
- 定向结果 5 pass / 0 fail。

## 3. 测试

Windows Node 22.23.4：

- 全量 718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped。
- 由于本机 Agent shell 单次调用上限，按 8 个 `--test-shard` 加 1 个文档门分段执行，每段均实际跑完且 0 fail；合并 TAP 的 `duration_ms` 为各段之和 `512119.5312999999`。所有测试文件均执行一次，没有跳过或重复计数。该数值是九段之和，不是单进程墙钟；跨版本比较耗时必须带这个前提。4.9.28 起 `tap-evidence` 在证据文件写入 `durationLineNote`，本文件按不可改写原则保留原样。

Windows Node 24.23.0：

- 全量 718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped。
- 同样按 8 个 `--test-shard` 加 1 个文档门分段执行；合并 `duration_ms` 为 `585184.3600000001`。

Linux 云主机（Node v22.23.4，HEAD `3321672`）：

- 单次 `npm test`：718 tests / 711 pass / 7 skip / 0 fail / 0 cancelled，`duration_ms 116816.191584`。
- `git diff 3321672..HEAD -- lib test scripts package.json package-lock.json` 为空；原始落证见 `docs/evidence/4.9.27-vm.txt`。

门禁：

- `node scripts/check-test-results.mjs` 输出 `718 passed, 0 skipped, 0 failed`。
- `node scripts/check-docs.mjs` 输出 `documentation is consistent`，版本 4.9.27。
- `docs/UPDATES.md` 在发布后由 `npm run update-log` 重新生成。

## 4. 证据

以下行与 `docs/evidence/4.9.27.json` 逐字一致：

```text
718 tests / 718 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 512119.5312999999
# 10k rows: seed=495ms p95=57.6ms max=60ms hitTotal=200 total=1743ms
# 100k rows: seed=5336ms p95=60.4ms max=62.8ms hitTotal=200 total=6746ms
# 1000-file cold 314ms · warm 250ms · budget 2000ms
```

TAP sha256 `8bdeb6d37f7cf0c006d95f8665761d87519a0943bf3e56b4db98049211771b0b`，166,113 bytes，绑定代码提交 `3321672a266a474adab479c5a8c37cb13d3698ac`。

云主机证据：`docs/evidence/4.9.27-vm.txt`，HEAD `3321672a266a474adab479c5a8c37cb13d3698ac`，Node `22.23.4`，718 tests / 711 pass / 7 skip / 0 fail，`duration_ms 116816.191584`。

## 5. 发布与运行态

- tag `v4.9.27` 指向代码提交 `3321672a266a474adab479c5a8c37cb13d3698ac`。
- GitHub Release id `472326635`，URL `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.27`；签名资产 `omni-update-manifest-v2.json` id `845651985`，632 bytes。
- `npm run verify:release -- --tag v4.9.27` 输出 `OK: signature, package hash, and launcher hash are consistent`；manifest key `omni-ed25519-2026-01`，package.json SHA-256 `146d256e720ebb45474af4cee04daff259864b09aa6a3045a36ee0390929e2c8`，launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes。
- 打包证据：`docs/evidence/4.9.27-pack.json`，`entryCount=461`、`size=23096713`、`unpackedSize=59533563`；Release API 原始返回见 `docs/evidence/4.9.27-release-api.txt`。
- 本机 7788 已安装 4.9.27：sidecar `C:\Users\Administrator\.dsh\omni-serve-7788.json` 的 `node` 为 `D:\Tools\node-v24.23.0-win-x64\node.exe`；计划任务 `OmniMemory7788` action 为 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`；`/health` 返回 `ok=true`、`version=4.9.27`、`tools=30`；`/omni-memory/status` 返回 `routes.status=registered`、26 条路由、0 失败。
- `scripts/install.mjs --apply --start --require-release` 的 doctor 结果：Node 24.23.0、数据库 51.6 MiB / schema 23 / 2461 notes / 68 facts、HTTP 127.0.0.1:7788 up、launcher 任务与 dsh-plugin 全部通过（0 错误、0 警告）。
- 云主机最终同步：`/home/user/omni-memory-vm` 已快进到 `main`（含本报告），`git status` clean，`git diff 3321672..HEAD -- lib test scripts package.json package-lock.json` 为空；`check-docs` 输出 `documentation is consistent`；同步证据见 `docs/evidence/4.9.27-vm-sync.txt`。
- 发布后 `main` 追加了签名清单提交 `8ec6004` 与后续 docs 提交；Release/tag 仍指向代码提交 `3321672`，安装器按发布提交取对象，不取 docs-only 后代。
