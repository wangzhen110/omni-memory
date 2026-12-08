# 全息记忆 4.9.33 发布说明

日期：2026-12-08
基线：4.9.32（tag `v4.9.32`，commit `70fea3699277542aadd07712e5f0312741ea5a0d`）

4.9.33 处理第八轮审查报告新增的 M10–M17 八条：网关错误脱敏、流式响应保护、证据目录忽略、关系 schema 去缓存、谓词别名归一、争议降权位置、实体写入端过滤。存量 #8/#13/#15/#16/#18/M8 继续观察，不冒充已修。

## 重点变化

### 关系层：删除派生列，收敛谓词

- schema 25 删除 `relations.direction / subject_kind / object_kind / validity / description` 五列。它们全部由关系名和一条正则决定，持久化只会形成没有规则集版本的陈旧缓存。
- `lib/relation-aliases.json` 把生产库 29 个写法收敛为 5 个 canonical：版本（8）、位置（4）、主机（2）、凭据（2）、属性（13）。
- `relations.aliases` 只存 durable canonical；`npm run classify:relations -- --apply` 不再写派生列，默认 dry-run。
- 版本标签支持 `4.9.33 Release` 与裸 `4.9.33` 模式，后续发版无需改别名文件。
- `npm run audit:layers` 改报「谓词数 / canonical 数 / 未映射数」，不再用「已分类 %」代替归一化。

### 网关：错误脱敏与流式保护

- `sendError()` 统一网关错误出口：响应体只留 `authentication unavailable`、`upstream unavailable`、`internal gateway error` 等固定串，`error.message` 只写 stderr。
- 上游已发送响应头后中断时改为 `res.destroy()`，不再把 JSON 追加到半截响应体。
- 新增 502 回归，断言响应体不含 `ECONNREFUSED`、上游地址或 `connect `。

### 检索与实体

- `contested` 的 0.7 降权从融合前词法分移到 `finalizeHits()`，纯词法、RRF 融合和 rerank 路径统一在最终分上生效。
- 事实写入 `insertFact()` 在写 `entities` 前调用 `isNoiseEntity()`；版本号、路径、URL 和指令句不再新增为图节点。读路径过滤保留为历史行兜底。

### 工作树卫生

- `.gitignore` 增加 `docs/evidence/**/dist/`、`docs/evidence/**/_temp/`、`*.pkg`；58 MB macOS 安装包与机器本地临时 JSON 不再进入版本库。

## 验证摘要

- 全量 `npm test`：752 tests / 752 pass / 0 fail（TAP 真值，Windows Node 24.23.0）。
- 定向 21 条通过：网关 5、关系迁移 1、争议 6、实体写入 1、实体质量 6、分层审计 2。
- 生产库副本迁移：schema 24 → 25，`relations` 只剩 `name/cardinality/aliases/updated_at`，facts 76 条不变。
- 生产库只读审计：29 个写法 → 5 个 canonical，0 个未映射；实体噪声 53/68（77.9%），活跃事实 30。

## 仍未闭合

- M17 只阻止新增噪声，生产库已有 53 行历史噪声不删除。
- M10/M11 不重写历史 `facts/edges` 的 rel 值，只在读时归一。
- 存量 #8（store 拆分）、#13（docs 体量）、#15（lastSearchProfile 单例）、#16（i18n）、#18、M8 继续观察。
- 外部三项（真实用户/社区、律师审阅、公共受信任 Authenticode）仍未完成。

## 升级

```bash
npm install -g @local/omni-memory@4.9.33
omni doctor
```
