# review-cards registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReviewCardsFixture } from "./fixtures/review-cards";
```

```tsx
  ["review-cards", ReviewCardsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReviewCardsFixture } from "./review-cards";
```

```ts
  ["review-cards", ReviewCardsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/review/ReviewCards.tsx": {
      "module": "src/ui/review-cards.tsx",
      "exports": {
        "ReviewAvatar": "ReviewAvatar",
        "ReviewDraftCard": "ReviewDraftCard",
        "ReviewThreadCard": "ReviewThreadCard"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
  "attachment-2",
  "pencil",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
import icon_attachment_2 from "./attachment-2.svg";
import icon_pencil from "./pencil.svg";
```

```ts
  "arrow-go-back": icon_arrow_go_back,
  "attachment-2": icon_attachment_2,
  "pencil": icon_pencil,
```

## packages/nsh/DOCUMENTATION.md

```md
| ReviewCards (`ReviewAvatar`, `ReviewDraftCard`, `ReviewThreadCard`) | `components/review/ReviewCards.tsx` → `src/ui/review-cards.tsx` | `MarkdownSuggestionContext` is not provided around the comment body: a hooks-layer context reaches only hooks run under `useHook`, not a child NSH unit, so suggestion blocks get no excerpt until `markdown-renderer` takes one. The reply field has no `autoFocus` and no `rows` (NSH `Textarea` takes neither); Cmd/Ctrl+Enter and Escape are `keymap` bindings while the reply form holds the focus, since a focused native input reports no `onKeyDown`, and they do not check an IME composition. `max-w-[min(100%,calc(var(--oc-editor-width)…))]` is `max-w-full` (no CSS variables in NSH); `data-comment-card` has no counterpart. No avatar image state in the fixtures: the reference stand loads no remote image, and the broken image falls back to the initial on `Image`'s `onError` |
```

## Lifted props

None. `useAvatarImage` (`hooks/useAvatarImage.ts`, not shared) is not imported: the avatar keeps the URL whose `Image` reported `onError` in a signal and shows the initial while that URL is current, which is the hook's behavior.

## Needs from other units

- `markdown-renderer`: `SimpleMarkdownRenderer` should accept the review comment's `excerpt` (React passes it through `MarkdownSuggestionContext`), so a ```` ```suggestion ```` block draws its patch against the commented lines. This unit passes `content`, `class`, `enableFileReferences={false}` and `singleTilde` as React does.
- `textarea`: `autoFocus` (React focuses the reply field when it opens) and `rows`.
- `inline-comment-input`: this unit passes `testID` with React's props, so the editor that replaces a draft card keeps the card's test id.
