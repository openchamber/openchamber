# assistant-turn-footer registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AssistantTurnFooterFixture } from "./fixtures/assistant-turn-footer";
  ["assistant-turn-footer", AssistantTurnFooterFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AssistantTurnFooterFixture } from "./assistant-turn-footer";
  ["assistant-turn-footer", AssistantTurnFooterFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/body/AssistantTurnFooter.tsx": {
      "module": "src/ui/assistant-turn-footer.tsx",
      "exports": {
        "AssistantTurnFooter": "AssistantTurnFooter",
        "TURN_ACTION_GROUP_CLASS": "TURN_ACTION_GROUP_CLASS"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_time from "./time.svg";
  "time": icon_time,
```

(`node tools/icons.mjs` writes both; `time.svg` is committed.)

## packages/nsh/DOCUMENTATION.md

```md
| AssistantTurnFooter | `components/chat/message/body/AssistantTurnFooter.tsx` | `src/ui/assistant-turn-footer.tsx` | `.message-footer__facts` and `.message-footer__fact` (index.css) are written as their flex classes. `footerFactsRef` is a callback that receives the facts' `ViewRef`. `AssistantTurnFooterFactsRow`, which the chat's `FooterRow` draws too, does the work of React's `useFactsFit`: it measures the facts in an unseen row and hides the effort, then the agent, while the model's name does not fit beside the actions. The container query style (`MESSAGE_FOOTER_CONTAINER_STYLE`) has no counterpart. The duration's tooltip is a row tooltip with the timestamp. The hover-revealed action group uses `group-hover/message:` and `focus-within:` instead of React's `has-[…]` selectors, and React's `[&_button]:!size-[1.625rem] [&_svg]:!size-[0.8125rem]` child overrides are not ported (the action buttons size themselves). The provider logo's `[&:is(img)]:grayscale opacity-60` is not ported. `onPointerDown` stopPropagation on the More button has no counterpart. `TURN_ACTION_GROUP_CLASS` is exported with React's string for units that import it. |
```

## Lifted props

- `onOpenTurnDiff?: ({ file, turnId }) => void` forwards the changed-file selection to the native navigation owner, which supplies the session and directory that React reads in `useOpenTurnDiff`. Without it, the footer draws the supplied changes and cannot navigate.

## Needs from other units

- `agent-model-icon` (not written yet): `AgentModelIcon` with React's `agentName`.
- `turn-changed-file-pills` (not written yet): `TurnChangedFilePills` with React's `files`, `turnId`, `isLatestTurn`.
- `provider-logo`: no grayscale/dimmed variant for an image logo (React's `[&:is(img)]:grayscale [&:is(img)]:opacity-60`).
- The message row that hosts this footer must carry `group/message`, as React's does, for the actions to reveal on hover.

The fixtures cover always-show actions on a non-touch surface, a sheet without a timestamp, suppressed change pills in mini-chat or a nonfinal message, and a final footer without turn metadata. The interactions assert timestamp tooltip, sheet open and close, disabled row, and changed-file callback arguments.

The React fixture calls `useFactsFit`, as `AssistantMessageBody` does around this footer. The state without facts has an empty facts row of no size in both apps.
