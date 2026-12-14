# mobile-guest-marks registration

### packages/nsh/harness/Harness.tsx

```tsx
import { MobileGuestMarksFixture } from "./fixtures/mobile-guest-marks";
  ["mobile-guest-marks", MobileGuestMarksFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileGuestMarksFixture } from "./mobile-guest-marks";
  ["mobile-guest-marks", MobileGuestMarksFixture],
```

### packages/nsh/ui-units.json

```json
    "apps/mobileSidebar/MobileGuestMarks.tsx": {
      "module": "src/ui/mobile-guest-marks.tsx",
      "exports": {
        "MobileGuestMarks": "MobileGuestMarks"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Mobile guest marks | `apps/mobileSidebar/MobileGuestMarks.tsx` | `src/ui/mobile-guest-marks.tsx`: the first two marks are named images that respond to touch and pointer presses. A press opens the row before attempting the phone panel, or shows an info toast and opens the mark's link if the panel does not open | React's pseudo-element expands the hit area; NSH uses `hitSlop={8}`. The mark handles the press without activating its parent row. The web-only `data-guest-mark` attribute tags the reference marks. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `phonePanelGuestIds?: ReadonlySet<string>` | Guests from `lib/guests/store.ts` for whom `mayGuestShowOnPhone(guest, 'panel')` (`lib/guests/phone.ts`) is true | Empty catalog. Panel marks show the same info toast as other marks. |
| `openGuestSurface?: (options) => { ok: boolean }` | `openGuestSurface` (`lib/guests/open-surface.ts`), called with the guest's plugin mode, `directory: null` and `supported: true` | An eligible mark opens the row, then falls back to its toast and link as when no mobile workspace opener is mounted. |
| `openExternalUrl?: (url) => void` | `openExternalUrl` (`lib/url.ts`). The host supplies the validated opener. | The info toast still appears. There is no browser fallback in an unconnected host. |

The mark cap is fixed at `ROW_GUEST_MARKS_SHOWN` (2), not a runtime setting.

## Behavior coverage

`MobileGuestMarks` has no direct React test, including suffixed tests. `phone-open.test.ts` exercises the shared phone opener. This unit tests its request for the extension tab without a directory or item, and the fallback when the opener refuses. The `.marks.test.tsx` suites on desktop rows exercise different controls and navigation.

Each mark is an enabled image named by `sessions.sidebar.session.guestMark.label`, checked with a French catalog and with Arabic guest text in the RTL frame. Marks have no tab stop, keyboard activation, focus ring or hover tooltip. The keyboard sequence skips all marks and leaves focus at the sentinel after the group. Press tests check the toast title, exact URL and panel request, call order, and that a mark press neither focuses nor presses its parent row.

The React fixture sets the installed catalog and phone stamp, connects the real workspace opener for the success case, and intercepts browser navigation. Its mobile toaster renders the real toast. The focus, row, workspace and URL markers report those effects to the interaction lanes.

## Needs from other units

- guest-row-marks: `GuestRowMarkIcon({ mark, className })`.
