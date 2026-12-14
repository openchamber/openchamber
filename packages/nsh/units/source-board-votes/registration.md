# SourceBoardVotes registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SourceBoardVotesFixture } from "./fixtures/source-board-votes";

  ["source-board-votes", SourceBoardVotesFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SourceBoardVotesFixture } from "./source-board-votes";

  ["source-board-votes", SourceBoardVotesFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sourceBoard/SourceBoardVotes.tsx": {
      "module": "src/ui/source-board-votes.tsx",
      "exports": {
        "SourceBoardVotes": "SourceBoardVotes"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Source board votes | `sourceBoard/SourceBoardVotes.tsx` | `src/ui/source-board-votes.tsx` | The label's HTML `title` uses a native text tooltip. Native tooltip bubbles do not take the pointer, so hovering the bubble itself cannot keep it open. No colocated React tests. |
```

## Lifted props

None. `reviewLabels` and `referencePickerItems` are admitted shared modules.

## Needs from other units

None. The vote trigger uses the landed `Button` and `TooltipContent`. The wrapper keeps the disabled button's tooltip available and opens it on a focused child rather than adding another keyboard stop.

The native touch test covers the hold timer and dismissal with raw touch events. The cross-runtime interaction file covers mouse and keyboard; its step format has no touch hold.
