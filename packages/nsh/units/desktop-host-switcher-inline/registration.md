# desktop-host-switcher-inline

## `packages/nsh/harness/Harness.tsx`

```tsx
import { DesktopHostSwitcherInlineFixture } from "./fixtures/desktop-host-switcher-inline";
  ["desktop-host-switcher-inline", DesktopHostSwitcherInlineFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DesktopHostSwitcherInlineFixture } from "./desktop-host-switcher-inline";
  ["desktop-host-switcher-inline", DesktopHostSwitcherInlineFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/desktop/DesktopHostSwitcherInline.tsx": {
      "module": "src/ui/desktop-host-switcher-inline.tsx",
      "exports": {
        "DesktopHostSwitcherInline": "DesktopHostSwitcherInline"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Inline desktop host switcher | `components/desktop/DesktopHostSwitcherInline.tsx` | `src/ui/desktop-host-switcher-inline.tsx` | The desktop-shell check comes in as a prop. The DOM-only `data-oc-host-switcher` is a React fixture selector; native tests use `testID`. The host dialog is owned by `desktop-host-switcher`. |
```

## Lifted props

- `isDesktopShell?: boolean` is the result of `isDesktopShell()` from `@/lib/desktop`. Absent or false renders nothing, as on a browser recovery screen.

## Needs from other units

- `desktop-host-switcher` supplies `DesktopHostSwitcherDialog` with its React `open` and `onOpenChange` contract. It takes the same `isDesktopShell` result so the dialog can render on this surface, and forwards `testID` to the actual dialog popup for the shared opening and dismissal scenarios. The dialog owns its contents, modal focus and Escape handling.

## Interaction and test coverage

- The button's translated text is its accessible name. Click, Enter and Space open the dialog once. Tab gives the button the hover fill; a pointer focus without hover does not. Escape closes the dialog and the next Enter reopens it from the restored focus.
- There is no disabled button, tooltip, selected indicator, loading view or error view in the inline component. The browser branch removes the button. Loading and errors inside the dialog belong to `desktop-host-switcher`.
- The Ukrainian catalog supplies the longer label in every frame, including the narrow and RTL frames. The React fixture mounts the browser frame before enabling the Electron marker and mounting the desktop frames. The open state can be reached through the interaction manifest or by selecting `state=desktop-host-switcher-inline-open` on either fixture. The two recovery assertions in `OpenCodeCompatibilityGate.test.tsx` cover the visible enabled desktop button and its absence in the browser. The parent screen's titlebar drag region and recovery copy are outside this unit.
