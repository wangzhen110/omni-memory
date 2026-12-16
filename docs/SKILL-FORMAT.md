# Skill 经验卡格式（4.11.0）

Skill 经验卡是可复用的操作经验，存为 `notes` 表中的一条 note，`subtype = "skill"`，结构化步骤放在 `struct_json`。普通笔记不填 `subtype`，行为与旧版完全一致。

## 字段规则

- `subtype`：仅 `kind=note` 可用，取值只接受 `"skill"`。
- `struct`：`subtype="skill"` 时必填，必须是对象，序列化后不超过 8000 字符。
  - `trigger`：必填，非空字符串，最多 200 字；说明「什么时候该用这张卡」。
  - `steps`：必填，1–10 条非空字符串；说明「按什么顺序做」。
  - `boundaries`：必填，0–10 条非空字符串；说明「哪里不适用、什么时候停」。
  - `whenNot`：可选，最多 10 条非空字符串；反例场景。
  - `tests`：可选，最多 20 项；验证方式或检查点。
- `text`：仍必填，不超过 4000 字，是一句话摘要；无 `problemKey` 也允许。
- `problemKey` / `solutionStatus` / `evidence`：与普通经验笔记一致，可配合使用。

校验不通过会直接抛错，不写入数据库。

## 真实示例（Windows 测试临时目录 EBUSY）

```json
{
  "kind": "note",
  "subtype": "skill",
  "problemKey": "ebusy: 删除临时目录失败",
  "solutionStatus": "verified",
  "evidence": "test/review-4.10-refs.test.mjs 先 app.cleanup() 再 rmSync 后通过",
  "text": "Windows 下测试清理临时目录报 EBUSY 时，先关闭 SQLite 连接并释放 store，再带 maxRetries 重试删除。",
  "struct": {
    "trigger": "Windows 测试 teardown 删除临时目录报 EBUSY 或 EPERM",
    "whenNot": ["Linux 容器内权限不足导致的 EACCES"],
    "steps": [
      "在测试 teardown 中先调用 app.cleanup() 或 booted.host.dispose()，确保 SQLite 连接关闭",
      "再执行 rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })",
      "清理失败不要让产品测试失败，可记录后忽略"
    ],
    "boundaries": [
      "仅适用于测试或进程内已持有连接句柄的场景",
      "生产数据目录删除前必须先停服务并确认备份"
    ],
    "tests": ["node --test test/review-4.10-refs.test.mjs 连续运行两次无 EBUSY"]
  }
}
```

## 诱饵示例（不应被当作 skill）

下面这条普通笔记包含与上面几乎相同的关键词，但没有 `subtype: "skill"`：

> Windows 下删除临时目录可能报 EBUSY，记得先关掉占用它的程序。

它只是陈述现象，没有可执行的步骤与边界。`memory_search(subtype:"skill")` 必须排除它；检索时即使它和技能卡同时命中，`memory_context` 也只给真正的技能卡加 `【技能】` 前缀。

## 各入口行为

- `memory_write`：写入技能卡，返回结果带 `subtype: "skill"`；重复写入相同摘要时补齐/更新 `subtype` 与 `struct_json`。
- `memory_search`：新增 `subtype: "skill"` 过滤；技能卡的命中对象带 `subtype` 与 `trigger`，普通笔记不带。
- `memory_get`：技能卡返回解析后的 `struct` 对象；普通笔记不返回 `struct`。
- `memory_context`：技能命中行在 `[note#id]` 后加 `【技能】` + `trigger`（截断 60 字），整行仍计入 1800 字符预算。
- `memory_solution_report`：复用技能卡后照常回写成功/失败/过期，`success` 会标 `verified` 并累加复用次数。
- CLI：`omni write --kind note --text "..." --subtype skill --struct '<JSON>'`；`omni search 关键词 --subtype skill`。