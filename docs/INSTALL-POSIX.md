# Linux / macOS 安装

Windows 用 `scripts/install.mjs` 和内容寻址的 `.exe` 启动器。Linux/macOS 目前提供的是**服务安装脚本**，不是签名的 `.pkg`/`.dmg`：

```bash
bash scripts/install-posix.sh                 # 只打印配置
bash scripts/install-posix.sh --apply --start
```

- Linux 写 `~/.config/systemd/user/omni-memory.service`，用 `systemctl --user` 启停。
- macOS 写 `~/Library/LaunchAgents/com.omni.memory.plist`，用 `launchctl` 加载。
- 默认数据目录 `~/.dsh`，默认端口 7788，默认只绑定 `127.0.0.1`。
- 日志在数据目录的 `omni-serve-<port>.log` / `.err.log`。

远程访问仍走 `scripts/http-gateway.mjs`，不要让核心服务直接绑定 `0.0.0.0`。

## 卸载

Linux：

```bash
systemctl --user disable --now omni-memory.service
rm ~/.config/systemd/user/omni-memory.service
systemctl --user daemon-reload
```

macOS：

```bash
launchctl unload ~/Library/LaunchAgents/com.omni.memory.plist
rm ~/Library/LaunchAgents/com.omni.memory.plist
```

## 未完成的外部条件

- macOS 真机验收、Apple Developer ID 签名与 notarization 需要真实 Mac 和证书，不能由 CI 伪造。
- Linux 发行版包（deb/rpm）与仓库签名同样需要发布密钥和真实构建环境；当前只交付可审计的服务脚本。
