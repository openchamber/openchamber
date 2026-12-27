# draft-target-selectors registration

## packages/nsh/harness/Harness.tsx

```
import { DraftTargetSelectorsFixture } from "./fixtures/draft-target-selectors";
  ["draft-target-selectors", DraftTargetSelectorsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { DraftTargetSelectorsFixture } from "./draft-target-selectors";
  ["draft-target-selectors", DraftTargetSelectorsFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_instance from "./instance.svg";
  "instance": icon_instance,
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/DraftTargetSelectors.tsx": {
      "module": "src/ui/draft-target-selectors.tsx",
      "exports": {
        "ProjectPickerSheet": "ProjectPickerSheet",
        "MobileDraftTargetSheets": "MobileDraftTargetSheets",
        "DraftTargetSelectors": "DraftTargetSelectors"
      }
    },
```

(`node tools/icons.mjs` writes `instance.svg`, which is committed.)

## packages/nsh/DOCUMENTATION.md

```md
| DraftTargetSelectors, ProjectPickerSheet, MobileDraftTargetSheets (and ProjectIcon, ProjectLabel re-exported) | `components/chat/composer/ui/DraftTargetSelectors.tsx` | `src/ui/draft-target-selectors.tsx` | The project picker is NSH's `Popover` (`nsh/base`) around the options-based `Command`, opening upward (React picks the side with `usePopupSideOnOpen`); its rows draw `ProjectLabel` through `renderItem`. Not ported: the keyboard shortcuts that open the pickers (`useKeybind("open_draft_project_picker" | "open_draft_worktree_picker")`, `shortcutRegistry.suspend`), focus return to the composer input after a keyboard close, the trigger width morph and the popup portal container. Names fold machine first, then branch, then project when the row is too narrow, computed from measured names instead of React's `useFittingLabels`. The machine state, the project label and order, the space and integrate-checkout checks, adding a project, the quick worktree and the automatic machine target are lifted props. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `machineState` | `resolveDraftMachineState(...)` of `components/chat/composer/state/machineTargetOptions` (not shared); absent: this computer, no remote target |
| `projectDisplayLabel` | `getProjectDisplayLabel` of `components/chat/composer/state/useDraftTarget` (`label` or `formatDirectoryName(path)`); absent: the label or the path |
| `orderProjects` | `useProjectsInSidebarOrder(projects, open)`; absent: the given order |
| `selectedIsSpace` | `spaceIdOfLocation(selectedDirectory) !== null` (`lib/locations/location`) |
| `isIntegrateCheckout` | `findIntegrateCheckout(directory)` of `lib/worktrees/integrateCheckouts` (mobile branch sheet) |
| `onAddProject` | `sessionEvents.requestDirectoryDialog()` of `lib/sessionEvents` |
| `onCreateQuickWorktree` | `createWorktreeDraft()` of `lib/worktreeSessionCreator` |
| `onAutoMachine` | `useAutoMachineTarget(projectPath, onDirectoryChange)` of `components/chat/composer/ui/useAutoMachineTarget` |
| `shortcuts` | `formatShortcutForDisplay(getEffectiveShortcutCombo(...))` of `lib/shortcuts` for the project picker, the worktree picker and adding a project |

## Needs from other units

- `draft-machine-picker` (not written yet): `DraftMachinePicker`, `MobileDraftMachineSheet`, `MobileDraftRemoteBranchSections` with React's props (`labelClassName`, `onKeyDown` and `finalFocus` are not passed: DOM focus handling).
- `draft-branch-picker` (not written yet): `DraftBranchPicker` with React's props (`triggerRef`, `getComposerInput`, `labelClassName` are not passed).
- `draft-project-label` (not written yet): `ProjectIcon`, `ProjectLabel` (`project`, `theme`, `labelClassName`, `fitLabel`).
- `draft-folder-target`, `draft-kind-toggle`, `drafts-here-picker` (not written yet), no props.
- `command`: the options-based `Command` has no per-item `aria-current`; the selected project shows its check mark through `checked`.

## Fixture notes

The mobile sheets are overlays; the fixture shows the desktop row for a project, a chat, a long project name in a narrow frame, and right to left.

## Unadmitted modules used

- `hooks/useKeybind.ts`: the `open_draft_project_picker` and `open_draft_worktree_picker` shortcuts, registered as React's `DraftTargetSelectors` does; `src/host/shortcut-bridge.ts` dispatches them.
- `sync/session-lead.ts` (`setDraftLead`) for the Session / Lead toggle, and what it reaches (`lib/opencode/client.ts`, `sync/session-actions.ts`, `stores/useGlobalSessionsStore.ts`).
