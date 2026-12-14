# SettingsAutosave for NSH

`packages/ui/src/components/sections/shared/SettingsAutosave.tsx` is ported to `src/ported/components/sections/shared/SettingsAutosave.tsx`. Every export keeps its name: `useAutosave`, `AutosaveResult`, `Autosave`, `AUTOSAVE_UNCHANGED`, `AUTOSAVE_SAVED`, `autosaveFailed`. `useAutosave` runs under `useHook` (`src/state/hooks`) with React's state, refs and effects from the hooks layer; the save queue, scope follow-ups and the unmount guard are unchanged.

## What was replaced

| React | NSH |
|---|---|
| `onBlurCapture: React.FocusEventHandler` on a container, filtered to `input`, `textarea` and `[contenteditable]` targets | `onBlurCapture: () => void`, attached to each text entry's `onBlur`. NSH focus events carry no target, so the caller attaches it to the text entries only; a button's blur never reaches it. |
| `toast` from `@/components/ui` | `toast` from `src/ui/toast` |
| `useI18n().t` held in a ref | `t` from `src/lib/i18n`, read when the failure toast is raised |

## Not ported

Nothing else.

## Tests

`packages/ui/src/components/sections/shared/SettingsAutosave.test.tsx` maps to `tests/ported/components/sections/shared/settings-autosave.test.tsx`: no write until asked, silent success and no-change saves, the reason of a refused or thrown save, a text field's blur committing, overlapping saves where the last request decides, requests during a save collapsing into one follow-up, and no follow-up after unmount. The React case "leaving a button does not commit" is the caller's attachment in NSH (the handler goes on text entries only). The page-shaped cases (newer change never overwritten, a queued edit written to its own entity after the page moves) exercise the same queue and scope map, which is unchanged code; they are not repeated.

## Importers

- `behavior-page` (`components/sections/behavior/BehaviorPage.tsx`)
- `plugins-page` (`components/sections/plugins/PluginsPage.tsx`)
- `agent-permissions-editor` (`components/sections/agents/AgentPermissionsEditor.tsx`)
- `agents-page` (`components/sections/agents/AgentsPage.tsx`)
- `mcp-page` (`components/sections/mcp/McpPage.tsx`)
- `commands-page` (`components/sections/commands/CommandsPage.tsx`)
- `skills-page` (`components/sections/skills/SkillsPage.tsx`)
