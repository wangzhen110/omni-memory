# 全息记忆 4.12.0 发版说明

日期：2026-12-16

本版一次收口《全息记忆 - 项目调整方案 - 2026-12-16.md》的 4.10.0 / 4.11.0 / 4.12.0 三批改进。不新增 HTTP 路由，MCP 工具 30→31，schema 26→27。

## 重点

- **记忆-代码绑定（4.10）**：note 写入/修订绑定已索引的路径与符号，读取实时校验；源码变更/缺失标 `staleRefs` / `源码已变` 并默认乘 0.85 降权（`OMNI_STALE_PENALTY` 可调，0 只关降权）；回填脚本 `scripts/memory-refs.mjs --backfill` 默认 dry-run。
- **编译追踪与评测双轨（4.10）**：`memory_context` 传 `trace:true` 返回 `compileTrace`（预算用量、命中理由、丢弃数、耗时），不含正文、不缓存，默认输出不变；固定 50 题 + OpenAI 兼容 judge 脚本，未配置环境变量 exit 2 不造分，PUBLIC-QA 自建基线单列。
- **Skill 经验卡（4.11）**：零新工具，`memory_write` `subtype:'skill'` + 严格 `struct` 校验；`memory_search` 按 subtype 过滤，context 标 `【技能】`，amend 保留结构，复用走 `memory_solution_report`。
- **任务包 memory_task（4.11）**：`start|update|get`，`memory_context` 自动注入 `## 当前任务`（≤240 字），无任务时输出逐字节不变；CLI `omni task`、HTTP 工具桥、OpenAPI 描述同步。
- **工具注解与面板待复核（4.11 / 4.12）**：31 个工具带 `annotations` 与 `riskLevel` L0/L1/L2；面板修订弹窗走 CSRF 工具桥，`技能` / `源码已变` 徽章，`review=1` 筛争议或过期绑定。
- **文档**：新增 `docs/INDEX.md`、`docs/SKILL-FORMAT.md`、`docs/观察记录.md`；README/REFERENCE/COMPARISON/DESIGN 计数与口径同步。

## 升级

- schema 从 26 升到 27：新增 `notes.subtype`、`notes.struct_json`、`memory_refs`、`task_states`，只加不删，旧库迁移幂等，旧行 NULL 无行为变化。
- 直接覆盖安装后，`doctor` 与既有 7788 服务按原方式运行；无需手工回填（`scripts/memory-refs.mjs --backfill` 可选，先 dry-run）。

## 验证

- 新增 8 个定向测试文件，声明用例总数 793；全量测试、`npm run check`、`npm run bench:golden`、`npm run qa` 与生产库只读验证结果见 `docs/evidence/4.12.0*` 与完成报告。