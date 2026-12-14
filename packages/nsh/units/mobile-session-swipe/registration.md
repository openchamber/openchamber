## packages/nsh/harness/Harness.tsx

```tsx
import { MobileSwipeActionsRowFixture, mobileSessionSwipeFixtures } from "./fixtures/mobile-session-swipe";
  ["mobile-session-swipe", MobileSwipeActionsRowFixture],
  ...mobileSessionSwipeFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileSwipeActionsRowFixture, mobileSessionSwipeFixtures } from "./mobile-session-swipe";
  ["mobile-session-swipe", MobileSwipeActionsRowFixture],
  ...mobileSessionSwipeFixtures,
```

## packages/nsh/ui-units.json

```json
    "apps/MobileSessionSwipe.tsx": {
      "module": "src/ui/mobile-session-swipe.tsx",
      "exports": {
        "ROW_ACTION_SLOT_WIDTH": "ROW_ACTION_SLOT_WIDTH",
        "ROW_ACTIONS_WIDTH": "ROW_ACTIONS_WIDTH",
        "MobileSwipeActionsRow": "MobileSwipeActionsRow",
        "MobileSessionRowActions": "MobileSessionRowActions"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "edit-2",
  "unpin",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit_2 from "./edit-2.svg";
import icon_unpin from "./unpin.svg";
  "edit-2": icon_edit_2,
  "unpin": icon_unpin,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Mobile session swipe | `apps/MobileSessionSwipe.tsx` | `src/ui/mobile-session-swipe.tsx` | Browser data attributes have no native selectors. The row carries its session ID as `nativeID` and its current-page state through accessibility. Theme-specific session row CSS overrides must come from the caller's `contentClassName`. |
```

## Lifted props

- `MobileSessionRowActions.copyTextToClipboard` replaces `@/lib/clipboard`. It defaults to NSH's clipboard write and reports failure without closing the row.
- `MobileSwipeActionsRow.direction` can override the direction from `@/lib/i18n` for an embedded row. It defaults to NSH's live locale direction.

## Gesture coverage

The headless test sends touch coordinates to exercise the swipe threshold, cancellation, vertical movement, zero action width, and mirrored direction. The interaction JSON exercises the action buttons through presses and keyboard input. Its step format has no touch movement.

Each interaction starts from the registered fixture for its own row, so Tab reaches the same action in both renderers. The separate RTL fixtures use Arabic action labels. The narrow fixture renders the same long title used in the action's accessible name.

## Clipboard

`packages/nsh/nsh.json` enables NSH's clipboard capability for the row's system clipboard write.
The React fixture supplies clipboard success and failure for synthetic session IDs. Both fixtures display the title emitted by their real toast manager so the copy interactions can wait for the outcome.
