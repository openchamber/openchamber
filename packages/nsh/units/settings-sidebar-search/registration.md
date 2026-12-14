# settings-sidebar-search

## packages/nsh/harness/Harness.tsx

```tsx
import { SettingsSidebarSearchFixture } from "./fixtures/settings-sidebar-search";
  ["settings-sidebar-search", SettingsSidebarSearchFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsSidebarSearchFixture } from "./settings-sidebar-search";
  ["settings-sidebar-search", SettingsSidebarSearchFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsSidebarSearch.tsx": {
      "module": "src/ui/settings-sidebar-search.tsx",
      "exports": {
        "SettingsSidebarSearch": "SettingsSidebarSearch",
        "SettingsSidebarNoMatches": "SettingsSidebarNoMatches"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Settings sidebar search | `packages/ui/src/components/sections/shared/SettingsSidebarSearch.tsx` | `src/ui/settings-sidebar-search.tsx`: controlled search, Escape clears a nonempty query, and the translated empty-result message trims the query | The shared native Input blurs on Return; React has no submit action and leaves the field focused. |
```

## Lifted props

None.

## Needs from other units

`src/ui/input/input.tsx`: expose `submitBehavior` so the search can leave focus in the field on Return while keeping native composition handling. It currently uses the native single-line default, `blurAndSubmit`.
