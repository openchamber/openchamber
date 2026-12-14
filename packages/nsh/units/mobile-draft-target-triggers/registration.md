# Mobile draft target triggers

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileDraftTargetTriggersFixture } from "./fixtures/mobile-draft-target-triggers";
["mobile-draft-target-triggers", MobileDraftTargetTriggersFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileDraftTargetTriggersFixture } from "./mobile-draft-target-triggers";
["mobile-draft-target-triggers", MobileDraftTargetTriggersFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/chat/composer/ui/MobileDraftTargetTriggers.tsx": {
  "module": "src/ui/mobile-draft-target-triggers.tsx",
  "exports": {
    "MobileDraftTargetTriggers": "MobileDraftTargetTriggers"
  }
},
```

## `packages/nsh/src/ui/icons/names.json`

```json
"instance",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_instance from "./instance.svg";
"instance": icon_instance,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile draft target triggers | `chat/composer/ui/MobileDraftTargetTriggers.tsx` | `src/ui/mobile-draft-target-triggers.tsx` | The parent opens pickers; the trigger row signals which one to open. Folder, saved drafts and draft kind are composed units. |
```

## Lifted props

- `selectedIsSpace`: the result of `spaceIdOfLocation` from `lib/locations/location.ts`. Missing means the ordinary branch/worktree case. A space wins when the same directory is also in a worktree list.
- `projectDisplayLabel`: the display label from `getProjectDisplayLabel` in `useDraftTarget.ts`. The ordinary fallback uses the configured project label or a normalized directory basename.
- `folderTarget`, `draftsHere` and `draftKind` pass the values and setters consumed by their own units. The composer owns the corresponding `session-ui-store`, `useSessionFoldersStore`, and `useSessionDraftsStore` selections.
- `theme` is forwarded when supplied. The native `ProjectIcon` needs to use the active NSH theme when this explicit theme is absent.

## Needs from other units

- `draft-target-selectors` re-exports `ProjectIcon({ project, theme })` from `draft-project-label`.
- `draft-folder-target` takes the resolved `folderName` and draft-open state. `drafts-here-picker` takes the resolved list of drafts for this directory and the draft-open action. `draft-kind-toggle` takes the current lead state and setter; this row always uses `compact`.
- The fixtures name each composed control with `testID`. The kind toggle exposes its two button IDs as `${testID}-session` and `${testID}-lead`.

The React fixture seeds the real draft, folder and saved-draft stores for the named `folder`, `one-draft`, and `two-drafts-lead` cases. To open those cases directly, pass their full case ID as `case` to either fixture. The default fixture renders the trigger row's machine, project and branch branches together without conflicting global draft state.

No React test targets this module. The native tests check the picker argument of each button, names and warning behavior, and the values passed across the child controls.
