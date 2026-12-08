# 影子事实人工抽样（4.9.31 / 2026-12-08）

目的：验证 `lib/shadow-facts.mjs` 的候选是否足以进入 `facts`。抽样口径为最近 2000 条活跃 notes 中按时间倒序的前 20 条候选；只读生成，不写库。

复现命令：

```powershell
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';import {extractFactCandidate} from './lib/shadow-facts.mjs';const db=new DatabaseSync('C:/Users/Administrator/.dsh/memory/omni.db',{readOnly:true});const rows=db.prepare('select id,text from notes where deleted_at is null and superseded_by is null order by ts desc limit 2000').all();let n=0;for(const r of rows){const c=extractFactCandidate(r.text);if(c){console.log('#'+r.id+'\t'+c.subject+' | '+c.relation+' | '+c.object);if(++n>=20)break}}"
```

## 抽样结果

| # | note | 候选（subject · relation · object） | 判定 | 理由 |
|---:|---:|---|---|---|
| 1 | 2460 | assertStableNodePath 返回 · 仍 · 宿主原生路径 | FP | 主语是动作片段，不是稳定对象 |
| 2 | 2447 | (GB/T 8358-2006) 测试求得圆股钢丝绳 6×19W+IWS-6 型 · 最小破断拉力 · 37 kN | AMBIG | 物理事实可能成立，但主语是测量上下文，不适合直接做图谱节点 |
| 3 | 2371 | 用户已明确指出旧概念稿里 · 三瓣圆形 SVG · AI 编造的 | FP | 把从句切成了三元组 |
| 4 | 2359 | 用户对后续所有项目评审 · 交付要求 · 每次评审都形成可交接文档 | AMBIG | 关系/值有语义，主语仍是长从句 |
| 5 | 2355 | 官方内容介绍 · 180天 · 示例，不是规定值 | FP | 180天不是该主语的属性 |
| 6 | 2199 | 全服邮件 · to · 空或 all | TP | 配置字段语义明确，可作为对象属性候选 |
| 7 | 2176 | 弹层打开时 drawToast · y 改 · CONTENT_TOP+96 不压按钮 | FP | 主语含条件从句 |
| 8 | 2171 | LoCoMo 准确率 · 天花板 · 证据召回率，不是模型与提示词 | FP | “天花板”不是关系名，值是解释句 |
| 9 | 2169 | LoCoMo 多跳 cat1 accuracy 卡在 0.2817 · 解 · 瓶颈是候选覆盖不是推理链 | FP | 把结论句切成主谓宾 |
| 10 | 2165 | LoCoMo 答题层从 0.4419 抬到 0.6615 · 杠杆不 · 换模型 | FP | 关系被截断 |
| 11 | 2133 | 画像分区整节丢失 · 坑 · addSection 早退会让整节 note 消失 | FP | “坑”不是关系名 |
| 12 | 2014 | 可以根据它来判断跟踪 · 是否 · 同一次触摸过程 | FP | 情态从句作主语 |
| 13 | 1808 | number forwardY 表示听众 · 前向方向在同一笛卡尔坐标系中作 · 位置值 | FP | 主语是代码注释片段 |
| 14 | 1764 | 这个字符串必须是不长于 123 字节 · UTF-8 文本（不 · 字符） | FP | 参数说明被切开 |
| 15 | 1763 | 这个字符串必须是不长于 123 字节 · UTF-8 文本（不 · 字符） | FP | 同上，重复候选 |
| 16 | 1739 | 值为 json 时，返回 · 数据 · JSON，返回后会对返回的数据进行一次 JSON.parse | FP | 条件句作主语 |
| 17 | 1679 | 参数 function listener 小游戏隐藏到后台事件 · 监听函数 · 来源 https | FP | URL 与说明混入 |
| 18 | 1667 | 以微信客户端字体大小中 · 设置 · 准 1.5.0 SDKVersion ... | FP | 文档表格拼接 |
| 19 | 1666 | 以微信客户端字体大小中 · 设置 · 准 1.5.0 SDKVersion ... | FP | 同上，重复候选 |
| 20 | 1665 | 以微信客户端字体大小中 · 设置 · 准 1.5.0 SDKVersion ... | FP | 同上，重复候选 |

## 裁决

- 20 条中 1 条可直接用（TP），2 条需要改写主语（AMBIG），17 条为误报（FP）。
- 直接可用率 5%，远低于自动晋升所需的精度；**4.9.31 不把 shadow 候选写入 facts/edges**。
- 保留 shadow 报告作为人工线索，不把正则升级成未审核写入器。后续若要做晋升，必须先有人工确认界面或更强的实体/关系抽取，不在本版扩权。
- `note_candidates` 仍有 1 条 pending，按既有候选队列人工复核，不自动合并。

## 4.9.32 后续（2026-12-08）

4.9.31 的“不晋升”只针对**未经人工确认的自动晋升**。4.9.32 增加的是显式人工 review 通道，不是把旧影子候选批量写入：

- `lib/fact-writeback.mjs` 先从 note 原文重新抽取三元组，review 的三元组必须与当前 note 完全一致；note 已删除/被替代/contested、subject 是路径/版本/URL 等噪声、relation 不在对象层 schema、三元组含否定/疑问/指令、object 过长，都会被拒绝。
- `score` 由 relation known、subject/object 质量、reviewer 签名、note source 等组成，默认阈值 0.9；低于阈值即使 `approve` 也拒绝。
- 写入前检查同 subject+relation 的 active fact：不同 object 默认 `blocked-invalidation`，必须显式 `--allow-invalidate` 才 supersede；写后回查 `facts` 与 `edges`，未真正落库则报 `write-unverified`。
- 生产库实际执行：note `2493`（“全息记忆的当前发布版本是 4.9.32”），review 文件 `docs/evidence/writeback/review-4.9.32.json`，reviewer 为 `doubao-main-agent (user-authorized)`；`--apply --allow-invalidate` 后 fact `76`/edge `76` 写入，旧 fact `75`（4.9.31）被 supersede。报告见 `docs/evidence/4.9.32-writeback.json`。
- reviewer 是代理而非独立人工，不能写成“人工已复核”；它证明的是写回链路和门禁可执行，不是第三方背书。
