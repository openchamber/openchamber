# body-user-message-body registration

Written by hand over the codemod's draft (`user-message-body`, renamed to the map's unit name). It replaces the test build's stand-in at `src/ui/body-user-message-body.tsx`; every line below is new.

## packages/nsh/harness/Harness.tsx

```tsx
import { BodyUserMessageBodyFixture } from "./fixtures/body-user-message-body";
  ["body-user-message-body", BodyUserMessageBodyFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BodyUserMessageBodyFixture } from "./body-user-message-body";
  ["body-user-message-body", BodyUserMessageBodyFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/body/UserMessageBody.tsx": {
      "module": "src/ui/body-user-message-body.tsx",
      "exports": {
        "UserMessageBody": "UserMessageBody"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| UserMessageBody | `components/chat/message/body/UserMessageBody.tsx` | `src/ui/body-user-message-body.tsx` | The bubble (attachments, text parts through `UserTextPart`, the lead-return note, prompt origin and the show more / show less toggle) and the `userMessagePart="actions"` row (timestamp, revert, copy, the more-actions menu; on touch one button and the action sheet). `readContextPart`, `contextPartsPastCollapse`, `contextPartClipsWhenCollapsed`, `attachmentBasename`, `formatTimestampForDisplay`, the lead-return label, the chat surface mode and the row-expand scroll intent come in as props (see Lifted props). Not ported: `copyHintVisible` and its touch timer (it only sets `data-visible` on the copy button, which no stylesheet reads), `onPointerDown` stop-propagation (NSH presses do not bubble to the row), the `in-data-[turn-sticky-header]` max height, scroll and the mobile `h-9` (the sticky turn header has no NSH counterpart yet), `scrollbar-none`, `contain: layout`, and the `[@media(hover:none)]` reveal (the touch path is `alwaysShowActions`). |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `chatSurfaceMode` | `useChatSurfaceMode()` of `components/chat/useChatSurfaceMode` (React context); absent: `"default"` |
| `readContextPart` | `readContextPart` of `lib/messages/contextParts`; absent: no part is a context part (plain text parts, no lead-return filtering, no `contextPayload` for `UserTextPart`) |
| `contextPartsPastCollapse`, `contextPartClipsWhenCollapsed` | the same functions of `components/chat/message/partUtils`; absent: nothing hidden, nothing clips |
| `leadReturnText` | `leadReturnLabel(findLeadReturn(parts), t)` of `lib/messages/leadReturnLabel`; absent: no lead-return note |
| `attachmentBasename` | `attachmentBasename` of `lib/attachmentIdentity`; absent: the file part's `filename` as it is |
| `formatTimestampForDisplay` | `formatTimestampForDisplay` of `components/chat/message/timeFormat` (the unit reads `timeFormatPreference` from `useUIStore` itself); absent: no timestamp |
| `onRowExpand` | `dispatchRowExpand(bubble)` of `components/chat/lib/scroll/timelineScrollIntent`, guarded by React's `isInStuckTurnHeader` (DOM); called when the message expands from collapsed |
| `sessionMentionSources` | the sources `sessionMentionChipsOf` of `session-mention-chips` needs (`isVSCodeRuntime`, `sessionLinkKey`); `readContextPart` falls back to the prop above |
| `referenceLinkMatchers` | the matchers `useReferenceLinkChips` of `reference-link-chips` needs (`urls`, `trackerUrls`, `sources`); absent: no inline reference chips |
| `userTextProps` | the lifted props of `parts-user-text-part` (skills, effective directory, markdown preparation, attachment icons and opening, guest links), passed to every text part |
| `messageFilesProps` | `describeAttachment`, `openAttachment`, `openContextFile` of `file-attachment`'s `MessageFilesDisplay` |
| `promptOriginProps` | `liveTitle` (`useSessionSelector` title) and `openSessionLink` of `prompt-origin-link` |

## Needs from importers

- `message-body` (`src/ui/message-body.tsx`) passes only React's props. To draw context parts, the lead-return note, hidden-context counts, the timestamp and the mini-chat/peek rules, its caller should pass through `userBody`: `chatSurfaceMode`, `readContextPart`, `contextPartsPastCollapse`, `contextPartClipsWhenCollapsed`, `leadReturnText`, `attachmentBasename`, `formatTimestampForDisplay`, `onRowExpand`, and where available `sessionMentionSources`, `referenceLinkMatchers`, `userTextProps`, `messageFilesProps`, `promptOriginProps`. Without them the unit draws plain text bubbles and an actions row without a timestamp. `extraActions` already passes with JSX icons.

## Needs from other units

None: every unit used exists with the props this unit passes.
