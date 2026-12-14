# Context panel reveal menu item

## packages/nsh/harness/Harness.tsx

```tsx
import { ContextPanelRevealMenuItemFixture } from "./fixtures/context-panel-reveal-menu-item";
  ["context-panel-reveal-menu-item", ContextPanelRevealMenuItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ContextPanelRevealMenuItemFixture } from "./context-panel-reveal-menu-item";
  ["context-panel-reveal-menu-item", ContextPanelRevealMenuItemFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ContextPanelRevealMenuItem.tsx": {
      "module": "src/ui/context-panel-reveal-menu-item.tsx",
      "exports": {
        "ContextPanelRevealMenuItem": "ContextPanelRevealMenuItem"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "folder-received",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_folder_received from "./folder-received.svg";
  "folder-received": icon_folder_received,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Context panel reveal menu item | `layout/ContextPanelRevealMenuItem.tsx` | `src/ui/context-panel-reveal-menu-item.tsx` | The host supplies the reveal action and visibility inputs. NSH chooses the platform label without reading a browser user agent. No colocated React test. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `revealPath` | `hooks/useRuntimeAPIs.ts`: `files.revealPath` | Hide the item if the capability is absent. |
| `isBrowserClient` | `hooks/useRuntimeAPIs.ts`: `runtime.platform`, resolved by `lib/desktop.ts`'s `isBrowserClientRuntime` | A native host is not a browser client. |
| `foreignDisk` | `lib/locations/traits.ts`: `traitsOf(directory).foreignDisk` | The caller supplies the trait for the given `directory` when it is on a foreign disk. Omission means a local directory. |
| `revealLabelKey` | `lib/utils.ts`: `getRevealLabelKey()` | Use the Finder, File Explorer or File Manager translation key for the native platform. |

The desktop context panel shows the item for local directories in Electron and VS Code when the runtime supplies the action. Plain web hides the item, and the hosted and Capacitor mobile surfaces do not use this context panel item. NSH uses the host-supplied capability and disk trait; the menu itself calls no platform reveal API.

Both fixtures use German and start with File Manager. The platform controls switch to the real Finder or File Explorer label and reopen the same menu. Foreign machine and isolated space paths remain hidden even when the runtime exposes the local reveal capability.

## Needs from other units

Base UI can highlight a disabled row by keyboard without activating it. The landed NSH menu skips disabled rows. The reveal item inherits the menu's focus behavior. The shared keyboard scenario moves between enabled rows, and a separate test checks that pressing the disabled row does nothing.
