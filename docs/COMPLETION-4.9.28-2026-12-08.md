# 全息记忆 4.9.28 完成报告

日期：2026-12-08
版本：4.9.28
基线：4.9.27（代码 `9a423b063ffa80e1a12238da6bc2ad06a3b2507e`，tag `v4.9.27 = 3321672a266a474adab479c5a8c37cb13d3698ac`）
状态：M5/M6 代码修复、Windows 双 Node、Linux 云主机全量、证据归档与发布门禁已完成

## 1. 复核结论与裁决

《全息记忆 4.9.27 复核报告：28 条审查项的收口账》统计 28 条：19 条关闭、2 条部分修、6 条开放，P0/P1 为 0/0。报告确认 M4 已由真机回归关闭，同时新增两条 P3：

- **M5**：`docs/evidence/4.9.27.json` 的 `durationLine` 是九段之和，却被拿去和 4.9.26 的单进程墙钟比较。
- **M6**：`resolveBackupPrincipal()` 回退到 `os.userInfo().username` 后返回裸账户名，丢失 `USERDOMAIN\` 域限定。

4.9.28 只处理 M5、M6 及为生成首份 4.9.28 证据必须修复的门禁引导问题，不扩大改动面：

- **M6 关闭**：新增 `qualifyBackupPrincipal()`，裸用户名在 `USERDOMAIN` 存在时补回域；显式 `principal` 仍原样优先。
- **M5 关闭**：`tap-evidence` 新增 `durationLineNote`，默认标明单进程；分段跑全量必须用 `--duration-note` 写明口径，`check-docs` 要求完成报告逐字引用。
- **证据不改写**：`docs/evidence/4.9.27.json` 保持原字节；4.9.27 完成报告与 `docs/evidence/README.md` 记录历史例外。
- **仍缓做**：#7、#8、#13、#15、#16、#18 的裁决不变；#8（拆 `lib/store.mjs`）仍是报告建议的下一优先项。

## 2. 修复

`lib/store.mjs`：

- 新增 `qualifyBackupPrincipal(domain, user)`：空用户名返回空串；已含 `\` 的主体不重复拼接；有域时返回 `DOMAIN\user`，无域时保持裸名。
- `resolveBackupPrincipal(options)`：显式 `principal` 优先；否则读取注入或进程环境的 `USERDOMAIN`，再用 `os.userInfo().username` 并补域；OS 查询失败时退回 `USERDOMAIN\USERNAME`，两者都为空才抛原错误。
- 域信息只作限定符，用户名仍以 `os.userInfo()` 为准；环境变量兜底与 OS 路径共用同一拼接函数。

`scripts/tap-evidence.mjs` / `scripts/check-docs.mjs`：

- 证据 JSON 新增 `durationLineNote`，默认 `single-process TAP run; not a sum of shards`；`--duration-note` 可覆盖，控制台输出同步包含该字段。
- `check-docs` 把 `durationLineNote` 纳入当前版本完成报告必须逐字引用的证据行。
- 开发期当前版本尚无证据文件时，普通模式不再因“证据未生成”阻断首轮全量；`--release` 仍把缺失证据视为失败。这样版本号先升、证据后归档的顺序不再形成死锁。

`test/review-4.9.23.test.mjs` / `test/tap-evidence-4.6.22.test.mjs`：

- 新增本机域、AD 域、无域、已限定、环境变量兜底五类 principal 断言，共 3 条用例。
- 新增默认 note 与分段 note 两条断言。
- 定向结果：`review-4.9.23` 9/9、`tap-evidence-4.6.22` 7/7，合计 16/16。

## 3. 测试

Windows Node 22.23.4：

- 单进程全量 723 tests / 723 pass / 0 fail / 0 cancelled / 0 skipped。
- `# duration_ms 511154.9729`；这是单进程 TAP 墙钟，不是分段之和。

Windows Node 24.23.0：

- 单进程全量 723 tests / 723 pass / 0 fail / 0 cancelled / 0 skipped。
- `# duration_ms 578703.199`；同为单进程 TAP 墙钟。

Linux 云主机（Node v22.23.4，HEAD `f7c1365`）：

- 全量 723 tests / 716 pass / 7 skip / 0 fail / 0 cancelled，`duration_ms 117028.540062`。
- 7 个 skip：3 个 launcher Windows-only、2 个 LoCoMo 语料未下载、1 个大小写路径仅 Windows/macOS、1 个 Windows 备份 ACL。
- `git diff f7c1365..HEAD -- lib test scripts package.json package-lock.json` 为空；工作区 clean；`check-docs --tap /tmp/4.9.28-vm.tap` 输出 `documentation is consistent`。原始落证见 `docs/evidence/4.9.28-vm.txt`。

门禁：

- `node scripts/check-test-results.mjs` 输出 `723 passed, 0 skipped, 0 failed (723 total)`。
- `node scripts/check-docs.mjs` 输出 `documentation is consistent`，版本 4.9.28。
- `docs/UPDATES.md` 在发布后由 `npm run update-log` 重新生成。

## 4. 证据

以下行与 `docs/evidence/4.9.28.json` 逐字一致：

```text
723 tests / 723 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 511154.9729
single-process TAP run; not a sum of shards
# 10k rows: seed=485ms p95=33.3ms max=36.1ms hitTotal=200 total=1243ms
# 100k rows: seed=7218ms p95=64.9ms max=70.1ms hitTotal=200 total=8714ms
# 1000-file cold 178ms · warm 125ms · budget 2000ms
```

TAP sha256 `b90026494370e8af7f22b033ccec1ea785812fa0e4294991e4618bbfda994940`，168,074 bytes，绑定代码提交 `f7c136514f330740ef4f6469dc6bb70772c60372`。

云主机证据：`docs/evidence/4.9.28-vm.txt`，HEAD `f7c136514f330740ef4f6469dc6bb70772c60372`，Node `22.23.4`，723 tests / 716 pass / 7 skip / 0 fail，`duration_ms 117028.540062`，TAP sha256 `0d960709029995fbbd20876b9d214fd3e67fd3755b1246697f343c2ab7bc02a5`。

## 5. 发布与运行态

- tag `v4.9.28` 指向代码提交 `f7c136514f330740ef4f6469dc6bb70772c60372`，远端 tag 已确认。
- GitHub Release id `473082267`，URL `https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.28`，`draft=false`；签名资产 `omni-update-manifest-v2.json` id `848064795`，632 bytes，GitHub 侧 sha256 `682b9a83b5b624218da67c6a4cb2b6d2f3c96d1af2461cc19b8e036b2b9d26f4`。
- `verify:release --tag v4.9.28` 输出 `OK: signature, package hash, and launcher hash are consistent`；manifest key `omni-ed25519-2026-01`，package.json SHA-256 `0eca661dd9612b8fba00e23bdb464b2f2783c4fc4f73768d9392e9cf56f8fe8e`，launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes。
- 打包证据：`docs/evidence/4.9.28-pack.json`，`entryCount=469`、`size=23109705`、`unpackedSize=59611854`；Release API 原始返回见 `docs/evidence/4.9.28-release-api.txt`。
- 本机 7788 已安装 4.9.28：启动器 `C:\Users\Administrator\.dsh\omni-serve-7788-39710f85.exe`，计划任务 `OmniMemory7788`；`/health` 返回 `ok=true`、`version=4.9.28`、`tools=30`；`/omni-memory/status` 返回 `routes.status=registered`、26 条路由、0 失败。
- `scripts/install.mjs --apply --start --require-release` 的 doctor 结果：Node 24.23.0、数据库 51.6 MiB / schema 23 / 2462 notes / 69 facts、HTTP 127.0.0.1:7788 up、launcher 任务与 dsh-plugin 全部通过（0 错误、0 警告）；安装器确认 HEAD 领先发布提交 2 个 docs-only 提交，安装对象仍取发布提交 `f7c1365`。
- 云主机最终同步：`/home/user/omni-memory-vm` 已快进到 `main` 的 `f00f7c77fbb0810ca4dd3b036fad295b431c251c`（含本报告与发版汇总），`git status` clean，`git diff f7c1365..HEAD -- lib test scripts package.json package-lock.json` 为空，`check-docs --tap /tmp/4.9.28-vm.tap` 输出 `documentation is consistent`；同步证据见 `docs/evidence/4.9.28-vm-sync.txt`。此后只剩自动生成的 `docs/UPDATES.md` 提交，属 docs-only，不改变源码。


