# recipient-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RecipientRowFixture } from "./fixtures/recipient-row";
```

```tsx
  ["recipient-row", RecipientRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RecipientRowFixture } from "./recipient-row";
```

```ts
  ["recipient-row", RecipientRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/sharePages/RecipientRow.tsx": {
      "module": "src/ui/recipient-row.tsx",
      "exports": {
        "RecipientRow": "RecipientRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; the SVG files are committed (`node tools/icons.mjs` writes them).

```json
  "edit",
  "key",
  "link",
  "lock",
  "send-plane",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit from "./edit.svg";
import icon_key from "./key.svg";
import icon_link from "./link.svg";
import icon_lock from "./lock.svg";
import icon_send_plane from "./send-plane.svg";
import icon_time from "./time.svg";
```

```ts
  "edit": icon_edit,
  "key": icon_key,
  "link": icon_link,
  "lock": icon_lock,
  "send-plane": icon_send_plane,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| Share page recipient row | `chat/sharePages/RecipientRow.tsx` | `src/ui/recipient-row.tsx`: a recipient's label (email as tooltip), account email and OpenChamber badge, status icon and text in its tone (spinner while preparing or busy), time left, the actions menu (resend with a confirmation for an open or locked page, stop waiting for an expired one, cancel with a confirmation), the answer summary, the send error, Copy link and Copy PIN (check mark for 1.5 s, through NSH's `Clipboard`), the contact choice and the row's children | The minute clock, the moment and time-left formatters of `sharePages/recipientTime.ts` and the share page requests of `lib/share-pages/api` are props (Lifted props in `units/recipient-row/registration.md`). `pointer-coarse:` sizes are not ported |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `now?: number` | `useMinuteClock()` of `sharePages/recipientTime` (a minute timer). Absent: `Date.now()` when the row draws |
| `formatMoment?: (at, now) => { time, sameDay }` | `formatMoment` of `sharePages/recipientTime`. Absent: the raw time, never the same day |
| `formatTimeLeft?: (expiresAt, now) => string \| null` | `formatTimeLeft` of `sharePages/recipientTime`. Absent: no time left shown |
| `cancelSharePageRecipient?`, `dismissSharePageRecipient?`, `resendSharePageRecipient?` | The same functions of `lib/share-pages/api` (they fetch). Absent: the action fails with its toast |
| `isSharingTurnedOff?: (error: Error) => boolean` | `isSharingTurnedOff` of `lib/share-pages/api`. Absent: never, so a failure toasts |

## Needs from other units

- `contact-choice` (`./contact-choice`): `ContactChoice` with `sessionId`, `callId`, `recipient`, `onGroup`, `onTurnedOff`.
