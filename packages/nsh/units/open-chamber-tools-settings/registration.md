# open-chamber-tools-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { OpenChamberToolsSettingsFixture } from "./fixtures/open-chamber-tools-settings";
```

```tsx
  ["open-chamber-tools-settings", OpenChamberToolsSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpenChamberToolsSettingsFixture } from "./open-chamber-tools-settings";
```

```ts
  ["open-chamber-tools-settings", OpenChamberToolsSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/OpenChamberToolsSettings.tsx": {
      "module": "src/ui/open-chamber-tools-settings.tsx",
      "exports": {
        "OpenChamberToolsSettings": "OpenChamberToolsSettings"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

None: every icon the unit draws (`node-tree`, `flow-chart`, `lead`, `calendar-schedule`, `global`, `terminal-box`, `play`, `bar-chart-box`, `image`, `shield-keyhole`, `notification-3`, `brain`, `sticky-note`, `bar-chart-2`) is already registered.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| OpenChamberToolsSettings | `packages/ui/src/components/sections/openchamber/OpenChamberToolsSettings.tsx` | `src/ui/open-chamber-tools-settings.tsx` | Not ported: `data-settings-item` search anchors (NSH has no DOM attributes; the anchors live in the settings search index). The image model trigger's muted placeholder color follows NSH `Select`'s rule (no known option chosen), so a stored model shown while the list loads is muted where React's Base UI trigger keeps it foreground. The store, enterprise policy, desktop shell, guest catalog and agent memory refresh are reached as described under Lifted props. The React module has no tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `workflowPolicy` | `useEnterprisePolicyStore((state) => state.workflows)` (`stores/useEnterprisePolicyStore.ts`, not admitted) | `{ enabled: true, autoApprove: null }`, the store's default |
| `managedByText` | `useManagedByText()` (`hooks/useManagedByText.ts`, not admitted) | `t("settings.enterprise.managedByAdministrator")`, its text without an organization |
| `desktopShell` | `isDesktopShell()` (`lib/desktop.ts`, not admitted) | `false`, as in a browser: the browser logins row is not shown |
| `loadGuestCatalog` | `loadGuestCatalog()` called on mount (`lib/guests/load-catalog.ts`, not admitted) | nothing is loaded |
| `refreshAgentMemory` | `useAgentMemoryStore.getState().refresh()` after the memory tool is turned on (`stores/useAgentMemoryStore.ts`, not admitted) | nothing is refreshed |

## Fixture

`useUIStore`, `useEnterprisePolicyStore` and `opencodeClient.listImageModels` are global, so every frame shows one configuration (`TOOLS_SETTINGS_UI_STATE`, `TOOLS_SETTINGS_WORKFLOW_POLICY`, `TOOLS_SETTINGS_IMAGE_MODELS` in the states file): workflow and memory available and on, auto-approve managed by an organization, image model chosen and known, no browser provider guests. The states differ by width and direction; the other branches (tool off, managed switch) are reached through `interactions.json` and the behavior test.

The test host has no fonts and its letters are wider, so a tool summary can take another line there than in React. The test counts each row's summary lines in both apps, requires the rest of the row to add up to whole lines, and compares every height without them. Options are never adjusted. NSH names the info button `-info-trigger`.

`min-w-auto shrink` on the approval options lets them wrap in a tight row but keeps the box as wide as its longest option, as in React. Without the floor "For leads" stuck out of the box on a phone when an organization manages the setting.

## Needs from other units

- `settings-section`: `SettingsSection`, `SettingsControlGroup`, `SettingsChipGroup` and `SettingsNewBadge` with React's props (`title`, `contentClassName`, `value`, `options`, `onChange`, `aria-label`, `items`) and a `testID` on `SettingsSection`, `SettingsControlGroup` and `SettingsChipGroup`.
- `settings-info-hint`: `SettingsInfoHint` taking its text as children and a `testID`.
- `model-selector`: `ModelSelector` with React's props (`class` for `className`).
