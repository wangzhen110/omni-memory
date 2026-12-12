# 4.9.38 整改记录：恢复计划层与导入计数

日期：2026-12-12
输入：第十三轮《全息记忆 4.9.37 复核报告》M35–M37

## 结论

第十三轮的主结论成立：插入侧已经按 active canonical 去重，计划侧仍在用“行是否存在”判断，导致关闭过的历史行把同一快照挡在计划阶段。4.9.38 把三条计划查询与插入侧统一到 active 口径，并让 `memory_import` 的 apply 返回实际写入数。M37 不改 schema，按发版写回规则收口。

## M35（P1）备份恢复对关闭过的事实和边是空操作

### 复核

- 修复前用隔离库复现：写入事实→导出→把该行 `valid_to` 置为未来→恢复同一快照，`RESTORE facts=0`、active facts=0；边同样 `RESTORE edges=0`、active edges=0；note 把 `deleted_at` 置为非空后恢复，active notes=0。三条都返回成功但没有 active 行。
- 根因在 `lib/store.mjs`：
  - `planImportNotes` 只查 `superseded_by IS NULL`，没有过滤 `deleted_at`。
  - `planImportFacts` 用原始 `relation` 查“行是否存在”，没有 canonical，也没有 `valid_to IS NULL AND deleted_at IS NULL`。
  - `planImportEdges` 用 `rel IN (raw, canonical)` 查存在性，没有 `valid_to IS NULL`。
- 插入侧 `insertSnapshotFacts` 已经按 `relation_canonical` 查 active 并带有效期/删除过滤；计划层先把行丢掉，插入侧没有机会执行。

### 修复

- `planImportNotes`：active 查重增加 `deleted_at IS NULL`；另保留一条按 `deleted_at` 精确匹配的历史查重，避免同一份带墓碑的备份重复恢复时插入第二行。
- `planImportFacts`：active 查重改为 `relation_canonical` + `valid_to IS NULL AND deleted_at IS NULL`；历史快照行用 canonical + `valid_to` 精确查重，既不挡恢复，也不在重复恢复时复制历史。
- `planImportEdges`：active 查重增加 `valid_to IS NULL`；历史边用 `valid_to` 精确查重。

### 回归

`test/review-4.9.38.test.mjs` 新增 5 例：关闭 fact 后恢复、关闭 edge 后恢复、tombstone note 后恢复、别名同 canonical 对象的 dry-run/apply、插入函数实际计数。修复前 5/5 失败，修复后 5/5 通过；另加同一备份二次恢复不重复的断言。

## M36（P3）`memory_import` 回报计划数而非写入数

### 复核

- 库内已有 `当前发布版本=1.0`，快照把同一对象写成别名 `当前版本`：计划层按原始关系名放行 1 条，插入层按 canonical 发现同对象后 `continue`，实际写入 0，但 apply 返回 `{facts: 1}`。
- `mergeSnapshot` 在 apply 前把 `stats.facts` 等字段赋成 plan 数组长度，插入函数不返回计数。

### 修复

- `insertSnapshotFacts` 返回实际插入行数；`insertSnapshotNotes`、`insertSnapshotChunks`、`insertSnapshotCandidates`、`insertSnapshotEdges` 同样返回实际插入数。
- `mergeSnapshot` 在事务返回后覆盖 `stats.notes/facts/chunks/edges/candidates`，apply 只报落地数；dry-run 仍报计划数，两者可比较。
- 计划层修好后，上述别名场景的 dry-run 和 apply 都返回 0；插入层的计数是第二道防线，防止计划与写入之间的竞态再次把计划数当成写入数。

## M37（P3）版本组 single 让版本号与 Release URL 无法共存

### 裁决

接受报告的事实，不把 `最新Release` 塞进 `版本` 组，也不新增 `来源` canonical 类别。按“版本事实只写一条、URL 进 note”收口。

- 现状：`版本` 是 single canonical，`当前发布版本`、`当前版本`、`最新Release` 共用一个 active 槽位。4.9.37 的 fact 86 被 fact 87 关闭，fact 87 又被 `forget`，最终只有 fact 88 存活，Release URL 只能在 note 2509 读到。
- 不选“新增 `来源` 类别”：P3 收益只是让 URL 成为可检索 fact，但会改变 canonical 分组、审计口径与检索回退规则，还要迁移既有 URL 行；当前 note 已承载 URL，收益不足以支撑一次 schema 语义扩张。
- 不选“让版本组 multi”：会破坏 M32 的核心约束，版本号与旧 Release 同时 active，检索会返回过期版本。
- 写入约定已固化到 `docs/RELEASE-CHECKLIST.md` 第 6 节与 `docs/RELATION-SCHEMA.md`：只写 `全息记忆 · 当前发布版本 · <版本>` 一条 active fact；Release URL、id、资产数和证据写 note。若未来确实要让 URL 可检索，先建独立 canonical 类别并补审计/检索回归。

## 影响与风险

- 不新增 schema，不迁移生产库；4.9.38 只改恢复计划与计数。
- 恢复历史行时仍保留原有 `valid_from/valid_to`，只补 active 行；不会把历史行改活。
- `planImportEdges` 仍沿用 `isNoiseEntity` 过滤，版本号形态的 object 不会恢复为边；这是既有实体质量策略，不是本轮的恢复回归。
- M35 的 P1 已关闭；M36 已关闭；M37 以流程规则关闭，不声称 schema 已支持 URL fact。
