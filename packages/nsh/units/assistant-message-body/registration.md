# Assistant message body

## `packages/nsh/harness/Harness.tsx`

```tsx
import { AssistantMessageBodyFixture } from "./fixtures/assistant-message-body";
  ["assistant-message-body", AssistantMessageBodyFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { AssistantMessageBodyFixture } from "./assistant-message-body";
  ["assistant-message-body", AssistantMessageBodyFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/body/AssistantMessageBody.tsx": {
      "module": "src/ui/assistant-message-body.tsx",
      "exports": {
        "AssistantMessageBody": "AssistantMessageBody"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Assistant message body | `components/chat/message/body/AssistantMessageBody.tsx` | `src/ui/assistant-message-body.tsx` | Composes native message parts, slice-end errors, attachments, actions, and turn footer. Project, speech, image and fork operations are supplied by the chat host. |
```

## Lifted props

- `slice`, `answerSelectionKey`, `chatSurfaceMode`, `isVSCode`, `effectiveDirectory`: current message slice, selection key and runtime context. The default is an unsliced message in the main desktop chat.
- `sessionProjectRef`, `currentProjectRef`, `plan`, `fork`: results from the project, plan and fork hooks. Missing results mean no open dialog and no resolved project.
- `tts`, `reviewTransferAction`, `shareShownMessageAsImage`, `shareTurnAsImage`: existing speech, review and image actions resolved by the host. View and text refs are native rather than DOM references.
- `footerTimestamp`, `turnDurationText`, `footerFactsRef`: localized time metrics and native measurement, replacing the browser formatters and facts-fit observer. No provider is presumed for the optional actions.

## Integration notes

- The message body uses the admitted invisible-text predicate instead of importing `partUtils`. Error markdown uses the `LongErrorText` render prop, and response details have their own native disclosure.
- Native `TextSelectionMenu`, `useAssistantRenderedParts`, `useFooterSheetActions`, project dialogs, attachments and action groups own their child-specific UI. Their unresolved module contracts and context plumbing need integration validation when combined.
- DOM quote/export dataset hooks, CSS contain and last-child selectors are not replicated. Native selection, capture and markdown own the equivalent boundaries.
- Both fixtures select `host.params.state` / `?state=<id>` because the React action split is a shared setting. The default layout asserts the message node exists. Error, slice, attachment, peek and touch-sheet branches have targeted native assertions. Project-plan and fork overlays, capturing as image and speech actions do not yet have paired fixture proof.
