# 全息记忆 4.9.19 整改独立复核（主题：门禁与回归）

复核日期 2026-12-04。主审汇编 architecture-reviewer、code-engineer-reviewer、qa-reviewer 三路独立复核结果。复核对象：[4.9.19 完成报告](COMPLETION-4.9.19-2026-12-04.md) 对 [4.9.18 独立复核](REVIEW-4.9.18-2026-12-04.md) 16 条裁决的落地。去重 2 组（干净检出缺口两路命中、链接扫描缺口两路命中），冲突仲裁 1 组（R-05 标注完整性，以证据更具体者为准）。

## 结论

**上轮最严重的问题 R-01「CI 必红」真修复。** 哈希比对已置于 releaseGate 内，普通模式实跑 exit 0，QA 线独立核对 TAP/evidence 哈希、字节、mtime、逐字引用全部一致。本轮 4 条 P1 中 3 条真闭环（R-01、R-02、R-17），1 条部分修复（R-03）。

**但本轮新引入 1 条 P1 功能回归**：MCP 批量 JSON-RPC 请求被共享读体层的 strict 对象校验拒绝，`server.mjs:184` 的 batch 分支成死代码，与 DESIGN「MCP 批量 4MB」和完成报告「批量需要」直接冲突。

**另有 1 条既存 P1 决定本轮加固是否生效**：`check:release` 全仓无调用方、CI 不跑 release gate。R-06/R-11/R-12 补的四条 release 门禁本轮实跑全绿，但发布链没有步骤真正调用它们。

- 本轮发现：P0 0、**P1 2**（1 新引入、1 既存）、P2 9、P3 4、待验证/引用留证 2。
- 发布契约（版本、manifest、验签、tag、exports）三路实测一致，发布物本身未发现不一致。

## 基线与范围

- `package.json` 版本 4.9.19；HEAD `4604695`（docs 提交）；代码提交 `27f6970`；tag `v4.9.19` → `27f69706aef4789cc70a2015d5bbf6698c833f3b`；代码/测试/脚本工作树干净。
- `.test-results.tap` 161165 字节，mtime `2026-12-04 08:45:02 +0800`；evidence `4.9.19.json` 记 `tapSha256=9037eb8e…`、`commitSha=27f6970`、695/695。QA 线 `sha256sum` 复算一致，mtime 与 `capturedAt` 对齐。
- 三路均只读：未改项目文件、未跑 `npm test`、未碰真实 `.db`。架构/QA 线实跑了 `check-docs.mjs` 普通与 `--release` 模式、`check-test-results.mjs`、`npm pack --dry-run`（均只读）。

## 16 条裁决核对总表

| 编号 | 级别 | 完成报告裁决 | 复核结论 | 本轮编号 |
| --- | --- | --- | --- | --- |
| R-01 | P1 | 修 | **真修复**；普通 CI 不再绑定冻结哈希 | — |
| R-02 | P1 | 修 | **真修复**；5 条早期 exec 全入 try，无重复/漏关 | — |
| R-03 | P1 | 修 | **部分修复**：五处日键统一，但边界与断言缺口 | N-01、P-01 |
| R-04 | P2 | 修 | **真修复**；`derivedLastError` 有界且字段分离 | — |
| R-05 | P2 | 标注 | **部分修复**：4.9.17 标注属实，4.9.18 同类问题未标注 | P-02 |
| R-06 | P2 | 修 | **部分修复**：漏 `.omni-project`，证据锚自身可变 | P-03、P-04 |
| R-07 | P2 | 修 | **部分修复**：4 断链已消，AUDIT-CHECKLIST 被误排除 | P-05 |
| R-08 | P2 | 修文档 | 真修复 | — |
| R-09 | P2 | 并入 R-03 | 已并入 | — |
| R-10 | P2 | 修 | **真修复**；报告「no such table 仍忽略」措辞偏强 | P3-01 |
| R-11 | P2 | 修 | **真修复**；工作树检查实跑通过 | — |
| R-12 | P2 | 修 | **真修复**（静态路径确定；无 .git 未实跑） | — |
| R-13 | P2 | 修 | **部分修复 + 引入新问题**：隔离文件孤儿、窄竞态 | N-02、N-03 |
| R-14 | P2 | 修 | **真修复** | — |
| R-15 | P2 | 修 | **真修复**（声明范围内）；范围外仍有同步命令 | P-06 |
| R-16 | P2 | 修 | **部分修复 + 引入 P1 回归**：MCP batch 被拒、文档矛盾 | **N-04（P1）**、P-07 |
| R-17 | P1 | 修 | **真修复**；5 类路径样本同判，普通文本无误命中 | P3-02 |

## P1 明细

### N-04（P1，新引入）MCP 批量 JSON-RPC 请求被拒绝

**影响面**：`lib/http-body.mjs`、`hosts/http/server.mjs`、`test/http-security.test.mjs`、`docs/DESIGN.md` 6.26/6.27、CHANGELOG 与完成报告措辞。

**证据**：`lib/http-body.mjs:82-85` 的 strict 校验 `if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw httpBodyError('body_invalid_object', ...)`；`hosts/http/server.mjs:167` 传 `{strict:true, allowMissing:false}`，`:169-175` 把 invalidObject 映射为 `-32600`，`:184` `const batch = Array.isArray(payload)` 成为死分支。架构线只读实测：单对象 OK，数组 → `THROW body_invalid_object 400`。`DESIGN.md:660/674` 明确「MCP 批量 4MB」，完成报告 `:103` 的理由也是「批量需要」。

**裁决差异**：完成报告 `:35` 称 R-16「修」，实际是修了读取器却砍掉了批量能力。

**建议改法**：给 `readJsonBody` 增加显式 `allowArray` 选项仅用于 MCP（保留 4MB/413/strict 错误语义），或对 MCP 用 `readBodyText` + `JSON.parse` 后复用同一错误映射；补 batch 回归。

**验收**：POST `/mcp` 传 2 条 JSON-RPC 数组返回 2 条 reply；>4MB 仍 413/-32600；非法 JSON 仍 -32700。

### E2（P1，既存）`check:release` 无调用方，release 加固不接入发布链

**影响面**：`.github/workflows/`、发布脚本、`package.json:63`、`docs/DESIGN.md:654`。

**证据**：`package.json:63` 仅定义 `check:release`；架构线 `grep -rn "check:release\|OMNI_RELEASE_GATE\|--release" --include=*.mjs --include=*.yml --include=*.json .` 除自身外无调用方；`.github/workflows` 仅 `ci.yml`，`:30-37` 步骤为 `npm test` → `check-test-results` → `npm run check` → `bench:golden`，无 release gate。R-06/R-11/R-12 补的四条门禁本轮实跑全绿，但没有发布步骤调用它们。

**裁决差异**：非本轮引入，但决定本轮三项 P2 加固是否生效。DESIGN `:654` 明确 PR 不预交证据，所以不能简单塞进 PR CI。

**建议改法**：在 tag/release 发布动作中把 `npm run check:release` 设为必需步骤，失败即阻断 Release。

**验收**：人为制造源码变更后打 tag，发布流程必须失败且无 manifest 上传。

## P2 明细

| 编号 | 问题与证据 | 建议改法 / 验收 |
| --- | --- | --- |
| N-01（新引入） | R-03 边界：`lib/time-range.mjs:20-25` `MIN_MS=Date.UTC(1900,0,1)`/`MAX_MS=Date.UTC(2200,0,1)`，`:44-47` `localMs` 用本地零点再过 plausible。代码线实测 TZ=Asia/Shanghai 下 `parseEventAt('1900-01-01')` 抛错；TZ=EST5EDT 下 `normalizeTimeRange({to:'2199-12-31'}).toMs=null`，有界窗口静默变开放。 | MIN/MAX 按本地日各放宽 1 天或改按本地日历判定；补 UTC+8/UTC-5 双时区边界测试。验收：两时区下 1900-01-01 可解析、2199-12-31 不为 null。 |
| N-02（新引入） | R-13：`scripts/daily-sync.mjs:166` 生成 `.stale-${pid}-${uuid}`，`:167` rename 后 `:168-180` 才 stat/读 owner/unlink；全仓 grep 无任何 `.stale-*` 清理路径。进程在 rename 与 unlink 之间被 kill 会永久残留。 | acquire 入口按前缀扫描并清理超过 30min 的隔离文件，或改固定隔离名。验收：rename 后 kill，下次 acquire 无残留。 |
| N-03（新引入，潜在） | R-13 还原窄竞态：`:167-172` 若被 rename 的是新 owner B 的 fresh 锁，mtime 判定新鲜后 rename 回 `:171` 才返回；`:227-239` release 读不到被隔离锁时直接 unlink（无效）并清 token。交织后锁文件回到路径但 B token 已清，下次 updater 白等 30min TTL。另 `:176` 只比 pid 未比 token。 | 还原前复查锁内容 token；release 在 ENOENT 时不立即清 token。验收：构造交织确认锁最终被删除。【静态推导，未实跑竞态】 |
| P-01 | R-03 断言缺口：实现改到 `lib/tool-definitions.mjs:1641,1644,1646,756-757,828-829`，但全仓测试对 `entries[].date`/`validFrom`/`rangeOut` 仅命中 `review-4.9.19.test.mjs:21` 的 `describeTimeRange`；`:12-43` 只测 `timeGroupKey`/`localDateKey`。UTC 回退不会被任何测试抓到。 | 增 1 例 `memory_timeline` 与 `memory_search` range 的东八区 01:00 集成断言。验收：把 `:1641` 改回 `toISOString` 该用例必须变红。 |
| P-02 | R-05 更正不完整：4.9.17 已标 `tapArchived:false`，但 4.9.18 的 TAP 同样被 4.9.19 覆盖、无归档，`4.9.18.json:4` 仍有 tapSha256 却无 `tapArchived`/`verification`；`evidence/README.md:16` 称「4.9.18 onward keep a verifiable TAP hash」与事实冲突。 | 4.9.18.json 补两项标注；README 改为「当前版本 4.9.19 可复核」。验收：三份 evidence 与 README 口径自洽。**仲裁说明**：架构线记「真修复」，QA 线证据更具体，按后者判部分修复。 |
| P-03 | R-06：`check-docs.mjs:277-280` sourcePaths 无 `.omni-project`，但 `package.json:86` 明确打包它，`lib/store.mjs:230` 与 `hosts/shared/project-root.mjs:25` 都把它列为项目身份文件——属运行期配置，不是文档。 | sourcePaths 增 `.omni-project`。验收：证据提交后改它跑 `check:release` exit 1。 |
| P-04 | R-06 证据信任锚可变：`check-docs.mjs:234,264-275` 用 `evidence.commitSha` 做祖先/diff，但白名单不含 docs；`git log` 显示 evidence 文件在证据提交之后生成且不受门禁约束。同步 edit evidence 的 tapSha256 + completion 引用行即可让三项全绿。 | releaseGate 要求 `git cat-file -e ${evidence.commitSha}:${evidenceFile}` 且 blob 等于工作树 evidence。验收：仅改 evidence 字段而不新建证据提交时 FAIL。 |
| P-05 | R-07：`check-docs.mjs:202` 排除正则含 `AUDIT-`，但 `package.json:100-118` 只排除 `AUDIT-2*`/TOOLING/TOOLS/YASA；`npm pack --dry-run` 实测 108 md / 扫描 106，差 `docs/AUDIT-CHECKLIST.md` 与 vendored `MODEL-CARD.md`。AUDIT-CHECKLIST 当前 0 断链，属潜在缺口。 | 扫描集合直接取 pack 清单，或把排除收窄为 `AUDIT-(?:2\|TOOLING\|TOOLS\|YASA)-`。验收：在 AUDIT-CHECKLIST 新增断链后 `npm run check` FAIL。 |
| P-06 | R-15 范围外：`scripts/build-launcher.mjs:98`（csc.exe）、`check-launcher.mjs:22`、`check-retrieval-gate.mjs:47`、`check-syntax.mjs:34`、`qa.mjs:26` 仍无超时；完成报告 `:102` 称「覆盖主链」偏强。7 个声明脚本调用点均已覆盖 30s/60s，未见误杀。 | 若需全覆盖统一经带默认 timeout 的 `run()`。 |
| P-07 | R-16 文档契约：`DESIGN.md:660` 仍无条件写「超限统一 413 + JSON-RPC -32600」，`:674` 才写共用读取器；实际 `lib/read-routes.mjs:830,914,974` 返回 `{ok:false,error}` 无 -32600。 | 6.26 改为「-32600 仅 MCP JSON-RPC 路径，REST 维持 {ok:false}」，修完成报告 `:103` 措辞。 |
| C（并入 R-01） | `check-docs.mjs:251` `if (releaseGate && existsSync(tapFile))`，TAP 缺失时哈希比对整体跳过；对照 `:260-263` git 缺失显式 FAIL。DESIGN `:668` 要求 release 校验 tapSha256。 | releaseGate 下 TAP 缺失即 `check(..., false, ...)`。验收：移走 TAP 后 `check:release` exit 1。 |
| G | 完成报告 `:105` 缺口属实：静态声明数 691（`grep -hE '^test\('`）vs README 695，干净检出直接 `npm run check` 必现 4 条 mismatch；CI 不受影响（先 npm test）。 | 无 TAP 时以文档声明数做基准并打印「counts unverified」警告；静态 691 仅在有 TAP 时作下界。验收：无 TAP 的干净检出 exit 0。 |

## P3 与待验证

| 编号 | 事项 |
| --- | --- |
| P3-01 | 完成报告 `:29` 称「'no such table' 仍按预期忽略」不准确：`lib/store.mjs:1901,1933,2713` 新接的 `noteDerivedFailure` 无过滤，仅既存 `:2128,2483` 有。bigrams/vectors 表迁移后存在，暂无噪音。 |
| P3-02 | 完成报告 `:104` 称「没有盘符/UNC 前缀时置信度较低」与代码不符：`lib/store.mjs:510-519` 任一命中（含 /tmp）均 0.85。实测 /tmp 与 D:/x 同判 proj/0.85，符合 R-17 验收，但报告措辞错误。 |
| P3-03 | 完成报告 `:55` 称 http-security 覆盖「MCP 空体/坏 JSON/4MB 超限」，实际该文件 `:311-341` 只有坏 JSON 与 4MB；空体断言在 `test/entry-body-4.6.7.test.mjs:79`。 |
| P3-04 | `lib/store.mjs:2078` 注释仍称写入 `semanticStatus().lastError`，实现在 `:2088` 写 `derivedLastError`。 |
| 待验证 | 云主机 695/690/5 skipped 无归档 TAP；5 个 skip 的理由在测试代码中均有结构对应，非假绿，但数字属引用留证。 |
| 引用留证 | 20/20 检索基准与 `verify-release --tag v4.9.19` 线上结果本批无产物可复核；TAP 中无 20/20 行。 |

## 已核查未发现问题

- **R-01 解除**：`check-docs.mjs:16,251`；QA 线实跑普通模式 exit 0，架构线换用 `.test-results.node24.tap` 仍 exit 0 且无 hash 行；`test/gates-4.6.4.test.mjs:99-103` 有回归断言。
- **R-02**：`lib/store.mjs:1081,1085-1100,1114-1119,1211-1221`；5 条早期 exec 全在 try 内，catch 只关自己创建的 db，内层 try/catch 防二次异常。
- **R-04**：`lib/store.mjs:2080-2092,2190-2193,2206-2216,2619-2622`；有界、字段分离、health（server.mjs:241-243）不含 semanticStatus，仅 loopback 保护的 `/omni-memory/status` 暴露。
- **R-03 主体**：`lib/time-range.mjs:41-65,165-194`、`lib/tool-definitions.mjs:756-757,828-829,1641-1646`、`lib/event-index.mjs:193`、`lib/search.mjs:1366`、`index.js:361`；无残留 `toISOString().slice(0,10)` 日键；DST 春进 23h/秋退 25h 实测正确。
- **R-14**：`lib/env.mjs:8-23`、`lib/search.mjs:1681-1682`；seeds/boost 有界，小数不截断，其余裸 `Number(process.env)` 均带 `Number.isFinite`/`||` 兜底。
- **R-17**：`lib/store.mjs:508` 字符类确为 `[^\\\s/]`；实测 UNC 正反斜杠、POSIX 单段/多段、盘符全 true，普通文本/日期/URL/相对路径全 false。
- **R-11/R-12 主路径**：`check-docs.mjs:258-263,283-294`；release 实跑六项全 ok。工作树整体不干净但白名单路径为空，符合完成报告 `:100` 取舍。
- **证据链**：`sha256sum .test-results.tap` 与 evidence/完成报告三处一致；mtime 与 capturedAt 对齐；5 条引用行逐字命中 TAP；`git merge-base --is-ancestor 27f6970 HEAD` 为 0。
- **发布契约**：manifest schema/keyId/tag/version/commit 与签名库一致；`git show 27f6970:package.json | sha256sum` = `f1561b20…`，launcher = `d7ba3e76…`；tag 指向 `27f6970…`；DESIGN/REFERENCE/CHANGELOG/README 版本一致；exports 四个目标文件存在且在 files 内。

## 执行顺序建议

| 批次 | 内容 | 判据 |
| --- | --- | --- |
| 批次 1（功能回归 / 门禁生效） | N-04、E2 | N-04 恢复 MCP batch 并补回归；E2 把 release gate 接入发布动作 |
| 批次 2（新引入边界与锁） | N-01、N-02、N-03、C | 时区边界、隔离文件清理、锁还原竞态、TAP 缺失显式 FAIL |
| 批次 3（门禁与断言） | P-01、P-02、P-03、P-04、P-05、G | 用户可见断言、证据口径与信任锚、扫描范围、干净检出 |
| 批次 4（契约与记录） | P-06、P-07、P3-01~04、云 TAP 与基准产物归档 | 文档措辞对齐、范围外记录、引用留证补产物 |

**评审阶段零改码，以上均待老板确认后执行。**

## 局限

- 三路均未跑 `npm test`、未实跑 CI/GitHub Actions、未做离线安装与 20 题基准、未碰真实 `.db` 与真实网络 Release API。
- N-03 为静态路径推导 + 逐行核对，未实跑竞态交织；R-12 无 `.git` 场景仅静态核对；反向用例（故意改 index.js 后 `check:release` 应为 1）未实跑，会写文件。
- 本批可独立核查：TAP/evidence 哈希字节 mtime、逐字引用、普通/release 门禁 exit code、pack 清单、manifest 两个哈希、tag 与祖先关系、路径与时区样本实测。
- 只能引用留证：双 Node 全量实跑与耗时、离线安装、20 题基准、云主机与 7788 运行态、真实 Release API 结果。
- 工作树大批 docs 删除与未跟踪 REVIEW 文件未逐份比对，按主审给定基线接受。
