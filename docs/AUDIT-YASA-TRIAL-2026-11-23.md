# YASA-Engine 实测报告（2026-11-23）

> 对象：`antgroup/YASA-Engine`（蚂蚁集团开源静态程序分析引擎）
> 被测代码：全息记忆 **3.11.1**，云端 `origin/main` = `3c5c504`（2026-11-22 23:14）
> 目的：用户要求"用最新版本测试"，验证 YASA 能否对本项目找出真实缺陷

---

## 1. 版本确认

| 项 | 值 | 依据 |
|---|---|---|
| 本地 HEAD | `3c5c504` docs: update per-commit update log for 3.11.1 acceptance | `git log -1` |
| 远端 `origin/main` | `3c5c504` | `git fetch` 后对比 |
| ahead / behind | **0 / 0** | `git rev-list --left-right --count HEAD...origin/main` |
| package.json version | `3.11.1` | 直接读取 |

测试目标不是本地工作区（含未跟踪的报告文件），而是用 `git archive origin/main` 导出的**纯云端提交快照**，确保测的就是云端最新版本，且不受本地未提交文件干扰。

---

## 2. 工具获取与构建

| 步骤 | 结果 |
|---|---|
| `git clone` | ❌ 失败：`schannel: server closed abruptly (missing close_notify)`（Windows TLS 问题） |
| 改用 `codeload` 下载 zip | ✅ 6.9 MB，解压成功 |
| `npm install --ignore-scripts --package-lock=false` | ✅ 1277 个包，35 秒 |
| 官方 `build.sh` | ❌ **不支持 Windows**：`pkg` 目标只有 `node18-macos-arm64` / `macos-x64` / `linux-x64`，且 `deps/uast4go`、`deps/uast4py` 只有 Linux/macOS 二进制 |
| 实际运行方式 | ✅ `npx tsx src/main.ts`（源码直跑，绕过打包） |

版本自报：`YASA 0.3.3`，Node `22.22.2`，Windows。

> 结论：**官方没有 Windows 发行形态**，本机只能源码直跑。这对"能不能在 Windows 上日常用"是硬伤，但不影响本次评估。

---

## 3. 实际扫描

### 3.1 命令

```bash
npx tsx src/main.ts \
  --sourcePath <项目副本> \
  --language javascript \
  --checkerPackIds taint-flow-javascript-default \
  --ruleConfigFile resource/example-rule-config/rule_config_js.json \
  --report <输出目录>
```

### 3.2 扫描范围

- 目标：`index.js`、`client.js`、`lib/`（**剔除 `lib/vendor` 15MB 第三方 wasm/JS**）、`hosts/`、`scripts/`
- 25 个文件，**12,814 行**
- 未纳入：`test/`（含故意构造的漏洞夹具，会污染结果）、`bench/`、`docs/`

### 3.3 结果

| 指标 | 值 |
|---|---:|
| Findings | **85** |
| 文件数 / 行数 | 25 / 12,814 |
| 入口点（entrypoints） | 176 |
| 标记 source 数 | 2,133 |
| 命中 sink 数 | 498 |
| 执行指令 / 执行次数 | 37,875 / 2,637,929 |
| 总耗时 | **9 分 15.9 秒** |
| 峰值内存（RSS） | **约 2.53 GB** |
| 并行 worker | **1**（默认 `--workerCount 0` 未并行） |
| 产物 | `report.sarif`（778 KB）、`scan_summary.json`、诊断日志 |

耗时结构：`symbolInterpret` 占 **98.2%**（9 分 5 秒），解析只占 2.2 秒。慢在符号解释，不在读文件。

---

## 4. 85 条发现的甄别

JS 规则包（`taint-flow-javascript-default`）只有 4 类 sink，85 条全部落在这 4 类：

| 类别（sink） | 条数 | 代表位置 | 判定 |
|---|---:|---|---|
| `NodejsDeserializationGadget`（`JSON.stringify`） | 55 | `lib/embed-provider.mjs:54`、`lib/rerank-provider.mjs:43`、`hosts/mcp/server.mjs:50/182`、`hosts/cli.mjs:246/261/282/302/337/356/373/433/437`、`index.js:3041` | **误报** |
| `NodejsInfoLeak`（`console.error`） | 22 | `hosts/cli.mjs:100`、`hosts/http/server.mjs:135`、`hosts/mcp/server.mjs:48`、`hosts/mcp/bin.mjs:26` | **误报** |
| `NodejsResponseWrite`（`res.end`） | 6 | `hosts/http/server.mjs:46/195/241` | **误报** |
| `NodejsLogInjection`（`console.log`） | 2 | `scripts/check-docs.mjs:43` | **误报** |

### 4.1 逐类核对依据

**① `JSON.stringify` 被当成"反序列化利用链"——机理就不对**

实际代码全是正常的序列化写出，不是"把不可信数据反序列化后执行"：

```js
// lib/embed-provider.mjs:54  向 embedding 服务发请求
body: JSON.stringify({ model: config.model, input: texts }),

// lib/rerank-provider.mjs:43  向 rerank 服务发请求
body: JSON.stringify({ model, query, documents, top_n, ... }),

// hosts/mcp/server.mjs:182   MCP stdio 帧写出
const write = message => process.stdout.write(`${JSON.stringify(message)}\n`);

// hosts/cli.mjs:246  CLI 把工具结果输出到 stdout
process.stdout.write(JSON.stringify(value) + '\n');
```

`JSON.stringify` 是**序列化**，与"gadget 反序列化执行"方向相反。这条规则在本项目上没有语义基础。

**② `console.error` 记为信息泄露——把本地诊断当日志外泄**

命中的是 `log = message => console.error(\`[omni-http] ${message}\`)` 这类本地诊断输出，内容为本机路径、端口、配置。本项目是**单机本地工具**，stderr 不流向第三方，不构成泄露面。

**③ `res.end` 记为响应写入——负载已定型，无注入面**

- `server.mjs:46`：`res.writeHead(... 'application/json' ...)` 后 `res.end(payload)`，`payload = JSON.stringify(body)`，JSON 上下文不产生 HTML/脚本执行；
- `server.mjs:195`：静态文件，`MIME` 按扩展名固定，且在 `name.includes('..')` + `file.startsWith(WEB_DIR)` 双重校验之后；
- `server.mjs:241`：MCP JSON-RPC 响应，同样是 `JSON.stringify(body)`。

**④ `console.log` 记为日志注入——构建脚本，无不可信输入**

`scripts/check-docs.mjs` 是本地文档计数校验脚本，输入是仓库自身文件。

### 4.2 交叉验证：它没报、但确实是高危模式的地方，本项目中为 0

YASA 的 JS 规则包**不含** SQL 注入、`eval`、命令执行 sink，所以我单独核查了这三类：

```
grep -rnE "prepare\(\`[^\`]*\$\{"  → 0 处（无模板拼接 SQL）
grep -rnE "\beval\(|new Function\(|execSync\(|spawnSync\("  → 0 处
```

与本项目前几轮审计结论一致：SQL 全参数化，无动态代码执行。

---

## 5. 结论

### 5.1 本次实测判定

| 问题 | 结论 |
|---|---|
| YASA 能不能在 Windows 跑 | 能，但只能源码 `tsx` 直跑；官方无 Windows 二进制 |
| 能不能分析 JS/ESM 项目 | 能，25 文件 1.28 万行全部解析成功 |
| 找出几个真 bug | **0**（85 条全部为规则语义错配导致的误报） |
| 误报率 | **100%**（85/85） |
| 适不适合做 CI 门禁 | **不适合**：9 分 16 秒 / 2.5 GB，且全误报会直接淹没信号 |

### 5.2 为什么误报这么高

YASA 的 JS 规则包是为**服务端 Node 应用**（Egg / Express 入口、`req.*` 污点源）设计的，sink 清单是 `console.*` / `JSON.stringify` / `res.end` 这类**通用出海口**。它判断的是"污点是否到达某个函数调用"，而不是"到达后是否真的构成危害"。本项目是本地 MCP/CLI 工具，几乎所有数据本来就要序列化输出或打印，于是每一条正常输出都被记成一条 finding。

换句话说：**它不是找错了 bug，而是把"输出"本身当成了 bug。**

### 5.3 它真正的价值在哪

- 对**有 Web 入口、处理不可信 HTTP 输入**的项目，`taint-flow-express` / `taint-flow-nodejs-cli` 规则包能给出 source→sink 完整路径（本次输出里每条 finding 都带 2–31 步的调用链，可读性好）；
- 支持自定义 checker / UQL（兼容 CodeQL 语法），适合做**特定漏洞模式的批量排查**，不适合"开箱即用找 bug"；
- 本项目当前形态（本地、零外部输入、参数化 SQL）不是它的甜点区。

### 5.4 与前几轮工具的横向对比

| 工具 | 本次结果 | 耗时 | 结论 |
|---|---|---:|---|
| semgrep | 3 条（2 条 CI 可变 tag、1 条 `postMessage('*')`），均为低风险提示 | 14 秒 | 唯一值得进 CI 的 |
| open-code-review | 无 Key 无法执行 AI 层，仅有规则清单 | — | 需付费模型，暂不接 |
| **YASA-Engine** | 85 条，全误报 | 9 分 16 秒 | 有能力但不对口，不进 CI |

---

## 6. 复现命令

```bash
# 1) 取云端最新版（不改本地工作区）
git -C <repo> fetch origin
mkdir -p /tmp/omni-yasa-latest && git -C <repo> archive origin/main | (cd /tmp/omni-yasa-latest && tar -xf -)

# 2) 取 YASA（Windows 上 git clone 会挂，用 zip）
#    https://codeload.github.com/antgroup/YASA-Engine/zip/refs/heads/main
cd YASA-Engine-main && npm install --ignore-scripts --package-lock=false

# 3) 扫描（剔除 lib/vendor，避免 15MB 第三方文件拖慢/污染）
npx tsx src/main.ts --sourcePath <目标目录> --language javascript \
  --checkerPackIds taint-flow-javascript-default \
  --ruleConfigFile resource/example-rule-config/rule_config_js.json \
  --report <输出目录>
```

---

## 7. 边界与未做

- 只扫 JS/TS 路径；未扫 Go/Java/Python（本项目没有这些语言，且 Windows 缺少对应解析二进制）。
- 未纳入 `test/` 目录：其中含故意构造的漏洞夹具，纳入会制造大量假阳性。
- 未使用 `--dataflowDb`（需 `better-sqlite3` 原生模块，Windows 无预编译包）。
- 未跑官方 `npm run test-all`（需要 Linux/macOS 的 uast4go/uast4py 二进制）。
- 全程只在临时目录操作：**未改项目一行代码、未碰生产库 `~/.dsh/memory/omni.db`**。
