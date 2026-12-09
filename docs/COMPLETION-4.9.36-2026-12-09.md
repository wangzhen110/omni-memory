# 全息记忆 4.9.36 完成报告

日期：2026-12-09
基准：4.9.35（`e6501a7`）
源码提交：`8e050257fe60374a6a69734a1cbceaa5f6a7c6b8`
证据提交：`07a7358`（`docs/evidence/4.9.36.json` 的唯一一次提交）

## 范围

第十一轮审查报告统计 51 条累计、37 条已关闭、3 条部分修（#7、#13、M17）、8 条开放、P0/P1 为 0/0，新增 M26（P2）、M27（P3）、M28（记录）、M29（P3）。4.9.36 关闭 M26、M27、M29，按 M28 改掉生产库快照与回归数字的采集方式；不新增 schema 迁移，不重写历史事实，不删除生产数据。

## 代码改动

- `lib/store.mjs`：`planImportEdges` 从 `rel = ?` 改为 `rel IN (?, ?)`，同时匹配历史原写法与 canonical；计划入口统一存 canonical，并用 `Set` 按 canonical 三元组 + scope 去重；`insertSnapshotEdges` 保持写入前 canonical 化。库内已有 canonical 边时，毫秒级备份恢复不再追加同一三元组。
- `lib/entity-quality.mjs`：新增 `COMMIT_FULL_RE`、`COMMIT_ABBREV_RE`、`COMMIT_PLACEHOLDERS` 与 `isCommitHash()`，替换 `^[0-9a-f]{7,40}$` 的宽匹配。40 位全号保持宽匹配；7–39 位缩写必须含数字、大小写混合，或为 `deadbeef` 占位符；Release id 与版本号优先级不变。
- `lib/relation-schema.mjs`：新增 `isCanonicalRelationName()`，供审计区分字典 canonical 与历史别名。
- `lib/layer-audit.mjs`：新增 `edgeTotal`、`edgeCanonicalRows`、`edgeAliasRows`、`edgeUnknownRows`、`edgeCanonicalRatio`，渲染分开输出“字典覆盖”和“库内归一”；`--strict` 对未登记边谓词非零退出，历史别名不会因尚未迁移被误判。
- `lib/search.mjs`：`finalizeHits` 改为每个结果集读取一次 `currentPackageVersion()`，把结果传入 `staleVersionIn(hit.text, currentVersion)`；不再每命中一次重读 `package.json`。该问题在 4.9.35 同环境同样可复现，不是 4.9.36 引入，但会在慢文件系统上放大检索延迟。
- 测试：`test/backup-edge.test.mjs` 新增“库内 canonical + 历史快照不重复”和“同一快照两套写法折叠”两例；`test/entity-quality.test.mjs` 增加 `defaced`/`effaced`/`acceded` 反例；`test/layer-audit.test.mjs` 增加边级指标断言并更新 strict 文案。
- 文档：新增 `docs/REVIEW-CLOSURE-4.9.36-2026-12-09.md`、`docs/RELEASE-NOTES-4.9.36.md`；`docs/CHANGELOG.md` 增加 4.9.36 条目；`docs/RELATION-SCHEMA.md` 增加字典覆盖率/库内归一率区分、M26 恢复去重、M27 commit 规则；`README.md` 三处 756→758；`docs/DESIGN.md` 文档/插件版本 4.9.36、NFR-10 758/758，并补 4.9.36 不新增 schema 说明。
- 版本：`package.json`、`package-lock.json` 顶层与根包均为 4.9.36；schema 保持 25。

## 测试证据

归档 TAP：`docs/evidence/4.9.36-tap.txt`，158,114 bytes，sha256 `e805205123f9273f7c05aa8799e4454c0e24daa75d63c00dadb9aa3daa193950`。

```text
758 tests / 758 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 597996.0514
single-process TAP run; not a sum of shards
# 10k rows: seed=904ms p95=11.1ms max=11.6ms hitTotal=200 total=1209ms
# 100k rows: seed=9963ms p95=35.2ms max=40.5ms hitTotal=200 total=10797ms
# 1000-file cold 188ms · warm 149ms · budget 2000ms
```

定向回归：`entity-quality`、`entity-write-filter`、`backup-edge`、`layer-audit`、`fact-writeback` 共 26/26 通过；`duration_ms` 与逐文件 `# tests` 行直接取自 `node --test` 输出，不再手抄汇总。

Node 22 全量：758 tests / 758 pass / 0 fail / 0 cancelled / 0 skipped，`duration_ms 520528.3119`，TAP sha256 `f8d946a8f9d9419439e17c58e6fe3f2126ba88b3cbc9f30ac66c89f9131d1dea`。

云主机 Node 22.23.4 全量：758 tests / 751 pass / 0 fail / 7 skipped，`duration_ms 155432.203437`。7 条为平台限定：Windows launcher 3、LoCoMo 数据 2、大小写路径 1、Windows ACL 1。

## 生产库

- 路径：`C:\Users\Administrator\.dsh\memory\omni.db`，schema 25，54,693,888 bytes。
- 审计快照：`docs/evidence/4.9.36-production.json`，38,052 bytes，`generatedAt=2026-12-09T09:05:34.118Z`。
- 当前计数：notes 2505（active 2454）、facts 80（active 32）、candidates 1（pending 1）、events 2455、entities 69、entity_aliases 9、relations 31、edges 80（active 32）、vectors 2537、semanticVectors 2490、bigrams 269559、codeSymbols 2581、codeEdges 2405、contestedNotes 200。
- 关系字典：`total=31`、`known=31`、`unclassified=0`、`coverage=1`、`unmapped=0`、`canonicalTotal=6`、`canonicalHitTotal=5`、`zeroHitCanonicals=["关联"]`。
- 边级归一：`edgeTotal=80`、`edgeCanonicalRows=0`、`edgeAliasRows=80`、`edgeUnknownRows=0`、`edgeCanonicalRatio=0`。库内 80 条边仍全部是历史别名写法，本轮不迁移；M29 现在把这个事实直接量出来，而不是用字典覆盖率代替库内归一率。
- `audit:layers --strict` 生产库 exit 0；未登记边谓词 0。

## 门禁

- `npm run check` 通过：758 tests、28 core tools / 30 MCP tools、26 routes、15 OpenAPI paths、32 ADRs、version 4.9.36。
- `check-docs --release` 在干净 HEAD 上复跑；证据文件已提交、字节一致、历史只有一个提交，证据提交后源码路径无变更。
- README 758/758、DESIGN 文档版本与插件版本 4.9.36、最后更新 2026-12-09、NFR-10 758/758。
- CHANGELOG 增加 4.9.36 条目；RELATION-SCHEMA 更新为字典覆盖率和库内归一率分开、M26 恢复去重、M27 commit 规则、边级指标与 strict 语义。

## 三平台资产

- Windows：`OmniMemory-4.9.36-setup.exe`，40,112,960 bytes，sha256 `e2fe810798c5c024c3ade08038a03307f134c12a2737496ee0a2c4432dd23ab4`。签名 `signed=true`、`verifiedStatus=Valid`，但自签测试根证书未受信任，`status=UnknownError`，未伪造成 `Valid`。
- Linux：`omni-memory_4.9.36_amd64.deb`，50,240,768 bytes，sha256 `9fd4cec83e815f0e5f1f794ef3221a9bfbf220e709815a9a96a6e0a5680ae029`。GPG `Good signature`，公钥未受信任。
- macOS：`OmniMemory-4.9.36-macos-arm64.pkg`，58,395,192 bytes，sha256 `baac77903dd4aab8f53f9a6d9579a864cdb20c848bb4f4962005bdbb10ce4ddd`。CI run `48265526121` 成功，artifact `16265297494`；pkg 仍为 ad-hoc 签名，`pkgutil` 显示 `Status: no signature`。

## 发布与部署验证

- GitHub Release：`v4.9.36`，id `474929502`，`published_at=2026-12-09T09:19:32Z`，13 个资产；`verify-release` 返回 `ok:true`，tag 与 signed commit 均为 `8e050257fe60374a6a69734a1cbceaa5f6a7c6b8`，manifest schema `omni-update-manifest-v2`，launcher sha256 匹配。
- 本机安装目录 `%LOCALAPPDATA%\Programs\OmniMemory\app` 已同步为 4.9.36；7788 `/status` 返回 `version=4.9.36`、26 routes、notes 2456、facts 32、semantic indexed 2490；`doctor` 7 ok / 1 warn / 0 fail。
- 唯一 warn 是 `OmniMemory7788` 计划任务不存在；该服务此前由手动启动，4.9.35 起即如此。本轮没有改用户启动方式，也没有创建新计划任务，未把 warn 伪造成 ok。
- Release API 快照：`docs/evidence/4.9.36-release-api.json`；验签输出：`docs/evidence/4.9.36-verify-release.json`；7788 状态、doctor、检索证据：`docs/evidence/4.9.36-7788-*.json`。

## 边界

- #8 store 单文件、#13 docs 体量、#15 lastSearchProfile、#16 launcher 双错误契约、#18 i18n、M8 归档 TAP shardCount、#7/M17 部分修未纳入本轮；不在 4.9.36 里假装关闭。
- M26 只把计划入口转 canonical、不查两种写法，会让旧历史快照仍重复；M27 维护十六进制英文词黑名单永远补不全；M29 只把 `mapped` 改名不能回答库内实际归一行数；M28 只补一个“正确数字”而不改采集方式，下次仍会手抄出错。以上替代方案均否决。
- 生产库 facts open 报告时点 33、复核时点 32，当前查询 32；差异按不同采集时点记录，不再追查单一“正确值”。
- `relations` 表与 `edges` 关系层保留；整体退休的迁移成本高于收益，本轮不扩大范围。
