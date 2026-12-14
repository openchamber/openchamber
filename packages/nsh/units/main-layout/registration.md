# main-layout registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MainLayoutFixture } from "./fixtures/main-layout";
  ["main-layout", MainLayoutFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MainLayoutFixture } from "./main-layout";
  ["main-layout", MainLayoutFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/MainLayout.tsx": {
      "module": "src/ui/main-layout.tsx",
      "exports": {
        "MainLayout": "MainLayout"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MainLayout | `components/layout/MainLayout.tsx` → `src/ui/main-layout.tsx` | The native host owns session synchronization, window placement, layout measurement, and the props for on-demand pages and dialogs. |
```

## Lifted props

- `isMobile`, `contextPanelDetached`, `contextSurfaceZones`, and `sidebarPeek` carry the device layout, context-window state, stored docking, and current edge-peek state. The host feeds sidebar pointer/focus and animation events into the native peek controller. `onChatFrameRef` supports width pinning during layout animations. `zoneFitArbiter` mounts the native zone fit controller when it is available.
- `isSidebarOpen`, `surfacePages`, `openDialogs`, `isSettingsDialogOpen`, and `isolatedSpacesEnabled` are the corresponding UI and spaces store decisions. `setChatCovered` publishes to the work-status host. `registerCloseTabTarget` attaches the workspace with priority 1 only while a page covers chat. `currentSessionId` and `newSessionDraft` preserve the selection and draft identity used to close pages. `setIsMobile` feeds device state back to the host.
- `openGuestPageId`, `guestPages`, `runtimeKey`, `closeGuestPage`, and `followZonePlacement` come from the guest and window hosts. The view clears a missing guest or one selected on a replaced runtime.
- The host starts session-list synchronization, terminal keepalive, palette shortcuts, update polling, guest update notices, automatic run fusion, and context-window ownership once per main surface. Diff rendering uses the native diff pipeline instead of the React worker context. The diagnostics host makes availability explicit, and `devTools` supplies the optional tuning panel.
- Registered surfaces use native lazy imports. `surfaceLoaders`, `dialogLoaders`, and the palette, help and diagnostics props let the host provide the real page with its scoped stores. A rejected load closes its own dialog or the main surface, and an already unmounted load cannot close a subsequent surface.

## Needs from other units

Sidebar and session sidebar connect the actions slot and peek controller through the native ref contract. Context and guest hosts own their controls, drag targets, resize, focus, and window events. `SpaceActionsSheet` and `SpaceDeleteDialog` mount only when isolated spaces are enabled by the host.

The paired fixtures exercise the main layouts, covering pages, detached rails, and closing pages on selection or draft. A live installed guest, zone drag fitting, and the space and worktree dialogs still need matched host fixtures.
