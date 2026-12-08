# 全息记忆 4.9.33 完成报告

日期：2026-12-08
版本：4.9.33
基线：4.9.32（tag `v4.9.32`，commit `70fea3699277542aadd07712e5f0312741ea5a0d`）
状态：第八轮审查新增 M10–M17 八条已处理；存量六条继续观察；外部三项仍未闭合

## 1. 本轮结论

第八轮审查报告（4.9.31 基准，39 条累计、13 条开放）新增的 M10–M17 已按「复核事实、收益、风险、替代方案」逐条裁决。M13/M14/M15/M16/M12/M17 是局部低风险修，M10/M11 是同一件事的两面，本轮一起做；存量 #8/#13/#15/#16/#18/M8 继续观察。

- 关系层：schema 25 删除五个派生列；29 个谓词写法收敛为 5 个 canonical，未映射 0。
- 网关：错误响应只留固定串；流式响应中断改为 `res.destroy()`。
- 检索：contested 0.7 移到最终分；实体写入端过滤噪声。
- 工作树：58 MB 安装包与 `_temp/` 不再进入版本库。

## 2. 代码与数据变更

### M13/M14 网关

`scripts/http-gateway.mjs` 新增 `sendError()`。认证依赖失败 503、上游错误 502、顶层异常 500 都只返回固定错误串；`error.message` 只写 stderr。`headersSent` 后改为 `res.destroy()`；上游响应流也监听 `error`。`test/http-gateway.test.mjs` 新增 502 用例，断言响应体精确等于 `{ ok: false, error: 'upstream unavailable' }`，且不含 `ECONNREFUSED`、`127.0.0.1:1`、`connect `。

### M15 证据目录

`.gitignore` 增加：

```text
docs/evidence/**/dist/
docs/evidence/**/_temp/
*.pkg
```

`git check-ignore -v` 确认 `docs/evidence/macos-arm64/omni-memory/omni-memory/dist/OmniMemory-4.9.31-macos-arm64.pkg` 与 `docs/evidence/macos-arm64/_temp/mcp.json` 均命中；`git status` 不再出现该未跟踪目录。

### M16/M10 schema 25

`lib/store.mjs` 的 `MIGRATIONS[24]` 保留为历史建列步骤；新增 `MIGRATIONS[25]` 删除 `direction/subject_kind/object_kind/validity/description`。`migrate()` 中重复的 repair 块删除，避免每次启动把列加回来。`SCHEMA_VERSION = 25`。

`test/relation-schema-migration.test.mjs` 断言最终 `relations` 只有 `name/cardinality/aliases/updated_at`，并验证 alias 元数据可写。生产库副本（54,693,888 bytes，schema 24）迁移后 `schema=25`、`facts=76`，列集合与预期一致。

### M11 谓词归一

新增 `lib/relation-aliases.json`，5 个 canonical：版本、位置、主机、凭据、属性。生产库 29 个写法全部映射，其中版本 8、位置 4、主机 2、凭据 2、属性 13。`relations.aliases` 只存 durable canonical；`scripts/apply-relation-schema.mjs` 只 upsert `name/cardinality/aliases/updated_at`，默认 dry-run，不再写派生列。版本标签支持 `4.9.x Release` 与裸版本号模式。

`lib/layer-audit.mjs` 增加 `canonicalTotal/aliasCount/unmapped/byCanonical`，缺口文本改为「关系谓词未归一」。生产只读审计：`canonicalTotal=5`、`mapped=29`、`unmapped=0`。

### M12 争议降权

`lib/search.mjs` 删除两处融合前的 `candidate.score *= CONTESTED_SCORE_FACTOR`，在 `finalizeHits()` 统一按最终分应用。`test/contradict.test.mjs` 6 条通过，原「contested 低于清晰同侪」断言仍成立。

### M17 实体写入端

`lib/tool-definitions.mjs` 的 `insertFact()` 在写 `entities` 前调用 `isNoiseEntity(subject/object)`；facts 与 edges 仍保留。新增 `test/entity-write-filter.test.mjs`：写 `4.9.99` 与指令句，断言 facts 为 2、entities 不含噪声。生产库已有 53/68 历史噪声行不删，读路径过滤保留。

## 3. 测试与证据

Windows Node 24.23.0，`npm test` 单进程（`--test-concurrency=1`）：

```text
752 tests / 752 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 605507.3812
single-process TAP run; not a sum of shards
# 10k rows: seed=485ms p95=55.7ms max=56.8ms hitTotal=200 total=1714ms
# 100k rows: seed=5286ms p95=58.7ms max=60ms hitTotal=200 total=6546ms
# 1000-file cold 209ms · warm 170ms · budget 2000ms
```

Node 22.23.2 全量复跑：`752 tests / 752 pass / 0 fail / 0 cancelled / 0 skipped`，`duration_ms 548193.6807`。

TAP 证据：`docs/evidence/4.9.33.json`、`docs/evidence/4.9.33-tap.txt`。TAP sha256 `4a2342ef9edb03b38fc0a43d19d2998528f347c589d56c7c32d38dcbb53f4c5c`，157,218 bytes，绑定源码提交 `33e00ab206a32fda4cca2bbf89aaa042ec4b8cd1`。

定向回归：

- `test/http-gateway.test.mjs` + `test/http-gateway-oauth.test.mjs`：5 pass。
- `test/relation-schema-migration.test.mjs`：1 pass。
- `test/contradict.test.mjs`：6 pass。
- `test/entity-write-filter.test.mjs`：1 pass。
- `test/entity-quality.test.mjs`：6 pass。
- `test/layer-audit.test.mjs`：2 pass。

## 4. 验证边界

- 审查报告自己承认全量 741 条未跑完（实跑 4 文件 13 条）；本轮 752 条是本机实跑，不替报告补证。
- 云主机、LoCoMo、LongMemEval、macOS 真机、独立安全审计仍是 `docs/evidence` 的既有证据，不在本轮重跑。
- 网关 TLS 与真实反向代理链路未做端到端压测。
- M17 只阻止新增噪声；M10/M11 不重写历史 `facts/edges` 的 rel 值。
- 外部三项（真实用户/社区、律师审阅、公共受信任 Authenticode）仍未完成。

## 5. 发布与运行态

- 源码/文档收口提交：`33e00ab206a32fda4cca2bbf89aaa042ec4b8cd1`（`fix: close 4.9.33 review M10-M17`）。
- 证据/完成报告提交：本文件与 `docs/evidence/4.9.33.json`、`docs/evidence/4.9.33-tap.txt` 同一次提交；发布后回填 Release、CI、云主机。
- 生产库：当前 schema 24，安装 4.9.33 后由 v25 迁移删列；已在 54,693,888 bytes 副本上验证 facts 76 条不变。

