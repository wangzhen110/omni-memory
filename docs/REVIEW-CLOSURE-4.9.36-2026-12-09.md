# 全息记忆 4.9.36 整改记录（第十一轮）

日期：2026-12-09
对象：4.9.35（tag `v4.9.35`，源码提交 `e6501a75e4e45b8cac12ee6b5434aa8fd4280afd`）
报告：第十一轮《全息记忆 4.9.35 复核报告》

## 一、复核事实

### M26 · planImportEdges 查重与插入口径不一致

已复现，不是理论风险。构造一条库内 canonical 边（`全息记忆 -[版本]-> 生产实例`），再用含历史写法（`当前发布版本`）的备份恢复：旧实现 dry-run 报 1 条 edge，实际写入后同一三元组出现两行，第二行由插入点归一成 `版本`。

修复前输出：

```
before: id=1 rel=版本 dst=生产实例
dry-run: edges=1
after: id=1 rel=版本; id=2 rel=版本
```

根因与报告一致：`planImportEdges` 用 `rel = ?` 查原写法，`insertSnapshotEdges` 先 `canonicalRelationName()` 再插入。修复后 dry-run 报 0 条，实际恢复后仍只有一行。另补了同一快照内历史写法与 canonical 并存的去重，避免备份自身带两套词汇时重复建边。

### M27 · commit 正则误伤纯十六进制英文单词

已复现：`defaced`、`effaced`、`acceded` 在旧规则下均为 `kind='commit' / noise=true`，`facade`（6 位）逃过。4.9.36 改为：

- 40 位全号保持宽匹配；
- 7–39 位缩写必须含数字、大小写混合，或为约定的 `deadbeef` 占位符；
- 数字 Release id 与版本号的优先级不变。

修复后 `defaced` / `effaced` / `acceded` / `cafebabe` 均为 `object`、`noise=false`；`b7c2a138...`、`badb97dd...`、`e6501a7`、`deadbeef` 仍为 commit；`473166884` 仍为 release，`4.9.32` 仍为 version。

### M28 · 数字对账

定向回归的旧汇总写 19/19，逐文件实跑为 24/24：

- `entity-quality` 6
- `entity-write-filter` 3
- `backup-edge` 7
- `layer-audit` 3
- `fact-writeback` 5

生产库 facts open：报告时点为 33，复核时点查询为 32，说明两个数字不是同一次采集；旧汇总的 32 不能证明报告错，报告也不能直接覆盖当前值。4.9.36 起，生产库快照统一由 `audit-layers --json` 产出并归档，定向回归数字直接取 `node --test` 的 `# tests` 行，不再手抄。

### M29 · 字典覆盖率与库内归一率

生产库复核：edges 80 行，`edges.rel` 等于 canonical 的行数为 0/80，历史别名 80 行，未登记 0 行；字典覆盖仍是 31/31。两个指标现在分开输出：

- `字典覆盖`：名字是否在字典里，当前 31/31；
- `库内归一`：`edges.rel` 实际等于 canonical 的行数，当前 0/80。

`audit:layers --strict` 对未登记边谓词仍然非零退出；历史别名不会因为尚未迁移而被误判为错误。

## 二、裁决

| 项 | 裁决 | 理由 |
|---|---|---|
| M26 | 做 | 备份恢复是灾难恢复路径，重复建边会静默改变图数据；修复局部、可回归 |
| M27 | 做 | 误杀会静默把真实对象移出图谱；结构化规则比英文词表更稳 |
| M29 | 做 | 没有库内归一指标，无法判断 M24 的迁移是否真的在推进 |
| M28 | 记录并改流程 | 不改运行时代码；用脚本产出快照、直接引用 TAP 计数 |

## 三、否决的替代方案

- M26 只把计划入口转 canonical、不查两种写法：会让 4.9.35 之前的历史快照在库内已有 canonical 行时继续重复；`rel IN (?, ?)` 与同文件 `restoreFact` 的口径一致，兼容性更好。
- M27 维护纯十六进制英文词黑名单：词表永远不全，且新增英文词仍会误杀；采用“数字 / 大小写混合 / 占位符”的结构规则。
- M29 只把 `mapped` 改名为 `dictionaryCoverage`：能减少误读，但不能回答“库里归一了多少行”；保留旧字段并新增 `edgeCanonicalRows` 等指标，兼容现有调用方。
- M28 为历史汇总补一个“正确数字”而不改采集方式：下一次仍会手抄出错；改为脚本产出。

## 四、未纳入本轮

`#8` store 单文件、`#13` docs 体量、`#15` lastSearchProfile、`#16` launcher 双错误契约、`#18` i18n、`M8` 归档 TAP shardCount、`#7`/`M17` 部分修，均未触及。它们不会因为本轮三条修复而增加新风险，继续按原优先级排期。

## 五、边界

- 4.9.36 没有 schema 迁移，数据库保持 schema 25。
- 生产库 edges 仍是 0/80 canonical；这是迁移进度，不是代码回归。只有新边写入或后续回填才会改变该数字。
- Windows 测试证书、macOS ad-hoc、Linux GPG 公钥未受信任的边界不变。

## 六、验证期补丁

云主机主工作树位于网络文件系统，性能门禁在 4.9.35 与 4.9.36 上都复现 p95 约 600–700ms；复盘发现 `finalizeHits` 每命中一次就调用 `currentPackageVersion()` 重读 `package.json`。这不是 4.9.36 引入的回归，但会把检索延迟放大到文件系统 I/O 上。4.9.36 改为每个结果集读取一次当前版本，云主机同一提交 p95 回到约 20ms；不改变排序、过期标记或外部接口。

