## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionErrorNoticeFixture } from "./fixtures/session-error-notice";
  ["session-error-notice", SessionErrorNoticeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SessionErrorNoticeFixture } from "./session-error-notice";
  ["session-error-notice", SessionErrorNoticeFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/SessionErrorNotice.tsx": {
      "module": "src/ui/session-error-notice.tsx",
      "exports": {
        "SessionErrorNotice": "SessionErrorNotice"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Session error notice | `packages/ui/src/components/chat/SessionErrorNotice.tsx` | `src/ui/session-error-notice.tsx` | NSH has no `status` role, so the notice uses a group with polite announcements. The host supplies the session snapshot, message refresh, diagnostic dialog and chat width. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `latestError` | `sync/notification-store.ts`, `useLatestSessionError` | No reported error. |
| `status` | `sync/sync-context.tsx`, `useSessionStatus` | Unknown until the status snapshot is ready. |
| `statusSnapshotReady` | `sync/sync-context.tsx`, `useSessionStatusSnapshotReady` | `false`. |
| `lastMessage` | `useLastMessageState` in `SessionErrorNotice.tsx` | No loaded last message. The caller supplies the resolved state for the selected session. |
| `storedFailure` | `useStoredFailure` in `SessionErrorNotice.tsx` | No saved failure. The host resolves the last turn and parent tool error before rendering the notice. |
| `refetchSessionMessages` | `sync/session-actions.ts` | The no-reply notice needs a message reader. A reader that rejects still settles verification, as in React. |
| `diagnosticDialogAvailable` | `lib/diagnostics/dialog-availability.ts`, `DiagnosticDialogAvailableContext` | `false`. |
| `onShowOpenCodeStatus` | `lib/openCodeStatus.ts`, `showOpenCodeStatus` | The diagnostics button is available when the host supplies both the action and the dialog. |
| `chatWidth` | `hooks/useChatWidthAttribute.ts`, `useUIStore` | `default`, the 768-point cap. |

## Needs from other units

`LongErrorText` does not expose a focusable scroll viewport when expanded or a controls association from its toggle. React's expanded viewport can be reached with Tab. The port uses the landed disclosure and its native expanded state.

Both fixtures exercise current reports taking precedence over stored errors, and support a single visible scenario by `case`. The React reference can also hold, fail, or recover the unanswered message reader. Layout checks require the frame even when the notice should be absent.
