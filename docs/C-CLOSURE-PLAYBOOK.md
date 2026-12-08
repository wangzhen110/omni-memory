# 外部验收项移交手册（4.9.31）

本页只写“怎么把外部验收项交给外部执行人完成”，不把外部结果写成已完成。每项都给出输入、执行人、验收物和不能由代码替代的原因；这些不是项目内可修复缺口，不计入 `docs/OPEN-GAPS.md` 的项目缺口计数。

## 1. LoCoMo 官方 QA 分数

- 输入：官方 LoCoMo 数据、官方 QA 脚本、一个可调用的答案生成模型、官方 judge 配置。
- 执行人：有模型端点与 judge 权限的人。
- 步骤：按 `bench/public-retrieval.mjs` 的检索结果生成官方格式预测 → 用官方 judge 评分 → 把配置、模型名、prompt、原始输出和分数归档到 `docs/evidence/`。
- 验收物：官方 judge 输出的 QA 准确率 + 可复现命令 + 数据版本。
- 不能由本机替代：本仓库只做检索层，没有答案模型与官方 judge。

## 2. LongMemEval 官方分数

- 输入：LongMemEval 数据集、官方 harness、模型端点、judge。
- 步骤：按官方 harness 的输入格式导出记忆检索结果 → 跑官方评分 → 归档完整日志。
- 验收物：官方分数、设置、失败样本清单。
- 不能由本机替代：数据集大且需要模型端点/judge，本地无端点。

## 3. 真实用户与社区

- 输入：至少 10 个独立用户、3 个外部 issue/PR、1 个第三方复现。
- 步骤：发布可安装版本 → 收集真实使用反馈 → 把 issue/PR 链接、复现步骤、修复记录归档。
- 验收物：用户清单（脱敏）、issue/PR 链接、第三方复现记录。
- 不能由本机替代：助手不能制造真实用户或第三方复现。

## 4. macOS 真机验收

- 输入：一台真实 Mac（Intel 或 Apple Silicon）、Xcode Command Line Tools、Node 22/24。
- 步骤：`bash scripts/install-posix.sh` → `omni doctor` → MCP initialize → HTTP `/health` → 面板打开 → 卸载。
- 验收物：真机截图/日志、`doctor` 输出、MCP/HTTP/面板冒烟记录。
- 不能由本机替代：当前只有 Windows 与 Linux CI，没有 Mac 设备；`install-posix.sh` 只做了语法与平台拒绝验证。

## 5. 独立安全审计

- 输入：威胁模型 `docs/THREAT-MODEL.md`、审计清单 `docs/AUDIT-CHECKLIST.md`、可运行版本。
- 执行人：独立第三方安全团队。
- 验收物：外部审计报告、发现项等级、修复复测记录。
- 不能由本机替代：自审不算独立审计。

## 6. 商业许可法律审阅

- 输入：`LICENSING.md`、商业授权合同模板、AGPL 双轨说明。
- 执行人：执业律师。
- 验收物：律师审阅意见、条款修改记录、最终合同模板。
- 不能由本机替代：框架文本不是法律意见。

## 7. Authenticode 独立安装器

- 输入：代码签名证书（EV/OV）、独立构建机、签名流水线、时间戳服务。
- 步骤：构建安装器 → 签名并加时间戳 → 在干净 Windows 上双击安装 → 用 `signtool verify /pa` 验签。
- 验收物：可双击安装包、安装器自身签名、验签日志。
- 不能由本机替代：当前只有 `npm run setup` 的发布清单验签路径，没有代码签名证书。

## 统一归档格式

每个外部验收项完成后，在 `docs/evidence/` 放一个目录：`<item>/README.md`（设置、命令、结果）、原始日志、必要截图/报告；并在 `docs/OPEN-GAPS.md` 的外部验收表把对应行改为“已验收”，附证据链接。没有证据不得改状态。
