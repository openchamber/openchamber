# Draft machine picker registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DraftMachinePickerFixture } from "./fixtures/draft-machine-picker";
  ["draft-machine-picker", DraftMachinePickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DraftMachinePickerFixture } from "./draft-machine-picker";
  ["draft-machine-picker", DraftMachinePickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/DraftMachinePicker.tsx": {
      "module": "src/ui/draft-machine-picker.tsx",
      "exports": {
        "DraftMachinePicker": "DraftMachinePicker",
        "MobileDraftMachineSheet": "MobileDraftMachineSheet",
        "MobileDraftRemoteBranchSections": "MobileDraftRemoteBranchSections"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "shuffle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_shuffle from "./shuffle.svg";
  "alert": icon_alert,
  "shuffle": icon_shuffle,
```

## packages/nsh/DOCUMENTATION.md

```md
| Draft machine picker | `components/chat/composer/ui/DraftMachinePicker.tsx` | `src/ui/draft-machine-picker.tsx` | Native placement uses the window's safe area; callers can supply a side based on their own pane. Native key events and focus refs replace the React DOM types. Shortcut suspension is supplied by the host. |
```

## Lifted props

- `popupSide` replaces `components/ui/popup-side.ts`. When absent, the native popover prefers the bottom and switches sides when it needs room. A caller that owns a smaller pane can provide its own placement.
- `suspendGlobalShortcuts` replaces the `@/lib/shortcuts` registry suspended by `components/ui/select.tsx`. The picker calls the supplied function when it opens and releases it on close or unmount. The native picker handles its local keys when no function is supplied.

## Needs from other units

- The landed `select` accepts an options array and renders its own trigger chrome. It needs composable trigger and popup parts, a button slot between the caption and options, key events and close reasons, and a final-focus target to host this picker. The desktop picker uses NSH's popover and the shared scrolling, navigation key mapping, tooltip and elevation.
- The landed `mobile-sheet-list` takes a string row label. Callers of `MobileDraftRemoteBranchSections` need a JSX label for the root row's two lines. The port passes those lines to `renderRow`; the fixture supplies the row, as the caller does in React.
