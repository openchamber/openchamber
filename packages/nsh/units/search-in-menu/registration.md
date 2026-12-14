# Search in menu

## Lifted props

- `scopes?: readonly SearchScope[]` takes the available choices from `packages/ui/src/components/search/searchScopes.ts`. That hook reads `useUIStore.messageSearchEnabled` and `isVSCodeRuntime()` from `lib/desktop`. An omitted or empty list means message search is unavailable, the React default. The caller supplies the list in display order.

## Needs from other units

- None. The native dropdown's radio group provides selection context; the enclosing native view supplies the translated accessible group name.

## Verification fixtures

Each frame starts closed so input can open and focus the real menu. The availability switch changes the React store for the full matrix and drives the lifted prop in NSH. The language switch loads the Arabic catalog before the RTL interaction. The browser fixture gives Base UI a parent portal in the capture root so it can mount and remove its popups there.

## packages/nsh/harness/Harness.tsx

```tsx
import { SearchInMenuFixture } from "./fixtures/search-in-menu";
  ["search-in-menu", SearchInMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SearchInMenuFixture } from "./search-in-menu";
  ["search-in-menu", SearchInMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/search/SearchInMenu.tsx": {
      "module": "src/ui/search-in-menu.tsx",
      "exports": {
        "SearchInMenu": "SearchInMenu"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Search in menu | `search/SearchInMenu.tsx` | `src/ui/search-in-menu.tsx` | The host supplies `scopes` instead of the React runtime and store hook. Web `data-search-in-*` selectors have native test IDs. |
```
