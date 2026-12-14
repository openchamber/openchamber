# Worktrees view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorktreesViewFixture } from "./fixtures/worktrees-view";
  ["worktrees-view", WorktreesViewFixture],
  ["worktrees-view-base", WorktreesViewFixture],
  ["worktrees-view-narrow", WorktreesViewFixture],
  ["worktrees-view-rtl", WorktreesViewFixture],
  ["worktrees-view-no-selection", WorktreesViewFixture],
  ["worktrees-view-missing-project", WorktreesViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorktreesViewFixture } from "./worktrees-view";
  ["worktrees-view", WorktreesViewFixture],
  ["worktrees-view-base", WorktreesViewFixture],
  ["worktrees-view-narrow", WorktreesViewFixture],
  ["worktrees-view-rtl", WorktreesViewFixture],
  ["worktrees-view-no-selection", WorktreesViewFixture],
  ["worktrees-view-missing-project", WorktreesViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/WorktreesView.tsx": {
      "module": "src/ui/worktrees-view.tsx",
      "exports": {
        "WorktreesView": "WorktreesView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Worktrees view | `packages/ui/src/components/views/WorktreesView.tsx` | `src/ui/worktrees-view.tsx`: project-scoped worktree content and New worktree action | The app owns the New worktree dialog and its focus handoff. The view requests it through the shared UI store, as in React. |
```

## Lifted props

None. `stores/useUIStore.ts` and `stores/useProjectsStore.ts` are already admitted.

## Needs from other units

`src/ui/worktree-section-content.tsx` must export `WorktreeSectionContent` and accept the React `projectRef` prop. The reference fixture settles on the worktree section's empty list. The worktree section owns its own loading, repository, row and archive states.

## New worktree action

Tab focuses the New worktree button. Focus-visible uses the hover overlay; the pointer uses the button's existing hover and pressed fills. The name is the translated button text. Click, Enter and Space select the page's project before requesting the dialog. The view has no disabled button; with an absent or unmatched project it renders no control.

The fixture observes the selected project and dialog request with a marker. The app-level dialog belongs to a separate unit.
