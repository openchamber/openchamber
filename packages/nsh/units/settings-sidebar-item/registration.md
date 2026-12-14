# Settings sidebar item registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SettingsSidebarItemFixture, SettingsSidebarItemOpenFixture } from "./fixtures/settings-sidebar-item";
  ["settings-sidebar-item", SettingsSidebarItemFixture],
  ["settings-sidebar-item-open", SettingsSidebarItemOpenFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsSidebarItemFixture, SettingsSidebarItemOpenFixture } from "./fixtures/settings-sidebar-item";
  ["settings-sidebar-item", SettingsSidebarItemFixture],
  ["settings-sidebar-item-open", SettingsSidebarItemOpenFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsSidebarItem.tsx": {
      "module": "src/ui/settings-sidebar-item.tsx",
      "exports": {
        "SettingsSidebarItem": "SettingsSidebarItem"
      }
    },
```

## packages/nsh/theme/derived.json

```json
    "settings-sidebar-item-selected": { "over": ["var(--interactive-selection)", "var(--oc-chat-background)"] },
```

## packages/nsh/theme/themes/openchamber.theme.json

Light, then dark. Regenerate all theme families from `derived.json` in the verification batch.

```json
      "settings-sidebar-item-selected": "#e2e1e0ff",
      "settings-sidebar-item-selected": "#312e2dff",
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Settings sidebar item | `packages/ui/src/components/sections/shared/SettingsSidebarItem.tsx` | `src/ui/settings-sidebar-item.tsx`: selection, metadata, and actions through the shared context menu and touch dropdown | The native context menu wrapper takes its own tab stop. Native device idiom supplies the default for CSS `pointer: fine`; callers can override it. The touch action button gets a localized accessible name; React leaves it unnamed. There is no disabled prop or React test for this row. |
```

## Lifted props

- `pointerFine` stands for the browser's `pointer: fine` media query. It defaults to a fine pointer except on phone and tablet idioms.
- No store, context, or hook is lifted. NSH utility classes replace `cn` from `@/lib/utils`.

`defaultActionsOpen` starts the touch dropdown open for previews. The separate `settings-sidebar-item-open` fixture keeps the open menu from blocking interaction runs against the regular fixture. The React fixtures switch the same pointer-dependent display rule within each frame and tag the real row, buttons and mounted menu.

## Needs from other units

`src/ui/context-menu.tsx` wraps the row in a focusable view. A trigger that can use the row's existing selection button as its keyboard target would remove the extra tab stop and restore focus directly to that button.
