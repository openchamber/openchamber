# background-shell-tool-part-content registration

## packages/nsh/harness/Harness.tsx

```
import { BackgroundShellToolPartContentFixture } from "./fixtures/background-shell-tool-part-content";
  ["background-shell-tool-part-content", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-unknown-expanded", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-running", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-running-expanded", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-running-empty", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-foreground-stop", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stop-fails", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stop-pending", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-finished", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-failed", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stopped", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stopped-awaiting-completion", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-narrow", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-rtl", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-uk", BackgroundShellToolPartContentFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { BackgroundShellToolPartContentFixture } from "./background-shell-tool-part-content";
  ["background-shell-tool-part-content", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-unknown-expanded", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-running", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-running-expanded", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-running-empty", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-foreground-stop", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stop-fails", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stop-pending", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-finished", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-failed", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stopped", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-stopped-awaiting-completion", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-narrow", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-rtl", BackgroundShellToolPartContentFixture],
  ["background-shell-tool-part-content-uk", BackgroundShellToolPartContentFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/BackgroundShellToolPartContent.tsx": {
      "module": "src/ui/background-shell-tool-part-content.tsx",
      "exports": {
        "BackgroundShellToolPartContent": "BackgroundShellToolPartContent"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Background shell tool row | `components/chat/message/parts/toolRow/BackgroundShellToolPartContent.tsx` | `src/ui/background-shell-tool-part-content.tsx` combines the running index, completion and cancellation to produce the normal shell tool row. | Output polling and stop requests are host bindings. |
```

## Lifted props

- `directory` supplies `useEffectiveDirectory`, `running` supplies `useRunningShell`, and `messages` supplies `useSessionMessages`. Absent values show the original background notice without the model instruction or timing.
- `liveOutput` is the latest snapshot from `useShellOutput`, defaulting to empty. `observeShellOutput(shellID, directory)` acquires the host's stream only while expanded and still running, and releases it when the row collapses, ends, or unmounts. The host owns pagination, backoff, tail limits and runtime generation.
- `stoppedFromForeground` is the boolean from `useForegroundShellStopping`, defaulting to false. `stopBackgroundShells` is the host command and takes the original session ID/directory and the shell ID/directory/command. Without it the native row has no Stop action.

## Needs from other units

- `tool-part-content` owns the actual row, stop button, disclosure, output and typography. The controller supplies the transformed tool part and header while preserving the other row props.

## React test mapping

No React test is colocated with this controller. `backgroundShellPart.test.ts` remains the authority for its shared transform; the native tests apply it through the controller for live, finished, failed, unknown, and explicitly stopped output. The overlapping cases in `ToolPart.running-shell.test.tsx` check output demand for the exact running command, duplicate Stop suppression while a foreground stop is in flight, and a retry after failure. The native fixture asserts the corresponding scope, visibility, and output, and exercises the standalone background stop with separate session and shell directories.
