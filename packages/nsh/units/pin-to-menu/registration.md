# PinToMenu registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PinToMenuFixture } from "./fixtures/pin-to-menu";
  ["pin-to-menu", PinToMenuFixture],
  ["pin-to-menu-arabic", PinToMenuFixture],
  ["pin-to-menu-empty", PinToMenuFixture],
  ["pin-to-menu-list-limit", PinToMenuFixture],
  ["pin-to-menu-section-limit", PinToMenuFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PinToMenuFixture } from "./pin-to-menu";
  ["pin-to-menu", PinToMenuFixture],
  ["pin-to-menu-arabic", PinToMenuFixture],
  ["pin-to-menu-empty", PinToMenuFixture],
  ["pin-to-menu-list-limit", PinToMenuFixture],
  ["pin-to-menu-section-limit", PinToMenuFixture],
```

## `packages/nsh/ui-units.json`

```jsonc
    "components/session/sidebar/sections/PinToMenu.tsx": {
      "module": "src/ui/pin-to-menu.tsx",
      "exports": {
        "PinToMenu": "PinToMenu"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```jsonc
  "unpin",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_unpin from "./unpin.svg";
  "unpin": icon_unpin,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| PinToMenu | `components/session/sidebar/sections/PinToMenu.tsx` | `src/ui/pin-to-menu.tsx` | The caller supplies the sidebar state and opens the new-list dialog; the menu does not own either. |
```

## Lifted props

| Prop | Source | Default |
|---|---|---|
| `pinLists` | `@/stores/useSessionDisplayStore`, the `pinLists` selector | No custom lists |
| `canCreateList` | The `useSessionDisplayStore` selector combining the pin-list limit with `canAddSidebarSection` from `sections/sectionActions.ts` | `true`, as with the default empty custom lists and sections |
| `requestNewPinList` | `sections/sectionActions.ts` | The row stays visible when creation is allowed. The host must handle the request to show the dialog and call back with the created ID. |

## Needs from other units

The caller provides the five menu slots, as on the React side. `DropdownMenuSub` takes a string label and has no custom trigger slot, so the native fixture supplies the trigger to `nsh/base`'s `Submenu` and uses the landed dropdown for the parent, items and separator. The native submenu inherits its parent popup's style, so both fixtures give the parent a 180 px minimum width for the capture.

## Fixture variants

The main fixture covers the parent and submenu open states, selection, disabled trigger, narrow frame and right-to-left layout. The empty store, each limit and the Arabic locale have their own fixture URLs because the React component reads these values from page-wide stores. The reference fixture sets the stores and renders the original `PinToMenu` in each variant.

There are no colocated React tests for `PinToMenu`. Keyboard and hover belong to the injected menu slots. On the desktop, Base UI opens its submenu on mouse hover or keyboard entry and ignores a mouse press on the trigger in hover mode. The native `Submenu` can also open on a mouse press. Both take a touch press on the trigger.

## Test host

The interaction tests run on the Linux host with the clock held. Right is pressed while the submenu is still closing, because the test host can lose the highlight when it reopens a menu that is already gone. The live app highlights the row either way.
