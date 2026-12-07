# 全息记忆 4.9.23

这是 4.9.22 之后的审查加固版，重点是写入边界、ctags 扫描范围、备份 ACL 与发布链一致性。

## 修复

- 写入型 REST 路由的 JSON body 改为严格解析：畸形 JSON 返回 400，不再被当成空对象继续执行。
- ctags 只接收内置解析器未覆盖的语言文件，使用 `-L -` 输入，移除 `-R .` 全树扫描；ctags 不可用时在索引报告中标记 `degraded`。
- Windows 备份导出前用 `icacls` 移除目录的继承读者，只保留当前用户、SYSTEM、Administrators；ACL 加固失败即导出失败。
- 发布后的 `omni-update-manifest-v2.json` 被纳入允许的元数据差集，`publish-release` 会创建/校验本地 tag，官方 `main` 安装不再被发布后提交阻断。
- session/agent 四个长期 Map 增加 1024 条上限；路由注册失败会出现在 `/status` 的 `routes.failed/errors`。
- 写路由错误经 `publicError()` 去掉路径、SQLite 与堆栈细节；非 loopback 的 `OMNI_HTTP_BIND` 强制回落到 `127.0.0.1`。
- `.npmrc` 默认 `ignore-scripts=true`；`.dockerignore` 排除本地视频目录与临时测试输出；`.workbuddy/` 停止跟踪。

## 验证

- 新增 `test/review-4.9.23.test.mjs` 与 REST 畸形 body 回归，TAP 总数 715。
- 双 Node 全量、云主机串行全量、打包与 Release 验签结果见 `docs/COMPLETION-4.9.23-2026-12-07.md`。
