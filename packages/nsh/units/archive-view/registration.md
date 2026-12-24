# archive-view registration

### packages/nsh/harness/Harness.tsx

```ts
import { ArchiveSessionsViewFixture } from "./fixtures/archive-view";
  ["archive-view", ArchiveSessionsViewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ArchiveSessionsViewFixture } from "./archive-view";
  ["archive-view", ArchiveSessionsViewFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "inbox-unarchive",
  "instance",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_inbox_unarchive from "./inbox-unarchive.svg";
import icon_instance from "./instance.svg";
  "inbox-unarchive": icon_inbox_unarchive,
  "instance": icon_instance,
```

### packages/nsh/ui-units.json

```json
    "components/views/ArchiveView.tsx": {
      "module": "src/ui/archive-view.tsx",
      "exports": {
        "ArchiveSessionsView": "ArchiveSessionsView",
        "ArchiveView": "ArchiveView"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| archive-view | `components/views/ArchiveView.tsx` | `src/ui/archive-view.tsx` | The page draws what its owner derives (below): the archived sessions, their buckets, the worktree archive groups, labels and dates, and the conversation search. Grouping children under their parent, paging by 100, bucket selection, the count and empty-state lines, restore (`useSessionUIStore.unarchiveSession`), open (`setCurrentSession`), the open flag (`useUIStore`) and copying a session id (NSH `Clipboard`) are the unit's own. The page's `@min-[42rem]` container query is a width check from `onLayout` (672 pt). Browser `touch-action` and the `data-archive-*` attributes are not ported. The real message-search requests and the store derivations live with the owner. |
```

## Lifted props

- `sessions`: the listed, admitted archived sessions, newest first (`useListedArchivedSessions`, `components/views/archive/sessionSelectors`; `isSessionDirectoryAdmitted`; `useSpaceArchivesStore`; `useFolderPresenceStore`; `createSessionOwnershipIndex`).
- `buckets`: React's `buckets` memo (projects, spaces, other) from the same sources plus `useArchiveProjects`, `useWorktreeArchivesByProject` and `archivedSessionRoots`.
- `sessionsStatus`: `useGlobalSessionsStore((state) => state.status)` as the page reads it; absent, `ready`.
- `labelOf`: React's `labelOf` (`formatDirectoryName` of `lib/utils`, the space archive names, `useDirectoryStore`'s home).
- `isSpaceArchive`: `spaceArchives?.has(directory)` (`lib/spaces/space-archives`).
- `parentTitles`: `selectArchiveParentTitles` (`components/views/archive/sessionSelectors`).
- `formatSessionDateLabel`: `formatSessionDateLabel` of `components/session/sidebar/utils`.
- `worktreeGroups`, `worktreeArchiveBusy`, `onRestoreWorktree`, `onDeleteWorktree`, `worktreeArchiveDialog`: `useWorktreeArchivesByProject` and `useWorktreeArchiveActions` (`lib/worktrees/worktreeArchive`, `components/views/archive/useWorktreeArchiveActions`).
- `searchScopes`: `useSearchScopes`; without it the Search in menu is not drawn.
- `conversationSearch`: called once per view with an accessor of the current request (null while the field is empty), it returns an accessor of the results. `useArchiveConversationSearch` with React's options, `useSearchScopes`/`effectiveSearchScope`, `useSearchFailureText`, the per-bucket count and `archiveSearchResultContext` (`conversationContextFromLocation`, `resolveSidebarSessionLocations`). `expandedMatches(sessionId)` closes over the current query and author scope, reads the host's archived message search state, and exposes paging without discarding existing hits on a page error. Supply the marked snippets through `excerptSegments` and the expanded hits' `segments` (`leadWithMatch(splitSnippet(snippet))`).
- `openSessionLink`: `openSessionLink` (`lib/router/openSessionFromRoute`); clear a previous reasoning reveal for message jumps, as React does.
- `requestDelete`: `sessionEvents.requestDelete({ sessions, mode: 'session' })` (`lib/sessionEvents`).

## Needs from other units

- session-search-input: `SessionSearchInput` with React's `value`, `onSearch`, `mobile`, `placeholder`, `clearLabel`, `trailing`.
- archived-worktree-row: `ArchivedWorktreeRow` (`archive`, `busy`, `touch`, `onRestore`, `onDelete`).
- conversation-result-row: `ConversationResultRow` (`result`, `context`, `mobile`, `onOpen`, `onOpenExcerpt`, `trailing`).
- search-in-menu: `SearchInMenu` (`mobile`, `scope`, `onChange`).
- search-status-mark: `SearchStatusMark` (`status`, `scope`).
- context-menu: `ContextMenu` has no prop for the trigger's own press; the row's open press is on the trigger view, which `ContextMenu` wraps.

The paired fixtures use controls for loading, failure, and an empty archive because the React views share one session store. The reference fixture writes that store and serves fixture hits on the real conversation and message search routes. The native fixture checks title/ID results and navigation to the excerpt and an expanded hit through the lifted search contract.
