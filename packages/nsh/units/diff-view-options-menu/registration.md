# diff-view-options-menu registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DiffViewOptionsMenuFixture } from "./fixtures/diff-view-options-menu";
```

```tsx
  ["diff-view-options-menu", DiffViewOptionsMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DiffViewOptionsMenuFixture } from "./diff-view-options-menu";
```

```ts
  ["diff-view-options-menu", DiffViewOptionsMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/diffView/DiffViewOptionsMenu.tsx": {
      "module": "src/ui/diff-view-options-menu.tsx",
      "exports": {
        "DiffViewOptionsMenu": "DiffViewOptionsMenu"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "equalizer-2",
  "search-eye",
  "space",
  "text-wrap",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_equalizer_2 from "./equalizer-2.svg";
import icon_search_eye from "./search-eye.svg";
import icon_space from "./space.svg";
import icon_text_wrap from "./text-wrap.svg";
```

```ts
  "equalizer-2": icon_equalizer_2,
  "search-eye": icon_search_eye,
  "space": icon_space,
  "text-wrap": icon_text_wrap,
```

## packages/nsh/DOCUMENTATION.md

```md
| Diff view options menu | `views/diffView/DiffViewOptionsMenu.tsx` | `src/ui/diff-view-options-menu.tsx`: the toolbar's View options button with its tooltip, the menu with the folded review and walkthrough items (the review disabled while it runs), the unreviewed-only and all-repositories checks, wrap lines, hide whitespace and side-by-side with their checks, expand or collapse all | `foldedReview.toolbarRef` (a DOM element whose attribute `useToolbarStep` watches): whether the review step is folded is the `reviewFolded` prop; the checkable items' leading icons (`filter-3`, `git-repository`): the ported `DropdownMenuCheckboxItem` takes a label only |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `reviewFolded` (`boolean`) | `useToolbarStep(foldedReview.toolbarRef, foldedReview.step, menuOpen && Boolean(foldedReview))` (`@/hooks/useToolbarStep`): the toolbar has folded the review step into this menu. Absent: false, so the folded items stay out, as in React before the toolbar folds them |

## Needs from other units

- `dropdown-menu`: `DropdownMenuCheckboxItem` with a leading icon (React's checkable items show `filter-3` and `git-repository`).

Both fixtures cover a supplied but unfolded review, a visible expand flag without a callback, and direct walkthrough taking precedence over folded walkthrough. Layout checks require all triggers and frames; interaction assertions cover the resulting menu items, focus return, disabled review, and callback arguments.

React's `DropdownMenuTrigger asChild` puts the toolbar button itself in the trigger, so `ToolbarButton` takes the tooltip on its own view and is the trigger here: the trigger element is the button, which is the one keyboard focus stop (`options-basic-keyboard` tabs to it, Enter opens, Escape returns the focus to it) and paints the shared focus fill. A wrapper view as the trigger would put the focus stop on an unlabelled view, leaving the button without a focus state and adding a second tab stop, as `commit-list-panel` records for `ContextMenu`.
