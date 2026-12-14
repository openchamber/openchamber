# Command palette message results registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MessageHitItemFixture } from "./fixtures/command-palette-messages";
  ["command-palette-messages", MessageHitItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MessageHitItemFixture } from "./command-palette-messages";
  ["command-palette-messages", MessageHitItemFixture],
```

## packages/nsh/ui-units.json

```json
    "components/ui/commandPaletteMessages.tsx": {
      "module": "src/ui/command-palette-messages.tsx",
      "exports": {
        "MessageHitItem": "MessageHitItem"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_user_3 from "./user-3.svg";
  "user-3": icon_user_3,
```

## packages/nsh/DOCUMENTATION.md

```md
| Command palette message results | `ui/commandPaletteMessages.tsx` | `src/ui/command-palette-messages.tsx`: `MessageHitItem` row content and `messageHitCommandItem` for the `Command` item, renderer and selection callback | The landed `Command` owns the option and keyboard focus. Its item API has no composable `CommandItem`, and does not expose cmdk's Ctrl+N/P, Ctrl+J/K, or modified arrow navigation. The search owner passes the snippet's matched segments. |
```

## Lifted props

`snippetSegments` is the optional result of `splitSnippet(hit.snippet)` from `@/lib/messageSearch`. The row uses plain snippet text when the result has no match styling or is absent, without exposing the protocol delimiters. Only the types are imported until the search module is admitted.

## Needs from other units

`src/ui/command.tsx` owns press, option semantics, keyboard focus, and selection. It exposes `items`, `renderItem`, and `onSelect` instead of a `CommandItem` JSX child. Build each result with `messageHitCommandItem(props)`, use its `item` in `items`, then call its `render` and `select` by command ID from `renderItem` and `onSelect`. This preserves the original hit in the selection callback. cmdk's Ctrl+N/P, Ctrl+J/K, and modified arrow navigation need support in `Command`; the row does not take keyboard focus or register its own shortcuts.

## React tests

`commandPaletteMessages.tsx` has no colocated React tests. Both fixtures cover the user and assistant results, search matches, missing snippets, title fallback, project and archived metadata, current and prior year dates, and an invalid date. The interaction steps exercise real options in the host command list.
