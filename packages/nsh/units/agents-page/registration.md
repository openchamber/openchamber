# agents-page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AgentsPageFixture } from "./fixtures/agents-page";
```

```tsx
  ["agents-page", AgentsPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AgentsPageFixture } from "./agents-page";
```

```ts
  ["agents-page", AgentsPageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/agents/AgentsPage.tsx": {
      "module": "src/ui/agents-page.tsx",
      "exports": {
        "AgentsPage": "AgentsPage"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs` from `names.json`; the lines it adds:

```ts
import icon_user_3 from "./user-3.svg";
```

```ts
  "user-3": icon_user_3,
```

## packages/nsh/DOCUMENTATION.md

```md
| Agents page | `sections/agents/AgentsPage.tsx`, `AgentConfigLoadFailed.tsx` (drawn inside the unit; it has no unit of its own), `agentFormBaseline.ts` (shared) | `src/ui/agents-page.tsx`: the empty state, a stored agent's form (identity and role, model and parameters, system prompt) read before it can be edited, the load failure with Retry, the runtime-provided and legacy notes, the permissions editor keyed by selection and revision, a new agent's name, scope, Create and Cancel; autosave runs one save at a time and keeps one follow-up per selection, so an edit made during a save is written to its own agent after another one opens | The stores and hooks are lifted props (see the unit's `registration.md`); `fieldset disabled` is a disabled form view plus `disabled` on each control; `onBlurCapture` is a focus leaving each text field (NSH has no captured blur); `title` tooltips on the clear buttons; `rows` on the text areas (NSH's `Textarea` sizes from `min-h`); `max-h-[60vh]` on the system prompt; the empty state is reached by Cancel on the new agent, which (as in React, where the draft and the selection are one store) empties every frame |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `selectedAgentName` | `useAgentsStore` `selectedAgentName` |
| `selectedAgent` | `useAgentsStore.getAgentByName(selectedAgentName, settingsDirectory)` |
| `agents` | `selectAgentsForDirectory(useAgentsStore state, settingsDirectory)` (the name-taken check on Create) |
| `agentDraft`, `setAgentDraft`, `setSelectedAgent` | `useAgentsStore` `agentDraft`, `setAgentDraft`, `setSelectedAgent`; Create's draft guard compares the `agentDraft` prop with the one Create started from, as `captureDraftGuard` (`lib/settings/draft-guard.ts`) does with the store |
| `fetchAgentEntity`, `createAgent`, `updateAgent` | `useAgentsStore` actions; absent, the read fails and Create and saves report failure |
| `settingsDirectory` | `useSettingsDirectory()` (`hooks/useSettingsDirectory.ts`) |
| `projectScopeAvailable` | `hasSettingsCheckout(settingsDirectory)` (`hooks/useSettingsDirectory.ts`); absent, true when a directory is set |
| `providers` | `selectProvidersForDirectory(useConfigStore state, settingsDirectory)` (`stores/useConfigStore.ts`), for the variant list |
| `configuredAgentColor` | `configuredAgentColor` (`lib/agentColors.ts`, not admitted: its test fails in QuickJS on `structuredClone`); absent, the same check written in the unit (a hex color that is not the migration placeholder) |
| `fetchAgentPermissions`, `loadMcpConfigs`, `mcpServers`, `mcpStatus` | passed to `agent-permissions-editor`, whose lifted props they are |

Autosave is the ported `src/ported/components/sections/shared/SettingsAutosave.tsx`, scoped by selection. The permissions editor is mounted per selection and revision and registers its save under the selection alone, and keeps the agent and directory it was mounted with, so a kept change is saved to its own agent and an agents refetch does not reread its rules.

## Needs from other units

- `settings-page-layout`: `SettingsPageLayout` with `title`, `description`, `testID` and children.
- `settings-section`: `SettingsSection` (`title`, `settingsItem`, `contentClass`, `class`, `testID`), `SettingsFieldRow` (`label`, `info`, `settingsItem`), `SettingsStackedField` (`label`, `info`, `settingsItem`, `controlClass`), `SettingsChipGroup` (`value`, `options` with `disabled`, `onChange`, `accessibilityLabel`, `testID`), `SETTINGS_NUMBER_INPUT_CLASS`, `SETTINGS_ICON_BUTTON_CLASS`, `SETTINGS_HELPER_CLASS`.
- `model-selector`: `ModelSelector` with React's props (`disabled`, `directory`, `providerId`, `modelId`, `variant`, `onVariantChange`, `onChange`) and `testID`.
- `settings-color-field`: `SettingsColorField` with `value`, `labels`, `onChange`, `testID`.
- `agent-permissions-editor`: as committed on `write/agent-permissions-editor`.

## Fixture

The NSH fixture shares the draft and the selected agent across its frames, as React's `useAgentsStore` does, so Cancel and Create change every frame alike on both sides (`interactions.json`). The React tagger names the clear buttons by their labels, the runtime note, the empty state, the new agent's name field and the mode chips. The save probe records the written temperature, Top P, steps and mode, so the behavior test checks the values React's test checks.
