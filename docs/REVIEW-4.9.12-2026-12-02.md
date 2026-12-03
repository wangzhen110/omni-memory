# 全息记忆 4.9.12 独立复核与修复交接

评审日期为 2026-12-02。修复提交为 `32ca589`，本机复核检出为 `fb182c6`，与查验时的远端 main 一致。两者之间的提交只涉及文档。复核覆盖测试临时目录的回收范围、并发运行与 SQLite 资源关闭。完成报告中的历史清扫、安装和云主机测试属于发布记录。本轮运行态复测覆盖本机 7788。

| 编号 | 优先级 | 实测发现 |
| --- | --- | --- |
| OM-22 | P1 | 测试进程退出会删掉其他进程创建的临时目录 |
| OM-23 | P1 | 自动预清理会把同前缀的非测试目录和仍在写入的旧目录列为删除目标 |
| OM-24 | P2 | 清理旧 `boot()` 实例会关闭当前实例的数据库句柄 |

## OM-22　退出守卫误删其他进程的目录

在同一全新临时根下启动进程 A，加载 `test/temp-guard.mjs` 并等待就绪。由进程 B 创建 `omni-other-run` 和一份合成文件。确认目录存在后让 A 正常退出。A 退出码为 0，B 创建的目录随后消失。守卫使用启动前后的目录差集加名称和时间判断，但这些字段无法确定目录归哪个进程。两个测试进程共用系统临时目录时，先退出的一方可能删除另一方仍需的文件。 [退出守卫](../test/temp-guard.mjs#L25)

**修复与验收。** 为每次测试运行创建独占临时根，或为创建的目录记录明确的运行归属，退出时仅回收已登记的资源。加双进程回归，让 A、B 各自创建样本并保持 B 运行。A 退出后应清理自己的样本，B 的文件仍可读写。B 自行退出后再回收其目录。确保回收成功条件同时覆盖零残留和其他进程目录保留。

## OM-23　预清理按前缀和目录修改时间选择目标

在隔离根建三个合成目录。将 `omni-local-project` 和 `omni-test-running` 的目录修改时间设为两小时前，并在预览前重新写入后者已有的文件。按 `pretest` 使用的一小时阈值调用预览，两个 `omni-` 目录均被选中，`keep-me` 被保留。预览中 `matched=2`、`deleted=0`。日常 `npm test` 的 `pretest` 使用同一判定并直接进入删除分支，因此目录名与年龄相同的项目副本也在删除范围内。修改已有文件通常不会刷新父目录的修改时间，目录年龄也无法表明所属进程是否已退出。 [预清理入口](../package.json#L32) · [候选选择](../scripts/clean-test-temp.mjs#L59) · [删除分支](../scripts/clean-test-temp.mjs#L103)

**修复与验收。** 自动回收限制在项目创建并有归属记录的测试根内，回收前确认对应运行已结束。历史遗留目录保留预览和显式确认流程。测试同时放入旧的已结束沙箱、同前缀的合成项目、仍运行且目录时间超过一小时的沙箱和链接目录。自动入口仅回收已结束的自有沙箱，其余目录及文件完整保留。

## OM-24　清理旧测试宿主会关闭新宿主数据库

在同一进程顺序执行两次 `boot()` 分别得到 A 和 B。打开 B 的数据库并保存其句柄，`SELECT 1` 成功。调用 `A.cleanup()` 后，A 的目录已删除，B 的目录仍存在，但对 B 的同一数据库句柄执行 `SELECT 1` 抛出 `database is not open`。测试辅助层保存了 A 的 disposer，disposer 执行时读取的却是由 B 重新绑定的进程级 store。清理顺序可能因此使后续测试操作失败。另以 `boot({ home })` 验证，直接调用其 `cleanup()` 后，调用方目录仍保留。 [测试清理](../test/helpers.mjs#L57) · [测试模块加载](../test/helpers.mjs#L85) · [SQLite disposer](../index.js#L620) · [状态重绑定](../lib/store.mjs#L138)

**修复与验收。** 将清理与本次测试的实际资源绑定。若辅助层只允许同一时刻有一个活跃宿主，应在切换时完整关闭旧实例，并让之后的旧实例清理安全返回。加同进程双宿主回归，清理 A 后使用原有 B 句柄验证查询仍成功。重复清理 A 和 B，分别核对自建目录回收及调用方目录保留。

## 独立验证

- Windows Node 22.22.2 和 Node 24.22.3 分别指定独立的 `TMP`、`TEMP` 和 `TMPDIR`，加载退出守卫并按 `test/*.test.mjs` 运行。两版各通过 **666 项**，失败、取消和跳过均为 0。两处独立临时根在测试进程退出后均剩余 **0 个 `omni*` 目录**。
- 全量复测直接调用 Node 测试入口。本轮对历史清理脚本的选择规则使用合成目录预览。上述并发误删发生在独立临时根中的合成文件上。
- 文档一致性检查和提交日志检查通过。本机 `/health` 返回 4.9.12 和 30 个工具。查验时远端 main 为 `fb182c6`，未发现 `v4.9.12` Git 标签。

修复后请按问题编号回填复测命令和实际结果。 [4.9.12 完成报告](COMPLETION-4.9.12-2026-12-02.md)

## 修复回填（4.9.13，2026-12-03）

代码修复提交 `8e9e57a`，最终 `main` 为 `97fa1d4`；完成报告见 [4.9.13 完成与发版汇总](COMPLETION-4.9.13-2026-12-02.md)。以下命令均在仓库根执行；`$Node22` 指 Node 22.22.2，`$Node24` 指 Node 24.22.3。

### OM-22 回填

```powershell
& $Node22 --import ./test/temp-guard.mjs --test --test-concurrency=1 --test-name-pattern="OM-22" test/review-4.9.12.test.mjs
& $Node24 --import ./test/temp-guard.mjs --test --test-concurrency=1 --test-name-pattern="OM-22" test/review-4.9.12.test.mjs
```

- Node 22.22.2：`tests 1 / pass 1 / fail 0`，exit 0。
- Node 24.22.3：`tests 1 / pass 1 / fail 0`，exit 0。
- 实际行为：A、B 各自创建独占 `omni-run-*` 根；A 正常退出后 A 根删除，B 根与 `alive.txt` 仍存在且可读；B 退出后 B 根删除。
- 全文件回归：Node 22/24 各 `3/3`。

### OM-23 回填

```powershell
& $Node22 --import ./test/temp-guard.mjs --test --test-concurrency=1 --test-name-pattern="OM-23" test/review-4.9.12.test.mjs
& $Node24 --import ./test/temp-guard.mjs --test --test-concurrency=1 --test-name-pattern="OM-23" test/review-4.9.12.test.mjs
```

- Node 22.22.2：`tests 1 / pass 1 / fail 0`，exit 0。
- Node 24.22.3：`tests 1 / pass 1 / fail 0`，exit 0。
- 默认预览：`matched=1`、`owned=1`、`legacyCount=1`，运行中 owner 进入 protected；旧的已结束自有沙箱被删，`omni-local-project` 与运行中的 `omni-test-running` 保留，junction 链接未被跟随。
- 显式 `--include-legacy` 后旧无标记目录才删除；运行中 owner 与链接仍保留。

### OM-24 回填

```powershell
& $Node22 --import ./test/temp-guard.mjs --test --test-concurrency=1 --test-name-pattern="OM-24" test/review-4.9.12.test.mjs
& $Node24 --import ./test/temp-guard.mjs --test --test-concurrency=1 --test-name-pattern="OM-24" test/review-4.9.12.test.mjs
```

- Node 22.22.2：`tests 1 / pass 1 / fail 0`，exit 0。
- Node 24.22.3：`tests 1 / pass 1 / fail 0`，exit 0。
- 实际行为：顺序 `boot()` A、B 后，对 B 的数据库原句柄 `SELECT 1` 成功；`A.cleanup()` 后同一句柄仍成功，B 目录仍在；重复 `A.cleanup()` 安全。`boot({ home })` 的调用方目录在 `cleanup()` 后仍保留。

### 全量回归

- Node 22.22.2 与 Node 24.22.3 全量各 **669/669**；`npm test` **669/669**；三次全量前后 `%TEMP%` 的 `omni*` 均为 **0 → 0**。
- `npm run check` exit 0；云主机同步后 `npm test` 为 **669 项 / 664 通过 / 5 平台跳过 / 0 失败**，`npm run check` exit 0，`/tmp` 的 `omni*` 为 0。
- 证据日志与提交链见 4.9.13 完成报告。
