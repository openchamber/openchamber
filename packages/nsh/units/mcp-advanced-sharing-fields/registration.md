# mcp-advanced-sharing-fields registration

### packages/nsh/harness/Harness.tsx

```tsx
import { McpAdvancedSharingFieldsFixture } from "./fixtures/mcp-advanced-sharing-fields";
  ["mcp-advanced-sharing-fields", McpAdvancedSharingFieldsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { McpAdvancedSharingFieldsFixture } from "./mcp-advanced-sharing-fields";
  ["mcp-advanced-sharing-fields", McpAdvancedSharingFieldsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/mcp/McpAdvancedSharingFields.tsx": {
      "module": "src/ui/mcp-advanced-sharing-fields.tsx",
      "exports": {
        "McpAdvancedSharingFields": "McpAdvancedSharingFields"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| MCP advanced sharing fields | `sections/mcp/McpAdvancedSharingFields.tsx` | `src/ui/mcp-advanced-sharing-fields.tsx`: Code mode and Share across directories selects (Default/On/Off, each choice reported then committed), and for a local server the working directory field (left to right, monospace, committed on blur), each in a `SettingsFieldRow` with its hint | The choices come from the label maps' keys (`'default' \| 'on' \| 'off'`, typed by `useMcpConfigStore`'s `McpCodemodeChoice`/`McpPoolChoice`), as `MCP_CODEMODE_CHOICES`/`MCP_POOL_CHOICES` live in the store module, which is not admitted; the field's `dir="ltr"` is a left-to-right view around the landed `Input`; `data-bwignore`/`data-1p-ignore` have no counterpart (no password managers in a native field) |
```

## Lifted props

None. `useMcpConfigStore.ts` is used for its types only (`import type`).

## Needs from other units

- `settings-section` (W5): `SettingsFieldRow` with React's props (`label`, `info`, `children`), imported from `./settings-section`.
- `input`: a `direction` (or `style`) prop, so `dir="ltr"` lands on the field itself instead of a view around it.

## Fix pass

- interactions.json: Escape closing the list, keyboard open (ArrowDown) and choice (ArrowDown, Enter), Tab order codemode → pool → working directory, typing the directory, the remote state's pool list.
- Behavior test: role/name of each control, trigger labels per value, Escape without commit, keyboard choice, commit only on leaving the directory field; the layout comparison must compare at least one node.
- The directory field takes React's `typography-meta` line height (18px) besides its size.
- No React tests exist for this module (the McpPage tests do not touch these fields).
