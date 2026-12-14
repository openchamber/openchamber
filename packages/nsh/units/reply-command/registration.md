# reply-command registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ReplyCommandCodeFixture } from "./fixtures/reply-command";
```

```tsx
  ["reply-command", ReplyCommandCodeFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReplyCommandCodeFixture } from "./reply-command";
```

```ts
  ["reply-command", ReplyCommandCodeFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/markdown/ReplyCommand.tsx": {
      "module": "src/ui/reply-command.tsx",
      "exports": {
        "ReplyCommandCode": "ReplyCommandCode"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "stop",
  "terminal",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_stop from "./stop.svg";
import icon_terminal from "./terminal.svg";
```

```ts
  "stop": icon_stop,
  "terminal": icon_terminal,
```

### packages/nsh/DOCUMENTATION.md

```md
| reply-command | `components/chat/markdown/ReplyCommand.tsx` | `src/ui/reply-command.tsx` | `ReplyCommandCode` with its run button, Run in terminal button and output panel. Not ported: the data attributes (`data-export-ignore`, `data-reply-command-*`), which only the web export and DOM queries read; the run, the terminal start and the live output come in as props (Lifted props below) because their hooks and modules are not shared. `HoverTooltip` is drawn with `rowTooltip` on a wrapping view, since the row-tooltip unit has no `HoverTooltip`. A finished output wraps in `HighlightedCode` (`./highlighted-code`). React has no tests of this component (`replyTerminal.test.ts` tests the lifted terminal start) |
```

## Lifted props

| Prop of `ReplyCommandCode` | Stands for | Absent |
|---|---|---|
| `command?: ReplyCommand` | `useReplyCommand(reply, directory, source)` (`components/chat/markdown/useReplyCommand.ts`: the run found in the session's messages, starting, start, stop) | An idle command: no run, Run does nothing |
| `terminalAvailable?: boolean` | `!useRuntimeAPIs().runtime.isVSCode && useChatSurfaceMode() !== 'mini-chat'` (`hooks/useRuntimeAPIs`, `components/chat/useChatSurfaceMode`) | `true` (web, default surface) |
| `startTerminal?: (request: { directory, language, command, isCurrent }) => Promise<string \| null>` | `startReplyTerminal` with `replyCommandShell(language, terminalShell)`, `terminalLoginShells`, the terminal API of `useRuntimeAPIs()` and the colors of `useThemeSystem()` (`components/chat/markdown/replyTerminal.ts`, `contexts/useThemeSystem`). Resolves the tab id; rejects with an `Error` whose message is the toast's description (a `ReplyTerminalUnsupportedError` has none) | Resolves `null`: nothing opens |
| `liveOutput?: string` | `useShellOutput(shell.shellID, useRunningShell(shellID)?.directory, …)` (`components/chat/message/parts/useShellOutput.ts`, `sync/background-shells.ts`): the polled output of a running or stopped run | `""` |
| `renderOutput?: (raw: string) => string` | `renderTerminalOutput` (`components/chat/message/parts/toolOutput.ts`) and, for a finished run, `keepTail` (`useShellOutput.ts`) | The raw text |

The unit keeps React's own logic: the outcome (running, finished, stopped, exit code), the status row, the follow-to-end scroll while running, the terminal button's starting guard, opening the terminal panel through `useUIStore`, `useSessionUIStore` and `openMobileWorkspace`, and the failure toast.

## Needs from other units

- row-tooltip: `HoverTooltip({ label, side, children })` as React exports it. This unit uses `rowTooltip(label)` on a view around the button meanwhile.
