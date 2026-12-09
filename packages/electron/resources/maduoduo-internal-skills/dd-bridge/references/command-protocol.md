# `/dd` Command Protocol

本文是码多多命令语义的唯一规范来源。其他文档只能链接本文，不得重新定义命令行为。

## Namespace And Scope

- `/dd` 是唯一被处理的飞书 slash-command 命名空间。
- 裸 `/compact`、`/module`、`/run`、`/oc`、`/opencode` 不转发。
- 默认 session 按 `open_id + chat_id` 隔离。
- 普通非 slash 文本仅在该作用域已有默认 session 时等价于 `/dd <selected> <text>`。
- 无默认 session、session 已消失或目标不唯一时要求用户重新 `/dd ls` 和选择，不猜测。

## Discovery And Identity

`/dd ls` 采用动态发现，不依赖固定目录清单、不遍历磁盘：

```text
1. OpenCode Server API 项目枚举（GET /project）
2. 全局会话列表（GET /session?limit=<DD_BRIDGE_SESSION_LIMIT，默认500>）覆盖 global 项目
3. 对每个非 global 项目 worktree 并行查询 GET /session?directory=<worktree>
4. Maduoduo/OpenChamber Desktop API（仅已知目录，作为控制面/状态增强源）
5. OpenCode CLI session list 兜底（仅在前几层均无结果时；workspace 用 OpenCode 数据库补齐）
```

Server 全局列表覆盖 global 项目；其他项目目录通过 `/project` 动态枚举后按 worktree 查询，因此桌面端后续新建、未在 `sessionDirectories` 登记的目录也会被发现。已知目录（`sessionDirectories` 与 OpenChamber 活跃目录）仅用于 Desktop 增强和 `/dd new` 目录选择，不再是 Server 发现边界。项目 worktree 查询使用有界并发（`DD_BRIDGE_SERVER_DISCOVERY_CONCURRENCY`，默认 4），单个项目失败不影响其他项目。

候选只保留顶层 session，按 stable session ID 去重，取各来源最大的有效 `updated_at_ms`（时间戳相同时 desktop 候选优先，保留 desktop 状态语义），全局倒序后返回最近 10 个。普通 `/dd ls` 不执行 CLI export。展示层 Top 10 中 status 未知的 session，按其 workspace 目录做有界（≤10 个目录）的 Server `/session/status` 富化，识别 busy/executing/active child。

每个 session 使用 OpenCode stable session ID 作为真实身份。显示索引只是当前 `open_id + chat_id` 的列表快照：

- `/dd ls` 保存 index -> stable ID snapshot。
- 后续 `/dd 1 ...` 优先解析该 snapshot，即使 live update 顺序变化也不漂移。
- 新一次 `/dd ls` 替换该作用域 snapshot。
- 卡片动作必须携带 stable ID，不依赖点击时重新计算 index。
- snapshot 中目标已不存在时 fail closed，并要求刷新列表。

`recent` 表示最近更新，不代表本地 TUI 窗口仍打开。

## Core Commands

```text
/dd help
/dd status
/dd ls
/dd ls full
/dd cur
/dd pending
/dd hot
/dd risk
/dd default
/dd default clear
/dd exit
/dd clear
/dd new
/dd new <task>
/dd <index>
/dd <index> <task>
/dd <index> new
/dd <index> new <task>
/dd <index> compact
/dd <index> rollover [title]
/dd <index> models [model-or-fragment|default]
/dd <index> sum
/dd <index> tail
/dd <index> tail <1-10>
/dd <index> tail full
/dd file <path>
```

`/dd compact`、`/dd models ...` 等无索引形式只在已有默认 session 时有效。

`tail` 输出分为三档：无参数时只显示最后一条 assistant 结果；`tail <1-10>` 显示最近 N 条文本消息；`tail full` 显示最多 10 条受限尾段。所有档位均强制刷新 export，并受字符上限和敏感信息过滤保护，不返回完整原始 transcript。

## Selection And Default

- `/dd <index>` 选择 snapshot 中 stable ID，并设置当前作用域默认 session。
- `/dd cur` 显示默认 session stable ID、短 ID、状态和有效模型覆盖。
- `/dd default` 显示默认 session；`/dd default clear`、`/dd exit`、`/dd clear` 清除选择。
- 默认 session 不存在时不自动选择最新 session。

## Strict New

`/dd new` 语义严格，不允许 near-empty CLI fallback：

- 必须通过固定 OpenCode Server API `POST /session` 创建严格空 session。
- Server API 不健康、目录不可授权、响应无 stable ID 或创建验证失败时，命令 fail closed。
- 成功后设置为当前 `open_id + chat_id` 的默认 session，并刷新/失效相关 snapshot。
- 选择应用可见工作目录；优先显式 `DD_BRIDGE_NEW_SESSION_DIRECTORY`，再使用当前桌面项目或平台约定目录。
- 不在根目录或未知目录中静默创建。

`/dd new <task>` 先完成上述严格创建，再通过正常 CLI headless 路线执行 task。创建失败时不得执行 task。

`/dd <index> new [task]` 只复用源 session 的 workspace/model/title 元数据，不迁移历史。历史迁移使用 rollover。

## Task Execution

普通任务默认路线（`DD_BRIDGE_SERVER_EXECUTION`，默认 `auto`）：

```text
stable session ID
-> auto: 固定 OpenCode Server API POST /session/:id/prompt_async（health 探测通过时）
   -> 轮询 /session/status + GET /permission
   -> 权限请求 -> 飞书审批卡片 -> POST /permission/:requestID/reply
   -> opencode export -> execution report
-> 降级: opencode run --session <id> [--model <provider/model>] --dir <session-directory> <task>
-> opencode export <id>
-> execution report
```

- `server` 强制 Server API；`cli` 强制 CLI headless；`auto` 在 Server health 探测失败时降级 CLI。
- Server 路线中，OpenCode 权限请求（如 `external_directory`、`bash` 等）暂停执行并转为飞书审批卡片（允许本次/始终允许/拒绝）。审批 request-bound、单次消费、`open_id + chat_id` 作用域校验；敏感路径不发卡片直接拒绝；审批 TTL 默认 1800 秒，超时 fail-closed 自动拒绝。
- 无审批通道（卡片按钮未启用或投递失败）时 fail-closed 拒绝该权限请求，不静默放行。

task 文本不得通过 Windows `shell=True` 命令字符串插值。报告只能依据本次 run/export evidence 声明 finish、结果和 token。

## Context States

上下文必须显式使用以下状态：

| State | Meaning | Display rule |
|---|---|---|
| `available` | export 提供可信 token | 显示 used/limit 和 percent |
| `empty` | 已确认 transcript 为空 | 可以显示 `0%` |
| `calculating` | session 正在运行且尚无可信 fresh token | 显示计算中，不显示 `0%` |
| `unavailable` | 无法读取可信上下文 | 显示不可用及简短原因 |

运行中的非空 session 绝不能显示 `0%`。列表缓存只能优化读取；task、tail、compact、创建和其他 mutation 必须强制刷新或失效相关缓存。

风险阈值：

```text
>= 70%: 接近上限
>= 85%: 建议 compact/rollover
>= 95%: 高风险
```

## Pending

`/dd pending` 列出可靠的等待项，且仍然 fail-closed：

- 可信来源：桥审批状态（`server_permissions.json` 中 `waiting` 的权限审批）+ OpenCode Server API `GET /permission` 中未被桥发起的等待项。
- Server API 不可达时只报告桥审批状态，其余明确不可判定，不返回猜测的空列表或成功状态。
- 不从 transcript、关键词、last message、finish 字段或长时间无输出推断 pending。
- 卡片按钮、`ok`、`go` 等控制也不能证明存在 native approval。

## Models

- `/dd models` 默认作用于当前默认 session；`/dd <index> models` 查询该 session 的有效覆盖和候选。
- `/dd <index> models <provider/model>` 接受完整模型 ID。
- 配置 `bridge.managed_model_prefixes` 或 `DD_BRIDGE_MANAGED_MODEL_PREFIXES` 后，候选列表、fragment 和完整模型 ID 均限制在该范围；范围无匹配或完整 ID 越界时 fail closed。
- fragment 必须在 `opencode models` 中唯一匹配；零匹配或多匹配均 fail closed 并返回候选提示。
- `/dd <index> models default` 清除 `open_id + chat_id + stable session ID` 范围的覆盖。
- 模型配置不写入 `dd-bridge.json`，只在当前进程内存中保存。任务模型优先级：会话级覆盖（`/dd <index> models <model>`，或对当前默认 session 的 `/dd models <model>`）→ 该 session 当前模型 → OpenChamber 默认模型（桌面端设置）。继续某个 session 任务时未显式切换模型则沿用其现有模型；新建任务使用 OpenChamber 默认。
- 带默认 session 时，自然语言 `切换模型为 X`、`模型切换为 X`、`设置模型为 X`、`设定模型为 X`、`模型设置为 X`、`换模型为 X`、`改模型为 X`、`模型改为 X`、`切到 X`、`换成 X`、`改为 X`、`用 X` 等价于 `/dd <index> models X`；其他措辞（例如裸 `设置模型 X` 无 `为`）不识别为模型指令，会被当作普通任务发送。无法确定模型时用 `/dd <index> models` 先看候选。
- 模型覆盖只影响后续 CLI headless `opencode run --model`，不宣称执行了 TUI `/module`。

## Compact And Rollover

- `/dd <index> compact` 使用固定 Server API `POST /session/:id/summarize`。
- 不使用 `opencode run --command compact`，也不发送 `/compact` 文本伪装成功。
- compact 成功需报告 before/after fresh context；API 不可用时返回可操作错误，可建议 rollover 或本地 TUI。
- `/dd <index> rollover [title]` 先从源 session 生成 handoff，再严格创建新 session 并 seed handoff。
- handoff 或 seed 任一步失败时不得伪报完整迁移；保留源 session，报告实际阶段。

## File And Path Authorization

`/dd file <path>` 只发送一个既有文件：

- 路径必须 canonicalize 后位于配置允许根目录内。
- 授权以具体 request 和 canonical path 绑定，`read_once` 成功消费后立即失效。
- 相对路径、符号链接、junction、大小写和父目录边界必须按平台安全解析。
- 部分授权、copy-to-workspace 失败、文件变化、类型/大小不符或二次 preflight 失败均 fail closed。
- 不允许通过字符串前缀判断路径包含关系。
- 图片使用 Feishu native image；其他文件使用 file route。
- 用户未明确要求交付时，不从报告中的偶然路径自动发送文件。
- 明确截图/图片交付时，目标 OpenCode session 只负责生成既有文件并在结果中给出路径；是否能发送附件由 controller 决定。不得因为目标模型声称“无法内嵌附件”而跳过 controller 的 native image route。
- Windows 允许根可包含 `<system temp>\opencode` 专属子目录，用于 OpenCode 生成的临时截图；不得允许整个 `%TEMP%`。其他平台继续按 canonical allowed roots 判断。
- 自动附件发现若找到图片路径但安全检查失败，必须返回明确的路径检查错误，不得静默只发送执行报告。
- 图片交付成功必须同时有执行报告成功和 Feishu `msg_type=image`、HTTP 2xx、业务 `code=0` 证据；只有本地文件、Markdown 路径或上传前候选不算成功。

路径授权卡片动作仅在 `card.action.trigger` 已配置、发布并有 live click evidence 时声明可用。否则返回文本路径状态和人工安全选项，不声称按钮可操作。

## Cards And Acknowledgements

- 接受且非重复的消息可添加原生 reaction；reaction 失败不阻塞命令。
- 状态、列表、执行、compact、路径授权和权限审批可使用卡片，但文本 fallback 必须保持完整语义。
- 卡片 capability 分开报告：render/send 成功不等于 action callback 成功。
- stable-ID card action 必须验证调用者 `open_id + chat_id`、request ID、过期时间和幂等状态。
- 权限审批卡片动作（允许本次/始终允许/拒绝）在 `card.action.trigger` 已配置、发布并有 live click evidence 时声明可用；否则 fail-closed 拒绝权限请求。
- 任何 card callback 未验证或过期时 fail closed。

## Timeouts

```text
OPENCODE_ADAPTER_TIMEOUT_SECONDS: default 3600, minimum 3600
OPENCODE_SERVER_TIMEOUT_SECONDS: default 3600
DD_BRIDGE_EVENT_TIMEOUT_SECONDS: default 3600, minimum 900
DD_BRIDGE_PERMISSION_APPROVAL_TTL_SECONDS: default 1800, minimum 300
DD_BRIDGE_PERMISSION_POLL_SECONDS: default 2, minimum 1
```

事件 timeout 不得配置低于 900。适配器值低于 3600 时按最低值处理。Server 默认值为 3600；具体调用可使用更短的只读探测 timeout，但不得把探测 timeout 写成任务/compact timeout。审批 TTL 超时后该权限请求按 fail-closed 自动拒绝。

## Status And Heartbeat

`/dd status` 至少区分：

- controller process running；
- Feishu long connection connected；
- heartbeat/status timestamp fresh；
- fixed Server API health 和版本；
- 当前 discovery source；
- CLI send capability；
- 默认 session 与模型覆盖；
- card render/send capability 与 card-action callback capability。

健康判定必须包含新鲜 heartbeat。计划任务为 `Ready`、LaunchAgent loaded 或 systemd enabled 都不等于 healthy。heartbeat stale 时即使 PID 存在也要报告 degraded/unhealthy。

## Failure Semantics

- 授权、目标、snapshot、Server、模型、pending、路径和回调不确定时 fail closed。
- 不得将历史成功状态继承到当前命令。
- 每个命令开始时清理当前 ACK/progress/target 诊断字段，并记录本次 stable target。
- mutation 后刷新或失效 discovery、export、default 和 card snapshot 状态。
- 回复提供最短可执行恢复命令，不泄露 secret 或私人路径。
