# 4.8.1 完成报告（2026-11-29）

## 1. 问题

`omni-memory` 4.7.0～4.8.0 在 DeepSeek Harness（DSH）上整插件挂载失败：`fiberPhase: failed`，`memory_*` 工具 **0 个**注册，表现为“插件装了但完全没反应”。DSH 只给一行诊断：

```
include:memory-core | @local/omni-memory | fiberPhase: failed
diagnostic: unsupported JSON schema: schema.properties.indexedAt.type must be a single type string (type arrays are not supported)
```

## 2. 根因

工具 schema 里用了 JSON Schema 的 `type: [...]` 数组写法。DSH 的 schema 子集要求 `type` 是**单一类型字符串**，可空必须写 `oneOf: [{ type: X }, { type: 'null' }]`（且不支持 `anyOf`）。数组一说就抛，`apply()` 之前中止，所以连数据库迁移都跑完了却没有任何工具——这个组合最容易误判成数据问题。

三处：
- `lib/tool-definitions.mjs` → `project_status.output.schema.properties.indexedAt`
- `hosts/shared/context-tool.mjs` → `memory_context.output.schema.properties.project`
- `hosts/shared/context-tool.mjs` → `memory_context.output.schema.properties.update`

## 3. 改动

- 三处 `type: ['x','null']` 改 `oneOf: [{ type: 'x' }, { type: 'null' }]`；`additionalProperties` 放进 object 分支（语义比与 `oneOf` 平级更严谨）。
- 新增 `lib/schema-guard.mjs`：`findTypeArrays` / `assertSingleTypes` / `inspectToolDefinitions`，覆盖 `properties`、`oneOf`、`anyOf`、`items`、`additionalProperties`。
- `registerLocalTool` 在注册前跑 `inspectToolDefinitions`，命中即按“工具名 + 字段路径”告警——**只告警不抛错**，避免在容忍数组的宿主上把原本能用的插件打死。
- 新增 `test/schema-types.test.mjs`（5 条）：数组必须被拒且给出路径、oneOf/items/additionalProperties 递归、合法可空写法放行、按工具名汇总问题、**全仓源码扫描 `type: [` 必须为 0 处**。

## 4. 取舍

- **不做 schema 归一化改写**：不在运行时把数组“修好”再交给宿主，那会掩盖写法错误，下次换个地方又犯。宁可测试红。
- **不在注册时抛错**：DSH 会拒绝，其他宿主能接受；抛错等于用 DSH 的约束去惩罚豆包/CLI 用户。
- **不改任何工具语义**：参数、返回值、渲染都没动，旧库不需要迁移，schema 版本仍为 21。

## 5. 证据

```
621 tests / 621 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 110648.328
# 10k rows: seed=473ms p95=39.5ms max=41.4ms hitTotal=200 total=1337ms
# 100k rows: seed=5219ms p95=52.9ms max=54.6ms hitTotal=200 total=6461ms
# 1000-file cold 166ms · warm 126ms · budget 2000ms
```

- TAP 归档：`docs/evidence/4.8.1.json`（621 tests，tap bytes 139564）
- 包体：`docs/evidence/4.8.1-pack.json`（305 files / 21,646,937 B / unpacked 46,059,815 B）
- 全仓扫描：`type: [` 命中 0 处（测试守卫覆盖 `lib/ hosts/ scripts/ bench/ index.js`）

## 6. 验收清单

- [x] 三处 schema 不再出现类型数组；可空值用 `oneOf + null` 表达
- [x] 全仓源码扫描 0 处 `type: [`
- [x] 621/621 测试通过，含新增 5 条 schema 守卫用例
- [x] 工具数量与行为不变（30 个 MCP 工具、23 个 `memory_*`）
- [x] 旧库无需迁移（schema 21 不变）

## 7. 影响面

4.7.0 起所有版本都受影响，凡是在 DSH 里挂 `@local/omni-memory` 的都装不上工具；豆包 / CLI / MCP 路径不受影响（那些宿主不做这么严的 schema 校验），但同样会在注册时收到告警。
