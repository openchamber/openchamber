# Track blocked by pin item

## packages/nsh/harness/Harness.tsx

```tsx
import { TrackBlockedByPinItemFixture } from "./fixtures/track-blocked-by-pin-item";
  ["track-blocked-by-pin-item", TrackBlockedByPinItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TrackBlockedByPinItemFixture } from "./track-blocked-by-pin-item";
  ["track-blocked-by-pin-item", TrackBlockedByPinItemFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/TrackBlockedByPinItem.tsx": {
      "module": "src/ui/track-blocked-by-pin-item.tsx",
      "exports": {
        "TrackBlockedByPinItem": "TrackBlockedByPinItem"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Track blocked by pin item | `components/session/sidebar/sessions/TrackBlockedByPinItem.tsx` | `src/ui/track-blocked-by-pin-item.tsx`: disabled menu item, with an inline reason on touch and a delayed hover hint on desktop | The shared native menu skips disabled items during keyboard navigation. The shared hint has no controlled open state, popup test ID, or Escape handler. |
```

## Lifted props

None. `Item` is an existing caller-supplied menu slot. The fixtures supply the dropdown slot.

## Needs from other units

- `session-menu-item-hint`: a controlled open prop and popup test ID would let the fixtures capture the open bubble in a static layout and wait for it in the hover replay. The current replay hovers the real trigger, and the headless test waits for the translated hint text. The shared NSH tooltip also needs Escape dismissal and a way for this hint to opt out of long press.
- `dropdown-menu`: Base UI lets arrow navigation focus disabled items. The NSH item stays disabled and the menu skips it, so the port cannot reproduce the disabled row's keyboard highlight.
