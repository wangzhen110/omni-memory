# 全息记忆 4.9.37 完成报告

日期：2026-12-11
基准：4.9.36（`532d515`）
源码提交：`6624bcc6f25033213607887cf8e0903b2b3bf9ff`
证据提交：`0f34084`（`docs/evidence/4.9.37.json` 的唯一一次提交）
正式发布：tag `v4.9.37` → `6624bcc`，Release id `477894792`，`https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.37`，13 个资产，`verify-release ok:true`
发布时 main：`11dc2be4d73cfab320842ea6f5c8825e4f98aa3c`；发布后文档与更新记录提交见仓库 HEAD

## 范围

第十二轮审查报告累计 56 条、已关闭 41 条、部分修 3 条（#7、#13、M17）、仍开放 9 条，P0/P1 为 0/0，真机定向测试 26/26。本轮新增 M30–M34。4.9.37 关闭 M30、M31、M32、M33，记录并解释 M34；不删除生产历史行，不把 `relations` 收缩为只有 6 个 canonical，也不把所有 canonical 都按 single 处理。

裁决要点：

- M30 成立：只对 active canonical 三元组去重；已有 `valid_to` 的历史有效期区间原样保留。
- M31 部分采用：`relations` 保留 31 个历史/自定义行，新增 6 个 canonical 行，共 37 行。
- M32 部分否决：`版本` 是真正的同义谓词组，跨别名按 single；`位置`、`属性`、`主机`、`凭据`、`关联` 是类别组，按 multi，具体谓词自身仍 single。
- M33 成立：7–11 位纯字母十六进制缩写归入 commit，并用小排除表排除 `defaced`、`effaced`、`acceded`、`cabbaged` 等真实英文词。
- M34 已解释：fact 84 的 `valid_to` 与 fact 85 的 `valid_from` 同为 `1796810101071`，是同一 raw relation 的 single 逻辑正常关闭，不是采集误差。

## 代码改动

- `lib/store.mjs`：`SCHEMA_VERSION = 26`；新增 `MIGRATIONS[26]`；`facts.relation_canonical`、`edges.rel_canonical`；4 个 active canonical 索引；迁移先回填 canonical 列、补 6 个 canonical relation 行、关闭 active 重复、再建唯一索引；历史关闭行不删。导入、快照恢复、restore、forget、实体合并后清理全部改为 canonical 口径。
- `lib/relation-schema.mjs`：新增 `RELATION_CANONICAL_CARDINALITIES` 与 `canonicalRelationCardinality()`；`版本=single`，`位置/主机/凭据/属性/关联=multi`。
- `lib/search.mjs`：新增 `relationGroupCardinality()`；精确关系行优先，别名默认 single，只有 canonical 名本身可返回类别组的 multi；`linkEntity` 合并遇 UNIQUE 冲突时把别名行当重复历史关闭，并在合并后清理重复。
- `lib/tool-definitions.mjs`：fact 写入计算 canonical 与组基数；single 关闭前先按 canonical 对象查同值，同对象直接 `deduped`；`current` 查询按组基数选择 `relation_canonical` 或精确 `relation`；边写入先查 active canonical 边并复用。
- `lib/fact-writeback.mjs`、`lib/store.mjs`：写回预检查、边校验、恢复计划统一使用 canonical；`planImportFacts` 在计划内按 active canonical 三元组去重。
- `lib/entity-quality.mjs`：新增 `COMMIT_SHORT_HEX_RE` 与 `COMMIT_WORD_EXCLUSIONS`；7–11 位纯字母十六进制且不在排除表时判为 commit；更长缩写仍要求含数字或大小写混合。
- `lib/layer-audit.mjs`：字典覆盖率只统计 facts/edges 中实际出现的 relation 名；新增 `registryRows`、`registryCanonicalRows`、`registryCanonicalNames`，避免 canonical 行让覆盖率必然命中。
- `scripts/apply-relation-schema.mjs`：显式补 6 个 canonical 行；保留用户已有 cardinality，不再把自定义 `multi` 覆盖成 `single`。
- 测试：新增 `test/review-4.9.37.test.mjs` 9 例；更新 `test/relation-schema-migration.test.mjs` 到 schema 26 与 6 个 canonical 行；更新 `test/entity-quality.test.mjs` 的短 commit 断言；修正 `test/review-4.9.9.test.mjs` 的 relations 行数口径。
- 文档：新增 `docs/REVIEW-CLOSURE-4.9.37-2026-12-11.md`、`docs/RELEASE-NOTES-4.9.37.md`；更新 `CHANGELOG`、`DESIGN`、`REFERENCE`、`RELATION-SCHEMA`、`OPEN-GAPS`；README 与 DESIGN 的测试数改为 767。

## 测试证据

归档 TAP：`docs/evidence/4.9.37-tap.txt`，160,351 bytes，sha256 `6dd4e1f931cb0e5d4e28adc827784c6dcf2cac84502c9fdf347e9b0dc8b4bb51`。

```text
767 tests / 767 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 607431.3746
single-process TAP run; not a sum of shards
# 10k rows: seed=625ms p95=10.2ms max=10.5ms hitTotal=200 total=902ms
# 100k rows: seed=8500ms p95=31.8ms max=32.1ms hitTotal=200 total=9360ms
# 1000-file cold 262ms · warm 225ms · budget 2000ms
```

定向组合：`test/review-4.9.37.test.mjs` + `test/review-4.9.9.test.mjs` + `test/gates-4.6.4.test.mjs` 共 25/25 通过；扩展回归 75/75 通过。

Windows Node 22.23.4 全量复跑：767 tests / 767 pass / 0 fail / 0 skipped，`duration_ms 35898.8921`，TAP 177,928 bytes，sha256 `685bcde101490343e04e89aacdcf064c7106dd0d10267e52e637a137f16dfc46`；归档 `docs/evidence/4.9.37-tap-node22.txt`。首次 Node22 运行在完成报告与生产证据落盘前启动，`check-docs normal mode` 因报告尚未生成而失败 1 条；文档落盘后复跑全绿。该失败是测试夹具时点问题，不是产品回归。

云主机 Node 22.23.4 全量：767 tests / 760 pass / 0 fail / 7 skipped，`duration_ms 115880.922686`，TAP sha256 `a4424eaa159417d4016e8048f1148a5ff6d0f9751bba13eb2298e027d756b2d7`。7 条为平台限定：Windows launcher 3、LoCoMo 数据 2、大小写路径 1、Windows ACL 1。

## 生产库

- 路径：`C:\Users\Administrator\.dsh\memory\omni.db`，schema 26；迁移前备份 `C:\Users\Administrator\.dsh\memory\backups\omni-before-4.9.37-20261211.db`，54,693,888 bytes，sha256 `2feec8cd0bb9ebd1d6f7eb911f896a58dc5f9c4cbab7faef60a8ee0ba724fd81`，`integrity_check=ok`，迁移前 schema 25。
- 审计快照：`docs/evidence/4.9.37-production.json`，在版本回写后重新生成，`generatedAt=2026-12-11T08:45:29.359Z`。
- 当前计数：notes 2510、notesActive 2459、facts 88（active 24）、edges 88（active 24）、relations 37（canonical 6）、entities 69、entity_aliases 9、candidates 1（pending 1）、semanticVectors 2483、bigrams 269789。
- active canonical 重复：facts 0 组、edges 0 组。迁移前唯一一组 active 重复是 fact 81/82 与 edge 81/82，均已在 `1796976400450` 关闭。
- 保留的历史：facts 与 edges 各 88 行未删除；迁移关闭 8 条 active 重复，回写新增 3 条版本行（86 被 single 关闭、87 被 forget 标记、88 为当前 active）；其余关闭行保留 `valid_to`，包括旧版本 4.8.1、4.9.22、4.9.29、4.9.30、4.9.36 与萌宠 v0.16.24、v0.16.27。
- 版本组 active 只剩 fact 88（`当前发布版本=4.9.37`）；fact 83（v4.9.36 URL）在回写时关闭，fact 84/85 的时间边界 `1796810101071` 原样保留。
- 类别组仍保留合法多值：`全息记忆||位置` 5 条、`全息记忆||属性` 3 条、`萌宠成长记||属性` 2 条、`全息记忆事件层||属性` 2 条。
- `audit:layers --strict` 生产库 exit 0；未登记边谓词 0，orphan edges 0。

## 三平台资产

- Windows：`OmniMemory-4.9.37-setup.exe`，40,120,096 bytes，sha256 `c272b48002d40b6d3caf4276248d06704b6dacf9136bd5bd59387199bc7e9508`。签名 `signed=true`、`verifiedStatus=Valid`，但自签测试根证书未受信任，`status=UnknownError`。
- Linux：`omni-memory_4.9.37_amd64.deb`，49,246,814 bytes，sha256 `83757c7d361a72f20a68493086d3024ae64e86e035442f69acafde2bf6be7858`。GPG 签名文件已生成，公钥未受信任。
- macOS：`OmniMemory-4.9.37-macos-arm64.pkg`，58,400,031 bytes，sha256 `039bb80b81ade5211138d58694fb3417a2413788fe8658554fa1792ddc292922`。CI run `48745447876` 成功，artifact `16500537860`；pkg 仍为 ad-hoc 签名，`pkgutil` 显示 `Status: no signature`。
- 12 个平台资产均已通过 GitHub uploads API 上传；加 manifest 共 13 个资产，`verify-release` 全部核对通过。

## 正式发布

- Release：`v4.9.37`，id `477894792`，`published_at=2026-12-11T08:43:07Z`，`draft=false`，`prerelease=false`，13 个资产（12 个平台文件 + `omni-update-manifest-v2.json`）。
- tag `v4.9.37` 指向 `6624bcc6f25033213607887cf8e0903b2b3bf9ff`；`verify-release --tag v4.9.37 --json` 返回 `ok:true`，`tagCommit` 与 `commit` 一致，`keyId=omni-ed25519-2026-01`，`keyFingerprint=76:f3:5c:2d:c5:d6:f7:7e:a8:4d:9b:03:26:c0:7f:fc:d5:94:70:50:8c:bf:c4:41:75:a5:59:c1:67:a9:10:f1`。
- manifest：`packageJsonSha256=11be12b8d30115cf5fc1d0e043036497f28058c1fcc3935522906a844bd389f4`，`launcherSha256=39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`（17,408 bytes），`issuedAt=2026-12-11T08:42:57.206Z`。
- Release API 快照：`docs/evidence/4.9.37-release-api.json`；verify 输出：`docs/evidence/4.9.37-verify-release.json`。
- macOS 构建 run `48745447876` success、artifact `16500537860`；release-verify run `48747357927` success。

## 本机部署

- 安装目录 `%LOCALAPPDATA%\Programs\OmniMemory\app` 已为 4.9.37。
- 7788 `/omni-memory/status` 返回 `version=4.9.37`、26 routes、0 失败、notes 2461、facts 24、semantic indexed 2483。
- 项目层检索 `4.9.37` 返回 12 total、前 5 条为 note 2510、note 2509、fact 88（当前发布版本）、fact 85（旧最终 main）与 fact 39；证据：`docs/evidence/4.9.37-7788-search.json`。
- `doctor` 返回 7 ok / 1 warn / 0 fail；唯一 warn 是 `OmniMemory7788` 计划任务不存在，服务以隐藏窗口手动启动，未创建新计划任务，也未把 warn 伪造成 ok。

## 门禁

- `npm run check` 在完成报告落盘后通过：767 tests、28 core tools / 30 MCP tools、26 routes、15 OpenAPI paths、32 ADRs、version 4.9.37。
- GitHub CI：`ci` run `48747880149`，head `efd3560`，`status=completed`、`conclusion=success`；五个 job 全部 success（Windows 22/24、Ubuntu 22/24、container）；`openssf-scorecard` run `48747880034` success；`release-verify` run `48747357927` success。
- `check-docs --release` 要求证据文件已提交、字节一致、历史只有一个提交，且证据提交后源码路径无变更；本报告与证据同批复用后复跑。
- README 767/767、DESIGN 文档版本与插件版本 4.9.37、最后更新 2026-12-11、NFR-10 767/767。
- CHANGELOG 增加 4.9.37 条目；RELATION-SCHEMA 更新 canonical 持久化、37 行、唯一索引、版本组 single/类别组 multi、apply 脚本保留自定义 cardinality、M33 7–11 位规则。

## 边界

- #8 store 单文件、#13 docs 体量、#15 lastSearchProfile、#16 launcher 双错误契约、#18 i18n、M8 归档 TAP shardCount、#7/M17 部分修不在本轮；不假装关闭。
- M31 的“relations 只留 6 个 canonical”方案否决：会丢失 `喜欢` 等用户自定义关系的 cardinality，也会把“类别”误当单一谓词。
- M32 的“所有 canonical 都按 single”方案否决：会关闭 `代码位置`/`仓库`/`接口手册`/`项目身份文件`/`最终main` 五条合法位置事实，以及三条不同属性事实。
- 迁移把 active facts/edges 从 32 降到 24，是语义收敛而不是数据丢失；61 条历史行全部保留。
- 生产库 `relations` 的 canonical 行让字典覆盖率不再天然为 1；审计报告同时给出字典覆盖与库内归一，避免用字典覆盖率代替真实归一率。
