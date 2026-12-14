# Mobile instances surface

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileInstancesSurfaceFixture } from "./fixtures/mobile-instances-surface";
  ["mobile-instances-surface", MobileInstancesSurfaceFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileInstancesSurfaceFixture } from "./mobile-instances-surface";
  ["mobile-instances-surface", MobileInstancesSurfaceFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileInstancesSurface.tsx": {
      "module": "src/ui/mobile-instances-surface.tsx",
      "exports": {
        "MobileInstancesSurface": "MobileInstancesSurface"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile instances surface | `apps/MobileInstancesSurface.tsx` | `src/ui/mobile-instances-surface.tsx`: mounts the connections view in instances mode and forwards its two callbacks | The connections view owns the controls, persistence, and reconnect form tests. The surface adds no UI of its own. |
```

## Lifted props

None. The surface reads no store, hook or context.

## Needs from other units

`./mobile-connections-view` exports `MobileConnectionsView`. Its `instances` mode accepts `onConnected` and `onActiveConnectionDeleted`. The surface renders that mode without a layout wrapper.

The connections view owns the saved, connecting, password, error and edit states and the controls that open and dismiss them. The surface has no separate interaction IDs. Its integration test opens the real manual form, checks that it offers Save machine, and dismisses it with Escape.

`packages/ui/src/apps/mobileReconnectForm.test.tsx` covers two instances-mode flows in the connections view: an active direct machine shows its connection status without a Connect button and editing it with its last header removed clears the stored headers; a relay-only machine omits the URL and header fields and a blank label preserves its name and relay candidates. The earlier reconnect and password-cancel steps exercise the welcome view. These data and persistence assertions belong to those units and their host seams.
