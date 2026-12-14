## `packages/nsh/harness/Harness.tsx`

```tsx
import { ProjectsFolderFieldFixture } from "./fixtures/projects-folder-field";
  ["projects-folder-field", ProjectsFolderFieldFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ProjectsFolderFieldFixture } from "./fixtures/projects-folder-field";
  ["projects-folder-field", ProjectsFolderFieldFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/machines/ProjectsFolderField.tsx": {
      "module": "src/ui/projects-folder-field.tsx",
      "exports": {
        "ProjectsFolderField": "ProjectsFolderField"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Projects folder field | `sections/machines/ProjectsFolderField.tsx` | `src/ui/projects-folder-field.tsx` | The caller supplies `useProjectsFolderSetting`'s draft, read status and actions. Until `Input` forwards native `maxLength`, the field caps pastes into an empty draft and rejects oversized edits to a populated draft. The read error uses a polite live region because NSH has no `status` role. |
```

## Lifted props

All four come from `@/hooks/useProjectsFolderSetting`, which is outside the shared module registry.

| Prop | Meaning and default |
|---|---|
| `value` | The current draft. `undefined` disables the input and shows `~/projects`; `""` leaves it editable with the same placeholder. |
| `setValue` | Updates the draft. Omission leaves the current value controlled by the caller. |
| `loadFailed` | `true` shows the translated read error. Omission is the quiet initial state. |
| `save` | Runs on blur, including Enter. The caller owns trimming, skipping unchanged writes and restoring the saved value after a failed write. Omission makes blur a no-op. |

## Needs from other units

- `settings-section`: `SettingsStackedField` takes `label`, `info`, `settingsItem`, and children as in React. The fixture uses its standard `testID` and expects the hint trigger at `<testID>-info` and its popup at `<testID>-info-popup`. The hint owns trigger focus, hover, press, Escape and outside dismissal.
- `input`: Forward `maxLength` to the native editor for insertion and paste parity at the limit. Without selection information, truncating a populated draft could change an untouched part of the path. The current unit rejects those edits before handing them to the caller. The input's `testID` currently identifies its painted wrapper, which contains the native textbox.

## Reference fixtures

The React fixture mounts each field after the previous load settles because settings reads share a cache and a pending promise. The final field leaves the read pending. The failed read rejects before the transport starts because ordinary transport errors resolve to `null` and render the editable empty state in React. The fixture filters the duplicate rejection from persistence's detached cleanup promise.

The popup states are reached through `interactions.json`. No `ProjectsFolderField*.test.tsx` files exist beside the React source.
