## `packages/nsh/harness/Harness.tsx`

```ts
import { DialogsFixture } from "./fixtures/file-operation-dialogs";
  ["file-operation-dialogs", DialogsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DialogsFixture } from "./file-operation-dialogs";
  ["file-operation-dialogs", DialogsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/view/FileOperationDialogs.tsx": {
      "module": "src/ui/file-operation-dialogs.tsx",
      "exports": {
        "Dialogs": "Dialogs"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| File operation dialogs | `packages/ui/src/components/views/files/view/FileOperationDialogs.tsx` | `src/ui/file-operation-dialogs.tsx` | The shared native Input takes `autoFocus` but cannot forward `inputRef`. Its on-screen keyboard blurs the field on submit. The shared dialog close button has a fixed English accessibility label. |
```

## Lifted props

`layerStyle` and `backdropClass` let the host bound the shared dialog to an overlay region, as React's `OverlayContainerContext` from `components/ui/overlay-container` does. Both are optional. Without a region the dialog covers the window.

## Needs from other units

- `input/input.tsx` needs to forward its native `InputRef` so `inputRef.current` can expose the field to callers. The field takes initial focus through `autoFocus`.
- `input/input.tsx` needs to expose `submitBehavior="submit"` for on-screen keyboards. Hardware Enter is handled while the field is focused so an unsuccessful submission keeps the field focused.
- `dialog/dialog.tsx` needs a translated `dialog.common.actions.close` accessibility label and a close-button test ID. The behavior test can press it by its current label, and the interaction replay reaches it by Tab.

## Interaction cases

The default fixtures show the Arabic layout matrix with a direction set per frame. Replay one modal at a time: pass the interaction's `from` value as `case` in the React fixture URL or as `host.params.case` in the NSH fixture. The single-case fixtures use English except for the Arabic RTL case. A backdrop press is covered in the behavior test at a point outside the dialog; the center of the backdrop is under the popup.

The React fixture preserves the close button's accessible name as an `aria-label`. This keeps its screen-reader-only span out of the paint dump, where it would otherwise be attributed to the popup as visible text.

No tests live beside the React `FileOperationDialogs.tsx` module. Filesystem operations and their errors belong to the caller's `useFileOperations` hook.
