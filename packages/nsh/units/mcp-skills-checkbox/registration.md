## `packages/nsh/harness/Harness.tsx`

```tsx
import { McpSkillsCheckboxFixture } from "./fixtures/mcp-skills-checkbox";
  ["mcp-skills-checkbox", McpSkillsCheckboxFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { McpSkillsCheckboxFixture } from "./mcp-skills-checkbox";
  ["mcp-skills-checkbox", McpSkillsCheckboxFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/skills/McpSkillsCheckbox.tsx": {
      "module": "src/ui/mcp-skills-checkbox.tsx",
      "exports": {
        "McpSkillsCheckbox": "McpSkillsCheckbox"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| MCP Skills checkbox | `sections/skills/McpSkillsCheckbox.tsx` | `src/ui/mcp-skills-checkbox.tsx` on `SettingsCheckboxRow` | The caller supplies the result of `useMcpSkillsSetting`; the hook's directory-scoped config access is outside the unit. |
```

## Lifted props

- `mcpSkillsSetting` supplies `enabled` and `save` from `packages/ui/src/hooks/useMcpSkillsSetting.ts`. Omit it or supply `enabled: null` for the disabled, unchecked view shown while the read is pending or after a failed read. `save(checked, onSaved)` accepts the original `onChanged` callback: the caller's save owns the optimistic change, rolls back a failed write, and calls `onSaved` after a successful write and config cache invalidation. An adapter using the React hook can bind `onChanged` when it calls the hook, then pass the returned `{ enabled, save }` directly.

## Needs from other units

- `settings-section` (W5) supplies `SettingsCheckboxRow`. The row's `testID` identifies the toggle-button row, with `${testID}-checkbox`, `${testID}-checkbox-mark`, `${testID}-info`, and `${testID}-info-tooltip` for its checkbox, checked mark, hint button, and open hint.
- The row's accessible name includes the translated label. Space and Enter toggle the focused row once. The nested checkbox takes Space and ignores Enter; it has no separate label in this call site. The hint is a separately focusable button named by `settings.common.infoAria`; hover or keyboard focus shows it, click or tap toggles it, and Escape or an outside press dismisses it. A disabled setting skips the row and checkbox in the tab order while leaving the hint available.

## Fixture coverage

The base matrix uses the Arabic catalog, with both LTR and RTL row frames. The interaction states open the real hint, including its long translated text in the narrow frame. The React fixture intercepts directory-scoped config reads and writes so the real hook reaches each state, including failure and rollback. There are no colocated React tests for this component.
