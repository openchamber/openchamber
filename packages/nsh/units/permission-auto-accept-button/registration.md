## `packages/nsh/harness/Harness.tsx`

```tsx
import { PermissionAutoAcceptButtonFixture } from "./fixtures/permission-auto-accept-button";
  ["permission-auto-accept-button", PermissionAutoAcceptButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { PermissionAutoAcceptButtonFixture } from "./permission-auto-accept-button";
  ["permission-auto-accept-button", PermissionAutoAcceptButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/composer/ui/PermissionAutoAcceptButton.tsx": {
      "module": "src/ui/permission-auto-accept-button.tsx",
      "exports": {
        "PermissionAutoAcceptButton": "PermissionAutoAcceptButton"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "shield-check",
  "shield-star",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_shield_check from "./shield-check.svg";
import icon_shield_star from "./shield-star.svg";
  "shield-check": icon_shield_check,
  "shield-star": icon_shield_star,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Permission auto-accept button | `packages/ui/src/components/chat/composer/ui/PermissionAutoAcceptButton.tsx` | `src/ui/permission-auto-accept-button.tsx` | Native controls use the host's pointer focus and touch dispatch; NSH has no pre-dispatch cancellation for React's `mousedown` and touch `pointerdown` capture handlers. The browser title uses a native hover hint. |
```

## Lifted props

- `shortcut?: string` is the formatted permission shortcut from `@/lib/shortcuts`, including any override from `@/stores/useUIStore`. `undefined` shows the platform's default `mod+k a` binding. `""` suppresses the shortcut, as an unassigned binding does in React.
- The existing `modesLock` prop selects the translation key. The port uses the two existing lock keys directly, so it does not load `@/stores/usePermissionHookStore` to render a label.

## Interaction contract

The button takes Tab focus and activates with Enter, Space, a mouse click or a tap. Keyboard focus opens the custom tooltip without a ring. Hover opens it after 300 ms, and Escape, activation or leaving the trigger closes it. Without a custom tooltip the native hover hint shows only the label. The application shortcut is registered by the composer; this control displays it.

The accessible name is the current mode or the lock reason. Dimmed controls still call `handlePermissionModeCycle` once, as in React. The composer can use a locked press to retry detection or explain the lock, and an inactive press to report that a session must be opened first. A dimmed press in the fixture leaves the mode unchanged.

There are no React test files for this component. The component has no loading or empty render branch; the plugin-missing and remote states cover both lock reasons.
