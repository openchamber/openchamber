# CommitInput registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CommitInputFixture } from "./fixtures/commit-input";
  ["commit-input", CommitInputFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CommitInputFixture } from "./commit-input";
  ["commit-input", CommitInputFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/CommitInput.tsx": {
      "module": "src/ui/commit-input.tsx",
      "exports": {
        "CommitInput": "CommitInput"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| CommitInput | `packages/ui/src/components/views/git/CommitInput.tsx` | `src/ui/commit-input.tsx`: a controlled multiline input that grows to 200 points and submits on Ctrl+Enter or Command+Enter | The browser emoji picker uses the DOM for caret placement and editing; the native owner can supply `emojiPicker`. NSH does not expose a separate spellcheck setting or a command to scroll an unfocused input to the end. |
```

## Lifted props

- `emojiPicker?: JSX.Element` takes the popup rendered by `components/emoji/useEmojiPicker.tsx`. It defaults to no popup because the React hook needs a DOM textarea.
