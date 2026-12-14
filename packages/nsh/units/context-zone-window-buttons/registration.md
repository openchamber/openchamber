# context-zone-window-buttons

## Lifted props

- `onDetach?: () => void` replaces `components/layout/useContextPanelDetach.ts`. Supply it only in a window where the panel can detach. The host opens the window and reports failures. With no callback, the button is hidden.
- `expandShortcut?: string` replaces the expansion binding lookup in `stores/useUIStore.ts` and its formatting in `lib/shortcuts/index.ts`. Supply the formatted binding, or `""` for an unassigned shortcut. Omit it for the platform's default.

## Fixture states

The default fixtures use Arabic and an unassigned binding. Each fixture accepts `detach=unavailable` for a host without detach support, and `shortcut=default` or `shortcut=custom` to show a binding in the expand hint. These are URL query values on the React fixture and host parameters in NSH. Open tooltips are captured by the steps in `interactions.json`.

## packages/nsh/harness/Harness.tsx

```tsx
import { ContextZoneWindowButtonsFixture } from "./fixtures/context-zone-window-buttons";
  ["context-zone-window-buttons", ContextZoneWindowButtonsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ContextZoneWindowButtonsFixture } from "./context-zone-window-buttons";
  ["context-zone-window-buttons", ContextZoneWindowButtonsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ContextZoneWindowButtons.tsx": {
      "module": "src/ui/context-zone-window-buttons.tsx",
      "exports": {
        "ContextZoneWindowButtons": "ContextZoneWindowButtons"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "fullscreen",
  "fullscreen-exit",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_fullscreen from "./fullscreen.svg";
import icon_fullscreen_exit from "./fullscreen-exit.svg";
  "fullscreen": icon_fullscreen,
  "fullscreen-exit": icon_fullscreen_exit,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Context zone window buttons | `layout/ContextZoneWindowButtons.tsx` | `src/ui/context-zone-window-buttons.tsx` | Window detachment and shortcut rebinding belong to the host. The expand control stays hidden where the zone cannot expand. |
```
