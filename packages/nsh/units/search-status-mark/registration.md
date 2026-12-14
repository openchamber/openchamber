# Search status mark

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SearchStatusMarkFixture } from "./fixtures/search-status-mark";
  ["search-status-mark", SearchStatusMarkFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SearchStatusMarkFixture } from "./search-status-mark";
  ["search-status-mark", SearchStatusMarkFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/search/SearchStatusMark.tsx": {
      "module": "src/ui/search-status-mark.tsx",
      "exports": {
        "SearchStatusMark": "SearchStatusMark"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Search status mark | `packages/ui/src/components/search/SearchStatusMark.tsx` | `src/ui/search-status-mark.tsx`: a named error mark with a tooltip for search and page failures | NSH has no `status` role or DOM `data-search-status` attribute. The mark is static text in a polite live region. The native tooltip does not stay open when the pointer moves into it. |
```

## Lifted props

`failureText?: string | null` supplies the localized text from `components/search/searchStatusText.ts`. Without it, the mark selects React's translation key from the search status and scope. Successful and pending states still render nothing.

## Needs from other units

`src/ui/tooltip.tsx` uses the native tooltip, which does not take pointer input. Keeping the hint open while the pointer crosses into it needs native support for hoverable tooltip content.
