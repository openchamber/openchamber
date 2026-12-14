# WholeFileCommentButton registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { WholeFileCommentButtonFixture } from "./fixtures/whole-file-comment-button";
  ["whole-file-comment-button", WholeFileCommentButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { WholeFileCommentButtonFixture } from "./whole-file-comment-button";
  ["whole-file-comment-button", WholeFileCommentButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/comments/WholeFileCommentButton.tsx": {
      "module": "src/ui/whole-file-comment-button.tsx",
      "exports": {
        "WholeFileCommentButton": "WholeFileCommentButton"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "chat-1",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_chat_1 from "./chat-1.svg";
  "chat-1": icon_chat_1,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| WholeFileCommentButton | `comments/WholeFileCommentButton.tsx` | `src/ui/whole-file-comment-button.tsx` | The native toolbar button does not forward `className` or expose a way to stop keydown propagation. |
```

## Lifted props

None. NSH's `t()` supplies the same catalog key as React's `useI18n()`.

## Needs from other units

- `src/ui/action-toolbar/action-toolbar.tsx`: forward `className` to the actual button and support isolating its keydown from ancestor handlers without preventing native activation. NSH `KeyEvent` does not expose `stopPropagation()`. Current React callers do not pass `className`.
- The same toolbar button owns the tooltip. It needs a way to set the bubble's test ID and open it from the fixture for box comparison. The hover scenario uses the real tooltip, and the headless test waits for its translated text.

The React component has no disabled prop or colocated test. Its only controlled state is `active`. The fixture uses the German catalog to exercise the longer label.

All replays start from the registered fixture, including the press on the already-active button. The tests assert the change to the pressed state, the single invocation, and the absence of a click on the parent.
