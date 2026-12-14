# useAssistantForkActions for NSH

`packages/ui/src/components/chat/message/body/useAssistantForkActions.ts` is ported to `src/ported/components/chat/message/body/useAssistantForkActions.ts`. Every export keeps its name and the hook keeps its argument object and return shape. It runs under `useHook` (`src/state/hooks`), with React's state and callbacks from the hooks layer.

## What was replaced

| React | NSH |
|---|---|
| `handleForkClick(event?: React.MouseEvent<HTMLButtonElement>)` | `handleForkClick(event?: ForkPressEvent)`, an object with optional `stopPropagation` and `preventDefault`. A native press needs neither; a caller passing React's event still type-checks. |
| `toast` from `@/components/ui` | `toast` from `src/ui/toast` |
| `useI18n().t` | `t` from `src/lib/i18n`, read when the toast is raised |
| `error instanceof WorktreeRequiresGitRepositoryError` (`lib/worktrees/worktreeCreate`, not admitted) | the error's `name`, which that class sets to `WorktreeRequiresGitRepositoryError` |
| `openParallelComposer` from `lib/multirun/openParallelComposer` (not admitted) | the optional `openParallelComposer(prompt)` argument. Without it, the multi-run fork does nothing. |

The admitted stores (`sync/session-ui-store`, `stores/useUIStore`, `stores/useGlobalSessionsStore`) and helpers (`lib/multirun/identity`, `lib/messages/executionMeta`) are imported unchanged.

## Lifted props

- `openParallelComposer?: (prompt: string) => void` stands for `openParallelComposer` from `@/lib/multirun/openParallelComposer`. It receives the prefilled multi-run prompt.

## Not ported

Nothing else. packages/ui has no test of this hook; `tests/ported/components/chat/message/body/use-assistant-fork-actions.test.tsx` covers its behavior.

## Importers

- `assistant-message-body` (`components/chat/message/body/AssistantMessageBody.tsx`)
- `assistant-action-dialogs` (`components/chat/engine/native/assistant/AssistantActionDialogs.tsx`)
