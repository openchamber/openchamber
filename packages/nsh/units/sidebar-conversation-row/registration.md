# sidebar-conversation-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SidebarConversationRowFixture } from "./fixtures/sidebar-conversation-row";
  ["sidebar-conversation-row", SidebarConversationRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SidebarConversationRowFixture } from "./sidebar-conversation-row";
  ["sidebar-conversation-row", SidebarConversationRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/SidebarConversationRow.tsx": {
      "module": "src/ui/sidebar-conversation-row.tsx",
      "exports": {
        "SidebarSearchMore": "SidebarSearchMore",
        "SidebarSearchArchivedCaption": "SidebarSearchArchivedCaption",
        "SidebarSearchShowMore": "SidebarSearchShowMore",
        "SidebarConversationRow": "SidebarConversationRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SidebarConversationRow, SidebarSearchMore, SidebarSearchArchivedCaption, SidebarSearchShowMore | `components/session/sidebar/SidebarConversationRow.tsx` | `src/ui/sidebar-conversation-row.tsx` | The selection (`useSessionUIStore`, `useUIStore` with `isChatCoveredByPage`), `messageSearchEnabled` and the runtime key are read as in React. The per-session message search, opening a session link, the reasoning reveal, the VS Code check and the compact age label are lifted props. The `data-sidebar-*` attributes have no counterpart (each part has a test ID). `role="status"` becomes a polite live region; `dir="auto"` becomes `writingDirection: "auto"`. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `messageMatches` | `useMessageSearch({ query, enabled: true, limit: 20, sessionId, lifecycle: "all", role })` of `hooks/useMessageSearch`, with the fixed limit and lifecycle included in the request and each hit's snippet already split by `leadWithMatch(splitSnippet(snippet))`; absent: an idle search, no extra matches listed |
| `excerptSegments` | The title row's excerpt from `leadWithMatch(splitSnippet(snippet), mobile ? 48 : 20)`; absent: the downstream row's plain-text excerpt |
| `openSession` | `requestReasoningReveal(null)` (`components/chat/search/reasoningReveal`) then `openSessionLink(sessionId, messageId)` (`lib/router/openSessionFromRoute`) |
| `isVSCodeRuntime` | `isVSCodeRuntime()` of `lib/desktop`; absent: `false` |
| `formatAge` | `formatSessionCompactDateLabel(updatedAt)` of `components/session/sidebar/utils.tsx` (a React module with no unit); absent: no age |

## Needs from other units

- `conversation-result-row` (not written yet): `ConversationResultRow` with React's props `result`, `mobile`, `selected`, `leading`, `age`, `onOpen`, `onOpenExcerpt`, `onShowMoreMatches`.
- `session-timeline-row-body` (not written yet): `TimelineProjectIcon` with `project`, `label`.
- `row-mark-tooltip` (not written yet): `RowMarkTooltip` with `label` and children; the codemod notes React's `RowMarkTooltip` takes no children while `SidebarConversationRow` passes it the folder mark, so the ported `RowMarkTooltip` must accept children.
- The helpers of `components/session/sidebar/utils.tsx` (`formatSessionCompactDateLabel`) have no unit in the map.

The fixture drives the real React search through a synthetic runtime response and matches NSH's resolved states for pending, unavailable, too short, failed, paging, and retry. It exercises runtime, author and policy changes on a mounted row. The `SidebarConversationRow.test.tsx` cases map to exact session/message actions, location and age labels, extra-match scope, pagination, disabled policy, and runtime invalidation. `sidebarConversationSearch.integration.test.tsx` also tests sorting, directory admission, aggregate result counts and paging by section; those remain with the list and search-model owners.
