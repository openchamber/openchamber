# DD-Controller Domain

## Scope

DD-Controller 负责 session 发现、稳定身份与列表快照、默认 session、CLI headless 执行、Server API 原生能力、上下文、模型覆盖、rollover 和文件路径授权。

所有命令语义以 `../references/command-protocol.md` 为唯一权威；本文件只描述领域职责、流程和验证边界。

## Responsibilities

- 按 Desktop -> fixed Server -> CLI 选择一个健康发现来源。
- 用 stable session ID 保存 scoped list snapshot，索引不随 live 排序漂移。
- 通过 `opencode run --session` 执行普通任务，通过 `opencode export` 读取结果。
- 通过固定 Server API 创建严格空 session 和执行 native compact。
- 管理 `open_id + chat_id` 默认 session 和 session-scoped model override。
- 维护 `available`、`empty`、`calculating`、`unavailable` 上下文状态。
- pending 无可靠来源时 fail closed。
- 路径授权 request-bound、single-use，并在执行前二次 preflight。

## Non-Goals

- 不直接接收飞书事件或管理应用凭据。
- 不管理操作系统服务生命周期。
- 不提供 Shell、裸 TUI slash command 或 transcript pending 猜测。

## Workflow

1. 认证后的消息进入 router。
2. 从 scoped snapshot 或 stable ID 解析目标。
3. 校验 default、model、path 和 command capability。
4. 选择 CLI headless 或固定 Server API 原生路线。
5. mutation 后失效相关缓存/snapshot。
6. 用本次 export/API evidence 生成结构化结果。
7. 交由 DD-Feishu 渲染，保留文本 fallback。

## Validation

- 列表 source 单选且 fallback 原因明确。
- 索引在列表后 activity reorder 中仍解析到原 stable ID。
- strict new 在 Server 不健康时 fail closed。
- 运行中非空 session 不显示 `0%`。
- pending 不读取 transcript 关键词。
- model fragment 仅唯一匹配时写入。
- path grant 不可复用，copy/复检失败不继续任务。
- task、compact 和 rollover 以 fresh export/API evidence 闭环。
