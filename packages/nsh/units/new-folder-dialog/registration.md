# new-folder-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { NewFolderDialogFixture, newFolderDialogFixtures } from "./fixtures/new-folder-dialog";

  ["new-folder-dialog", NewFolderDialogFixture],
  ...newFolderDialogFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { NewFolderDialogFixture, newFolderDialogFixtures } from "./new-folder-dialog";

  ["new-folder-dialog", NewFolderDialogFixture],
  ...newFolderDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/folders/NewFolderDialog.tsx": {
      "module": "src/ui/new-folder-dialog.tsx",
      "exports": {
        "NewFolderDialog": "NewFolderDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| New folder dialog | `packages/ui/src/components/session/sidebar/folders/NewFolderDialog.tsx` | `src/ui/new-folder-dialog.tsx` | The sidebar supplies the request and close action. Native Return handles form submission and the field carries its accessible label. The shared Input lacks native length limiting and a label focus target; Dialog supplies the shared Close control. No colocated React tests. |
```

## Lifted props

- `request` is the `request` selected from `components/session/sidebar/folders/newFolderRequest.ts`. An absent or null request keeps the dialog closed.
- `closeNewFolderRequest` is the close action from the same module. It clears the caller's request before `request.create` receives the trimmed name. Without it, the dialog still dismisses the current request locally.
- `sheet` is `DialogContent`'s decision from `lib/device.ts` (`useDeviceInfo().isMobile && !useTabletLayout().enabled`). It defaults to the centered desktop dialog.

## Needs from other units

- `src/ui/input/input.tsx` needs `maxLength` forwarded to the native input and a field ref or label target. This port caps the controlled name at the same 60 UTF-16 units. Browser-style rejection at the caret and clicking the separate label to focus are unavailable through the landed Input.
- `src/ui/dialog/dialog.tsx` needs a localized close label and a close test ID. Its shared Close button currently uses the English accessible name in every language; keyboard playback reaches it with Tab and Space.

## Fixture states

Open one state at a time: the React dialog subscribes to a singleton request, and the native dialog is modal. Both fixture registries support the state IDs as unit aliases. The default `new-folder-dialog` registration opens the base state; `state` also selects it via the React query/hash or NSH host parameters. Use the viewport specified in `new-folder-dialog.states.ts` for each state. `interactions.json` defines the additional states that require actual typing, focus, or a press.

The React fixture sets the request in the actual sidebar store, and tags its portal inside the fixture's overlay container. There are no loading or error branches: creating closes the dialog before the sidebar's callback runs.
