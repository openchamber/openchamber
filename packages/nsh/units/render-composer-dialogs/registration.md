# render-composer-dialogs registration

## packages/nsh/harness/Harness.tsx

```
import { RenderComposerDialogsFixture } from "./fixtures/render-composer-dialogs";
  ["render-composer-dialogs", RenderComposerDialogsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { RenderComposerDialogsFixture } from "./render-composer-dialogs";
  ["render-composer-dialogs", RenderComposerDialogsFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "attachment-2",
  "camera",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_attachment_2 from "./attachment-2.svg";
import icon_camera from "./camera.svg";
  "attachment-2": icon_attachment_2,
  "camera": icon_camera,
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/input/renderComposerDialogs.tsx": {
      "module": "src/ui/render-composer-dialogs.tsx",
      "exports": {
        "renderComposerDialogs": "renderComposerDialogs"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| renderComposerDialogs | `components/chat/composer/input/renderComposerDialogs.tsx` | `src/ui/render-composer-dialogs.tsx` | Composes the reference picker, review and preview dialogs, shared pages, and mobile attachment and draft target sheets. Native file and camera selection stay with the owning composer draft. |
```

## Lifted props

- `referencePicker`, `guestAttach`, `review`, and `preview` carry the active dialog inputs and handlers from the corresponding composer hooks. Absent values leave the dialog unmounted.
- `sharedPages` carries the current composer links, selected shared page, and update action. Closed chips keep their hidden subscriptions; the open page is owned by the card dialog.
- `filePicker` carries the native file and camera input bindings and launch actions. It must keep the same draft and runtime checks as `useComposerFilePicker`.
- `mobileAttach` carries the mobile sheet state, focus restoration callbacks and resolved repository, tracker and guest actions. Camera opens during the tap, while the other actions run after the sheet closes. `mobile` gates the camera input and the mobile sheets.
- `draftTarget`, `newSpace`, and `newWorktree` are the resolved selector and dialog inputs supplied by the current composer draft.

## Needs from other units

- The 12 mapped dialog, picker, and icon imports need to land together. `tool-output-dialog` and `guest-attach-dialog` replace the React-only lazy imports from `ComposerLazyDialogs`.
- The stored React layout of the attachment sheet was read with a mouse at 1280×800, so its rows are 31 px there and the test compares under the same conditions. On a touch screen the rows are 44 px in both apps.
- The default layout compares the attachment sheet; both fixtures accept `state` for the remaining render branches. Native picker results, guest content, and dialog focus still need runtime proof.

