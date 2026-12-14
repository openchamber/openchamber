# emoji-autocomplete registration

Written by hand: the codemod marks `EmojiAutocomplete.tsx` "cannot" (a `forwardRef` component).

### packages/nsh/harness/Harness.tsx

```tsx
import { EmojiAutocompleteFixture } from "./fixtures/emoji-autocomplete";
```

```tsx
  ["emoji-autocomplete", EmojiAutocompleteFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { EmojiAutocompleteFixture } from "./emoji-autocomplete";
```

```ts
  ["emoji-autocomplete", EmojiAutocompleteFixture],
```

### packages/nsh/ui-units.json

```json
    "components/emoji/EmojiAutocomplete.tsx": {
      "module": "src/ui/emoji-autocomplete.tsx",
      "exports": {
        "EmojiAutocomplete": "EmojiAutocomplete"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Emoji autocomplete | `emoji/EmojiAutocomplete.tsx` | `src/ui/emoji-autocomplete.tsx`: the floating list above its anchor (280 points at most, 256 tall or the given max height), `:name:` rows with the emoji, the first selected, hover selects, a press picks; the handle (`ref` callback, React's `InlinePickerHandle`): `hasResults`, ↓/↑ wrap, Enter/Tab pick, Escape or nothing found closes; the selected row is scrolled into view; no results or a failed table closes it | `useHeightMorph` (the box eases to its new height as the query narrows: not animated); the document `pointerdown` outside the list that closes it (NSH has no document; the host field closes the picker on blur); `preventOverscroll`. `style` is `maxHeight` |
```

## Lifted props

- `results?: readonly EmojiEntry[]` ← `lib/emoji/shortcodes.ts` `searchEmoji(table.entries, searchQuery, 40)`; absent, `[]` (nothing drawn, as before the table loads).
- `emojiTable?: { loaded, failed }` ← `shortcodes.useEmojiTable(true)` (`table !== null`, `failed`); absent, not loaded and not failed, so the list does not close itself.
- `mobileMaxHeight?: number` ← `chat/useMobileAutocompleteMaxHeight.ts`; absent, `undefined` (the given `maxHeight` or 256).

## Needs from other units

- use-inline-picker / emoji-inline-picker: hand keys to the handle only while `hasResults()`, as React's hosts do, and close the picker when the field loses focus (the outside press React's list listens for itself).
