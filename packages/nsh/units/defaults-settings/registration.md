# defaults-settings registration

### packages/nsh/harness/Harness.tsx

```tsx
import { DefaultsSettingsFixture } from "./fixtures/defaults-settings";
  ["defaults-settings", DefaultsSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { DefaultsSettingsFixture } from "./defaults-settings";
  ["defaults-settings", DefaultsSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/DefaultsSettings.tsx": {
      "module": "src/ui/defaults-settings.tsx",
      "exports": {
        "DefaultsSettings": "DefaultsSettings",
        "SessionContextSettings": "SessionContextSettings"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Defaults settings | `sections/openchamber/DefaultsSettings.tsx` | `src/ui/defaults-settings.tsx`: `DefaultsSettings` (hidden until the saved settings load; new sessions: model with variant and Auto, a warning when it left the catalog, the primary agent, the permission mode outside VS Code; chats with their own model, agent and unavailable-model note when a chats root exists outside VS Code; other models: the small model switch and override, the walkthrough model limited to structured-output models; usage limits: the fallback model and the link to Providers outside VS Code; each change saved to the settings and, unless the chat has its own choice or an open chat draft keeps it, applied to the current selection) and `SessionContextSettings` (compaction and the prompt cache: the checkbox in VS Code, the mode field elsewhere) | `isVSCodeRuntime()`, `useChatsRoot()`, `useCallableModelProviders()` and the selection store's per-session model and agent choices are the host's: lifted props |
```

## Lifted props

- `isVSCode` (both components) stands for `isVSCodeRuntime()` (`lib/desktop.ts`). Absent: not VS Code.
- `chatsRoot` stands for `useChatsRoot()` (`hooks/useChatsRoot.ts`). Absent: no chats root, the Chats section is hidden.
- `callableProviderIds` stands for `useCallableModelProviders()`. Absent: an empty list, as React's `?? []`.
- `permissionMode` carries the lifted props of `PermissionDefaultModeField` (see its registration.md); `src/app/settings-pages/openchamber/sessions.tsx` fills it from the routing, enterprise-policy and agents stores. Absent: Safety net stays disabled and the tooltip links do nothing.
- `sessionHasOwnModel` / `sessionHasOwnAgent` stand for `useSelectionStore`'s `getSessionModelSelection(currentSessionId)` / `getSessionAgentSelection(currentSessionId)` (`sync/selection-store.ts`, not admitted). Absent: false.

## Needs from other units

- `model-selector` (`ModelSelector`), `commands-agent-selector` (`AgentSelector`), `settings-section` (`SettingsSection`, `SettingsFieldRow`, `SettingsCheckboxRow`, `SETTINGS_HELPER_CLASS`), `compaction-settings` (`CompactionSettings`), `session-warming-checkbox` (`SessionWarmingCheckbox`), `jev-access-note` (`SettingsInlineLink`), `session-warming-mode-field` (`SessionWarmingModeField`), `permission-default-mode-field` (`PermissionDefaultModeField`) with React's props.
- Shared modules: admit `sync/selection-store.ts` to read the session's own choices instead of the lifted flags.
