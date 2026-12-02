# 4.9.7 完成报告：4.9.6 复核 OM-01～OM-06（2026-12-02）

## 结论

4.9.6 复核单的六项全部处理完：**OM-01/02/03/04/05 已修并有回归测试，OM-06 文档已统一**。基线 `d25f3cf`，版本升到 **4.9.7**，schema 仍为 23，不改生产库结构。Node 22.22.2 与 Node 24.22.3 各跑 **649/649** 全量测试，`npm run check` 全绿，黄金集 `recall=1`、`MRR=0.958`。

本轮不改变 4.9.6 的 ranked-first 检索契约；修的是项目识别、上下文预算、NUL 跨版本、CLI 迁移、产品回归门和文档口径。

## 一、复核单六项

| 编号 | 结论 | 改动 | 验收 |
|---|---|---|---|
| OM-01 P0 | 已修 | `hosts/shared/project-root.mjs` 新增项目身份探测；`hosts/mcp/bin.mjs` 改为 cwd 身份优先，过期 `OMNI_PROJECT_DIR` 忽略并记 stderr；`hosts/shared/boot.mjs` 始终注册 context/rules；`memory_context` 增加 `cwd`、`scope`、`scopeSource` 与「记忆范围」 | 实际 Codex 配置复现：cwd `D:\xiangmu\全息记忆`、env 仍指 `D:\xiangmu\game\萌宠成长记` 时，返回 `proj:全息记忆#30534c`、来源 `.omni-project 启动目录`，并打印忽略告警；MCP 测试 4/4 |
| OM-02 P0 | 已修 | 重写 `hosts/shared/context-tool.mjs` 预算：先扣固定段，命中区预留 `min(640, max(240, available*0.40))`；命中按完整行组装；`hits` 改为文本可见条数，新增 `hitsFound` | 同一复现：`length:1800,reportedHits:2,visibleHits:0` → `length:1237,hitsFound:2,visibleHits:2,hasFirst:true`；项目包定向 1/1 |
| OM-03 P1 | 已修 | 新增 `scripts/check-product-retrieval.mjs`，可分发中文样本，实际调用 `memory_write/search/context`，覆盖同名跨项目、精确 problemKey、事件日期、来源原文；接入 `npm run check`；新增负控测试 | 产品门输出 `cross-project first=5`、`problemKey first=5 expected=5`、`event date=2023-05-08`、`context hits=1/1 chars=1225`、`product-gate OK`；`--expect-mismatch` 负控非零退出并报 `deliberate wrong evidence` |
| OM-04 P1 | 已修 | CLI 新增 `omni export` / `omni import`，复用 `memory_export/import`，只写 `$OMNI_HOME/memory/backups` 下单个 `.json`；默认预览，`--apply` 才写入；`forget` 支持 `--scope` | `test/cli-backup-4.9.7.test.mjs` 双隔离 home 往返通过：预览 0 行、apply 2 行、重复 apply 仍 2 行，`scope/source/tombstone` 保留 |
| OM-05 P2 | 已修 | 新增 `lib/text.mjs`；`memory_write/amend` 拒绝 NUL，`memory_ingest` 替换为 `\uFFFD`；画像与检索读取旧行时取第一个 NUL 前的前缀；`test/property` 的任意文本不再注入 NUL，并单列拒绝断言 | Node 22.22.2（SQLite 3.51.2）与 Node 24.22.3（SQLite 3.54.1）NUL 定向均 14/14；两版全量各 649/649 |
| OM-06 P2 | 已修 | README/QUICKSTART 安装与验签统一用 Releases 的 `<tag>`，说明 `main` 是开发版；明确常驻 MCP/HTTP 默认启用离线语义，短进程 CLI 默认仅词法+哈希，需 `--semantic`；补 CLI 备份恢复段落；REFERENCE 同步 | `check-docs` 全绿；README/QUICKSTART 不再出现写死的 `v4.6.18`/`v4.1.1` 安装示例 |

## 二、关键证据

### 1. 实际 Codex 宿主（OM-01）

Codex 配置中曾把 `OMNI_PROJECT_DIR` 固定为 `D:\xiangmu\game\萌宠成长记`，而当前 thread 的 cwd 是 `D:\xiangmu\全息记忆`。修复后用实际仓库、实际环境变量重放：

```text
## 记忆范围
- proj:全息记忆#30534c · 来源：.omni-project 启动目录
[omni-mcp] ignored OMNI_PROJECT_DIR=D:\xiangmu\game\萌宠成长记; cwd belongs to D:\xiangmu\全息记忆
[omni-mcp] store C:\Users\Administrator\.dsh\memory\omni.db · project proj:全息记忆#30534c · source .omni-project 启动目录 · 30 tools
```

同时已移除 Codex `config.toml` 中 `[mcp_servers."omni-memory".env]` 的过期 `OMNI_PROJECT_DIR`；代码侧也保留“cwd 身份优先”的保护，避免其他宿主复制同样的全局配置时再次读错项目。

### 2. 上下文预算（OM-02）

```text
before: {"length":1800,"reportedHits":2,"visibleHits":0}
after:  {"length":1237,"reportedHits":2,"hitsFound":2,"visibleHits":2,"hasFirst":true}
```

### 3. 产品入口回归（OM-03）

```text
product-gate cross-project first=5 hits=7
product-gate problemKey first=5 expected=5
product-gate event date=2023-05-08 source=fixture/blue-launch
product-gate hydrated id=7 source=fixture/blue-contract.md
product-gate context hits=1/1 chars=1225 elapsed=32ms
product-gate sourceNote=7 gestures=ok
product-gate OK
```

负控：

```text
node scripts/check-product-retrieval.mjs --expect-mismatch
→ 非零退出，deliberate wrong evidence
```

### 4. CLI 双机往返（OM-04）

`test/cli-backup-4.9.7.test.mjs`：

- A home 写 1 条活跃 note、1 条后墓碑 note；`export --path roundtrip.json` 写入 `A/memory/backups/roundtrip.json`。
- 复制到 B 的 `memory/backups`；`import` 预览后 B 的 `notes` 表 0 行。
- `import --apply` 后 2 行；再次 `--apply` 仍 2 行。
- 两行 `scope='proj:demo#abc123'`、`source` 保留、墓碑 `deleted_at>0`。

### 5. NUL 跨版本（OM-05）

- Node 22.22.2 / SQLite 3.51.2：`npm test` 649/649。
- Node 24.22.3 / SQLite 3.54.1：`npm test` 649/649。
- `test/min-content-gate-4.6.17.test.mjs`：新写入 NUL 拒绝；直接插入旧 NUL 行后，`memory_profile` 两版都只看到 `ab`，磁盘 hex 仍为 `6162006364`。
- `test/property.test.mjs`：任意非 NUL 文本可安全写入与召回；显式 NUL 写入必须报 `NUL`。

### 6. 全量门禁

```text
Node 22.22.2  npm test        649/649 pass, duration 114254ms
Node 24.22.3  node --test    649/649 pass, duration 113570ms
npm run check                649 tests TAP, documentation consistent, product-gate OK
npm run bench:golden         recall=1, MRR=0.958, pass=true
retrieval-gate               session recall@10=0.7424 nDCG=0.5691; turn recall@10=0.5158
```

检索门与 4.9.6 复核基线 `0.7414/0.5703/0.5198` 属同一量级的 run-to-run 抖动；阈值门通过，未改检索参数。

## 三、设计契约

- **项目身份**：cwd 有 `.omni-project` / `.omni/project.json` 时以 cwd 为准；`OMNI_PROJECT_DIR` 只在 cwd 无身份时生效；都没有就 global，不猜目录名。
- **可见计数**：`memory_context.hits` 是文本中真正出现的命中数，`hitsFound` 是截断前召回数；两者不得混用。
- **NUL**：新写入拒绝，宿主任意载荷替换，历史行读取取前缀；公开输出不暴露 NUL 后的内容。
- **迁移**：导出/导入只认备份目录下的单文件名；默认预览，`--apply` 才写；保留 scope/source/墓碑。
- **门禁**：产品入口回归必须在干净检出、无 API key、无 LoCoMo 数据集时可跑；错配期望必须失败。

## 四、取舍与残余风险

- **`OMNI_PROJECT_DIR` 不再绝对优先**：固定项目宿主如果 cwd 也有另一个项目身份，会以 cwd 为准。这是为了避免一份全局 MCP 配置串项目；确实要固定项目时，用调用参数 `scope` / `cwd` 显式指定。
- **`memory_forget` 仍不允许跨项目写**：`scope` 只能是当前项目或 global；CLI 用 `--dir` 切到目标项目再遗忘，不放开跨项目墓碑权限。
- **4.9.7 未打 tag / Release**：按 `main` 安装用 `npm run setup:dev`，不是签名 Release；`setup` 的 release 验签路径仍只接受正式签名 tag。
- **Codex 配置改动需重启 Codex 生效**：代码侧已能忽略过期 env；移除配置是为了少一条告警。
- **旧备份若含 NUL**：导入保留原始字节，读取按前缀呈现；不把 NUL 后的内容送进画像或检索。

## 五、改动文件

新增：`lib/text.mjs`、`hosts/shared/project-root.mjs`、`scripts/check-product-retrieval.mjs`、`test/cli-backup-4.9.7.test.mjs`、`test/product-gate-negative.test.mjs`。

修改：`hosts/cli.mjs`、`hosts/mcp/bin.mjs`、`hosts/shared/boot.mjs`、`hosts/shared/context-tool.mjs`、`lib/profile.mjs`、`lib/search.mjs`、`lib/tool-definitions.mjs`、`test/mcp.test.mjs`、`test/min-content-gate-4.6.17.test.mjs`、`test/property.test.mjs`、`README.md`、`docs/QUICKSTART.md`、`docs/REFERENCE.md`、`docs/DESIGN.md`、`docs/CHANGELOG.md`、`package.json`、`package-lock.json`。

证据与复核单：`docs/REVIEW-4.9.6-2026-12-02.md`、本报告、`docs/全息记忆-4.9.7-发版汇总-2026-12-02.md`。
