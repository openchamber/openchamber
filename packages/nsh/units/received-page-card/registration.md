## `packages/nsh/harness/Harness.tsx`

```tsx
import { ReceivedPageCardFixture } from "./fixtures/received-page-card";
  ["received-page-card", ReceivedPageCardFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ReceivedPageCardFixture } from "./fixtures/received-page-card";
  ["received-page-card", ReceivedPageCardFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/sharePages/received/ReceivedPageCard.tsx": {
      "module": "src/ui/received-page-card.tsx",
      "exports": {
        "RECEIVED_PAGE_CARD_CLASS": "RECEIVED_PAGE_CARD_CLASS",
        "ReceivedPageCard": "ReceivedPageCard"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "lock",
  "pages",
  "time",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_lock from "./lock.svg";
import icon_pages from "./pages.svg";
import icon_time from "./time.svg";
  "lock": icon_lock,
  "pages": icon_pages,
  "time": icon_time,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Received page card | `chat/sharePages/received/ReceivedPageCard.tsx` | `src/ui/received-page-card.tsx`: title, up to four outline rows, status and Open, including the contents-only form | The host supplies live reads, outline extraction and page navigation. The full title uses Native Shell's hover hint; Chromium draws its `title` hint outside the document. The DOM-only `data-component` attribute and the `listitem` role have no NSH equivalents. |
```

## Lifted props

- `receivedPage` carries the state returned by `useReceivedPage.ts`. Omit it for the initial unread state; pass failed reads with their `missing` and `turnedOff` values.
- `receivedPageText` carries the `outline` from `useReceivedPageText.ts` for the current page. Omit it until the hook would have a result.
- `openReceivedPage` is the action returned by `openReceivedPage.ts`. Omit it for the no-destination behavior.
- `isVSCodeRuntime` carries the result of `@/lib/desktop`; it defaults to false.

## Interaction scope

Open is the card's only control. Tab focuses it and uses the hover fill. A pointer press, Enter or Space passes the received ID and displayed title to the host. A missing ID, a missing page, disabled sharing or VS Code removes the control from both pointer and keyboard navigation. The fixture shows the title the host received; the host owns the page view and its focus. Chromium's native title hint is outside the layout tree.
