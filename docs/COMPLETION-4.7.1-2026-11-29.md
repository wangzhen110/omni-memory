# 全息记忆 4.7.1 完成报告（2026-11-29）

## 1 定位

4.7.0 把检索层（session 0.7444 / turn 0.5198，带闸门）和答题层的**确定性基线**（accuracy 0.1189）落了数，但答题层的 LLM 路径一直只有代码、没有数字，文档里写着“本环境没有 key”。本轮只补这一件事：拿到用户提供的 OpenAI 兼容端点后，把同一条 500 题子集跑出 LLM 生成 + LLM 判分的正式结果；顺手把“跑一半余额耗尽就整轮报废”这条脆弱性修掉。不改检索与存储路径，因此定为 4.7.1（补测版），4.7.0 的 tag、Release 与包内容不动。

## 2 答题层 LLM 数字：0.1189 → 0.4419

同一 500 题子集（`--seed 42` 分层抽样、`--ctx 2` 语料、top-10 检索），生成与判分都用 `gpt-6.2-sol`（temperature 0）：

- **accuracy 0.4419** / token F1 **0.4103** / 同批 evidence recall@10 **0.4920**；387 判分题 + 113 道 category 5 对抗题排除（判分器判不了“拒答”，单列不计入）。
- 分类型（accuracy / token F1）：单跳 212 题 0.5519 / 0.4760；时间 81 题 0.4691 / 0.4515；多跳 71 题 0.1690 / 0.2564；开放域 23 题 0.1739 / 0.1357。
- 成本实测：**3,164,799 token**（prompt 3,155,432 + completion 9,367，887 次调用 = 500 次生成 + 387 次判分），**6,330 token/题**，墙钟 40.8 分钟。按同单价外推全量 1,982 题约 1,250 万 token（不是 4.7.0 文档里估的 1,300–1,400 万）。
- 与确定性路径同表对照：rule 判分 0.1189 → LLM 0.4419，翻了约 3.7 倍；但**多跳只从 0 到 0.169**，同批 evidence recall 只有 0.492——瓶颈在检索（category 1 的证据常年不在前 10），不在生成。这条结论决定了下一步该做跨 session 证据聚合，而不是继续换生成模型。

**这份分数也不能和 mem0 的 92.5 同桌。** 三条理由都写在 `docs/BENCHMARKS.md` §3.1：检索层不是同一套、判分器是本仓库的 YES/NO 判等提示词而非官方 LoCoMo judge 且无人工抽检、子集是我们自己的分层抽样而非官方切分。它的唯一用途是内部可比。

## 3 跑测加固：让断点不再吃掉已花的 token

上一轮 500 题在 `403 INSUFFICIENT_BALANCE` 处整轮崩掉，已经花掉的 token 一个都没留下。这轮先修再跑：

- `bench/locomo-lib.mjs` 新增 `isRetryableStatus`（只认网络错误与 408 / 425 / 429 / ≥500；401 / 403 明确不重试，欠费重试只会白烧）与 `withRetry`（默认 3 次、1s → 2s → 4s、`sleep` 可注入，便于用假时钟测退避）。
- `bench/locomo-qa.mjs` 的 `llmComplete` 整体走重试，抛出的错误带 `retryable` 标记；新增 `--checkpoint N`（默认 50）每 N 题落一个 `partial: true` 的中间 JSON，`--resume` 只认最后一份 partial、按 `index + question` 逐题校验、把已答的 token 累计进 `tokenAccounting.resumedFrom`；最终指标按 `index` 排序后计算，避免续跑打乱顺序影响并列判分。
- README 同步写明语义边界：完整报告的 records 是裁剪过的，跑完之后再 `--resume` 等于重跑。

## 4 文档更正

- 撤掉 4.7.0 里“LLM 路径已接好但本环境没有 key，本轮没有 LLM 数字”和“500 题约 350 万 token”两句已被实测推翻的话，换成实测值与实测成本。
- 两处 4.7.0 笔误：`docs/REMEDIATION-BACKLOG.md` 的 turn `0.5124` → `0.5114`；`CHANGELOG` 与 BACKLOG 的 token F1 `0.1138` → `0.1126`（以 `docs/evidence/locomo-qa-4.7.0.json` 为准）。

## 5 代码改动

- `bench/locomo-lib.mjs`：导出 `isRetryableStatus`、`withRetry`。
- `bench/locomo-qa.mjs`：`llmComplete` 包重试；`--checkpoint` / `--resume`；records 排序后再算指标；report 增 `resumedFrom`。
- `test/locomo-qa.test.mjs`：+2 条（重试分类、退避与放弃）。
- 文档：`docs/BENCHMARKS.md` §3.1 加 LLM 列与不可比说明、`docs/CHANGELOG.md` 4.7.1 段、`docs/REMEDIATION-BACKLOG.md` 4.7.1 段、`bench/README.md` 长跑与成本段、`README.md` / `docs/DESIGN.md` 用例数与版本号。

## 6 测试

604 → **606**，本机 606/606 全过。云主机同轮复跑 606 条：601 pass / 0 fail / 5 skip（3 条 Windows-only launcher/path-key 跳过 + 2 条数据集缺失跳过，与 4.7.0 同因）。这条不是形式步骤：它验证的是 4.7.0 修的 `existsSync` 守卫在新提交下依旧生效。

## 7 证据（取自 docs/evidence/4.7.1.json）

```
606 tests / 606 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 112261.4212
# 10k rows: seed=472ms p95=54.1ms max=59.2ms hitTotal=200 total=1648ms
# 100k rows: seed=5241ms p95=65ms max=65.1ms hitTotal=200 total=6654ms
# 1000-file cold 198ms · warm 170ms · budget 2000ms
```

`tapSha256` = `2801fea7a7217c5afeeef617319bfd30e70459f6cf5d35474ccabe0d144cbd05`（136,231 B）。云主机 TAP 在 `docs/evidence/4.7.1-vm.tap`（sha256 `24319ac8898fa57d8067398501def97e09752f827314e32f16b854b65164dde2`，63,960 B），落证文本 `docs/evidence/4.7.1-vm.txt`。LLM 答题原始报告 `docs/evidence/locomo-qa-4.7.1-llm.json`。

## 8 发布链

- 内容提交本地 `f891b092534c7a77bbd737ca27ab1f0c73b9d68f` → 推送通道改写后远端 `e02df2fe87d69e506094038b2197ebc1c2ff9cb1`（tag `v4.7.1` 与 Release 指向它）。SHA 变化来自推送通道，以远端为准。
- 云主机 `reset --hard e02df2fe` 后实跑并发回证据，`HEAD=e02df2fe87d69e506094038b2197ebc1c2ff9cb1`。
- `npm run check` 在 `e02df2fe` 上 exit 0（当时 `update log covers 198 recorded commit hashes`，retrieval-gate session 0.7424 / nDCG 0.5692、turn 0.5198）。此后 main 只追加 docs 提交（`docs/evidence/4.7.1.json`、`4.7.1-vm.*`、本报告、update-log），`git diff e02df2fe..<当前 HEAD> -- lib/ test/ scripts/ package.json package-lock.json` 为空。

## 9 取舍与仍缓

- **不做**：换更大的生成模型刷多跳分数。多跳卡在 evidence recall 0.492，换模型只是让同样的错证据答得更漂亮。
- **不做**：给 LLM judge 加人工抽检。单次抽检不构成统计结论，成本也不低；真要提可比性，得整套换成官方 judge 脚本，那是另一个量级的改动。
- **仍缓**：跨 session 证据聚合（turn category 1）、keyset 分页 + 只读事务、门禁三处收拢、TAP→evidence 的密码学绑定。前两条是下一轮主线，后两条属结构性债。
