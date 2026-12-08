# 外部验收项移交手册（4.9.32）

本页记录 7 项外部验收项的当前证据与仍未闭合的部分，不把外部结果写成已完成。前 4 项已有可复现的工程/官方脚本证据；真实用户、律师意见、公共受信任代码签名三项仍必须由外部执行人完成，不计入 `docs/OPEN-GAPS.md` 的项目内缺口计数。

## 1. LoCoMo 官方 QA 分数

- 当前结果：1982 题，官方 `snap-research/locomo` 的 `evaluation.py` 原文件运行，overall F1 `0.0808`；category 1/2/3/4/5 F1 分别为 `0.0344/0.2688/0.0316/0.0729/0.0`。
- 生成方式：`bench/locomo-qa.mjs` 的 extractive/rule 路径，不是 LLM 生成；官方文件 import 的 `bert_score` 在 QA 路径未使用，wrapper 注入 stub。
- 证据：`docs/evidence/4.9.32-locomo-official.json`、`.jsonl`、`.txt`；全量内部报告 `docs/evidence/4.9.32-locomo-full.json`。
- 仍未做：官方 judge 下的 LLM 答案准确率、官方排行榜提交。要提升到 LLM 口径，需要 `OMNI_QA_API_KEY` 或本地 ollama 端点；本机当前没有。

## 2. LongMemEval 官方分数

- 当前结果：500 题、K=50，官方 `print_retrieval_metrics.py` 输出 `recall_all@5=0.8574`、`ndcg_any@5=0.9979`、`recall_all@10=0.9553`、`ndcg_any@10=0.9979`；内部 `recallAnyAtK=0.998`、`mrr=0.998`。
- 证据：`docs/evidence/4.9.32-longmemeval-official.jsonl`、`.txt`；内部报告 `docs/evidence/4.9.32-longmemeval.json`。
- 仍未做：官方 GPT-4o QA `evaluate_qa.py` 的 accuracy。现有数字是检索指标，不能写成 QA accuracy。

## 3. 真实用户与社区

- 现状：仓库 public；1 star、0 fork、1 个 self issue；没有 10 个独立用户、3 个外部 issue/PR、第三方复现。
- 执行人：项目外部真实用户与社区维护者。
- 验收物：脱敏用户清单、issue/PR 链接、第三方复现记录、修复记录。
- 不能由本机替代：助手不能制造真实用户或第三方复现。

## 4. macOS 真机验收

- 当前结果：GitHub Actions `macos-15` arm64 真机，`installer -pkg` 安装成功；`doctor` 5 ok / 3 warn / 0 fail；HTTP `/health` 返回 `{"ok":true,"version":"4.9.32"}`；MCP initialize 返回 `"name":"omni-memory"`。
- 证据：`docs/evidence/macos-4.9.32/_temp/doctor.json`、`health.json`、`mcp.json`、`pkg-signature.txt`、`pkg-codesign.txt`、`status.json`；构建日志 `docs/evidence/4.9.32-macos-run.log`。
- 边界：`pkgutil --check-signature` 为 `no signature`，`codesign -dv` 为 `Signature=adhoc`、`TeamIdentifier=not set`；不是 Apple Developer ID 签名/公证。真机是 GitHub 托管 runner，不是用户自有 Mac。

## 5. 独立安全审计

- 当前结果：OpenSSF Scorecard v2.6.0 成功；CodeQL JavaScript/TypeScript `security-extended`、Semgrep `p/ci`、Trivy fs HIGH/CRITICAL、`npm audit --omit=dev` 均成功；main 分支保护已启用（禁 force push/删除，要求 conversation resolution）。
- 证据：`docs/evidence/scorecard/scorecard.sarif`、`docs/evidence/security/semgrep-sarif/semgrep.sarif`、`docs/evidence/security/trivy-sarif/trivy-results.sarif`、`docs/evidence/security/dependency-audit/npm-audit.json`。
- 边界：这是第三方自动化审计，不是独立人类/第三方安全团队出具的报告；没有渗透测试、人工代码审计结论或发现项复测记录。

## 6. 商业许可法律审阅

- 现状：`LICENSING.md` 框架、AGPL 双轨说明、依赖许可证清单；没有执业律师意见。
- 执行人：执业律师。
- 验收物：律师审阅意见、条款修改记录、最终商业授权合同模板。
- 不能由本机替代：框架文本不是法律意见。

## 7. Authenticode 独立安装器

- 当前结果：Windows 4.9.32 NSIS 自包含安装器，`dist\OmniMemory-4.9.32-setup.exe`，40,113,448 bytes，SHA-256 `63f39fc6233a867a68309d390d78c04ed204df15219ece913358c07f1024c68c`；签名者 `CN=Omni Memory Self-Signed Test, O=Omni Memory, C=CN`，thumbprint `90C1D379607D3BDA8385C3D9550AA37C2B2F9AD0`；临时信任后 `verifiedStatus=Valid`，未信任时 `UnknownError`（根证书不受信任）。
- 证据：`dist\OmniMemory-4.9.32-setup.exe.signature.json`、`docs/evidence/4.9.32-windows-installer.log`。
- 边界：测试证书自签，不是公共受信任 EV/OV 证书，没有 RFC 3161 时间戳；不能写成生产受信任签名。

## 统一归档格式

每个外部验收项完成后，在 `docs/evidence/` 放一个目录：`<item>/README.md`（设置、命令、结果）、原始日志、必要截图/报告；并在 `docs/OPEN-GAPS.md` 的外部验收表把对应行改为“已验收”，附证据链接。没有证据不得改状态。

