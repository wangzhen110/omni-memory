# 全息记忆 4.9.31 发布说明（2026-12-08）

4.9.31 是 OPEN-GAPS 收口版：把能由本机代码验证的工程缺口落地，并把不能由代码替代的外部依赖继续留在 C 类，不伪造完成。

## 主要变化

- **分层体检**：新增 `npm run audit:layers`，只读输出 L1/L2/L3 状态、实体质量、别名覆盖、关系 schema、影子候选和剩余缺口。
- **实体噪声**：`lib/entity-quality.mjs` 对实体分类；版本号、URL、路径、长句、指标等不再进入图谱种子；历史行保留。
- **别名层**：9 条已审核别名覆盖 5 个真实对象；检索与图谱读时归一化，`omni-memory` 能命中 `全息记忆`。
- **关系契约**：schema 24，`relations` 带方向/主体类型/对象类型/有效期/说明；生产库 29/29 关系名已分类。
- **争议降权**：contested notes/facts 保持可检索与标注，分数乘 0.7，排在无争议同侪之后。
- **远程与容器**：`scripts/http-gateway.mjs` 单租户 Bearer/TLS 网关；`docker-compose.http.yml` 提供 omni + gateway 两服务；核心服务仍 loopback-only。
- **跨平台服务**：`scripts/install-posix.sh` 支持 Linux systemd --user 与 macOS launchd。
- **工程门禁**：密钥扫描、运行时依赖审计、FTS5 能力探针、双进程并发压测、1M + 5 万本地语义向量长压。
- **影子事实**：只读候选报告；20 条人工抽样 TP 1 / AMBIG 2 / FP 17，裁决不晋升，不自动写库。

## 验证

- TAP：741 条，全量结果见 `docs/evidence/4.9.31-tap.txt` 与 `docs/COMPLETION-4.9.31-2026-12-08.md`。
- 1M + 语义：p95 294.1ms，`pass=true`。
- 并发：542 写入、542 落库、0 丢行、0 busy、0 errors；write p95 13.5ms、search p95 94.1ms。
- 密钥扫描 0 findings；`npm audit --omit=dev` 0 漏洞。
- 本机 FTS5=true（Node 22.23.4 / SQLite 3.53.4）。

## 安装与验证

```powershell
npm run setup:dry:release
npm run setup
npm run doctor
npm run verify
```

远程 HTTP 只在明确需要时启用，按 `docs/HTTP-REMOTE.md` 配 token 与 TLS；不要把核心 7788 直接绑到非回环地址。

## 边界

- 外部验收 7 项已移交：LoCoMo/LongMemEval 官方 judge、真实用户/社区、macOS 真机、独立安全审计、商业许可法律审阅、Authenticode 安装器；不计项目内缺口，不伪称外部结果。
- 远程 HTTP 仅单租户 token，不是多租户 OAuth/OIDC。
- Docker 配置在 CI 校验，本机无 Docker，未做本地构建。
- 跨平台安装只有服务脚本，没有签名安装包。
- 活跃事实/边仍少，L3 对象层偏薄；这是数据积累问题。
