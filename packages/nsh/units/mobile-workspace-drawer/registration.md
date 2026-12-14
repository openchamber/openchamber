# Mobile workspace drawer registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileWorkspaceDrawerFixture } from "./fixtures/mobile-workspace-drawer";
```

```tsx
  ["mobile-workspace-drawer", MobileWorkspaceDrawerFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileWorkspaceDrawerFixture } from "./mobile-workspace-drawer";
```

```tsx
  ["mobile-workspace-drawer", MobileWorkspaceDrawerFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileWorkspaceDrawer.tsx": {
      "module": "src/ui/mobile-workspace-drawer.tsx",
      "exports": {
        "MobileWorkspaceDrawer": "MobileWorkspaceDrawer"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "list-indefinite",
  "pages",
  "terminal",
```

## `packages/nsh/src/ui/icons/index.ts`

```tsx
import icon_list_indefinite from "./list-indefinite.svg";
import icon_pages from "./pages.svg";
import icon_terminal from "./terminal.svg";
```

```tsx
  "list-indefinite": icon_list_indefinite,
  "pages": icon_pages,
  "terminal": icon_terminal,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `MobileWorkspaceDrawer` | `packages/ui/src/apps/MobileWorkspaceDrawer.tsx` | `src/ui/mobile-workspace-drawer.tsx` | Composes mobile workspace tabs in the inline panel or sliding native dialog. The host supplies availability, runtime pane data and docking state. |
```

## Lifted props

- `tabOrder`, `hiddenTabs`, and `setTabOrder` carry workspace tab preferences. `guestTabs`, `guestCatalogUnavailable` and `clearGuestBadge` carry the admitted tab descriptors, resolved asset and docking inputs, catalog state and badge command from the owning guest stores. `receivedPagesShown`, `waitingPagesCount`, `workflowsShown`, and `directory` are the corresponding feed, feature and directory results.
- `reportKnowledgePanelOpen` routes the visibility to the host's project knowledge dictation panel. `onOpenSession` opens the session via the runtime router after the drawer closes. `escapeOwnedByEditor` allows the active Vim editor or input composition to take Escape; the terminal has its original exemption.
- `edgeSwipeOwner` supplies whether a child scroll surface owns the native touch; the web implementation's DOM traversal cannot run in NSH. The drawer applies the same edge, distance, angle and direction thresholds when it owns the gesture.
- Pane host props pass through to every child. Native safe-area and keyboard dimensions replace stylesheet viewport insets.

## Needs from other units

- All workspace surfaces import their real unit. There is no React lazy import or Suspense wrapper in NSH. Error boundaries still isolate panes.
- The native tabs strip uses `animateActivePill={false}` in place of the React-only `nonCompositedIndicator`. Tab drag is delivered by the strip's native responder.
- Native dialog supplies modality and the drawer retains the visited tab IDs. Verify retained child instance state across closing the dialog once the runtime and child modules are present.
- The fixtures cover built-in panes, missing guest catalog, waiting pages, inline and modal states, narrow RTL and the two initial Changes requests. Installed guest surfaces and scroll ownership require host-backed fixture and gesture coverage.
