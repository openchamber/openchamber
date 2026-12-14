# session-group-section registration

## packages/nsh/harness/Harness.tsx

```
import { SessionGroupSectionFixture } from "./fixtures/session-group-section";
  ["session-group-section", SessionGroupSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SessionGroupSectionFixture } from "./session-group-section";
  ["session-group-section", SessionGroupSectionFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_record_circle from "./record-circle.svg";
  "record-circle": icon_record_circle,
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/projects/SessionGroupSection.tsx": {
      "module": "src/ui/session-group-section.tsx",
      "exports": {
        "SessionGroupSection": "SessionGroupSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionGroupSection | `components/session/sidebar/projects/SessionGroupSection.tsx` | `src/ui/session-group-section.tsx` | Renders the project or worktree header, folder and session rows, batch controls and bootstrap feedback. Folder ownership, list authority and reference routing are supplied by the host. |
```

## Lifted props

- `orderedSessions`, `folderProjection`, `collapsedFolderIds`, `folderOwnerKey`, `fallbackFolderScopeKey`, and `renderExtrasFor` carry the ordered list and folder/tree results from the sidebar selectors. Projection entries supply the scoped root rows, archived descendant sessions, and collapsed folder activity. Without a projection the group renders its unfiled sessions. The host provides lifecycle order for rows without a rank.
- `bootstrap` carries the selected directory's loading, trust pause, or failure notice and its scoped retry/access actions. The host resolves the failure text using `FolderFailureText`, including the machine name where applicable.
- `refs`, `boardDirectory`, `branchSubtitle`, `collapsedActivity`, `moreActivity`, and `directoryIndicator` are the results of the reference, project lookup, branch and live-status hooks. `openTrackerItem` uses the owning project directory for a source-board link.
- `toggleFolderCollapse`, `renameFolder`, `deleteFolder`, `moveSessionToFolder`, `showDeletionDialog`, and `requestDeleteSessions` are the existing scoped store and deletion operations. A cross-checkout move within an owner removes the previous assignment and then adds the target assignment in the host operation.

## Needs from other units

- The eight mapped folder, session, action, link, and dialog imports must land before runtime tests. The native folder wrapper currently measures the folder row subtree; a header ref from `SessionFolderItem` is needed to match the React drop rectangle precisely.
- The default layout checks the empty group and Start a session control. Both fixtures accept `state` for the other branches. The behavior tests map the two suffixed React test files to retry priority and reason, new draft arguments, scoped rename and deletion, and the actual URL and board directory.

