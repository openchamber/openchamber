# Stashes dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { StashesDialogFixture } from "./fixtures/stashes-dialog";
import { stashesDialogStates } from "../src/ui/stashes-dialog.states";
  ["stashes-dialog", StashesDialogFixture],
  ...stashesDialogStates.map(({ id }) => [id, StashesDialogFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { StashesDialogFixture } from "./stashes-dialog";
import { stashesDialogStates } from "../../../src/ui/stashes-dialog.states";
  ["stashes-dialog", StashesDialogFixture],
  ...stashesDialogStates.map(({ id }) => [id, StashesDialogFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/views/git/StashesDialog.tsx": {
      "module": "src/ui/stashes-dialog.tsx",
      "exports": {
        "StashesDialog": "StashesDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "archive-stack",
  "inbox-archive",
  "inbox-unarchive",
  "inbox-unarchive-fill",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_archive_stack from "./archive-stack.svg";
import icon_inbox_archive from "./inbox-archive.svg";
import icon_inbox_unarchive from "./inbox-unarchive.svg";
import icon_inbox_unarchive_fill from "./inbox-unarchive-fill.svg";
  "archive-stack": icon_archive_stack,
  "inbox-archive": icon_inbox_archive,
  "inbox-unarchive": icon_inbox_unarchive,
  "inbox-unarchive-fill": icon_inbox_unarchive_fill,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Stashes dialog | `packages/ui/src/components/views/git/StashesDialog.tsx` | `src/ui/stashes-dialog.tsx` | The host supplies Git calls. Drop uses a native confirmation alert. The stash ref tooltip anchors to the metadata line because native text spans cannot own hover. The shared dialog supplies the Close control. |
```

## Lifted props

- `git?: StashesGit` covers `@/lib/gitApi`: list stashes, count files, create, apply, pop, and drop. Pass the current runtime's Git capability, including its status invalidation on mutation. The dialog shows an empty list and disables mutations when the host supplies no capability. Web, Electron, VS Code, hosted mobile, and Capacitor keep their existing React runtime adapters.

## Needs from other units

- `src/ui/dialog/dialog.tsx` owns the Close button. It currently uses an English accessibility label and does not expose a test ID for that control. The behavior test locates it by its accessible name. The React popup's screen-reader-only Close text is covered by this assertion.

## Fixture frames

The base unit opens the populated dialog. The other entries in `stashes-dialog.states.ts` each have a fixture alias so the capture mounts one modal per frame. The fixtures also accept `state` or `from` to choose that frame under the main unit name. Capture the narrow frame at 390 px and the other frames at 1280 px. The RTL frame loads Arabic.

`interactions.json` covers the visual states reached through actions, filtering, hover, and the keyboard. The headless behavior test also answers the OS confirmation for Drop, including cancel, confirm, and the pending action. The scripted layout steps have no action for answering an OS or browser confirmation.
