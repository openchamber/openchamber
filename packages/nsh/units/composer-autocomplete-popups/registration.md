# composer-autocomplete-popups registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerAutocompletePopupsFixture } from "./fixtures/composer-autocomplete-popups";
```

```tsx
  ["composer-autocomplete-popups", ComposerAutocompletePopupsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerAutocompletePopupsFixture } from "./composer-autocomplete-popups";
```

```ts
  ["composer-autocomplete-popups", ComposerAutocompletePopupsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/ComposerAutocompletePopups.tsx": {
      "module": "src/ui/composer-autocomplete-popups.tsx",
      "exports": {
        "ComposerAutocompletePopups": "ComposerAutocompletePopups"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No icons.

## packages/nsh/DOCUMENTATION.md

```md
| Composer autocomplete popups | `chat/composer/ui/ComposerAutocompletePopups.tsx` | `src/ui/composer-autocomplete-popups.tsx`: the open autocomplete (command, skill, snippet, mention, emoji) inside the brief glass popup motion, at the caret when the composer gives a position (above it by its own height when asked) | The handles are `ref` callbacks (NSH has no ref objects for components); `AnimatePresence` with `key` is the glass motion of the popup that opens; the file mention list's own lifted props come through `mentionProps`; `React.memo` has no counterpart |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `mentionProps?` | the lifted props of `FileMentionAutocomplete` (see `units/file-mention-autocomplete/registration.md`), passed through to it |

## Needs from other units

- `command-autocomplete`, `skill-autocomplete`, `snippet-autocomplete`, `emoji-autocomplete`: each with React's props, `style` as an NSH `ViewStyle`, `ref` as a callback receiving its handle, and the handle types `CommandAutocompleteHandle` (with `CommandInfo`), `SkillAutocompleteHandle`, `SnippetAutocompleteHandle`, `EmojiAutocompleteHandle`.
- `file-mention-autocomplete` (written in this batch): `FileMentionAutocomplete` takes `style` as a `ViewStyle` and its handle through `ref`.
- `glass-popup-motion`: `GlassPopupMotion` with React's `pace`, `class` for `className`, and children; it plays its entrance when mounted.

## Fixture notes

The React fixture renders every kind with the providers its lists need (sync, runtime APIs, tooltips) and no matching data; the lists show what they show for an empty store, on both sides through the other units.
