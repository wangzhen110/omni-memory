# 全息记忆 · 多宿主接入（MCP / HTTP / CLI）

让全息记忆跑在 DSH 之外：Claude Code、Cursor、Cline、Codex CLI、Zed 等任何支持 MCP 的客户端，共用同一个本地 SQLite 记忆库。

零依赖、纯 stdio、单文件入口。

---

## 它是什么，不是什么

`index.js` 里的记忆内核本身不认识宿主，只通过 `apply(ctx)` 用到 4 个必选宿主接口。`hosts/shared/headless.mjs` 把这几个接口实现成一个最小上下文，于是同一份内核不用改一行，就能以 MCP 服务的形式启动。

**能用的**
- 全部 29 个内核工具（24 个 `memory_*` + 5 个 `project_*`），参数与返回和 DSH 内完全一致（同一份定义，不是复制品）
- `memory_context`：一次调用返回用户设定 + 常驻画像 + 与本任务相关的记忆（可选 `trace:true` 看预算与命中理由）
- `memory_rules`：返回工作规则，给不读 resources 的客户端兜底（以上合计 31 个 MCP 工具；全部带 `annotations` 与 `riskLevel`）
- 项目代码索引：`project_sync` / `project_search` / `project_context` / `project_status` / `project_impact` 查询模块、符号、API 契约与反向影响面
- 项目分层：按 `OMNI_PROJECT_DIR`（默认进程工作目录）推导 `proj:<名>#<哈希>`，与 DSH 在同一目录下用的是同一层
- 数据共享：默认指向 `$DSH_HOME/memory/omni.db`，DSH 里存的东西，MCP 客户端直接能搜到；反过来也一样

**用不了的（老实说）**
- **没有自动注入**。MCP 服务没有权限写客户端的系统提示。替代方案是五条规则通道（见下）+ 让模型先调一次 `memory_context`。
- **没有自动转录**。DSH 靠 `session/event` 把原文落库；MCP 协议没有这个事件流，所以 MCP 侧只有显式 `memory_write` 的内容，原文检索（chunk）不会自动增长。
- **没有模型复核、没有 dream 定时校验**。需要 `llm` 与定时器，MCP 侧不提供。
- 星图在独立面板里（`omni serve`），不在 DSH 内嵌界面里。

---

## 怎么把规则真正送到模型

MCP 没有注入点，所以规则准备五条入口。stdio 与 HTTP 的 `initialize.instructions`、`prompts/get`、`resources/read`、`memory_rules` **共享同一份 `RULES_TEXT`**；`omni rules --write` 写同一份托管区块：

1. `initialize` 返回的 `instructions`：完整 `RULES_TEXT`，多数客户端会拼进上下文。
2. `prompts/list` → `prompts/get` `omni-bootstrap`：可以把当前任务一起带进去，返回「规则 + 任务」。
3. `resources/list` → `resources/read` `omni://rules`：模型可主动打开。
4. 工具 `memory_rules`：客户端既不显示 instructions 也不支持 resources 时的兜底。
5. `omni rules --write`：把托管区块写进项目自己的规则文件。

```powershell
node hosts/cli.mjs rules                    # 预览
node hosts/cli.mjs rules --write            # 写进已存在的 CLAUDE.md / AGENTS.md / .cursorrules
node hosts/cli.mjs rules --file CLAUDE.md --write --create   # 指定文件，不存在就建
```

托管区块长这样，幂等：重复执行不会产生 diff，因此可以安全地挂在钩子上：

```text
<!-- omni-memory:rules v2 start · 由全息记忆维护，区块内容会被覆盖，请勿手改 -->
# 全息记忆使用规则

这是一个本地长期记忆服务。它不会自己变聪明，价值取决于你是否按下面的顺序用它。

## 每次开始任务
1. 先调用 `memory_context`，把用户的原始请求（或当前报错）作为 `query` 传进去。
2. 读返回的「用户设定」和「常驻画像」：它们约束你用什么语言、什么风格、避开什么。
3. 读「与当前任务相关」的条目：命中的结论优先于重新摸索；标注 contested 的不要直接依赖。

## 回答事实问题
- 用户问“谁 / 何时 / 先后 / 多少 / 发生了什么”这类事实题，先用 `memory_search({mode:"hybrid", query:"..."})`。hybrid 会先按事件定位，再把事件命中的 owner 原文回填；不传 limit 时默认 22 条预算。
- 事件元组里的 `what` 只是定位指针，不是答案；必须用返回的 `text` 原文作答，尤其是人名、日期、顺序和数量。
- 只有 hybrid 没有命中，或问题明确不是事实/时间类，才退回普通 ranked 或 events。

## 遇到障碍
1. 先用 `memory_search` 的 `problemKey` 精确查（错误码、失败的命令、规范化后的症状）。
2. 再放宽到关键词查。
3. 两条都没命中，才去查文档或全网搜索。
4. 解决之后立刻用 `memory_write` 沉淀：`kind=note`，写清症状、试过但失败的路径、真正有效的解法、生效的前提条件；带上 `problemKey`，把 `solutionStatus` 记为 `verified` 或 `unverified`，`evidence` 填命令输出或测试结果。

## 什么时候该写
- 会跨会话复用的结论：项目约定、环境配置、踩过的坑、别人的偏好。
- 事实用 `kind=fact`，`subject/relation/object` 三段式；同一个 subject+relation 换了值，旧值会被自动失效，不要手动删。
- 一次性、临时、能从代码或文件里直接读到的东西，不要写。
- 每条都要能脱离当前对话独立成立：不要写「上面那个」「刚才说的」。

## 什么时候不该写
- 不要每轮都写。一次任务通常只沉淀 0–3 条真正有价值的结论。
- 不要把用户的原话整段抄进来，转录层如果有宿主事件流会自己做。
- 不确定是否成立的推测，标 `unverified`，不要伪装成 `verified`。

## 分层
- `global`：跨项目通用的规则、偏好、工具链事实。
- `proj:<名>#<哈希>`：只属于当前项目目录的知识，默认就落在这一层。
- 不要把一个项目的临时约定写成 global，那会污染所有项目。

## 复核
- 涉及删除、覆盖、对外发送、付费等不可逆动作前，先用 `memory_search` 确认记忆没有过时。
- 发现记忆与当前事实冲突，用 `memory_write` 写新结论并在 `contradicts` 里填旧 id，不要默默绕过。
<!-- omni-memory:rules v2 end -->
```

Claude Code 的 `SessionStart` 钩子示例（`.claude/settings.json`）：

```json
{
  "hooks": {
    "SessionStart": [{
      "hooks": [{ "type": "command", "command": "node D:\\xiangmu\\全息记忆\\hosts\\cli.mjs rules --write" }]
    }]
  }
}
```

UserPromptSubmit 钩子想把「画像 + 相关记忆」直接拼进上下文，用这条：

```powershell
node hosts/cli.mjs context --query "用户的原始输入"
```

它输出纯文本，stdout 可以直接被钩子当作 additional context 使用。

---

## 启动

```powershell
node hosts/mcp/bin.mjs      # stdio MCP
node hosts/cli.mjs serve    # 面板 + REST + HTTP MCP
```

进 stdio 模式的进程**stdout 只有协议帧**，日志全部走 stderr。

### 环境变量

| 变量 | 作用 | 默认 |
|---|---|---|
| `OMNI_HOME` | 数据根目录，库在 `<OMNI_HOME>/memory/omni.db` | `$DSH_HOME`，再退回 `~/.dsh` |
| `OMNI_PROJECT_DIR` | 本项目层绑定的目录 | 进程当前工作目录 |
| `OMNI_SESSION_ID` | 作用域标识；同一 id 复用同一层 | `host-<工作目录哈希>` |
| `OMNI_HTTP_PORT` / `OMNI_HTTP_BIND` | 面板与 HTTP MCP 的监听 | `7788` / `127.0.0.1` |

`OMNI_PROJECT_DIR` 建议显式设成你真正在做事的那个项目目录，不要指望客户端启动时的工作目录正好是你想要的。

---

## 客户端接入（stdio）

### Claude Code

```powershell
claude mcp add omni-memory --env OMNI_PROJECT_DIR=D:\xiangmu\全息记忆 -- node D:\xiangmu\全息记忆\hosts\mcp\bin.mjs
```

或项目根目录 `.mcp.json`：

```json
{
  "mcpServers": {
    "omni-memory": {
      "command": "node",
      "args": ["D:\\xiangmu\\全息记忆\\hosts\\mcp\\bin.mjs"],
      "env": { "OMNI_PROJECT_DIR": "D:\\xiangmu\\全息记忆" }
    }
  }
}
```

### Cursor

`~/.cursor/mcp.json`（全局）或项目内 `.cursor/mcp.json`，结构同上。

### Cline / Roo Code

MCP Servers 面板 Add Server：Command `node`，Args 填 `bin.mjs` 绝对路径。落盘位置：

```text
C:\Users\<你>\AppData\Roaming\Code\User\globalStorage\saoudrizwan.claude-dev\settings\cline_mcp_settings.json
```

### Codex CLI

`~/.codex/config.toml`：

```toml
[mcp_servers.omni-memory]
command = "node"
args = ["D:\\xiangmu\\全息记忆\\hosts\\mcp\\bin.mjs"]
env = { OMNI_PROJECT_DIR = "D:\\xiangmu\\全息记忆" }
```

### Zed

`settings.json`：

```json
{
  "context_servers": {
    "omni-memory": {
      "command": { "path": "node", "args": ["D:\\xiangmu\\全息记忆\\hosts\\mcp\\bin.mjs"], "env": { "OMNI_PROJECT_DIR": "D:\\xiangmu\\全息记忆" } }
    }
  }
}
```

---

## HTTP 方式

```powershell
node hosts/cli.mjs serve --port 7788
```

- `POST /mcp`：Streamable HTTP 的 JSON 响应模式，方法表与 stdio 完全相同
- `GET /`：记忆概览仪表盘；`/panel.html` 是记忆列表 / 搜索 / 星图 / 规则旧面板
- `GET /health`、`GET /rules`
- `/omni-memory/*`：插件原有的 26 条 REST 路由，原样挂载，没有第二套实现

客户端里填 MCP 地址 `http://127.0.0.1:7788/mcp` 即可。默认只监听回环地址。

---

## 自检

```powershell
node --test test/mcp.test.mjs test/http.test.mjs test/rules.test.mjs
```

- `mcp.test.mjs` 真拉进程走 stdio：握手、工具列表、写入、召回、错误路径、prompts、resources
- `http.test.mjs` 起真服务：26 条路由挂载、HTTP MCP、面板、REST 与 MCP 共库
- `rules.test.mjs` 钉住规则区块的幂等与替换

---

## 已知边界

- Node 版本：`node:sqlite` 在 Node 22 上是实验特性（会有一条 ExperimentalWarning，已被入口屏蔽）；`package.json` 声明 `>=22.13`，22.23 实测可跑。
- HTTP MCP 只有 JSON 响应模式，没有 SSE 流；没有鉴权，靠回环地址与 `mutationAllowed` 的同源校验挡浏览器 CSRF。
- 分包发布（内核包 / DSH 插件包 / MCP 包）还没做，目前是一个仓库三个入口。
