# invite-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { InvitePanelFixture } from "./fixtures/invite-panel";
```

```tsx
  ["invite-panel", InvitePanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { InvitePanelFixture } from "./invite-panel";
```

```ts
  ["invite-panel", InvitePanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/storage/InvitePanel.tsx": {
      "module": "src/ui/invite-panel.tsx",
      "exports": {
        "InvitePanel": "InvitePanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| InvitePanel | `components/sections/account/storage/InvitePanel.tsx` | `src/ui/invite-panel.tsx`: the device invitation: an Invite button while there is none (disabled while busy); with one, a tile with the title, description, QR code, the waiting line with busy dots and the expiry time, and Cancel | The QR image is a lifted prop: `useQrDataUrl` renders it with the `qrcode` package, which NSH does not carry. `.oc-tile-inset` is the `tile-inset` token. The native fixture's bundled PNG encodes the same synthetic invitation link with React's encoder options |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `qrDataUrl?: string \| null` (no image without it) | `useQrDataUrl(invitation?.link ?? null)` (`hooks/useQrDataUrl`, the `qrcode` package) |

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SettingsGroupTitle` with a text child.
