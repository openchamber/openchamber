# work-status-pinned-section registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusPinnedSectionFixture } from "./fixtures/work-status-pinned-section";
```

```tsx
  ["work-status-pinned-section", WorkStatusPinnedSectionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusPinnedSectionFixture } from "./work-status-pinned-section";
```

```ts
  ["work-status-pinned-section", WorkStatusPinnedSectionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusPinnedSection.tsx": {
      "module": "src/ui/work-status-pinned-section.tsx",
      "exports": {
        "WorkStatusPinnedSection": "WorkStatusPinnedSection"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "pushpin-2-fill",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
```

```ts
  "pushpin-2-fill": icon_pushpin_2_fill,
```

### packages/nsh/DOCUMENTATION.md

```md
| Work status pinned section | `chat/work-status/WorkStatusPinnedSection.tsx` | `src/ui/work-status-pinned-section.tsx` on the ported work status primitives: each pin's first text of its own session and message, Markdown stripped, else the neutral label, read from the session's parts or fetched through `opencodeClient.getSessionMessage`; the global sessions store covers a session the directory store has not delivered; the pin button unpins (a failure toasts, the button frees), the row reveals and leaves the work status; the loader while a reveal is in flight; presence reported as `pinned` | The directory store, message focus, session actions and the work status contexts are not shared modules, so they come in as props (Lifted props in `units/work-status-pinned-section/registration.md`); the section's wrapper view carries the unit's test id, as React's `<section>` does in the fixture |
```

## Lifted props

- `directorySession?: Session`: `useSession(sessionId, directory)` from `sync/sync-context.tsx` (the session in the directory's store). Absent, the global sessions store's record is used, as React falls back to it.
- `parts?: Record<string, Part[]>`: `useDirectorySync((state) => state.part[...], directory)` from `sync/sync-context.tsx`. Absent, every pin's text is fetched.
- `messageFocusInFlightId?: string | null`: `readMessageFocusInFlight(sessionId)` with `subscribeMessageFocusStatus` from `lib/router/messageFocus.ts`. Absent, no loader.
- `requestMessageFocus?: (sessionId, messageId) => void`: `requestMessageFocus` from `lib/router/messageFocus.ts`.
- `setContextObligatoryMessage?: (sessionId, directory, message, pinned) => Promise<void>`: `setContextObligatoryMessage` from `sync/session-actions.ts`. Absent, an unpin does nothing.
- `leaveWorkStatus?: () => void`: `useLeaveWorkStatus()` (`LeaveWorkStatusContext`, `components/chat/work-status/leaveWorkStatus.ts`).
- `reportWorkStatusPresence?: (id, present) => void`: the `PresenceContext` value behind `useReportWorkStatusPresence` (`components/chat/work-status/presenceContext.ts`); reported as `("pinned", present)` on change and `("pinned", false)` on dispose, as React's effect does.

## Needs from other units

- `work-status-primitives` (`./work-status-primitives`): `WorkStatusSection` (`title`, `icon`, children) and `WorkStatusRow` with React's `leading`, `muted`, `label`, `labelDir`, `value`, `onClick`, `ariaLabel`. A press on a control inside `leading` must not also run the row's `onClick` (React's `event.stopPropagation()` on the unpin button).
- `tooltip`: the unpin tooltip uses `Tooltip` with `content`, `side`, `sideOffset` and `triggerClass`, as landed.

## Fixture

Both fixtures replace `opencodeClient.getSessionMessage` with `fetchPinnedMessage` from the states file, as React's tests spy on it: `msg_fetched` resolves with its own text, `msg_foreign` with text parts of another session and another message, every other id rejects. The NSH fixture also probes each call as `getSessionMessage:<sessionId>:<messageId>`. The unpin-in-flight look (the button disabled at `opacity-40`) has no fixture state: React reaches it only while the real `setContextObligatoryMessage` request is pending, which the React fixture cannot hold open without faking the session action; the `unpin-pressed` interaction covers the press itself.
