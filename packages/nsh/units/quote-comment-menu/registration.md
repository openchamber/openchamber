# quote-comment-menu registration

## packages/nsh/harness/Harness.tsx

```tsx
import { QuoteCommentMenuFixture } from "./fixtures/quote-comment-menu";
```

```tsx
  ["quote-comment-menu", QuoteCommentMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { QuoteCommentMenuFixture } from "./quote-comment-menu";
```

```ts
  ["quote-comment-menu", QuoteCommentMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/comments/QuoteCommentMenu.tsx": {
      "module": "src/ui/quote-comment-menu.tsx",
      "exports": {
        "QuoteCommentMenu": "QuoteCommentMenu"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| QuoteCommentMenu | `components/comments/QuoteCommentMenu.tsx` → `src/ui/quote-comment-menu.tsx` | The composer draft target, the inline comment draft store and `focusChatInput` are lifted props (see the unit's `registration.md`); without a target, saving closes the menu and adds nothing, as React does when no composer is open. React closes on a `pointerdown` anywhere in the document outside the menu; NSH has no document, so the unit closes on `SelectionCommentPopup`'s `onPressOutside` (NSH `Overlay`'s), under the same rule: never while the field holds text. The mobile dock is `SelectionCommentPopup`'s branch, not this unit's. The fixture takes `host.params.only` to mount one state for the behavior tests. The React fixture's `added` and `no-room` states draw as React does without a composer target: the target and the store only change what a save does, which the behavior test proves on the NSH side |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `draftTarget?: InlineCommentDraftTarget \| null` | `useComposerDraftTarget(useEffectiveDirectory())` (`hooks/useComposerAddress`, `hooks/useEffectiveDirectory`) | `null`: no composer to receive the comment; save closes the menu, as React with no target |
| `addDraft?: (target, draft) => string \| null` | `useInlineCommentDraftStore`'s `addDraft` (`stores/useInlineCommentDraftStore`) | Treated as no target. With it, a `null` return shows React's `inlineComment.toast.noRoom` error toast and keeps the menu open |
| `focusChatInput?: () => void` | `focusChatInput` (`components/chat/composer/editor/dom`), called in a microtask after a draft is added | Nothing is focused |

## Needs from other units

- `selection-comment-popup`: take `testID` and put `${testID}-comment` on the pill button; take `onPressOutside` and hand it to its `Overlay` (React's `QuoteCommentMenu` closes on a document `pointerdown` outside `menuRef`, which NSH can only hear from the overlay). `menuRef` is not passed: it exists only for that DOM check.
- `inline-comment-input`: take `testID` on its root; its save button's accessibility label is React's `aria-label` (`saveLabel ?? t('review.action.attach')`) and its cancel's `t('inlineComment.actions.cancel')`, which this unit's behavior test presses by label; typing into `id:${testID}` reaches its field.
