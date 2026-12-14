# side-chat-session-line registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SideChatSessionLineFixture } from "./fixtures/side-chat-session-line";
  ["side-chat-session-line", SideChatSessionLineFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SideChatSessionLineFixture } from "./side-chat-session-line";
  ["side-chat-session-line", SideChatSessionLineFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/layout/SideChatSessionLine.tsx": {
      "module": "src/ui/side-chat-session-line.tsx",
      "exports": {
        "SideChatSessionLine": "SideChatSessionLine"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SideChatSessionLine | `components/layout/SideChatSessionLine.tsx` → `src/ui/side-chat-session-line.tsx` | The listed session (`useGlobalSessionsStore`) and the providers (`useConfigStore`) are read through the state binding; the agent label, model name, variants and effort are packages/ui's shared functions. The live session and the session's place arrive as props (see registration.md). `dir="auto"` follows from NSH's first-strong paragraph direction; the `empty:hidden` place mark box is always laid out (it has no size while empty). |
```

## Lifted props

- `liveSession?: Session | null`: `sync/sync-context` `useSession(sessionId)`. Absent: the listed session.
- `place?: { openDirectory, projectLabel, branchLabel }`: `components/session/useSessionPlace` (with `lib/chatDirectories` `isChatDirectoryPath` for its chat context; it reads the projects, git, session UI and worktree stores). Absent: the given directory, no project and no branch.

## Needs from other units

- `header-place-mark`: `HeaderPlaceMark` (`directory`, `branch`, `draft`).

## React fixture

The sessions are put into `useGlobalSessionsStore`; `SyncProvider` runs on an SDK whose requests never settle and `RuntimeAPIContext` on the web APIs, so there is no live session and no git branch. With no projects React labels the project by its compacted path, which the states give the NSH side as `projectLabel`.

Both fixtures put the same Anthropic provider into `useConfigStore` (Sonnet with levels, Haiku without), so the model names come from the catalog and the effort tail shows for Sonnet (`/ high`, or `/ default` without a variant) and not for Haiku. The branch label (a git store read inside `useSessionPlace`) and a non-English builtin agent label have no state.

