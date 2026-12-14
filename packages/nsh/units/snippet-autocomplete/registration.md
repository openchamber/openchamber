# snippet-autocomplete registration

Written by hand: the codemod marks `SnippetAutocomplete.tsx` "cannot" (a `forwardRef` component).

### packages/nsh/harness/Harness.tsx

```tsx
import { SnippetAutocompleteFixture, SnippetAutocompleteMobileFixture } from "./fixtures/snippet-autocomplete";
```

```tsx
  ["snippet-autocomplete", SnippetAutocompleteFixture],
  ["snippet-autocomplete-mobile", SnippetAutocompleteMobileFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SnippetAutocompleteFixture, SnippetAutocompleteMobileFixture } from "./snippet-autocomplete";
```

```ts
  ["snippet-autocomplete", SnippetAutocompleteFixture],
  ["snippet-autocomplete-mobile", SnippetAutocompleteMobileFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/SnippetAutocomplete.tsx": {
      "module": "src/ui/snippet-autocomplete.tsx",
      "exports": {
        "SnippetAutocomplete": "SnippetAutocomplete"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "save-3",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_save_3 from "./save-3.svg";
```

```ts
  "save-3": icon_save_3,
```

`src/ui/icons/save-3.svg` (written by `node tools/icons.mjs`) is committed.

### packages/nsh/DOCUMENTATION.md

```md
| Snippet autocomplete | `chat/SnippetAutocomplete.tsx` | `src/ui/snippet-autocomplete.tsx`: the floating list above its anchor (420 points at most, 256 tall or the given max height): action rows (add new; for a valid new name, save the draft as it when there is one, then create it) then snippets matched by name or alias (`matchesFuzzyQuery`, admitted), project first then by name, `#name` with scope and preview, an empty row, the key footer on desktop (`useUIStore.isMobile`); the first snippet is selected, hover selects; the handle (`ref` callback): ↓/↑ wrap over actions and snippets, Enter/Tab run the action or pick the snippet (by the alias typed when it is one), Escape closes; the selected row scrolls into view | `useHeightMorph` (no height animation); the document `pointerdown` outside the list (the host closes on blur); `style` is `maxHeight`. `SnippetAutocomplete.test.tsx` is ported |
```

## Lifted props

- `snippets?: readonly Snippet[]` ← `stores/useSnippetsStore.ts` `snippets`; absent, `[]` (the empty row and the add action).
- `loadSnippets?: () => void` ← `useSnippetsStore.loadSnippets`, called once on open; absent, nothing loads.
- `openQuickCreate?: (request) => void` ← `useSnippetsStore.openQuickCreate`; absent, the action only closes the list.
- `mobileMaxHeight?: number` ← `chat/useMobileAutocompleteMaxHeight.ts`; absent, the given `maxHeight` or 256.
