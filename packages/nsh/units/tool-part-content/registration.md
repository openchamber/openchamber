# tool-part-content registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ToolPartContentFixture } from "./fixtures/tool-part-content";
  ["tool-part-content", ToolPartContentFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolPartContentFixture } from "./tool-part-content";
  ["tool-part-content", ToolPartContentFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/ToolPartContent.tsx": {
      "module": "src/ui/tool-part-content.tsx",
      "exports": {
        "ToolPartContent": "ToolPartContent"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "stop",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_stop from "./stop.svg";
  "stop": icon_stop,
```

## packages/nsh/theme/derived.json

```json
    "tool-shell-command": "color-mix(in oklab, var(--syntax-function) 40%, var(--tools-title))",
    "tool-shell-keyword": "color-mix(in oklab, var(--syntax-keyword) 40%, var(--tools-title))",
    "tool-shell-string": "color-mix(in oklab, var(--syntax-string) 38%, var(--tools-title))",
    "tool-shell-variable": "color-mix(in oklab, var(--syntax-variable) 38%, var(--tools-title))",
    "tool-shell-flag": "color-mix(in oklab, var(--tools-title) 58%, var(--tools-description))",
```

## packages/nsh/DOCUMENTATION.md

```md
| Tool part content | `chat/message/parts/toolRow/ToolPartContent.tsx` | `src/ui/tool-part-content.tsx`: tool header, file and subtask actions, background stop and expanded body | The transcript supplies the resolved summary, editor actions, content completion and scroll intent. |
```

## Lifted props

| Prop | React source and absent behavior |
|---|---|
| `currentDirectory` | `useEffectiveDirectory`; absent is the empty directory. |
| `presentation`, `authenticatedAsset` | Matched guest rule and `getRuntimeUrlResolver().authenticatedAsset`; absent uses the built-in icon and title. |
| `summary` | `toolDescriptions` and `toolChangeSummary` output, including the effective display name, subtitle, path and line counts. The fallback resolves the common built-in path, shell, text, question and file descriptions via admitted helpers. The host must supply specialized result verbs and counts for parity. |
| `completion` | `useToolContentCompletion` for the transcript directory; complete parts show their original content, and a trimmed result waits for the host to report an outcome. |
| `openMainTarget`, `openQuickTarget`, `openApplyPatchFile` | Resolved actions from `useToolRowOpenActions`. When absent, the main header toggles, quick-open is hidden, and multi-file patch entries are read-only. |
| `patchFileEntries` | Resolved `getApplyPatchFileEntries`; the sibling unit needs this result to draw its entries. |
| `onExpandIntent` | `dispatchRowExpand` receives the native row before an expansion. |
| `durationText` | Optional runtime-timed text derived from `useToolRowTiming` and `LiveDuration`; fallback uses the timestamp on the part or local start time. |

## Keyboard and accessibility

The row header is a button. Enter and Space take the same action as a press: open the resolved editor target for single-file changes or toggle the row. The glyph separately toggles the row and is not an extra keyboard tab stop. File, subtask and Stop actions use their own accessible names and presses do not activate the row. Error detail is exposed only while collapsed. Expanded actions are mounted with the body and hidden when the row closes.

## Needs from other units

- `tool-row-body` must accept `onHeaderActionsChange` in place of React's `headerActionsSlot` DOM portal, and clear it when it unmounts.
- `apply-patch-file-buttons` takes `fileEntries`, `textClass`, optional native `onFileClick` and a `testID` prefix; its file rows distinguish deleted and openable files.
- `tool-presentation`, `open-subtask-button` and `tool-path-rendering` supply the glyph, subtask control, and animated path.
- The native header has no DOM text-selection inspection. If its host enables selection on the row, it must suppress editor activation from that selection gesture.
- Rendering on native mounts on the second frame after expansion instead of joining React's shared DOM mount queue.
