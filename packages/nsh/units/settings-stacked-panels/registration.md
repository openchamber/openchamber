### `packages/nsh/harness/Harness.tsx`

```tsx
import { SettingsStackedPanelsFixture } from "./fixtures/settings-stacked-panels";

  ["settings-stacked-panels", SettingsStackedPanelsFixture],
```

### `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SettingsStackedPanelsFixture } from "./settings-stacked-panels";

  ["settings-stacked-panels", SettingsStackedPanelsFixture],
```

### `packages/nsh/ui-units.json`

```json
    "components/sections/shared/SettingsStackedPanels.tsx": {
      "module": "src/ui/settings-stacked-panels.tsx",
      "exports": {
        "SettingsStackedPanels": "SettingsStackedPanels"
      }
    },
```

### `packages/nsh/DOCUMENTATION.md`

```markdown
| SettingsStackedPanels | `sections/shared/SettingsStackedPanels.tsx` | `src/ui/settings-stacked-panels.tsx`: one grid cell reserves space for all mounted panels; only the active one is visible and interactive | NSH has no HTML form or fieldset submission. With `focusOnShow`, the caller provides the first eligible field through `focusTarget`; native refs cannot query descendants. |
```

### Lifted props

`focusTarget(key)` replaces the React module's `focusFirstField` DOM lookup. The caller returns the active panel's first enabled input or textarea in source order, or nothing when none is eligible. The unit uses the ref only when `focusOnShow` is enabled. The `cn` import from `@/lib/utils` has no state to lift; the port uses NSH's `cx` for class composition.
