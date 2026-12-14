# selection-comment-popup registration

### packages/nsh/harness/Harness.tsx

```ts
import { SelectionCommentPopupFixture } from "./fixtures/selection-comment-popup";
  ["selection-comment-popup", SelectionCommentPopupFixture],
  ["selection-comment-popup-base", SelectionCommentPopupFixture],
  ["selection-comment-popup-highlight", SelectionCommentPopupFixture],
  ["selection-comment-popup-mobile", SelectionCommentPopupFixture],
  ["selection-comment-popup-mobile-comment", SelectionCommentPopupFixture],
  ["selection-comment-popup-narrow", SelectionCommentPopupFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SelectionCommentPopupFixture } from "./selection-comment-popup";
  ["selection-comment-popup", SelectionCommentPopupFixture],
  ["selection-comment-popup-base", SelectionCommentPopupFixture],
  ["selection-comment-popup-highlight", SelectionCommentPopupFixture],
  ["selection-comment-popup-mobile", SelectionCommentPopupFixture],
  ["selection-comment-popup-mobile-comment", SelectionCommentPopupFixture],
  ["selection-comment-popup-narrow", SelectionCommentPopupFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "chat-1",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_1 from "./chat-1.svg";
  "chat-1": icon_chat_1,
```

### packages/nsh/ui-units.json

```json
    "components/comments/SelectionCommentPopup.tsx": {
      "module": "src/ui/selection-comment-popup.tsx",
      "exports": {
        "SelectionCommentPopup": "SelectionCommentPopup"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| selection-comment-popup | `components/comments/SelectionCommentPopup.tsx` | `src/ui/selection-comment-popup.tsx` | Desktop placement measures the native view and clamps the field without flipping. The dock uses native keyboard and safe-area geometry. Browser-specific mouse-down cancellation and Capacitor keyboard rider keyframes have no NSH equivalent. |
```

## Lifted props

- `isMobile`: `useDeviceInfo().isMobile` (`lib/device`); absent means desktop, as React's default device info.

## Fixture captures

- `selection-comment-popup` captures the desktop states at 1280 × 800. The named `base` and `highlight` aliases isolate those states for input replay.
- The `selection-comment-popup-narrow` alias captures the open desktop field at 390 × 600. The `selection-comment-popup-mobile` and `selection-comment-popup-mobile-comment` aliases capture the Arabic RTL mobile dock, closed and open. Use 390 × 600 for the phone frame. The React fixture sets the hosted surface and i18n store before capture; NSH uses the same state's props and locale.
- Both fixtures also accept `state=<state id>` directly. React tags the real menu and its children through `menuRef`, then `PortalsInFixture` includes those portals in the capture tree.

## Interaction contract

The Comment control is an enabled button on both surfaces. Its name is `chat.textSelection.actions.comment`, and its description and tooltip come from `chat.textSelection.title.commentOnSelection`. Tab moves focus to the button and shows the hover tint; click, Enter and Space activate it. Escape is handled by the host, so the popup itself does nothing on Escape. Desktop hover shows the tint; the dock shows it while pressed. Comment mode renders the caller's slot in place of the button, without setting focus itself.

The native pointer press has no DOM mouse-down cancellation hook to preserve the preceding control's focus. Keyboard activation stays available on the dock. The desktop field measures its own native layout, so the caller does not supply DOM measurement or viewport size.

## React tests

There is no direct React test of `SelectionCommentPopup`. In `components/comments/useCodeSelectionComment.test.tsx`, the edge placement and narrowed-window cases map to the native clamp and resize assertions. The offscreen selection test's visible, actionable Comment pill maps to the anchor and activation assertions. The quote, saved drafts, editor positioning, autocomplete, and dismissal tests belong to the editor and comment host. The popup takes their result as `anchor`, `commentMode`, `commentInput`, and `highlightOverlay`.

## Needs from other units

None.
