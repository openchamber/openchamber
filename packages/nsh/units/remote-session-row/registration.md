# remote-session-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RemoteSessionRowFixture } from "./fixtures/remote-session-row";
```

```tsx
  ["remote-session-row", RemoteSessionRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RemoteSessionRowFixture } from "./remote-session-row";
```

```ts
  ["remote-session-row", RemoteSessionRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/RemoteSessionRow.tsx": {
      "module": "src/ui/remote-session-row.tsx",
      "exports": {
        "RemoteSessionRow": "RemoteSessionRow"
      }
    },
```

## packages/nsh/theme/derived.json

After `"oc-title-rest"`, then regenerate `theme/themes/*`:

```json
    "oc-title-rest-selected": "color-mix(in oklab, var(--interactive-selection-foreground) 50%, var(--muted-foreground))",
    "oc-selected": { "over": ["var(--interactive-selection)", "var(--oc-chat-background)"] },
    "oc-selected-hover": { "over": ["var(--interactive-selection)", "color-mix(in oklab, var(--interactive-hover) 60%, transparent)"] },
```

React paints the selection gradient over the chat background. On hover, the background utility replaces the color below the gradient. The derived fills give the layout dump the painted color. React substitutes selection foreground for foreground in the resting title mix.

## packages/nsh/DOCUMENTATION.md

```md
| Remote session row | `session/sidebar/sessions/RemoteSessionRow.tsx` | `src/ui/remote-session-row.tsx`: reported and cached titles, the offline status, selection, the server tooltip, the context menu and conversion to a session row | The host supplies machine, cache, selection and navigation. The row status hint uses an NSH tooltip. The context menu wrapper adds a Tab stop and owns focus restoration. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `machine` (`{ id, name, reach } \| null`) | `useNodesStore` (`@/lib/locations/nodes-store`): the node whose `serverId` equals `row.remote.serverId`. Absent: no machine, so the row is offline and named by `remote.machineName`, as React with no matching node |
| `cached` (`Session \| null`) | `useReportedMachineSession` (`@/hooks/useReportedMachineSession`): the session the global sessions store holds for this id on that machine, including the result of a lookup when `renderRow` is set. Absent: the reported title and ordinary remote row |
| `selected` (`boolean`) | `useSessionUIStore` with `nodeIdOfLocation` (`@/lib/locations/location`): the current session is this id on this machine. Absent: not selected |
| `openSessionOnMachine` (`(sessionId, machineId) => Promise<boolean>`) | `openSessionOnMachine` of `@/lib/router/openSessionFromRoute`. Absent: a press opens nothing |

## Needs from other units

- `context-menu`: the wrapper needs to put its trigger behavior on the supplied view. The extra wrapper is a Tab stop and receives focus back on Escape on NSH. In React, the row itself is the trigger and receives focus back. Shift+F10 works from the row on both sides. React Base UI can also focus disabled items with the arrow keys. NSH skips them.
- `sidebar-row-mark-tooltip`: the installed unit's long press is gated on phone/tablet idiom. React's long press is gated on the actual touch or pen pointer.
- NSH `Text` supports explicit direction and inheritance. React's `dir="auto"` chooses the title paragraph direction from the title while aligning it to the UI start.

## Interaction contract

The row is a button named by its title and machine status. It takes focus even when it reports disabled. Pointer activation, Enter and Space open only reachable sessions. Keyboard focus draws the focus-visible ring and hovering a reachable row draws its hover fill. The server glyph is an image named by the translated machine label. Hovering the glyph shows that label.

Right-click or Shift+F10 opens the context menu on reachable and offline rows. Rename, Pin, Mark as done, Archive and Delete are named, disabled menu items. Navigation and activation leave them disabled, and Escape dismisses the menu. The interaction steps use Shift+F10 for menu comparisons. The behavior test also uses right-click.

`RemoteSessionRow.test.tsx` maps to the native tests for the machine/session arguments and completion timing, cached activation and the disconnect transition. The actual lookup, cached lookup bypass and selected directory writes stay in the React router and stores. The native tests also assert the converted row's directory, ownership and render context.
