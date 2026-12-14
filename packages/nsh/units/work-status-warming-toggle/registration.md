# work-status-warming-toggle registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusWarmingToggleFixture } from "./fixtures/work-status-warming-toggle";
  ["work-status-warming-toggle", WorkStatusWarmingToggleFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusWarmingToggleFixture } from "./work-status-warming-toggle";
  ["work-status-warming-toggle", WorkStatusWarmingToggleFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusWarmingToggle.tsx": {
      "module": "src/ui/work-status-warming-toggle.tsx",
      "exports": {
        "WorkStatusWarmingToggle": "WorkStatusWarmingToggle"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "fire",
  "fire-fill",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_fire from "./fire.svg";
import icon_fire_fill from "./fire-fill.svg";
  "fire": icon_fire,
  "fire-fill": icon_fire_fill,
```

## packages/nsh/DOCUMENTATION.md

```md
| Work status warming toggle | `chat/work-status/WorkStatusWarmingToggle.tsx` | `src/ui/work-status-warming-toggle.tsx`: toggle, translated tooltip, countdown, and request failure toast | The host supplies warming availability and session state and performs the request. The native tooltip wraps normally; CSS `text-balance` and the web tooltip role have no NSH counterpart. The landed native error toast includes a Copy action. No React tests are colocated with this component. |
```

## Lifted props

| Prop | React source | Default in NSH |
|---|---|---|
| `enabled` | `stores/useSessionWarmingStore.ts`, `state.enabled` | Hidden, as in the store's initial state. |
| `warmUntil` | `stores/useSessionWarmingStore.ts`, `useSessionWarmUntil` | `undefined` means off; `null` waits for a reply; a timestamp counts down or has expired. |
| `setSessionWarm` | `stores/useSessionWarmingStore.ts`, `setSessionWarm` | No request without a host action. The host publishes changes through `warmUntil`; a rejected action shows the translated error. |
| `warmingSupported` | `lib/locations/traits.ts`, `traitsOf(directory).warming` | `true` for an ordinary directory. The host passes `false` for isolated spaces. |
| `parentID` | `sync/sync-context.tsx`, `useSession(...).parentID` | A session without a known parent can show the toggle; a child cannot. |

The shared native clock replaces `hooks/useDurationTicker.ts`. The countdown keeps React's ASCII `m:ss` format in every language.

## Needs from other units

The landed tooltip supports regular wrapping. Balanced line breaks and the `tooltip` accessibility role are not available in NSH; the open hint is the button's accessibility description. The landed toast adds its standard Copy action to errors.
