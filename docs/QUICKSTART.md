# 5 分钟上手

## 0. 你需要什么

- Node.js **22.13+**（`node --version`）
- Git
- Windows、macOS 或 Linux。Windows 的 `npm run setup` 会创建登录计划任务；其他系统用 `npm run serve` 前台运行。

不需要模型、API Key、云数据库。常驻的 MCP/HTTP 服务默认启用随包分发的离线语义模型；短进程 CLI 的 `context` / `search` 为启动速度默认只走词法 + 哈希向量，加 `--semantic` 或设 `OMNI_CLI_SEMANTIC=1` 才加载语义模型。

## 1. 先看它做什么（不安装）

```bash
git clone https://github.com/wangzhen110/omni-memory.git
cd omni-memory
npm ci
npm run demo
```

`demo` 在临时目录启动一个隔离数据库，写入一条经验 note 和一条 fact，再召回并打印结果。不会碰你的真实记忆，也不会启动服务。

## 2. 源码运行

```bash
npm run serve
```

打开：

- 总览：http://127.0.0.1:7788/hub
- 手机布局：http://127.0.0.1:7788/m
- 健康检查：http://127.0.0.1:7788/health

首次启动会自动建库，默认数据目录：

- Windows：`%USERPROFILE%\.dsh\memory\omni.db`
- macOS/Linux：`~/.dsh/memory/omni.db`

换目录：

```bash
OMNI_HOME=/path/to/omni-home npm run serve
```

Windows PowerShell：

```powershell
$env:OMNI_HOME = "D:\omni-home"; npm run serve
```

## 3. 官方安装（Windows，发布验签）

```bash
# <tag> 取 GitHub Releases 页面最新的签名版本（当前 main 是开发版，不是 Release）
git checkout <tag>
npm ci
npm run setup
```

`setup` 会先验证该 `<tag>` 的 Ed25519 发布清单，要求当前 HEAD 就是签名 commit、工作树没有未提交的跟踪文件，然后才安装启动器并创建计划任务。任何一步不符都会失败，不会覆盖正在运行的服务。

只想看计划、不落盘：

```bash
npm run setup:dry:release
```

本地开发检出（未发布或已改代码）只能用：

```bash
npm run setup:dev
```

`setup:dev` 只校验同提交的启动器 SHA-256，不验发布签名，不适合陌生用户。

详细信任边界见 [`docs/INSTALL-RELEASE.md`](docs/INSTALL-RELEASE.md)。

## 4. 验证发布物

```bash
# <tag> 取 GitHub Releases 页面最新的签名版本
npm run verify:release -- --tag <tag>
```

校验 Release 清单签名、tag/version/commit，以及签名 commit 上的 `package.json` 和启动器哈希。镜像下载的 exe 可以单独比对：

```bash
npm run verify:release -- --tag <tag> --launcher ./omni-serve-7788.exe
```

## 5. 接入 AI 宿主

```bash
npm run mcp        # MCP stdio
npm run omni -- --help
```

MCP 客户端把 `command` 指向 `node`，参数指向本仓库的 `hosts/mcp/bin.mjs`。HTTP 与 OpenAPI 见 [`docs/REFERENCE.md`](docs/REFERENCE.md)。

## 6. 跨机备份与恢复

备份文件只会写进 `$OMNI_HOME/memory/backups`（默认 Windows 为 `%USERPROFILE%\.dsh\memory\backups`），文件名必须是单个 `.json`，不接受绝对路径或子目录。默认导出包含墓碑、被替代笔记与已失效事实，便于在另一台机器上保留审计链；只要活跃行时加 `--active-only`。

```bash
# 机器 A：导出；输出会打印实际绝对路径
node hosts/cli.mjs export --path work-2026-12-02.json

# 机器 B：把文件复制到自己的 memory/backups 目录后先预览（不写库）
node hosts/cli.mjs import --path work-2026-12-02.json

# 确认计数无误再落盘；重复导入按内容去重
node hosts/cli.mjs import --path work-2026-12-02.json --apply
```

导入保留原 `scope`、`source`、问题指纹、事实有效期和墓碑状态；不导入派生向量，导入后会重建。备份目录可用 `OMNI_BACKUP_DIR` 覆盖，但导出/导入仍只接受该目录下的单个文件名。

## 7. 诊断与卸载

```bash
npm run doctor
```

卸载计划任务：

```bash
npm run uninstall:launcher
```

数据库不会自动删除。确认不需要后手动删 `omni.db` 及其 `-wal`/`-shm` 文件。

## 常见问题

**端口被占用**：`OMNI_HTTP_PORT=7799 npm run serve`。

**`npm run setup` 报 release not found**：你不在发布 tag 上，或该版本还没发布。用 GitHub Releases 页面最新的 `<tag>`；开发用 `npm run setup:dev`。

**Windows 计划任务查询失败**：安装器会区分“任务不存在”和“查询未知”。未知时拒绝改动，先修 `schtasks` 权限，或加 `--no-task` 只写配置。

**语义检索没效果**：先跑 `npm run demo`；真实库用 `npm run doctor` 看向量索引与队列状态。常驻 MCP/HTTP 默认会加载随包分发的离线语义模型；短进程 CLI 默认只走词法 + 哈希向量，试试 `node hosts/cli.mjs search "关键词" --semantic` 或设 `OMNI_CLI_SEMANTIC=1`。
