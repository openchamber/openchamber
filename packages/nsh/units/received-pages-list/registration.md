# Received pages list registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReceivedPagesListFixture } from "./fixtures/received-pages-list";
  ["received-pages-list", ReceivedPagesListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReceivedPagesListFixture } from "./received-pages-list";
  ["received-pages-list", ReceivedPagesListFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/sharePages/received/ReceivedPagesList.tsx": {
      "module": "src/ui/received-pages-list.tsx",
      "exports": {
        "ReceivedPagesList": "ReceivedPagesList",
        "ReceivedPageRow": "ReceivedPageRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "lock",
  "pages",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_lock from "./lock.svg";
import icon_pages from "./pages.svg";
import icon_time from "./time.svg";
  "alert": icon_alert,
  "lock": icon_lock,
  "pages": icon_pages,
  "time": icon_time,
```

## packages/nsh/theme/derived.json

```json
    "oc-group-label": "color-mix(in oklab, var(--foreground) 75%, var(--muted-foreground))",
```

## packages/nsh/theme/themes/openchamber.theme.json

Light then dark. The other themes get this color from the derived token during theme generation.

```json
      "oc-group-label": "#363530ff",
      "oc-group-label": "#d6d2c8ff",
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Received pages list | `chat/sharePages/received/ReceivedPagesList.tsx` | `src/ui/received-pages-list.tsx` | The host owns the feed and retry request. A native list exposes its row buttons directly because NSH has no `listitem` role. The full title uses the host's hover hint; browser chrome tooltips aren't in the reference layout. |
```

## Lifted props

- `pages`, `error`, `turnedOff` come from `components/chat/sharePages/received/receivedPagesStore.ts`. Omitted values represent an unread feed with no error and sharing on.
- `reloadReceivedPages` comes from the same module. It runs only when the visible Retry button is activated.
- The caller starts the feed where React uses `hooks/useSharedPagesFeeds.ts`. The hook returns no value, so there is no corresponding prop.

## Reference fixture

Each feed state has its own browser module instance so the real Zustand store can hold different values in the same capture. React portals render the components into the main fixture document for layout and input. The error feed substitutes the retry response at the fetch boundary.

The loading fixture represents invisible dots with zero opacity so the layout dump counts the width of all 3 dots, as NSH does. The dots still animate and stay hidden from assistive technology.
