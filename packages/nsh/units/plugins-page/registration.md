# Plugins page registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PluginsPageFixture } from "./fixtures/plugins-page";
```

```tsx
  ["plugins-page", PluginsPageFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PluginsPageFixture } from "./plugins-page";
```

```tsx
  ["plugins-page", PluginsPageFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/plugins/PluginsPage.tsx": {
      "module": "src/ui/plugins-page.tsx",
      "exports": {
        "PluginsPage": "PluginsPage"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `PluginsPage` | `packages/ui/src/components/sections/plugins/PluginsPage.tsx` | `src/ui/plugins-page.tsx` | Renders the catalog, entry and file editor, loading or read failure, and add/delete dialogs; the host owns scoped draft hydration and autosave. |
```

## Lifted props

- `editor` is the render result of `usePluginPageStore` and the React editor's scope and hydration checks. It carries the original selected entity and current draft. Callers must resolve pending reads against the selected entity, config directory and runtime, and discard stale results. `blockedByConfig` is the ready policy result, including the plugin switch condition; `registryKey` is the result of `getPluginRegistryKey`.
- `onSelect`, `setDraft`, `deletePlugin` and `notify` delegate to the scoped store and notification host. `subscribeOpenAdd` replaces the React window event while retaining cleanup.
- `requestSave` receives the current typed editor payload and delegates to the host's autosave. The host is responsible for serialization, comparison with the hydrated baseline, input validation and errors, and rejecting writes whose scope changed. The fixture checks exact draft dispatch and stale-state gating; the outstanding host implementation must prove the React test's overlapping writes and refreshed baseline cases.
- `gridProps`, `addProps`, `statusProps` and `registryProps` supply the child units' host data and actions.

## Needs from other units

- Settings page, section, back button, add dialog, grid, registry and plugin-status units are direct imports. Layout and control internals remain owned by those units.
- `data-scope` only marked a React DOM node; the native UI renders the original translated scope.
- The native textarea resizes through its own control. The runtime must verify that it delivers modified Enter and focus changes to the save binding on each surface.
