## Lifted props

- `folderName?: string | null` is the current destination's resolved name from `getDraftTargetFolder` in `@/sync/draft-folder-target`, which reads the scope from the current draft and the folders from `@/stores/useSessionFoldersStore`. A host may supply the resolved result (`null` or `""` hides the label); when it is omitted the unit resolves it itself, as React's component does.
- `open?: boolean` lets a caller supply the draft's open state along with its resolved folder name. If omitted, the unit reads `newSessionDraft.open` from the admitted `@/sync/session-ui-store`.

## Fixture

Every fixture mounts the real component against the live stores. Separate fixture entries give each case its own open state and scoped folder map. The base row exercises rename, scope changes, and deletion. The other cases cover a closed draft, an unassigned destination, an empty or missing folder name, a different directory, and the wait for a new worktree. Both fixtures use Spanish for the left-to-right cases and Arabic for the right-to-left case.

The VS Code placement assertion in `DraftTargetSelectors.test.tsx` belongs to `ComposerDraftTargets`. This unit tests the label's response to the same folder and draft changes. Chromium's browser-native `title` bubble is outside the layout tree; the headless test checks the native hint's full text.

## `packages/nsh/harness/Harness.tsx`

```tsx
import { DraftFolderTargetFixture, draftFolderTargetFixtures } from "./fixtures/draft-folder-target";
  ["draft-folder-target", DraftFolderTargetFixture],
  ...draftFolderTargetFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DraftFolderTargetFixture, draftFolderTargetFixtures } from "./draft-folder-target";
  ["draft-folder-target", DraftFolderTargetFixture],
  ...draftFolderTargetFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/composer/ui/DraftFolderTarget.tsx": {
      "module": "src/ui/draft-folder-target.tsx",
      "exports": {
        "DraftFolderTarget": "DraftFolderTarget"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Draft folder target | `packages/ui/src/components/chat/composer/ui/DraftFolderTarget.tsx` | `src/ui/draft-folder-target.tsx` | The host supplies the resolved folder name because the folder store and draft folder resolver are not shared with NSH. The browser's `title` becomes a native hover hint. |
```

## Unadmitted modules used

- `stores/useSessionFoldersStore.ts` and `sync/draft-folder-target.ts` (`getDraftTargetFolder`), read when the host passes no `folderName`.
