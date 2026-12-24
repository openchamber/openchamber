# agent-permissions-editor registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AgentPermissionsEditorFixture } from "./fixtures/agent-permissions-editor";
```

```tsx
  ["agent-permissions-editor", AgentPermissionsEditorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AgentPermissionsEditorFixture } from "./agent-permissions-editor";
```

```ts
  ["agent-permissions-editor", AgentPermissionsEditorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/agents/AgentPermissionsEditor.tsx": {
      "module": "src/ui/agent-permissions-editor.tsx",
      "exports": {
        "AgentPermissionsEditor": "AgentPermissionsEditor"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Agent permissions editor | `sections/agents/AgentPermissionsEditor.tsx` (the rule model is the shared `agentPermissionModel.ts`) | `src/ui/agent-permissions-editor.tsx`: loading, load failure with retry, the agent-wide default, one row per built-in, OpenChamber and stored custom key, MCP rows with their server's state, pattern rules that open per key, custom keys by button or Return, the save handle with `change` | The stores and the settings directory are lifted props (`fetchAgentPermissions`, `updateAgent`, `loadMcpConfigs`, `mcpServers`, `mcpStatus`, `settingsDirectory`); the `@xl:` row layout (container queries are unknown to NSH, and the fixture has no container, so React draws the stacked layout too); `space-y-*` is `gap-*` on a column; the autosave result constants are written out, since `SettingsAutosave.tsx` is a React module |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `settingsDirectory` | `useSettingsDirectory()` (`hooks/useSettingsDirectory.ts`, reads `useUIStore` and `useProjectsStore`) |
| `fetchAgentPermissions` | `useAgentsStore.fetchAgentPermissions` (`stores/useAgentsStore.ts`); absent, the editor loads an empty rule set |
| `updateAgent` | `useAgentsStore.updateAgent` (`stores/useAgentsStore.ts`); absent, a save with changes fails with React's save-failed text |
| `loadMcpConfigs` | `useMcpConfigStore.loadMcpConfigs` (`stores/useMcpConfigStore.ts`); absent, nothing is loaded |
| `mcpServers` | `selectMcpServersForDirectory(useMcpConfigStore state, directory)` (`stores/useMcpConfigStore.ts`); absent, no MCP rows |
| `mcpStatus` | `useMcpStore.getStatusForDirectory(directory)` (`stores/useMcpStore.ts`); absent, no status pills |

## Row text

A browser never shrinks a row's text below its longest word, while NSH would break the word. `RowText` draws a hidden copy with one word a line and uses its width as the text's minimum width. Headless runs use approximate glyph widths, so rows that wrap can take fewer lines there than live.

## Needs from other units

- `settings-section`: `SettingsSection` with `title`, `settingsItem`, `info`, `contentClass` (React's `contentClassName`), `testID` and children; `SettingsChipGroup` with `value`, `options` (`{ value, label }`), `onChange`, `accessibilityLabel` (React's `aria-label`) and `testID`; `SETTINGS_FIELD_LABEL_CLASS` and `SETTINGS_HELPER_CLASS` as NSH classes.
- `settings-info-hint`: `SettingsInfoHint` with string children and `testID`.
- The chips inside `SettingsChipGroup` carry no test id this unit can name, so choosing an effect is not in `interactions.json` or the behavior test; the chip group's own unit proves the press.

## Fix pass

- New states in both fixtures: `agent-permissions-editor-patterns-only` (keys with pattern rules and no tool-wide rule, a non-pattern custom key that opens because it has patterns, a disabled MCP server) and `agent-permissions-editor-kept` (a kept change drawn over the stored rules; both fixtures pass the same `takeKeptChange` per state).
- The NSH fixture's `requestSave` now runs the registered handle's `save`, and `updateAgent` records the written rules, so the behavior test checks what is written: removing a pattern drops only that rule in place, a new custom key is written last as `ask` (the intent of `AgentPermissionsEditor.test.ts`, which tests the shared `agentPermissionModel.ts` the unit imports).
- interactions.json: closing a row again, opening it with Return, typing a pattern, opening the pattern-only custom key, removing a key's last pattern, hover on retry, focus on the custom key field.
- Still open: choosing an effect chip is not in interactions.json or the test, as the chips inside `SettingsChipGroup` (unit `settings-section`, not written yet) carry no test id this unit can name.
