# composer-draft-targets registration

### packages/nsh/harness/Harness.tsx

```ts
import { ComposerDraftTargetsFixture } from "./fixtures/composer-draft-targets";
  ["composer-draft-targets", ComposerDraftTargetsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerDraftTargetsFixture } from "./composer-draft-targets";
  ["composer-draft-targets", ComposerDraftTargetsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/ComposerDraftTargets.tsx": {
      "module": "src/ui/composer-draft-targets.tsx",
      "exports": {
        "ComposerDraftTargets": "ComposerDraftTargets"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| composer-draft-targets | `components/chat/composer/ui/ComposerDraftTargets.tsx` | `src/ui/composer-draft-targets.tsx` | Composes the VS Code folder destination and mutually exclusive desktop and mobile draft target controls. Desktop keeps its controls during exit; mobile hides them as soon as selectors are hidden. Both require a selected project. |
```

## Lifted props

- `folderTarget`: the `draft-folder-target` inputs for the independent VS Code folder label. Absent, that label stays hidden.
- `desktopSupport` and `mobileSupport`: the selected dependency's native inputs for lifted data. Absent, the child controls use their own defaults.

## Needs from other units

- `draft-folder-target`, `draft-target-selectors` and `mobile-draft-target-triggers`: their original controls, including keyboard focus and disabled behavior. The `folder-present` fixture passes the draft's open state and folder name; align these fields with the native folder unit when it lands.
- The machine, project and branch mobile triggers are named buttons. They pass the corresponding picker to the parent on a press, Enter or Space. The composing unit has no independent focus or disabled state.
