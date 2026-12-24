# transcript-forms registration

## packages/nsh/harness/Harness.tsx

```
import { TranscriptFormsFixture } from "./fixtures/transcript-forms";
  ["transcript-forms", TranscriptFormsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { TranscriptFormsFixture } from "./transcript-forms";
  ["transcript-forms", TranscriptFormsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/TranscriptForms.tsx": {
      "module": "src/ui/transcript-forms.tsx",
      "exports": {
        "TranscriptForms": "TranscriptForms"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| TranscriptForms | `components/chat/TranscriptForms.tsx` | `src/ui/transcript-forms.tsx` | Renders scoped pending and recovered forms in transcript order and announces the native waiting block to the timeline. |
```

## Lifted props

- `forms` and `recovered` are the scoped lists from `useScopedBlockingForms` and `useRecoveredQuestions` in `sync/sync-context`. The empty lists render no blocks.
- `onWaitingBlock` replaces the bubbling DOM event from `timelineScrollIntent` with the same session/form key and a native view reference.
- `card` supplies the runtime actions, draft access, and derived display state required by the existing FormCard port.

## Needs from other units

- `form-card` owns field rendering, draft restoration, keyboard handling and submission. The transcript's tests assert the in-chat submission guard and scope, waiting block identity, and recovered dismissal. Tests specific to the dock or suggestions sheet exercise those units.


## Measured in React

The React fixture gives the measured part `display: flow-root`. NSH margins do not collapse, so with it both sides count the inner margin in the same box. Nothing moves on screen.
