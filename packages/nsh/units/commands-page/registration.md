# commands-page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CommandsPageFixture } from "./fixtures/commands-page";
```

```tsx
  ["commands-page", CommandsPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CommandsPageFixture } from "./commands-page";
```

```ts
  ["commands-page", CommandsPageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/commands/CommandsPage.tsx": {
      "module": "src/ui/commands-page.tsx",
      "exports": {
        "CommandsPage": "CommandsPage"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; `user-3.svg` is committed (`node tools/icons.mjs` writes it).

```json
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_user_3 from "./user-3.svg";
```

```ts
  "user-3": icon_user_3,
```

## packages/nsh/DOCUMENTATION.md

```md
| Commands page | `sections/commands/CommandsPage.tsx` | `src/ui/commands-page.tsx`: the empty page, a command's editor (title `/name`, legacy format note, description, agent, model, variant, subagent, template with its hint) with autosave on a text field's blur and on a picker or switch change, the echo guard that keeps a newer draft through a catalog refresh, and the new command form (name, scope, Create and Cancel with the draft and runtime guard) | The commands store and the settings directory are props (Lifted props in `units/commands-page/registration.md`). React's `onBlurCapture` on the page is each text field's own `onBlur`. `useDraftFill` and `captureDraftGuard` are a few lines inline (their modules are not admitted). The template field has no `rows` and `max-h-[60vh]` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `commandsStore?: CommandsStoreView` | `useCommandsStore` (not in shared-modules.json): `selectedCommandName`, `selectCommandsForDirectory(state, settingsDirectory)` as `commands`, `commandDraft`, `getCommandByName`, `createCommand`, `updateCommand`, `setCommandDraft`, `setSelectedCommand`. The changing fields are getters, read in reactive scopes. Absent: nothing selected, the empty page |
| `settingsDirectory?: string \| null` | `useSettingsDirectory()` of `hooks/useSettingsDirectory`. Absent: `null` |
| `hasSettingsCheckout?: boolean` | `hasSettingsCheckout(settingsDirectory)` of `hooks/useSettingsDirectory`; disables the Project scope. Absent: `false` |

Autosave is the ported `src/ported/components/sections/shared/SettingsAutosave.tsx`, scoped by directory and command. React passes no scope, so there an edit of another command replaces the one still waiting behind a running save and the first is lost.

## Needs from other units

- `settings-section` (`./settings-section`): `SettingsSection` with `title`, `contentClassName`, `settingsItem`, children; `SettingsFieldRow` with `settingsItem`, `label`, `info`, children. React's prop names are used.
- `settings-page-layout` (`./settings-page-layout`): `SettingsPageLayout` with `title`, `description`, children. `onBlurCapture` is not passed.
- `commands-agent-selector` (`./commands-agent-selector`): `AgentSelector` with `directory`, `agentName`, `onChange`.
- `model-selector` (`./model-selector`): `ModelSelector` with `directory`, `providerId`, `modelId`, `onChange`.
- `textarea`: `onBlur`. Fields save from their own `onBlur`: `onFocusOut` on a view around a field waits for the next frame, when a fast click has already opened another command.

Both fixtures can publish a delayed save independently of settling its promise (`write=slow`), or acknowledge a creation before its record appears in the catalog (`create=late`). The NSH tests assert sent values and preserve the draft through either kind of catalog refresh.
