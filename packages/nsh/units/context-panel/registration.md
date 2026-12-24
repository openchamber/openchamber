# Context panel

## packages/nsh/harness/Harness.tsx

```tsx
import { ContextPanelFixture } from "./fixtures/context-panel";
  ["context-panel", ContextPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ContextPanelFixture } from "./context-panel";
  ["context-panel", ContextPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ContextPanel.tsx": {
      "module": "src/ui/context-panel.tsx",
      "exports": {
        "ContextPanel": "ContextPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| `components/layout/ContextPanel.tsx` | `src/ui/context-panel.tsx` | Native layout hosts the zone shell, tabs, panel controls and resizing. App wiring supplies retained panes, toolbar, run-time tabs and native move actions. DOM CSS transitions and portal registration are not used. |
```

## Lifted props

- `activeTab`, `tabs`, `open`, and `expanded` come from the scoped tab store, effective directory, guest-surface availability, zone placement and the closing tab. `tabs` carries the computed title, path disambiguation, icon, close shortcut, and unsaved mark from the same sources as the React strip. This covers `contextPanelSessionTitles`, `useGuestSurfaces`, tracked-item and URL lookup, Git and session status, `FileTypeIcon`, `SessionActivityIndicator`, `GuestRailIcon`, and `useContextFileTabDrafts`.
- `closeLabel`, `onClose`, `onCloseTabs`, `onSelectTab`, `onPinTab` and `onReorder` come from scoped tab actions. The host supplies `useContextZoneCloseAction`'s return target and only closes files after its draft confirmation. Global Close Tab registration stays with the native workspace host.
- `effectiveDirectory` and `directoryKey` replace the effective-directory lookup. `modeLabel` and `modeIcon` carry provider-specific naming and the active mode's icon when the registry default is inadequate.
- `size`, `availableSize`, `expandedChatSize`, `workStatus`, `chatCovered`, `leftZoneShown`, `besideSidebar`, and `onResizeEnd` are the resolved layout state from the panel store, other zones, the open sidebar, diagnostics and pending sidebar width. Size commits distinguish a normal zone, the expanded chat gutter, and the tree-only width.
- `headerToolbar` and `retainedContent` carry native content from the workspace host. For the context, notes, workflows, subagents and received pages tabs a given `retainedContent` replaces the unit's bare mount, so the host can feed those bodies their data. The shell leaves exposure and portal ownership for retained editors, browsers, transcripts and plugins there. The file toggle group receives the resolved file state and actions from the same host.
- `exposed` carries `isZoneExposed` and the settled open state. `onHeaderDragOut` and `onTabDragOut` are the workspace's native move handlers. `onCopyPath` reports clipboard success or failure in the host.

## Needs from other units

- All remounted panel contents and tab/window controls keep their React export names. The toolbar host uses the native `context-panel-header-slot` provider contract: a single-surface header owns a slot, every body but the subagents panel gets it, and the mode title gives way while a toolbar fills it, as React's header slot and `ContextSurfacePanes` do.
- Native `ContextMenu` currently opens off a controlled anchor instead of the DOM's context-menu event. It does not inherit tab focus.
- NSH names the resize handle `adjustable` and exposes size increments through accessibility actions.

## Panel tone

React's card has the chat's own background on the window's shell tone, with the raised level's shadow and an inset hairline (lit along the top on dark themes) above its content. NSH paints the card `bg-background` on the workspace's `bg-oc-shell` and draws the hairline with `WorkspacePanelEdge`, the same as the chat's frame (`ChatFrame`).

## Fixture limits

The fixtures exercise closed, file and browser tabs and each zone orientation. They do not mount a live editor, browser, detached window, or host-level drag target. The React fixture seeds the real zone store and renders the original panel.
