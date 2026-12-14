# assistant-copy-button registration

Taken from the wave 4 candidate: `595d2fb4b6` (states, React fixture, frozen React references per state) and `2ef9af17ec` (the unit, the NSH fixture, the behavior and snapshot tests), not the later focus removal. Added here: the fixture registration lines below and `interactions.json`.

### packages/nsh/harness/Harness.tsx

```tsx
import { AssistantCopyButtonFixture } from "./fixtures/assistant-copy-button";
```

```tsx
  ["assistant-copy-button", AssistantCopyButtonFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { AssistantCopyButtonFixture } from "./assistant-copy-button";
```

```ts
  ["assistant-copy-button", AssistantCopyButtonFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/body/AssistantCopyButton.tsx": {
      "module": "src/ui/assistant-copy-button.tsx",
      "exports": {
        "AssistantCopyButton": "AssistantCopyButton"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Assistant copy button | `chat/message/body/AssistantCopyButton.tsx` | `src/ui/assistant-copy-button.tsx`: the 24-point ghost button with the copy and check icons, disabled and hidden from assistive technologies without text, the "Copy answer" tooltip on hover and keyboard focus (a held touch opens it without copying), a successful copy shows the check for 2 s and on touch keeps the hint 1.8 s, `false` leaves it unchanged, clearing the text or unmounting drops pending feedback; `onVisibilityChange` reports what React's `data-visible` attribute tells the parent's CSS | `onPointerDown` stopPropagation (NSH presses do not bubble to the row). The fixture shows one state per launch (`host.params.state`, `?state=` on the React page), and its phases (`no-text`, `unmounted`) come from `host.send("assistant-copy.phase")` in NSH and the frame's `data-copy-phase` attribute in React |
```

## Lifted props

None. `onVisibilityChange` and `ids` are additions of the candidate: the parent reads visibility from a callback where React's parent reads `data-visible` through CSS, and `ids` places test ids on the button, icon and tooltip.

## Interactions

The fixture renders the state named by its launch parameter, so each entry starts from that state's launch.
