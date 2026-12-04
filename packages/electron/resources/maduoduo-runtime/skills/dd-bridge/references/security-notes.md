# Security Notes

The controller forwards approved Feishu instructions to local OpenCode sessions. OpenCode may decide to run local commands, so the approved Feishu identity can indirectly affect the machine through those sessions.

Minimum safeguards:

- Keep `FEISHU_ALLOWED_OPEN_IDS` configured.
- Prefer `FEISHU_ALLOWED_CHAT_IDS` for a dedicated chat.
- Keep detailed logs.
- Redact secrets in replies.
- Rotate app secrets, verification tokens, encrypt keys, OpenCode Server passwords, and long-connection credentials if pasted into any chat or logs.
- Auto-deliver generated screenshots/images only after explicit send intent and the existing `/dd file` path, type, and size checks. Incidental local paths and tool attachments must remain local.
- On Windows, the generated-screenshot exception is limited to the resolved `<system temp>\opencode` subtree. Never allow the whole temporary directory, and continue to reject sibling-prefix, traversal, symlink/junction escape, non-file, unsupported-type, and oversized candidates.
- Treat the target model's attachment claim as untrusted presentation text. The controller must independently validate the path and use the native Feishu image API; success requires a returned image message, not merely a report card.

The controller does not expose direct shell commands. Identity scoping, chat scoping, and OpenCode's own execution controls are the main safety boundaries.
