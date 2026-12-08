# 4.9.33 第八轮审查整改记录

日期：2026-12-08
基准：`C:\Users\Administrator\Desktop\全息记忆-审查报告.html`（4.9.31 tag `dc6b5a64`，第八轮审计）
当前代码：4.9.33（schema 25）

## 裁决

审查报告列 39 条累计项：22 条已关闭、2 条部分修、13 条开放（P0/P1 为 0/0），新增 M10–M17。按「先复核事实、收益、风险与替代方案」逐条核对后，本轮只处理新增 8 条；存量 #8/#13/#15/#16/#18/M8 继续观察。理由：新增项中 M13/M15/M16/M12/M17 是低风险局部修，M10/M11 是同一件事的两面，M14 与 M13 共用错误出口；存量项要么是大改（#8 store 拆分、#13 docs 体量），要么是全局架构（#15 lastSearchProfile、#16 i18n），收益不足以在本轮冒险。

## 逐项结果

| 项 | 事实复核 | 处理 | 状态 |
|---|---|---|---|
| M13 网关回显上游错误 | `request.on('error')`、认证异常、顶层 catch 都把 `error.message` 拼进响应体 | 新增 `sendError()`；响应体只留固定串，详细错误写 stderr；502 回归断言不含 `ECONNREFUSED`/`127.0.0.1`/`connect ` | 已关闭 |
| M14 headersSent 后追加 JSON | 上游 pipe 中断时 `res.end(JSON.stringify(...))` 污染半截响应 | `sendError()` 检测 `headersSent` 后改为 `res.destroy()`；上游响应流也监听 `error` | 已关闭 |
| M15 58 MB pkg 未忽略 | `git status` 出现 `?? docs/evidence/macos-arm64/`，`.gitignore` 只覆盖 `dist/` | 增加 `docs/evidence/**/dist/`、`docs/evidence/**/_temp/`、`*.pkg`；`git check-ignore -v` 两条命中 | 已关闭 |
| M16 schema 24 迁移重复 | `MIGRATIONS[24]` 与 `migrate()` repair 块逐字节重复 | 删除 repair 块；v24 保留历史建列，v25 负责删列；迁移表长度断言仍强制唯一真源 | 已关闭 |
| M10 五列是纯函数 | `direction` 生产库 29/29 为 `forward`；五列全由 category 决定，无规则集版本 | schema 25 删除五列；`describeRelation()` 现算；`apply-relation-schema` 不再写派生列 | 已关闭 |
| M11 谓词无别名 | 29 个 rel 名收敛为 5 个概念；`relations.aliases` 原为空 | 新增 `lib/relation-aliases.json`，29 个写法映射到 5 个 canonical；`relations.aliases` 存 durable 归一；`4.9.x Release` 与裸版本号走模式匹配 | 已关闭 |
| M12 争议降权失真 | 0.7 作用在融合前词法分，最终分是 `rrf + boost + exact` | 0.7 移到 `finalizeHits()`，最终排序统一应用；`contradict` 6 条回归通过 | 已关闭 |
| M17 写入端仍产噪声 | `entity-quality` 只在读路径过滤，`insertFact()` 仍无条件写 entities | `insertFact()` 写实体前调用 `isNoiseEntity()`；新增写入端回归；历史 53/68 噪声行保留 | 已关闭（新增行） |
| #8/#13/#15/#16/#18/M8 | 与报告一致，属于存量或大改 | 继续观察，不冒充已修 | 缓做 |

## 生产库只读审计（4.9.33 代码）

- 数据库：`C:\Users\Administrator\.dsh\memory\omni.db`，schema 24，54,693,888 bytes；安装 4.9.33 后由 v25 迁移删列。
- 关系：29 个写法 → 5 个 canonical（版本 8、位置 4、主机 2、凭据 2、属性 13）；`mapped=29`、`unmapped=0`、`aliased=29`。
- 实体：68 行，保留 15、噪声 53（77.9%）；活跃事实 30、待审候选 1。
- 活跃边源实体 10 / 目标实体 30，仍是「主体→叶子」的薄对象层，不能写成完整图。

## 未覆盖项

- 报告自己承认：全量 741 条没有跑完，实际只跑 4 个文件 13 条；云主机 741/734 pass/7 skip、LoCoMo、LongMemEval、macOS 真机、独立安全审计来自 `docs/evidence`，不是本机复现。
- 网关 TLS 与真实反向代理链路未做端到端压测。
- M17 只阻止新增噪声，生产库已有 53 行历史噪声不删除；M10/M11 不重写历史 `facts/edges` 的 rel 值，只在读时归一。
- 外部三项（真实用户/社区、律师审阅、公共受信任 Authenticode）仍未完成，不由本轮自测代替。
