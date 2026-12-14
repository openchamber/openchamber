## Lifted props

- `timeFormatPreference` supplies `@/stores/useUIStore`'s clock preference. When absent, it uses the React store's `auto` default. Formatting uses the existing NSH port of `@/lib/timeFormat`.

## Needs from other units

- `ScrollableOverlay` has no `preventOverscroll` prop. This panel uses its native vertical scroller.
- `ContextMenu` wraps its trigger in a focusable view. A way to use the row button itself as the focus target would remove the extra tab stop and return focus directly to the row after dismissing its menu.
- `Input` provides the search field's accessible name. Its native field role is implicit and is absent from the headless accessibility dump.

## packages/nsh/harness/Harness.tsx

```tsx
import { CommitActionsDropdownFixture } from "./fixtures/commit-list-panel";
  ["commit-list-panel", CommitActionsDropdownFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { CommitActionsDropdownFixture } from "./commit-list-panel";
  ["commit-list-panel", CommitActionsDropdownFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/CommitListPanel.tsx": {
      "module": "src/ui/commit-list-panel.tsx",
      "exports": {
        "CommitActionsDropdown": "CommitActionsDropdown",
        "CommitListPanel": "CommitListPanel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "more-fill",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_more_fill from "./more-fill.svg";
  "more-fill": icon_more_fill,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Commit list panel | `packages/ui/src/components/views/git/CommitListPanel.tsx` | `src/ui/commit-list-panel.tsx`: commit search and selection, branch divider, pagination, row context menus and the standalone actions menu | `preventOverscroll` has no ported scroller prop. NSH supplies its own scroll physics. The native tooltip presents the subject in place of the browser's `title` bubble, and NSH has no `listitem` role. |
```
