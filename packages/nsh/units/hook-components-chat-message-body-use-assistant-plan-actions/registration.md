# Assistant plan actions

`src/ported/components/chat/message/body/useAssistantPlanActions.ts` ports the
hook from `packages/ui/src/components/chat/message/body/useAssistantPlanActions.ts`.
Call it under `useHook` so its dialog state survives changes to the message body.
The NSH button calls `handleSaveAsPlanClick` without a browser event. The button
owns press routing and keeps its enclosing row from handling that press again.

The caller supplies `createPlan` from the project context owner. The hook passes
the selected project, title, and original message text. Without that operation,
confirmation shows the existing save failure. The shared title helper stays in
`packages/ui`. Native translations and toasts replace the React providers.

React callers are `AssistantMessageBody` (`assistant-message-body`) and
`AssistantActionDialogs` (`assistant-action-dialogs`). This port adds the
standalone hook; wiring it into the transcript belongs to those units. No React
test directly exercises this hook.
