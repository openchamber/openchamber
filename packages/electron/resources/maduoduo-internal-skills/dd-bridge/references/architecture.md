# dd-bridge 架构设计

## 1. 文档目的与产品目标

本文档沉淀 `dd-bridge` 技能的稳定架构，供维护、交接、迁移和能力扩展时使用。所有 `/dd` 命令语义唯一以 `references/command-protocol.md` 为准；本文不覆盖协议。

一句话定位：`dd-bridge` 是专用飞书/Lark 机器人 `码多多` 的本地控制器，用飞书消息远程控制本机 OpenCode session，并把执行结果以移动端友好的方式回传给用户。

阅读顺序建议：先看本章确认产品边界，再看第 3 章理解主链路；需要新增命令时看第 4 章能力契约和扩展顺序；需要部署或排障时看第 5 章目录边界和平台文档。

产品目标按优先级分为五类：

- 消息入口：通过飞书长连接接收用户消息，按 `/dd` 协议或普通中文控制语义路由。
- 会话控制：以 OpenCode CLI headless 为主路径，完成任务发送、结果读取、上下文统计和执行报告回复。
- 原生能力：使用 OpenCode Server API 承担严格空 session 创建和原生 compact。
- 本地常驻：在 Windows 和 macOS 上提供控制器、Server API、状态检查和服务恢复入口。
- 安全边界：通过 `open_id + chat_id`、私有配置、密钥脱敏和窄命令协议保护本机环境。

非目标：

- 不提供通用聊天、知识问答或网页管理后台。
- 不提供直接 shell 执行能力，不开放 `/run`、`/runpwsh`、`/runbash`、`/oc`、`/opencode` 等通用桥接命令。
- 不把裸 `/compact`、`/module` 等非 `/dd` slash command 直接转发给 OpenCode。
- 不用关键词猜测 pending/approval 状态；没有可靠来源时保持 fail-closed。
- 不把飞书机器人安装能力扩展成通用飞书机器人配置器；本技能只管理 `码多多` 相关配置。

## 2. 架构原则

- 专用控制器优先：所有入口围绕 `码多多` 和 `/dd` 协议设计，不退化为通用远程 shell。
- 传输、路由、执行、回复分层：飞书事件接收、身份校验、命令解析、OpenCode 控制和飞书回复分别演进。
- 发现与执行分离：桌面在线时由 Maduoduo Desktop API 发现 session；不可用时依次降级到固定 Server API 和 CLI。CLI headless 是可解析 session 的普通任务默认执行路径。
- Server API 承接发现和原生能力：除 session 列表与可靠状态外，严格空 session、原生 compact 等能力不伪装成文本注入。
- 默认 session 有明确作用域：普通非 slash 文本只在 `open_id + chat_id` 已选默认 session 时转发。
- 安全边界先于便利性：凭据不回显，allowlist 必须窄化，诊断和报告必须脱敏。
- 移动端友好：飞书回复保持短、结构化、可复制命令，长任务返回执行报告卡片或文本兜底。
- 平台适配不混用：Windows 使用计划任务和 PowerShell 辅助脚本，macOS 使用 LaunchAgents 和 shell 辅助脚本。

## 3. 总体架构与分层职责

架构主线只有一条：飞书消息进入本机控制器，控制器确认身份和目标 session 后，把任务交给 OpenCode，再把结果整理成飞书回复。所有扩展都应挂在这条主线的某一层，而不是绕过路由层直接调用外部工具。

```text
Feishu/Lark 消息
  -> 长连接接收层
  -> 身份与授权层
  -> 命令路由层
  -> OpenCode 控制适配层
  -> 本地运行层
  -> 回复与报告层
```

| 层级 | 职责 | 典型文件或组件 |
|---|---|---|
| 产品编排层 | 定义技能触发条件、产品边界、命令范围和操作流程 | `SKILL.md`、`references/command-protocol.md` |
| 长连接接收层 | 接收飞书事件、处理卡片回调、生成回复卡片 | `scripts/feishu_long_connection_client.py`、`scripts/feishu_client.py`、`scripts/feishu_cards.py` |
| 身份与授权层 | 校验 `open_id`、`chat_id`、Feishu 配置和密钥脱敏策略 | `scripts/bridge_config.py`、`scripts/dd_feishu_env.py`、`scripts/dd_feishu_state.py`、`references/security-notes.md` |
| 命令路由层 | 解析 `/dd` 命令、普通中文控制、默认 session、模型覆盖和风险查看 | `scripts/dd_command_router.py`、`references/command-protocol.md` |
| OpenCode 控制适配层 | 统一 session 列表、任务发送、导出、compact、rollover、模型查询、Server API 执行与权限审批等能力 | `scripts/opencode_control_adapter.py`、`scripts/opencode_adapter_probe.py`、`scripts/server_permission.py` |
| 本地运行层 | 管理控制器和 OpenCode Server API 的后台运行、状态、日志和启动恢复 | Windows `scripts/windows/*.ps1`、macOS `scripts/macos/*.sh`、Linux `scripts/linux/*.sh`、`scripts/dd_controller_supervisor.py`、`scripts/opencode_server_supervisor.py` |
| onboarding 与诊断层 | 配置飞书应用、发现身份、检查环境、输出健康状态 | `scripts/dd_onboarding.py`、`scripts/doctor.py`、`scripts/bridge_health.py`、`scripts/acceptance-smoke.py` |

普通任务链路：

```text
Feishu long connection
  -> feishu_long_connection_client.py
  -> dd_command_router.py
  -> opencode_control_adapter.py
  -> auto: POST /session/:id/prompt_async（Server 健康时）
       -> 轮询 /session/status + GET /permission
       -> 权限请求 -> server_permission.py 审批状态 -> 飞书审批卡片 -> POST /permission/:requestID/reply
  -> 降级: opencode run --session <session_id> [--model <provider/model>] <message>
  -> opencode export <session_id>
  -> 码多多执行报告
```

原生能力链路：

```text
opencode serve --hostname 127.0.0.1 --port 4096
  -> POST /session
  -> POST /session/:id/summarize
  -> 空 session 创建或原生 compact 报告
```

权限审批状态机位于 `scripts/server_permission.py`，保存 request-bound、单次消费、`open_id + chat_id` 作用域的审批记录；敏感路径与 TTL 超时 fail-closed 拒绝。审批卡片投递和回调解析由 `feishu_long_connection_client.py` 与 `feishu_cards.py` 承担。

## 4. 能力契约与扩展方式

本章按“用户看到的能力”组织，而不是按脚本文件组织。每个能力都说明用途、输入输出、自动化边界、安全规则和限制，便于新增命令时判断应该改协议、路由、适配还是服务脚本。

### 4.1 飞书接入与授权

| 字段 | 内容 |
|---|---|
| 用途 | 让指定飞书用户和指定聊天控制本机 `码多多`。 |
| 输入 | 飞书长连接事件、`open_id`、`chat_id`、应用凭据和 allowlist。 |
| 输出 | 飞书文本或卡片回复，包括状态、错误、执行报告和建议命令。 |
| 边界 | 消息接收和回复自动执行；应用能力开通、发布审批和首次凭据获取需要人工协助。 |
| 安全 | 不打印密钥；使用 `FEISHU_ALLOWED_OPEN_IDS` 和 `FEISHU_ALLOWED_CHAT_IDS`；只写入 `码多多` 所需身份。 |
| 证据 | `env validate`、`wait-hi`、`check-feishu`、`/dd status`、事件日志。 |
| 限制 | 不作为通用飞书机器人安装器；本机离线、睡眠或控制器未运行时不能实时控制。 |

### 4.2 `/dd` 命令协议与默认 session

| 字段 | 内容 |
|---|---|
| 用途 | 通过 `/dd ls`、`/dd 1`、`/dd 1 <任务>`、`/dd compact` 等命令控制 OpenCode session。 |
| 输入 | `/dd` slash command、普通非 slash 中文文本、当前 `open_id + chat_id` 默认 session。 |
| 输出 | session 列表、当前 session、执行结果、compact 结果、错误建议和默认 session 状态。 |
| 边界 | 命令自动路由；多候选、无默认 session 或默认 session 失效时要求用户重新选择。 |
| 安全 | 裸非 `/dd` slash command 不转发；普通文本只有存在默认 session 时才转发。 |
| 证据 | `码多多列表`、`码多多状态`、`码多多执行报告`、文本兜底回复。 |
| 限制 | 不支持 `/run`、`/oc`、`/opencode`；pending 不通过 transcript 猜测。 |

### 4.3 OpenCode CLI headless 执行

| 字段 | 内容 |
|---|---|
| 用途 | 向指定 OpenCode session 发送任务，并等待 headless 执行完成后回传结果。 |
| 输入 | session ID、用户任务文本、可选模型覆盖、超时配置。 |
| 输出 | `run_report`、结构化执行报告（标题 / 范围 / 方式 / 结论 / 发现与修复 / 验证 / 下一步工作建议）、上下文占用、token 明细、日志摘要、错误或阻塞信息。 |
| 边界 | 自动执行 `opencode run --session` 和 `opencode export`；OpenCode 内部是否执行命令由目标 session 自身控制。 |
| 安全 | 不提供直接 shell 接口；执行报告超长时按 结论 / 完成情况 / 问题 / 验证 / 下一步 确定性抽取压缩，并脱敏敏感配置。 |
| 证据 | `码多多执行报告`；普通会话开启 `feishuReminder` 后也按同一格式回传。 |
| 限制 | CLI headless 不能真实执行 OpenCode TUI 内部 slash command；不能把文本注入伪装成 native compact 或 `/module`。 |

Session 列表使用单源优先级，不在每次请求中并列查询三个通道。桌面运行时健康时读取 Desktop API；桌面不可用时使用固定 Server API；两者都不可用时才调用 CLI 列表。结果按稳定 ID 和更新时间处理，历史消息的 `finish=stop` 不能用于判断窗口已关闭或 session 已完成。

### 4.4 OpenCode Server API 能力

| 字段 | 内容 |
|---|---|
| 用途 | 发现当前 session、读取可靠运行状态、创建严格空 session、执行 Server API 任务并对权限请求做飞书审批，或对已有 session 执行原生 compact。 |
| 输入 | `OPENCODE_SERVER_URL`、session ID、provider/model 信息、标题或模板 session。 |
| 输出 | 当前 session 列表和状态、新 session ID、compact 前后上下文、token 节省、权限审批卡片、失败建议。 |
| 边界 | 自动调用本机 `127.0.0.1` Server API；Server API 不可用时说明不可用并给替代建议；任务执行在 `auto` 模式下降级 CLI headless。 |
| 安全 | Server API 绑定本机地址；如配置认证，诊断和回复中必须隐藏密码；权限审批 request-bound、单次、作用域校验、敏感路径与 TTL fail-closed。 |
| 证据 | `码多多压缩完成`、`码多多权限审批`、`/dd status` Server API 状态、前后 token 对比、`server_permissions.json`。 |
| 限制 | 不通过 `opencode run --command compact` 伪装 compact；不在 Server API 不可用时创建假空 session。 |

### 4.5 模型覆盖

| 字段 | 内容 |
|---|---|
| 用途 | 为某个飞书身份、聊天和 session 设置后续 CLI headless 任务使用的模型。 |
| 输入 | `/dd <index> models <model-or-fragment>`、`opencode models` 列表。 |
| 输出 | 匹配成功的 `provider/model`、候选列表、当前覆盖状态或清除结果。 |
| 边界 | 自动解析并存储覆盖；多候选时要求用户发更完整模型名。 |
| 安全 | 覆盖范围限定为 `open_id + chat_id + session_id`。 |
| 证据 | `/dd models`、`/dd cur`、`/dd ls full`、`/dd status` 显示覆盖模型。 |
| 限制 | 不是 OpenCode TUI `/module`；不承诺改变本机 TUI 当前模型。 |

### 4.6 服务运行、诊断和跨平台适配

| 字段 | 内容 |
|---|---|
| 用途 | 让控制器和 Server API 在本机长期可用，并能快速诊断服务状态。 |
| 输入 | Windows 计划任务、macOS LaunchAgents、状态脚本、日志目录、私有配置路径。 |
| 输出 | 服务在线状态、日志新鲜度、Server API 可用性、诊断建议。 |
| 边界 | 安装和重启可由脚本自动完成；系统权限、飞书后台发布和操作系统隐私权限需要人工协助。 |
| 安全 | 状态脚本不输出密钥；服务按平台使用对应脚本，不跨平台混用。 |
| 证据 | `/dd status`、`status-dd-controller`、`status-opencode-server`、`bridge_health.py`、`acceptance-smoke.py`。 |
| 限制 | 本地机器睡眠、断网或关机时不提供云端离线队列。 |

扩展新能力时遵循以下顺序：

1. 先在 `references/command-protocol.md` 定义用户命令、输入输出、失败语义和非目标。
2. 在 `scripts/opencode_control_adapter.py` 或独立适配层补充稳定接口，不让路由层直接绑定外部命令细节。
3. 在 `scripts/dd_command_router.py` 接入命令解析和默认 session 作用域规则。
4. 在 `scripts/feishu_cards.py` 和文本兜底中补齐移动端友好报告。
5. 增加必要诊断或 smoke 检查，但不把测试日志写进架构正文。

## 5. 标准结构与兼容边界

目录结构只表达当前稳定分工：协议写在 `references/`，确定性实现写在 `scripts/`，示例材料写在 `templates/`，历史资料留在 `archive/`。新增能力应优先进入这些标准路径，避免从历史目录或示例文件形成隐性依赖。

标准目录结构：

```text
dd-bridge/
  SKILL.md
  references/
    architecture.md
    command-protocol.md
    security-notes.md
    windows.md
    macos.md
    troubleshooting-runtime.md
  scripts/
    feishu_long_connection_client.py
    dd_command_router.py
    opencode_control_adapter.py
    feishu_cards.py
    dd_onboarding.py
    bridge_health.py
    acceptance-smoke.py
    windows/*.ps1
    macos/*.sh
  templates/
  evals/
  archive/
```

路径职责：

- `SKILL.md` 是技能触发、产品边界和总控工作流入口。
- `references/command-protocol.md` 是 `/dd` 协议和回复要求的规范来源。
- `references/security-notes.md` 是身份、allowlist 和密钥处理的安全规范。
- `references/windows.md` 与 `references/macos.md` 分别承载平台运行规范。
- `scripts/` 下 Python 文件承载确定性实现；平台脚本只负责本机服务安装、启动、停止、状态和日志。
- `templates/` 只提供示例配置或服务模板，不应被当作真实凭据来源。
- `archive/` 只作为历史资料保留，新能力不应依赖其中内容。

兼容边界用于解释哪些路径可以参考、哪些路径不能承接新实现：

- Windows 与 macOS 同属本地控制器架构，但服务管理入口不同，不能互相替代。
- Linux 模板可作为服务化参考；除非已有明确运行契约，不作为主要交付平台承诺。
- `feishu-bot-installer` 可作为只读参考，不参与 `dd-bridge` 的运行依赖。
- OpenCode TUI 内部命令只在本机 TUI 中成立；`dd-bridge` 不把 CLI headless 文本发送等同于 TUI 内部控制。

## 6. 验收标准与交付状态

本文档的验收重点不是证明某次运行成功，而是确认后来维护者能根据文档理解边界、找到入口、扩展能力并判断风险。

架构验收标准：

- 产品目标清楚，明确 `码多多` 是专用 OpenCode 远程控制器。
- 非目标明确，未引入通用 shell、通用机器人或裸 slash command 转发能力。
- 分层职责完整，能从飞书事件追踪到 OpenCode 执行和飞书回复。
- 关键能力都有输入、输出、执行边界、依赖、安全规则、证据和限制。
- Windows 与 macOS 平台职责分开，状态检查和服务健康判断路径清楚。
- 安全边界覆盖 allowlist、密钥脱敏、作用域和本机在线要求。
- 文档不包含运行日志、一次性排障过程或无实现支撑的能力承诺。

交付状态：

- 架构文档路径：`references/architecture.md`。
- 规范来源：`SKILL.md`、`references/command-protocol.md`、`references/security-notes.md`、`references/windows.md`、`references/macos.md`。
- 校验方式：检查章节结构、关键能力覆盖、路径真实性和历史状态语气残留。
- 维护建议：后续新增 `/dd` 能力时，应同步更新命令协议、能力契约、报告形态和最小验证方式。
