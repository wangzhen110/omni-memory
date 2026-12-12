# 关系与对象 schema

`facts` / `edges` 只记录 `subject`、`relation`、`object`，这不足以区分“版本谓词”和“文件路径”。4.9.31 起，`relations` 从单纯的基数表扩展为关系契约表；4.9.33 起，契约不再落库为派生列；4.9.37 起，canonical 谓词持久化到事实与边，并有活动三元组唯一索引兜底。

| 字段 | 来源 | 含义 |
|---|---|---|
| `name` | 表 | 关系名，主键 |
| `cardinality` | 表 | `single` / `multi`，沿用旧语义 |
| `aliases` | 表 | durable 谓词归一：历史写法指向的 canonical 名 |
| `direction` | `describeRelation()` 现算 | 目前为 `forward`；双向关系仍按正反两条边表达 |
| `subject_kind` | `describeRelation()` 现算 | `object`、`project-or-object` 或 `unknown` |
| `object_kind` | `describeRelation()` 现算 | `version`、`path-or-url`、`host`、`credential`、`value`、`object` 或 `unknown` |
| `validity` | `describeRelation()` 现算 | `current`、`history`、`interval` 或 `unknown` |
| `description` | `describeRelation()` 现算 | 该关系允许表达什么，不表达什么 |

v24 曾把后五列写进 `relations`，但它们全部由关系名和一条正则决定，且没有 `classified_at`/规则集 hash。4.9.33 的 schema 25 直接删除这五列，避免规则变更后留下无人发现的陈旧分类；读取方统一调用 `describeRelation()`。

## 分类

| 类别 | 典型关系 | 方向 | 有效期 | 对象类型 |
|---|---|---|---|---|
| version | 当前发布版本、`currentVersion`、Release | forward | history | version |
| location | 代码位置、仓库、接口手册 | forward | current | path-or-url |
| host | 主机名、7788 运行启动器 | forward | history | host |
| credential | AppID、令牌、密钥元数据 | forward | history | credential |
| attribute | 状态、方式、职责、口径 | forward | history | value |
| relation | 指向、依赖、包含、使用 | forward | interval | object |

未命中规则的关系名不会失效，只会标记为 `unclassified`，并在 `audit:layers` 的缺口里列出。

## 谓词归一

`lib/relation-aliases.json` 把生产库的历史写法收敛为 canonical 谓词：

| canonical | 生产库写法数 | 例子 |
|---|---:|---|
| 版本 | 9 | 当前发布版本、当前生产版本、`version`、`4.9.30 Release`、最新Release |
| 位置 | 5 | 仓库、代码位置、接口手册、最终main |
| 主机 | 2 | 7788运行启动器、主机名 |
| 凭据 | 2 | 微信小游戏 AppID、qaReset令牌 |
| 属性 | 13 | CLI作用域、默认检索模式、检索闸门阈值 |
| 关联 | 8 | 指向、依赖、包含、使用等对象关系 |

合计 6 个 canonical、39 条历史写法。生产库当前 31 个活跃写法全部命中映射，「关联」组 8 条尚无命中；这是死配置，不是错误映射，审计会显式列出。这里的 31/31 是**字典覆盖率**，不等于库内 `edges.rel` 已经有 31 行归一；两个指标在 4.9.36 起分开报告。

版本标签还会被模式匹配：`4.9.33 Release` 与裸 `4.9.33` 都归入「版本」，后续发版不需要改别名文件。未知名称原样保留，不会被强行归类。

`npm run audit:layers` 同时报定义数、命中数、字典覆盖率与库内归一率，不再拿「已分类 %」或单一 canonical 数冒充归一化：

```text
- 谓词归一：定义 6 个 canonical，命中 5 个，零命中 1 个（关联）
- 字典覆盖：31 个写法中 31 个历史写法已登记，0 个未登记；这是名字是否在字典中，不代表库内值已归一
- 库内归一：edges.rel 为 canonical 0/80（0.0%），历史别名 80 行，未登记 0 行
- 版本：9 个写法
- 位置：5 个写法
```

`字典覆盖` 的 `mapped` 只回答“名字在不在字典里”；`库内归一` 才回答“库里实际存了多少 canonical 行”。4.9.36 的生产库快照是 0/80 canonical、80 行历史别名、0 行未登记；只有 `未登记` 会让 `--strict` 非零退出，历史别名会随着新写入或后续回填逐步迁移。

## 版本事实的写入约定

`版本` 是 single canonical，`当前发布版本`、`当前版本`、`最新Release` 共用一个 active 槽位。发版回写只写一条 active 事实：

```text
全息记忆 · 当前发布版本 · <版本>
```

Release URL、id、资产数和测试证据写进发布 note，不另写 `最新Release` fact。4.9.37 的教训是后写的 URL fact 会关闭版本号 fact，随后又因 single 被 `forget`，最终没有 active URL fact；把 URL 塞进 `版本` 组不能同时保留两个对象。若未来要让 URL 成为可检索事实，应先新增独立 canonical 类别并补审计/检索回归，不能复用 `版本`（M37，4.9.38 裁决）。


## 生效方式

```bash
npm run classify:relations          # dry-run，列出关系名、canonical、是否映射
npm run classify:relations -- --apply
```

脚本只 upsert `relations(name, cardinality, aliases, updated_at)`，不写派生列，不重写 `facts` 或 `edges`。4.9.37 起额外补 6 个 canonical 行，并对历史/自定义行保留原有 cardinality，不再把用户设置的 `multi` 覆盖成 `single`。每一行都写入 canonical，包括 canonical 自身，因此 `aliases IS NULL` 只表示“尚未归一”，不再表示“已是 canonical”。4.9.35 已在生产库执行一次 `--apply`，31/31 行非空；4.9.37 后为 37 行（31 历史/自定义 + 6 canonical）。schema 24 升 25 时迁移会删除 v24 的五个派生列。

4.9.37 起，`facts.relation_canonical` 与 `edges.rel_canonical` 由写入与迁移回填；`版本` 组按 canonical single 处理，`位置`/`属性`/`主机`/`凭据`/`关联` 为类别组、按 multi 处理。活动 canonical 三元组由 `facts_active_canonical_triple` 与 `edges_active_canonical_triple` 两个部分唯一索引兜底；迁移只关闭活动重复，已关闭的历史有效期区间保留。若后续审计再提出“所有 canonical 都按 single”，应以本节裁决为准：那会误关 `代码位置`、`仓库`、`接口手册`、`项目身份文件`、`最终main` 等合法位置事实，以及不同属性事实。

4.9.35 起，新的 `edges.rel` 在写入点归一为 canonical，`facts.relation` 仍保留用户原写法；图检索按别名组回查事实，恢复与失效路径同时兼容历史写法与 canonical。4.9.36 起，恢复计划同时按历史写法与 canonical 查重，并在计划内按 canonical 三元组去重，避免旧快照带回重复边。`npm run audit:layers -- --strict` 在仍有未登记谓词时非零退出，把“归一”从一次性回填变成写入期不变量。

## 对象类型与噪声

`entities.kind` 由 `npm run classify:entities -- --apply` 写入，只用于审计；读路径用 `lib/entity-quality.mjs` 的分类结果过滤图谱种子。版本号、Release id、Git commit hash、URL、路径、长句仍保留在 `entities` 里，不删历史事实。4.9.37 起，7–11 位纯字母十六进制缩写归入 commit，并用 `defaced`、`effaced`、`acceded`、`cabbaged` 小排除表挡住真实英文词；更长缩写仍要求含数字或大小写混合。

## 边界

- 这不是完整本体：没有 OWL 推理、传递闭包或自动关系抽取。
- 关系实例仍由 `memory_write` 的显式 fact 产生；shadow 提取只生成候选，不自动晋升。
- 多租户/权限不在这一层；`scope` 仍是软隔离，不是安全边界。
