# mobile-session-switcher registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileSessionSwitcherFixture } from "./fixtures/mobile-session-switcher";
```

```tsx
  ["mobile-session-switcher", MobileSessionSwitcherFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileSessionSwitcherFixture } from "./mobile-session-switcher";
```

```ts
  ["mobile-session-switcher", MobileSessionSwitcherFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileSessionSwitcher.tsx": {
      "module": "src/ui/mobile-session-switcher.tsx",
      "exports": {
        "MobileSessionSwitcher": "MobileSessionSwitcher"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile session switcher | `apps/MobileSessionSwitcher.tsx` | `src/ui/mobile-session-switcher.tsx`: the recent-sessions dialog under the header (a popover at the anchor on a tablet), rows with title (untitled fallback), project and branch, the activity indicator and duration or the compact time, the selected current session, a 140 ms exit, Escape closes, choosing a row sets the project and the session | The panel is an `Overlay` placed under the header (safe-area top + 56 pt + 8), so a press outside it (not on the anchor) closes it and Escape comes through `onCancel`; the header height is a fixed 56 pt; the keyframe animations are a transition on exit only; `oc-side-safe-area` and `oc-hide-scrollbar`. The store and hook reads are props (`units/mobile-session-switcher/registration.md`) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `items` | `useSwitcherItems(open, { maxParents: 10, ignorePins: true, currentSessionId })` (`components/session/sidebar/shell/useSwitcherItems.ts`). Absent: none, the empty line |
| `isTabletLayout` | `useTabletLayout().enabled` (`@/lib/device`). Absent: phone |
| `anchorLeft` | the anchor's left edge measured against the wrapper, clamped to the popover width. Absent (`undefined`): the unit measures `anchorRef` itself while open; `null`: no popover |
| `anchorRef` | `anchorRef` (an accessor of the trigger's `ViewRef`): measured for the popover's left edge, and a press on it does not count as outside |
| `useRowState` (`(sessionId, active) => Accessor<SwitcherRowState>`) | the same reads as `rowState`, called once in each row so they can be hooks; wins over `rowState` |
| `rowState` (`(sessionId, active) => { unread, markedUnread, turnActivity, hasActivityDuration }`) | `useSessionUnread`, `useSessionMarkedUnread` (`@/sync/session-unread`), `useSessionTurnActivity` (`@/sync/global-session-status`), `useHasSessionTurnDuration` (`@/sync/session-turn-duration`). Absent: idle and read |
| `timeLabel` (`(session) => string`) | `formatSessionCompactDateLabel(getSessionActivityTime(session))` (`components/session/sidebar/utils.tsx`, `@/sync/session-ordering`). Absent: no time |
| `onShown` | `refreshGlobalSessionsWhenShown(GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS)` (`@/hooks/useGlobalSessionsPolling` for the interval) |

## Needs from other units

- `session-activity-indicator`: `SessionActivityIndicator` with `state`.
- `session-activity-duration`: `SessionActivityDuration` with `sessionId`, `running` and a class.

## Variants

The fixture shows one switcher (the panel is fixed to the screen). The `variant` URL parameter picks its state in both fixtures: NSH reads `host.params.variant`, React reads `location.search`. `empty` leaves the global sessions store empty, `running` marks `ses_3` active in React's `useGlobalSessionStatusStore` and passes `turnActivity: "running"` in NSH, `tablet` puts an anchor at the left edge (React clamps its left to 8, NSH gets `anchorLeft` 8). React's tablet popover also needs `useTabletLayout().enabled`, which reads the viewport: the reference page shows it only in a viewport of tablet size.

Unread state comes from the sessions themselves: `ses_2` has an unseen turn (`time.idle` after `time.viewed`) and the active `ses_1` is marked unread in its metadata, so both draw the unread dot; the NSH fixture derives `rowState` from the same fields as `sync/session-unread`.
