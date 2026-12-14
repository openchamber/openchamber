# session-project-icon registration

Taken from candidate `8f503cc81dac8a467338520c7d34957d22e8a6a6`: the unit, its states, both fixtures, the behaviour and snapshot tests and the frozen React references under `units/session-project-icon/`, with the reactive project mark kept. The candidate imported `SessionProjectMark` from `src/chat/contracts/project-icon.ts`, a live-chat contract that is not in this base; the type is now exported by the unit itself (the same union), the fixture's mark table is typed with `satisfies` (lint), and nothing else changed.

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionProjectIconFixture } from "./fixtures/session-project-icon";
```

```tsx
  ["session-project-icon", SessionProjectIconFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionProjectIconFixture } from "./session-project-icon";
```

```ts
  ["session-project-icon", SessionProjectIconFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/SessionProjectIcon.tsx": {
      "module": "src/ui/session-project-icon.tsx",
      "exports": {
        "SessionProjectIcon": "SessionProjectIcon"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| SessionProjectIcon (`components/layout/SessionProjectIcon.tsx`) | `src/ui/session-project-icon.tsx` | `directory` / `projectID` become `mark`, the resolved `SessionProjectMark` (chat, server, none, or a project's glyph, color and image), computed by the live chat contract from the stores React reads (`useProjectsStore`, `useSessionUIStore`, `useDirectoryStore`, spaces, nodes). Glyphs not in `src/ui/icons` are drawn from packages/ui's sprite data. A project image shows over its glyph once loaded; a failed image keeps the glyph (`ProjectIconImage`'s fallback). `className` is not ported. |
```

## Lifted props

- `mark: SessionProjectMark` — what `SessionProjectIcon`'s hooks resolve (`resolveProjectForSessionDirectory`, `isChatDirectoryForHome`, `nodeIdOfLocation`, `useMachineHubProject`, `useSpaceProjectDirectory`, `ProjectIconImage`). Required, as in the candidate.

## Needs from other units

- The live chat contract `sessionProjectMark` (`src/chat/contracts/project-icon.ts` on the live branch): import `SessionProjectMark` from this unit, or this unit from it, once both are on one base.
