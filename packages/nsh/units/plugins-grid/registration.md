# plugins-grid registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PluginsGridFixture } from "./fixtures/plugins-grid";
  ["plugins-grid", PluginsGridFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PluginsGridFixture } from "./plugins-grid";
  ["plugins-grid", PluginsGridFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/plugins/PluginsGrid.tsx": {
      "module": "src/ui/plugins-grid.tsx",
      "exports": {
        "PluginsGrid": "PluginsGrid"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "equalizer-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_equalizer_2 from "./equalizer-2.svg";
  "equalizer-2": icon_equalizer_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| PluginsGrid | `components/sections/plugins/PluginsGrid.tsx` → `src/ui/plugins-grid.tsx` | The host supplies the scoped plugin store and policy. Native layout measures the grid to apply the same column breakpoints. |
```

## Lifted props

`data` supplies the entries, files, selection, load and mutation callbacks, registry results, runtime inventory, runtime scope and package update state from `usePluginPageStore`, `usePluginsStore` and `usePluginRuntimeStatus`. `registryFor` uses the resolved path for local declarations so same relative specs in different projects do not share results. `policy` is the actual policy read state and its three decisions from `useIntegrationPolicyState`, including its distinction between an OpenChamber switch layer and a user-authored rule. Without data the grid is empty, and no refresh or toggle can dispatch a runtime mutation.

## Needs from other units

The Settings layout, section descriptions, project selector, card controls and info hint render through the registered Settings units. Card and search IDs need to reach their actual pressables and fields. The project selector owns its focus and keys; the card action menu owns keyboard navigation. Switches have an accessible checked state, a translated action label including the plugin name, and disable independently while saving. The policy hint remains reachable while its switch is disabled.
