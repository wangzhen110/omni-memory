## 4.9.21 — 发布链与证据链收口

本版处理 4.9.20 复核的 13 条 P2、4 条 P3，核心变化：

- **唯一发布入口**：`npm run release:publish` 先校验 evidence `commitSha` 与 `--commit` 一致，再跑 `check:release`、签名、创建 draft Release、上传资产、PATCH 发布；gate 失败不签名、不发任何 GitHub 请求。
- **tag 指向可证**：`verify-release` 解析 tag ref（含 annotated tag），要求 tag 指向的提交等于签名清单的 `commit`；创建 Release 带 `target_commitish`，404/422 自动重试。
- **资产原子替换**：签名清单先以临时资产名上传，成功后才删除旧资产并改名；上传失败时旧清单仍可下载。
- **evidence 不可变**：release 要求 evidence 已跟踪、与 HEAD 字节一致，且只有一条提交历史。
- **边界与门禁**：数字 epoch 按 UTC 年份限定 1900–2199；`models/` 纳入断链扫描；Git 解析统一到 `lib/git-bin.mjs`；REST 写路由拒绝 JSON 数组有端到端回归；`qa`/`build-launcher` 超时错误保留底层信息。

验证：Node 22 / Node 24 各 707/707；云主机完整 TAP 归档；本机 7788 升级后验证 4.9.21 / 30 tools / doctor 8/8。详见 `docs/COMPLETION-4.9.21-2026-12-04.md` 与 `docs/全息记忆-4.9.21-发版汇总-2026-12-04.md`。
