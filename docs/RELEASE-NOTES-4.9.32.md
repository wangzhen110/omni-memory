# 全息记忆 4.9.32 发布说明

日期：2026-12-08
基线：4.9.31（tag `v4.9.31`，commit `dc6b5a646d5c8c9f3eefed0513f8e2f1eff84d7e`）

4.9.32 把 `docs/OPEN-GAPS.md` 中项目内可执行的 A/B 工程缺口与 L2/L3 能力缺口全部收口，并补上官方评测、跨平台安装器和供应链审计证据。仍缺外部证据的三项（真实用户/社区、律师审阅、公共受信任 Authenticode）单列，不用自测代替。

## 重点变化

### 多租户 OAuth/OIDC 网关

- 新增 `lib/http-auth.mjs`：从 `OMNI_GATEWAY_TENANTS_FILE` 加载 tenant；每个 tenant 必须绑定唯一 loopback upstream；JWT+JWKS 支持 RS/ES/PS 256/384/512，校验 `iss/aud/exp/nbf/iat/tenantClaim/requiredScope`；opaque token 走 OAuth introspection，带 Basic client auth 与 15 秒缓存；拒绝非 https issuer/JWKS（loopback 测试端点除外）、重复 tenant id、非 loopback upstream。
- `scripts/http-gateway.mjs`：单租户 Bearer 兼容；多租户按已验签 token 的 tenant 选择 upstream；强制剥离客户端 `Authorization`、`x-omni-tenant` 等头；JWKS/IdP 故障 503，鉴权失败 401；`OMNI_GATEWAY_AUDIT_LOG` 只记 tenant、subject hash、method、path、status、duration。
- 覆盖：audience 选 alpha/beta、伪造租户头仍按 token 路由、tenant/audience 不一致 401、过期/issuer/audience/scope 错误 401、opaque introspection 15 秒只打一次 IdP、配置拒绝共享 upstream/重复 id/非 https JWKS/非 loopback upstream。

### 人工 review 后写回 facts/edges

- 新增 `lib/fact-writeback.mjs`：`reviewFactCandidate()` 从 note 当前文本重抽并比对 review 三元组；拒绝缺失/替代/contested note、路径/版本/URL 噪声 subject、非法 relation、否定/疑问/指令、过长 object；评分默认阈值 0.9。
- `applyReviewedFacts()`：支持 dry-run；相同 active fact 返回 `deduped`；同 subject+relation 不同 object 默认 `blocked-invalidation`，显式 `allowInvalidate` 才 supersede；通过后 `memory_write(kind=fact)` 并回查 `facts`/`edges`，失败标 `write-unverified`。
- CLI：`scripts/apply-fact-review.mjs --file <review.json> [--apply] [--out <report>] [--allow-invalidate] [--min-score 0.9]`。
- 生产库受控验证：note `2493`（“全息记忆的当前发布版本是 4.9.32”）经 review 后写入，旧 fact 75（4.9.31）被 supersede，新 fact/edge 76 落库；报告 `docs/evidence/4.9.32-writeback.json`。reviewer 是代理 `doubao-main-agent (user-authorized)`，不是独立人工。

### 跨平台安装器

- Windows：`scripts/build-installer-windows.ps1` 用 NSIS 3.13 构建自包含安装器，内置 `lib/hosts/scripts/models/locale`、入口与 `runtime\node.exe`，安装到 `%LOCALAPPDATA%\Programs\OmniMemory`，写开始菜单、卸载器、HKCU 卸载项；支持 `/S --no-start /D=...`。测试证书 `CN=Omni Memory Self-Signed Test` 签名，临时信任后 `valid`，未信任时根证书不受信任。
- Linux：`scripts/build-installer-posix.sh` 生成 `/opt/omni-memory/app`、内置 Node runtime、`/usr/bin/omni`、systemd user unit；`dpkg-deb --build` 出 `.deb`，gpg detached `.asc` 并实际 verify。
- macOS：`pkgbuild` + `productbuild` 出 `.pkg`，`codesign --sign -` ad-hoc 签名；GitHub Actions `macos-15` arm64 真机安装、doctor、HTTP、MCP 冒烟。

### 安全与供应链

- `.github/workflows/security-audit.yml`：CodeQL JavaScript/TypeScript security-extended、Semgrep `p/ci` SARIF、Trivy fs HIGH/CRITICAL、`npm audit --omit=dev`、license inventory；action 固定 SHA。
- `.github/workflows/openssf-scorecard.yml`：OpenSSF Scorecard v2.6.0，SARIF + artifact；main 分支保护已启用（禁 force push/删除，要求 conversation resolution）。
- `.npmrc` 增加 `min-release-age=7`；Semgrep 旧版 20 findings 降到 1 条（该条为 npm 配置建议，已处理）。

### 官方评测

- LongMemEval：500 题、K=50，`memory_search` 真实检索并分页到 50；官方 `print_retrieval_metrics.py` 输出 `recall_all@5=0.8574`、`ndcg_any@5=0.9979`、`recall_all@10=0.9553`、`ndcg_any@10=0.9979`；内部 `recallAnyAtK=0.998`、`mrr=0.998`。
- LoCoMo：全量 1982 题；官方 `evaluation.py` 原文件运行，overall F1 `0.0808`；category 1/2/3/4/5 F1 为 `0.0344/0.2688/0.0316/0.0729/0.0`。这是 extractive 基线，不是 LLM QA，也不是排行榜提交。

## 验证摘要

- 全量 `npm test`：749 tests / 749 pass / 0 fail / 0 cancelled / 0 skipped（TAP 真值，Windows Node 24.23.0）。
- Windows 安装器：40,113,448 bytes，SHA-256 `63f39fc6233a867a68309d390d78c04ed204df15219ece913358c07f1024c68c`；静默安装 exit 0，`doctor` 5 ok / 3 warn / 0 fail，卸载 exit 0。
- Linux `.deb`：50,296,694 bytes，SHA-256 `0dc53e9216d6896151df9da8bb2d21d1bc38948c951d05a8fc641ddb7c5a37fe`；GPG Good signature，`dpkg -i` exit 0，`/health` 返回 4.9.32，MCP initialize 返回 `omni-memory`。
- macOS `.pkg`：58,387,925 bytes；GitHub Actions `macos-15` arm64 真机 `installer -pkg` 成功，`doctor` 5 ok / 3 warn / 0 fail，`/health` 返回 4.9.32，MCP initialize 返回 `omni-memory`；`pkgutil` no signature、`codesign` ad-hoc。
- 安全审计：CodeQL/Semgrep/Trivy/npm audit 全部成功；OpenSSF Scorecard 成功；main 分支保护已启用。

## 仍未闭合的外部项

- 真实用户与社区：1 star、0 fork、1 个 self issue；没有 10 个独立用户、3 个外部 issue/PR、第三方复现。
- 商业许可法律审阅：只有 `LICENSING.md` 框架与依赖许可证清单，没有执业律师意见。
- 公共受信任 Authenticode：Windows 安装器为测试证书自签；没有 EV/OV 证书与 RFC 3161 时间戳，不能写成生产受信任签名。

## 升级

```bash
npm install -g @local/omni-memory@4.9.32
omni doctor
```

Windows 可运行 `OmniMemory-4.9.32-setup.exe`；Linux 可 `sudo dpkg -i omni-memory_4.9.32_amd64.deb`；macOS 可 `sudo installer -pkg OmniMemory-4.9.32-macos-arm64.pkg -target /`。安装包为测试签名/ad-hoc，生产分发前需替换为公共受信任证书。

