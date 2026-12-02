# 全息记忆 4.9.8 独立复核与修复交接

评审日期为 2026-12-02。修复提交为 `0d7b275`，复核检出为 `8a38426`，报告所列 `f2d0423` 与该检出之间的提交仅涉及文档。工作区另有依赖清单等用户改动。本轮测试使用本机已安装依赖，独立核查范围为 OM-07 至 OM-11、相关接口契约、本机健康状态与 Git 引用。云主机记录引自完成报告。

| 编号 | 级别 | 发现 | 关联 |
| --- | --- | --- | --- |
| OM-12 | P1 | Node 22 导出的 JSON 备份会丢失旧记录的 NUL 后缀 | OM-10、FR-59 |
| OM-13 | P2 | Node 24 的事实读取仍返回结构化字段中的 NUL 后缀 | OM-10、FR-59 |
| OM-14 | P2 | 损坏的项目身份文件被误认成有效身份 | OM-08 |
| OM-15 | P2 | 按请求切换工作区后，代码包把未修改的文件标成 stale | OM-07、OM-08 |

## OM-12 · Node 22 导出丢失旧记录字节

在隔离 SQLite 库写一条普通笔记，再将该行正文更新为 `Fixture backup prefix\u0000Fixture suffix`。两个版本读到的磁盘 `hex(text)` 完全相同，末尾均含完整后缀。使用 `memory_export` 导出并解析 JSON。Node 22.22.2（SQLite 3.51.2）只保存 `Fixture backup prefix`，Node 24.22.3（SQLite 3.54.1）保存完整正文。用户在 Node 22 导出后换机恢复时，丢失的后缀无法从该 JSON 找回。FR-59 要求可移植备份保留原始后缀。 [备份快照](../lib/store.mjs#L2702) · [备份序列化](../lib/store.mjs#L2771) · [设计契约](DESIGN.md)

**建议与验收。** 备份读取须绕开有截断差异的 SQLite TEXT 转换。优先确认受影响的文本列，再通过 SQL BLOB 或 hex 读取验证可逆编码。用 Node 22 导出、Node 24 导入，再反向互换，逐列比较导出前后的 `hex()`。覆盖 note、fact 和 chunk，并单独验证正常文本、空字符串和 SQL NULL。公开读取仍按前缀规则返回。

## OM-13 · 事实字段未统一应用 NUL 前缀规则

在隔离库创建事实，将其 `object` 更新为 `Fixture Beta\u0000Fixture suffix`。用 `memory_get` 和 `memory_search({mode:'enumerate',kind:'fact'})` 查询。Node 22 两个入口都返回 `Fixture Beta`，Node 24 两个入口都带上 `Fixture suffix`。两条路径处理了 `text`，却直接返回事实三元组。调用方读取事实时仍得到与运行时相关的结果。 [按 ID 读取](../lib/tool-definitions.mjs#L1112) · [时间枚举](../lib/search.mjs#L1314)

**建议与验收。** 统一处理事实公开字段，至少覆盖 `subject`、`relation`、`object` 和 `source`。检查 ranked、hybrid 与 timeline 是否有同类字段。双版本分别按 ID 和时间查询同一旧事实，断言各字段均返回预期前缀，库内原始字节完整。

## OM-14 · 损坏的身份文件触发伪项目

在没有 Git 的临时目录创建 `.omni-project`，写入无效 JSON，再把目录作为 `memory_context` 的 `cwd`。实测返回 `proj:broken#29b19c`，来源显示 `cwd 参数（.omni-project）`。根目录检查只看文件存在，后续解析器读不到有效项目键时回退到路径散列。助手因而会把解析失败的目录当成真实项目。 [身份探测](../hosts/shared/project-root.mjs#L26) · [按请求解析](../hosts/shared/context-tool.mjs#L119) · [存储层身份解析](../lib/store.mjs#L294)

**建议与验收。** 让探测和 scope 解析使用同一份经校验的身份结果。验证无效 JSON、缺少或无效项目键、有效父级身份及独立 Git 回退。无有效身份且无 Git 根的目录应返回 global，来源应与实际采用的信号一致。

## OM-15 · 跨项目调用用错文件校验目录

用 A 项目启动宿主，在 B 项目创建并索引 `fixture.mjs` 导出的 `uniqueBSymbol`。在文件刚索引后，调用 `memory_context({cwd:B,query:'uniqueBSymbol'})`。scope、符号与路径均来自 B，但 `project.stale=1`。同一宿主直接以 B 的 `root` 和 `scope` 调 `project_context`，结果为 `stale=0`。适配器把解析出的 scope 传给代码包，丢掉了请求的项目根。 [上下文中的代码包参数](../hosts/shared/context-tool.mjs#L229) · [索引根目录默认值](../lib/tool-definitions.mjs#L1746)

**建议与验收。** 将按请求识别到的项目根用于代码索引及文件校验。显式 scope 缺少 cwd 时，使用其索引记录关联的根，或说明无法校验。以 A 启动、查询 B 时，B 的未变文件须显示 `stale=0`。更改 B 后同样调用须显示 `stale=1`。再覆盖同名文件在 A 和 B 同时存在的情况。

## 上轮项目复核

- **OM-07**。显式 global 排除启动项目代码包的原场景通过。具体项目的文件状态边界见 OM-15。
- **OM-08**。普通目录和不存在路径回退 global，合法身份目录和 Git 子目录的测试通过。损坏身份文件见 OM-14。
- **OM-09**。长 scope 回归通过，正文、命中数、1800 字符上限及范围哈希均符合测试断言。
- **OM-10**。原 note 样本的公开读取与磁盘保留测试通过。跨版本导出和结构化事实读取尚有缺口，见 OM-12、OM-13。
- **OM-11**。产品门确认事件身份、回填标志、owner ID 和来源。普通错证与仅保留 ranked 的两项负控通过。

## 独立验证

- Windows Node 22.22.2 和 Node 24.22.3 分别按 `test/*.test.mjs` 运行全量测试。两版各 654 项通过，定向各 6 项通过。
- 中文产品门、文档一致性和提交日志检查通过。本机 `/health` 返回 4.9.8、30 个工具。远端 `main` 为 `8a38426`，未发现 `v4.9.8` 标签。

请按编号记录修复提交、复测命令和实际结果。 [4.9.8 完成报告](COMPLETION-4.9.8-2026-12-02.md) · [4.9.7 独立复核](REVIEW-4.9.7-2026-12-02.md)
