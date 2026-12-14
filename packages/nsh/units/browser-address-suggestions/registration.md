## `packages/nsh/harness/Harness.tsx`

```tsx
import { BrowserAddressSuggestionsFixture } from "./fixtures/browser-address-suggestions";
  ["browser-address-suggestions", BrowserAddressSuggestionsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { BrowserAddressSuggestionsFixture } from "./browser-address-suggestions";
  ["browser-address-suggestions", BrowserAddressSuggestionsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/browser/BrowserAddressSuggestions.tsx": {
      "module": "src/ui/browser-address-suggestions.tsx",
      "exports": {
        "BrowserAddressSuggestions": "BrowserAddressSuggestions"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Browser address suggestions | `packages/ui/src/components/browser/BrowserAddressSuggestions.tsx` | `src/ui/browser-address-suggestions.tsx`: anchored recent-address list, pointer-down selection and removal, hover highlight, remove tooltip | Escape dismisses the tooltip while its trigger has focus. Native hints follow hover and focus; they do not start a touch tooltip timer after removal. The address field owns suggestion navigation. |
```

## Lifted props

- `browserUrlLabel?: (url: string) => string` supplies the label from `@/lib/browser/url` for an entry without a title. The default uses the native URL host, including the port, or the original value for an unparseable or hostless URL. `about:blank` has an empty label.

## Verification

The React component has no companion behavior tests. Its fixture tags the rendered list, rows, text and buttons, and tags the tooltip when Base UI reports it open. The fixture reserves room below each anchor because the list is absolutely positioned.

Both fixtures cover an untitled host with a port, a hostless file URL and the blank page. Nonempty cases require a reference list and every expected option, so a missing React render cannot pass the layout check. Rows are keyed by URL to keep focus and tooltip state on the same history entry when another entry is removed.

The address input owns arrow navigation. Tab reaches the Remove from history button and reveals its tooltip; Escape dismisses the hint while retaining focus. As in the React component, Enter and Space on that button do not remove the address. The pointer-down action invokes removal once and does not select the row.
