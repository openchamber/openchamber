# DD-Feishu Domain

## Scope

DD-Feishu 负责飞书/Lark 长连接、身份 allowlist、dd onboarding、事件去重、reaction、移动端友好文本/卡片和 native file/image 发送。

命令输入与失败语义来自 `../references/command-protocol.md`，飞书后台配置来自 `../references/feishu-open-platform.md`。

## Responsibilities

- 只使用长连接接收入站消息和 `card.action.trigger`。
- 按 `open_id + chat_id` 授权，不按客户端、设备或 IP 授权。
- 去重后向接受的消息发送非阻塞 reaction acknowledgement。
- 将 controller 结构化结果渲染为卡片，并提供语义完整的文本 fallback。
- 区分 card render/send capability 与 card-action callback capability。
- 通过 native image/file API 交付已通过 controller 授权的文件。
- 对明确截图请求，忽略目标模型关于“无法内嵌附件”的自我判断，由 controller 独立验证路径并决定是否调用 native image API。
- 使用 `dd_onboarding.py` 管理码多多专用凭据、身份发现和连接检查。

## Safety

- 不输出 App Secret、token、Encrypt Key 或 ticket。
- 配置默认 dry-run；写入、替换和清除需要明确确认。
- token 获取只证明 credential 有效，不证明 inbound、callback 或发布完成。
- 卡片 action 必须复检调用者、request、stable target、过期和幂等状态。
- 本地路径或 Markdown link 不得渲染为“已发送附件”。

## Workflow

1. 校验 app 配置和长连接事件。
2. 去重并验证 allowlist。
3. 发送可选 reaction，不因 reaction 失败阻断命令。
4. 将消息交给 DD-Controller。
5. 发送文本/卡片结果；附件走 native upload。
6. 图片闭环校验 `msg_type=image`、HTTP 状态和 Feishu 业务码；失败时保留报告并明确说明附件失败原因。
7. 对 callback 做授权和 request-bound 复检后再继续动作。

## Onboarding Closure

- 飞书后台能力、权限、事件和 callback 已配置并发布新版本。
- `env validate` 通过且 secret 不出现在输出。
- 用户从目标 chat 发送 `hi`，`wait-hi --write` 写入正确 allowlist。
- 用户实际发送 `/dd status` 或 `/dd ls`，事件日志和回复均出现。
- 需要交互卡片时，必须额外完成一次真实按钮点击回调验证。
