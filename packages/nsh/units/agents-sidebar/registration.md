# Agents sidebar registration

### packages/nsh/harness/Harness.tsx

```tsx
import { AgentsSidebarFixture } from "./fixtures/agents-sidebar";
  ["agents-sidebar", AgentsSidebarFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```tsx
import { AgentsSidebarFixture } from "./agents-sidebar";
  ["agents-sidebar", AgentsSidebarFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/agents/AgentsSidebar.tsx": {
      "module": "src/ui/agents-sidebar.tsx",
      "exports": { "AgentsSidebar": "AgentsSidebar" }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "ai-agent-fill",
  "edit",
  "robot",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_ai_agent_fill from "./ai-agent-fill.svg";
import icon_edit from "./edit.svg";
import icon_robot from "./robot.svg";
  "ai-agent-fill": icon_ai_agent_fill,
  "edit": icon_edit,
  "robot": icon_robot,
```

### packages/nsh/DOCUMENTATION.md

```md
| agents-sidebar | `components/sections/agents/AgentsSidebar.tsx` | `src/ui/agents-sidebar.tsx` | Draws project-scoped built-in, grouped and ungrouped custom, and disabled agents. Hidden custom agents remain manageable; hidden built-in or unclassified agents stay out. The last available primary agent cannot be disabled. Selection, drafts and mutations use the lifted agent store actions. |
```

## Lifted props

- `directory`, `selectedAgentName`, `agents`, and `disabledAgents` take `useSettingsDirectory`, `useAgentsStore`, and its directory selectors. Agent descriptors carry the store's built-in, manageable and hidden decisions. Empty inputs draw the empty sidebar; the search only appears with eligible agents.
- `actions` carries the existing store's directory loads, selection, draft, configuration and mutations. Duplicate and rename preserve scope and the loaded definition; delete and disable do not fall through to another directory.
- `projectSelector` supplies the settings target data to the project-selector unit. `hasFinePointer` supplies the input capability for context-menu versus touch-menu controls. `query` and `onQueryChange` allow a controlled starting query; otherwise the sidebar owns it.

## Controls and outstanding coverage

- Row selection uses Tab and Enter/Space with a name from the text and the badge. A fine pointer uses the row context menu; a coarse pointer uses the row's More button. The menus provide rename, duplicate, disable and delete subject to each agent's availability. Search clears on Escape through `settings-sidebar-search`. Rename accepts Enter in the name field, and deletion stays open while pending.
- The fixtures cover empty, disabled-only, sole primary, hidden, selected, grouped, filtered, no match, RTL, narrow and translated rows, and the tests assert exact draft and mutation values. The coarse-pointer React run requires a coarse browser input context. Dialog pending/failure states and the full context-menu focus sequence still need paired interaction coverage.
- The assertions on hidden-agent rows and the duplicate's hidden flag/system text map the cases in `useAgentsStore.subagents.test.tsx`. The picker-specific assertion remains with the picker.

## Needs from other units

`settings-project-selector`, `settings-sidebar-search`, `sidebar-group`, and `settings-section` own the project selector, query input, group disclosure and section-title style. The query input needs a stable native ID to replay the paired interactions.
- The sidebar is drawn once and reads its lists through `computed`. A render function here rebuilt the search and rename fields on every letter, so the focus was lost and Escape closed Settings.
