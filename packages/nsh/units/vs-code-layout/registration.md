# VS Code layout registration

## packages/nsh/harness/Harness.tsx

```tsx
import { VSCodeLayoutFixture } from "./fixtures/vs-code-layout";
  ["vs-code-layout", VSCodeLayoutFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { VSCodeLayoutFixture } from "./vs-code-layout";
  ["vs-code-layout", VSCodeLayoutFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/VSCodeLayout.tsx": {
      "module": "src/ui/vs-code-layout.tsx",
      "exports": { "VSCodeLayout": "VSCodeLayout" }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "archive-stack",
  "arrow-left",
  "pencil-ai",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_archive_stack from "./archive-stack.svg";
import icon_arrow_left from "./arrow-left.svg";
import icon_pencil_ai from "./pencil-ai.svg";
  "archive-stack": icon_archive_stack,
  "arrow-left": icon_arrow_left,
  "pencil-ai": icon_pencil_ai,
```

## packages/nsh/DOCUMENTATION.md

```md
| VSCodeLayout | `components/layout/VSCodeLayout.tsx` | `src/ui/vs-code-layout.tsx`: editor and sidebar layouts, session title editing, sidebar resize, and work status placement | The VS Code host provides bootstrap, session and configuration state and runs the runtime-specific commands. |
```

## Lifted props

- `mode`, `sessionsOnly`, `navigation`, `ready` and `target` are the host's VS Code bootstrap and navigation outputs. The host owns config initialization, update polling, session-list sync, terminal keepalive and run auto-fusion. `selectInitialSession` opens the resolved chat directory and `openInitialDraft` applies its draft slot and composer target.
- `session`, `draftOpen`, `syncingMessages`, `activeWork`, `projectId`, `contextUsage`, `contextResolved` and `cost` are scoped session, project and usage outputs. `renameSession` and `describeRenameError` carry the session title mutation and error formatter.
- `archiveIds`, `archiveSessions`, sidebar/archived commands, and active/editor title commands bind the original runtime operations. The host applies workspace and descendant selection before passing archive IDs.
- `overviewKey`, `onOverviewDismiss`, `onChatCovered`, `workStatus`, `workStatusPanel` and `animationMs` connect the overview and work-status panel to the host.

## Needs from other units

`SessionSidebar`, `SessionDialogs`, `ChatView`, `RunOverview`, `ArchiveAllDropdown` and `SessionSwitcherDropdown` use their native module contracts and runtime wiring. Resize uses the native adjustable role because there is no separator role.

## Coverage

The native tests mirror the React rename outcomes and exact mutation payloads, the initial global chat directory, the two work status commands, and pointer resize. Selection and focus handoff after the rename menu still need runtime verification. The initial selection test asserts the directory and title, without checking the transcript read. The fixture set does not yet include run overview, context usage variations, or the full archive dialog and result path.
