# Assistant image share

`src/ported/components/chat/message/body/useAssistantImageShare.ts` exports `useAssistantImageShare` and `assistantImageActions`. The port takes live NSH `ViewRef`s in place of DOM refs and measures the full message view with `measure()`. It reuses the original assistant text extraction and preserves the whole-turn versus displayed-slice distinction, file name, and success/failure messages.

The caller supplies `sliced` from the message slice owner and an `AssistantImageExport` adapter. The adapter receives either the selected native view or the ordered Markdown segments, the measured width in logical pixels (zero means no width was available), and the suggested PNG file name. It owns rendering with the current theme and syntax styling, capture, and the platform save destination. Cancellation resolves as `cancelled`; failures reject. The listed NSH `ViewRef` API measures a view but does not capture it, so the adapter is still needed before exposing the action.

Callers: the port of `components/chat/message/body/AssistantMessageBody.tsx` should use `useAssistantImageShare`; the port of `components/chat/engine/native/assistant/assistantActions.ts` should use `assistantImageActions`. The React image rendering tests are owned by `imageExport.ts`, which still requires a native renderer. There is no direct React test file for this hook.
