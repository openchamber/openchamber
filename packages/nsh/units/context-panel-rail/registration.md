# context-panel-rail registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ContextPanelRailFixture } from "./fixtures/context-panel-rail";
```

```tsx
  ["context-panel-rail", ContextPanelRailFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ContextPanelRailFixture } from "./context-panel-rail";
```

```ts
  ["context-panel-rail", ContextPanelRailFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ContextPanelRail.tsx": {
      "module": "src/ui/context-panel-rail.tsx",
      "exports": {
        "ContextPanelRail": "ContextPanelRail"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "picture-in-picture-2",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs` from `names.json`; the lines it adds:

```ts
import icon_picture_in_picture_2 from "./picture-in-picture-2.svg";
```

```ts
  "picture-in-picture-2": icon_picture_in_picture_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| Context panel rail | `layout/ContextPanelRail.tsx` (the visible surfaces, groups and zones from the shared `lib/surfaces/registry.ts`, `lib/surfaces/modes.ts`, `lib/workspace/zones.ts`, the tracker icon from `providerIconSprite.ts`) | `src/ui/context-panel-rail.tsx`: the rail docked right or bottom, one button per visible surface in groups with a gap between them, the active surfaces pressed, git, plugin and received pages badges, a listening dot, the order number while the prefix is held, tooltips with the shortcut and description, the zone menu on a context press, the detach or return button, the configure button with its dialog | Dragging to reorder or into another zone (`@dnd-kit` and `zoneDrag.ts`); detecting the held prefix from window key events (lifted as `revealNumbers`); closing the pull request zone when no account is connected and fetching git status for the badge (both store effects; the count comes in as `changedFilesCount`); the scroll shadow bands; `oc-selected` is `bg-interactive-selection` and `oc-quiet-icon` the `oc-quiet-icon` token. One fixture state: the rail reads one global UI store in React |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `directoryKey` | `normalizeContextPanelDirectoryKey(useEffectiveDirectory())` |
| `contextSurfaceZones`, `panelState`, `railOrder`, `hiddenSurfaces` | `useUIStore` `contextSurfaceZones`, `contextPanelByDirectory[directoryKey]`, `contextRailOrder`, `contextRailHiddenSurfaces` |
| `isVSCode` | `isVSCodeRuntime()` (`lib/desktop.ts`) |
| `sourceControlConnected` | `hasConnectedSourceControlAccount(useSourceControlAuthStore entries, directoryKey)` |
| `workflowsShown`, `receivedPagesShown`, `subagentsShown` | `useWorkflowsSurfaceShown`, `useSharedPagesSurfaceShown`, `useSubagentsSurfaceShown` |
| `guestSurfaces` | `useGuestSurfaces()` |
| `trackerDescriptor` | `useSourceControlProvider(repositoryProvider ?? providers[0]?.id)`, `null` when the repository host is `none` |
| `changedFilesCount` | `countChangedFiles(useProjectRepositories(gitRoot, …))` while the git badge shows |
| `guestBadges`, `guestListening` | `useGuestBadgeStore` `countByGuest`, `useGuestListeningStore` `captureCountByGuest` |
| `waitingPagesCount` | `useReceivedPagesStore(countWaitingReceivedPages)` |
| `revealNumbers` | the rail's own window key listener for the held switch prefix |
| `surfaceShortcut`, `terminalShortcut` | `formatShortcutForDisplay` of the switch prefix plus the number, and of `toggle_terminal` (`lib/shortcuts`, not admitted) |
| `onOpenSurface`, `onClearGuestBadge` | `useUIStore.openContextSurface`, `useGuestBadgeStore.clearBadge` |
| `detachAvailable`, `onDetach`, `inContextWindow`, `onReturnToOwner` | `useContextPanelDetach()`, `isContextWindow()`, `returnPanelToOwner` |

## Needs from other units

- `guest-rail-icon`: `GuestIcon` with `icon`, `iconSrc`, `class`.
- `context-rail-usage`: `ContextRailTooltipDetails` without props.
- `zone-move-menu-items`: `ZoneMoveMenuItems` with `mode`, and `isContextWindow` from `inContextWindow`.
- `context-rail-surfaces-dialog`: `ContextRailSurfacesDialog` with `open`, `onOpenChange`.
