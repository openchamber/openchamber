# terminal-tabs-bar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TerminalTabsBarFixture } from "./fixtures/terminal-tabs-bar";
import { terminalTabsBarDeviceVariants } from "../src/ui/terminal-tabs-bar.states";
```

```tsx
  ["terminal-tabs-bar", TerminalTabsBarFixture],
  ...terminalTabsBarDeviceVariants.map(({ id }): [string, typeof TerminalTabsBarFixture] => [id, TerminalTabsBarFixture]),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TerminalTabsBarFixture } from "./terminal-tabs-bar";
import { terminalTabsBarDeviceVariants } from "../../../src/ui/terminal-tabs-bar.states";
```

```ts
  ["terminal-tabs-bar", TerminalTabsBarFixture],
  ...terminalTabsBarDeviceVariants.map(({ id }): [string, typeof TerminalTabsBarFixture] => [id, TerminalTabsBarFixture]),
```

## packages/nsh/ui-units.json

```json
    "components/terminal/TerminalTabsBar.tsx": {
      "module": "src/ui/terminal-tabs-bar.tsx",
      "exports": {
        "TerminalTabsBar": "TerminalTabsBar"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| TerminalTabsBar | `components/terminal/TerminalTabsBar.tsx` | `src/ui/terminal-tabs-bar.tsx`: the terminal's tab strip (scrollable, reorderable, closable tabs; 28 pt on a desktop, 32 pt on touch devices, filling a panel header) and the new tab button with its tooltip; on a phone in portrait the tabs sheet instead | `tabContextMenu` (React renders its returned menu items as each tab's context menu) is `onTabContextMenu(tabId, point)`: the landed `SortableTabsStrip` reports the press and the host opens its own context menu (see Needs). The strip's aria label and close labels are React's (`sortableTabsStrip.aria.tabs`, `contextPanel.tab.closeTabAria`), which the NSH strip takes as props. The device facts are a lifted prop. The phone and tablet layouts are the registered aliases `terminal-tabs-bar-phone` (390×844) and `terminal-tabs-bar-tablet` (1000×800): the React fixture makes `useDeviceInfo` see the device itself (the mobile surface for the phone; a desktop surface with five touch points at a tablet width for the tablet), the NSH fixture passes the same facts from `terminal-tabs-bar.states.ts` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `device?: { isMobile, isTablet, screenWidth, tabletLayout }` (default a desktop) | `useDeviceInfo()` and `useTabletLayout().enabled` (`lib/device`) |
| `onTabContextMenu?: (tabId, point) => void` | React's `tabContextMenu` render prop (see the row above) |

## Needs from other units

- `sortable-tabs-strip` (`src/ui/sortable-tabs-strip.tsx`): a `tabContextMenu({ id, index, isActive, allIds, close })` render prop that shows the returned items as the tab's context menu, as React's strip does.
- `terminal-tabs-sheet` (not written yet): `TerminalTabsSheet` with `tabs`, `activeId`, `onSelect`, `onClose`, `onRename`, `onCreate`.

## Device variants

Read each alias at its own viewport (`ref.mjs unit terminal-tabs-bar-phone --width 390 --height 844`, `terminal-tabs-bar-tablet --width 1000 --height 800`); the native fixture takes the same alias as the unit name, or `device=phone|tablet` as a host parameter. On the phone every bar is the tabs sheet's trigger (`<state>-sheet`, its count `<state>-sheet-count`).

## Snapshot

The fixture answers `reportPlatform` with the `platform:<os>` probe the snapshot test waits for.
