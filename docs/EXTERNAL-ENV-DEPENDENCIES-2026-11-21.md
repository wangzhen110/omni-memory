# 外部环境依赖项逐项核查（2026-11-21）

日期：2026-11-21 · 版本：3.9.5 · 性质：把上一轮列为“只剩外部环境依赖”的 5 项逐一实测、定性、能自动化的就地固化。

结论先说：**5 项里 4 项已查明并落地测试/按需门禁；只有“真实 Linux/macOS 文件系统矩阵”受本机安全策略限制，无法在此环境实测**。7788 注销/休眠恢复属于部署形态，配置证据已经闭环，不需要也不应该靠注销会话来验证。

---

## 1. 真实 macOS/Linux 文件系统大小写矩阵

### 实测环境

- `node -p "process.platform + ' ' + process.version"` → `win32 v22.22.2`。
- WSL：`wsl --status` / `wsl -l -v` 均返回 **“程序无法运行：拒绝访问”**，沙箱安全策略将 `wsl.exe` 列入程序黑名单，明确不可绕过。
- Docker：`docker --version` → 未安装。
- 本机无 macOS 环境。

### 能做的与不能做的

- **能**：Windows NTFS 真实文件系统矩阵已固化。`test/fs-case-windows.test.mjs` 在临时目录创建 `MyProj/Note.txt`，验证 lowercase `myproj` 与 mixed-case `MYPROJ/note.TXT` 都能解析到同一路径；同时验证 `projectKeyFromCwd(..., 'win32')` 对两种拼法给出同一 project key，而 `'linux'` 分支仍保持大小写区分。非 win32 环境自动 `t.skip`。实测 **1/1 通过（78ms）**。
- **不能**：真实 Linux ext4 / macOS APFS 的大小写敏感性无法在本机跑。已有 `test/property-scope-alias.test.mjs` 把 `win32`/`darwin`/`linux` 参数喂给纯函数，逻辑分支已覆盖，但那是模拟不是真实 FS。

### 要彻底关闭需要什么

在 CI 矩阵加 `ubuntu-latest` 与 `macos-latest` runner，跑同一个 `test/fs-case-windows.test.mjs`（非 win32 会跳过 NTFS 断言，需另写 case-sensitive 对应断言）；或在本机安全中心解除 `wsl.exe` 黑名单后装 Linux 发行版。**这不是代码缺陷，是环境授权问题。**

---

## 2. 浏览器级面板交互

### 实测环境

- Edge 存在：`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`。
- Node 22 内置全局 `WebSocket`，可直接走 CDP，无需新增运行时依赖。

### 实测过程与结果

1. `--headless=new --dump-dom` 打开面板：DOM 含 `panel-list`、`id="q"`、`data-tab="map"`、`data-tab="rules"`、`id="stats"`，主文档不含 `id="space"`（星图在 iframe 里，符合预期）。
2. 用 `--remote-debugging-port=0` + CDP `Runtime.evaluate` 真操作页面：
   - 3 个 tab 存在；点“星图”后 `#panel-map.is-active=true`，点回“记忆”后 `#panel-list.is-active=true`。
   - 在 `#q` 输入唯一标记并派发 `input` 事件，`#list.innerText` 出现刚写入的笔记 → 搜索链路真通。
   - 跳到 `/star-map.html?embed=1`，`<canvas id="space">` 存在，`#graphStatus` 显示 **“已接入 1 个真实记忆星点 · 点击发光星点查看内容”**。
   - 仅有一条 `favicon.ico` 404 资源错误，**无页面未捕获异常**。

### 落地

已固化为 `test/browser-interaction.test.mjs`，Edge 缺失时 `t.skip`，实测 **1/1 通过（8.4s）**。它是 smoke 测试，不做视觉回归；要跨浏览器覆盖需引入 Playwright/Chromium 作为 devDependency 或自托管 runner，当前零运行时依赖策略下不引入。

---

## 3. 7788 注销/休眠恢复与 Windows 服务常驻

### 实测配置（非推断）

- 计划任务 `OmniMemory7788`：State=`Running`，触发器是 **MSFT_TaskLogonTrigger（登录时触发）**。
- Principal：`LogonType=Interactive`、`UserId=Administrator`、`RunLevel=Highest`、`Hidden=true`。
- Settings：`MultipleInstances=IgnoreNew`、`ExecutionTimeLimit=PT0S`、`StartWhenAvailable=true`、`RestartCount=999`、`RestartInterval=PT1M`、`WakeToRun=false`。
- Action：`powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\Users\Administrator\.dsh\omni-serve-7788.ps1`。
- 脚本本体是 `while ($true) { & $node hosts\cli.mjs serve --port 7788 *>> log; Start-Sleep -Seconds 5 }`。
- 监听 7788 的进程：node PID 6360。
- `Get-Service | Where-Object { name/display -match 'omni' }` → **空**，没有 Windows 服务形态。

### 定性

配置证据已经足以闭环：`LogonType=Interactive` + 登录触发器意味着**注销即停止**，下次登录才由计划任务拉起；`WakeToRun=false` 与休眠恢复无关。脚本的 `while` 只处理进程崩溃后的 5 秒重启（`RestartCount=999` 是任务调度器层面的另一层兜底），不处理会话结束。

要在注销后常驻，只有两条路：把任务改成 **S4U（Run whether user is logged on or not，需账户凭据/证书）**，或改成真正的 **Windows 服务 + 服务账户**。两者都是部署形态变更，不是产品代码缺陷；真正做注销/休眠实测需要切换交互式会话，会中断当前工作，因此**有意不做**，以配置实查替代。

---

## 4. 1M 行 + 5 万向量 + 100 万 bigram 长压

### 实测结果

命令：

```bash
BENCH_VECTORS=50000 BENCH_BIGRAM=条目 node bench/bench.mjs 1000000 20
```

输出：

```json
{ "rows": 1000000, "queries": 20, "seedMs": 18833, "derivedMs": 5810,
  "hitTotal": 160, "minHitsPerQuery": 8, "p50": 165.1, "p95": 184.9,
  "budgetP95": 300, "pass": true }
```

已固化为 `test/perf-1m.test.mjs`，默认跳过；`OMNI_PERF_1M=1 node --test test/perf-1m.test.mjs` 实测 **18.7s、p95 129.1ms、hitTotal 160、1/1 通过**。默认 npm test 继续跑 10k/100k 的 `test/perf-budget.test.mjs`（p95 3.4ms / 2.6ms）。

### 定性

这一项**已经查明且不再是盲区**：1M 长压在约 19–22s 内可重复完成，p95 明显低于 ADR-020 的 300ms 预算。默认跳过只是为了不让每次 `npm test` 多背 19s，不是因为跑不动。

---

## 5. 慢速请求 / 连接耗尽类网络韧性

### 实测配置

`hosts/http/server.mjs:206` 用 `createServer(handler)`，没有显式覆盖 `requestTimeout` / `headersTimeout` / `keepAliveTimeout` / `server.timeout`，走 Node 22 默认值。

### 实测过程

临时脚本打开 **50 个 socket**，每个只发 `GET /health HTTP/1.1` + 两行 header，故意不发结尾空行，保持 2 秒；期间从独立连接请求 `/health`：

```json
{ "sockets": 50,
  "healthDuring": { "status": 200, "ok": true, "ms": 13 },
  "healthAfter":  { "status": 200, "ok": true, "ms": 2 },
  "errors": [] }
```

已固化为 `test/http-slowloris.test.mjs`（30 socket、1.2s 持有、health <5s），实测 **1/1 通过（1.5s）**。

### 定性

半开连接不会饿死 HTTP 适配器，这一项已从“需要专门压测工具”降级为普通 `node:test`。真正几千并发连接耗尽的压测涉及 OS 文件句柄与 TCP 参数，不属于单元测试范畴；当前证据足够说明常规慢速请求下服务健康。

---

## 汇总

| 项 | 原状态 | 现在 | 证据 |
|---|---|---|---|
| 跨平台 FS 矩阵 | 只模拟 platform | Windows 真实 FS 已固化；Linux/macOS 因环境限制未实测 | `test/fs-case-windows.test.mjs` 1/1；`wsl.exe` 被安全策略拒绝 |
| 浏览器交互 | 完全没测 | Edge headless + CDP 真交互已固化，缺 Edge 时跳过 | `test/browser-interaction.test.mjs` 1/1，星图接入 1 个真实星点 |
| 7788 常驻 | 只知道会停 | 配置证据闭环，明确 S4U/服务两条改造路径 | 计划任务 LogonType=Interactive；无 omni 服务 |
| 1M 长压 | 手工记录 | 实跑 + 按需测试，p95 129–185ms | `bench:1m` 与 `test/perf-1m.test.mjs` 1/1 |
| 慢速请求 | 需要专门工具 | 普通 node:test 即可，服务健康 | `test/http-slowloris.test.mjs` 1/1 |

全量门禁：`npm test` **352 用例 / 351 执行通过 + 1 条按需跳过 / 0 失败**；`npm run check` 一致（352 / 23 内核工具 / 25 MCP 工具 / 20 路由 / 31 ADR / 3.9.5）。运行时源码未改，生产库未碰。

---

## 用户决策与后续顺序（2026-11-21 16:1x）

用户已明确：**先把网页界面这一项搞明白，再谈其他四项**。因此本报告其余四项的结论保持冻结，不再推进。

网页界面已深查完成（2026-11-21 16:2x）：真浏览器逐项实测 14 项全 PASS、0 bug，已固化进 `test/browser-interaction.test.mjs` 并用变异测试证明有效。详见 **`docs/WEB-UI-DEEP-DIVE-2026-11-21.md`**。其余四项（跨平台 FS、7788 常驻、1M 长压、慢速请求）的结论保持冻结，等用户下一步指示。

当前改动状态（决策时点）：工作区有 5 份已修改文档（README、ADR-020、CHANGELOG、DESIGN、PROPERTY-TESTING-ROLLOUT）、5 份新增外部环境相关测试、7 份新增报告/文档、`.workbuddy/` 未纳入版本库；全部**尚未提交**。运行时源码 `index.js` 等未被本轮修改，生产库未被指向。
