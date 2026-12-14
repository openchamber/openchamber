# Project action run indicator registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectActionRunIndicatorFixture } from "./fixtures/project-action-run-indicator";
  ["project-action-run-indicator", ProjectActionRunIndicatorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectActionRunIndicatorFixture } from "./project-action-run-indicator";
  ["project-action-run-indicator", ProjectActionRunIndicatorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ProjectActionRunIndicator.tsx": {
      "module": "src/ui/project-action-run-indicator.tsx",
      "exports": {
        "ProjectActionRunIndicator": "ProjectActionRunIndicator",
        "ProjectActionAgentBadge": "ProjectActionAgentBadge"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "stop",
  "stop-large",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_stop from "./stop.svg";
import icon_stop_large from "./stop-large.svg";
  "stop": icon_stop,
  "stop-large": icon_stop_large,
```

## packages/nsh/DOCUMENTATION.md

```md
| Project action run indicator | `layout/ProjectActionRunIndicator.tsx` | `src/ui/project-action-run-indicator.tsx`: play, both stop marks, waiting and stopping spinner, and the agent badge | The host supplies `startedByAgent` from terminal metadata. The browser's `title` bubble is browser chrome; NSH shows its own tooltip with the same text. |
```

## Lifted props

`ProjectActionAgentBadge.startedByAgent?: boolean` supplies the result of
`components/layout/useRunStartedByAgent.ts`. The owner looks up the run's
directory and tab in `stores/useTerminalStore.ts` and supplies `true` for a
`project-action` tab with an agent session ID. The badge stays absent without a
run or a positive agent attribution.

The paired fixture covers a missing tab, a tab ID in the wrong directory, and
live changes to the same tab's attribution. React reads the real terminal
store for all three; NSH receives the resulting boolean. The transition
asserts that the badge changes while the run's actual indicator stays visible.

## Verification

The indicators and badge take no presses or keyboard focus. The parent action
controls own their activation and disabled states. There is no React test
beside `ProjectActionRunIndicator.tsx`.

Chromium exposes the badge's `title` as browser chrome, outside the page's
layout tree. The interaction ends with the pointer off the badge so both
trees can show the dismissed state. The NSH behavior test also waits for the
translated title between the two hover steps.

The React layout fixture pauses the spinner at its initial frame so the
rotation does not change the SVG's measured bounding box. The NSH fixture
loads the two German strings from the generated catalog synchronously so the
first layout capture already contains the translated badge.
