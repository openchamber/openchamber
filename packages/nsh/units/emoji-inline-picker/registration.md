# emoji-inline-picker registration

Written by hand: the codemod marks `emojiInlinePicker.tsx` "cannot" (an `InlinePicker` object, no component).

### packages/nsh/harness/Harness.tsx

```tsx
import { EmojiInlinePickerFixture } from "./fixtures/emoji-inline-picker";
```

```tsx
  ["emoji-inline-picker", EmojiInlinePickerFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { EmojiInlinePickerFixture } from "./emoji-inline-picker";
```

```ts
  ["emoji-inline-picker", EmojiInlinePickerFixture],
```

### packages/nsh/ui-units.json

```json
    "components/emoji/emojiInlinePicker.tsx": {
      "module": "src/ui/emoji-inline-picker.tsx",
      "exports": {
        "emojiInlinePicker": "emojiInlinePicker"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Emoji inline picker | `emoji/emojiInlinePicker.tsx` | `src/ui/emoji-inline-picker.tsx`: `emojiInlinePicker` (id `emoji`, typed only, 280 points, the match from the colon before the query, the list is `emoji-autocomplete`, choosing writes the emoji and a space) and `createEmojiInlinePicker(sources)`, which builds the same picker from the shortcode module's trigger rule, search and table | The trigger rule, search and table (`lib/emoji/shortcodes.ts`) are not admitted, so `emojiInlinePicker` matches nothing until a caller builds it with them; the interaction is mostly the host's (`use-inline-picker`) |
```

## Lifted props

The module exports an object, so its values from `lib/emoji/shortcodes.ts` come in through `createEmojiInlinePicker(sources)`:
- `matchEmojiTrigger?: (value, caret) => string | null` ← `shortcodes.matchEmojiTrigger`; absent, `null` (no match: the picker never opens).
- `searchResults?: (query) => EmojiEntry[]` ← `searchEmoji(table.entries, query, 40)`; absent, the list gets no results.
- `emojiTable?: { loaded, failed }` ← `useEmojiTable(true)`; absent, not loaded.

`emojiInlinePicker` is `createEmojiInlinePicker()`.

## Needs from other units

- use-inline-picker: export the `InlinePicker` and `InlinePickerRenderProps` types with React's fields (`ref` as a callback that receives the handle, `style.maxHeight` as a number).
- emoji-autocomplete: `results`, `emojiTable` and `maxHeight` props as written there.

## Fixture note

The React list has no test id hook through `render` (React's `InlinePickerRenderProps` carries none), so the states compare their frames, the match text and the written text; the list itself is compared in `emoji-autocomplete`.
