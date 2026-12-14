# unified-working-changes-body registration

### packages/nsh/harness/Harness.tsx

```ts
import { UnifiedWorkingChangesBodyFixture } from "./fixtures/unified-working-changes-body";
  ["unified-working-changes-body", UnifiedWorkingChangesBodyFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UnifiedWorkingChangesBodyFixture } from "./unified-working-changes-body";
  ["unified-working-changes-body", UnifiedWorkingChangesBodyFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/UnifiedWorkingChangesBody.tsx": {
      "module": "src/ui/unified-working-changes-body.tsx",
      "exports": {
        "UnifiedWorkingChangesBody": "UnifiedWorkingChangesBody"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
  "arrow-go-back": icon_arrow_go_back,
```

### packages/nsh/DOCUMENTATION.md

```md
| unified-working-changes-body | `components/views/git/UnifiedWorkingChangesBody.tsx` | `src/ui/unified-working-changes-body.tsx` | Displays working-tree and index changes in wide and narrow panels, grouped by repository and staged state. Revert is confirmed and scoped to the active repository. A focus request can unfold its repository and reveal a reviewed file. File counts follow the visible filter; the repository's stage-all action uses all unstaged files from that repository. |
```

## Lifted props

- `focusResult` is the native working focus owner's result for the request nonce. It selects a current entry, requests the repository status, or expires only after a settled read. Without a result the view does not act on the request.
- `isReviewed` and `onToggleReviewed` come from the working reviewed-files owner. Absent, rows start unreviewed. The parent receives the exact repository, index section, and path when a row is marked.
- `find` and `entryActions` provide the working diff navigation and runtime reads. Absent, Find stays closed and each file uses the native diff entry's default.
- `linesOwed`, `settledWide`, `rowLimit`, `observeRow`, `attachReadingAnchor` are the line-count, layout, progressive row budget, intersection and reading-anchor owners. Without them, counts are treated as settled, all rows are available, and no reading-anchor hook is attached. Expanded rows can exceed a supplied budget so a reveal can reach them.
- `bindFileStepping` is the shortcut registry's binding of `diff_next_file`, `diff_previous_file` and `diff_review_next_file` (React: `useChangedFileStepping`'s `useKeybinds`); the body hands it its step and review-and-advance handlers and the owner calls them on the user's configured keys. Absent, the body binds the registry's default keys itself (Alt+Down, Alt+Up, Alt+Shift+Down). The production owner, `src/app/git/GitScreen.tsx`, passes it. The keys are bound while the view is visible, wherever the focus is, as React's registry handlers are; a text field with focus or any open dialog (`dialogOpen()` from `src/ui/dialog/open-dialogs.ts`, held by every open `DialogContent`) declines them, as React's `canStep` skips inputs, editable text and anything inside `[role="dialog"]`. A dialog drawn with `nsh/base`'s `Dialog` directly, not through `src/ui/dialog`, is not counted.
- Without `observeRow` the narrow list runs the ported `useIntersectionRows` on its own scroller (400 pt overscan, React's `ROW_OVERSCAN_PX`), re-measured on scroll and content layout; without `attachReadingAnchor` it runs the ported `useReadingAnchor` with an adapter over its section refs (content tops measured against the scroller, the scroll offset from `onScroll`, restore after each content layout). Both are React's own behavior, which runs these hooks inside `UnifiedWorkingChangesBody`; a passed prop replaces them.
- `orderTreeFiles` and `changesTree` come from the changes-tree module. The default preserves group order; the tree disables grouping that depends on the unadmitted module. `runtimeKey` scopes scroll memory.

## Needs from other units

- `working-change-row`, `multi-file-diff-entry`, `changes-panel`, `repository-rows`, `git-sidebar-column`, `git-diff-find-bar`, and `diff-data`. Confirm the narrow row forwards its native local-diff data when it lands; this unit supplies it with `entryActions`.
- Group toggles and repository toggles are named buttons with expanded state; Enter and Space activate them. The stage action does not expand its row. Confirmed Revert calls the scoped action; Escape cancels and a busy Revert is disabled. The shared row owns its internal keyboard focus and tooltip.
- All 5 adjacent React tests map to native assertions on counts, visible rows, the focus request's exact path, current stage callbacks, and group expansion. Configurable stepping bindings and exact reading-anchor behavior still need integration with their owners.
