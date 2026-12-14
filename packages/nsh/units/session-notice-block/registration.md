# session-notice-block registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionReportBlockFixture } from "./fixtures/session-notice-block";
  ["session-notice-block", SessionReportBlockFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionReportBlockFixture } from "./session-notice-block";
  ["session-notice-block", SessionReportBlockFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/SessionNoticeBlock.tsx": {
      "module": "src/ui/session-notice-block.tsx",
      "exports": {
        "SessionReportBlock": "SessionReportBlock",
        "SessionNoticeBlock": "SessionNoticeBlock"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Session notices and reports | `chat/message/SessionNoticeBlock.tsx` | `src/ui/session-notice-block.tsx`: plain notices, pull-request links, folded notices, workflow and dispatched-session reports | The caller supplies the notice presentation, report wake and navigation. The folded view uses the `reasoning-part` unit. |
```

## Lifted props

| Prop | React source |
|---|---|
| `line` | Complete `sessionNoticeLine(notice, t, repositoryMatcher)` result from `sessionNoticePresentation.ts`, including the repository provider's change-request terminology. Supply it together with the notice. |
| `wake` | `readWake(report, t)` and the workflow icon override from `wake.ts`. Supply it with the same report; an unrecognized report has no wake. |
| `openChatLink` | `useOpenChatLink(useEffectiveDirectory())` routes an ordinary activation to the relevant workspace panel or to the browser. |
| `openExternal` | Native equivalent of the browser's default modified-click navigation. Without a navigation callback, the unit opens HTTP and HTTPS addresses through the native browser opener. |
| `openSession` | `openSessionLink` receives the dispatched child session id and `null` for the directory. |

The fixtures give NSH presentation results for the same source notices and reports sent to React's real renderer. Host-side formatting and provider matching stay outside the native unit. There is no fallback raw notice envelope when a presentation has not been supplied.

## Keyboard and focus

- The pull-request row is a named link. Tab shows the underline on its title; Enter follows it. A Command, Control or Shift click uses external navigation and skips workspace routing.
- Folded notices and reports use the reasoning disclosure's named button. Tab focuses it, Enter and Space toggle it, focus stays on it, and its accessible name and expanded state follow the visible body. Plain notices and reports without content have no disclosure.
- Only dispatched reports have an Open session button in the expanded body. Enter or Space opens that child; workflow reports expose only the disclosure.

## Needs from other units

- `reasoning-part`: `ReasoningTimelineBlock` accepts the React `text`, `blockId`, `actions` and full `presentation` contract, including inline title content, `truncateTitle`, icon tint, localized disclosure names, Markdown variant and scroll cap. Its test ID identifies the block; `-toggle` and `-body` identify the disclosure and mounted body.

## packages/nsh/src/ui/icons/names.json

```json
  "braces",
  "stop",
  "survey",
  "time",
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_braces from "./braces.svg";
import icon_stop from "./stop.svg";
import icon_survey from "./survey.svg";
import icon_time from "./time.svg";
import icon_timer from "./timer.svg";
  "braces": icon_braces,
  "stop": icon_stop,
  "survey": icon_survey,
  "time": icon_time,
  "timer": icon_timer,
```
