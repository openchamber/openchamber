# shared-page-chip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SharedPageChipFixture } from "./fixtures/shared-page-chip";
```

```tsx
  ["shared-page-chip", SharedPageChipFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SharedPageChipFixture } from "./shared-page-chip";
```

```ts
  ["shared-page-chip", SharedPageChipFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/sharePages/received/SharedPageChip.tsx": {
      "module": "src/ui/shared-page-chip.tsx",
      "exports": {
        "SharedPageChip": "SharedPageChip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

The chip's icon and the status looks' icons (`receivedStatusLook`), each in its sorted place; then `node tools/icons.mjs` (the SVG files are committed):

```json
  "lock",
  "pages",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`:

```ts
import icon_lock from "./lock.svg";
import icon_pages from "./pages.svg";
import icon_time from "./time.svg";
  "lock": icon_lock,
  "pages": icon_pages,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| SharedPageChip | `components/chat/sharePages/received/SharedPageChip.tsx` | `src/ui/shared-page-chip.tsx`: a received shared page in the composer: the page's title once opened (the host's name before), and one detail line: sharing turned off, registration failed (the error in a tooltip), loading with busy dots, the relay error with retry, the PIN prompt for an unopened open page, or the status look (icon, text, color) with up to three outline lines; an opened page's title and agent text are written back to the reference once | Registration of a taken share link, the relay refresh, the received page subscription and the page text are the host's (`lib/received-pages/api`, `lib/share-pages/api`, `takeShareLink`, `useReceivedPage`, `useReceivedPageText` are not in `shared-modules.json`): their results come as `received`, and retry, PIN success and failure call `onRetry`, `onPage`, `onFailure`. The status look's CSS color variable maps to the matching `text-status-*` class. The React fixture can only draw the failed registration (a share key with no pending registration); the other states are NSH-only. No `interactions.json`: the only press (retry) is in an NSH-only state, and the behavior test plays it |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `received?: SharedPageChipReceived` (default loading) | `useReceivedPage(reference.receivedId)` (`page`, `turnedOff`), `useReceivedPageText(page)` (`agentText`, `outline`), and the chip's own effect results React keeps in state: `registerError` (from `readShareLinkRegistration`), `relayError` and `checked` (from `refreshReceivedPage`) |
| `onRetry?: () => Promise<void>` | `retry`: `refreshReceivedPage` then `accept`, clearing the relay error; the unit keeps the busy state while it runs |
| `onPage?`, `onFailure?` | `useReceivedPage`'s `accept` and `fail`, given to `PinPrompt` |

## Needs from other units

- `pin-prompt` (not written yet): `PinPrompt` with `receivedId`, `onPage`, `onFailure`.
