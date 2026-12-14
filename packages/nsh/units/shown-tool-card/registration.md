# Shown tool card

## packages/nsh/harness/Harness.tsx

```tsx
import { ShownToolCardFixture, shownToolCardVariants } from "./fixtures/shown-tool-card";
  ["shown-tool-card", ShownToolCardFixture],
  ...shownToolCardVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ShownToolCardFixture, shownToolCardVariants } from "./shown-tool-card";
  ["shown-tool-card", ShownToolCardFixture],
  ...shownToolCardVariants,
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ShownToolCard.tsx": {
      "module": "src/ui/shown-tool-card.tsx",
      "exports": { "ShownToolCard": "ShownToolCard" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Shown tool card | `components/chat/message/parts/ShownToolCard.tsx` | `src/ui/shown-tool-card.tsx`: dispatches workflow, image, secret and shown-page calls to the owning cards | The owner forwards each card's scoped data and actions. |
```

## Lifted props

- `workflow` forwards the run snapshot, status and workflow actions to `WorkflowRunCard`, keyed by the original call's session and proposed run.
- `images` forwards the directory, mobile state and authorized download action to `GeneratedImages`. `onShowPopup` retains the React callback.
- `secretRequest`, `secretRun` and `secretForget` forward the card's runtime state and operations. This dispatcher only reads the public card descriptors from tool metadata; the card retains its own input and sends via the owner's answer action.
- `page` forwards the shown page's ask state and renderer actions to `ShownPage`. That unit owns page sandboxing and answer lifecycle.

All child imports are separate units. Their rendering and individual controls are owned and tested by those units; this unit checks dispatch, fallback and unchanged workflow and image bindings.
