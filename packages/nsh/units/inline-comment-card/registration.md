# Inline comment card registration

## packages/nsh/harness/Harness.tsx

```tsx
import { InlineCommentCardFixture } from "./fixtures/inline-comment-card";
  ["inline-comment-card", InlineCommentCardFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { InlineCommentCardFixture } from "./inline-comment-card";
  ["inline-comment-card", InlineCommentCardFixture],
```

## packages/nsh/ui-units.json

```json
    "components/comments/InlineCommentCard.tsx": {
      "module": "src/ui/inline-comment-card.tsx",
      "exports": {
        "InlineCommentCard": "InlineCommentCard"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
  "pencil",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
import icon_pencil from "./pencil.svg";
  "attachment-2": icon_attachment_2,
  "pencil": icon_pencil,
```

## packages/nsh/DOCUMENTATION.md

```md
| Inline comment card | `packages/ui/src/components/comments/InlineCommentCard.tsx` | `src/ui/inline-comment-card.tsx` | The DOM marker for outside-press detection and the CSS editor variables belong to the browser host. Native editors scope their own outside presses and pass their visible content width to the card. No React card tests exist. |
```

## Lifted props

- `editorContentWidth?: number` replaces `--oc-editor-width` minus `--oc-editor-gutter-width` from `packages/ui/src/components/ui/CodeMirrorEditor.tsx`. Without it the card fills its parent. `maxWidth` still overrides the cap, as it does in React.
- The draft type is a type-only import. The card does not read a store.

## Needs from other units

- `CollapsibleTrigger` has no `asChild` support. The card styles the trigger itself as the ghost disclosure, so it provides one button with the expanded state and one tab stop. No change to the shared unit is needed.

The expanded fixture opens the real React trigger at mount. NSH starts it open with `defaultExpanded`. Both fixtures also open and close the disclosure through `interactions.json`.
