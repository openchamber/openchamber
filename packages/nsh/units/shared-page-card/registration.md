# shared-page-card registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SharedPageCardFixture } from "./fixtures/shared-page-card";
```

```tsx
  ["shared-page-card", SharedPageCardFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SharedPageCardFixture } from "./shared-page-card";
```

```ts
  ["shared-page-card", SharedPageCardFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/sharePages/SharedPageCard.tsx": {
      "module": "src/ui/shared-page-card.tsx",
      "exports": {
        "SharedPageCard": "SharedPageCard"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; `send-plane.svg` is committed.

```json
  "send-plane",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_send_plane from "./send-plane.svg";
```

```ts
  "send-plane": icon_send_plane,
```

## packages/nsh/DOCUMENTATION.md

```md
| Shared page card | `chat/sharePages/SharedPageCard.tsx` | `src/ui/shared-page-card.tsx`: the card of a shared page (title, Open with the preview dialog in a `WebView`, the message, plan steps that open their detail, or the page's questions or summary), the message draft (text, Send, note), the document upload with its retry, recipient rows with a retry of a failed send, the loading, failed and missing lines, the turned-off note under the plain page, and the unavailable note | The share page group hook, the page's rendered HTML, the upload and the share page requests are props (Lifted props in `units/shared-page-card/registration.md`). The preview talks to the page through NSH's `WebView` messages (`postMessage` as JSON, `window.nsh.postMessage`), not an iframe's `window.parent`. A plan step's `<details>` is a pressable row. The questions module loads statically |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `sharePageGroup?: SharePageGroupState` | `useSharePageGroup(part.sessionID, part.callID, available)` of `sharePages/useSharePageGroup` (fetches the group and reloads on server events): `group`, `error`, `missing`, `turnedOff`, `sentBeforeTurnedOff`, `reload`, `accept`, `turnOff`. Absent: loading forever |
| `available?: boolean` | `!isVSCodeRuntime()` of `lib/desktop`. Absent: `true` |
| `renderedPageHtml?: string \| null` | `useRenderPageHtml(part, page.html)` of `message/parts/renderPageImages` (`null` while images are inlined). Absent: `page.html` |
| `uploadDocument?: (html: string \| null) => Promise<SharePageGroup>` | The module's `uploadDocument`: `sharePageContent` and `buildSharePageDocument` of `sharePages/shareDocument`, `postSharePageDocument` of `lib/share-pages/api`, the group read again on a 409, one upload per call at a time. Absent: the upload fails and shows its retry |
| `sendSharePageMessage?`, `fetchSharePagePreview?` | The same functions of `lib/share-pages/api` (they fetch). Absent: the action fails with its toast |
| `isSharingTurnedOff?: (error: Error) => boolean` | `isSharingTurnedOff` of `lib/share-pages/api`. Absent: never |

## Needs from other units

- `recipient-row` (`./recipient-row`, written on its own branch): `RecipientRow` with React's props and `children`.
- A bridge in the share viewer document (or an `injectedJavaScriptBeforeContentLoaded` the share document module provides) that sends its `window.parent.postMessage` messages through `window.nsh.postMessage` and listens for the NSH `message` event, so the preview's init and submit refusal work in NSH.
