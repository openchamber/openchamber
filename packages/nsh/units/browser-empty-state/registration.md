## packages/nsh/harness/Harness.tsx

```tsx
import { BrowserEmptyStateFixture, BrowserEmptyStateMobileFixture } from "./fixtures/browser-empty-state";
  ["browser-empty-state", BrowserEmptyStateFixture],
  ["browser-empty-state-mobile", BrowserEmptyStateMobileFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { BrowserEmptyStateFixture, BrowserEmptyStateMobileFixture } from "./browser-empty-state";
  ["browser-empty-state", BrowserEmptyStateFixture],
  ["browser-empty-state-mobile", BrowserEmptyStateMobileFixture],
```

## packages/nsh/ui-units.json

```json
    "components/browser/BrowserEmptyState.tsx": {
      "module": "src/ui/browser-empty-state.tsx",
      "exports": {
        "BrowserEmptyState": "BrowserEmptyState"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "computer",
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_computer from "./computer.svg";
import icon_instance from "./instance.svg";
  "computer": icon_computer,
  "instance": icon_instance,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Browser empty state | `packages/ui/src/components/browser/BrowserEmptyState.tsx` | `src/ui/browser-empty-state.tsx`: dev-server discovery status, grouped rows, and hide and reveal controls | The host supplies discovery, candidate preparation, and store values and actions because those React modules are outside NSH's shared module registry. Browser `title` hints use native tooltips. There is no colocated React test. |
```

## Lifted props

| Prop | Source | Default |
|---|---|---|
| `fetchDevServers` | `lib/browser/devServers.ts` | No request until the host supplies a discovery function. The component owns the 2-second poll, abort, and stopped-space gate. |
| `resolveServers` | `lib/browser/devServers.ts`, `lib/browser/url.ts`, `lib/browser/announcedServers.ts`, `stores/useTerminalStore.ts`, `stores/useProjectsStore.ts`, `sync/session-ui-store.ts` | Empty list. The host resolves announcements, terminal preview substitutions, folders, address labels, and loopback flags. Apply `isVisible` before grouping, and return the filtered-out count and announcement presence. |
| `clearAnnouncedDevServers` | `lib/browser/announcedServers.ts` | No-op without an announcement store. |
| `hiddenPorts`, `hideDevServerPort`, `showHiddenDevServerPorts` | `lib/browser/hiddenDevServers.ts` | The component keeps hidden ports in memory if the host does not supply `hiddenPorts`. A host supplying the list updates it from both actions. |
| `remoteOnly`, `previewUnreachable` | `lib/browser/devTunnel.ts` | `false`, the direct local preview behavior. |
| `insideSpace` | `lib/locations/location.ts` | `false`. |
| `spaceMark` | `lib/spaces/space-mark.ts` | The translated generic space label. |
| `spaceStopped` | `lib/spaces/spaces-store.ts` | `false`. |
| `mobileSurface`, `pointerCoarse` | `lib/runtimeSurface.ts` and React pointer media queries | Native phone layout and CSS pointer capability respectively. The mobile fixture selects the real mobile layout in both clients; pointer sizing follows the test platform. |

## Needs from other units

None.
