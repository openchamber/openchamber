# Conflict dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ConflictDialogFixture } from "./fixtures/conflict-dialog";
import { conflictDialogStates } from "../src/ui/conflict-dialog.states";
  ["conflict-dialog", ConflictDialogFixture],
  ...conflictDialogStates.map(({ id }) => [id, ConflictDialogFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ConflictDialogFixture } from "./conflict-dialog";
import { conflictDialogStates } from "../../../src/ui/conflict-dialog.states";
  ["conflict-dialog", ConflictDialogFixture],
  ...conflictDialogStates.map(({ id }) => [id, ConflictDialogFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/views/git/ConflictDialog.tsx": {
      "module": "src/ui/conflict-dialog.tsx",
      "exports": {
        "ConflictDialog": "ConflictDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "chat-1",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_chat_1 from "./chat-1.svg";
  "alert": icon_alert,
  "chat-1": icon_chat_1,
```

## packages/nsh/DOCUMENTATION.md

```md
| Conflict dialog | `views/git/ConflictDialog.tsx` | `src/ui/conflict-dialog.tsx`: loads conflicted files and HEAD details, aborts or defers, or prepares a resolution prompt in chat | Git details, project prompts, and pending composer input are supplied by the host. File paths use native tooltips in place of HTML `title`, and NSH has no `listitem` role. The shared dialog supplies the Close control. React has no component-specific tests. |
```

## Lifted props

| Prop | React module | When absent |
|---|---|---|
| `getConflictDetails(directory, signal)` | `@/lib/gitApi` | Displays the supplied conflict files and keeps the resolution actions disabled until a loader is supplied. |
| `loadMagicPrompts(directory)` | `@/lib/magicPrompts` | Resolution reports a prompt load failure and keeps the dialog open. |
| `setPendingInputText(text, mode)` | `@/sync/input-store` | Current-session resolution requires both input writers. |
| `setPendingSyntheticParts(parts)` | `@/sync/input-store` | Current-session resolution requires both input writers. |

`currentSessionId` and `openNewSessionDraft` use the admitted session UI store.

## Needs from other units

`DialogContent` owns the Close control. It needs a translated close label and a way to assign the control a test ID. This unit tests the existing control by its accessible name.

## Fixture states

Capture one modal at a time so its backdrop, Escape key and focus belong to that modal. The default capture is `conflict-dialog-ready`. Each ID in `conflict-dialog.states.ts` is also registered as a fixture. The interaction lane can select the same state with `host.params.state` on NSH and the `state` query parameter or hash on React. Use the state's width and height as the viewport. The Arabic catalog is loaded before the RTL fixture opens.

React's error background references `--status-error-bg`, which has no definition. The port retains the resulting transparent background, so no theme entry is needed.
