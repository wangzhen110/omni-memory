# 全息记忆 4.9.28

4.9.27 复核报告 M5/M6 的小步热修：备份 ACL 主体保留域限定符，证据耗时写明测量口径。

## 修复

- **备份 ACL 主体保留域**：`resolveBackupPrincipal()` 在 `os.userInfo().username` 命中后，若 `USERDOMAIN` 存在且用户名未带反斜杠，返回 `USERDOMAIN\username`。显式 `principal` 仍原样优先；已带域的主体不重复拼接；无域时保持裸名。域加入主机不再依赖 Windows 名称解析顺序决定落到本机账户还是域账户。
- **证据耗时带口径**：`tap-evidence` 新增 `durationLineNote`，默认标明单进程 TAP；分段跑全量时必须用 `--duration-note` 写明“8 个 shard + 文档门之和，不是单进程墙钟”。`check-docs` 要求当前版本完成报告逐字引用该 note。
- **历史证据不改写**：`docs/evidence/4.9.27.json` 保持原字节；4.9.27 完成报告与 `docs/evidence/README.md` 明确记录 512119.53 ms 为九段之和。4.9.28 起新证据必须带 `durationLineNote`。
- **首轮证据引导**：开发期当前版本尚无证据文件时，`check-docs` 普通模式不再阻断首轮全量；`--release` 仍把缺失证据视为失败。

## 升级说明

- 已安装 4.9.27 的机器可直接覆盖安装，无需修改备份目录或 ACL。
- 域限定行为只在注入的单元测试中覆盖；本机没有域环境，未做域加入主机实测。
- 未关闭项仍为 #7、#13 部分修，#8、#15、#16、#18 开放；#8 仍是下一优先项。

## 验证

- Windows Node 22 / Node 24 单进程全量各 723/723，0 失败。
- Linux 云主机 Node 22 全量 723 tests / 716 pass / 7 Windows-only or corpus-absent skip / 0 fail。
- 7788 安装、Release 验签与云主机最终同步结果见 `docs/COMPLETION-4.9.28-2026-12-08.md`。
