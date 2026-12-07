# 全息记忆 4.9.20 整改独立复核（主题：P1 闭环与发布链残留）

复核日期 2026-12-04。主审汇编 architecture-reviewer、code-engineer-reviewer、qa-reviewer 三路独立复核结果。复核对象：[4.9.20 发版汇总](全息记忆-4.9.20-发版汇总-2026-12-04.md) 与 [完成报告](COMPLETION-4.9.20-2026-12-04.md) 对 [4.9.19 独立复核](REVIEW-4.9.19-2026-12-04.md) 18 条裁决（2 P1 + 12 P2 + 4 P3）的落地。去重 4 组（N-04 三路命中、E2 多线命中、P-04 两线命中、G 两线命中），冲突仲裁 3 组（N-01、P-04、G，见下）。三路结论均已收到正文。

## 结论

**上轮两条 P1 都真闭环。** MCP batch：`allowArray` 仅 `/mcp` 开启，REST 仍对象-only，批量分支复活且有回归；release gate：已串进 `release:publish`，gate 失败即阻断 sign/upload。**本轮无 P0、无 P1。**

**但清出 13 条 P2、4 条 P3。** 其中 4 条是上轮问题的复发或"有限修复后再漏一半"，形成一个要正视的模式：**证据链与门禁的修法反复停在"当前版本刚好成立"，没有堵住下一版的同类复发**（见"复发模式"）。

- 本轮发现：P0 0、**P1 0**、P2 13、P3 4、待验证 3。
- 发布契约（版本、manifest 哈希、验签、tag、exports、版本串）三路实测一致，发布物本身未发现不一致。
- 裁决口径：完成报告声称"2 条 P1 + 正文全部 P2/P3 收口"**不成立**——2 条 P1 真闭环，但 P2/P3 有 17 条残留。

## 基线与范围

- `package.json` 4.9.20；HEAD `876ec89`（docs 提交）；代码提交 `b6ab709`；tag `v4.9.20` → `b6ab709`；源码/测试/脚本工作树干净。
- `.test-results.tap` 162649B，mtime `2026-12-04 14:14:23 +0800`；evidence `4.9.20.json` 记 `tapSha256=7862a3bb…`、`commitSha=b6ab709`、700/700。三路 `sha256sum` 复算一致，mtime 与 `capturedAt` 对齐。
- 三路均只读：未改项目文件、未跑 `npm test`、未碰真实 `.db`。架构/QA 线实跑 `check-docs.mjs` 普通与 `--release`、`npm pack --dry-run --json`；QA 线实跑负例（哈希不符 → exit 1）。
- 注意：发版汇总声称 pack 为 368 files / 22811409B；QA 线本批实跑得 **413 files / 22913052B**（见 QA-03，来源待验证）。

## 18 条裁决核对总表

| 编号 | 级别 | 完成报告裁决 | 复核结论 | 本轮编号 |
| --- | --- | --- | --- | --- |
| N-04 | P1 | 修 | **真修复**；三路一致，batch 回归完整 | — |
| E2 | P1 | 修 | **部分修复**；gate 真接入，但 7 条残留（5 条 P2 / 2 条 P3） | E2-a~d、C-02、C-03、QA-04 |
| N-01 | P2 | 修 | **部分修复**；字符串边界对，数字 epoch 路径越界 | N-01/C-01 |
| N-02 | P2 | 修 | **真修复**；隔离文件只扫同目录、只删 30min 以上 | — |
| N-03 | P2 | 修 | **真修复**；link+unlink 无覆盖、pid+token 双校验 | — |
| P-01 | P2 | 修 | **真修复**；东八区 01:00 子进程集成断言，回退必红 | — |
| P-02 | P2 | 修 | **部分修复**；4.9.18 补标属实，4.9.19 同类漏标 | QA-01 |
| P-03 | P2 | 修 | **真修复**；`.omni-project` 入白名单且已跟踪打包 | — |
| P-04 | P2 | 修（有限） | **有限修复**；挡未提交篡改，挡不住提交后重签（完成报告已自述） | P-04 |
| P-05 | P2 | 修 | **部分修复**；AUDIT 收窄对，仍漏 `models/` 打包 md | P-05 |
| P-06 | P2 | 修 | **真修复**；5 脚本超时各就位，无同模式遗漏 | — |
| P-07 | P2 | 修文档 | **真修复**；DESIGN 6.26/6.28 与报告口径自洽 | — |
| C | P2 | 修 | **真修复**；TAP 缺失走 FAIL，哈希门禁负例实跑 exit 1 | — |
| G | P2 | 修 | **真修复**；无 TAP 用 README 数并打印 unverified | — |
| P3-01 | P3 | 修 | 真修复（三路未提异议） | — |
| P3-02 | P3 | 修 | 真修复（三路未提异议） | — |
| P3-03 | P3 | 修 | **真修复**；完成报告 :55 空体位置已更正 | — |
| P3-04 | P3 | 修 | **真修复**；`store.mjs:2078` 注释与实现一致 | — |

**冲突仲裁 3 组**：
- **N-01**：QA 线只测日期字符串路径（`test/review-4.9.20.test.mjs:27-49` 双时区断言），判"真修复"；代码线另测数字 epoch 路径，实测 `parseEventAt(Date.UTC(1899,11,31))` 与 `2200-01-01` 均返回非 null，判"部分修复"。按证据覆盖面更广者，采纳代码线结论（部分修复），缺陷记 C-01。
- **P-04**：架构线判 P2 部分修复，QA 线判"有限修复/免改判定成立"。按证据更强者：完成报告汇总 :25 已明示"修（有限）"、:74 说明取舍，**不算隐瞒**，故不定为假验证；但架构线给出的绕过路径（后续 docs 提交改 evidence 后重签）属实，判为**诚实声明的已知遗留 + 可选加固**，P2。
- **G**：架构线判真修复，QA 线判部分修复（无 TAP 未实跑 + 注释过期）。实现本身真修复；"未实跑"是纪律限制不是缺陷，注释漂移单列为 QA-06（P3）。按实现判真修复。

## 复发模式（本轮最该重视的一点）

| 上轮问题 | 本轮状态 |
| --- | --- |
| QA-01 4.9.18 evidence 漏标（上轮 P-02） | 4.9.18 补了，**4.9.19 又漏** → 本轮 QA-01 |
| QA-02 云主机 TAP 无归档（上轮待验证） | 落盘的是 444B 摘要桩，不是 TAP → 本轮 QA-02 |
| P-05 AUDIT-CHECKLIST 被扫描排除 | AUDIT 收窄了，**models/MODEL-CARD.md 仍漏** → 本轮 P-05 |
| P-04 证据信任锚可变 | 第二次"有限修复"，仍可提交后重签 → 本轮 P-04 |

**共性**：修法只覆盖"这次被点名的那个文件/路径"，没有把规则写成对全部同类生效（历史 evidence 全量、发布包全量 md、证据文件不可变）。下一版同构问题会第三次复发。

## P2 明细

### E2 组（7 条，其中 5 条 P2 / 2 条 P3）

**E2-a｜gate 之外的绕过路径未收口**
- 证据：`scripts/publish-release.mjs:140-145` 串行 gate→sign 且失败即抛；但 `scripts/sign-release.mjs:143-217` 可直接执行写 manifest；`docs/UPDATE-SIGNING.md:52-70` 仍教手工 sign-release + 手工建 Release/上传，与 `docs/RELEASE-CHECKLIST.md:51`、汇总 :80"唯一受支持动作"冲突；v1 手工路径也已失配。
- 影响面：UPDATE-SIGNING、RELEASE-CHECKLIST、DESIGN:682、汇总:80、publish-release.mjs。
- 改法/验收：UPDATE-SIGNING 只写 `npm run release:publish`；v1 若保留则加 `--schema v1` 走同一 gate。grep `sign-release.mjs` 的发布指引只剩实现与检查脚本。

**E2-b｜本轮新引入：release-verify workflow 与资产上传竞态，且无 token**
- 证据：`.github/workflows/release-verify.yml:4-5` 监听 `published`；`publish-release.mjs:44,162-173` 默认 draft=false，先 POST Release 再上传资产；`verify-release.mjs:110-116` 资产缺失即抛；workflow :21-24 未传 `env: GITHUB_TOKEN`，`verify-release.mjs:139` 只读该变量。
- 影响面：workflow、publish-release.mjs、verify-release.mjs、汇总:72。
- 改法/验收：改 `--draft` 创建→上传完→PATCH draft=false，或 workflow 加等待/重试；补 `GITHUB_TOKEN`。模拟"已发布但资产未传"时不假红。

**E2-c｜本轮新遗留：POST /releases 无 target_commitish、无重试；tag→commit 无人校验**
- 证据：`publish-release.mjs:162-172` 仅传 tag_name，404 直接抛；`verify-release.mjs:154-183` 只比 manifest.tag 与请求 tag，不校验 tag 指向；`evidence/4.9.20-release-api.txt:4` 记 `target_commitish=main`；汇总 :83 自陈手工创建。404 根因【待验证】：归档无失败 POST 原始响应。
- 改法/验收：POST 带 `target_commitish: options.commit`；404/422 短重试+已存在转 PATCH/GET；验签时用 `/git/ref/tags/<tag>` 校验指向。tag 指向非签名提交时 `verify:release` 必须失败。

**E2-d｜gate 检查对象与签名对象未绑定**
- 证据：`publish-release.mjs:36-48` 接受 `--dir`/`--commit`；:140-141 gate 用 cwd=repo 起子进程，而 `check-docs.mjs:15` 的 root 由脚本自身路径推导、恒为发布脚本所在仓库；:143-145 把 `--commit` 传给 sign-release.mjs:157-158 签名。两对象可不同。
- 裁决：默认参数下两者一致，本轮发布物未受影响；但结构上 E2"gate 保护签名对象"的保证不成立。
- 改法/验收：check-docs 支持 `--repo/--commit`，publish-release 传同一对；或移除 `--dir` 并在 gate 后断言 `git rev-parse HEAD === options.commit`。给旧 commit 时 gate 必须失败且不产出 manifest。

**QA-04｜"gate 失败不上传"只静态成立，无断言也无发布实跑**
- 证据：`test/review-4.9.20.test.mjs:89-103` 用 `--skip-upload`，只断言 status=1 + 无 manifest，无法区分 gate 阻断与参数跳过；代码顺序 gate:141 < sign:145 < upload:173 成立；COMPLETION:63 自述 POST 404 后手工建 release/上传——**本轮上传实际未走脚本**。
- 改法/验收：fetch 桩跑非 skip 分支断言零上传请求；验收 gate FAIL 时上传调用数=0。

**N-01/C-01｜数字 epoch 路径越界**
- 证据：`lib/time-range.mjs:26-32,86-97`；实测 `parseEventAt(Date.UTC(1899,11,31))` → -2208988800000、`parseEventAt(Date.UTC(2200,0,1))` → 7258118400000，两时区均非 null；同值字符串仍 THROW。与完成报告 :60"不会把边界放宽变成范围放宽"矛盾。`test/review-4.9.20.test.mjs:27-49` 只测字符串。
- 改法/验收：仅数字分支（:86-97）加 `new Date(ms).getUTCFullYear()` 范围校验，不动 `plausible`（以免误伤 UTC+8 的 1900-01-01）。

**C-02｜本轮新引入：发布链两处 fetch 无超时**
- 证据：`scripts/publish-release.mjs:74-84,106-118` 无 signal/timeout；同文件子进程已补超时，对照 `daily-sync.mjs:353-356`（8s）、`doctor.mjs:175-177`（2.5s）。
- 改法/验收：`github()`/`uploadAsset()` 加 `AbortSignal.timeout(30_000/300_000)`，捕获 TimeoutError 转明确 error。不可达域名 30s 内 exit 1。

**P-02/QA-01｜4.9.19 evidence 同类漏标（上轮复发）**
- 证据：`docs/evidence/4.9.19.json:1-25` 无 `tapArchived`/`verification`，对比 `4.9.17.json:8-9`、`4.9.18.json:4-5` 均有；`evidence/README.md:13-19` 例外段只列 4.9.17/4.9.18；完成报告 :15 只声称补 4.9.18。
- 改法/验收：4.9.19.json 补两字段 + README 例外段加 4.9.19；三份 JSON 与 README 口径自洽。

**QA-02｜云 TAP 未真归档（上轮复发）**
- 证据：`docs/evidence/4.9.20-vm.txt` 仅 444B（5-7 行为 TAP_SHA256/TAP_BYTES/TEST_SUMMARY 摘要），不是 TAP 原文；`git ls-files | grep 4.9.20` 无 `.tap`；`find` 全仓无 159924B 文件。695 pass/5 skipped 无法独立复核。
- 改法/验收：取回完整 TAP 存 `docs/evidence/4.9.20-vm.tap`；`sha256sum`=1d7f67a8…、`# pass 695`/`# skipped 5` 可复算。

**QA-03｜pack 数字本批对不上【差异来源待验证】**
- 证据：汇总 :55 / COMPLETION:35 称 368 files/22811409B；QA 线本批 `npm pack --dry-run --json`（npm 10.9.7）实测 **413 files/22913052B**；`git diff b6ab709..HEAD` 仅新增 8 文件，解释不了 +45。
- 改法/验收：以 b6ab709 同 npm 版本重跑并归档 pack.json，或回填实测数。

**P-04｜证据信任锚仍可经后续 docs 提交改写（已知取舍 + 可选加固）**
- 证据：`check-docs.mjs:280-300` 只要求 evidence 被跟踪且 `git diff HEAD` 为空；sourcePaths(:322-325) 不含 docs；evidence 提交后的 docs 提交可改 `tapSha256`/引用行。本轮 evidence 仅一次提交（6736309），当前无问题。
- 裁决：完成报告已如实声明，不判假验证；但"evidence 天然晚于代码提交"推不出"无法要求创建后不可变"。
- 改法/验收：releaseGate 要求 `git log --format=%H -- evidenceFile` 首末提交相同，并把该 blob hash 写入签名清单由 verify-release 校验。

**P-05｜扫描集合仍与发布包不一致，存在实际漏检断链**
- 证据：`check-docs.mjs:238` 只遍历 docs/hosts/lib/scripts + 8 个根 md；`npm pack --dry-run --json` 包内 md=152、扫描=151，差 `models/bge-small-zh-v1.5/MODEL-CARD.md`（`package.json:83` 打包 models）。该文件 :27 指向不存在 README.md，:33/:60 指向不存在 `./FlagEmbedding/...`；check-docs 全绿。
- 改法/验收：`shippedMarkdownFiles()` 加 `models`（或直接取 pack 清单）；给 MODEL-CARD 断链后 `npm run check` exit 1。

**P3（可移植性）｜git 可执行文件解析口径不一致**
- 证据：`check-docs.mjs:289,294,303,314,328,335` 直接 `execFileSync('git',…)`；`sign-release.mjs:27-29` 有 `GIT_BIN` → `C:\Program Files\Git\cmd\git.exe` → `git` 回退。Windows 发布机 PATH 无 git 时签名可用而 gate 直接失败。
- 改法/验收：抽统一 `resolveGit()`；仅设 GIT_BIN 时 `release:publish --skip-upload` 的 gate 与 sign 均可用。

## P3 明细

| 编号 | 问题与证据 | 建议改法 / 验收 |
| --- | --- | --- |
| C-03 | `publish-release.mjs:97-123` 先 DELETE 同名旧资产再 POST 新资产；失败后 Release 上无有效签名清单，中间态对外可见。 | 先上传成功再删旧资产；模拟 POST 失败后旧 manifest 仍可下载验签。 |
| C-04 | `scripts/qa.mjs:26-42`、`scripts/build-launcher.mjs:98-105` 超时失败记录丢 `result.error?.message`，只见 `status:null`；`check-syntax.mjs:37` 已正确取值。 | 两处错误串前缀加 `result.error?.message` 或 `ETIMEDOUT`。 |
| QA-05 | REST 拒数组无端到端回归：COMPLETION:9 声称的行为只在读体单元层测；`test/entry-body-4.6.7.test.mjs:91-98` 间接覆盖。实现 `lib/read-routes.mjs:825/912/969` strict 成立。 | 加一条 REST 写路由收数组→`{ok:false}`；去掉 strict 时变红。 |
| QA-06 | `check-docs.mjs:108-112` 注释称"691 declarations…README 695"，实测静态声明 696、README 700。 | 改注释为 696/700 或去掉具体数。 |

## 已核查未发现问题

- **N-04 全分支**：`lib/http-body.mjs:20-93`、`hosts/http/server.mjs:154-215`、`test/http-security.test.mjs:311-381`；只有一次 JSON.parse，超限 drain 无句柄泄漏，REST 三处 strict 调用与 lenient 默认均未误放行数组。QA 线给出回退推导：去掉 `server.mjs:167` 的 allowArray → :324 两条 reply 断言必红。
- **P-01 断言强度**：`test/review-4.9.20.test.mjs:51-87` 子进程 `TZ=Asia/Shanghai` → `boot()` → `app.call('memory_timeline')`/`memory_search`，断言 timeline 文本(:83-84) 与 enumerate `firstLabel`(:86) 均显示 2026-01-01；回退到 `toISOString` 必红。
- **N-02/N-03**：`scripts/daily-sync.mjs:154-222,224-283`；清扫前缀绑定 repo 哈希、readdir 名称不含路径分隔符、只删 30min 以上；还原 link+unlink 无覆盖，释放 ENOENT 不提前清 token、仅 unlink 成功后清。
- **P-06**：5 个脚本各仅 1 处 spawnSync，120s/180s/900s/30s/900s 均到位，无同模式遗漏。
- **C/G/P-03/P-07**：`check-docs.mjs:75-117,142-155,270-279,322-335`；普通与 `--release` 实跑 exit 0；哈希不符负例 exit 1；README 700/TAP 700/静态声明 696；DESIGN 6.26/6.28、REFERENCE:609-612、汇总:71 口径自洽。
- **本地证据链**：TAP sha/字节/mtime/逐字引用五行全一致；summaryLine 700/700 与 TAP 一致。
- **发布契约**：`git show b6ab709:package.json | sha256sum` = `1d9b8b02…` = release-api.txt；launcher `d7ba3e76…`；manifest schema/keyId/tag/version/commit 与 update-signature 一致；exports 目标均在包内；DESIGN/CHANGELOG/REFERENCE/README 版本一致。说明：`f1561b20…` 是 4.9.19 基线值，非本版。

## 执行顺序建议

| 批次 | 内容 | 判据 |
| --- | --- | --- |
| 批次 1（发布链可信，优先） | E2-b、E2-c、C-02、E2-d、QA-04 | workflow 不假红 + token 补齐；POST 重试与 tag 指向校验；fetch 超时；gate/签名同对象；上传分支零调用断言 |
| 批次 2（复发模式，必须堵规则层） | QA-01、QA-02、P-05、P-04 | 历史 evidence 全量标注、云 TAP 原文归档、扫描集合取 pack 清单、evidence 创建后不可变 |
| 批次 3（边界与文档数字） | N-01/C-01、QA-03、E2-a、QA-06 | 数字 epoch 越界堵住；pack 数字可复现；发布文档只留一个入口；注释同步 |
| 批次 4（P3 与记录） | C-03、C-04、QA-05、P3 git 解析 | 上传中间态、超时日志、REST 回归、GIT_BIN 统一 |

**评审阶段零改码，以上均待老板确认后执行。**

## 局限

- 三路均未跑 `npm test`、未实跑 GitHub Actions、未做离线安装与 20 题基准、未碰真实 `.db`/7788/网络 Release API。
- 未实跑的反向用例：移走 TAP 后 `check:release` FAIL、改 `.omni-project` 后 FAIL、无 TAP 干净检出 exit 0、非 skip 分支 gate 阻断上传——均因属写操作被纪律禁止，仅静态推导或正向实跑。
- 引用留证：Node24 全量（`.test-results.node24.tap` 未跟踪、重启即失）、云 700/695/5 与耗时、20/20 基准（TAP 内无此行）、`verify:release --tag` 线上结果、launcher 实体、POST 404 原始响应。
- QA-03 的 pack 数字差异来源未定论：可能是 npm 版本差异，也可能是文档沿用了旧数字；无归档 pack.json 可比对，标【待验证】。
- 工作树大批 docs 删除与未跟踪 REVIEW 文件未逐份比对，按主审给定基线接受；三路一致确认源码白名单路径干净。
