# context-sidebar-tab registration

### packages/nsh/harness/Harness.tsx

```ts
import { ContextPanelContentFixture } from "./fixtures/context-sidebar-tab";
  ["context-sidebar-tab", ContextPanelContentFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ContextPanelContentFixture } from "./context-sidebar-tab";
  ["context-sidebar-tab", ContextPanelContentFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/ContextSidebarTab.tsx": {
      "module": "src/ui/context-sidebar-tab.tsx",
      "exports": {
        "ContextPanelContent": "ContextPanelContent"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| context-sidebar-tab | `components/layout/ContextSidebarTab.tsx` | `src/ui/context-sidebar-tab.tsx` | The view model, the token and character estimates and the raw message rows are React's; untyped fields are read through zod (`z.json()` and small schemas) instead of `typeof` checks. Providers come from `useConfigStore` through the state binding. Numbers and the cost format through `src/lib/i18n/intl` (React's `formatMoney` writes the same USD format). Colours React writes as `var(--…)` styles are token classes (`bg-primary-base`, `bg-status-warning`, …). The two-column stat grid and the three-column token grid are wrapping rows. Copying the raw JSON uses NSH `Clipboard`. Not ported: `React.memo` on rows, `HighlightedCode`'s CSS `fontSize: var(--text-micro)` and line height (the dep's own), `dir="auto"`. The fixture shows one state at a time, by the `state` parameter: React's page has one current session. React has no tests of this component. |
```

## Lifted props

- `currentSessionId`: `useSessionUIStore((state) => state.currentSessionId)` read by the owner, with the messages and sessions of that session's directory (the unit takes no directory).
- `sessions`: `useSessions(currentSessionDirectory)` (`sync/sync-context`, not admitted).
- `sessionMessages`: `useSessionMessageRecords(currentSessionId, currentSessionDirectory)` (`sync/sync-context`).
- `transcript` (NSH only): a native app's messages as it has them (id, role, created, parts label, user snippet, JSON) with the session's provider and model, in place of `sessionMessages`. With it the counts, times and rows come from the transcript, and every token figure (context fill, session and last-reply cards, breakdown, a row's token column) shows "—" because the native transcript carries no usage; `messages: null` shows the counts as "—" too. The fixtures do not cover it: React has no such input.
- `inPanelHeader`: `useInContextPanelHeader()` (a React context of `components/layout/contextPanelHeaderSlotContext`).
- `rawMessagePreview`: `derivePartsLabel`, `deriveUserSnippet` and `formatMessagePreviewTime` with `useUIStore.timeFormatPreference` (`components/layout/rawMessagePreview`, not admitted: `toLocaleString`). Absent, the rows show no parts label, snippet or time.
- `formatDateTime`: `formatDateTimeForPreference(timestamp, timeFormatPreference, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })` (`lib/timeFormat`). Absent, "-".

## Needs from other units

- context-panel-header-slot: `ContextPanelHeaderToolbar` (children).
- highlighted-code: `HighlightedCode` (`language`, `code`, `wrap`, `style`).
