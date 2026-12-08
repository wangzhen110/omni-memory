# FTS5 构建差异

全息记忆优先使用 `node:sqlite` 的 FTS5；如果当前 Node 构建没有把 FTS5 编进 SQLite，产品会退化为 `LIKE`，功能仍可用，但中文子串检索会慢一些。这个差异是 Node 构建造成的，不是数据库文件损坏。

## 先检测

```bash
node scripts/check-fts5.mjs
```

输出 `"fts5": true` 表示当前解释器可用。发布门禁或部署前可加 `--require`，缺失时直接失败：

```bash
node scripts/check-fts5.mjs --require
```

## Linux 上可选的自编译

只有确实需要 FTS5 的 Linux 主机才需要做。脚本不会覆盖系统 Node，产物落在仓库的 `.tools/node-fts5/`：

```bash
bash scripts/build-node-fts5.sh
.tools/node-fts5/bin/node scripts/check-fts5.mjs --require
```

脚本会下载 Node 源码、执行 `./configure --experimental-sqlite --without-npm`、编译并验证 FTS5。需要 `curl`、`make`、`g++`，通常要几分钟。`NODE_VERSION` 可覆盖默认版本。

## 运行时选择

用编译出的解释器运行安装器即可：

```bash
.tools/node-fts5/bin/node scripts/install.mjs --apply --start --require-release
```

如果不想自编译，保留默认 Node 也能运行；`test/fts-support.mjs` 会让 FTS5 专项用例在缺失时显式 `skip`，不会把 LIKE 回退伪装成 FTS5 通过。

## 已验证

- Windows Node 22.23.4 / 24.23.0：FTS5 可用，专项用例执行。
- Linux 云主机 Node 22.23.4：预编译构建没有 FTS5，相关用例 `skip`，产品走 LIKE 回退；这是当前已知边界，不是本轮代码回归。
