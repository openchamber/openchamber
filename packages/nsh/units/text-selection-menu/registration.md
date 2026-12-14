# text-selection-menu registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TextSelectionMenuFixture } from "./fixtures/text-selection-menu";
```

```tsx
  ["text-selection-menu", TextSelectionMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TextSelectionMenuFixture } from "./text-selection-menu";
```

```ts
  ["text-selection-menu", TextSelectionMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/TextSelectionMenu.tsx": {
      "module": "src/ui/text-selection-menu.tsx",
      "exports": {
        "TextSelectionMenu": "TextSelectionMenu"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Text selection menu | `components/chat/message/TextSelectionMenu.tsx` | `src/ui/text-selection-menu.tsx`: the toolbar over a selection in an answer or a page frame (Comment, Ask OpenChamber, Add to notes, extension selection actions, approval, Read aloud), placed above or below the selection and clamped to the window, following it as it moves; the phone's bottom toolbar; the comment field over the marked selection, opened by Comment or by typing over the menu | The selection itself comes from the `textSelection` adapter (`units/text-selection-menu/native-calls.md`); everything the stores, hooks and libraries outside the admitted modules give is a prop (Lifted props in `units/text-selection-menu/registration.md`). The menu draws in an `Overlay`, not in a portal or the dialog's content. A distilled note is cut to `PROJECT_NOTE_BODY_MAX_LENGTH` by `createNote`'s caller. React's render-count, dictation-move and fork-addressing tests rest on the lifted hooks and have no counterpart here |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `textSelection?: NativeTextSelection` | `window.getSelection`, `selectionchange`, `mousedown`/`mouseup` on the container, `document` scroll, `selectionOwner`, `shadowSelection`, `selectionMarkdown.rangeToMarkdown`, `frameSelection.onFrameSelection`, `chatQuoteAnchor.captureChatQuoteAnchor`, `useCommentAnchorRestore` and the type-to-comment `keydown` (`lib/typeToComment`). Absent: no selection ever reaches the menu, so it stays closed, as React's does with nothing selected. See `native-calls.md` |
| `currentSessionId?: string \| null` | `useChatSessionSelection().sessionId` of `components/chat/chatColumnSession`. Absent: no session (no Ask, approval, extension actions or handoff) |
| `columnPinned?: boolean` | `useChatColumnActions().pinned`. Absent: `false` |
| `focusColumnInput?: () => void` | `useChatColumnActions().focusInput`. Absent: nothing is focused |
| `setPendingInputText?: (text, "append", sessionId \| null) => void` | `useInputStore.setPendingInputText` of `sync/input-store` (the toolbar's Add to chat) |
| `requestBtwComposer?: ({ parentSessionId, text }) => void` | `useInputStore.requestBtwComposer` of `sync/input-store` (Ask OpenChamber) |
| `addDraft?` | `useInlineCommentDraftStore.addDraft` of `stores/useInlineCommentDraftStore`. Absent: the comment is not filed and the "no room" toast shows, as React's store does when it refuses |
| `mobileCommentController?: Pick<MobileCommentDraftController, "getScope" \| "open"> \| null` | `useMobileCommentComposerController()` of `composer/comment/MobileCommentComposerContext`. Absent: Comment on a phone closes the menu and Attach files nothing, as React does without a controller |
| `mobileCommentActive?: boolean` | `useMobileCommentDraft(controller).status === "open"`. Absent: `false` |
| `messageTTS?: { isPlaying, play, stop }` | `useMessageTTS(readingKey)` of `hooks/useMessageTTS` (the caller keys it by the selection's message when `answerSelection`). Absent: not reading; Read aloud closes the menu without speaking |
| `selectionActions?: GuestActionEntry[]` | `guestActionsWhere(useGuestActions(), "selection")` of `hooks/useGuestSurfaces` and `lib/guests/actions`. Absent: none |
| `runSelectionAction?: (entry, item) => void` | `runGuestAction(entry, item, t)` of `lib/guests/run-action` |
| `isVSCodeRuntime?: boolean` | `isVSCodeRuntime()` of `lib/desktop`. Absent: `false` (Add to notes shows) |
| `selectionDirectory?: string` | `useEffectiveDirectory() ?? useSessionDirectory(sessionId) ?? ""` (`hooks/useEffectiveDirectory`, `sync/sync-context`). Absent: `""` |
| `currentProjectRef?: { id, path } \| null` | `resolveProjectForSessionDirectory(...)` of `lib/projectResolution` with `useSpaceProjectDirectory` (`lib/spaces/spaces-store`) and the projects and worktrees stores. Absent: `null`, Add to notes shows the "no project" toast |
| `summarizeSelectionForNotes?: (text, sessionId) => Promise<string>` | `summarizeSelectionForNotes` of `lib/smallModel`. Absent: an empty insight, the "failed" toast |
| `createNote?: (project, note) => Promise<boolean>` | `useProjectContextStore.getState().createNote` of `stores/useProjectContextStore`, reporting whether a note was saved; the caller cuts the body to `PROJECT_NOTE_BODY_MAX_LENGTH` (`lib/projectContextApi`). Absent: the "failed" toast |
| `commentImagePaste?: CommentImagePaste` | `useCommentImagePaste()` of `components/comments/useCommentImagePaste`. Absent: no pasted images (the empty paste `composer-context-rows` uses) |
| `commentDictation?: { dictationKey, startDictationScope, closeDictation, adoptDictation }` | `useSelectionCommentDictation(containerRef)` of `hooks/useSelectionCommentDictation`. Absent: the field is keyed by `readingKey` and nothing is recorded |
| `selectionCommentHandoff?: (options) => () => void` | `useSelectionCommentHandoff` of `hooks/useSelectionCommentHandoff` (an open comment moving to the row that replaces its message). Absent: no handoff |
| `registerActiveSelectionToolbar?: (toolbar) => () => void` | `registerActiveSelectionToolbar` of `lib/addSelectionToChat` (the Add to chat shortcut). Absent: the shortcut does not reach this menu |
| `wrapMarkdownSelectionForChat?: (markdown) => string` | `wrapMarkdownSelectionForChat` of `components/chat/message/selectionMarkdown` (not admitted: the module walks DOM ranges). Absent: the markdown goes in unfenced |
| `createChatDraftIdentity?: (runtimeKey, directory, sessionId) => ChatDraftIdentity \| null` | `createChatDraftIdentity` of `lib/chatDraftPersistence`, for the images a comment cites. Absent: `attachCitedImages` gets no target and uses its own default |

## Needs from importers

`src/ui/assistant-message-body.tsx` and `src/ui/html-render-frame.tsx` pass only React's props (`containerRef`, `readingKey`, `canReadAloud`, and through `selectionMenuProps` `answerSelection`/`frameSelections`). Until they pass `textSelection` the menu never opens in the test build. They should pass `textSelection` (the native adapter of `native-calls.md`) and the lifted props above, computed where the stores live: `currentSessionId`, `columnPinned`, `focusColumnInput`, `setPendingInputText`, `requestBtwComposer`, `addDraft`, `mobileCommentController`, `mobileCommentActive`, `messageTTS`, `selectionActions`, `runSelectionAction`, `isVSCodeRuntime`, `selectionDirectory`, `currentProjectRef`, `summarizeSelectionForNotes`, `createNote`, `wrapMarkdownSelectionForChat`, and when those hooks are admitted `commentImagePaste`, `commentDictation`, `selectionCommentHandoff`, `registerActiveSelectionToolbar`, `createChatDraftIdentity`. `containerRef` is the accessor of the body's `ViewRef` (`assistant-message-body` already passes its `signal<ViewRef | null>`).

## Needs from other units

- `selection-approval-button` (`./selection-approval-button`): on a phone React stretches every button of the second row with `[&>button]:flex-[1_1_40%]`, the approval button included; NSH's `SelectionApprovalButton` takes no class, so on a phone it keeps its own width. A `class` prop (or a `fill` flag) would let the menu pass `flex-[1_1_40%]`.
- `selection-comment-input` (`./selection-comment-input`) as it is: the menu passes `testID`, so its parts are `<menu>-input-cancel` and `<menu>-input-attach`.

## Notes

- States that only the NSH fixture reaches: none. Add to notes in flight (`<id>-notes-loading`) is reached by a press on a summarize that never settles; React's fixture cannot hold `summarizeSelectionForNotes` open without the small model, so it is asserted in the behavior test and not listed in `interactions.json`.
- Both fixtures open the menu through a page frame report (`frameSelections`), the path React's own tests drive with `dispatchFrameSelection`; the NSH fixture's adapter reports the same rect offset by the container's page position, as `frameRectInApp` does.
