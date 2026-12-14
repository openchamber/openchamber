# Session project scroller registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionProjectScrollerFixture } from "./fixtures/session-project-scroller";
  ["session-project-scroller", SessionProjectScrollerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionProjectScrollerFixture } from "./session-project-scroller";
  ["session-project-scroller", SessionProjectScrollerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/projects/SessionProjectScroller.tsx": {
      "module": "src/ui/session-project-scroller.tsx",
      "exports": { "SessionProjectScroller": "SessionProjectScroller" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionProjectScroller | `components/session/sidebar/projects/SessionProjectScroller.tsx` | `src/ui/session-project-scroller.tsx`: ordered sidebar rows, discovery actions, folder and archive dialogs, and drag routing | The host supplies the sidebar projection, folder authority, archive eligibility and runtime actions. Native row units supply the scroll window, sticky headers and drag events. |
```

## Lifted props

- `model.pages`, `pendingRemoval`, `savedSectionIds`, `editingSection`, `orderedPickerProjects`, `projectLabel`, `projectDescription`, `failureText`, `isWorktreeWork`, `isPinnedZoneRow` and `sessionExtras` supply results of sidebar/store helpers that are unavailable in NSH.
- `defaultChatProjectId`, `closeMainSurfaces`, `openProjectOnBoard`, `openSpacesPage`, `revealProjectFolder` and `fileManager` are runtime-specific project operations.
- Folder, trust, discovery, visibility, section reorder and archive callbacks bind the original store actions; the unit routes them using the row's project, stable row key, real folder scope and current folder authority. The host's drop action must revalidate current membership before moving the session.

## Needs from other units

- The sortable and draggable rows connect drag start and end to the scroller, with the current row key, placement offset, owner and same-group sorting information. `SessionSidebarRows` supplies the scroll window and applies the focused/editing retention and held-row offset. `CrossfadeZoneHeaders` owns sticky measurement and transitions; it receives the native scroll ref.
- `RowDragPreview` needs native row rendering in place of the React DOM clone. The folder and archive dialogs use native selection and focus handling.

## Coverage

The paired fixtures cover empty and search-empty lists, a search result made only of a managed chat, search pagination, project selection, folder branches, loading, failures, access states, show-more/fewer, and narrow, RTL, mobile, and VS Code frames. The native tests assert the managed-chat search result, the selected single project, and directory-specific retry, grant and trust actions. The render-descriptor helper tests for main-workspace-only grouping and missing main groups still need equivalent native assertions. Drag, archive and folder deletion interactions need paired proof after the dependency contracts land.
