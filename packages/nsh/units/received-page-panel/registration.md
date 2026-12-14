# received-page-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReceivedPagePanelFixture } from "./fixtures/received-page-panel";
```

```tsx
  ["received-page-panel", ReceivedPagePanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReceivedPagePanelFixture } from "./received-page-panel";
```

```ts
  ["received-page-panel", ReceivedPagePanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/sharePages/received/ReceivedPagePanel.tsx": {
      "module": "src/ui/received-page-panel.tsx",
      "exports": {
        "ReceivedPagePanel": "ReceivedPagePanel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; the SVG files are committed. `receivedStatusLook` (admitted `received/status.ts`) answers React's `IconName`, so its icons (`checkbox-circle`, `lock`, `time`, `close-circle`, `error-warning`, `eye`) must all be registered; writer-check reports the wide React type as allowed.

```json
  "attachment-2",
  "lock",
  "pages",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
import icon_lock from "./lock.svg";
import icon_pages from "./pages.svg";
import icon_time from "./time.svg";
```

```ts
  "attachment-2": icon_attachment_2,
  "lock": icon_lock,
  "pages": icon_pages,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| Received page panel | `chat/sharePages/received/ReceivedPagePanel.tsx` | `src/ui/received-page-panel.tsx`: the panel of a page someone shared (turned off, gone, loading, failed with Try again), the PIN prompt or the locked status before it opens, then the sender line, the status bar (answer summary or status, in the status color), Add to chat as a button from 416 pt wide and in a More actions menu below, and the page document in `ReceivedPageFrame` with its loading and error line | The received page hook, the refresh, the document read, the tab title and adding to chat are props (Lifted props in `units/received-page-panel/registration.md`). React's `@container` breakpoint (`@[26rem]`) is the panel's measured width (`onLayout`). `receivedStatusLook`'s CSS colors map to `text-status-*` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `receivedPage?: ReceivedPageState` | `useReceivedPage(receivedId)` of `received/useReceivedPage` (fetches and follows server events): `page`, `error`, `missing`, `turnedOff`, `reload`, `accept`, `fail`. Absent: loading forever |
| `refreshReceivedPage?: (receivedId) => Promise<ReceivedPage>` | `refreshReceivedPage` of `lib/received-pages/api`, run once per page. Absent: no refresh |
| `fetchReceivedPageDocument?: (receivedId) => Promise<string>` | `fetchReceivedPageDocument` of `lib/received-pages/api`. Absent: the document line says it failed to load |
| `setReceivedPageTabTitle?: (receivedId, title) => void` | `useReceivedPageTabTitle` of `received/openReceivedPage` (renames the context panel tab). Absent: nothing |
| `addReceivedPageToChat?: (page) => void` | `addReceivedPageToChat` of `received/addReceivedPageToChat`. Absent: only `onAddedToChat` runs |
| `frameShell?: (html, answer) => ReceivedPageShell` | `buildReceivedPageShell(colorScheme, sendFailed)`, `lockDownReceivedDocument(html, answer)` and `SHARE_HOST_SOURCE` of `received/receivedPageDocument`, forwarded to `received-page-frame` as `shell`. Absent: no document |
| `answerReceivedPage?` | `answerReceivedPage` of `lib/received-pages/api`, forwarded to the frame |
| `pinPrompt?: { openReceivedPage, isSharingTurnedOff }` | `openReceivedPage` of `lib/received-pages/api` and `isSharingTurnedOff` of `lib/share-pages/api`, forwarded to `pin-prompt` |

## Needs from other units

- `pin-prompt` (`./pin-prompt`): `PinPrompt` with `receivedId`, `onPage`, `onFailure`, `centered`.
- `received-page-frame` (`./received-page-frame`): `ReceivedPageFrame` with React's props.
- `received-page-sender` (`./received-page-sender`): `ReceivedPageSender` with `sender`.
