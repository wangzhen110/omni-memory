# 全息记忆 4.9.38 完成报告

日期：2026-12-12
源码提交：`c0c34661c1060828385fed8b849ad58da0dd1e30`

## 一、结论

第十三轮报告新增的 M35（P1）与 M36（P3）已修复，M37（P3）按发版写回规则收口，不新增 schema。4.9.38 无数据库迁移，恢复关闭过的事实/边/note 与导入实际计数均有回归覆盖。

## 二、代码改动

- `lib/store.mjs`
  - `planImportNotes`：active 查重补 `deleted_at IS NULL`，保留墓碑精确查重。
  - `planImportFacts`：active 查重改 `relation_canonical`，补 `valid_to IS NULL AND deleted_at IS NULL`；历史行按 canonical + `valid_to` 精确查重。
  - `planImportEdges`：active 查重补 `valid_to IS NULL`；历史边按 `valid_to` 精确查重。
  - `insertSnapshotFacts` 等插入函数返回实际插入数；`mergeSnapshot` apply 后用实际计数覆盖计划数。
- `test/review-4.9.38.test.mjs`：5 例新增回归，覆盖 fact/edge/note 关闭后恢复、别名同 canonical 对象的 dry-run/apply、插入函数实际计数；另断言同一备份二次恢复不重复。
- 文档：`REVIEW-CLOSURE-4.9.38-2026-12-12.md`、`RELEASE-NOTES-4.9.38.md`、`RELEASE-CHECKLIST.md` 第 6 节、`RELATION-SCHEMA.md` 版本写入约定、CHANGELOG/OPEN-GAPS/DESIGN/README。

## 三、定向回归

- `test/review-4.9.38.test.mjs`：修复前 5/5 失败，修复后 5/5 通过。
- `review-4.9.38` + `backup` + `backup-edge` 联合：22/22 通过，`duration_ms 1867.8769`。

## 四、Node24 全量

```
772 tests / 772 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 671143.5593
single-process TAP run; not a sum of shards
# 10k rows: seed=941ms p95=19.9ms max=24.2ms hitTotal=200 total=1314ms
# 100k rows: seed=13736ms p95=53.4ms max=56.9ms hitTotal=200 total=15022ms
# 1000-file cold 405ms · warm 267ms · budget 2000ms
```

- TAP：`docs/evidence/4.9.38-tap.txt`，161,096 bytes，sha256 `eea68001ac6c913d8c0e898afab26b7882a3609d1e2ae1f8c32b7f290686c574`。
- 证据 JSON：`docs/evidence/4.9.38.json`，`commitSha=c0c3466`，`capturedAt=2026-12-12T08:30:35.331Z`。
- 首轮全量在 README 测试数未更新时被 `gates-4.6.4` 的 check-docs 夹具拦下 1 条；更新 772 后复跑全绿。不是产品失败。

## 五、Node22 全量

- 772 tests / 772 pass / 0 fail / 0 skipped，`duration_ms 591305.274`。
- TAP：`docs/evidence/4.9.38-tap-node22.txt`，179,196 bytes，sha256 `27e2197564fd93865f9adcc0bb7e5f55e853926f92a75127298eaca31162f40b`。
- 首次 Node22 全量在完成报告落盘前启动，`check-docs normal mode` 因“completion report quotes archived TAP evidence”失败 1 条；报告落盘后复跑全绿。不是产品回归。

## 六、门禁

待跑。

## 七、云主机

待同步。

## 八、生产库

待验证。

## 九、发布

待发布。
