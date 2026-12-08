# 全息记忆 4.9.32 完成报告

日期：2026-12-08
版本：4.9.32
基线：4.9.31（tag `v4.9.31`，commit `dc6b5a646d5c8c9f3eefed0513f8e2f1eff84d7e`）
状态：项目内缺口 0；外部证据仍缺 3 项（真实用户/社区、律师审阅、公共受信任 Authenticode）

## 1. 收口结论

`docs/OPEN-GAPS.md` 的 8 个 A/B 工程缺口与 5 个 L2/L3 能力缺口已全部关闭。LoCoMo 官方评分、LongMemEval 官方检索指标、macOS 真机安装/HTTP/MCP、OpenSSF Scorecard 与 main 分支保护均有实际证据。仍缺外部证据的三项单列，不用代码或文档伪造。

- A/B 8 项：8/8 已关闭；远程 HTTP 已从单租户 Bearer 扩展到多租户 OAuth/OIDC；跨平台安装器已产出 Windows/Linux/macOS 包。
- L2/L3 5 项：5/5 已关闭；写回回路已从“候选生成”推进到“人工 review 后实际写 facts/edges 并回查”。
- 官方评测：LoCoMo 1982 题官方 F1 `0.0808`；LongMemEval 500 题官方检索 `recall_all@5=0.8574`。
- 外部未闭合：真实用户/社区、律师法律审阅、公共受信任 Authenticode；Apple Developer ID 也未取得。

## 2. 工程实现

### 多租户 OAuth/OIDC 网关

- `lib/http-auth.mjs`：tenant 配置、JWT+JWKS（RS/ES/PS 256/384/512）、`iss/aud/exp/nbf/iat/tenantClaim/requiredScope`、OAuth introspection（Basic client auth + 15 秒缓存）、bootstrap static token；拒绝非 https issuer/JWKS（loopback 测试除外）、重复 tenant id、非 loopback upstream、多 tenant 共享 upstream。
- `scripts/http-gateway.mjs`：单租户 Bearer 兼容；多租户按已验签 token 的 tenant 选择 upstream；剥离客户端 `Authorization`/`x-omni-tenant`；JWKS/IdP 故障 503；审计 JSONL 只写 tenant、subject hash、method、path、status、duration。
- `test/http-gateway-oauth.test.mjs` 3 条、`test/http-gateway.test.mjs` 单租户回归通过。

### 人工 review 后写回

- `lib/fact-writeback.mjs`：review 三元组必须与 note 当前抽取一致；拒绝 note 缺失/替代/contested、subject 噪声、relation 不在 schema、否定/疑问/指令、过长 object；评分阈值默认 0.9；`applyReviewedFacts()` 支持 dry-run、`deduped`、`blocked-invalidation`、`allowInvalidate`、写后回查 facts/edges、`write-unverified`。
- `scripts/apply-fact-review.mjs` CLI：`--file` 必填，`--apply` 才写库，`--out` 报告，`--allow-invalidate`，`--min-score`。
- 生产库：note `2493` 写入“全息记忆的当前发布版本是 4.9.32”；review subject `全息记忆`、relation `当前发布版本`、object `4.9.32`、reviewer `doubao-main-agent (user-authorized)`；dry-run 后 `--apply --allow-invalidate`，旧 fact 75（4.9.31）被 supersede，新 fact/edge 76 落库。报告 `docs/evidence/4.9.32-writeback.json`。
- 边界：reviewer 是代理，不是独立人工；单条受控写回不代表候选质量已过自动晋升门槛。

### 跨平台安装器

- Windows：`scripts/build-installer-windows.ps1`，NSIS 3.13，内置 runtime/models，安装到 `%LOCALAPPDATA%\Programs\OmniMemory`，开始菜单/卸载器/HKCU 卸载项，支持 `/S --no-start /D=...`；自签测试证书 `CN=Omni Memory Self-Signed Test`，临时信任后 `Valid`，未信任时根证书不受信任。
- Linux：`scripts/build-installer-posix.sh`，`.deb` 含 `/opt/omni-memory/app`、内置 Node runtime、`/usr/bin/omni`、systemd user unit；GPG detached `.asc` 实际 verify。
- macOS：`pkgbuild`+`productbuild`，`codesign --sign -` ad-hoc；GitHub Actions `macos-15` arm64 真机安装、doctor、HTTP、MCP 冒烟。

### 安全与供应链

- `security-audit.yml`：CodeQL security-extended、Semgrep `p/ci`、Trivy HIGH/CRITICAL、`npm audit --omit=dev`、license inventory；action 固定 SHA。
- `openssf-scorecard.yml`：Scorecard v2.6.0，SARIF 上传；main 分支保护启用（禁 force push/删除、要求 conversation resolution）。
- `.npmrc` 增加 `min-release-age=7`；Semgrep 旧 20 findings 降到 1 条（npm 配置建议，已处理）。

## 3. 测试与证据

Windows Node 24.23.0，`npm test` 单进程（`--test-concurrency=1`）：

```text
749 tests / 749 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 618801.7062
single-process TAP run; not a sum of shards
# 10k rows: seed=561ms p95=84ms max=97.3ms hitTotal=200 total=2410ms
# 100k rows: seed=8609ms p95=117.8ms max=121.6ms hitTotal=200 total=10916ms
# 1000-file cold 187ms · warm 192ms · budget 2000ms
```

`docs/evidence/4.9.32.json` 记录 TAP sha256 `9198f54ee6bb8d76dc8173b92b9bd022e61561b72887b1651409e7725ac4191e`、`156632` bytes，绑定代码提交 `70fea3699277542aadd07712e5f0312741ea5a0d`；原始 TAP 在 `docs/evidence/4.9.32-tap.txt`。

专项证据：

- 多租户网关：`test/http-gateway-oauth.test.mjs` 3 pass；配置拒绝共享 upstream、重复 id、非 https JWKS、非 loopback upstream；客户端伪造租户头仍按 token 路由。
- 写回：`test/fact-writeback.test.mjs` 5 pass；`docs/evidence/4.9.32-writeback.json` 显示 applied，SQLite 查询确认 facts/edges。
- Windows 安装器：`dist\OmniMemory-4.9.32-setup.exe`，40,113,448 bytes，SHA-256 `63f39fc6233a867a68309d390d78c04ed204df15219ece913358c07f1024c68c`；签名为测试证书；静默安装 exit 0，`doctor` 5 ok/3 warn/0 fail，卸载 exit 0。
- Linux：`omni-memory_4.9.32_amd64.deb`，50,296,694 bytes，SHA-256 `0dc53e9216d6896151df9da8bb2d21d1bc38948c951d05a8fc641ddb7c5a37fe`；GPG Good signature；`dpkg -i` exit 0，`omni` 在 `/usr/bin`，`/health` 4.9.32，MCP `omni-memory`。
- macOS：`OmniMemory-4.9.32-macos-arm64.pkg` 58,387,925 bytes；`macos-15` arm64 真机安装成功，doctor 5 ok/3 warn/0 fail，`/health` 4.9.32，MCP `omni-memory`；`pkgutil` no signature、`codesign` ad-hoc。
- 安全：`docs/evidence/security/semgrep-sarif/semgrep.sarif`、`trivy-sarif/trivy-results.sarif`、`dependency-audit/npm-audit.json`；Scorecard `docs/evidence/scorecard/scorecard.sarif`，run `47998312291` success。
- LoCoMo：`docs/evidence/4.9.32-locomo-official.json`，1982 题 overall F1 `0.0808`；全量内部 `4.9.32-locomo-full.json`。
- LongMemEval：`docs/evidence/4.9.32-longmemeval-official.txt`，`recall_all@5=0.8574`、`ndcg_any@5=0.9979`、`recall_all@10=0.9553`、`ndcg_any@10=0.9979`；内部 `recallAnyAtK=0.998`、`mrr=0.998`。

## 4. 验证边界

- 真实用户/社区：1 star、0 fork、1 个 self issue；没有 10 个独立用户、3 个外部 issue/PR、第三方复现。
- 律师审阅：只有 `LICENSING.md` 框架与依赖许可证清单，没有执业律师意见。
- 公共受信任 Authenticode：Windows 安装器为自签测试证书；没有 EV/OV 证书与 RFC 3161 时间戳。
- macOS 包为 ad-hoc 签名，没有 Apple Developer ID/公证；真机是 GitHub 托管 runner，不是用户自有 Mac。
- LoCoMo 是 extractive 基线，不是 LLM QA；LongMemEval 是检索指标，不是 GPT-4o QA accuracy。
- 安全审计是第三方自动化，不是独立人类安全团队报告；Docker compose 只在 CI 做静态校验，本机未构建。

## 5. 发布与运行态

- 源码/文档收口提交：`70fea3699277542aadd07712e5f0312741ea5a0d`（`release: 4.9.32 close OPEN-GAPS and document evidence`）。
- 证据/完成报告提交：`cc1c6fe5b7f477998344dc5ee6298690742bdc87`（`docs: 4.9.32 TAP evidence and completion`）。
- GitHub Release：id `473314362`，`https://github.com/wangzhen110/omni-memory/releases/tag/v4.9.32`，`draft=false`，tag `v4.9.32` 指向 `70fea36`。
- Release 资产：`omni-update-manifest-v2.json` id `849062111`（632 bytes）；Windows 安装器 id `849067746`；Linux `.deb` id `849068794`；macOS `.pkg` id `849069978`；SHA/签名/证书共 13 个资产。
- `verify:release --tag v4.9.32` 输出 `OK: signature, package hash, and launcher hash are consistent`；package.json SHA-256 `74a36fe45bc379a8b00c2d64f2527b4772cf763cd9a7683023a9aa6f086387d0`，launcher SHA-256 `39710f857a1b2c7e60421be0ae7acece2b1f73e632b229fd4fe80f0c3e635e38`、17,408 bytes。
- 生产库事实：`全息记忆` 的 `当前发布版本` 已写为 `4.9.32`，旧 `4.9.31` 事实被 supersede。
- CI：main `9e907b6` 的 `ci` run `48002488837` 全绿，`container`、Ubuntu Node 22/24、Windows Node 22/24 共 5 个 job 全部 success；`check-update-log` 覆盖 372 个提交，更新日志自引用缺口已收口。
- 云主机：已 `git reset --hard origin/main` 到 `9e907b6`；用归档 TAP 复跑发布门禁为 `documentation is consistent`。云主机无推送凭据，推送只在 Windows 执行。

