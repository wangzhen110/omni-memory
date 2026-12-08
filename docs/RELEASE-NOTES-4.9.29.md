# 全息记忆 4.9.29

4.9.28 复核报告 M7 的小步热修：把证据耗时口径从“执行者自报的散文”变成 `shardCount` 与 note 的机器一致性断言。

## 修复

- **`shardCount` 结构化**：`tap-evidence` 新增 `shardCount`，默认 1，`--shard-count` 覆盖；证据 JSON 与控制台输出同步包含。
- **生成时拒绝矛盾组合**：分段跑却使用单进程默认 note 时直接失败；单进程写分段 note 也直接失败；原始 TAP 出现多个 `TAP version 13` 头时，未声明多段则拒绝归档。
- **门禁一致性**：`check-docs` 校验 `shardCount > 1` 时 `durationLineNote` 不得含 `single-process`，`shardCount === 1` 时必须含；判定逻辑集中在 `lib/evidence-contract.mjs`，生成器与门禁共用。
- **历史证据不改写**：4.9.27、4.9.28 的证据文件保持原字节；4.9.28 没有 `shardCount`，按 1 兼容读取。

## 升级说明

- 已安装 4.9.28 的机器可直接覆盖安装，无需迁移数据库或修改备份目录。
- 本次 Windows 全量按 8 个 `--test-shard` 执行，证据明确写 `shardCount=8` 和“八段之和、不是墙钟”；不能把 `508864.6113` 当作单进程耗时与旧版本比较。
- 域加入主机的真实 ACL 仍未实测；#7、#13 部分修，#8、#15、#16、#18 继续开放，#8 仍是下一优先项。

## 验证

- Windows Node 24.23.0：8 段合计 727/727，0 失败，`duration_ms` 之和 `578614.9358`。
- Windows Node 22.23.4：8 段合计 727/727，0 失败，`duration_ms` 之和 `508864.6113`。
- Linux 云主机 Node 22.23.4：727 tests / 720 pass / 7 skip / 0 fail，`duration_ms 120780.865417`。
- 7788 安装、Release 验签与云主机最终同步结果见 `docs/COMPLETION-4.9.29-2026-12-08.md`。
