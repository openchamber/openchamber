# lead-digest-row registration

## packages/nsh/harness/Harness.tsx

```
import { LeadDigestRowFixture } from "./fixtures/lead-digest-row";
  ["lead-digest-row", LeadDigestRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { LeadDigestRowFixture } from "./lead-digest-row";
  ["lead-digest-row", LeadDigestRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/column/LeadDigestRow.tsx": {
      "module": "src/ui/lead-digest-row.tsx",
      "exports": {
        "LeadDigestRow": "LeadDigestRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| LeadDigestRow | `components/chat/column/LeadDigestRow.tsx` | `src/ui/lead-digest-row.tsx` | The digest is `getLeadDigest` of the shared `lib/sessionLead` over the lifted session; drafting, batching, sending on the last choice and the sent cards follow React. The popover is NSH's `Popover` (`nsh/base`) that stays open on outside presses, as React's ignores outside presses and focus-out. The live session, the minute clock, the replies already sent, the child sessions and their states, the digest draft rules and sending/dismissing are lifted props. The row's summary and age are computed when the digest changes. `space-y-3` is a column gap; `[&_p]:my-0` and `[&_ul]:ps-4` child selectors are not passed to the markdown renderer. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `session` | `useSession(sessionId, directory)` of `sync/live-session-hooks` (not shared) |
| `now` | `useMinuteTickerNow(digest !== null)` of `hooks/useDurationTicker`; absent: `Date.now()` when drawn |
| `replies` | `useLeadReplies(sessionId, directory, digest.updatedAt)` of `components/chat/column/leadReplies`; absent: nothing answered |
| `childrenById` | `useLeadChildren(childIds)` of `components/chat/column/leadTracks` |
| `countTrackStates` | `countTrackStates` of `components/chat/column/leadTracks`; absent: no state summary (the first track, news, question or suggestion summarizes) |
| `draftRules` | `EMPTY_DIGEST_DRAFT`, `isDecided`, `keepDigestItems`, `sendsOnLastChoice` of `components/chat/column/leadDigestDraft` (not shared); absent: an empty draft that keeps everything, decides nothing and never sends on its own |
| `sendLeadReply`, `dismissLeadSuggestions` | `sendLeadReply`, `dismissLeadSuggestions` of `sync/session-lead`; absent: Send does nothing |

## Needs from other units

- `lead-question-card` (not written yet): `LeadQuestionCard` and `AnsweredQuestionCard` with React's props.
- `lead-track-row` (not written yet): `LeadTrackRow` with `track`, `child`, `now`, `onOpen`.
- `markdown-renderer` (not written yet): `SimpleMarkdownRenderer` with `content`, `className`, `enableFileReferences`.

## Fixture notes

The React fixture puts the sessions with their lead metadata in a real child store under `SyncRuntimeContext`, as `update-dialog`'s fixture builds one; the NSH fixture passes the same sessions. Ages are relative to the current minute, so both sides print the same "5m ago".
