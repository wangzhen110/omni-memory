# 全息记忆 4.9.37

发布日期：2026-12-11

4.9.37 是第十二轮审查整改版，关闭 M30、M31、M32、M33，并记录 M34 的成因；新增 schema 26，把 canonical 谓词从查询时归一推进到持久化与唯一约束。

## 修复

- **活动 canonical 三元组唯一（M30）**：`facts` 增加 `relation_canonical`，`edges` 增加 `rel_canonical`；新增活动 canonical 三元组部分唯一索引。写入、导入、恢复、实体合并与删除路径统一按 canonical 去重。迁移只关闭活动重复，已关闭的历史有效期区间原样保留。
- **canonical 关系登记（M31）**：`relations` 保留历史写法与用户自定义行，新增 `版本`、`位置`、`主机`、`凭据`、`属性`、`关联` 6 个 canonical 行，共 37 行；`apply-relation-schema` 不再覆盖用户自定义关系的 cardinality。
- **跨别名单值（M32）**：`版本` 组按 canonical single 失效旧值，`当前发布版本` 与 `当前版本` 不再同时 open；`位置`/`属性`/`关联` 等类别组按 multi 保留不同对象，具体谓词自身仍可 single。
- **commit 短缩写（M33）**：7–11 位纯字母十六进制归入 commit，排除 `defaced`、`effaced`、`acceded`、`cabbaged` 等真实英文词；更长缩写仍要求含数字或大小写混合。
- **实体合并冲突回退（验证期）**：`linkEntity` 在 canonical 唯一索引冲突时把别名行当作重复历史关闭，而不是让整个合并失败；合并后清理重复边/事实。

## 升级说明

- schema 25 → 26，首次打开会先写迁移备份。迁移会关闭活动重复，active facts/edges 计数会下降；历史行保留，不是数据丢失。
- 生产库迁移前必须备份；隔离副本演练中 active facts 32→24、active edges 32→24，relations 31→37。
- `版本` 组跨别名单值；`位置`/`属性`/`主机`/`凭据`/`关联` 是类别组，不做跨别名 single。
- 不改变检索、写入、网关和安装器的外部接口。

## 验证

- Node 24 与 Node 22 全量各 767/767；云主机 Node 22.23.4 结果见完成报告。
- 新增 schema 26 迁移、跨别名 single、类别组 multi、实体合并冲突、用户 cardinality 保留回归。
- 生产库：schema 26；facts 85（open 24）、edges 85（open 24）、relations 37（canonical 6）；`audit:layers --strict` 结果见完成报告。
- Windows/Linux/macOS 三平台包与签名边界见发版汇总。
