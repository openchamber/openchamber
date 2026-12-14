# received-pages-tab registration

## packages/nsh/harness/Harness.tsx

```
import { ReceivedPagesTabFixture } from "./fixtures/received-pages-tab";
  ["received-pages-tab", ReceivedPagesTabFixture],
  ["received-pages-tab-empty", ReceivedPagesTabFixture],
  ["received-pages-tab-loading", ReceivedPagesTabFixture],
  ["received-pages-tab-error", ReceivedPagesTabFixture],
  ["received-pages-tab-turned-off", ReceivedPagesTabFixture],
  ["received-pages-tab-waiting", ReceivedPagesTabFixture],
  ["received-pages-tab-waiting-only", ReceivedPagesTabFixture],
  ["received-pages-tab-waiting-loading", ReceivedPagesTabFixture],
  ["received-pages-tab-narrow", ReceivedPagesTabFixture],
  ["received-pages-tab-rtl", ReceivedPagesTabFixture],
  ["received-pages-tab-uk", ReceivedPagesTabFixture],
  ["received-pages-tab-revisit", ReceivedPagesTabFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ReceivedPagesTabFixture } from "./received-pages-tab";
  ["received-pages-tab", ReceivedPagesTabFixture],
  ["received-pages-tab-empty", ReceivedPagesTabFixture],
  ["received-pages-tab-loading", ReceivedPagesTabFixture],
  ["received-pages-tab-error", ReceivedPagesTabFixture],
  ["received-pages-tab-turned-off", ReceivedPagesTabFixture],
  ["received-pages-tab-waiting", ReceivedPagesTabFixture],
  ["received-pages-tab-waiting-only", ReceivedPagesTabFixture],
  ["received-pages-tab-waiting-loading", ReceivedPagesTabFixture],
  ["received-pages-tab-narrow", ReceivedPagesTabFixture],
  ["received-pages-tab-rtl", ReceivedPagesTabFixture],
  ["received-pages-tab-uk", ReceivedPagesTabFixture],
  ["received-pages-tab-revisit", ReceivedPagesTabFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/chat/sharePages/received/ReceivedPagesTab.tsx": {
      "module": "src/ui/received-pages-tab.tsx",
      "exports": {
        "ReceivedPagesTab": "ReceivedPagesTab"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Received Pages tab | `chat/sharePages/received/ReceivedPagesTab.tsx` | `src/ui/received-pages-tab.tsx` uses the native scrollable overlay with a runtime-local remembered position, and routes received-page opens and outgoing-session opens separately | The host supplies feed readiness and list state, and the view/session navigation callbacks. The unadmitted browser scroll hook is replaced by the overlay's native memory. |
```

## Lifted props

- `pages` supplies the received feed's readiness from `useReceivedPagesStore`; null or absent means the feed has not resolved, and an empty array is resolved.
- `openReceivedPage(receivedId, title)` and `openSession(sessionId)` stand for `useOpenReceivedPage` and `openSession`.
- `listProps` forwards the received and outgoing feeds and reload binding to `SharedPagesList`.

## Needs from other units

- `shared-pages-list`: receives `onOpenReceived` and `onOpenSession`. The fixture supplies `pages`, `waitingPages`, `error`, `turnedOff`, `reloadReceivedPages`, and `testID`; establish these bindings when integrating the child port if its names differ.

## React test mapping

No React test targets this wrapper directly. The native tests check forwarded identity/title, outgoing session routing, restoration of the stored scroll position, and retry without treating a failed feed as empty. Feed mutation and received-page content tests stay with their owners.
