# chat-settings registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ChatSettingsFixture } from "./fixtures/chat-settings";
```

```tsx
  ["chat-settings", ChatSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatSettingsFixture } from "./chat-settings";
```

```ts
  ["chat-settings", ChatSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/ChatSettings.tsx": {
      "module": "src/ui/chat-settings.tsx",
      "exports": {
        "ChatSettings": "ChatSettings"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Chat settings | `sections/openchamber/ChatSettings.tsx` | `src/ui/chat-settings.tsx`: the Messages, Composer and Assistance tabs (the active pill strip with each tab's new badge) and every setting of each: activity, reading (chat width, collapsible messages, sticky header, prompt navigator, inline actions, the selection approval text), formatting (user messages, mermaid, diff layout, code and table wrap, plain copy), message search, sending (Enter or a modifier, Return on phones, follow-ups, questions), large pastes and documents, subagent prompting, pasted images, agent switching, spellcheck, input history scope and limit, session assistance (draft starters, recap, suggestion, review offer with the Jev note) and the session goal (checker, turns, budget); UI settings write `useUIStore` and the desktop settings as React does | VS Code (`isVSCodeRuntime`) is never true in NSH, so the diff layout, message search and goal sections always show. The selection approval text's 1000-character limit is applied to the value, since NSH's `Input` has no `maxLength`. A tab is a prop because the tab store module is not shared; the fixture draws one tab per read (`host.params.state`, `?state=` on the React page) |
```

## Lifted props

- `tab?` and `onTabChange?`: `useChatSettingsTabStore` (`components/sections/openchamber/chatSettingsTabs.ts`). Absent, the page keeps its own tab, starting on Messages.
- `chatSettingsTabAnchors?: (tab) => string[]`: the same module's `chatSettingsTabAnchors`, for each tab's new badge.
- `isMobile?: boolean`: `useDeviceInfo().isMobile` (`lib/device`).
- `followUpBehavior?` and `setFollowUpBehavior?`: `useMessageQueueStore` (`stores/messageQueueStore.ts`). Absent, the page keeps its own, starting on `queue`.
- `inputHistory?: { scope, entryLimit, applyScope, applyEntryLimit }`: `useInputHistoryStore` (`stores/useInputHistoryStore.ts`).
- `jevAvailable?: boolean`: `useRoutingStore(selectSafetyNetAvailable)` (`stores/useRoutingStore.ts`). Absent, false: the review offer is disabled.

## Needs from other units

- `settings-section` (`./settings-section`): `SettingsSection` (`title`, `info`, `settingsItem`, `contentClassName`), `SettingsFieldRow` (`label` as a string or element, `info`, `description`, `settingsItem`), `SettingsCheckboxRow` (`checked`, `onChange`, `label`, `ariaLabel`, `info`, `disabled`, `footer`, `className`, `settingsItem`), `SettingsChipGroup` (`value`, `options`, `onChange`, `aria-label`), `SettingsControlGroup`, `SettingsRadioGroup`, `SettingsRadioOption` (`selected`, `onSelect`, `label`, `ariaLabel`), `SettingsStackedField` (`className`, `label`, `info`, `settingsItem`), `SettingsNewBadge` (`items`), and the `SETTINGS_*_CLASS` constants as NSH classes. The class props here are React's names (`className`, `contentClassName`) with NSH classes as values.
- `jev-access-note`, `message-search-settings`, `session-goal-checker-field` (`SessionGoalCheckerField`, `SessionGoalMaxTurnsField` with `disabled`): React's props.
