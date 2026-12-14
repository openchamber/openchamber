# MCP settings grid

## `packages/nsh/harness/Harness.tsx`

```tsx
import { McpGridFixture } from "./fixtures/mcp-grid";
["mcp-grid", McpGridFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { McpGridFixture } from "./mcp-grid";
["mcp-grid", McpGridFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/sections/mcp/McpGrid.tsx": {
  "module": "src/ui/mcp-grid.tsx",
  "exports": {
    "McpGrid": "McpGrid"
  }
},
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| MCP settings grid | `sections/mcp/McpGrid.tsx` | `src/ui/mcp-grid.tsx` | The settings owner supplies the current directory, catalog, live status, policy lookup and mutation actions. |
```

## Lifted props

- `settingsDirectory` is the result of `useSettingsDirectory`. `projectSelector` supplies the props chosen by the ported `SettingsProjectSelector`.
- `servers` and `configsLoaded` are the current directory's results from `selectMcpServersForDirectory` and `hasLoadedMcpConfigsForDirectory`. `setMcpDraft`, `setSelectedMcp`, `loadMcpConfigs` and `deleteMcp` are the config store actions.
- `mcpStatus`, `refreshStatus`, and `getErrorForDirectory` are the matching values from `useMcpStore`. Runtime-only cards remain read-only and wait for a definitive configuration read.
- `isBlocked` is the result from `useIntegrationPolicyBlock`.

## Needs from other units

- `settings-page-layout`, `settings-project-selector`, and `settings-cards` own the settings page and card controls. The card's native `testID` names its open/read-only surface, and the action's `testID` names the Delete item on both input modes. `SettingsCardToolbar` supplies its search field ID as `${testID}-search`.
- The grid selects one, two or three columns from the measured settings pane width at the React breakpoints. The landed dialog description accepts only text, so it keeps the text and accessible description of `opencode.json` without the inline monospace styling.

The React fixture drives the real stores and seeds integration policy reads per directory. Project-selector cases use a single fixture because the React project selector reads global settings state. A failed catalog read resets on directory change, and a confirmation belongs to the directory in which it was opened.

`McpGrid.test.tsx`'s three tests are covered by the behavior tests for concurrent configured/runtime cards, the runtime card's lack of an editable surface or actions, and the unseen runtime card before the config catalog is loaded. Additional assertions cover the exact draft defaults and scoped refresh/delete arguments.

Web and Electron keep their shared React grid and project selector. VS Code keeps the React grid with the selector hidden. Hosted and Capacitor mobile keep the shared React grid and mobile project selector. The Native Shell port uses the same settings actions injected by its owner.
