# tool-expanded-content registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ToolExpandedContentFixture } from "./fixtures/tool-expanded-content";
  ["tool-expanded-content", ToolExpandedContentFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolExpandedContentFixture } from "./tool-expanded-content";
  ["tool-expanded-content", ToolExpandedContentFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/ToolExpandedContent.tsx": {
      "module": "src/ui/tool-expanded-content.tsx",
      "exports": {
        "ToolExpandedContent": "ToolExpandedContent"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "record-circle",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_record_circle from "./record-circle.svg";
import icon_time from "./time.svg";
  "record-circle": icon_record_circle,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| Expanded tool rows | `chat/message/parts/toolRow/ToolExpandedContent.tsx` | `src/ui/tool-expanded-content.tsx`: selects the expanded question, diff, diagnostics, shell or tool result; delegates code, Markdown, cards and attachments to their own units | The host supplies unadmitted output, question, task, diagnostic, diff and web-search projections. Native header actions mount in the caller's slot; the caller supplies native editor or app navigation where needed. |
```

## Lifted props

| Prop | React source |
|---|---|
| `data.output`, `data.streamedOutput` | `getToolOutput` and `useStreamingTextThrottle`, including settled terminal normalization and the output received while a running shell is streaming |
| `data.diffs` | `getDiffPatchEntries(getToolFallbackDiff(...))` with `extractFirstChangedLineFromDiff` for each entry |
| `data.writePreview`, `data.diagnostics` | `buildWritePreviewPatch` and `getToolDiagnosticSection`; carry the already formatted patch and filtered diagnostics |
| `data.questions`, `data.answers` | `askedQuestions` and `questionAnswersForCall`, with the current translated unanswered label supplied when deriving the latter |
| `data.subagentText` | `prepareTaskToolOutput`, before the shared UI block fencing |
| `data.webSearchOutput`, `data.webSearchProvider` | `parseWebSearchOutput` and `webSearchProviderOf` |
| `checkProgram` | `useProgramCheck` observes subagent output |
| `openFile`, `openDiff` | The React runtime editor and mobile actions. The default uses the same shared `useUIStore` context file/diff entry points. The callbacks receive the resolved absolute/relative path, directory, patch, and first changed line. |
| `headerActionsSlot` | In place of React's portal destination, this native slot accepts a live renderer and returns the cleanup that removes it. |

The native body uses the on-screen scroller's normal width rather than React's CSS-only 6px width extension for the diff scroller. Its `ToolScrollableSection` uses a native scrollbar and gutter. `TodoWriteList` has no unit in the map; the pane renders its simple status list with the shared `TODO_STATUS_ICON` and `todoWriteItems`, without another registration.

React writes `space-y-0.5` on a question and `mt-0.5` on its options. The browser merges those margins into one 2px gap. A native `gap-0.5` adds to a margin, so the options carry no margin here or in the live chat row, `src/chat/TranscriptToolDetails.tsx`.

## Keyboard and focus

- Inline or header diff controls preserve the same order: layout toggle when there is a rendered diff, then Open file at first change and Open file diff. Each is a named control reached by Tab and activated by Enter or Space. The header controls exist only when expanded; focus and hover use the same anchored tooltip. The header can delegate tooltip presentation to its owner.
- Show and Hide raw answer use the same named action at the boundary between the formatted result and its raw text. The action toggles only the result mode. Structured tool outputs and attachments keep their own action and focus behavior.
- The question's options are a recorded display. They are text and never gain focus or answer the question.

## Needs from other units

- `command-output`, `diff-view-toggle`, `file-attachment`, `form-markdown`, `highlighted-code`, `lead-tool-output`, `markdown-renderer`, `open-chamber-tool-output`, `opencode-tool-output`, `tool-path-rendering`, `tool-renderers`, `tool-result-parts`, `tool-row-diff-preview`, `tool-scrollable-text-output`, and `web-search-results` provide the React module exports used here. `QuietAction` and `DiffViewToggle` pass their test ID to the control. `formatInputForDisplay` and `coerceToText` stay with `tool-renderers`.
- `tool-scrollable-section` already provides the scroll-follow and height cap contract. Its styling props are `class` and `outerClass`.

## Fixture notes

The fixtures use the same tool part, status, input, result and metadata. The NSH fixture passes data projections equivalent to those records. The React fixture renders the real component and uses a real header portal target. The top-level component owns no standalone React test; its existing question, envelope and diff helpers keep their respective tests, with this unit asserting the selected presentation and the navigation payloads.
