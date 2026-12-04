# DD-Platform Domain

## Scope

DD-Platform 负责 controller 与固定 OpenCode Server API 的后台服务、状态、日志、安装、迁移、重启和平台验收。

## Support Matrix

| Platform | Service model | Evidence boundary |
|---|---|---|
| Windows | Scheduled Tasks | supported；当前 OpenCode `1.17.20` runtime 已验证 |
| macOS | LaunchAgents | supported；已有 package/static evidence，live LaunchAgent validation 仍需目标 Mac |
| Linux | systemd | supported/experimental，等待 live systemd validation |

不得把历史 OpenCode 版本描述为当前版本，也不得推断最低版本。

## Responsibilities

- Windows 使用 `scripts/windows/*.ps1`。
- macOS 使用 `scripts/macos/*.sh`。
- Linux 使用 `scripts/linux/*.sh`。
- controller 与 fixed Server 保持两个独立后台服务。
- 服务重启默认异步；状态由进程、连接、health endpoint 和新鲜 heartbeat 综合判断。
- Windows controller 重启必须通过完整 stop path 终止旧 supervisor 和 child，再启动新 supervisor；验收时 supervisor/child 应各一个，不得遗留孤儿长连接。
- OpenCode Server API 绑定 `127.0.0.1`。
- 迁移时不复制 cache、旧日志或无意保留的 session state。

## Runtime Defaults

```text
OPENCODE_ADAPTER_TIMEOUT_SECONDS=21600 (minimum 3600)
OPENCODE_SERVER_TIMEOUT_SECONDS=21600
DD_BRIDGE_EVENT_TIMEOUT_SECONDS=21600 (minimum 900)
```

## Workflow

1. 读取对应平台 reference，不跨平台混用脚本。
2. 检查 Python、OpenCode CLI、私有配置和工作目录。
3. 安装 controller 与 Server 两个后台服务。
4. 运行平台 status、`acceptance-smoke.py` 和 `bridge_health.py`。
5. 检查 heartbeat freshness、long connection 和 fixed Server health。
6. 检查进程身份和数量，确认 controller supervisor/child、Server supervisor/child 各一个。
7. 由用户从飞书完成 `/dd status`、`/dd ls` 和必要的 mutation 验收。

## Health Rules

- Windows Task Scheduler 显示 `Ready` 不等于失败，也不等于健康。
- LaunchAgent loaded 不等于健康。
- systemd enabled 不等于 active/healthy。
- PID 存在但 heartbeat stale 时报告 degraded/unhealthy。
- Linux 未完成新 live systemd evidence 前保持 supported/experimental。
