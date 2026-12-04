---
name: dd-bridge
description: 专用飞书/Lark 码多多控制器。用户要求通过 `/dd` 或普通中文消息控制本机 OpenCode 会话、检查上下文、创建或压缩会话、切换控制器侧模型、交付授权文件，或安装/迁移/排查码多多本地服务时使用；不用于通用聊天、直接 Shell、通用飞书机器人或通用桥接诊断。
---

# 码多多控制器

## Purpose

`dd-bridge` 是飞书/Lark 专用本地 OpenCode 会话控制器。

```text
飞书消息
-> 身份与聊天授权
-> /dd 命令或默认会话路由
-> 本机 OpenCode
-> 飞书结果
```

它只负责远程控制本机 OpenCode 会话，不是通用助手或远程 Shell。

## Trigger

在以下请求中使用本技能：

- 使用飞书控制、查看或继续本机 OpenCode 会话。
- 使用 `/dd` 命令或码多多中文控制语义。
- 排查码多多收不到消息、服务离线、状态异常或回复失败。
- 创建严格空会话、创建后执行任务、compact、rollover 或上下文风险检查。
- 设置控制器侧模型覆盖。
- 通过飞书发送经过授权的本地文件或明确请求的截图/图片。
- 配置、迁移或验证码多多专用飞书应用和本地常驻服务。
- 维护 `dd-bridge` 自身协议、文档、运行时或验收材料。

## Non-Trigger

以下请求不使用本技能：

- 通用聊天、知识问答或与本机 OpenCode 会话无关的工作。
- 通用飞书机器人安装；应使用独立飞书机器人配置能力。
- 直接执行 Shell、PowerShell、Bash 或任意系统命令。
- 提供 `/run`、`/runpwsh`、`/runbash`、`/oc`、`/opencode`。
- 构建通用桥接诊断机器人、Webhook 网关或 Web 管理台。
- 将裸 `/compact`、`/module` 等 TUI 命令转发为普通文本。

## Domains

| Domain | Responsibility | Read when |
|---|---|---|
| DD-Controller | 会话发现、稳定选择、任务执行、上下文、new/compact/rollover、模型、文件授权 | 处理命令语义或 OpenCode 控制时读 `dd-controller/domain.md` |
| DD-Feishu | 长连接、allowlist、onboarding、reaction、卡片与附件发送 | 配置飞书或排查收发时读 `dd-feishu/domain.md` |
| DD-Platform | Windows/macOS/Linux 后台服务、状态、日志、迁移 | 安装、重启、迁移或排障时读 `dd-platform/domain.md` |

调用方向为 `DD-Controller -> DD-Feishu + DD-Platform`。消息处理器不得绕过控制器适配层直接调用 OpenCode。

## Safety

- `/dd` 是唯一飞书 slash-command 命名空间。
- 不提供直接 Shell 能力，不执行裸非 `/dd` slash command。
- 身份授权严格使用 `open_id + chat_id` allowlist，不按设备或 IP 授权。
- App Secret、Verification Token、Encrypt Key、tenant token、Server 密码和长连接 ticket 不得输出。
- 配置写入必须由明确的 `--write` 或等价确认触发；默认 dry-run。
- Server API 仅绑定 `127.0.0.1`，除非另有经过认证的明确设计。
- `/dd pending` 必须 fail-closed；没有可靠 pending/approval API 时只报告不可判定。
- 路径授权必须是请求绑定、单次使用；部分授权、复制失败或复检失败均 fail-closed。
- `/dd file` 只允许既有文件通过根目录、类型和大小检查后交付，不提供目录浏览。
- 自动图片交付仅在用户明确要求截图/图片且结果给出合规既有路径时发生。
- Windows 截图可使用系统临时目录中的 `opencode` 专属子目录；不得因此放开整个临时目录。
- 本地 Markdown 链接、工具预览或报告中的路径不等于飞书附件。
- 卡片动作只有在 `card.action.trigger` 已发布并经过实际回调验证后才可声明可用。
- reaction、卡片或附件发送失败必须记录，不得伪报成功。
- 不以旧日志、脚手架、安装成功或 dry-run 代替本次任务证据。

## Execution Modes

| Mode | Condition | Required behavior |
|---|---|---|
| `automatic` | 有确定实现、权限和验证入口 | 直接执行并返回本次命令/API/状态证据 |
| `human-assisted` | 需要飞书后台发布、管理员权限、sudo 或用户实际点击 | 给出精确动作、预期结果和后续自动验证 |
| `planned` | 缺少实现或 live evidence | 只说明计划、限制和验收条件，不声明已支持 |

能力声明必须标出当前模式。`supported` 不等于本机本次已验证。

## 执行报告格式

`/dd <序号> <任务>`、`/dd new [任务]`、`/dd <序号> retry|pause|汇报进展` 等需要大模型执行任务的路径，最终回复必须是一份结构化「执行报告」，并按原样回传飞书：

1. 标题：任务名 + 日期。
2. 范围 / 背景。
3. 方式 / 关键动作。
4. 结论。
5. 发现与修复（缺陷、风险，可分子节）。
6. 验证。
7. 下一步工作建议（必填）。

固定行为：

- 使用中文输出。
- 未经用户明确允许，不提交代码。
- 任务失败时同样输出执行报告，写明失败点与下一步。
- 默认控制在约 1500 字以内，把细节留在会话里，飞书只发结论级报告。
- 报告超过飞书卡片上限时，运行时按 结论 / 完成情况 / 问题 / 验证 / 下一步 确定性抽取压缩，不额外调用模型。

`/dd ls`、`/dd cur`、`/dd status`、`/dd help`、`/dd hot`、`/dd risk`、`/dd compact`、`/dd tail` 等确定性命令不适用本契约，保持原有结构化短卡片。

普通码多多会话开启 `feishuReminder` 后，完成时同样按本格式发送执行报告。

## Current Support

| Surface | Current state |
|---|---|
| Windows | supported；当前 runtime evidence 为 OpenCode `1.17.20`，计划任务双服务已验证 |
| macOS | supported；已有 package/static evidence，live LaunchAgent validation 仍需目标 Mac |
| Linux | supported/experimental；完成 live systemd 验证前不得声明 validated |
| Inbound transport | Feishu/Lark long connection only |
| Ordinary task execution | `auto`：固定 Server API `POST /session/:id/prompt_async` + 权限审批；Server 不健康时降级 CLI headless `opencode run --session`，结果由 `opencode export` 读取 |
| Permission approval | Server 执行中 OpenCode 权限请求转飞书审批卡片（允许本次/始终允许/拒绝）；request-bound、单次、`open_id+chat_id` 作用域；敏感路径与 TTL 超时 fail-closed 拒绝 |
| Native session operations | 固定 OpenCode Server API：严格 `/dd new` 与 native compact |
| Session discovery | Server 全局列表动态发现所有项目目录 + Desktop 已知目录增强，CLI 仅兜底（sqlite 补 workspace） |
| Pending | fail-closed；可信来源为桥审批状态 + Server API `GET /permission`，其余不可判定 |
| Cards | 文本与状态/执行结果/权限审批卡片可用；交互动作能力按实际回调 evidence 单独声明 |

不得把历史 OpenCode 版本写成当前版本，也不得据此推断最低版本。

## Runtime Contract

当前超时契约：

```text
OPENCODE_ADAPTER_TIMEOUT_SECONDS: default 21600, minimum 3600
OPENCODE_SERVER_TIMEOUT_SECONDS: default 21600
DD_BRIDGE_EVENT_TIMEOUT_SECONDS: default 21600, minimum 900
OPENCODE_CONTEXT_WINDOW: default 1000000
DD_BRIDGE_SERVER_EXECUTION: auto | server | cli (default auto)
DD_BRIDGE_PERMISSION_APPROVAL_TTL_SECONDS: default 1800, minimum 300
DD_BRIDGE_PERMISSION_POLL_SECONDS: default 2, minimum 1
DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS: default 3600, minimum 60
DD_BRIDGE_SERVER_PROGRESS_INTERVAL_SECONDS: default 30, minimum 5
```

不要从历史 maintenance entry 复制旧的 120/300/360/540 秒配置到活动说明。

健康状态必须包含新鲜 heartbeat。仅有进程、计划任务、LaunchAgent 或 systemd unit 存在，不足以证明 controller healthy；应结合 `Running`、`Connected`、`HealthOk`、状态时间和 Server health。

## Command Authority

`references/command-protocol.md` 是所有 `/dd` 命令语义、参数、默认行为、失败语义、稳定 ID、列表快照、上下文状态、模型和文件命令的唯一规范来源。

本文件、domain 文档、平台文档和 checklist 只负责路由与操作，不得重复定义或覆盖命令语义。发现冲突时先以 command protocol 为准，再修正文档或实现。

## Standard Workflow

1. 确认请求属于码多多控制器，而非通用聊天、Shell 或通用飞书机器人。
2. 涉及命令时先读 `references/command-protocol.md`。
3. 按任务选择一个 domain，并只读取对应专项 reference。
4. 确认授权、配置写入、服务权限和执行模式。
5. 选择当前实现路线，不使用历史路径或计划能力替代。
6. 执行最小必要动作；服务重启默认异步，避免阻塞当前 OpenCode 前台。
7. 收集 task-specific evidence；消息入站、卡片回调和附件必须以飞书端实际结果闭环。
8. 运行适用的无副作用检查，并明确未执行的 live 检查。
9. 运行时或行为变更后更新历史维护日志，但不把日志作为规范。

## Closure

| Work | Closure evidence |
|---|---|
| 命令或适配器 | 目标命令结果、稳定 session ID、export/API evidence |
| Controller health | `acceptance-smoke.py`、`bridge_health.py`、平台 status 与新鲜 heartbeat |
| Feishu inbound | 目标用户从目标 chat 发消息，事件日志与回复均出现 |
| Card action | 实际点击、回调事件和后续动作结果 |
| File/image | 飞书端收到原生附件；不能只看到本地路径 |
| Onboarding | 配置验证、`hi` 身份发现、发布后 `/dd status` 或 `/dd ls` 入站闭环 |
| Platform service | 平台 status、进程/服务状态、health endpoint、重启后验证 |
| Documentation | 路径搜索、链接检查、line count、JSON parse 和残留说明 |

仅文档变更不得声称 runtime 已重新验证。

## Reference Routing

| Need | Source |
|---|---|
| 命令、上下文、模型、pending、文件语义 | `references/command-protocol.md` |
| 稳定架构和分层 | `references/architecture.md` |
| 总体路由与 closure | `routing_matrix.md` |
| Controller domain | `dd-controller/domain.md` |
| Feishu domain | `dd-feishu/domain.md` |
| Platform domain | `dd-platform/domain.md` |
| 身份、allowlist、secret、路径边界 | `references/security-notes.md` |
| 飞书后台配置 | `references/feishu-open-platform.md` |
| 飞书专项排障 | `references/feishu-troubleshooting.md` |
| Windows | `references/windows.md` |
| macOS | `references/macos.md`；验收用 `references/macos-acceptance.md` |
| Linux | `references/linux.md` |
| 运行时排障 | `references/troubleshooting-runtime.md` |
| 重启验收 | `references/restart-acceptance.md` |
| 多客户端验收 | `references/multi-client-acceptance.md` |
| 历史 evidence | `references/maintenance-log.md`，仅历史、非规范 |

按需读取，避免把全部 reference 一次加载进上下文。
