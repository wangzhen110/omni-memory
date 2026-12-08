# 关系与对象 schema

`facts` / `edges` 只记录 `subject`、`relation`、`object`，这不足以区分“版本谓词”和“文件路径”。4.9.31 起，`relations` 从单纯的基数表扩展为关系契约表：

| 列 | 含义 |
|---|---|
| `name` | 关系名，主键 |
| `cardinality` | `single` / `multi`，沿用旧语义 |
| `direction` | 目前默认 `forward`；双向关系仍按正反两条边表达 |
| `subject_kind` | `object`、`project-or-object` 或 `unknown` |
| `object_kind` | `version`、`path-or-url`、`host`、`credential`、`value`、`object` 或 `unknown` |
| `validity` | `current`、`history`、`interval` 或 `unknown` |
| `description` | 该关系允许表达什么，不表达什么 |

## 分类

| 类别 | 典型关系 | 方向 | 有效期 | 对象类型 |
|---|---|---|---|---|
| version | 当前发布版本、`currentVersion`、Release | forward | history | version |
| location | 代码位置、仓库、接口手册 | forward | current | path-or-url |
| host | 主机名、7788 运行启动器 | forward | history | host |
| credential | AppID、令牌、密钥元数据 | forward | history | credential |
| attribute | 状态、方式、职责、口径 | forward | history | value |
| relation | 指向、依赖、包含、使用 | forward | interval | object |

未命中规则的关系名不会失效，只会标记为 `unclassified`，并在 `audit:layers` 的缺口里列出。4.9.31 生产库 29/29 关系名已分类；新增未知关系仍按此规则保留。

## 生效方式

```bash
npm run classify:relations          # dry-run，列出 29 个关系名及推断
npm run classify:relations -- --apply
```

脚本只更新 `relations` 的元数据，不重写 `facts` 或 `edges`，也不改已有 `cardinality`。数据库 schema 从 23 升到 24，新增列由迁移自动补齐。

## 对象类型与噪声

`entities.kind` 由 `npm run classify:entities -- --apply` 写入，只用于审计；读路径用 `lib/entity-quality.mjs` 的分类结果过滤图谱种子。版本号、URL、路径、长句仍保留在 `entities` 里，不删历史事实。

## 边界

- 这不是完整本体：没有 OWL 推理、传递闭包或自动关系抽取。
- 关系实例仍由 `memory_write` 的显式 fact 产生；shadow 提取只生成候选，不自动晋升。
- 多租户/权限不在这一层；`scope` 仍是软隔离，不是安全边界。
