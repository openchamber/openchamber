# Shell tool part content

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ShellToolPartContentFixture } from "./fixtures/shell-tool-part-content";
["shell-tool-part-content", ShellToolPartContentFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ShellToolPartContentFixture } from "./shell-tool-part-content";
["shell-tool-part-content", ShellToolPartContentFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/chat/message/parts/toolRow/ShellToolPartContent.tsx": {
  "module": "src/ui/shell-tool-part-content.tsx",
  "exports": {
    "ShellToolPartContent": "ShellToolPartContent"
  }
},
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Shell tool content | `chat/message/parts/toolRow/ShellToolPartContent.tsx` | `src/ui/shell-tool-part-content.tsx` | The runtime owner supplies the live shell snapshot, output and stop action. |
```

## Lifted props

- `sessionDirectory`, `running`, `stopping`, and `liveOutput` are the results of `useEffectiveDirectory`, `useRunningShell`, `useForegroundShellStopping`, and `useShellOutput`. The owner keys them by `readRunningShellID(part)` and enables polling only when expanded, with a known shell directory.
- `stopForegroundShell` is the owner's scoped operation, including moving the session into the background, rejecting stale runtime work, and waiting for settlement. The view forwards the owning session, effective directory and tracked shell, hides Stop while the owner reports it pending, and reports rejection through the native toaster.
- `Content` is the native render override. With no override the mapped `ToolPartContent` provides the row, output, links, and controls.

`ToolPart.running-shell.test.tsx`: the native tests assert expanded-only reads and completed output, exact delegated stop input and settlement ordering, failure toast and action restoration, and no Stop for an unknown shell. Moving into the separate background controller and its retry belongs to the caller and `BackgroundShellToolPartContent`; this fixture stops at the foreground controller boundary. `ToolPart.failure-row.test.tsx` and `backgroundShellPart.test.ts` interruption coverage maps to the stopped badge, removal of the model notice, and localized fallback for empty output. The pure helper and foreground transaction tests remain with their own modules.

## Command line height

The expanded command uses 22 px lines, React's `--code-block-line-height` (`round(1.4rem, 1px)`). It comes from `INPUT` in `tool-expanded-content.tsx`, so every tool's plain input has it. Script call names keep 18 px through `CALL_NAME`. The chat draws an opened Shell row with `src/chat/ExpandedShell.tsx`, which repeats the 22 px lines, the 8 px gap and the 4 px and 8 px padding of React's block.

Headless text has approximate glyph widths, so the fixture command fits one line there and takes two in a browser. The height test subtracts that one 22 px line from React's height only when it runs headless.
