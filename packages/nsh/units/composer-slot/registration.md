# Composer slot

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerSlotFixture } from "./fixtures/composer-slot";
  ["composer-slot", ComposerSlotFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ComposerSlotFixture } from "./composer-slot";
  ["composer-slot", ComposerSlotFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/column/ComposerSlot.tsx": {
      "module": "src/ui/composer-slot.tsx",
      "exports": {
        "ComposerSlot": "ComposerSlot"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| `components/chat/column/ComposerSlot.tsx` | `src/ui/composer-slot.tsx` | Slot owns placement and read-only branching. Host supplies composer, session and recording data, scroll and abort operations, and geometry. DOM attributes and the empty-selector rule have no native counterpart. |
```

## Lifted props

- `pinned` is `useChatColumnActions().pinned` from `chatColumnSession.ts`.
- `connectionUnavailable` is `useChatActionUnavailable()` from `connection/connectionRecovery.ts`.
- `renderChatInput` is the native entry point for the `ChatInput.tsx` slot. It receives the active, draft transition, send-scroll and read-only state. A recording keeps this subtree mounted while hidden.
- `recording` and `hasRecording` are the results of `useSlotComposerRecording()` and `useSlotHasComposerRecording()` from `lib/dictation/composerRecording.ts`. The host passes the values for this column only.
- `outsideFolder` holds the displayed folder name, its path, missing status and optional machine name. `folderMove` is the move host Move uses (`use-folder-gone-move`). The host computes these from `usePromptSession`, project and worktree admission, nested session selection, `useFolderGone`, local `useProjectFolderMissing`, and remote `useNodeMark`.
- `operatorChild` is `isOperatorChildSession(usePromptSession(...))`. A missing session defaults to the subagent banner, as in React.
- `onAbortOperation` aborts the visible session's turn. Without it the read-only banner shows no Stop: a caller passes it only where an abort works (React's `abortCurrentOperation` needs the action refs NSH's sync bridge does not set; the chat screen passes `Data.abort`).
- `floatingPanelClearance` replaces the registered DOM clearance reader from `composerInsetReaders.ts`. `inputColumnStyle` carries the app's resolved width and side padding when it differs from the default; `draftBottomPadding` allows a host that measures its viewport to supply the 6vh inset.
- `attachComposerSlot` and `onStatusOverlayNode` report native view refs, with `null` on cleanup.
- `onLayout` and `onStatusOverlayLayout` report the slot's and the status overlay's boxes. They replace the `ResizeObserver`s of `useComposerPresentation` (the slot height React publishes as `--chat-composer-inset`) and `useStatusOverlayHeight`, which NSH has no DOM for; the chat column sizes the transcript's end fade from them.

## Needs from other units

- `read-only-prompt-banner` accepts the live `offline` state, and exposes the stop button as `${testID}-stop` for the fixture.
- `scroll-to-bottom-button` supplies the default `ScrollToBottomButton` export and owns its clearance positioning.
- `status-row-container`, `connection-notice-host`, `permission-dock`, `form-dock`, `message-selection-bar`, `session-folder-missing-row`, and `dictation-status-controls` supply the exports from their React counterparts.

## Fixture limits

The React stand seeds illustrative session data and mounts its real slot. The native stand puts the composer form around the bare native editor, as `ComposerHost` does, because the form owns the 16 px under the composer; the application host owns the full draft, attachment and dictation integration. `compact` draws a draft that is leaving, as React's stand does: the heading and the target pickers keep their place at opacity 0, and the slot shrinks to the 156 px frame. The live app has no such phase yet; `ChatColumn` always passes `draftPresentationExiting={false}`. These fixtures do not start a recording or connect to a server.
