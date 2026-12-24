## `packages/nsh/harness/Harness.tsx`

```tsx
import { MessageExtraActionButtonsFixture } from "./fixtures/message-extra-action-buttons";
  ["message-extra-action-buttons", MessageExtraActionButtonsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MessageExtraActionButtonsFixture } from "./message-extra-action-buttons";
  ["message-extra-action-buttons", MessageExtraActionButtonsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/body/MessageExtraActionButtons.tsx": {
      "module": "src/ui/message-extra-action-buttons.tsx",
      "exports": {
        "MessageExtraActionButtons": "MessageExtraActionButtons"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "apps",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_apps from "./apps.svg";
  "apps": icon_apps,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Message extra action buttons | `chat/message/body/MessageExtraActionButtons.tsx` | `src/ui/message-extra-action-buttons.tsx`: the message's extra actions in an end-aligned menu with a translated trigger and tooltip | DOM `onPointerDown`/`onClick` handlers have no direct native menu counterpart. NSH routes menu presses to the trigger and items; the trigger stops raw touch propagation. |
```

## Lifted props

None. The caller already supplies the action ID, label, icon and callback. `MessageExtraAction` uses `JSX.Element` for the native icon slot.

## Needs from other units

- `button` does not accept a tooltip or touch handlers on its host. The menu uses a native view as the shared tooltip and menu anchor, with the same button role and size.
- `dropdown-menu` does not expose a popup pointer-down handler or a popup-specific test ID. The fixture measures the trigger and each item; native menu routing handles presses inside the popup.

## Fixture behavior

There are no React module tests or disabled, loading or error branches. Missing and empty lists both render nothing. The open RTL menu has Arabic action labels supplied by the caller. Pressing the trigger or an enabled action must leave the parent message's press handler untouched.

## Test host

The Escape and Space test holds the clock on the Linux host, so Space arrives while the menu is still closing. With a running clock the test host can reopen the menu without highlighting a row; the live app highlights it.
